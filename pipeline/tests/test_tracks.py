import numpy as np

from headwind.tracks import _waiting, resample, shortest_walk


def test_gaps_are_filled_around_walls(two_rooms):
    """Seen in the left room, four seconds later in the right one: the path must use the corridor."""
    floor = two_rooms.floor
    times = np.array([0.0, 4000.0])
    where = np.full((2, 10, 2), np.nan, np.float32)
    where[0, 0], where[1, 0] = (10, 6), (94, 6)
    out = resample(times, where, np.array([0]), np.array([2]), floor, 500.0, 12)[0, 0]
    inside = out[:9].astype(int)
    assert floor[inside[:, 1], inside[:, 0]].all()
    assert (np.abs(out[4] - [52, 18]) < 8).all()  # half way it is in the corridor
    assert np.isnan(out[9:]).all()  # nothing is invented after the last sighting


def test_straight_line_when_nothing_is_in_the_way(two_rooms):
    times = np.array([0.0, 1000.0])
    where = np.full((2, 10, 2), np.nan, np.float32)
    where[0, 3], where[1, 3] = (10, 10), (20, 30)
    out = resample(times, where, np.array([0]), np.array([2]), two_rooms.floor, 500.0, 4)[0, 3]
    assert np.allclose(out[:3], [[10, 10], [15, 20], [20, 30]])


def test_search_gives_up_cleanly(two_rooms):
    h, w = two_rooms.floor.shape
    cost, came = np.full(h * w, 1e9), np.zeros(h * w, np.int64)
    path = shortest_walk(two_rooms.floor, 10, 10, 94, 10, cost, came, np.zeros(5000, np.int64), np.zeros(5000), 20)
    assert len(path) == 0 and (cost == 1e9).all()  # scratch memory is left clean for the next search


def test_the_waiting_area_ends_at_the_barrier(two_rooms):
    """Defenders mill about in the right room during three buy phases, one reconnects on the left, and all run through the
    corridor once the barrier has dropped."""
    t, rng = two_rooms, np.random.default_rng(0)
    times = np.tile(np.r_[np.arange(-40, 0), np.arange(1, 20)] * 500.0, 3)
    where = np.full((len(times), 10, 2), np.nan, np.float32)
    where[times < 0, 5:] = rng.uniform((66, 4), (98, 38), ((times < 0).sum(), 5, 2))
    where[times > 0, 5:] = (52, 22)
    where[3, 9] = (20, 20)
    seats = np.repeat(np.arange(5, 10)[None], 3, 0)
    area = _waiting(t, times, where, np.array([0, 59, 118]), np.array([59, 118, 177]), seats)
    assert area[t.xs > 33].mean() > 0.4
    assert not area[t.xs < 31].any()
