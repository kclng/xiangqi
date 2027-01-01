"""The encoding of contract §7. The random games compare it with TypeScript as well."""

import json

import encoding_fixture
import numpy as np
import pytest
from test_fixtures import cases

from xiangqi.board import (
    BLACK,
    RED,
    color_swap,
    format_move,
    mirror,
    mirror_move,
    parse_move,
    parse_square,
    swap_move,
)
from xiangqi.encoding import (
    ENCODING,
    MIRRORED_POLICY,
    PLANES,
    POLICY_SIZE,
    Value,
    encode,
    mirror_planes,
    policy_index,
    policy_move,
    value_index,
    value_target,
)
from xiangqi.fen import parse_fen
from xiangqi.game import BLACK_WIN, DRAW, ONGOING, RED_WIN, Game, GameStatus
from xiangqi.playouts import FIXTURES


def play(case, turned=lambda position: position, turned_move=lambda move: move) -> Game:
    game = Game(turned(parse_fen(case["initial_fen"]).position))
    for move in case["moves_iccs"]:
        game.push(turned_move(parse_move(move)))
    return game


def policy(game: Game) -> dict:
    return {move: policy_index(move, game.position.side) for move in game.legal_moves}


def test_the_fixtures_are_what_their_script_makes():
    assert encoding_fixture.PATH.read_text("utf-8") == encoding_fixture.fixture()


def test_the_fixtures_are_for_this_encoding():
    data = json.loads((FIXTURES / "encoding.json").read_text("utf-8"))
    assert data["encoding"] == ENCODING


@cases("encoding")
def test_encoding(case):
    game = play(case)
    expected = np.zeros(PLANES * 90, np.float32)
    expected[case["ones"]] = 1
    expected[14 * 90 : 15 * 90] = case["repeated"]
    expected[15 * 90 : 16 * 90] = case["own_checks"]
    expected[16 * 90 : 17 * 90] = case["their_checks"]
    expected[17 * 90 :] = case["halfmove"] / 120
    planes = encode(game)
    assert (planes.shape, planes.dtype) == ((18, 10, 9), np.float32)
    assert np.array_equal(planes.reshape(-1), expected)
    assert {format_move(move): index for move, index in policy(game).items()} == case["policy"]
    squares = [
        plane * 90 + parse_square(name)
        for plane, names in enumerate(case["pieces"])
        for name in names
    ]
    assert sorted(squares) == case["ones"]


@cases("encoding")
def test_mirrored_training_data_is_right(case):
    """As if the mirrored game had been played."""
    game, other = play(case), play(case, mirror, mirror_move)
    assert np.array_equal(mirror_planes(encode(game)), encode(other))
    for move, index in policy(game).items():
        assert MIRRORED_POLICY[index] == policy(other)[mirror_move(move)]


@cases("encoding")
def test_both_colors_look_the_same(case):
    game, other = play(case), play(case, color_swap, swap_move)
    assert np.array_equal(encode(game), encode(other))
    for move, index in policy(game).items():
        assert index == policy(other)[swap_move(move)]


def test_every_pair_of_squares_has_its_own_index():
    for side in (RED, BLACK):
        assert all(policy_index(policy_move(i, side), side) == i for i in range(POLICY_SIZE))
    assert np.array_equal(MIRRORED_POLICY[MIRRORED_POLICY], np.arange(POLICY_SIZE))
    for index in (-1, POLICY_SIZE):
        with pytest.raises(ValueError, match="policy index"):
            policy_move(index, RED)
    with pytest.raises(ValueError, match="not a move"):
        policy_index((0, 90), RED)


def test_mirroring_leaves_the_original_alone():
    planes = encode(Game())
    before = planes.copy()
    mirror_planes(planes)[:] = 9
    assert np.array_equal(planes, before)
    both = mirror_planes(np.stack([planes, planes]))
    assert np.array_equal(both[1], mirror_planes(planes))
    with pytest.raises(ValueError, match="encoded"):
        mirror_planes(planes.reshape(-1))


def test_only_the_rules_say_what_a_position_is_worth():
    assert value_target(GameStatus(RED_WIN, "checkmate"), RED) == Value.WIN
    assert value_target(GameStatus(RED_WIN, "perpetual_check"), BLACK) == Value.LOSS
    assert value_target(GameStatus(DRAW, "no_capture"), BLACK) == Value.DRAW
    for status in (
        GameStatus(ONGOING, None),
        GameStatus(RED_WIN, "resignation"),
        GameStatus(DRAW, "agreement"),
        GameStatus(DRAW, "ply_cap"),
    ):
        assert value_target(status, RED) is None


@cases("encoding", "values")
def test_value(case):
    side = RED if case["side"] == "red" else BLACK
    assert value_index(case["result"], side) == case["index"]


def test_a_finished_game_has_no_encoding_and_an_unfinished_one_no_value():
    assert {RED_WIN, BLACK_WIN, DRAW} == {case["result"] for case in values()}
    with pytest.raises(ValueError, match="finished"):
        value_index(ONGOING, RED)
    with pytest.raises(ValueError, match="over"):
        encode(Game(parse_fen("3k5/9/9/9/9/9/9/9/9/4K4 w - - 120 90").position))


def values() -> list[dict]:
    return json.loads((FIXTURES / "encoding.json").read_text("utf-8"))["values"]
