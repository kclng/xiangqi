import os
import shutil
import subprocess
from itertools import zip_longest

import pytest

from xiangqi.board import (
    CHARIOT,
    RED,
    Position,
    make_piece,
    parse_move,
    parse_square,
    perft,
)
from xiangqi.fen import format_fen, initial_position, parse_fen
from xiangqi.game import DRAW, RED_WIN, Game, GameStatus
from xiangqi.playouts import FIXTURES, playouts
from xiangqi.record import read_record, to_record


def test_illegal_and_senseless_moves_are_refused():
    game = Game()
    with pytest.raises(ValueError, match="illegal move"):
        game.push(parse_move("a0a5"))
    for text in ("a0a0", "a0", "j0a0", "a0a10", "A0a1", "a٠a1", ""):
        with pytest.raises(ValueError):
            parse_move(text)
    with pytest.raises(ValueError):
        parse_square("e")
    with pytest.raises(IndexError):
        game.pop()
    with pytest.raises(ValueError):
        perft(game.position, -1)
    for cap in (0, -1, True, 2.5, 300.0, "300", 2**53):
        with pytest.raises(ValueError, match="ply cap"):
            Game(ply_cap=cap)


def test_move_numbers_end_where_a_fen_does():
    last = Game(parse_fen("3k5/9/9/9/9/9/9/9/r8/4K4 b - - 0 999999").position)
    with pytest.raises(ValueError, match="move number"):
        last.push(parse_move("a1a2"))
    assert last.moves == ()


def test_pop_takes_back_exactly_one_move():
    game = Game()
    game.push(parse_move("h2e2"))
    fen = format_fen(game.position)
    for move in ("h9g7", "h0g2"):
        game.push(parse_move(move))
    assert game.pop() == parse_move("h0g2")
    game.pop()
    assert format_fen(game.position) == fen
    assert game.occurrences == 1


def test_a_general_is_never_taken():
    """Also on a board that no FEN describes: here Black is in check, with Red to move."""
    board = bytearray(initial_position().board)
    board[parse_square("e8")] = make_piece(CHARIOT, RED)
    position = Position(bytes(board), RED)
    assert parse_move("e8e9") not in position.legal_moves
    assert parse_move("e8e7") in position.legal_moves


def test_a_record_is_only_written_if_it_can_be_read_again():
    game = Game()
    game.push(parse_move("h2e2"))
    provenance = {"bots": ["a", "b"]}
    resigned = GameStatus(RED_WIN, "resignation")
    record = to_record(game, provenance, resigned)
    provenance["bots"].append("c")
    assert record["provenance"] == {"bots": ["a", "b"]}
    read = read_record(record)
    assert read.status == resigned
    record["provenance"]["bots"].append("c")
    assert read.provenance == {"bots": ["a", "b"]}

    for status in (
        GameStatus(DRAW, "checkmate"),
        GameStatus(RED_WIN, "agreement"),
        GameStatus(RED_WIN, "checkmate"),
        GameStatus(DRAW, None),
    ):
        with pytest.raises(ValueError):
            to_record(game, {}, status)
    over = Game(parse_fen("3k5/9/9/9/9/9/9/9/9/4K4 w - - 120 90").position)
    with pytest.raises(ValueError):
        to_record(over, {}, resigned)
    for senseless in ([], None, {"x": float("inf")}, {"x": object()}):
        with pytest.raises((ValueError, TypeError)):
            to_record(game, senseless)


def test_random_games_go_as_in_the_typescript_engine():
    """Needs Node and `npm run build -w @xiangqi/engine`. More games: PLAYOUT_ROUNDS=25."""
    root = FIXTURES.parents[1]
    rounds = int(os.environ.get("PLAYOUT_ROUNDS", "4"))
    node = shutil.which("node")
    assert node, "Node is needed for this test"
    run = subprocess.run(
        [node, str(root / "scripts" / "playouts.mjs"), str(rounds)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    assert run.returncode == 0, run.stderr
    theirs = run.stdout.splitlines()
    before = "the start"
    for ours, other in zip_longest(playouts(rounds), theirs):
        # Every line starts with the number of the game and the last move.
        assert ours == other, f"after: {before}"
        before = ours
    # All the ways a game can end by the rules have come up.
    reasons = {line.split(" ")[-2] for line in theirs}
    assert reasons >= {
        "checkmate",
        "stalemate",
        "perpetual_check",
        "repetition",
        "no_capture",
        "ply_cap",
    }
