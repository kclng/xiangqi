/**
 * Slow, independent reference move generator, used only by tests, as engine/test/reference.ts.
 *
 * It shares no code with the package (not its piece codes, tables, attack detection or FEN
 * parser), and decides legality the direct way: a move is legal if, afterwards, no move of the
 * other side could capture the mover's king. Castling also asks that the king is not in check
 * and does not pass an attacked square.
 */

/** grid[file][rank], FEN letters or null. */
export type Grid = (string | null)[][];

export interface Ref {
  readonly grid: Grid;
  readonly white: boolean;
  readonly castling: string;
  /** [file, rank] of the en passant square, whether or not a capture is possible. */
  readonly ep: readonly [number, number] | null;
}

const NAMES = 'abcdefgh';
const name = (f: number, r: number): string => `${NAMES[f]}${r + 1}`;
const on = (f: number, r: number): boolean => f >= 0 && f < 8 && r >= 0 && r < 8;
const isWhite = (p: string): boolean => p === p.toUpperCase();

export function refFromFen(fen: string): Ref {
  const [board, side, castling, ep] = fen.split(' ') as [string, string, string, string];
  const grid: Grid = Array.from({ length: 8 }, () => Array<string | null>(8).fill(null));
  board.split('/').forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/[1-8]/.test(ch)) f += Number(ch);
      else grid[f++]![7 - i] = ch;
    }
  });
  const square = ep === '-' ? null : ([NAMES.indexOf(ep[0]!), Number(ep[1]) - 1] as const);
  return { grid, white: side === 'w', castling: castling === '-' ? '' : castling, ep: square };
}

/** [from file, from rank, to file, to rank, promotion letter or ''] */
type M = [number, number, number, number, string];

const ROOK_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const BISHOP_DIRS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const KNIGHT_JUMPS = [
  [1, 2],
  [2, 1],
  [-1, 2],
  [-2, 1],
  [1, -2],
  [2, -1],
  [-1, -2],
  [-2, -1],
];

/** Moves by `white` that follow the movement rules, without castling; may take anything else. */
function pseudo(ref: Ref, white: boolean): M[] {
  const { grid } = ref;
  const out: M[] = [];
  const mine = (p: string | null): boolean => p !== null && isWhite(p) === white;
  for (let f = 0; f < 8; f++) {
    for (let r = 0; r < 8; r++) {
      const p = grid[f]![r]!;
      if (!p || !mine(p)) continue;
      const add = (tf: number, tr: number): boolean => {
        if (!on(tf, tr) || mine(grid[tf]![tr]!)) return false;
        out.push([f, r, tf, tr, '']);
        return grid[tf]![tr] === null;
      };
      switch (p.toLowerCase()) {
        case 'p': {
          const dir = white ? 1 : -1;
          const last = white ? 7 : 0;
          const push = (tf: number, tr: number): void => {
            if (tr === last) for (const q of 'qrbn') out.push([f, r, tf, tr, q]);
            else out.push([f, r, tf, tr, '']);
          };
          if (on(f, r + dir) && grid[f]![r + dir] === null) {
            push(f, r + dir);
            const home = white ? 1 : 6;
            if (r === home && grid[f]![r + 2 * dir] === null) push(f, r + 2 * dir);
          }
          for (const df of [-1, 1]) {
            const [tf, tr] = [f + df, r + dir];
            if (!on(tf, tr)) continue;
            const target = grid[tf]![tr]!;
            const passant =
              white === ref.white && ref.ep !== null && ref.ep[0] === tf && ref.ep[1] === tr;
            if ((target !== null && !mine(target)) || passant) push(tf, tr);
          }
          break;
        }
        case 'n':
          for (const [df, dr] of KNIGHT_JUMPS) add(f + df!, r + dr!);
          break;
        case 'k':
          for (const [df, dr] of [...ROOK_DIRS, ...BISHOP_DIRS]) add(f + df!, r + dr!);
          break;
        default: {
          const t = p.toLowerCase();
          const dirs =
            t === 'r' ? ROOK_DIRS : t === 'b' ? BISHOP_DIRS : [...ROOK_DIRS, ...BISHOP_DIRS];
          for (const [df, dr] of dirs) {
            for (let n = 1; add(f + n * df!, r + n * dr!); n++);
          }
        }
      }
    }
  }
  return out;
}

/** The board after a move, with en passant, castling and promotion. */
function apply(ref: Ref, [f, r, tf, tr, q]: M): Ref {
  const grid = ref.grid.map((col) => [...col]);
  const p = grid[f]![r]!;
  const white = isWhite(p);
  if (p.toLowerCase() === 'p' && f !== tf && grid[tf]![tr] === null) grid[tf]![r] = null;
  if (p.toLowerCase() === 'k' && Math.abs(tf - f) === 2) {
    const [rf, nf] = tf === 6 ? [7, 5] : [0, 3];
    grid[nf]![r] = grid[rf]![r]!;
    grid[rf]![r] = null;
  }
  grid[tf]![tr] = q ? (white ? q.toUpperCase() : q) : p;
  grid[f]![r] = null;
  return { grid, white: !ref.white, castling: ref.castling, ep: null };
}

function kingOf(grid: Grid, white: boolean): [number, number] {
  for (let f = 0; f < 8; f++) {
    for (let r = 0; r < 8; r++) if (grid[f]![r] === (white ? 'K' : 'k')) return [f, r];
  }
  throw new Error('no king');
}

/** Whether a piece of `white` on (f, r) could be taken by the other side. */
function attacked(ref: Ref, f: number, r: number, white: boolean): boolean {
  // Put a piece there, so that pawns count by their captures, and en passant does not count.
  const grid = ref.grid.map((col) => [...col]);
  grid[f]![r] = white ? 'Q' : 'q';
  const them = pseudo({ grid, white: !white, castling: '', ep: null }, !white);
  return them.some(([, , tf, tr]) => tf === f && tr === r);
}

export function inCheck(ref: Ref, white = ref.white): boolean {
  const [f, r] = kingOf(ref.grid, white);
  return attacked(ref, f, r, white);
}

/** The legal moves for the side to move, as UCI text in the contract's order. */
export function legal(ref: Ref): string[] {
  const white = ref.white;
  const moves = pseudo(ref, white).filter((m) => {
    const target = ref.grid[m[2]]![m[3]];
    if (target === (white ? 'k' : 'K')) return false;
    return !inCheck(apply(ref, m), white);
  });
  // Castling, from the rights and the board alone.
  const r = white ? 0 : 7;
  const [k, rook] = white ? ['K', 'R'] : ['k', 'r'];
  if (ref.grid[4]![r] === k && !inCheck(ref)) {
    for (const [right, rf, between, passed, tf] of [
      [white ? 'K' : 'k', 7, [5, 6], 5, 6],
      [white ? 'Q' : 'q', 0, [1, 2, 3], 3, 2],
    ] as const) {
      if (!ref.castling.includes(right) || ref.grid[rf]![r] !== rook) continue;
      if (between.some((f) => ref.grid[f]![r] !== null)) continue;
      if (attacked(ref, passed, r, white)) continue;
      const m: M = [4, r, tf, r, ''];
      if (!inCheck(apply(ref, m), white)) moves.push(m);
    }
  }
  const text = moves.map(([f, r, tf, tr, q]) => name(f, r) + name(tf, tr) + q);
  const rank = (m: string): number => (m.length === 4 ? 0 : 1 + 'qrbn'.indexOf(m[4]!));
  return text.sort((a, b) =>
    a.slice(0, 4) < b.slice(0, 4) ? -1 : a.slice(0, 4) > b.slice(0, 4) ? 1 : rank(a) - rank(b),
  );
}

/**
 * The slow referee of a game (contract §5), from the initial FEN and the moves alone: it keeps its
 * own castling rights, en passant square, counter and keys, with no code of `src/`. Returns
 * `result reason` before the first move and after each one; throws at a move that is not legal.
 */
export function referee(
  initialFen: string,
  moves: readonly string[],
  plyCap: number | null,
): string[] {
  let ref = refFromFen(initialFen);
  let halfmove = Number(initialFen.split(' ')[4]);
  const keys = [keyOf(ref)];
  const out = [judge(ref, halfmove, keys, 0, plyCap)];
  moves.forEach((text, i) => {
    if (!legal(ref).includes(text))
      throw new Error(`referee: move ${i + 1} (${text}) is not legal`);
    const [f, r, tf, tr] = [0, 1, 2, 3].map((k) =>
      k % 2 === 0 ? NAMES.indexOf(text[k]!) : Number(text[k]) - 1,
    ) as [number, number, number, number];
    const piece = ref.grid[f]![r]!;
    const pawn = piece.toLowerCase() === 'p';
    const taken = ref.grid[tf]![tr] !== null || (pawn && f !== tf);
    const next = apply(ref, [f, r, tf, tr, text[4] ?? '']);
    // A right goes when its king or rook leaves home, or something lands on that rook's corner.
    const lost: Record<string, string> = { e1: 'KQ', h1: 'K', a1: 'Q', e8: 'kq', h8: 'k', a8: 'q' };
    const gone = (lost[name(f, r)] ?? '') + (lost[name(tf, tr)] ?? '');
    const castling = [...ref.castling].filter((c) => !gone.includes(c)).join('');
    const ep = pawn && Math.abs(tr - r) === 2 ? ([f, (r + tr) / 2] as const) : null;
    ref = { ...next, castling, ep };
    halfmove = pawn || taken ? 0 : halfmove + 1;
    keys.push(keyOf(ref));
    out.push(judge(ref, halfmove, keys, i + 1, plyCap));
    if (!out.at(-1)!.startsWith('ongoing') && i + 1 < moves.length) {
      throw new Error(`referee: move ${i + 2} follows the end of the game`);
    }
  });
  return out;
}

/** Board, side, castling, and en passant only where a capture there is legal. */
function keyOf(ref: Ref): string {
  const board = ref.grid.map((col) => col.map((p) => p ?? '.').join('')).join('/');
  const ep = ref.ep;
  const canTake =
    ep !== null &&
    legal(ref).some(
      (m) =>
        m.slice(2, 4) === name(ep[0], ep[1]) &&
        ref.grid[NAMES.indexOf(m[0]!)]![Number(m[1]) - 1]!.toLowerCase() === 'p',
    );
  return `${board} ${ref.white ? 'w' : 'b'} ${ref.castling} ${canTake ? name(ep[0], ep[1]) : '-'}`;
}

function judge(
  ref: Ref,
  halfmove: number,
  keys: string[],
  ply: number,
  plyCap: number | null,
): string {
  if (legal(ref).length === 0) {
    if (!inCheck(ref)) return 'draw stalemate';
    return `${ref.white ? 'black' : 'white'}_win checkmate`;
  }
  const pieces = ref.grid.flatMap((col, f) =>
    col.flatMap((p, r) =>
      p === null || p.toLowerCase() === 'k' ? [] : [{ p: p.toLowerCase(), light: (f + r) % 2 }],
    ),
  );
  const minor = pieces.every((x) => x.p === 'n' || x.p === 'b');
  const bishopsOneColor =
    pieces.every((x) => x.p === 'b') && new Set(pieces.map((x) => x.light)).size <= 1;
  if (minor && (pieces.length <= 1 || bishopsOneColor)) return 'draw insufficient_material';
  if (keys.filter((k) => k === keys.at(-1)).length >= 3) return 'draw repetition';
  if (halfmove >= 100) return 'draw fifty_moves';
  if (plyCap !== null && ply >= plyCap) return 'draw ply_cap';
  return 'ongoing null';
}
