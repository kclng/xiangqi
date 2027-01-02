// Shows that a branch leaves the built app as it was: builds a base (by default origin/main) in a
// separate worktree and this checkout, both with the Node that runs this script, and compares the
// SHA-256 of every file in web/dist. Files under web/dist/chess/ are left out, as they are the
// chess page's own (docs/chess-plan.md).
//
//   node scripts/same-page.mjs            # fails if any file differs
//   node scripts/same-page.mjs v1.2       # another base: any commit, branch or tag
//   node scripts/same-page.mjs --list     # only lists what differs, for PRs that change the app
//
// Fetch the base first (git fetch origin main). It runs one npm ci and two builds.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const listOnly = args.includes('--list');
const base = args.find((arg) => !arg.startsWith('--')) ?? 'origin/main';
const here = fileURLToPath(new URL('..', import.meta.url));

const run = (command, commandArgs, cwd) =>
  execFileSync(command, commandArgs, { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
const git = (...gitArgs) => execFileSync('git', gitArgs, { cwd: here, encoding: 'utf8' }).trim();

function hashes(root) {
  const dist = join(root, 'web', 'dist');
  const out = new Map();
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else
        out.set(
          relative(dist, path),
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        );
    }
  };
  walk(dist);
  for (const name of out.keys()) if (name.startsWith('chess/')) out.delete(name);
  return out;
}

const commit = git('rev-parse', '--verify', `${base}^{commit}`);
console.log(
  `Node ${process.version}; base ${base} (${commit.slice(0, 12)}), branch ${git('rev-parse', '--short=12', 'HEAD')}`,
);
const dirty = git('status', '--porcelain');
if (dirty)
  console.log('note: this checkout has changes that are not committed; they are built too');

const worktree = mkdtempSync(join(tmpdir(), 'same-page-'));
let before;
try {
  console.log(`1/3 building the base in ${worktree}`);
  git('worktree', 'add', '--detach', worktree, commit);
  run('npm', ['ci', '--no-audit', '--no-fund'], worktree);
  run('npm', ['run', 'build', '--silent'], worktree);
  before = hashes(worktree);
} finally {
  git('worktree', 'remove', '--force', worktree);
  rmSync(worktree, { recursive: true, force: true });
}
console.log('2/3 building this checkout');
run('npm', ['run', 'build', '--silent'], here);
const after = hashes(here);

console.log('3/3 comparing');
const names = [...new Set([...before.keys(), ...after.keys()])].sort();
const changed = names.filter((name) => before.get(name) !== after.get(name));
for (const name of changed) {
  const what = !before.has(name) ? 'new' : !after.has(name) ? 'gone' : 'differs';
  console.log(`  ${what.padEnd(8)}${name}`);
}
if (changed.length === 0) {
  console.log(`same page: all ${names.length} files of web/dist have the same SHA-256`);
} else {
  console.log(`${changed.length} of ${names.length} files of web/dist are not the same`);
  if (!listOnly) process.exit(1);
}
