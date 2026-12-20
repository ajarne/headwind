import dataclasses

import numpy as np
import polars as pl
import pytest

from headwind import scouting
from headwind.scouting import DAY, RECENT, RESERVE, Tape, landing, part, tally


@pytest.fixture
def tape():
    """Teams a and b play each other three times, c plays once in between. One fact, twelve rounds per match."""
    team = np.array(["a", "b", "a", "b", "c", "a", "b"])
    series = np.array(["1", "1", "2", "2", "3", "4", "4"])
    start = np.array([0, 0, 10, 10, 15, 40, 40]) * DAY
    hits = np.array([[6], [1], [12], [0], [3], [9], [2]], float)
    return Tape(team, series, start, ["trap"], hits, np.full((7, 1), 12.0))


def test_tape_knows_past_and_normal(tape):
    assert tape.past("a").tolist() == [5, 2, 0]
    assert tape.past("a", 40 * DAY).tolist() == [2, 0]
    normal, rounds = tape.normal("a", 40 * DAY)
    ever = (1 + 0 + 3 + 0.5) / 46
    assert rounds[0] == 36 and normal[0] == pytest.approx((4 + RESERVE * ever) / (36 + RESERVE))


def test_normal_follows_the_times(tape):
    """What was common before the last patches counts for little."""
    late = dataclasses.replace(tape, start=np.array([0, 0, 10, 10, RECENT + 5, RECENT + 40, RECENT + 40]) * DAY)
    normal, rounds = late.normal("a", (RECENT + 40) * DAY)
    ever = (1 + 0 + 3 + 0.5) / 46
    assert rounds[0] == 36 and normal[0] == pytest.approx((3 + RESERVE * ever) / (12 + RESERVE))


def test_samples_see_nothing_of_the_match_they_forecast(tape):
    samples = tape.samples(str, least=12, next_rounds=1, world=1)
    last = samples.take(samples.when == 40 * DAY)
    assert last.hits[0, :3].tolist() == [12, 6, 0]  # newest first
    assert (last.next_hits[0], last.next_rounds[0], last.gap[0]) == (9, 12, 30)
    assert last.normal[0] == pytest.approx(tape.normal("a", 40 * DAY)[0][0])


def test_matches_without_the_agent_do_not_count(tape):
    tape.rounds[2] = tape.hits[2] = 0
    history, last = tape.history(tape.past("a", 40 * DAY), 0)
    assert history == [(6, 12)] and last == 0


def test_tally_counts_one_answer_per_round_and_window():
    frame = pl.DataFrame(
        {
            "team": ["a"] * 4 + ["b"],
            "series_id": ["1"] * 5,
            "began": [0] * 5,
            "site": ["A", "A", "B", None, "B"],
            "window": [0, 0, 0, 0, 0],
        }
    )
    t = tally(frame, pl.col("site"), pl.col("window"))
    assert t.facts == [(0, "A"), (0, "B")]
    assert t.hits.tolist() == [[2, 1], [0, 1]]
    assert t.rounds.tolist() == [[4, 4], [1, 1]]


def test_landing_stops_at_walls_and_at_the_floor():
    floor = np.ones((20, 60), bool)
    floor[:, 30:] = False
    opacity = np.zeros((20, 60))
    start = np.array([[10.0, 10.0]] * 3)
    ahead, steep, nowhere = landing(floor, opacity, start, np.array([[1.0, 0, 0], [0.3, 0, -0.95], [0, 0, 0]]))
    assert 29 <= ahead[0] <= 30 and ahead[1] == 10
    assert 10 < steep[0] < 12
    assert nowhere.tolist() == [10, 10]


def test_a_spot_on_a_border_counts_as_one_place():
    """Two crowds, each with its own name, the first of them split down the middle by a border."""
    rng = np.random.default_rng(0)
    split, other = rng.normal((20, 20), 0.5, (60, 2)), rng.normal((40, 20), 0.5, (30, 2))
    zone = np.r_[(split[:, 0] > 20.2).astype(int), np.full(30, 1)]
    votes = scouting.settled(np.r_[split, other], zone, (50, 60))
    assert len(np.unique(votes[:60])) == 1 and votes[0] == 0
    assert (votes[60:] == 1).all()


def test_every_planned_ability_has_a_known_kind():
    kinds = {kind for abilities, _ in scouting.PLANNED.values() for _, _, kind in abilities.values()}
    assert kinds == {"trap", "eye", "stall", "flash", "smoke", "wall", "recon", "strike", "teleport"}


def test_a_cloud_is_only_placed_on_a_part_of_the_map():
    assert [part(z) for z in ("C Link", "Mid Doors", "B Site", "Defender spawn")] == ["C", "Mid", "B", "Defender spawn"]
