// Shows that a branch leaves the built app as it was. Builds a base (by default origin/main) and the
// commit checked out here, each in a worktree of its own with `npm ci`, with the Node that runs this
// script, and compares the SHA-256 of every file in web/dist. Files under web/dist/chess/ are left
// out, as they are the chess page's own (docs/chess-plan.md). It also checks that package-lock.json
// differs from the base's only by the chess package.
//
//   node scripts/same-page.mjs            # fails if any file differs
//   node scripts/same-page.mjs v1.2       # another base: any commit, branch or tag
//   node scripts/same-page.mjs --list     # only lists what differs, for PRs that change the app
//
// Fetch the base first (git fetch origin main). Changes that are not committed are not built.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const listOnly = args.includes('--list');
const base = args.find((arg) => !arg.startsWith('--')) ?? 'origin/main';
const here = fileURLToPath(new URL('..', import.meta.url));

const git = (...gitArgs) => execFileSync('git', gitArgs, { cwd: here, encoding: 'utf8' }).trim();
const npm = (cwd, ...npmArgs) =>
  execFileSync('npm', npmArgs, { cwd, stdio: ['ignore', 'ignore', 'inherit'] });

function hashes(root) {
  const dist = join(root, 'web', 'dist');
  const out = new Map();
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else {
        const hash = createHash('sha256').update(readFileSync(path)).digest('hex');
        out.set(relative(dist, path), hash);
      }
    }
  };
  walk(dist);
  for (const name of out.keys()) if (name.startsWith('chess/')) out.delete(name);
  // Two builds with no files would look the same.
  if (out.size === 0) throw new Error(`${dist} has no files to compare`);
  return out;
}

/** The lock file without the chess package, which is the one change it may have. */
function lockWithoutChess(root) {
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  const packages = { ...lock.packages };
  delete packages.chess;
  delete packages['node_modules/@xiangqi/chess'];
  const top = packages[''];
  packages[''] = { ...top, workspaces: top.workspaces.filter((name) => name !== 'chess') };
  return { ...lock, packages };
}

/** Check out a commit in a new worktree, install and build it, and keep what is compared. */
function build(label, commit) {
  const worktree = mkdtempSync(join(tmpdir(), 'same-page-'));
  try {
    console.log(`building ${label} (${commit.slice(0, 12)}) in ${worktree}`);
    git('worktree', 'add', '--detach', worktree, commit);
    // As committed: read before npm runs, in case anything there writes it.
    const lock = lockWithoutChess(worktree);
    npm(worktree, 'ci', '--no-audit', '--no-fund');
    npm(worktree, 'run', 'build', '--silent');
    return { files: hashes(worktree), lock };
  } finally {
    git('worktree', 'remove', '--force', worktree);
    rmSync(worktree, { recursive: true, force: true });
  }
}

console.log(`Node ${process.version}`);
const dirty = git('status', '--porcelain');
if (dirty) console.log('note: changes that are not committed are left out');
// The script that runs is the one here, not the committed one.
if (/ scripts\/same-page\.mjs$/m.test(dirty)) {
  console.log('note: this script itself has changes that are not committed');
}
const before = build(`the base ${base}`, git('rev-parse', '--verify', `${base}^{commit}`));
const after = build('this branch', git('rev-parse', '--verify', 'HEAD^{commit}'));

const lockSame = isDeepStrictEqual(before.lock, after.lock);
console.log(
  lockSame
    ? 'package-lock.json differs from the base only by the chess package'
    : 'package-lock.json differs from the base by more than the chess package',
);
const names = [...new Set([...before.files.keys(), ...after.files.keys()])].sort();
const changed = names.filter((name) => before.files.get(name) !== after.files.get(name));
for (const name of changed) {
  const what = !before.files.has(name) ? 'new' : !after.files.has(name) ? 'gone' : 'differs';
  console.log(`  ${what.padEnd(8)}web/dist/${name}`);
}
console.log(
  changed.length === 0
    ? `same page: all ${names.length} files of web/dist have the same SHA-256`
    : `${changed.length} of ${names.length} files of web/dist are not the same`,
);
// The lock file may only change by chess in every PR, also in those that change the page.
if (!lockSame || (changed.length > 0 && !listOnly)) process.exit(1);
