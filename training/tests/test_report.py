"""The reports and comparisons, mostly of runs that are made up."""

import hashlib
import json
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pytest

from xiangqi import experiment as experiment_module
from xiangqi import results
from xiangqi.experiment import (
    BEST,
    POLICY,
    RATING,
    VALUE,
    compare,
    device_option,
    rating_of,
    read_experiment,
    train_command,
)
from xiangqi.pages import TERMS, decimals, percent, signed
from xiangqi.report import (
    Kind,
    RunLog,
    cards,
    checks,
    compare_all,
    experiment_page,
    experiment_text,
    page,
    status,
    summary,
    verdict,
    write_report,
)
from xiangqi.results import (
    BASELINES,
    MEASURED,
    ResultError,
    baseline_for,
    read_baseline,
    read_side,
    write_baseline,
)
from xiangqi.significance import between_networks

NOW = datetime(2027, 1, 1, tzinfo=UTC)
CHECKED_IN = sorted(BASELINES.glob("*.json"))


def a_log(unseen_policy: list[float], **settings) -> RunLog:
    """Made up, with a checkpoint every 10 steps of 100, one minute each."""
    about = {
        "settings": {
            "steps": 100,
            "batch": 10,
            "blocks": 1,
            "channels": 8,
            "value_weight": 1.0,
            "seed": 1,
            **settings,
        },
        "weights": 1000,
        "data": {
            "games": 5,
            "training": 50,
            "held_back": 5,
            "sources": [{"source": "<script>alert(1)</script>"}],
            "digest": "0" * 64,
        },
        "measuring": {"every": 10, "sample": 64, "seen_games": 200, "unseen_games": 200},
        "parts": [
            {"from": at, "time": "any", "commit": None, "environment": {"device": "cpu"}}
            for at in (0, 10)
        ],
    }
    known = {"uniform": 3.0, "best": 0.25, "value": 0.9, "guess": 1.0}
    log = [
        {
            "step": 10 * i,
            "time": f"2027-01-01T00:{i:02}:00+00:00",
            "seconds": 60.0,
            "learning_rate": 0.001,
            "positions_per_second": 1234,
            "training": {"policy": 0.9 * policy, "value": 0.9},
            "seen": {"policy": 0.9 * policy, **known},
            "unseen": {"policy": policy, **known},
        }
        for i, policy in enumerate(unseen_policy, 1)
    ]
    return RunLog("made <up>", about, log)


def a_run(folder: Path, seed: int, skill: float = 0.0, games: int = 100, **settings) -> Path:
    """Files of a finished run. With more `skill`, it is better in everything."""
    folder.mkdir()
    random = np.random.default_rng(seed)
    run = a_log([3 - skill / 2, 2.5 - skill], seed=seed, **settings)
    unseen = {}
    for game in range(games):
        # Some games are harder than others, for everybody.
        loss = 2 + game % 7 / 7 - skill + random.normal(0, 0.1)
        unseen[f"{game:016x}"] = [20.0, 20 * loss, 5.0 + round(10 * skill), 20.0, 18.0]
    scores = {
        bot: {str(i): int(random.binomial(2, 0.5 + skill / 2)) for i in range(turn, 200, 2)}
        for turn, bot in enumerate(("weak", "strong"))
    }
    network = f"{folder}".encode()
    (folder / "network.onnx").write_bytes(network)
    about_new_games = {
        "measured": MEASURED,
        "data": run.about["data"]["digest"],
        "network": hashlib.sha256(network).hexdigest(),
        "games": unseen,
    }
    strength = {
        "benchmark": "made-up",
        "fingerprint": "abc",
        "network": hashlib.sha256(network).hexdigest(),
        "rating": -50,
        "low": -90,
        "high": -10,
        "atTheEdge": False,
        "against": [
            {"bot": bot, "rating": rating, "games": 200, "score": 0.5}
            for bot, rating in (("weak", -100), ("strong", 0))
        ],
        "scores": scores,
    }
    log = "".join(f"{json.dumps(entry)}\n" for entry in run.log)
    (folder / "log.jsonl").write_text(log, "utf-8")
    for name, content in (
        ("run", run.about),
        ("unseen", about_new_games),
        ("strength", strength),
    ):
        (folder / f"{name}.json").write_text(json.dumps(content), "utf-8")
    return folder


def change(path: Path, *keys: str, to) -> None:
    content = inside = json.loads(path.read_text("utf-8"))
    for key in keys[:-1]:
        inside = inside[key]
    inside[keys[-1]] = to
    path.write_text(json.dumps(content), "utf-8")


def test_a_report_says_how_far_a_run_is():
    run = a_log([2.5, 2.4])
    soon, later = (datetime(2027, 1, 1, 0, 3, tzinfo=UTC), datetime(2027, 1, 1, 5, tzinfo=UTC))
    assert status(run, soon) == (
        "Step 20 of 100 (20%), epoch 4.0 of 20.0, 2 min. About 8 min to go."
    )
    assert "nothing new for 5.0 h" in status(run, later)
    assert status(a_log([2.4] * 10), later) == "Finished: 100 steps, 20.0 epochs, 10 min."
    assert summary(run) == "In new games, it finds 25% of the moves."


def test_a_report_says_what_to_look_at():
    def bad(run: RunLog) -> list[tuple[str, str]]:
        return [(each.what, each.hint) for each in checks(run) if each.kind == Kind.LOOK]

    by_heart, unstable = "learns its games by heart", "training may be unstable"
    assert bad(a_log([2.5, 2.4])) == []
    assert bad(a_log([2.5, 2.2, 2.4])) == [("Moves: rise since its best, step 20", by_heart)]
    # One checkpoint that is better by chance is not enough, among many.
    assert bad(a_log([2.5, 2.4, 2.4, 2.3, 2.4, 2.4, 2.4, 2.4])) == []
    gap = a_log([2.4])
    gap.last["seen"]["policy"] = gap.last["training"]["policy"] = 1.8
    assert bad(gap) == [("Moves: new against training games", "may learn its games by heart")]
    # It is not learning by heart if it gets worse everywhere.
    worse = a_log([2.5, 2.2, 2.4])
    worse.last["seen"]["policy"] = worse.last["training"]["policy"] = 2.4
    assert bad(worse) == [("Moves: rise since its best, step 20", unstable)]
    hardly = checks(a_log([2.9]))[0]
    assert hardly[1:4] == ("Moves: loss against “any move”", "−3%", "below −10%")
    assert hardly.hint == "has hardly learned anything"
    off = a_log([2.4])
    off.last["seen"]["value"] = 1.2
    assert [hint for _, hint in bad(off)] == ["batch normalization may be off"]


def test_a_report_does_not_say_too_much():
    run = a_log([2.9], steps=1000)
    assert min(each.kind for each in checks(run)) == Kind.EARLY
    few = a_log([2.9])
    few.about["measuring"]["unseen_games"] = 12
    assert "Only 12 new games: it can be chance" in page(few, NOW, None, None)
    assert "it can be chance" not in page(a_log([2.9]), NOW, None, None)
    # Nothing about what it was not trained for.
    only_moves = a_log([2.4], value_weight=0.0)
    assert all(each.what.startswith("Moves") for each in checks(only_moves))
    assert "Value loss" not in page(only_moves, NOW, None, None).split("What the words mean")[0]
    # The same has no sign.
    same = a_log([2.4])
    same.last["seen"]["policy"] = 2.4
    assert ("Moves: new against training games", "0%") in [each[1:3] for each in checks(same)]


def test_a_report_says_if_there_is_nothing_to_see():
    one_answer = a_log([2.4])
    for part in ("training", "seen", "unseen"):
        one_answer.last[part].update(value=0.0, guess=0.0)
    assert checks(one_answer)[0].hint == "only one answer is possible"
    nothing = a_log([2.4])
    nothing.last["unseen"] = dict.fromkeys(nothing.last["unseen"])
    assert [(each.what, each.hint) for each in checks(nothing)] == [
        ("Moves", "nothing to measure it with"),
        ("Results", "nothing to measure it with"),
    ]


def an_experiment(root: Path, arms: dict[str, list[Path]], baseline: str, **more) -> Path:
    """Its file, with run folders from `root`."""
    digest = json.loads((next(iter(arms.values()))[0] / "run.json").read_text("utf-8"))
    content = {
        "format": 1,
        "name": "made-up",
        "question": "Does <anything> help?",
        "data": ["data/made-up.npz"],
        "digest": digest["data"]["digest"],
        "baseline": baseline,
        "arms": [
            {"name": name, "runs": [str(run.relative_to(root)) for run in runs]}
            for name, runs in arms.items()
        ],
        **more,
    }
    # Not next to baselines, which are JSON as well.
    path = root / "experiments" / "made-up.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(content), "utf-8")
    return path


def test_every_page_stands_by_itself(tmp_path):
    ours = read_side([a_run(tmp_path / "one <up>", 1)])
    b = [a_run(tmp_path / f"b-{seed}", seed) for seed in (1, 2, 3)]
    theirs = read_side(b)
    experiment = read_experiment(
        an_experiment(tmp_path, {"b": b, "<up>": [tmp_path / "one <up>"]}, "b"), tmp_path
    )
    nothing_held_back = a_log([2.5])
    nothing_held_back.last["unseen"] = dict.fromkeys(nothing_held_back.last["unseen"])
    for text in (
        page(a_log([2.5, 2.4]), NOW, None, None),
        page(a_log([2.3]), NOW, None, theirs),
        page(a_log([2.3]), NOW, ours, theirs),
        page(nothing_held_back, NOW, None, None),
        page(nothing_held_back, NOW, None, theirs),
        experiment_page(experiment, NOW),
    ):
        # Names and sources come from elsewhere.
        assert "<up>" not in text and "<script>alert" not in text
        # Nothing is fetched: links only go to a part of the page itself.
        assert "src=" not in text and "url(" not in text
        assert 'href="' not in text.replace('href="#', "")
        assert "nan" not in text and "None<" not in text.replace("<td>None</td>", "")
        assert "infinity" not in text.lower() and ">inf" not in text


def test_every_measure_is_defined():
    names = [line[3:] for line in TERMS.read_text("utf-8").splitlines() if line.startswith("## ")]
    text = page(a_log([2.5, 2.4]), NOW, None, None)
    shown = text.split("What the words mean")[0]
    for name in (*(each.name for each in (RATING, BEST, POLICY, VALUE)), "New games"):
        assert name in names and name in shown
    assert len(set(names)) == len(names)


def test_a_better_way_to_train_is_found(tmp_path):
    good, bad, same = (
        read_side([a_run(tmp_path / f"{name}-{seed}", seed, skill) for seed in seeds])
        for name, skill, seeds in (
            ("good", 0.3, range(5)),
            ("bad", 0.0, range(5, 10)),
            ("same", 0.0, range(10, 15)),
        )
    )
    assert good.name == "good"
    found = compare(good, bad)
    assert [each.measure.name for each in found.measures] == [
        "Rating",
        "Finds the move",
        "Policy loss",
        "Value loss",
    ]
    for each in found.measures[:3]:
        assert each.is_better and each.p == pytest.approx(2 / 252)
        # Only the one that decides is "clearly" anything.
        assert each.verdict() == ("Clearly better" if each.measure is RATING else "Better")
    assert found.measures[2].other_games.value == pytest.approx(-0.3, abs=0.02)
    assert verdict(good, bad, found).startswith("good is clearly better than bad, by ")
    other_way = compare(bad, good)
    assert verdict(bad, good, other_way) == verdict(good, bad, found)
    assert other_way.measures[2].verdict() == "Worse"
    # The value loss is exactly the same everywhere.
    assert found.measures[3].verdict() == "No clear difference"
    for each in compare(bad, same).measures:
        assert each.verdict() not in ("Clearly better", "Clearly worse", "Better", "Worse")


def test_few_seeds_say_little(tmp_path):
    def side(name: str, skill: float, *seeds: int):
        return read_side([a_run(tmp_path / f"{name}-{seed}", seed, skill) for seed in seeds])

    one, two, four = side("one", 0.3, 1), side("two", 0.0, 2), side("four", 0.0, 3, 4, 5, 6)
    alone = compare(one, two).measures[2]
    assert alone.other_seeds is None and alone.wilcoxon is not None and alone.wilcoxon < 1e-6
    assert alone.verdict() == "Better, but too few seeds"
    found = compare(one, four).measures[2]
    assert found.other_seeds is not None and found.other_seeds.high < 0 and found.p is None
    back = compare(four, one).measures[2]
    assert back.other_seeds == pytest.approx([-x for x in np.array(found.other_seeds)[[0, 2, 1]]])
    # Two or three against the spread of four: narrower than one, as their mean varies less.
    pair = side("pair", 0.3, 7, 8)
    both = compare(pair, four).measures[2].other_seeds
    assert (
        both is not None and both.high - both.low < found.other_seeds.high - found.other_seeds.low
    )
    # Two against two: neither has a spread to go by.
    assert compare(pair, side("other", 0.0, 9, 10)).measures[2].other_seeds is None


def test_what_does_not_compare_is_left_out(tmp_path):
    first, second = a_run(tmp_path / "a", 1), a_run(tmp_path / "b", 2)

    def names() -> list[str]:
        found = compare(read_side([first]), read_side([second]))
        return [each.measure.name for each in found.measures] + found.notes

    change(second / "strength.json", "fingerprint", to="other")
    assert names()[0] == "Finds the move" and "different benchmarks" in names()[-1]
    # The network has changed since.
    change(second / "strength.json", "network", to="other")
    assert "No rating yet for b" in names()[-1]
    change(second / "run.json", "data", "digest", to="other")
    change(second / "unseen.json", "data", to="other")
    assert len(names()) == 2 and "different data" in names()[-1]
    with pytest.raises(ResultError, match="had different data"):
        read_side([first, second])
    change(second / "run.json", "settings", "blocks", to=7)
    with pytest.raises(ResultError, match="only differ in the seed"):
        read_side([first, second])
    with pytest.raises(ResultError, match="the same seed twice"):
        read_side([first, first])


def test_without_any_new_games_only_the_rating_is_left(tmp_path):
    sides = [read_side([a_run(tmp_path / f"{i}", i, games=0)]) for i in range(2)]
    assert [each.measure for each in compare(*sides).measures] == [RATING]


def test_a_baseline_says_the_same_as_the_runs_it_is_made_of(tmp_path, monkeypatch):
    monkeypatch.setattr(results, "BASELINES", tmp_path)
    runs = [a_run(tmp_path / f"simple-{seed}", seed) for seed in range(4)]
    path = write_baseline(read_side(runs), "made up", tmp_path)
    baseline = read_baseline(path)
    assert baseline == replace(read_side(runs), about="made up")
    assert "simple: made up" in cards(baseline, baseline, compare(baseline, baseline))
    with pytest.raises(ResultError, match="never changes"):
        write_baseline(read_side(runs), "made up", tmp_path)

    other = a_run(tmp_path / "other", 9, 0.3)
    # As an experiment with the saved baseline, which has no folders.
    monkeypatch.setattr(experiment_module, "baseline_for", lambda digest: baseline)
    experiment = read_experiment(an_experiment(tmp_path, {"other": [other]}, "saved"), tmp_path)
    assert experiment.baseline.side == baseline and experiment.baseline.folders is None
    said = experiment_text(experiment)
    assert said.startswith("Against simple: other: ") and "\nother:\nother is" in said
    assert "The baseline. made up" in experiment_page(experiment, NOW)

    with pytest.raises(ResultError, match="there can only be one"):
        write_baseline(read_side([other]), "made up", tmp_path)
    (other / "unseen.json").unlink()
    with pytest.raises(ResultError, match="not finished"):
        write_baseline(read_side([other]), "made up", tmp_path)


def test_a_report_compares_with_the_baseline(tmp_path):
    runs = [a_run(tmp_path / f"simple-{seed}", seed) for seed in range(4)]
    baseline = read_side(runs)
    better = a_run(tmp_path / "better", 9, 0.3, blocks=3)
    text = page(a_log([2.5, 2.2], blocks=3), NOW, read_side([better]), baseline)
    assert "better leads by " in text or "better is clearly better than simple" in text
    assert "<td>Blocks</td><td>3</td><td>1</td>" in text
    # On the way, with the same step.
    text = page(a_log([2.5, 2.2]), NOW, None, baseline)
    assert "Policy loss at step 20: 2.200, baseline 2.500 to 2.500 (4 seeds), so lower" in text
    text = page(a_log([2.5, 2.4, 2.3]), NOW, None, baseline)
    assert "the baseline has nothing at this step" in text
    text = page(a_log([2.5, 2.4]), NOW, read_side([runs[0]]), baseline)
    assert "It is one of the 4 runs of simple" in text
    assert "no baseline for this data" in write_report(better).read_text("utf-8")


def test_results_belong_to_one_network_and_its_data(tmp_path):
    run = a_run(tmp_path / "run", 1)
    path = run / "unseen.json"
    right = path.read_text("utf-8")
    assert read_side([run]).runs[0].games
    for name, other in (
        ("network", "0" * 64),
        ("data", "1" * 64),
        ("measured", ["policy", "moves", "best", "values", "value"]),
    ):
        change(path, name, to=other)
        assert read_side([run]).runs[0].games is None
        assert "No losses at the end for run" in str(compare(*[read_side([run])] * 2).notes)
        path.write_text(right, "utf-8")


def test_curves_only_compare_if_they_are_from_the_same_positions(tmp_path):
    runs = [a_run(tmp_path / f"simple-{seed}", seed) for seed in range(3)]
    baseline = read_side(runs)
    run = a_log([2.5, 2.4])
    assert "Baseline, new games" in page(run, NOW, None, baseline)
    # There are only 5, so that is all of them as well.
    run.about["measuring"]["sample"] = 7
    assert "Baseline, new games" in page(run, NOW, None, baseline)
    run.about["measuring"]["sample"] = 3
    text = page(run, NOW, None, baseline)
    assert "Baseline, new games" not in text and "with another --sample" in text
    change(runs[0] / "run.json", "measuring", "sample", to=3)
    with pytest.raises(ResultError, match="measured with another --sample"):
        read_side(runs)


def test_numbers_have_a_sign_but_never_a_lonely_one():
    assert [signed(x, decimals) for x in (0.1, -0.1, -0.0001)] == ["+0.100", "−0.100", "0.000"]
    assert signed(-0.0004, percent) == "0.0%" and signed(float("inf"), percent) == "no end"


def test_seeds_without_any_spread_say_nothing_about_one_more(tmp_path):
    same = [a_run(tmp_path / f"same-{i}", 1) for i in range(3)]
    for i, run in enumerate(same):
        change(run / "run.json", "settings", "seed", to=i)
    one = read_side([a_run(tmp_path / "one", 9, 0.3)])
    found = compare(one, read_side(same))
    assert all(each.other_seeds is None for each in found.measures)
    assert "too few seeds" in verdict(one, read_side(same), found)


def test_there_is_one_baseline_for_each_dataset():
    digests = [read_baseline(path).data["digest"] for path in CHECKED_IN]
    assert len(set(digests)) == len(digests)


@pytest.mark.parametrize("path", CHECKED_IN, ids=lambda path: path.stem)
def test_the_checked_in_baselines_fit_to_typescript(path):
    """`evaluation/src/rate.ts` and we calculate ratings in the same way."""
    side = read_baseline(path)
    assert side.name == path.stem and len(side.runs) >= 4
    for run in side.runs:
        rating = rating_of(run)
        found = between_networks(rating, 200)
        assert round(found.value) == run.strength["rating"]
        # With other random numbers.
        assert found.low == pytest.approx(run.strength["low"], abs=6)
        assert found.high == pytest.approx(run.strength["high"], abs=6)


def test_an_experiment_shows_every_arm_against_one_baseline(tmp_path):
    def runs(name: str, skill: float, *seeds: int) -> list[Path]:
        return [a_run(tmp_path / f"{name}-{seed}", seed, skill) for seed in seeds]

    arms = {
        "base": runs("base", 0.0, 1, 2, 3, 4),
        "good": runs("good", 0.5, 5, 6, 7, 8),
        "one": runs("one", 0.0, 9),
        "pair": runs("pair", 0.0, 10, 11),
    }
    experiment = read_experiment(an_experiment(tmp_path, arms, "base"), tmp_path)
    # The baseline first, then the others as the file has them: never by how good they are.
    assert [arm.side.name for arm in experiment.all] == ["base", "good", "one", "pair"]
    text = experiment_page(experiment, NOW)
    for name in ("base", "good", "one", "pair"):
        # In the table, and its details, which the table's name opens.
        assert f'<tr data-arm="arm-{name}">' in text and f'href="#arm-{name}"' in text
        assert f'<details class="arm" id="arm-{name}"' in text
    # Without a script, the first arm is open, and the others open with a tap.
    assert text.count('class="arm" id="arm-good" open') == 1 and text.count(" open>") == 1
    assert "Against base: good: clearly better" in text
    assert "one: " in experiment_text(experiment) and "pair: " in experiment_text(experiment)
    # All three have the seeds for a verdict, so any of them can be clear by chance.
    assert "3 arms can be called clear." in text and "is up to 3 in 20." in text
    # Only the rating has a verdict, also in the text.
    said = experiment_text(experiment)
    assert "Clearly better" in said and "Policy loss" in said
    assert not any(
        word in line
        for line in said.splitlines()
        if line.startswith("Policy")
        for word in ("Better", "Worse", "Clearly")
    )
    assert "1 seed" in text and "Seed 9: the whole run" in text
    assert "Does &lt;anything&gt; help?" in text


def test_an_experiment_refuses_what_does_not_compare(tmp_path):
    base = [a_run(tmp_path / f"base-{seed}", seed) for seed in (1, 2)]
    other = a_run(tmp_path / "other", 3)
    change(other / "run.json", "data", "digest", to="1" * 64)
    with pytest.raises(ResultError, match="other data than the experiment's"):
        read_experiment(an_experiment(tmp_path, {"base": base, "other": [other]}, "base"), tmp_path)
    with pytest.raises(ResultError, match="the baseline is an arm's name"):
        read_experiment(an_experiment(tmp_path, {"base": base}, "nobody"), tmp_path)
    with pytest.raises(ResultError, match="nothing to compare"):
        read_experiment(an_experiment(tmp_path, {"base": base}, "base"), tmp_path)
    with pytest.raises(ResultError, match="an experiment has"):
        read_experiment(an_experiment(tmp_path, {"base": base}, "base", extra=1), tmp_path)


def test_an_unrated_arm_still_shows_its_losses(tmp_path):
    base = [a_run(tmp_path / f"base-{seed}", seed) for seed in (1, 2, 3)]
    new = a_run(tmp_path / "new", 4)
    (new / "strength.json").unlink()
    experiment = read_experiment(
        an_experiment(tmp_path, {"base": base, "new": [new]}, "base"), tmp_path
    )
    text = experiment_page(experiment, NOW)
    assert "new: not rated" in text and "rate.ts" in text
    assert "Policy loss" in text


def test_a_run_can_be_trained_again_from_what_it_says(tmp_path):
    (tmp_path / "runs").mkdir()
    run = a_run(tmp_path / "runs" / "first", 3, fp16=True)
    command = train_command(run, ["data/x.npz", "data/y.npz"], tmp_path)
    # Into a new folder: in its own, it would only go on from where it ended.
    start = "python -m xiangqi.train runs/first-again data/x.npz data/y.npz --steps 100 "
    assert command.startswith(start)
    assert (
        "--seed 3" in command and "--precision fp16" in command and "--value-weight 1.0" in command
    )
    assert command.endswith("--device cpu --every 10 --sample 64")
    # A run's environment names the card, and --device wants what torch calls it.
    assert [device_option(x) for x in ("cpu", "Tesla T4", "NVIDIA GeForce RTX 5090")] == [
        "cpu",
        "cuda",
        "cuda",
    ]
    change(run / "run.json", "parts", to=[{"from": 0, "environment": {"device": "Tesla T4"}}])
    assert "--device cuda " in train_command(run, ["data/x.npz"], tmp_path)
    # A flag that is off is left out, as `--x False` would be read as on.
    change(run / "run.json", "settings", "bf16", to=False)
    change(run / "run.json", "settings", "shuffle", to=False)
    assert "shuffle" not in train_command(run, ["data/x.npz"], tmp_path)
    change(run / "run.json", "settings", "shuffle", to=True)
    assert " --shuffle " in train_command(run, ["data/x.npz"], tmp_path)


def test_a_broken_baseline_does_not_stop_a_run(tmp_path, monkeypatch):
    def broken(digest):
        raise ResultError("broken")

    import xiangqi.report as report

    monkeypatch.setattr(report, "baseline_for", broken)
    run = a_run(tmp_path / "run", 1)
    # Not "there is none": there may be one, and it is broken.
    assert "The baselines could not be read: broken" in write_report(run).read_text("utf-8")

    # One that reads, but breaks what compares with it.
    def wrong(digest):
        side = read_side([a_run(tmp_path / "other", 2)], "wrong")
        side.runs[0].games["0" * 16] = [1.0]
        return side

    monkeypatch.setattr(report, "baseline_for", wrong)
    assert "The baseline wrong could not be compared with" in write_report(run).read_text()


def test_one_broken_baseline_file_does_not_hide_the_others(tmp_path):
    good = read_side([a_run(tmp_path / "good", 1)])
    (tmp_path / "baselines").mkdir()
    write_baseline(good, "made up", tmp_path / "baselines")
    (tmp_path / "baselines" / "a-broken.json").write_text(
        '{"format": "baseline-v1", "runs": 3}', "utf-8"
    )
    assert baseline_for(good.data["digest"], tmp_path / "baselines").name == good.name
    with pytest.raises(ResultError, match=r"a-broken\.json: not a baseline"):
        baseline_for("1" * 64, tmp_path / "baselines")


def test_an_experiment_file_that_is_wrong_says_so(tmp_path):
    base = [a_run(tmp_path / f"base-{seed}", seed) for seed in (1, 2)]
    new = [a_run(tmp_path / "new", 3)]
    path = an_experiment(tmp_path, {"base": base, "new": new}, "base")
    good = json.loads(path.read_text("utf-8"))
    for key, value, said in (
        ("format", 2, "format 2, not 1"),
        ("data", "data/made-up.npz", "data is a list of files"),
        ("arms", {"base": []}, "arms are a list"),
        ("arms", [{"name": "base", "runs": "base-1"}], "arms are a list"),
        ("name", 3, "name is a text"),
    ):
        path.write_text(json.dumps({**good, key: value}), "utf-8")
        with pytest.raises(ResultError, match=said):
            read_experiment(path, tmp_path)
    twice = {"base": base, "new": [*new, base[0]]}
    with pytest.raises(ResultError, match="base-1 is in two arms"):
        read_experiment(an_experiment(tmp_path, twice, "base"), tmp_path)
    many = {"base": base, **{f"arm {i}": [a_run(tmp_path / f"many-{i}", 10 + i)] for i in range(8)}}
    with pytest.raises(ResultError, match="at most 7 arms"):
        read_experiment(an_experiment(tmp_path, many, "base"), tmp_path)


def test_an_experiment_checks_its_data_where_it_is(tmp_path, monkeypatch):
    base = [a_run(tmp_path / f"base-{seed}", seed) for seed in (1, 2)]
    path = an_experiment(tmp_path, {"base": base, "new": [a_run(tmp_path / "new", 3)]}, "base")
    assert not read_experiment(path, tmp_path).data_checked
    (tmp_path / "data").mkdir()
    (tmp_path / "data" / "made-up.npz").write_bytes(b"")
    monkeypatch.setattr(experiment_module, "_data_digest", lambda paths: "0" * 64)
    assert read_experiment(path, tmp_path).data_checked
    monkeypatch.setattr(experiment_module, "_data_digest", lambda paths: "1" * 64)
    with pytest.raises(ResultError, match="not the data of its digest"):
        read_experiment(path, tmp_path)


def test_arms_keep_links_of_their_own(tmp_path):
    base = [a_run(tmp_path / f"base-{seed}", seed) for seed in (1, 2)]
    arms = {"base": base, "a b": [a_run(tmp_path / "ab", 3)], "a-b": [a_run(tmp_path / "a-b", 4)]}
    text = experiment_page(read_experiment(an_experiment(tmp_path, arms, "base"), tmp_path), NOW)
    assert 'id="arm-a-b"' in text and 'id="arm-a-b-2"' in text and 'href="#arm-a-b-2"' in text


def test_the_table_says_what_does_not_compare(tmp_path):
    base = [a_run(tmp_path / f"base-{seed}", seed) for seed in (1, 2, 3)]
    other = a_run(tmp_path / "other", 4)
    change(other / "strength.json", "fingerprint", to="another")
    unfinished = a_run(tmp_path / "unfinished", 5)
    (unfinished / "unseen.json").unlink()
    arms = {"base": base, "other": [other], "unfinished": [unfinished]}
    experiment = read_experiment(an_experiment(tmp_path, arms, "base"), tmp_path)
    found = compare_all(experiment)
    text = experiment_page(experiment, NOW, found)
    assert "other benchmark" in text and "unfinished: sample" in text
    # Not "not rated": it is, on another benchmark.
    assert "other: other benchmark" in text and "other: not rated" not in text
    # The rating of "other" cannot be called clear, and "unfinished" is compared on it alone.
    assert "1 arms" not in text and "up to 1 time in 20" in text


def test_ratings_are_only_shown_next_to_a_rated_baseline(tmp_path):
    base = [a_run(tmp_path / f"base-{seed}", seed) for seed in (1, 2, 3)]
    mixed = [a_run(tmp_path / f"mixed-{seed}", seed) for seed in (4, 5)]
    change(mixed[1] / "strength.json", "fingerprint", to="another")
    arms = {"base": base, "mixed": mixed, "new": [a_run(tmp_path / "new", 6)]}
    path = an_experiment(tmp_path, arms, "base")
    text = experiment_page(read_experiment(path, tmp_path), NOW)
    # Seeds on two benchmarks are not one number.
    assert "mixed: mixed benchmarks" in text and "new: " in text
    (base[0] / "strength.json").unlink()
    text = experiment_page(read_experiment(path, tmp_path), NOW)
    # Next to nothing, no rating in the table says anything: not even the arms' own. Each seed's
    # own is still in its details, as what it had.
    table = text.split('<div class="wide summary">')[1].split("</table>")[0]
    assert "new: baseline not rated" in text and "−50" not in table and "Baseline seeds" not in text


def test_a_baseline_that_cannot_be_read_is_only_an_error(tmp_path):
    folder = tmp_path / "baselines"
    (folder / "a-folder.json").mkdir(parents=True)
    with pytest.raises(ResultError, match="a-folder"):
        baseline_for("0" * 64, folder)
    (folder / "a-folder.json").rmdir()
    # Too deep for the JSON reader.
    (folder / "deep.json").write_text("[" * 100_000 + "]" * 100_000, "utf-8")
    with pytest.raises(ResultError, match="deep"):
        baseline_for("0" * 64, folder)


def test_the_command_compares_a_run_once_and_is_never_stopped_by_its_baseline(
    tmp_path, monkeypatch, capsys
):
    import xiangqi.report as report

    run = a_run(tmp_path / "run", 1)
    others = read_side([a_run(tmp_path / f"base-{seed}", seed) for seed in (2, 3, 4)], "base")
    monkeypatch.setattr(report, "baseline_for", lambda digest: others)
    calls = []

    def counted(ours, theirs):
        calls.append(1)
        return compare(ours, theirs)

    monkeypatch.setattr(report, "compare", counted)
    report.main([str(run)])
    assert len(calls) == 1 and "Rating:" in capsys.readouterr().out

    def broken(ours, theirs):
        raise RecursionError("too deep")

    monkeypatch.setattr(report, "compare", broken)
    report.main([str(run)])
    assert "could not be compared with" in capsys.readouterr().out
    assert "could not be compared with" in (run / "report.html").read_text("utf-8")


def test_an_experiment_that_cannot_be_read_says_so(tmp_path):
    base = [a_run(tmp_path / f"base-{seed}", seed) for seed in (1, 2)]
    path = an_experiment(tmp_path, {"base": base, "new": [a_run(tmp_path / "new", 3)]}, "base")
    good = path.read_text("utf-8")
    path.write_text(good[:-5], "utf-8")
    with pytest.raises(ResultError, match="not JSON"):
        read_experiment(path, tmp_path)
    path.write_text(good, "utf-8")
    (tmp_path / "data").mkdir()
    (tmp_path / "data" / "made-up.npz").write_bytes(b"not a dataset")
    with pytest.raises(ResultError, match="not readable"):
        read_experiment(path, tmp_path)


def test_training_again_never_goes_into_a_folder_with_a_run(tmp_path):
    (tmp_path / "runs").mkdir()
    run = a_run(tmp_path / "runs" / "first", 1)
    (tmp_path / "runs" / "first-again").mkdir()
    command = train_command(run, ["data/x.npz"], tmp_path)
    assert command.startswith("python -m xiangqi.train runs/first-again-2 ")
