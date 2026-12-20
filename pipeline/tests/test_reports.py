import itertools
import math

import numpy as np
import polars as pl
import pytest

from headwind.reports import DOUBT, line_ups, once_locked, usual_spot

ANY = np.ones((7, 7))  # everybody goes with everybody


def test_chances_add_up_to_the_free_slots():
    chances, normal = np.array([0.99, 0.95, 0.9, 0.85, 0.8, 0.3]), np.full(6, 0.4)
    for locked in ([], [0], [0, 5], [0, 1, 2]):
        now = once_locked(chances, normal, ANY, locked)
        assert (now[locked] == 1).all()
        assert now.sum() == pytest.approx(5, abs=0.35) and now.sum() < 5  # the rest is for agents we have not seen here
        others = np.setdiff1d(np.arange(6), locked)
        assert (np.diff(now[others]) < 1e-9).all()  # the order stays


def test_nothing_is_left_after_five_picks():
    assert once_locked(np.array([0.9, 0.2]), np.array([0.5, 0.5]), ANY, [2, 3, 4, 5, 1]).tolist() == [0, 1]


def test_a_surprise_pick_puts_the_whole_tape_in_doubt():
    tape, normal = np.array([0.95, 0.95, 0.9, 0.9, 0.9]), np.full(5, 0.3)
    expected, surprised = once_locked(tape, normal, ANY, [0]), once_locked(tape, normal, ANY, [5])
    twice = once_locked(tape, normal, ANY, [5, 6])
    assert expected[1:].mean() > 0.85
    assert surprised.mean() < 0.75
    assert twice.mean() < 0.5  # with two strangers, what other teams do says nearly as much


def test_a_pick_tells_about_its_partners_and_rivals():
    before, normal = np.array([0.9, 0.9, 0.9, 0.5, 0.5]), np.full(5, 0.5)
    pairs = ANY.copy()
    pairs[4, 3] = pairs[3, 4] = 0.1  # two that do the same job
    pairs[2, 4] = pairs[4, 2] = 2.0  # two that work together
    now, plain = once_locked(before, normal, pairs, [4]), once_locked(before, normal, ANY, [4])
    assert now[3] < plain[3] / 2
    assert now[2] > plain[2]


def test_line_ups_are_weighed_exactly():
    """Compared with adding up all line-ups of five one by one."""
    rng = np.random.default_rng(5)
    chances, pairs = np.array([0.8, 0.8, 0.8, 0.8, 0.8, 0.6, 0.6]), np.exp(rng.normal(0, 0.5, (7, 7)))
    pairs = np.triu(pairs, 1) + np.triu(pairs, 1).T + np.eye(7)
    locked, rest = [1, 4], [0, 2, 3, 5, 6]
    odds, total, share = chances / (1 - chances), 0.0, np.zeros(7)
    for missing in range(4):  # strangers take the open places
        strangers = 0.05**missing / math.factorial(missing)
        for others in itertools.combinations(rest, 3 - missing):
            five = [*others, *locked]
            weight = strangers * math.prod(odds[i] for i in five)
            weight *= math.prod(pairs[a, b] for a, b in itertools.combinations(five, 2))
            total += weight
            share[five] += weight
    weight, found = line_ups(chances, pairs, locked)
    assert weight == pytest.approx(total)
    assert found == pytest.approx(share / total)


def test_nobody_is_ruled_out_or_certain_before_the_fifth_pick():
    """Whatever the first four say, a little of the forecast from before stays."""
    chances, normal = np.array([0.99, 0.99, 0.99, 0.99, 0.98, 0.9]), np.full(6, 0.4)
    pairs = np.ones((10, 10))
    pairs[5, 6] = pairs[6, 5] = 1e-6  # the surprise does the same job as the last of them
    now = once_locked(chances, normal, pairs, [0, 1, 2, 6])
    assert now[5] > DOUBT * 0.9 / 3 and now[3:].max() < 0.97


def test_usual_spot_of_a_wall_keeps_its_direction():
    rng = np.random.default_rng(0)
    east, north = rng.normal((1, 0), 0.03, (12, 2)), rng.normal((0, 1), 0.03, (5, 2))
    aim = np.r_[east, north]
    rows = {"x": rng.normal(20, 0.5, 17), "y": rng.normal(30, 0.5, 17), "dx": aim[:, 0], "dy": aim[:, 1]}
    members = pl.DataFrame(rows | {"game_id": ["g"] * 17, "round": range(17)})
    wall = usual_spot(members, "wall")
    assert wall["spot"] == 12 and wall["aim"] == pytest.approx([1, 0], abs=0.1)
    trap = usual_spot(members, "trap")
    assert trap["spot"] == 17 and trap["aim"] is None
