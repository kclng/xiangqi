"""How sure a difference is. What the results mean is in `terms.md`."""

from __future__ import annotations

import math
from collections.abc import Callable, Iterator, Sequence
from itertools import combinations
from typing import Any, NamedTuple

import numpy as np
from numpy.typing import NDArray

Floats = NDArray[np.float64]

DRAWS = 10_000
# Student's t, 97.5%, for 1 to 9 degrees of freedom: for 2 to 10 seeds.
_T = (12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262)
MAX_SEEDS = len(_T) + 1


class Difference(NamedTuple):
    """Of the first side to the second, and the 95% range."""

    value: float
    low: float
    high: float

    @property
    def is_clear(self) -> bool:
        return self.low > 0 or self.high < 0


def drawn_again(count: int, draws: int = DRAWS) -> Iterator[Floats]:
    """The bootstrap: how often each of `count` comes up if as many are drawn from them again.

    A row for every draw, some at a time, or many games would take too much memory. Always the
    same draws, so that a report never changes by itself.
    """
    random = np.random.default_rng(1)
    for start in range(0, draws, 1000):
        size = (min(1000, draws - start), count)
        yield random.multinomial(count, np.full(count, 1 / count), size[0]).astype(np.float64)


def between_networks(measure: Callable[[Floats], Floats], count: int) -> Difference:
    """`measure` gives the difference for each row that says how often to count each of `count`."""
    value = float(measure(np.ones((1, count)))[0])
    drawn = np.concatenate([measure(times) for times in drawn_again(count)])
    # A draw can be without anything to measure.
    low, high = np.nanquantile(drawn, [0.025, 0.975])
    return Difference(value, float(low), float(high))


class SeedTest(NamedTuple):
    difference: Difference
    # How often chance alone gives a difference as large as this one, on either side.
    p: float


def between_seeds(ours: Sequence[float], theirs: Sequence[float]) -> SeedTest:
    """Whether two ways to train differ, and not only these networks: an exact permutation test.

    If both were the same, every way to split the numbers into two sides would be as likely as
    the one we see. `p` counts those that are at least as far apart. The range has all
    differences that the same test does not rule out. It needs at least four seeds for each side:
    with three, even the clearest result has p = 0.1, and the range never ends.
    """
    numbers = [*ours, *theirs]
    if not (ours and theirs) or max(len(ours), len(theirs)) > MAX_SEEDS:
        raise ValueError(f"1 to {MAX_SEEDS} seeds for each side")
    limits = []
    for chosen in combinations(range(len(numbers)), len(ours)):
        # Who changes sides, and by how much everybody of `ours` would have to be worse for this
        # split to be as far apart as the real one.
        out = [x for i, x in enumerate(ours) if i not in chosen]
        back = [numbers[i] for i in chosen if i >= len(ours)]
        if out:
            limits.append((math.fsum(out) - math.fsum(back)) / len(out))
    limits.sort()
    # And the real one.
    splits = len(limits) + 1
    # Rounding must not make the same numbers different.
    tiny = 1e-9 * max(1.0, *map(abs, numbers))
    above = 1 + sum(limit <= tiny for limit in limits)
    below = 1 + sum(limit >= -tiny for limit in limits)
    left_out = int(0.025 * splits + 1e-9)
    low = limits[left_out - 1] if left_out else -math.inf
    high = limits[-left_out] if left_out else math.inf
    value = math.fsum(ours) / len(ours) - math.fsum(theirs) / len(theirs)
    return SeedTest(Difference(value, low, high), min(1.0, 2 * min(above, below) / splits))


def another_seed(one: float, seeds: Sequence[float], runs: int = 1) -> Difference:
    """The mean of `runs` runs against several that differ only in the seed: is it further from
    their mean than that of as many more of them would be? This takes their spread as that of the
    others too: one or two runs alone have no spread to speak of."""
    count = len(seeds)
    if not 2 <= count <= MAX_SEEDS or runs < 1:
        raise ValueError(f"2 to {MAX_SEEDS} seeds")
    value = one - float(np.mean(seeds))
    margin = _T[count - 2] * float(np.std(seeds, ddof=1)) * math.sqrt(1 / runs + 1 / count)
    return Difference(value, value - margin, value + margin)


def wilcoxon(differences: Sequence[float] | NDArray[Any]) -> float:
    """The p of Wilcoxon's signed-rank test: does one side win more often, and by more? It only
    looks at the order of the differences, so a few extreme games cannot decide it.

    By the normal approximation, which is good from about 20 on.
    """
    known = np.asarray(differences, np.float64)
    known = known[known != 0]
    if len(known) == 0:
        return 1.0
    _, which, ties = np.unique(abs(known), return_inverse=True, return_counts=True)
    ranks = (np.cumsum(ties) - (ties - 1) / 2)[which]
    count = len(known)
    spread = count * (count + 1) * (2 * count + 1) / 24 - float((ties**3 - ties).sum()) / 48
    z = (float(ranks[known > 0].sum()) - count * (count + 1) / 4) / math.sqrt(spread)
    return math.erfc(abs(z) / math.sqrt(2))


def rating(bots: Floats, games: Floats, scores: Floats) -> Floats:
    """The rating that makes the scores most likely, for every row. One column for each bot.

    The same as in `evaluation/src/ratings.ts`, for a single player: with one drawn game more
    against every bot, so that it always has an end.
    """
    games, scores = games + 1, scores + 0.5
    low = np.full(len(games), bots.min() - 4000)
    high = np.full(len(games), bots.max() + 4000)
    for _ in range(50):
        middle = (low + high) / 2
        expected = games / (1 + 10 ** ((bots - middle[:, None]) / 400))
        too_low = expected.sum(1) < scores.sum(1)
        low, high = np.where(too_low, middle, low), np.where(too_low, high, middle)
    return np.asarray((low + high) / 2)
