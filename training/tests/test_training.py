"""The training data, batches of it, and the training loop."""

import json
import random
from dataclasses import replace
from itertools import pairwise

import numpy as np
import pytest
import torch

from xiangqi.batches import Batch, Data
from xiangqi.board import format_move, mirror, mirror_move, parse_move
from xiangqi.dataset import (
    MAX_MOVES,
    DatasetError,
    Positions,
    Teacher,
    from_games,
    join,
    load,
    save,
)
from xiangqi.dataset import main as make_dataset
from xiangqi.encoding import encode, mirror_planes, policy_index
from xiangqi.fen import parse_fen
from xiangqi.game import DRAW, RED_WIN, Game, GameStatus
from xiangqi.playouts import starts
from xiangqi.record import GameRecord, to_record
from xiangqi.train import (
    Losses,
    Run,
    Settings,
    learning_rate,
    losses,
    main,
    make_repeatable,
    means,
    saved_settings,
    train,
)

CPU = torch.device("cpu")
TINY = Settings(blocks=1, channels=8, steps=12, batch=32, warm_up=2)


@pytest.fixture(autouse=True, scope="module")
def repeatable():
    make_repeatable()
    threads = torch.get_num_threads()
    # For networks this small, more only get in each other's way.
    torch.set_num_threads(1)
    yield
    torch.set_num_threads(threads)
    torch.use_deterministic_algorithms(False)


def play(seed: int, start=None, width: int = 0, cap: int = 60) -> Game:
    """Random moves, or with a small `width` back and forth."""
    choose, game = random.Random(seed), Game(start, cap)
    while not game.is_over:
        game.push(choose.choice(sorted(game.legal_moves)[: width or None]))
    return game


def records(games: list[Game]) -> list[GameRecord]:
    return [GameRecord(game, game.status, {"seed": "any"}) for game in games]


@pytest.fixture(scope="module")
def positions() -> Positions:
    return from_games(records([play(seed) for seed in range(40)]))


def everything(data: Positions, mirrored: bool = False) -> Batch:
    rows = torch.arange(len(data))
    return Data(data, CPU).batch(rows, torch.full_like(rows, mirrored, dtype=torch.bool))


def test_a_batch_is_exactly_what_the_encoding_gives():
    games = [play(seed, start, 2, 30) for seed, start in enumerate(starts())]
    games = [game for game in games if game.moves]
    planes, moves, played = [], [], []
    for game in games:
        again = Game(game.positions[0], game.ply_cap)
        for move in game.moves:
            side = again.position.side
            planes.append(encode(again))
            moves.append({policy_index(each, side) for each in again.legal_moves})
            played.append(policy_index(move, side))
            again.push(move)
    data = from_games(records(games))
    batch, mirrored = everything(data), everything(data, mirrored=True)
    assert np.array_equal(batch.planes, np.stack(planes))
    # Every plane was needed for that.
    assert batch.planes.amax((0, 2, 3)).all()
    assert np.array_equal(mirrored.planes, mirror_planes(np.stack(planes)))
    for i, expected in enumerate(moves):
        assert set(batch.moves[i][batch.legal[i]].tolist()) == expected
        assert batch.moves[i][batch.chances[i] == 1].tolist() == [played[i]]
    assert (batch.chances.sum(1) == 1).all()


def test_every_counter_is_exact():
    games = []
    for halfmove in range(120):
        game = Game(parse_fen(f"4k4/9/9/9/5R3/9/9/9/9/3K5 w - - {halfmove} 1").position)
        game.push(parse_move("f5f6"))
        games.append(game)
    planes = [encode(Game(game.positions[0])) for game in games]
    assert np.array_equal(everything(from_games(records(games))).planes, np.stack(planes))


def test_a_mirrored_position_has_the_moves_of_the_mirrored_game():
    game = play(1)
    other = Game(mirror(game.positions[0]), game.ply_cap)
    for move in game.moves:
        other.push(mirror_move(move))
    data, swapped = (from_games(records([each])) for each in (game, other))
    ours, theirs = everything(data, mirrored=True), everything(swapped)
    assert torch.equal(ours.planes, theirs.planes)
    for i in range(len(data)):
        assert set(ours.moves[i][ours.legal[i]].tolist()) == set(
            theirs.moves[i][theirs.legal[i]].tolist()
        )
        played = (each.moves[i][each.chances[i] == 1].tolist() for each in (ours, theirs))
        assert next(played) == next(played)
    # It is the same game, so it may not be in training and held back at once.
    assert data.keys.tolist() == swapped.keys.tolist()


def test_only_games_that_the_rules_ended_have_a_value():
    def values(status: GameStatus) -> list[list[float]]:
        game = Game()
        for move in ("h2e2", "h9g7"):
            game.push(parse_move(move))
        return from_games([GameRecord(game, status, {})]).value.tolist()

    assert values(GameStatus(RED_WIN, "checkmate")) == [[1, 0, 0], [0, 0, 1]]
    assert values(GameStatus(DRAW, "repetition")) == [[0, 1, 0], [0, 1, 0]]
    for reason in ("resignation", "ply_cap", "agreement"):
        result = RED_WIN if reason == "resignation" else DRAW
        assert values(GameStatus(result, reason)) == [[0, 0, 0], [0, 0, 0]]


def test_data_can_be_saved_and_joined(positions, tmp_path):
    save(positions, tmp_path / "a.npz")
    again = load(tmp_path / "a.npz")
    assert again.digest() == positions.digest()
    assert again.sources == positions.sources == [{"seed": "any"}]

    other = from_games(records([play(99)]))
    both = join([positions, other])
    assert len(both) == len(positions) + len(other)
    assert both.sources == [{"seed": "any"}]
    count = len(positions)
    for ours, theirs in zip(everything(both), everything(other), strict=True):
        assert torch.equal(ours[count:], theirs)
    # A game stays where it was when others come in.
    assert np.array_equal(both.held_back()[:count], positions.held_back())


def test_every_game_can_be_told_by_where_it_is_from(tmp_path):
    def some(seeds: range, source: str) -> Positions:
        games = [play(seed) for seed in seeds]
        return from_games(
            GameRecord(game, game.status, {"source": source, "seed": seed})
            for seed, game in zip(seeds, games, strict=True)
        )

    ours, others = some(range(3), "ours"), some(range(3, 8), "others")
    both = join([ours, others])
    save(both, tmp_path / "both.npz")
    both = load(tmp_path / "both.npz")
    assert both.games_by_source() == [({"source": "others"}, 5), ({"source": "ours"}, 3)]
    assert [both.sources[i]["seed"] for i in both.source] == list(range(8))
    # And each can be taken out again, with everything that belongs to it.
    for name, part in (("ours", ours), ("others", others)):
        again = both.only(np.array([both.sources[i]["source"] == name for i in both.source]))
        assert again.digest() == part.digest()
    # Another source makes it other data, even with the same games.
    assert some(range(3), "theirs").digest() != ours.digest()


def test_a_game_counts_once(positions):
    game = play(1)
    swapped = Game(mirror(game.positions[0]), game.ply_cap)
    for move in game.moves:
        swapped.push(mirror_move(move))
    once = from_games(records([play(1)]))
    assert from_games(records([game, swapped, play(1)])).digest() == once.digest()
    assert join([positions, once]).digest() == positions.digest()
    assert join([once, positions]).keys.tolist()[0] == once.keys.tolist()[0]
    assert len(join([once, positions])) == len(positions)


def test_of_two_equal_games_the_one_that_says_more_stays(positions):
    plain = from_games(records([play(1), play(2)]))
    # As a teacher would: all legal moves of the second game have a chance.
    legal = np.diff(plain.first)
    even = np.repeat(1 / legal, legal).astype(np.float16)
    second = np.repeat(plain.game == 1, legal)
    taught = replace(plain, chances=np.where(second, even, plain.chances))
    silent = replace(plain, chances=np.zeros_like(plain.chances))
    named = replace(plain, sources=[{"seed": "any", "license": "MIT"}])
    for parts in ([plain, taught], [taught, plain], [silent, taught, plain]):
        kept = join(parts)
        assert len(kept) == len(plain)
        chances = {len(np.unique(kept.chances[first:last])) for first, last in _games(kept)}
        # Only 0 and 1 in the one, and more in the other.
        assert min(chances) == 2 < max(chances)
    for parts in ([plain, named], [named, plain]):
        assert join(parts).sources == named.sources
    # Also if they are all in one file.
    rows = np.concatenate([np.arange(len(plain))] * 2)
    assert len(rows) == 2 * len(plain)
    twice = replace(
        plain,
        **{n: a[rows] for n, a in plain.arrays().items() if n not in _BY_MOVE},
        game=np.concatenate([plain.game, plain.game + np.int32(2)]),
        first=np.concatenate([plain.first[:-1], plain.first + len(plain.moves)]),
        moves=np.tile(plain.moves, 2),
        chances=np.tile(plain.chances, 2),
        keys=np.tile(plain.keys, 2),
        source=np.tile(plain.source, 2),
    )
    assert join([twice]).digest() == plain.digest()


_BY_MOVE = ("game", "first", "moves", "chances", "keys", "source")


def _games(data: Positions) -> list[tuple[int, int]]:
    """Where the moves of each game are."""
    starts = np.flatnonzero(np.diff(data.game, prepend=-1))
    bounds = [*data.first[starts].tolist(), len(data.moves)]
    return list(pairwise(bounds))


@pytest.mark.parametrize(
    "change",
    [
        lambda p: {"halfmove": p.halfmove + np.uint8(120)},
        lambda p: {"moves": p.moves + np.int16(4000)},
        lambda p: {"played": np.roll(p.played, 1)},
        lambda p: {"first": p.first[:-1]},
        lambda p: {"first": p.first[::-1].copy()},
        lambda p: {"chances": p.chances * np.float16(2)},
        lambda p: {"chances": p.chances * np.float16("nan")},
        lambda p: {"value": p.value + np.float16(1)},
        lambda p: {"game": p.game + np.int32(1)},
        lambda p: {"board": p.board.astype(np.int64)},
        lambda p: {"flags": p.flags[:-1]},
        lambda p: {"source": p.source + np.int32(1)},
        lambda p: {"source": p.source[:-1]},
    ],
)
def test_broken_data_is_refused(positions, change, tmp_path):
    save(replace(positions, **change(positions)), tmp_path / "broken.npz")
    with pytest.raises(DatasetError):
        load(tmp_path / "broken.npz")


def test_data_in_another_encoding_is_refused(positions, tmp_path, monkeypatch):
    monkeypatch.setattr("xiangqi.dataset.ENCODING", "planes-v0")
    save(positions, tmp_path / "old.npz")
    monkeypatch.undo()
    with pytest.raises(DatasetError, match="encoding"):
        load(tmp_path / "old.npz")


def one(moves: list[int], chances: list[float], value: list[float]) -> Batch:
    """A batch of one position."""
    padding = [0] * (MAX_MOVES - len(moves))
    return Batch(
        planes=torch.zeros(1, 18, 10, 9),
        moves=torch.tensor([moves + padding]),
        legal=torch.tensor([[True] * len(moves) + [False] * len(padding)]),
        chances=torch.tensor([chances + padding]),
        value=torch.tensor([value]),
    )


def test_the_losses():
    logits = torch.zeros(1, 8100)
    logits[0, 7], logits[0, 9] = np.log(3), 50  # index 9 is not legal
    found = losses(logits, torch.tensor([[0.0, 0.0, 0.0]]), one([5, 7], [0.5, 0.5], [1, 0, 0]))
    assert found.policy.item() == pytest.approx(-(np.log(0.25) + np.log(0.75)) / 2)
    assert found.value.item() == pytest.approx(np.log(3))
    nothing = losses(logits, torch.ones(1, 3), one([5, 7], [0, 0], [0, 0, 0]))
    assert (nothing.policy.item(), nothing.value.item()) == (0, 0)


def test_games_without_a_result_do_not_make_the_value_count_less():
    rated = one([5, 7], [1, 0], [1, 0, 0])
    unrated = one([5, 7], [0, 0], [0, 0, 0])
    batch = Batch(*(torch.cat(both) for both in zip(rated, unrated, unrated, strict=True)))
    found = means(Losses(torch.tensor([3.0, 0, 0]), torch.tensor([2.0, 0, 0])), batch)
    assert found.tolist() == [3, 2, 1, 1]
    nothing = means(Losses(torch.zeros(1), torch.zeros(1)), unrated)
    assert nothing.tolist() == [0, 0, 0, 0]


def test_training_and_measuring_mean_the_same_by_a_loss(tmp_path):
    """With games of which half have no result, and a network that does not change."""
    games = records([play(seed) for seed in range(40)])
    games = [g._replace(status=GameStatus(RED_WIN, "resignation")) for g in games[::2]] + [
        g._replace(status=GameStatus(RED_WIN, "checkmate")) for g in games[1::2]
    ]
    run = Run(replace(TINY, learning_rate=0.0, weight_decay=0.0), from_games(games), CPU)
    assert train(run, tmp_path, 12, 10_000, lambda: False)
    (entry,) = map(json.loads, (tmp_path / "log.jsonl").read_text("utf-8").splitlines())
    # Near ln 3, as any network that knows nothing. It would be near half of that if the games
    # without a result counted.
    assert entry["training"]["value"] == pytest.approx(np.log(3), rel=0.25)
    assert entry["seen"]["value"] == pytest.approx(np.log(3), rel=0.25)


@pytest.mark.parametrize("kind", [torch.float32, torch.bfloat16, torch.float16])
def test_the_losses_are_numbers_for_any_answer(kind):
    logits = torch.full((1, 8100), 300.0, dtype=kind)
    logits[0, 5] = -300
    logits.requires_grad_()
    batch = one([5, 7, 9], [0.2, 0.1, 0.7], [0.2, 0.3, 0.5])
    found = losses(logits, torch.tensor([[300.0, -300.0, 0.0]], dtype=kind), batch)
    assert found.policy.dtype == torch.float32
    assert torch.isfinite(found.policy).all() and torch.isfinite(found.value).all()
    found.policy.sum().backward()
    assert torch.isfinite(logits.grad).all()
    # Moves that are not legal learn nothing.
    assert logits.grad.nonzero()[:, 1].tolist() == [5, 7, 9]


def test_the_learning_rate_rises_and_then_falls():
    settings = replace(TINY, steps=100, warm_up=10)
    rates = [learning_rate(settings, step) for step in range(100)]
    highest = int(np.argmax(rates))
    assert 8 <= highest <= 11 and rates[highest] <= settings.learning_rate
    assert rates[:highest] == sorted(rates[:highest])
    assert rates[highest:] == sorted(rates[highest:], reverse=True)
    assert 0 < rates[-1] < settings.learning_rate / 100


def test_an_epoch_has_every_position_once_and_none_that_is_held_back(positions):
    run = Run(TINY, positions, CPU)
    batches = len(run.training) // TINY.batch
    first, second = (
        torch.cat([run.rows(epoch * batches + i) for i in range(batches)]).tolist()
        for epoch in (0, 1)
    )
    assert len(set(first)) == len(first) == batches * TINY.batch
    assert first != second
    assert not positions.held_back()[first].any()
    assert positions.held_back().any()


GPU = pytest.param(
    torch.device("cuda"),
    marks=pytest.mark.skipif(not torch.cuda.is_available(), reason="no graphics card"),
)


@pytest.mark.parametrize("device", [CPU, GPU])
@pytest.mark.parametrize("bf16", [False, True])
def test_a_run_that_was_stopped_ends_with_exactly_the_same_weights(
    positions, tmp_path, bf16, device
):
    settings = replace(TINY, bf16=bf16)
    straight = Run(settings, positions, device)
    assert train(straight, tmp_path, 100, 64, lambda: False)

    first = Run(settings, positions, device)
    (tmp_path / "b").mkdir()
    assert not train(first, tmp_path / "b", 100, 64, lambda: first.step == 5)
    torch.rand(3)  # what happens in between does not matter
    second = Run(settings, positions, device)
    second.restore(tmp_path / "b" / "checkpoint.pt")
    assert second.step == 5
    assert train(second, tmp_path / "b", 100, 64, lambda: False)

    ours, theirs = (run.network.state_dict() for run in (straight, second))
    assert all(torch.equal(ours[name], theirs[name]) for name in ours)
    assert all(tensor.dtype != torch.bfloat16 for tensor in ours.values())
    parts = json.loads((tmp_path / "b" / "run.json").read_text("utf-8"))["parts"]
    assert [(part["from"], part["every"]) for part in parts] == [(0, 100), (5, 100)]
    # And it is not simply always the same.
    other = Run(replace(settings, seed=2), positions, device)
    other.train_step()
    assert not torch.equal(ours["policy.weight"], other.network.state_dict()["policy.weight"])


def test_a_checkpoint_of_another_run_is_refused(positions, tmp_path):
    path = tmp_path / "checkpoint.pt"
    Run(TINY, positions, CPU).save(path)
    with pytest.raises(ValueError, match="settings"):
        Run(replace(TINY, seed=2), positions, CPU).restore(path)
    with pytest.raises(ValueError, match="data"):
        Run(TINY, join([positions, from_games(records([play(99)]))]), CPU).restore(path)


def test_a_run_goes_on_after_a_crash_between_log_and_checkpoint(positions, tmp_path):
    run = Run(TINY, positions, CPU)
    assert not train(run, tmp_path, 2, 64, lambda: run.step == 6)
    # As if the machine had stopped before the last checkpoint was written.
    (tmp_path / "previous-checkpoint.pt").replace(tmp_path / "checkpoint.pt")
    again = Run(TINY, positions, CPU)
    again.restore(tmp_path / "checkpoint.pt")
    assert again.step == 4
    with pytest.raises(ValueError, match="measured with 64"):
        train(again, tmp_path, 2, 32, lambda: False)
    assert train(again, tmp_path, 2, 64, lambda: False)
    log = (tmp_path / "log.jsonl").read_text("utf-8").splitlines()
    assert [json.loads(line)["step"] for line in log] == [2, 4, 6, 8, 10, 12]
    assert not list(tmp_path.glob("*.unfinished"))


@pytest.mark.parametrize(
    "wrong",
    [
        {"steps": 0},
        {"steps": 1.5},
        {"steps": True},
        {"bf16": 1},
        {"weight_decay": True},
        {"batch": 0},
        {"blocks": 0},
        {"learning_rate": float("nan")},
        {"warm_up": -1},
    ],
)
def test_settings_that_make_no_sense_are_refused(wrong):
    with pytest.raises(ValueError, match=next(iter(wrong))):
        Settings(**wrong)


def test_a_run_goes_on_without_its_log(positions, tmp_path):
    run = Run(TINY, positions, CPU)
    assert not train(run, tmp_path, 2, 64, lambda: run.step == 4)
    for name in ("run.json", "log.jsonl"):
        (tmp_path / name).unlink()
    again = Run(TINY, positions, CPU)
    again.restore(tmp_path / "checkpoint.pt")
    assert train(again, tmp_path, 4, 64, lambda: False)
    log = (tmp_path / "log.jsonl").read_text("utf-8").splitlines()
    assert [json.loads(line)["step"] for line in log] == [8, 12]
    # Also if it was done already, and there is nothing to say.
    for name in ("run.json", "log.jsonl"):
        (tmp_path / name).unlink()
    assert train(again, tmp_path, 4, 64, lambda: False)


def test_it_learns(positions):
    """A few positions by heart, which needs every part to work together."""
    few = from_games(records([play(seed, cap=300) for seed in range(2)]))
    settings = replace(TINY, channels=32, steps=300, learning_rate=0.02, warm_up=10)
    run = Run(settings, few, CPU)
    before = run.measure(run.training)
    while run.step < settings.steps:
        run.train_step()
    after = run.measure(run.training)
    assert after["policy"] < before["uniform"] / 2
    assert after["best"] > 0.6


def test_from_game_records_to_a_network(tmp_path):
    """The two commands, and the second once more after it was stopped."""
    games = [json.dumps(to_record(play(seed), {})) for seed in range(60)]
    (tmp_path / "games.jsonl").write_text("\n".join(games) + "\n", "utf-8")
    data, folder = tmp_path / "games.npz", tmp_path / "run"
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr("sys.argv", ["dataset", str(data), str(tmp_path / "games.jsonl")])
        make_dataset()
    command = [str(folder), str(data), "--steps=6", "--every=2", "--batch=32", "--sample=5000"]
    command += ["--blocks=1", "--channels=8", "--device=cpu"]
    main(command)
    log = (folder / "log.jsonl").read_text("utf-8")
    assert [json.loads(line)["step"] for line in log.splitlines()] == [2, 4, 6]
    assert (folder / "network.onnx").stat().st_size > 1000
    # The same as the last measurement, but of all new games.
    unseen = json.loads((folder / "unseen.json").read_text("utf-8"))
    moves, policy, best, *_ = np.sum([*unseen["games"].values()], axis=0)
    last = json.loads(log.splitlines()[-1])["unseen"]
    assert [policy / moves, best / moves] == pytest.approx([last["policy"], last["best"]], abs=1e-4)
    assert "Finished: 6 steps" in (folder / "report.html").read_text("utf-8")
    main(command)
    assert (folder / "log.jsonl").read_text("utf-8") == log


def test_a_line_that_is_no_game_is_named(tmp_path, monkeypatch):
    (tmp_path / "games.jsonl").write_text(json.dumps(to_record(play(1), {})) + "\n{}\n", "utf-8")
    monkeypatch.setattr(
        "sys.argv", ["dataset", str(tmp_path / "x.npz"), str(tmp_path / "games.jsonl")]
    )
    with pytest.raises(DatasetError, match="line 2"):
        make_dataset()


def test_the_dataset_command_says_what_it_left_out(tmp_path, monkeypatch, capsys):
    games = tmp_path / "games.jsonl"
    games.write_text(json.dumps(to_record(play(1), {"source": "here"})) + "\n", "utf-8")
    monkeypatch.setattr("sys.argv", ["dataset", str(tmp_path / "x.npz"), str(games), str(games)])
    make_dataset()
    said = capsys.readouterr().out
    assert "1 games: source here" in said
    assert "left out 1 games" in said


def test_only_the_moves_of_one_player_can_be_learned():
    games = [play(seed) for seed in range(4)]
    both = from_games([GameRecord(g, g.status, {"red": "a", "black": "b"}) for g in games])
    games = [play(seed) for seed in range(4)]
    only = from_games([GameRecord(g, g.status, {"red": "a", "black": "b"}) for g in games], "a")
    learned = np.add.reduceat(only.chances.astype(np.float32), only.first[:-1]) > 0
    red = (only.flags & 8) == 0
    assert (learned == red).all()
    assert np.array_equal(both.played, only.played)


def test_a_teacher_gives_chances_to_every_move():
    game = play(3)
    moves = list(game.moves)
    scores = []
    replayed = Game(None, 60)
    for move in moves:
        scores.append({format_move(each): 10.0 * i for i, each in enumerate(replayed.legal_moves)})
        replayed.push(move)
    teacher = Teacher([scores], temperature=20.0, share=0.5)
    data = from_games([GameRecord(game, game.status, {})], teacher=teacher)
    sums = np.add.reduceat(data.chances.astype(np.float32), data.first[:-1])
    assert np.allclose(sums, 1, atol=0.01)
    for i in range(len(data)):
        chances = data.chances[data.first[i] : data.first[i + 1]].astype(np.float64)
        played = chances[data.moves[data.first[i] : data.first[i + 1]] == data.played[i]][0]
        assert played >= 0.5 - 1e-3 and (chances > 0).sum() > 1


def test_a_teacher_leaves_won_positions_to_the_move_played():
    game = play(3)
    moves = list(game.moves)
    scores = []
    replayed = Game(None, 60)
    for ply, move in enumerate(moves):
        top = 1500.0 if ply % 2 == 0 else 0.0
        scores.append({format_move(each): top - i for i, each in enumerate(replayed.legal_moves)})
        replayed.push(move)
    soft = from_games([GameRecord(game, game.status, {})], teacher=Teacher([scores]))
    game = play(3)
    won = from_games([GameRecord(game, game.status, {})], teacher=Teacher([scores], won=1000.0))
    for i in range(len(won)):
        part = slice(won.first[i], won.first[i + 1])
        chances = won.chances[part].astype(np.float64)
        if i % 2 == 0:
            assert chances.max() == 1 and chances[won.moves[part] == won.played[i]][0] == 1
        else:
            assert np.array_equal(won.chances[part], soft.chances[part])


def test_a_teacher_of_other_moves_is_refused():
    game = play(3)
    teacher = Teacher([[{"a0a1": 0.0}] * len(game.moves)])
    with pytest.raises(DatasetError, match="other moves"):
        from_games([GameRecord(game, game.status, {})], teacher=teacher)


def test_the_board_bias_starts_as_nothing_and_is_not_decayed(positions):
    plain = Run(TINY, positions, CPU)
    biased = Run(replace(TINY, board_bias=True), positions, CPU)
    rows = torch.arange(64)
    batch = plain.data.batch(rows, torch.zeros(64, dtype=torch.bool))
    plain.network.eval(), biased.network.eval()
    for ours, theirs in zip(plain.network(batch.planes), biased.network(batch.planes), strict=True):
        assert torch.equal(ours, theirs)
    groups = biased._optimizer.param_groups
    decayed = {id(p) for p in groups[0]["params"]}
    assert id(biased.network.square_bias) not in decayed
    assert id(biased.network.move_bias) not in decayed
    # Left out while off, so that older runs still have the same settings.
    assert "board_bias" not in saved_settings(TINY)
    assert saved_settings(replace(TINY, board_bias=True))["board_bias"]


def test_positions_with_nothing_to_learn_are_not_trained_with():
    games = [play(seed) for seed in range(8)]
    data = from_games([GameRecord(g, g.status, {"red": "a", "black": "b"}) for g in games], "a")
    run = Run(TINY, data, CPU)
    rows = run.training.numpy()
    assert ((data.flags[rows] & 8) == 0).all()
    # Random games end at the cap, without a result. As if they all had one:
    value = np.zeros_like(data.value)
    value[:, 1] = 1
    with_value = Run(replace(TINY, value_weight=1.0), replace(data, value=value), CPU)
    assert len(with_value.training) > len(rows)
