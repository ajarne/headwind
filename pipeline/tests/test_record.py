import numpy as np
import pytest
from scipy.stats import binom

from headwind import record
from headwind.habits import Samples


@pytest.mark.parametrize("often", [1.0, 0.6])
def test_luck_is_what_the_right_chances_would_still_miss(often):
    """Matches drawn from known rates, by teams that bring the agent ``often``: the truth misses by as much as ``luck`` says,
    an inflated tape by more."""
    rng = np.random.default_rng(0)
    rate, rounds = rng.uniform(0.05, 0.95, 20_000), rng.integers(8, 14, 20_000)
    came = rng.binomial(rounds, rate) * (rng.random(20_000) < often)
    future = Samples.of([(i, [(1, 1)], 0.1, int(h), int(n), "x", 7.0) for i, (h, n) in enumerate(zip(came, rounds, strict=True))])
    said = often * rate
    miss = record.miss(said, np.minimum(1, said + 0.2), future, np.full(20_000, often))
    assert miss["forecast"] == pytest.approx(miss["luck"], abs=0.004)
    assert miss["sheet"] > miss["forecast"] + 0.03


def test_luck_in_numbers():
    by_hand = np.mean([(binom.pmf(np.arange(9), 8, p) * abs(np.arange(9) / 8 - p)).sum() for p in (0.2, 0.7)])
    two = Samples.of([(i, [(1, 1)], 0.1, 1, 8, "x", 7.0) for i in range(2)])
    assert record.miss(np.array([0.2, 0.7]), np.ones(2), two)["luck"] == pytest.approx(by_hand)
