import numpy as np
import pytest

from headwind.habits import STALE, Forecaster, Samples, densest, reliability, survival


def world(n=6000, seed=0):
    """Teams whose true rate drifts between matches; a scout only writes down what looks frequent."""
    rng = np.random.default_rng(seed)
    rows = []
    while len(rows) < n:
        normal = rng.uniform(0.03, 0.3)
        rate = np.clip(rng.beta(normal * 4, (1 - normal) * 4, 7) * 0.5 + 0.5 * rng.beta(normal * 4, (1 - normal) * 4), 0, 1)
        rounds = rng.integers(8, 14, 7)
        hits = rng.binomial(rounds, rate)
        past = list(zip(hits[:6].tolist(), rounds[:6].tolist(), strict=True))[::-1]
        if hits[:6].sum() / rounds[:6].sum() > 0.15:
            rows.append((len(rows), past, normal, int(hits[6]), int(rounds[6]), "x", 7.0))
    return Samples.of(rows)


def test_forecast_is_calibrated_where_the_sheet_is_not():
    s = world()
    early = s.when < 3000
    f = Forecaster.learn(s.take(early))
    later = s.take(~early)
    for row in reliability(f(later), later):
        assert row["happened"] == pytest.approx(row["said"], abs=0.05)
    high = [r for r in reliability(later.sheet, later) if r["said"] > 0.4]
    assert all(r["happened"] < r["said"] - 0.03 for r in high)  # what stands out on tape shrinks next match


def test_no_history_means_normal():
    s = Samples.of([(0, [(0, 1)], 0.2, 0, 10, "x", 7), (1, [(40, 50)] * 8, 0.2, 0, 10, "x", 7)])
    thin, thick = Forecaster(strength=20, half_life=4).pulled(s)
    assert thin == pytest.approx(0.2, abs=0.02) and thick > 0.6


def test_survival_separates_lasting_habits_from_noise():
    rng = np.random.default_rng(1)
    lasting, noise = [], []
    for i in range(800):
        rate = rng.uniform(0.1, 0.8)
        past = [(int(rng.binomial(10, rate)), 10) for _ in range(4)]
        lasting.append((i, past, 0.1, int(rng.binomial(10, rate)), 10, "x", 7))
        noise.append((i, past, 0.1, int(rng.binomial(10, 0.1)), 10, "x", 7))
    assert survival(Samples.of(lasting))["survives"] > 0.85
    assert abs(survival(Samples.of(noise))["survives"]) < 0.1


def test_old_tape_is_worth_less():
    """Habits here fade to normal within four months. The forecaster has to find that out from the gaps alone."""
    rng = np.random.default_rng(3)
    rows = []
    for i in range(4000):
        rate, gap = rng.uniform(0.2, 0.9), float(rng.choice([7, 30, 60, STALE]))
        now = 0.15 + (rate - 0.15) * max(0.0, 1 - gap / STALE)
        past = [(int(rng.binomial(12, rate)), 12) for _ in range(4)]
        rows.append((i, past, 0.15, int(rng.binomial(12, now)), 12, "x", gap))
    forecaster = Forecaster.learn(Samples.of(rows))
    gaps = (7, 30, 60, STALE, 5 * STALE)
    ahead = forecaster(Samples.of([(0, [(10, 12)] * 4, 0.15, 0, 1, "", gap) for gap in gaps]))
    assert (np.diff(ahead[:4]) < 0).all()
    assert ahead[0] == pytest.approx(0.8, abs=0.1)
    assert ahead[3] == pytest.approx(0.15, abs=0.1)
    assert ahead[4] == pytest.approx(ahead[3])  # nobody has seen what two years do to a habit, so it is old tape and no more


def test_densest_finds_the_crowd():
    rng = np.random.default_rng(2)
    crowd, few = rng.normal((0, 0), 0.6, (30, 2)), rng.normal((20, 0), 0.6, (12, 2))
    stray = rng.uniform(-90, 90, (8, 2))
    inside = densest(np.r_[few, crowd, stray], 3.5)
    assert inside[12:42].all() and not inside[:12].any()
