"""The statistics against results that are known, or calculated in another way."""

import math
from itertools import permutations

import numpy as np
import pytest

from xiangqi.significance import (
    another_seed,
    between_networks,
    between_seeds,
    rating,
    wilcoxon,
)


def test_seeds_that_do_not_overlap_are_as_clear_as_their_number_allows():
    for count, least in ((3, 0.1), (4, 2 / 70), (5, 2 / 252)):
        ours, theirs = [10.0 + i for i in range(count)], [1.5 * i for i in range(count)]
        found = between_seeds(ours, theirs)
        assert found.p == pytest.approx(least)
        # Three can never say anything.
        assert math.isinf(found.difference.low) == (count == 3)
        assert found.difference.is_clear == (count > 3)


def test_the_range_has_all_differences_that_the_test_allows():
    random = np.random.default_rng(3)
    for ours_count, theirs_count in ((5, 5), (4, 6)):
        ours = random.normal(1, 1, ours_count).tolist()
        theirs = random.normal(0, 1, theirs_count).tolist()
        (value, low, high), _ = between_seeds(ours, theirs)
        assert low < value < high
        for shift, allowed in (
            (low - 1e-6, False),
            (low + 1e-6, True),
            (high - 1e-6, True),
            (high + 1e-6, False),
        ):
            assert (between_seeds([x - shift for x in ours], theirs).p > 0.05) == allowed


def test_the_same_seeds_are_no_difference():
    found = between_seeds([1.0, 2.0, 3.0, 4.0], [1.0, 2.0, 3.0, 4.0])
    assert found.p == 1 and not found.difference.is_clear
    with pytest.raises(ValueError, match="1 to 10 seeds"):
        between_seeds([1.0], [0.0] * 11)


def test_one_run_is_compared_with_the_spread_of_the_seeds():
    seeds = [0.0, 1.0, 2.0, 3.0, 4.0]
    # 2.776 times the standard deviation, 1.581, times the root of 1 + 1/5.
    assert another_seed(2.0, seeds) == pytest.approx((0.0, -4.808, 4.808), abs=0.001)
    assert another_seed(7.0, seeds).is_clear and not another_seed(6.5, seeds).is_clear
    with pytest.raises(ValueError, match="2 to 10"):
        another_seed(1.0, [1.0])


def test_the_bootstrap_has_the_right_width_and_never_changes():
    sample = np.random.default_rng(4).normal(0.5, 2, 400)

    def mean(times):
        return times @ sample / times.sum(1)

    found = between_networks(mean, len(sample))
    assert found == between_networks(mean, len(sample))
    assert found.value == pytest.approx(sample.mean())
    half = 1.96 * sample.std() / math.sqrt(len(sample))
    assert found.high - found.value == pytest.approx(half, rel=0.05)
    assert found.value - found.low == pytest.approx(half, rel=0.05)


def test_wilcoxon():
    # By hand: ranks 1 to 6, and only the one with rank 1 is negative. W = 20, mean 10.5,
    # variance 22.75.
    assert wilcoxon([-1, 2, 3, 4, 5, 6]) == pytest.approx(math.erfc(9.5 / math.sqrt(45.5)))
    assert wilcoxon([0, 0]) == 1
    assert wilcoxon([1, -1, 0]) == 1
    # With ties, against all signs that are possible.
    found = [1.0, 1, 1, -1, 2, 2, -2, 3, 3, 3, 4, 4, 5]
    ranks = [sum(abs(y) < abs(x) for y in found) for x in found]
    ranks = [
        r + (sum(abs(y) == abs(x) for y in found) + 1) / 2
        for r, x in zip(ranks, found, strict=True)
    ]
    signs = np.array(np.meshgrid(*[[0, 1]] * len(found))).reshape(len(found), -1).T
    sums = signs @ np.array(ranks)
    ours = sum(r for r, x in zip(ranks, found, strict=True) if x > 0)
    middle = sum(ranks) / 2
    exact = (abs(sums - middle) >= abs(ours - middle)).mean()
    assert wilcoxon(found) == pytest.approx(exact, abs=0.01)


def test_ratings():
    bots = np.array([0.0, 200.0, 400.0])
    games = np.full((3, 3), 1e9)
    for row, real in enumerate((-300.0, 250.0, 900.0)):
        scores = games[row] / (1 + 10 ** ((bots - real) / 400))
        found = rating(bots, games[row : row + 1], scores[None])
        assert found[0] == pytest.approx(real, abs=0.01)
    # Who wins everything is not infinitely strong.
    assert 400 < rating(bots, np.full((1, 3), 10.0), np.full((1, 3), 10.0))[0] < 2000


def test_the_permutations_are_those_of_a_slow_way():
    ours, theirs = [3.0, 1.0, 4.5], [1.5, 0.5]
    real = np.mean(ours) - np.mean(theirs)
    far = [
        np.mean(order[:3]) - np.mean(order[3:]) >= real - 1e-12
        for order in permutations([*ours, *theirs])
    ]
    assert between_seeds(ours, theirs).p == pytest.approx(2 * np.mean(far))
