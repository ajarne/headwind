import numpy as np

from headwind import terrain


def test_walking_distance_goes_through_the_corridor(two_rooms):
    t = two_rooms
    left = int(t.ids[2, 2])
    far = int(t.ids[2, 49])
    d = t.walking(left)
    straight = np.hypot(t.xs[far] - t.xs[left], t.ys[far] - t.ys[left])
    assert straight == 47
    assert 50 < d[far] < 62  # detour through the door, not through the wall


def test_scan_finds_the_wall_and_the_window():
    """Rays fired in an open hall with one wall that has a gap: the fit must tell wall from gap."""
    rng = np.random.default_rng(0)
    floor = np.ones((60, 60), bool)
    floor[:, 30] = False  # the wall is not walkable, and neither is the window in it
    window = slice(26, 34)
    rays = np.stack([rng.uniform(2, 58, 60_000) for _ in range(4)], 1)
    crosses = (rays[:, 0] < 30) != (rays[:, 2] < 30)
    share = (30.5 - rays[:, 0]) / np.where(crosses, rays[:, 2] - rays[:, 0], 1)
    y = rays[:, 1] + share * (rays[:, 3] - rays[:, 1])
    clear = ~crosses | ((y > window.start) & (y < window.stop))
    opacity = terrain.fit_opacity(floor, rays[clear][:30_000], rays[~clear])
    assert opacity[window, 30][1:-1].max() < 0.2 < opacity[:20, 30].min()


def test_sight_is_symmetric_and_blocked_by_walls(two_rooms):
    t = two_rooms
    assert (t.sight == t.sight.T).all()
    a, b, c = int(t.ids[11, 5]), int(t.ids[11, 45]), int(t.ids[2, 45])
    assert t.sight[a, b] > 200  # through the corridor
    assert t.sight[a, c] < 5


def test_spot_of_handles_positions_off_the_map(two_rooms):
    t = two_rooms
    spots = t.spot_of(np.array([[1000.0, 1000.0], [np.nan, 5.0], [1e6, 0.0]]))
    assert spots[0] == t.ids[10, 10] and (spots[1:] == -1).all()
