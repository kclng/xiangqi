/**
 * Slow, independent reference move generator and adjudicator, used only by
 * tests.
 *
 * It shares no code with the engine (not its piece codes, tables, attack
 * detection or FEN parser), and decides legality the direct way: a move is
 * legal if, afterwards, the opponent has no move that captures the mover's
 * general and the two generals do not face each other on an open file.
 */

export type Grid = (string | null)[][]; // grid[file][rank], FEN letters

const FILES = 'abcdefghi';

export function gridFromFen(fen: string): { grid: Grid; red: boolean } {
  const [board, side] = fen.split(' ');
  const grid: Grid = Array.from({ length: 9 }, () => Array<string | null>(10).fill(null));
  board!.split('/').forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/[1-9]/.test(ch)) f += Number(ch);
      else grid[f++]![9 - i] = ch;
    }
  });
  return { grid, red: side === 'w' };
}

const isRed = (p: string): boolean => p === p.toUpperCase();
const on = (f: number, r: number): boolean => f >= 0 && f < 9 && r >= 0 && r < 10;
const inPalace = (red: boolean, f: number, r: number): boolean =>
  f >= 3 && f <= 5 && (red ? r <= 2 : r >= 7);

type M = [number, number, number, number];

/** Moves by `red` following movement rules; may capture anything of the other color. */
function pseudo(grid: Grid, red: boolean): M[] {
  const out: M[] = [];
  const at = (f: number, r: number) => grid[f]![r]!;
  const add = (f: number, r: number, tf: number, tr: number) => {
    if (!on(tf, tr)) return;
    const t = at(tf, tr);
    if (t !== null && isRed(t) === red) return;
    out.push([f, r, tf, tr]);
  };
  for (let f = 0; f < 9; f++) {
    for (let r = 0; r < 10; r++) {
      const p = at(f, r);
      if (p === null || isRed(p) !== red) continue;
      const k = p.toLowerCase();
      const dirs = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      if (k === 'k') {
        for (const [df, dr] of dirs) {
          if (inPalace(red, f + df!, r + dr!)) add(f, r, f + df!, r + dr!);
        }
      } else if (k === 'a') {
        for (const df of [1, -1]) {
          for (const dr of [1, -1]) {
            if (inPalace(red, f + df, r + dr)) add(f, r, f + df, r + dr);
          }
        }
      } else if (k === 'b') {
        for (const df of [1, -1]) {
          for (const dr of [1, -1]) {
            const tf = f + 2 * df;
            const tr = r + 2 * dr;
            if (!on(tf, tr) || at(f + df, r + dr) !== null) continue;
            if (red ? tr > 4 : tr < 5) continue;
            add(f, r, tf, tr);
          }
        }
      } else if (k === 'n') {
        const jumps = [
          [1, 2, 0, 1],
          [-1, 2, 0, 1],
          [1, -2, 0, -1],
          [-1, -2, 0, -1],
          [2, 1, 1, 0],
          [2, -1, 1, 0],
          [-2, 1, -1, 0],
          [-2, -1, -1, 0],
        ];
        for (const [df, dr, lf, lr] of jumps) {
          if (on(f + df!, r + dr!) && at(f + lf!, r + lr!) === null) add(f, r, f + df!, r + dr!);
        }
      } else if (k === 'r' || k === 'c') {
        for (const [df, dr] of dirs) {
          let tf = f + df!;
          let tr = r + dr!;
          let screens = 0;
          while (on(tf, tr)) {
            const t = at(tf, tr);
            if (k === 'r') {
              add(f, r, tf, tr);
              if (t !== null) break;
            } else if (screens === 0) {
              if (t === null) add(f, r, tf, tr);
              else screens = 1;
            } else if (t !== null) {
              add(f, r, tf, tr);
              break;
            }
            tf += df!;
            tr += dr!;
          }
        }
      } else if (k === 'p') {
        const fwd = red ? 1 : -1;
        add(f, r, f, r + fwd);
        const crossed = red ? r >= 5 : r <= 4;
        if (crossed) {
          add(f, r, f - 1, r);
          add(f, r, f + 1, r);
        }
      }
    }
  }
  return out;
}

function generalAt(grid: Grid, red: boolean): [number, number] | null {
  for (let f = 0; f < 9; f++) {
    for (let r = 0; r < 10; r++) if (grid[f]![r] === (red ? 'K' : 'k')) return [f, r];
  }
  return null;
}

function generalsFace(grid: Grid): boolean {
  const a = generalAt(grid, true);
  const b = generalAt(grid, false);
  if (!a || !b || a[0] !== b[0]) return false;
  for (let r = Math.min(a[1], b[1]) + 1; r < Math.max(a[1], b[1]); r++) {
    if (grid[a[0]]![r] !== null) return false;
  }
  return true;
}

/** True when `red`'s general can be captured by the other side, or the generals face. */
export function inCheck(grid: Grid, red: boolean): boolean {
  if (generalsFace(grid)) return true;
  const g = generalAt(grid, red);
  if (!g) return false;
  return pseudo(grid, !red).some(([, , tf, tr]) => tf === g[0] && tr === g[1]);
}

export function legal(grid: Grid, red: boolean): string[] {
  const out: string[] = [];
  for (const [f, r, tf, tr] of pseudo(grid, red)) {
    const target = grid[tf]![tr]!;
    if (target !== null && target.toLowerCase() === 'k') continue; // never capture a general
    const moved = grid[f]![r]!;
    grid[tf]![tr] = moved;
    grid[f]![r] = null;
    if (!inCheck(grid, red)) out.push(`${FILES[f]}${r}${FILES[tf]}${tr}`);
    grid[f]![r] = moved;
    grid[tf]![tr] = target;
  }
  return out.sort();
}

/**
 * Reference adjudication of a whole game under house-v1, straight from contract
 * §5: no incremental state, every rule recomputed from the full history.
 * Returns "<result> <reason>" after each ply, starting with ply 0. Throws if a
 * move follows the end of the game: the rules below assume the game stops at the
 * first third occurrence, at 120 and at the cap, and are wrong past that point.
 */
export function adjudicate(fen: string, moves: readonly string[], plyCap: number | null): string[] {
  const { grid, red } = gridFromFen(fen);
  let halfmove = Number(fen.split(' ')[4]);
  const boards = [JSON.stringify(grid)];
  const redToMove = [red];
  const checked = [inCheck(grid, red)];
  const out: string[] = [];
  const winFor = (redWins: boolean): string => (redWins ? 'red_win' : 'black_win');

  for (let n = 0; ; n++) {
    const side = redToMove[n]!;
    const same = boards.flatMap((b, i) => (b === boards[n] && redToMove[i] === side ? [i] : []));
    if (legal(grid, side).length === 0) {
      out.push(`${winFor(!side)} ${checked[n] ? 'checkmate' : 'stalemate'}`);
    } else if (same.length >= 3) {
      // Plies after the second occurrence, up to and including this one.
      const plies = boards.map((_, i) => i).filter((i) => i > same[same.length - 2]!);
      const perpetual = (byRed: boolean): boolean =>
        plies.filter((i) => redToMove[i - 1] === byRed).every((i) => checked[i]);
      const byRed = perpetual(true);
      const byBlack = perpetual(false);
      out.push(byRed === byBlack ? 'draw repetition' : `${winFor(byBlack)} perpetual_check`);
    } else if (halfmove === 120) {
      out.push('draw no_capture');
    } else if (plyCap !== null && n === plyCap) {
      out.push('draw ply_cap');
    } else {
      out.push('ongoing null');
    }
    if (n === moves.length) return out;
    if (out[n] !== 'ongoing null') throw new Error(`move ${n + 1} follows the end: ${out[n]}`);

    const move = moves[n]!;
    const [f, r, tf, tr] = [0, 1, 2, 3].map((i) =>
      i % 2 === 0 ? FILES.indexOf(move[i]!) : Number(move[i]),
    ) as M;
    halfmove = grid[tf]![tr] === null ? halfmove + 1 : 0;
    grid[tf]![tr] = grid[f]![r]!;
    grid[f]![r] = null;
    boards.push(JSON.stringify(grid));
    redToMove.push(!side);
    checked.push(inCheck(grid, !side));
  }
}
