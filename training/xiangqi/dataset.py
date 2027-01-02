"""Training data: positions, the moves to learn, and how the games ended.

    python -m xiangqi.dataset data/games.npz data/games.jsonl [more.jsonl ...]

makes it from game records (contract §6), one on each line. With `--learn-from code-medium`, only
the moves of that player are there to learn. With `--teacher scores.jsonl`, from
`evaluation/src/label.ts`, half of the chances are the teacher's over all legal moves. A position
takes about 250 bytes, where its planes would take 6,480. `batches.py` turns positions into planes
again.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from collections import Counter
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass, fields
from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import NDArray

from .board import BLACK, FILES, MAX_HALFMOVE, SQUARES, format_move
from .encoding import (
    ENCODING,
    MIRRORED_POLICY,
    POLICY_SIZE,
    policy_index,
    seen_board,
    value_target,
)
from .files import replace_file
from .game import RULESET
from .record import GameRecord, parse_record
from .results import source_text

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
    # For every game: the same for the same board and moves, also if they were mirrored.
    keys: NDArray[np.uint64]
    # For every game, which of `sources` it is from. To leave some out later, or to look up under
    # what license they are.
    source: NDArray[np.int32]
    # Whatever the records of the games say about that, each only once.
    sources: list[dict[str, Any]]

    def __len__(self) -> int:
        return len(self.board)

    def arrays(self) -> dict[str, NDArray[Any]]:
        return {f.name: getattr(self, f.name) for f in fields(self) if f.name != "sources"}

    def held_back(self) -> NDArray[np.bool_]:
        """For every position, whether its game is one not to train with.

        It only depends on the game. So it stays the same when more games come in, and the same
        game can never be on both sides. Games that are only alike can: two with the same opening
        share some positions. So how well it does on them says a little too much.
        """
        return (self.keys % np.uint64(_HELD_BACK) == 0)[self.game]

    def digest(self) -> str:
        """To tell whether two runs had exactly the same data."""
        digest = hashlib.sha256()
        for name, array in self.arrays().items():
            digest.update(f"{name} {array.dtype} {array.shape}".encode())
            digest.update(np.ascontiguousarray(array).data)
        digest.update(json.dumps(self.sources, sort_keys=True).encode())
        return digest.hexdigest()

    def only(self, games: NDArray[np.bool_]) -> Positions:
        """Without the games that are False."""
        rows = games[self.game]
        legal = np.diff(self.first)
        arrays = {name: array[rows] for name, array in self.arrays().items() if name in _BY_ROW}
        arrays["game"] = (np.cumsum(games) - 1)[arrays["game"]]
        arrays["first"] = np.concatenate([[0], np.cumsum(legal[rows])])
        for name in ("moves", "chances"):
            arrays[name] = self.arrays()[name][np.repeat(rows, legal)]
        arrays["keys"] = self.keys[games]
        used, arrays["source"] = np.unique(self.source[games], return_inverse=True)
        typed = {name: arrays[name].astype(kind, copy=False) for name, kind in _DTYPES.items()}
        return _checked(Positions(**typed, sources=[self.sources[i] for i in used]))

    def games_by_source(self) -> list[tuple[dict[str, Any], int]]:
        """How many games are from where, most first. Games that differ only in their `seed` or
        `opening` are from the same place."""
        found: Counter[str] = Counter()
        for i, count in enumerate(np.bincount(self.source, minlength=len(self.sources))):
            source = self.sources[i]
            place = {name: x for name, x in source.items() if name not in ("seed", "opening")}
            found[json.dumps(place, sort_keys=True)] += int(count)
        return [(json.loads(place), count) for place, count in found.most_common()]


@dataclass(frozen=True)
class Teacher:
    """Scores of every move, from `evaluation/src/label.ts`: one list for each game, in order.

    The chances to learn are then `share` for the move that was played, and the rest as
    softmax(score / temperature) over all legal moves. With `won`, only the move that was played
    where the best score is that much or more: there most moves keep a won game won, as far as a
    shallow search can see, and its chances would say that any of them will do.
    """

    games: Iterable[list[dict[str, float]]]
    temperature: float = 20.0
    share: float = 0.5
    won: float | None = None


def _taught(
    teacher: Teacher, scores: dict[str, float], legal: dict[int, str], played: int
) -> list[float]:
    """In the order of the sorted policy indices of `legal`."""
    indices = sorted(legal)
    if set(scores) != set(legal.values()):
        raise DatasetError("the teacher scored other moves than the legal ones")
    one = np.array([float(i == played) for i in indices])
    found = np.array([scores[legal[i]] for i in indices], np.float64)
    if teacher.won is not None and found.max() >= teacher.won:
        return list(one)
    soft = np.exp((found - found.max()) / teacher.temperature)
    soft /= soft.sum()
    return list(teacher.share * one + (1 - teacher.share) * soft)


def from_games(
    records: Iterable[GameRecord], learn_from: str | None = None, teacher: Teacher | None = None
) -> Positions:
    """Every position in which a move was played, with that move as the one to learn.

    With `learn_from`, only the moves of the player of that name, as the record's provenance
    gives it for each side: the positions of the other one have no move to learn. With `teacher`,
    its chances instead of only the move that was played. A game that was there already is left
    out, or it would count twice. That is also one that is only mirrored. Uses up the games: their
    moves are taken back.
    """
    sources: dict[str, int] = {}
    columns: dict[str, list[Any]] = {f.name: [] for f in fields(Positions)}
    columns["first"].append(0)
    taught = iter(teacher.games) if teacher else None
    for number, (game, status, provenance) in enumerate(records):
        rows = []
        scores = next(taught) if taught else None
        if scores is not None and len(scores) != len(game.moves):
            raise DatasetError(f"game {number + 1}: the teacher has another number of positions")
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
            names = {policy_index(each, side): format_move(each) for each in game.legal_moves}
            legal = sorted(names)
            played = policy_index(move, side)
            player = provenance.get("black" if side == BLACK else "red")
            if learn_from is not None and player != learn_from:
                chances = [0.0] * len(legal)
            elif teacher is not None and scores is not None:
                chances = _taught(teacher, scores[len(game.moves)], names, played)
            else:
                chances = [float(index == played) for index in legal]
            rows.append((seen_board(game.position), flags, value, played, legal, chances))
        rows.reverse()
        halfmove = game.position.halfmove
        for ply, (board, flags, value, played, legal, chances) in enumerate(rows):
            columns["board"].append(board)
            columns["flags"].append(flags)
            columns["halfmove"].append(halfmove)
            columns["value"].append(value)
            columns["played"].append(played)
            columns["game"].append(number)
            columns["ply"].append(ply)
            columns["first"].append(columns["first"][-1] + len(legal))
            columns["moves"].extend(legal)
            columns["chances"].extend(chances)
            taken = board[played // SQUARES] != 0
            halfmove = 0 if taken else halfmove + 1
        columns["keys"].append(_key([row[0] for row in rows[:1]], [row[3] for row in rows]))
        text = json.dumps(provenance, sort_keys=True)
        columns["source"].append(sources.setdefault(text, len(sources)))
    arrays = {name: np.array(columns[name], dtype) for name, dtype in _DTYPES.items()}
    arrays["board"] = arrays["board"].reshape(-1, SQUARES)
    arrays["value"] = arrays["value"].reshape(-1, 3)
    return each_once(_checked(Positions(**arrays, sources=[json.loads(x) for x in sources])))


def each_once(data: Positions) -> Positions:
    """Every game only once.

    Of two that are the same, the one that says more: about more positions how to play them or what
    their chances are, and then the one with the longer account of where it is from. Else the first.
    """
    # The counter at the start is not in the key, so that games that differ only there are never on
    # both sides of `held_back`. But they are not the same.
    games, starts = np.unique(data.game, return_index=True)
    counters = np.zeros(len(data.keys), np.uint64)
    counters[games] = data.halfmove[starts]
    _, same = np.unique(np.stack([data.keys, counters]), axis=1, return_inverse=True)
    if same.max() + 1 == len(data.keys):
        return data
    starts = data.first[:-1]
    # More than one move with a chance says more than only which one was played.
    choices = np.add.reduceat((data.chances > 0).astype(np.int64), starts)
    said = np.minimum(choices, 2) + (data.value.sum(1) > 0)
    says = np.bincount(data.game, said, len(data.keys))
    account = np.array([len(json.dumps(source)) for source in data.sources])[data.source]
    # By game, and then the one that says most first. What is equal stays in order.
    order = np.lexsort((-account, -says, same))
    best = np.ones(len(order), np.bool_)
    best[1:] = same[order[1:]] != same[order[:-1]]
    kept = np.zeros(len(data.keys), np.bool_)
    kept[order[best]] = True
    return data.only(kept)


_BY_ROW = ("board", "flags", "halfmove", "value", "played", "game", "ply")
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
    "source": np.int32,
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
    """All positions of all parts, one part after the other. Every game only once (`each_once`)."""
    if len(parts) == 1:
        return each_once(parts[0])
    arrays = {name: [part.arrays()[name] for part in parts] for name in _DTYPES}
    games = np.cumsum([0, *(len(part.keys) for part in parts)])
    moves = np.cumsum([0, *(len(part.moves) for part in parts)])
    arrays["game"] = [part.game + games[i] for i, part in enumerate(parts)]
    arrays["first"] = [part.first[:-1] + moves[i] for i, part in enumerate(parts)]
    arrays["first"].append(moves[-1:])
    places: dict[str, int] = {}
    arrays["source"] = []
    for part in parts:
        texts = [json.dumps(source, sort_keys=True) for source in part.sources]
        here = np.array([places.setdefault(text, len(places)) for text in texts])
        arrays["source"].append(here[part.source])
    sources = [json.loads(text) for text in places]
    joined = {name: np.concatenate(arrays[name]).astype(t) for name, t in _DTYPES.items()}
    return each_once(_checked(Positions(**joined, sources=sources)))


def save(positions: Positions, path: Path) -> None:
    about = {
        "format": FORMAT,
        "encoding": ENCODING,
        "ruleset": RULESET,
        "sources": positions.sources,
    }
    arrays: dict[str, Any] = positions.arrays()
    replace_file(path, lambda file: np.savez(file, about=np.array(json.dumps(about)), **arrays))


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
    if shapes["source"] != shapes["keys"] or not (
        0 <= data.source.min() and data.source.max() < len(data.sources)
    ):
        raise DatasetError("a game from nowhere")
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
    legal = np.diff(data.first)
    return (
        f"{len(data):,} positions of {len(data.keys):,} games, "
        f"{size / len(data):.0f} bytes each\n"
        f"{legal.mean():.1f} legal moves on average, at most {legal.max()}\n"
        f"{known.mean():.0%} with a value, {data.held_back().mean():.1%} held back\n"
        f"sha256 of the content: {data.digest()}\n"
        + "\n".join(
            f"{games:,} games: {source_text(source)}"
            for source, games in data.games_by_source()[:10]
        )
    )


def main(arguments: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("out", type=Path)
    parser.add_argument("games", type=Path, nargs="+")
    parser.add_argument("--learn-from", help="only the moves of this player")
    parser.add_argument("--teacher", type=Path, help="scores from evaluation/src/label.ts")
    parser.add_argument("--temperature", type=float, default=20.0, help="of the teacher's scores")
    parser.add_argument("--share", type=float, default=0.5, help="of the move that was played")
    parser.add_argument(
        "--won", type=float, help="only the move played where the best score is this or more"
    )
    options = parser.parse_args(arguments)
    out, games = options.out, options.games
    teacher = None
    if options.teacher:
        if len(games) != 1:
            raise SystemExit("a teacher's scores are for one file of games")
        with options.teacher.open(encoding="utf-8") as lines:
            teacher = Teacher(
                [json.loads(line) for line in lines],
                options.temperature,
                options.share,
                options.won,
            )
    given = 0

    def counted() -> Iterator[GameRecord]:
        # And not all at once, since there can be many.
        nonlocal given
        for record in read_games(games):
            given += 1
            yield record

    data = from_games(counted(), options.learn_from, teacher)
    save(data, out)
    print(summary(data))
    if given > len(data.keys):
        print(
            f"left out {given - len(data.keys):,} games that were there already. "
            "Of each, the one that says more stays"
        )


if __name__ == "__main__":
    main()
