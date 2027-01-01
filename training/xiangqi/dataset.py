"""Training data: positions, the moves to learn, and how the games ended.

    python -m xiangqi.dataset data/games.npz data/games.jsonl [more.jsonl ...]

makes it from game records (contract §6), one on each line. A position takes about 250 bytes,
where its planes would take 6,480. `batches.py` turns positions into planes again.
"""

from __future__ import annotations

import hashlib
import json
import sys
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass, fields
from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import NDArray

from .board import BLACK, FILES, MAX_HALFMOVE, SQUARES
from .encoding import (
    ENCODING,
    MIRRORED_POLICY,
    POLICY_SIZE,
    policy_index,
    seen_board,
    value_target,
)
from .game import RULESET
from .record import GameRecord, parse_record

FORMAT = "positions-v1"
# No position has more legal moves. With all pieces where they can go furthest: chariots and
# cannons 17 each, horses 8, soldiers 3, both elephants 8, both advisors 5, the general 4.
MAX_MOVES = 128

# The bits of `flags`.
REPEATED, OWN_CHECKS, THEIR_CHECKS, BLACK_TO_MOVE = 1, 2, 4, 8

# One game in so many is kept apart, to see how well a network does on games it has not seen.
_HELD_BACK = 20


class DatasetError(ValueError):
    pass


@dataclass(frozen=True)
class Positions:
    """Everything as the side to move sees it (contract §7.1). The first index is the position."""

    # 90 squares: 0 for nothing, or the plane of the piece + 1.
    board: NDArray[np.uint8]
    flags: NDArray[np.uint8]
    halfmove: NDArray[np.uint8]
    # The chances to win, draw and lose. All 0 if nobody knows (contract §7.4).
    value: NDArray[np.float16]
    # The policy index of the move in the game.
    played: NDArray[np.int16]
    # Which of `keys` the position is from, and how many moves had been played.
    game: NDArray[np.int32]
    ply: NDArray[np.int32]
    # The legal moves of position i are in `moves` from `first[i]` to before `first[i + 1]`.
    first: NDArray[np.int64]
    # Policy indices, and how often to play each: together 1, or all 0 to learn no move.
    moves: NDArray[np.int16]
    chances: NDArray[np.float16]
    # For every game: the same for the same game, also if it was mirrored.
    keys: NDArray[np.uint64]
    # Where the games are from: whatever their records say, each only once.
    sources: list[dict[str, Any]]

    def __len__(self) -> int:
        return len(self.board)

    def arrays(self) -> dict[str, NDArray[Any]]:
        return {f.name: getattr(self, f.name) for f in fields(self) if f.name != "sources"}

    def held_back(self) -> NDArray[np.bool_]:
        """For every position, whether its game is one not to train with.

        It only depends on the game. So it stays the same when more games come in, and the same
        game can never be on both sides.
        """
        return (self.keys % np.uint64(_HELD_BACK) == 0)[self.game]

    def digest(self) -> str:
        """To tell whether two runs had exactly the same data."""
        digest = hashlib.sha256()
        for name, array in self.arrays().items():
            digest.update(f"{name} {array.dtype} {array.shape}".encode())
            digest.update(np.ascontiguousarray(array).data)
        return digest.hexdigest()


def from_games(records: Iterable[GameRecord]) -> Positions:
    """Every position in which a move was played, with that move as the one to learn.

    Uses up the games: their moves are taken back.
    """
    columns: dict[str, list[Any]] = {f.name: [] for f in fields(Positions)}
    columns["first"].append(0)
    for number, (game, status, provenance) in enumerate(records):
        rows = []
        while game.moves:
            # Backwards, since the game then still knows the legal moves of every position.
            move = game.pop()
            side = game.position.side
            own, theirs = game.always_checked[side], game.always_checked[1 - side]
            flags = (
                (REPEATED if game.occurrences > 1 else 0)
                | (OWN_CHECKS if own else 0)
                | (THEIR_CHECKS if theirs else 0)
                | (BLACK_TO_MOVE if side == BLACK else 0)
            )
            value = [0.0, 0.0, 0.0]
            target = value_target(status, side)
            if target is not None:
                value[target] = 1.0
            legal = sorted(policy_index(each, side) for each in game.legal_moves)
            played = policy_index(move, side)
            rows.append((seen_board(game.position), flags, value, played, legal))
        rows.reverse()
        halfmove = game.position.halfmove
        for ply, (board, flags, value, played, legal) in enumerate(rows):
            columns["board"].append(board)
            columns["flags"].append(flags)
            columns["halfmove"].append(halfmove)
            columns["value"].append(value)
            columns["played"].append(played)
            columns["game"].append(number)
            columns["ply"].append(ply)
            columns["first"].append(columns["first"][-1] + len(legal))
            columns["moves"].extend(legal)
            columns["chances"].extend(float(index == played) for index in legal)
            taken = board[played // SQUARES] != 0
            halfmove = 0 if taken else halfmove + 1
        columns["keys"].append(_key([row[0] for row in rows[:1]], [row[3] for row in rows]))
        if provenance not in columns["sources"]:
            columns["sources"].append(provenance)
    sources = columns.pop("sources")
    arrays = {name: np.array(columns[name], dtype) for name, dtype in _DTYPES.items()}
    arrays["board"] = arrays["board"].reshape(-1, SQUARES)
    arrays["value"] = arrays["value"].reshape(-1, 3)
    return _checked(Positions(**arrays, sources=sources))


_DTYPES: dict[str, Any] = {
    "board": np.uint8,
    "flags": np.uint8,
    "halfmove": np.uint8,
    "value": np.float16,
    "played": np.int16,
    "game": np.int32,
    "ply": np.int32,
    "first": np.int64,
    "moves": np.int16,
    "chances": np.float16,
    "keys": np.uint64,
}


def _key(start: Sequence[NDArray[np.uint8]], played: Sequence[int]) -> int:
    board = np.concatenate([*start, np.zeros(0, np.uint8)]).reshape(-1, FILES)
    moves = np.array(played, np.int64)
    both = ((board, moves), (board[:, ::-1], MIRRORED_POLICY[moves]))
    return min(
        int.from_bytes(hashlib.sha256(b.tobytes() + m.astype("<i8").tobytes()).digest()[:8], "big")
        for b, m in both
    )


def join(parts: Sequence[Positions]) -> Positions:
    """All positions of all parts, one part after the other."""
    arrays = {name: [part.arrays()[name] for part in parts] for name in _DTYPES}
    games = np.cumsum([0, *(len(part.keys) for part in parts)])
    moves = np.cumsum([0, *(len(part.moves) for part in parts)])
    arrays["game"] = [part.game + games[i] for i, part in enumerate(parts)]
    arrays["first"] = [part.first[:-1] + moves[i] for i, part in enumerate(parts)]
    arrays["first"].append(moves[-1:])
    sources = []
    for part in parts:
        sources += [source for source in part.sources if source not in sources]
    joined = {name: np.concatenate(arrays[name]).astype(t) for name, t in _DTYPES.items()}
    return _checked(Positions(**joined, sources=sources))


def save(positions: Positions, path: Path) -> None:
    about = {
        "format": FORMAT,
        "encoding": ENCODING,
        "ruleset": RULESET,
        "sources": positions.sources,
    }
    # Under another name first, so that there is never half a file.
    unfinished = path.with_name(f"{path.name}.unfinished")
    with unfinished.open("wb") as file:
        arrays: dict[str, Any] = positions.arrays()
        np.savez(file, about=np.array(json.dumps(about)), **arrays)
    unfinished.replace(path)


def load(path: Path) -> Positions:
    with np.load(path, allow_pickle=False) as file:
        about = json.loads(str(file["about"]))
        for name, ours in (("format", FORMAT), ("encoding", ENCODING), ("ruleset", RULESET)):
            if about[name] != ours:
                raise DatasetError(f"{path}: {name} is {about[name]}, not {ours}")
        arrays = {name: file[name] for name in _DTYPES}
    return _checked(Positions(**arrays, sources=about["sources"]))


def _checked(data: Positions) -> Positions:
    """Nothing in it can make training fail later, or point to another position's moves."""
    count = len(data)
    for name, array in data.arrays().items():
        if array.dtype != _DTYPES[name]:
            raise DatasetError(f"{name}: {array.dtype}")
    shapes = {name: array.shape for name, array in data.arrays().items()}
    if (shapes["board"], shapes["value"]) != ((count, SQUARES), (count, 3)) or any(
        shapes[name] != (count,) for name in ("flags", "halfmove", "played", "game", "ply")
    ):
        raise DatasetError("not as many of everything")
    if count == 0:
        raise DatasetError("no positions")
    if shapes["first"] != (count + 1,) or shapes["moves"] != shapes["chances"]:
        raise DatasetError("moves that belong to no position")
    legal = np.diff(data.first)
    if data.first[0] != 0 or data.first[-1] != len(data.moves) or legal.min() < 1:
        raise DatasetError("moves that belong to no position")
    if legal.max() > MAX_MOVES:
        raise DatasetError(f"{legal.max()} legal moves")
    if data.moves.min() < 0 or data.moves.max() >= POLICY_SIZE or data.board.max() > 14:
        raise DatasetError("not in this encoding")
    if data.halfmove.max() >= MAX_HALFMOVE:
        raise DatasetError("a position after the end of its game")
    if data.game.min() < 0 or data.game.max() >= len(data.keys):
        raise DatasetError("a position of no game")
    starts = data.first[:-1]
    if not np.logical_or.reduceat(data.moves == np.repeat(data.played, legal), starts).all():
        raise DatasetError("a move was played that is not legal")
    sums = (
        np.add.reduceat(data.chances.astype(np.float32), starts),
        data.value.sum(1, dtype=np.float32),
    )
    for name, chances, total in zip(
        ("chances", "value"), (data.chances, data.value), sums, strict=True
    ):
        # 16 bits are not exact. Written so that it also refuses what is not a number.
        if not (chances.min() >= 0 and ((total == 0) | (abs(total - 1) < 0.01)).all()):
            raise DatasetError(f"{name} that do not add up to 1")
    return data


def read_games(paths: Iterable[Path]) -> Iterator[GameRecord]:
    """Checks every game by playing it again."""
    for path in paths:
        with path.open(encoding="utf-8") as lines:
            for number, line in enumerate(lines, 1):
                try:
                    yield parse_record(line)
                except ValueError as error:
                    raise DatasetError(f"{path}, line {number}: {error}") from error


def summary(data: Positions) -> str:
    size = sum(array.nbytes for array in data.arrays().values())
    known = data.value.sum(1) > 0
    again = len(data.keys) - len(np.unique(data.keys))
    legal = np.diff(data.first)
    return (
        f"{len(data):,} positions of {len(data.keys):,} games ({again} of them not new), "
        f"{size / len(data):.0f} bytes each\n"
        f"{legal.mean():.1f} legal moves on average, at most {legal.max()}\n"
        f"{known.mean():.0%} with a value, {data.held_back().mean():.1%} held back"
    )


def main() -> None:
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    out, *games = map(Path, sys.argv[1:])
    data = from_games(read_games(games))
    save(data, out)
    print(summary(data))


if __name__ == "__main__":
    main()
