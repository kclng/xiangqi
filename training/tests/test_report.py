"""The reports and comparisons, mostly of runs that are made up."""

import hashlib
import json
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pytest

from xiangqi import results
from xiangqi.compare import BEST, POLICY, RATING, VALUE, cards, compare, rating_of, verdict
from xiangqi.compare import main as compare_command
from xiangqi.compare import page as comparison_page
from xiangqi.pages import TERMS, decimals, percent, signed
from xiangqi.report import Kind, RunLog, checks, page, status, summary, write_report
from xiangqi.results import (
    BASELINES,
    MEASURED,
    ResultError,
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


def test_every_page_stands_by_itself(tmp_path):
    ours = read_side([a_run(tmp_path / "one <up>", 1)])
    theirs = read_side([a_run(tmp_path / f"b-{seed}", seed) for seed in (1, 2, 3)])
    nothing_held_back = a_log([2.5])
    nothing_held_back.last["unseen"] = dict.fromkeys(nothing_held_back.last["unseen"])
    for text in (
        page(a_log([2.5, 2.4]), NOW, None, None),
        page(a_log([2.3]), NOW, None, theirs),
        page(a_log([2.3]), NOW, ours, theirs),
        page(nothing_held_back, NOW, None, None),
        page(nothing_held_back, NOW, None, theirs),
        comparison_page(ours, theirs, NOW),
        comparison_page(theirs, ours, NOW),
    ):
        # Names and sources come from elsewhere.
        assert "<up>" not in text and "<script>alert" not in text
        # Nothing is fetched.
        assert "src=" not in text and "href=" not in text and "url(" not in text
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


def test_a_baseline_says_the_same_as_the_runs_it_is_made_of(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(results, "BASELINES", tmp_path)
    runs = [a_run(tmp_path / f"simple-{seed}", seed) for seed in range(4)]
    path = write_baseline(read_side(runs), "made up", tmp_path)
    baseline = read_baseline(path)
    assert baseline == replace(read_side(runs), about="made up")
    assert "simple: made up" in cards(baseline, baseline, compare(baseline, baseline))
    with pytest.raises(ResultError, match="never changes"):
        write_baseline(read_side(runs), "made up", tmp_path)

    other = a_run(tmp_path / "other", 9, 0.3)
    compare_command([str(other), "--with", *map(str, runs)])
    said = capsys.readouterr().out
    assert "other leads by " in said or "other is clearly better than simple" in said
    page = (other / "comparison.html").read_text("utf-8")
    assert "other against simple" in page and "main measure" in page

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
