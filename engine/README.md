# @xiangqi/engine

TypeScript Xiangqi rules core, shared by the web app and used as the
reference for the training pipeline's own implementation.

**Status:** coordinates and ICCS move notation only (contract v0, §2). FEN,
move generation, check detection and game adjudication arrive in Milestone 1,
PR 2.

## Error convention

Functions that take untrusted input validate it and throw a built-in error.
The error class follows the **kind of input**, not the kind of problem:

- input given as **text** (a square name, an ICCS move, later a FEN): any
  problem throws `SyntaxError`;
- input given as **numbers or objects** (a file or rank, a square index, a
  `Move`): any problem throws `RangeError`.

So the same problem can raise either class. A move with identical from and to
squares throws `SyntaxError` from `parseIccsMove('e0e0')`, and `RangeError`
from `formatIccsMove({ from: 4, to: 4 })`. Tests check both.

The FEN parser in PR 2 keeps this split. If it needs to carry more detail (for
example which field failed), it will use error subclasses of these two, so
existing `instanceof` checks keep working. Internal hot paths (move
generation, perft, search) may use unchecked variants on trusted data.

```sh
npm test -w @xiangqi/engine
npm run build -w @xiangqi/engine
```
