# @xiangqi/engine

TypeScript Xiangqi rules core, shared by the web app and used as the
reference for the training pipeline's own implementation.

**Status:** coordinates and ICCS move notation only (contract v0, §2). FEN,
move generation, check detection and game adjudication arrive in Milestone 1,
PR 2.

## Error convention

Functions that take untrusted input validate it and throw a built-in error:

- `SyntaxError` for malformed text, such as a bad square name or ICCS move
  (an ICCS move with the same from and to square counts as malformed);
- `RangeError` for a numeric argument out of range, or a `Move` object that
  could not be written as valid ICCS.

The FEN parser in PR 2 keeps this split. If it needs to carry more detail (for
example which field failed), it will use error subclasses of these two, so
existing `instanceof` checks keep working. Internal hot paths (move
generation, perft, search) may use unchecked variants on trusted data.

```sh
npm test -w @xiangqi/engine
npm run build -w @xiangqi/engine
```
