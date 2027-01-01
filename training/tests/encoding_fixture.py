"""Makes `shared/fixtures/encoding.json`: `python training/tests/encoding_fixture.py`.

Written from contract §7 and not from the code it is for: it turns the text of a FEN and the
names of squares into numbers, and uses nothing from `encoding.py`. The FEN after the moves, the
legal moves and the repetitions come from the rules, which have fixtures of their own.
"""

import json
from typing import Any

from xiangqi.board import format_move, parse_move
from xiangqi.fen import INITIAL_FEN, format_fen, parse_fen
from xiangqi.game import Game
from xiangqi.playouts import FIXTURES

PATH = FIXTURES / "encoding.json"
LETTERS = "KABNRCP"

# Id, FEN, moves, who gave check with every move since the position last came up (the side to
# move, the other side), and a note.
CASES: list[tuple[str, str, str, tuple[bool, bool], str]] = [
    ("initial", INITIAL_FEN, "", (False, False), "the initial position"),
    (
        "black-to-move",
        INITIAL_FEN,
        "h2e2",
        (False, False),
        "after one move, Black sees the board from its own side",
    ),
    (
        "few-pieces-black",
        "3k5/9/9/P8/8r/9/9/9/9/4K4 b - - 7 30",
        "",
        (False, False),
        "asymmetric, Black to move, counter at 7",
    ),
    (
        "few-pieces-red",
        "4k4/9/9/9/9/8R/p8/9/9/3K5 w - - 7 30",
        "",
        (False, False),
        "the same with the colors swapped, so the same planes",
    ),
    (
        "few-pieces-mirrored",
        "5k3/9/9/8P/r8/9/9/9/9/4K4 b - - 7 30",
        "",
        (False, False),
        "the first one of these, left and right exchanged",
    ),
    (
        "repeated",
        INITIAL_FEN,
        "b0c2 b9c7 c2b0 c7b9",
        (False, False),
        "the initial position for the second time",
    ),
    (
        "repeated-black",
        INITIAL_FEN,
        "h2e2 b9c7 e2h2 c7b9 h2e2",
        (False, False),
        "Black to move, for the second time",
    ),
    ("capture-resets", INITIAL_FEN, "h2h9", (False, False), "a capture sets the counter back to 0"),
    (
        "counter-at-119",
        "3k5/9/9/9/4c4/9/9/9/4A4/2BAK4 w - - 119 90",
        "",
        (False, False),
        "one ply before the draw, and so the highest that is encoded",
    ),
    (
        "own-checks",
        "5k3/9/9/9/9/9/9/9/4R4/3K5 w - - 0 1",
        "e1f1 f9e9 f1e1 e9f9",
        (True, False),
        "Red, to move, has given check with every move: once more around, and it loses",
    ),
    (
        "their-checks",
        "5k3/9/9/9/9/9/9/9/5R3/3K5 b - - 0 1",
        "f9e9 f1e1 e9f9 e1f1",
        (False, True),
        "the same seen by Black, which wins if this goes on",
    ),
    (
        "checks-by-both",
        "3k5/9/4r4/3c5/9/3R5/9/9/4K4/3C5 w - - 0 1",
        "d4e4 d6e6 e4d4 e6d6",
        (True, True),
        "both sides have given check with every move, which would be a draw",
    ),
    (
        "some-checks",
        "5k3/9/9/9/9/9/9/9/6R2/3K5 w - - 0 1",
        "g1f1 f9e9 f1g1 e9f9",
        (False, False),
        "Red has given check with one of two moves",
    ),
    (
        "checks-without-repetition",
        "5k3/9/9/9/9/9/9/9/4R4/3K5 w - - 0 1",
        "e1f1 f9e9",
        (False, False),
        "Red has given check with its only move, but the position is new",
    ),
]

# Worked out with pen and paper: the numbers of the planes, and of some moves.
BY_HAND: dict[str, tuple[list[int], dict[str, int]]] = {
    # Plane by plane: 1 general, 2 advisors, 2 elephants, 2 horses, 2 chariots, 2 cannons and
    # 5 soldiers, for each side.
    "initial": (
        [
            *(4, 93, 95, 182, 186, 271, 277, 360, 368, 469, 475, 567, 569, 571, 573, 575),
            *(715, 804, 806, 893, 897, 982, 988, 1071, 1079, 1144, 1150),
            *(1224, 1226, 1228, 1230, 1232),
        ],
        {"h2e2": 2_005, "b0c2": 1_801},
    ),
    "few-pieces-black": ([3, 404, 715, 1197], {"i5i0": 8_054, "d9d8": 1_083}),
    "few-pieces-red": ([3, 404, 715, 1197], {"i4i9": 8_054, "d0d1": 1_083}),
    "few-pieces-mirrored": ([5, 396, 715, 1205], {"a5a0": 7_326}),
}


def _number(square: str) -> int:
    return int(square[1]) * 9 + "abcdefghi".index(square[0])


def _turned(square: str) -> str:
    return f"{square[0]}{9 - int(square[1])}"


def _case(name: str, start: str, text: str, checks: tuple[bool, bool], note: str) -> dict[str, Any]:
    game = Game(parse_fen(start).position)
    for move in text.split():
        game.push(parse_move(move))
    assert not game.is_over
    board, side, _, _, halfmove, _ = format_fen(game.position).split(" ")
    rows = board.split("/")
    if side == "b":
        # Now the side to move has the capital letters, and its back rank comes last.
        rows = [row.swapcase() for row in reversed(rows)]
    squares: dict[str, list[str]] = {letter: [] for letter in LETTERS + LETTERS.lower()}
    for down, row in enumerate(rows):
        file = 0
        for char in row:
            if char.isdigit():
                file += int(char)
            else:
                squares[char].append(f"{'abcdefghi'[file]}{9 - down}")
                file += 1
    policy = {}
    for move in sorted(format_move(move) for move in game.legal_moves):
        start_square, to = move[:2], move[2:]
        if side == "b":
            start_square, to = _turned(start_square), _turned(to)
        policy[move] = _number(to) * 90 + _number(start_square)
    ones = sorted(
        plane * 90 + _number(square)
        for plane, names in enumerate(squares.values())
        for square in names
    )
    if name in BY_HAND:
        planes, moves = BY_HAND[name]
        assert ones == planes, name
        assert moves.items() <= policy.items(), name
    return {
        "id": name,
        "initial_fen": start,
        "moves_iccs": text.split(),
        "note": note,
        "pieces": [sorted(names) for names in squares.values()],
        "ones": ones,
        "repeated": game.occurrences > 1,
        "own_checks": checks[0],
        "their_checks": checks[1],
        "halfmove": int(halfmove),
        "policy": policy,
        "provenance": {
            "kind": "handcrafted" if name in BY_HAND else "generated",
            "source": "training/tests/encoding_fixture.py"
            + (", planes and some moves also by hand" if name in BY_HAND else ""),
        },
    }


def _format(value: Any, indent: str = "") -> str:
    """JSON with lists and maps of plain values on one line."""
    inner = indent + "  "
    if isinstance(value, dict) and not all(type(item) is int for item in value.values()):
        lines = [f"{inner}{json.dumps(key)}: {_format(item, inner)}" for key, item in value.items()]
        return "{\n" + ",\n".join(lines) + f"\n{indent}}}"
    if isinstance(value, list) and any(isinstance(item, dict | list) for item in value):
        return "[\n" + ",\n".join(inner + _format(item, inner) for item in value) + f"\n{indent}]"
    return json.dumps(value, ensure_ascii=False)


def fixture() -> str:
    results = [("red_win", 0, 2), ("draw", 1, 1), ("black_win", 2, 0)]
    values = [
        {
            "id": f"{result}-{side}",
            "result": result,
            "side": side,
            "index": index,
            "provenance": {"kind": "handcrafted", "source": "contract §7.4"},
        }
        for result, red, black in results
        for side, index in (("red", red), ("black", black))
    ]
    data = {
        "schema": "xiangqi-fixtures/encoding",
        "fixture_schema_version": 1,
        "contract_version": 1,
        "encoding": "planes-v1",
        "description": "What a network sees in an ongoing game, and the numbers of its answers "
        "(contract §7). Squares in pieces are as the side to move sees the board; moves in "
        "policy are in normal ICCS.",
        "cases": [_case(*case) for case in CASES],
        "values": values,
    }
    return _format(data) + "\n"


if __name__ == "__main__":
    PATH.write_text(fixture(), "utf-8")
