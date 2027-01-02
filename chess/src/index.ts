export * from './coords.js';
export type { Color, Piece, PieceType } from './pieces.js';
export { opposite, pieceLetter } from './pieces.js';
export {
  MAX_FULLMOVE,
  MAX_HALFMOVE,
  Position,
  capturedBy,
  compareMoves,
  isInCheck,
  isLegalMove,
  isSquareAttacked,
  legalMoves,
  playMove,
  positionKey,
  sortMoves,
} from './position.js';
export type { FenErrorCode, FenParseResult } from './fen.js';
export { FenError, INITIAL_FEN, formatFen, initialPosition, parseFen } from './fen.js';
export { perft, perftDivide } from './perft.js';
