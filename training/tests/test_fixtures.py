"""Every shared fixture, as in the TypeScript engine (shared/fixtures/README.md)."""

import json

import pytest

from xiangqi.board import (
    Position,
    color_swap,
    format_move,
    mirror,
    mirror_move,
    parse_move,
    perft,
    swap_move,
)
from xiangqi.fen import FenError, format_fen, parse_fen
from xiangqi.game import BLACK_WIN, ONGOING, RED_WIN, Game
from xiangqi.playouts import FIXTURES
from xiangqi.record import CONTRACT_VERSION, RecordError, parse_record, read_record, to_record


def load(kind: str, field: str = "cases") -> list[dict]:
    data = json.loads((FIXTURES / f"{kind}.json").read_text("utf-8"))
    assert data["schema"] == f"xiangqi-fixtures/{kind}"
    assert data["fixture_schema_version"] == 1
    # Only these have changed since version 0.
    assert data["contract_version"] == (1 if kind in ("record", "encoding") else 0)
    cases = data[field]
    assert cases and all(case["provenance"]["source"] for case in cases)
    ids = [case.get("id", case.get("move")) for case in cases]
    assert len(set(ids)) == len(ids)
    return cases


def cases(kind: str, field: str = "cases"):
    return pytest.mark.parametrize(
        "case", load(kind, field), ids=lambda case: case.get("id", case.get("move"))
    )


def read(case: dict, field: str) -> Position:
    return parse_fen(case[field], permissive=case.get("fen_mode") == "permissive").position


# Each way to turn a position around, with the same for a move.
TURNED = pytest.mark.parametrize(
    ("turned", "turned_move"), [(mirror, mirror_move), (color_swap, swap_move)]
)


def turn(move: str, turned_move) -> str:
    return format_move(turned_move(parse_move(move)))


@cases("fen")
def test_fen(case):
    permissive = case["mode"] == "permissive"
    if case["expect"] == "reject":
        with pytest.raises(FenError):
            parse_fen(case["input"], permissive=permissive)
        return
    parsed = parse_fen(case["input"], permissive=permissive)
    assert format_fen(parsed.position) == case["canonical"]
    assert [kind for kind, _ in parsed.normalizations] == case["normalizations"]
    assert all(detail for _, detail in parsed.normalizations)


@cases("movegen")
def test_legal_moves(case):
    position = read(case, "fen")
    assert position.in_check == case["in_check"]
    assert sorted(map(format_move, position.legal_moves)) == case["legal_moves"]


@TURNED
@cases("movegen")
def test_legal_moves_when_turned_around(case, turned, turned_move):
    position = turned(read(case, "fen"))
    assert position.in_check == case["in_check"]
    assert {format_move(move) for move in position.legal_moves} == {
        turn(move, turned_move) for move in case["legal_moves"]
    }


@pytest.mark.parametrize(
    ("fen", "depth", "count"),
    [
        pytest.param(case["fen"], int(depth), count, id=f"{case['id']}-{depth}")
        for case in load("perft")
        for depth, count in case["depths"].items()
    ],
)
def test_perft(fen, depth, count):
    assert perft(parse_fen(fen).position, depth) == count


@cases("transforms", "positions")
def test_transformed_position(case):
    position = read(case, "fen")
    assert format_fen(mirror(position)) == case["mirror"]
    assert format_fen(color_swap(position)) == case["color_swap"]


@cases("transforms", "moves")
def test_transformed_move(case):
    assert turn(case["move"], mirror_move) == case["mirror"]
    assert turn(case["move"], swap_move) == case["color_swap"]


def check_game(case: dict, game: Game, moves: list[str], fens: list[str], result: str) -> None:
    for move, fen in zip(moves, fens, strict=True):
        assert game.status == (ONGOING, None)
        game.push(parse_move(move))
        assert format_fen(game.position) == fen
    assert game.status == (result, case["reason"])
    assert game.position.in_check == case["in_check"]
    assert game.occurrences == case["occurrences"]
    if game.is_over:
        assert game.legal_moves == ()


@cases("game")
def test_game(case):
    game = Game(read(case, "initial_fen"), case["ply_cap"])
    before = (game.status, game.occurrences)
    check_game(case, game, case["moves_iccs"], case["fens"], case["result"])
    # Taking everything back leads to the same start, and from there to the same end.
    while game.moves:
        game.pop()
    assert (game.status, game.occurrences) == before
    check_game(case, game, case["moves_iccs"], case["fens"], case["result"])


@TURNED
@cases("game")
def test_game_when_turned_around(case, turned, turned_move):
    swapped = {RED_WIN: BLACK_WIN, BLACK_WIN: RED_WIN} if turned is color_swap else {}
    check_game(
        case,
        Game(turned(read(case, "initial_fen")), case["ply_cap"]),
        [turn(move, turned_move) for move in case["moves_iccs"]],
        # After a color swap, the fullmove number goes up at other times (contract §2.4).
        _fens(case, turned),
        swapped.get(case["result"], case["result"]),
    )


def _fens(case: dict, turned) -> list[str]:
    fens = [format_fen(turned(parse_fen(fen, permissive=True).position)) for fen in case["fens"]]
    if turned is mirror:
        return fens
    fullmove = parse_fen(case["initial_fen"], permissive=True).position.fullmove
    numbered = []
    for fen in fens:
        fields = fen.split(" ")
        fullmove += fields[1] == "w"
        numbered.append(" ".join([*fields[:-1], str(fullmove)]))
    return numbered


@cases("record")
def test_record(case):
    if case["expect"] == "reject":
        with pytest.raises(RecordError) as error:
            read_record(case["record"])
        assert error.value.field == case["field"]
        return
    game, status, provenance = read_record(case["record"])
    written = to_record(game, provenance, status)
    assert written == {**case["record"], "contract_version": CONTRACT_VERSION}
    assert read_record(json.loads(json.dumps(written))).status == status


def test_record_text_that_is_not_json():
    record = json.dumps(to_record(Game(), {}))
    assert parse_record(record).status == (ONGOING, None)
    with pytest.raises(RecordError):
        parse_record(record.replace("{}", '{"x": NaN}'))
