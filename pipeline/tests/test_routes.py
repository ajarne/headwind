import numpy as np

from headwind import routes


def planner(t):
    p = object.__new__(routes.Planner)
    p.t, p.labels = t, ["A"]
    p.next, p.size, p.far = routes.steps_from(t)
    p.spawn = (t.xs < 4) & (t.ys < 4)
    p.from_spawn = t.walking(np.flatnonzero(p.spawn))
    p.dist = t.walking(int(t.ids[2, 48]))[None]
    p.goals = p.dist <= 9
    return p


def test_waits_for_the_storm_to_pass(two_rooms):
    """The corridor is deadly for the first 15 steps. A walk that may take longer should sit it out."""
    t, p = two_rooms, planner(two_rooms)
    risk = np.full((80, t.spots), 1e-4)
    corridor = (t.xs > 20) & (t.xs < 31)
    risk[:20, corridor] = 0.3
    hasty, patient = p.plan(risk, 0, 22), p.plan(risk, 0, 45)
    assert routes.chance(risk, patient) < 0.02 < routes.chance(risk, hasty)
    assert p.goals[0][patient[-1]]


def test_steps_are_walkable(two_rooms):
    t, p = two_rooms, planner(two_rooms)
    path = p.plan(np.full((60, t.spots), 1e-3), 0, 40)
    hop = np.hypot(np.diff(t.xs[path]), np.diff(t.ys[path]))
    assert hop.max() <= routes.REACH
    for a, b in zip(path[:-1], path[1:], strict=True):
        assert b in p.next[a][: p.size[a]]


def test_optimal_on_a_small_grid(two_rooms):
    """Compare with a brute-force Bellman sweep written the slow, obvious way."""
    t, p = two_rooms, planner(two_rooms)
    risk = np.random.default_rng(3).uniform(0, 0.05, (26, t.spots))
    price = -np.log1p(-risk)
    cost = np.where(p.spawn, 0.0, np.inf)
    for step in range(1, 25):
        new = np.full(t.spots, np.inf)
        for i in range(t.spots):
            if np.isfinite(cost[i]):
                reach, far = p.next[i][: p.size[i]], p.far[i][: p.size[i]]
                onward = (p.dist[0][reach] <= p.dist[0][i]) | (p.from_spawn[reach] >= p.from_spawn[i])
                reach, far = reach[onward], far[onward]
                new[reach] = np.minimum(new[reach], cost[i] + price[step, reach] + routes.EFFORT * far)
        cost = new
    best = cost[p.goals[0]].min()
    path = p.plan(risk, 0, 24)
    walked = sum(p.far[a][p.next[a] == b][0] for a, b in zip(path[:-1], path[1:], strict=True))
    assert np.isclose(price[np.arange(1, 25), path[1:]].sum() + routes.EFFORT * walked, best)


def test_stands_still_when_nothing_is_gained_by_moving(two_rooms):
    """Same risk everywhere: the walk should cover the shortest distance, not wander about."""
    t, p = two_rooms, planner(two_rooms)
    path = p.plan(np.full((80, t.spots), 1e-3), 0, 70)
    walked = np.hypot(np.diff(t.xs[path]), np.diff(t.ys[path])).sum()
    shortest = min(t.walking(int(s))[path[-1]] for s in np.flatnonzero(p.spawn))
    assert walked <= shortest + 2


def test_never_sends_anybody_back(two_rooms):
    """The doorstep is calm until step 15, then the corridor is. Waiting on the doorstep and going back into the room when
    it gets rough would be calmest, but nobody plays like that."""
    t, p = two_rooms, planner(two_rooms)
    rng = np.random.default_rng(5)
    for _ in range(5):
        path = p.plan(10 ** rng.uniform(-4, -1, (60, t.spots)), 0, 50)
        closer = np.diff(p.dist[0][path]) <= 0
        further = np.diff(p.from_spawn[path]) >= 0
        assert (closer | further).all()


def test_groups_are_found_more_often_than_one_alone(two_rooms):
    t, p = two_rooms, planner(two_rooms)
    risk = np.full((60, t.spots), 5e-3)
    path = p.plan(risk, 0, 40)
    chances = [routes.chance(risk, path, size) for size in range(1, 6)]
    assert all(a < b for a, b in zip(chances[:-1], chances[1:], strict=True))
    assert chances[0] < routes.chance(risk, path) < chances[4]
