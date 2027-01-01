import os
import shutil
import subprocess
from itertools import zip_longest

import pytest

from xiangqi.board import parse_move, parse_square
from xiangqi.fen import format_fen, parse_fen
from xiangqi.game import Game
from xiangqi.playouts import FIXTURES, playouts


def test_illegal_and_senseless_moves_are_refused():
    game = Game()
    with pytest.raises(ValueError, match="illegal move: a0a5"):
        game.push(parse_move("a0a5"))
    for text in ("a0a0", "a0", "j0a0", "a0a10", "A0a1", "a٠a1", ""):
        with pytest.raises(ValueError):
            parse_move(text)
    with pytest.raises(ValueError):
        parse_square("e")
    with pytest.raises(IndexError):
        game.pop()
    with pytest.raises(ValueError):
        Game(ply_cap=0)


def test_move_numbers_end_where_a_fen_does():
    last = Game(parse_fen("3k5/9/9/9/9/9/9/9/r8/4K4 b - - 0 999999").position)
    with pytest.raises(ValueError, match="move number"):
        last.push(parse_move("a1a2"))
    assert last.moves == []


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
    for number, (ours, other) in enumerate(zip_longest(playouts(rounds), theirs), 1):
        assert ours == other, f"line {number}"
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
