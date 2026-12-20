"""Calmest walk to a site, and how real attackers fared on the way.

The planner walks through place *and* time: a state is (spot, half second), a step is anything within 2.7 m on foot
(a rifle run of 5.4 m/s, waiting included), its price is the risk of contact there and then, plus a little per metre so
that a detour has to earn its way. Every step leads closer to the site or further from the spawn, so nobody is sent back
where they came from. Dynamic programming gives the cheapest way to be on the site at every possible arrival time. The
web app runs the same algorithm (planner.ts); this copy exists to check it against later matches.
"""

from __future__ import annotations

import heapq

import numba as nb
import numpy as np

from . import terrain
from .contact import BESIDE, COMPANY, group_size, together
from .tracks import Tracks

REACH = 2.7  #: metres per half second
FANOUT = 40
#: Price of a metre walked: ten metres of detour have to save one point of contact risk.
EFFORT = 1e-3


def steps_from(t: terrain.Terrain) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Spots reachable within one time step: their numbers, how many there are, and how many metres away they are."""
    ids = t.ids
    out, size = np.full((t.spots, FANOUT), -1, np.int32), np.zeros(t.spots, np.int32)
    far = np.zeros((t.spots, FANOUT), np.float32)
    for i in range(t.spots):
        dist, queue, done = {i: 0.0}, [(0.0, i)], []
        while queue:
            d, u = heapq.heappop(queue)
            if d > dist[u]:
                continue
            done.append(u)
            y, x = t.ys[u], t.xs[u]
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    j = int(ids[y + dy, x + dx])
                    if j < 0 or j == u or (dx and dy and (ids[y, x + dx] < 0 or ids[y + dy, x] < 0)):
                        continue
                    reach = d + (1.4142 if dx and dy else 1.0)
                    if reach <= REACH and reach < dist.get(j, np.inf):
                        dist[j] = reach
                        heapq.heappush(queue, (reach, j))
        done = done[:FANOUT]
        out[i, : len(done)], size[i] = done, len(done)
        far[i, : len(done)] = [dist[j] for j in done]
    return out, size, far


@nb.njit(cache=True)
def _sweep(price, nxt, size, far, start, goal, to_site, from_spawn, steps):
    n = price.shape[1]
    cost = np.where(start, 0.0, 1e9)
    back = np.full((steps + 1, n), -1, np.int32)
    best, at = np.full(steps + 1, 1e9), np.full(steps + 1, -1)
    for t in range(steps):
        new = np.full(n, 1e9)
        for i in range(n):
            if cost[i] >= 1e9:
                continue
            for k in range(size[i]):
                j = nxt[i, k]
                if to_site[j] > to_site[i] and from_spawn[j] < from_spawn[i]:
                    continue
                c = cost[i] + price[t + 1, j] + EFFORT * far[i, k]
                if c < new[j]:
                    new[j], back[t + 1, j] = c, i
        cost = new
        for i in range(n):
            if goal[i] and cost[i] < best[t + 1]:
                best[t + 1], at[t + 1] = cost[i], i
    return best, at, back


class Planner:
    def __init__(self, name: str, tracks: Tracks):
        self.t = terrain.load(name)
        self.labels, self.dist = terrain.sites(name)
        self.next, self.size, self.far = steps_from(self.t)
        out = tracks.spots[:, :5, 1]
        visits = np.bincount(out[out >= 0], minlength=self.t.spots)
        #: where attackers stand when the barrier drops: the busiest 400 m², and nothing that was used by accident
        self.spawn = (visits >= 3) & (visits >= np.sort(visits)[-400])
        self.from_spawn = self.t.walking(np.flatnonzero(self.spawn))
        self.goals = terrain.plantable(name)

    def plan(self, risk: np.ndarray, site: int, arrive: int, size: int = 0) -> np.ndarray:
        """Spots per step from barrier drop to arrival. ``risk`` is the forecast with horizon 1, ``size`` how many go
        together."""
        price = -np.log1p(-together(risk.astype(np.float64), size, 1))
        ways = self.next, self.size, self.far, self.spawn, self.goals[site], self.dist[site], self.from_spawn
        _, at, back = _sweep(price, *ways, arrive)
        path = [int(at[arrive])]
        for t in range(arrive, 0, -1):
            path.append(int(back[t, path[-1]]))
        return np.array(path[::-1])


def chance(risk: np.ndarray, path: np.ndarray, size: int = 0) -> float:
    """Chance that the first fight finds you somewhere along a walk that starts when the barrier drops, as long as it
    does not start elsewhere. ``size`` attackers go together, 0 stands for usual company."""
    steps = np.arange(1, len(path))  # nobody can be found before the first step
    return float(1 - np.prod(1 - together(risk[steps, path[1:]].astype(np.float64), size, 1)))


@nb.njit(cache=True)
def _near(cells, spots, first_contact, found, match, xs, ys, path, risk, company, reach, slack, beside, matches):
    out = np.zeros((matches, 5, 3))
    for r in range(len(cells)):
        if match[r] < 0:
            continue
        for t in range(1, min(len(path), first_contact[r])):
            for p in range(5):
                s = spots[r, p, t]
                if s < 0:
                    continue
                close = False
                for q in path[max(0, t - slack) : t + slack + 1]:
                    close |= (xs[q] - xs[s]) ** 2 + (ys[q] - ys[s]) ** 2 <= reach * reach
                if close:
                    k = group_size(cells, r, t, p, beside) - 1
                    out[match[r], k, 0] += 1
                    out[match[r], k, 1] += -np.expm1(-company[k, 0] * (-np.log1p(-risk[t, path[t]])) ** company[k, 1])
                    out[match[r], k, 2] += found[r, p] and t == first_contact[r] - 1
    return out


def passers_by(tracks: Tracks, use: np.ndarray, path: np.ndarray, risk: np.ndarray, met: np.ndarray) -> np.ndarray:
    """Attackers who were within one step (2.7 m, a second and a half) of where a planned walk would have been:
    [match, group size 1-5, (half seconds, risk the plan counts for them, times the first fight found them)]."""
    t = terrain.load(tracks.rounds["map"][0])
    ids = tracks.rounds["series_id"].rank("dense").to_numpy().astype(np.int64) - 1
    args = tracks.cells[:, :5], tracks.spots[:, :5], tracks.first_contact, met, np.where(use, ids, -1)
    ground = t.xs.astype(np.float64), t.ys.astype(np.float64)
    return _near(*args, *ground, path, risk, np.array(COMPANY[1]), REACH, 3, BESIDE, int(ids.max()) + 1)


def real_walks(tracks: Tracks, use: np.ndarray, planner: Planner, site: int) -> list[np.ndarray]:
    """Walks of attackers who reached the site before the first fight, from barrier drop to arrival."""
    goal = planner.goals[site]
    walks = []
    for r in np.flatnonzero(use):
        end = min(int(tracks.first_contact[r]) + 1, tracks.spots.shape[2])
        for p in range(5):
            path = tracks.spots[r, p, :end]
            there = np.flatnonzero((path >= 0) & goal[np.maximum(path, 0)])
            if len(there) and there[0] >= 20 and (path[: there[0] + 1] >= 0).all():
                walks.append(path[: there[0] + 1])
    return walks
