"""Where all ten players were, twice a second, in every live round.

Snapshots are 1-4 s apart. Between two of them a player is moved in a straight line if that line stays on the floor and
along the shortest walk otherwise, so nobody is ever interpolated through a wall.
"""

from __future__ import annotations

import dataclasses
import functools

import cv2
import numba as nb
import numpy as np
import polars as pl

from . import terrain
from .config import CACHE, GUNS, STEP_MS, STEPS
from .store import map_rounds, scan, table


@dataclasses.dataclass(frozen=True)
class Tracks:
    """Players 0-4 attack, 5-9 defend."""

    rounds: pl.DataFrame  #: one row per round, aligned with the arrays
    cells: np.ndarray  #: uint16 [round, player, step, xy], quarter metres, 65535 = unknown
    seat: np.ndarray  #: int8 [round, player], seat in GRID's roster
    dead: np.ndarray  #: int16 [round, player], step of death (STEPS if alive)
    first_contact: np.ndarray  #: int32 [round], step of the first bullet that hurt an opponent (10**6 if none)
    duel: np.ndarray  #: int8 [round, 2], players in that first fight (attacker, defender), -1 if none

    @functools.cached_property
    def spots(self) -> np.ndarray:
        """Spot id per player and step, -1 when unknown."""
        t = terrain.load(self.rounds["map"][0])
        known = self.cells[..., 0] != 65535
        col, row = np.where(known, self.cells[..., 0] // 2, 0), np.where(known, self.cells[..., 1] // 2, 0)
        h, w = t.shape
        return np.where(known, t.nearest[np.minimum(row, h - 1), np.minimum(col, w - 1)], -1).astype(np.int32)


@nb.njit(cache=True)
def _blocked(floor, ax, ay, bx, by):
    h, w = floor.shape
    n, bad = int(((ax - bx) ** 2 + (ay - by) ** 2) ** 0.5 * 2) + 1, 0
    for i in range(n + 1):
        x, y = int(ax + (bx - ax) * i / n), int(ay + (by - ay) * i / n)
        if x < 0 or y < 0 or x >= w or y >= h or not floor[y, x]:
            bad += 1
    return bad > 1


@nb.njit(cache=True)
def _onto_floor(floor, x, y):
    h, w = floor.shape
    ix, iy = int(x), int(y)
    for r in range(8):
        best, bx, by = 1e9, -1, -1
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                if max(abs(dx), abs(dy)) != r:
                    continue
                u, v = ix + dx, iy + dy
                if 0 <= u < w and 0 <= v < h and floor[v, u] and dx * dx + dy * dy < best:
                    best, bx, by = dx * dx + dy * dy, u, v
        if bx >= 0:
            return bx, by
    return -1, -1


@nb.njit(cache=True)
def shortest_walk(floor, sx, sy, gx, gy, cost, came, heap, key, limit=4000):
    """A* on the fine grid. Returns the path as cell numbers from goal to start, empty when out of budget."""
    h, w = floor.shape
    start, goal = sy * w + sx, gy * w + gx
    touched = [start]
    heap[0], key[0], cost[start], came[start] = start, 0.0, 0.0, start
    size, expanded, found = 1, 0, False
    while size > 0 and expanded < limit:
        c = heap[0]
        size -= 1
        if size > 0:
            v, kv, i = heap[size], key[size], 0
            while True:
                child = 2 * i + 1
                if child >= size:
                    break
                if child + 1 < size and key[child + 1] < key[child]:
                    child += 1
                if key[child] >= kv:
                    break
                heap[i], key[i], i = heap[child], key[child], child
            heap[i], key[i] = v, kv
        if c == goal:
            found = True
            break
        expanded += 1
        cy, cx = c // w, c % w
        for dy in range(-1, 2):
            for dx in range(-1, 2):
                x, y = cx + dx, cy + dy
                if (dx == 0 and dy == 0) or x < 0 or y < 0 or x >= w or y >= h or not floor[y, x]:
                    continue
                if dx != 0 and dy != 0 and not (floor[cy, x] and floor[y, cx]):
                    continue
                g, q = cost[c] + (1.4142 if dx != 0 and dy != 0 else 1.0), y * w + x
                if g < cost[q] - 1e-6:
                    if cost[q] > 1e8:
                        touched.append(q)
                    cost[q], came[q] = g, c
                    if size < len(heap):
                        f, i = g + ((x - gx) ** 2 + (y - gy) ** 2) ** 0.5, size
                        size += 1
                        while i > 0 and key[(i - 1) // 2] > f:
                            heap[i], key[i], i = heap[(i - 1) // 2], key[(i - 1) // 2], (i - 1) // 2
                        heap[i], key[i] = q, f
    path = [goal] if found else [0][:0]
    while found and path[-1] != start:
        path.append(came[path[-1]])
    for q in touched:
        cost[q] = 1e9
    return np.array(path, np.int64)


@nb.njit(cache=True)
def _along(path, w, share):
    """Point at a share of the way from the start (the path runs backwards)."""
    total = 0.0
    for i in range(1, len(path)):
        total += ((path[i] % w - path[i - 1] % w) ** 2 + (path[i] // w - path[i - 1] // w) ** 2) ** 0.5
    left = total * (1 - share)
    for i in range(1, len(path)):
        ax, ay, bx, by = path[i - 1] % w, path[i - 1] // w, path[i] % w, path[i] // w
        d = ((bx - ax) ** 2 + (by - ay) ** 2) ** 0.5
        if d >= left:
            return ax + (bx - ax) * left / d + 0.5, ay + (by - ay) * left / d + 0.5
        left -= d
    return path[-1] % w + 0.5, path[-1] // w + 0.5


@nb.njit(cache=True)
def resample(times, where, first, last, floor, step, steps):
    """times [k] ms, where [k, 10, 2] in fine cells, rows first[r]:last[r] belong to round r."""
    h, w = floor.shape
    out = np.full((len(first), 10, steps, 2), np.nan, np.float32)
    cost, came = np.full(h * w, 1e9), np.zeros(h * w, np.int64)
    heap, key = np.zeros(200_000, np.int64), np.zeros(200_000)
    for r in range(len(first)):
        for p in range(10):
            prev = -1
            for i in range(first[r], last[r]):
                x, y = where[i, p]
                if not (np.isfinite(x) and 0 <= x < w and 0 <= y < h):
                    continue
                if prev >= 0 and times[i] > times[prev]:
                    ta, tb = times[prev], times[i]
                    ax, ay = where[prev, p]
                    k0, k1 = max(0, int(np.ceil(ta / step))), min(steps - 1, int(np.floor(tb / step)))
                    path = np.empty(0, np.int64)
                    far = ((ax - x) ** 2 + (ay - y) ** 2) ** 0.5
                    if k1 >= k0 and tb - ta > 600 and 3 < far < 160 and _blocked(floor, ax, ay, x, y):
                        sx, sy = _onto_floor(floor, ax, ay)
                        gx, gy = _onto_floor(floor, x, y)
                        if sx >= 0 and gx >= 0:
                            path = shortest_walk(floor, sx, sy, gx, gy, cost, came, heap, key)
                    for k in range(k0, k1 + 1):
                        share = (k * step - ta) / (tb - ta)
                        if len(path) > 1:
                            out[r, p, k, 0], out[r, p, k, 1] = _along(path, w, share)
                        else:
                            out[r, p, k, 0], out[r, p, k, 1] = ax + (x - ax) * share, ay + (y - ay) * share
                prev = i
    return out


def build(name: str) -> None:
    t = terrain.load(name)
    rounds = map_rounds(name)
    ids = rounds.select("game_id").unique().lazy()
    snaps = scan("snaps").join(ids, on="game_id", how="semi").sort("game_id", "round", "t", maintain_order=True).collect()
    where = t.to_cells(snaps["pos"].explode().to_numpy().reshape(-1, 10, 2))
    times, alive = snaps["t"].to_numpy().astype(np.float64), snaps["alive"].to_numpy()
    spans = (
        snaps.select("game_id", "round")
        .with_row_index("i")
        .group_by("game_id", "round")
        .agg(first=pl.col("i").min().cast(pl.Int64), last=pl.col("i").max().cast(pl.Int64) + 1)
    )
    rounds = rounds.join(spans, on=["game_id", "round"], how="inner").sort("t_start")

    teams: dict[str, dict[int, str]] = {}
    for game, seat, team in table("roster").select("game_id", "seat", "team_id").iter_rows():
        teams.setdefault(game, {})[seat] = team
    seat = np.full((len(rounds), 10), -1, np.int8)
    for r, (game, atk, dfn) in enumerate(rounds.select("game_id", "atk", "dfn").iter_rows()):
        sides = [[s for s, who in teams[game].items() if who == side and s < 10] for side in (atk, dfn)]
        if len(sides[0]) == len(sides[1]) == 5:
            seat[r] = sides[0] + sides[1]
    full = seat[:, 0] >= 0
    rounds, seat = rounds.filter(pl.Series(full)), seat[full]

    first, last = rounds["first"].to_numpy(), rounds["last"].to_numpy()
    track = resample(times, where, first, last, t.floor, float(STEP_MS), STEPS)
    track = np.take_along_axis(track, seat[:, :, None, None].astype(np.int64), axis=1)
    dead = np.full((len(rounds), 10), STEPS, np.int16)
    for r in range(len(rounds)):
        down = (alive[first[r] : last[r], None] >> seat[r] & 1) == 0
        hit = down.any(0)
        steps = np.ceil(times[first[r] + down.argmax(0)] / STEP_MS).clip(0, STEPS)
        dead[r, hit] = steps[hit]
    start, duel = _first_fights(rounds, seat)
    cells = np.where(np.isfinite(track), np.clip(np.round(track * 2), 0, 2046), 65535).astype(np.uint16)
    waiting = np.array([_waiting(t, times, where, first, last, seat[:, side]) for side in (slice(0, 5), slice(5, 10))])
    folder = CACHE / "tracks"
    folder.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(folder / f"{name}.npz", cells=cells, seat=seat, dead=dead, first_contact=start, duel=duel)
    np.save(folder / f"{name}-waiting.npy", waiting)
    rounds.drop("first", "last").write_parquet(folder / f"{name}.parquet")
    load.cache_clear()
    waiting_area.cache_clear()


def _waiting(t, times: np.ndarray, where: np.ndarray, first: np.ndarray, last: np.ndarray, seats: np.ndarray) -> np.ndarray:
    """bool [spot]: where one side stands during the buy phase, give or take a step. The barrier keeps both
    sides apart, so the edge of this area is the barrier. Lone dots behind it are players who reconnected."""
    count = np.zeros(t.spots, np.int64)
    for r in range(len(first)):
        k = np.arange(first[r], last[r])
        at = where[k[times[k] < 0]][:, seats[r]].reshape(-1, 2)
        ok = np.isfinite(at).all(1) & (at >= 0).all(1) & (at < np.array(t.shape[::-1])).all(1)
        spot = t.nearest[at[ok, 1].astype(int), at[ok, 0].astype(int)]
        count += np.bincount(spot[spot >= 0], minlength=t.spots)
    grid = np.zeros_like(t.ids)
    grid[t.ys, t.xs] = count >= 3
    n, part = cv2.connectedComponents(grid.astype(np.uint8), connectivity=8)
    part = np.where(count >= 3, part[t.ys, t.xs], 0)
    share = np.bincount(part, count, n) / max(1, count.sum())
    return t.walking(np.flatnonzero((part > 0) & (share[part] >= 0.01))) <= 1


def _first_fights(rounds: pl.DataFrame, seat: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    hits = (
        table("damage")
        .filter((pl.col("kind") == "damaged") & (pl.col("t") >= 0) & pl.col("source").is_in(GUNS))
        .sort("t")
        .group_by("game_id", "round", maintain_order=True)
        .agg(pl.col("t", "a", "b").first())
    )
    joined = rounds.select("game_id", "round").join(hits, on=["game_id", "round"], how="left", maintain_order="left")
    t = joined["t"].to_numpy()
    start = np.where(np.isfinite(t.astype(float)), np.ceil(np.nan_to_num(t.astype(float)) / STEP_MS), 10**6).astype(np.int32)
    duel = np.full((len(rounds), 2), -1, np.int8)
    for r, (a, b) in enumerate(joined.select("a", "b").iter_rows()):
        players = [int(np.flatnonzero(seat[r] == s)[0]) for s in (a, b) if s is not None and s in seat[r]]
        if len(players) == 2 and min(players) < 5 <= max(players):
            duel[r] = min(players), max(players)
    return start, duel


@functools.lru_cache(maxsize=12)
def waiting_area(name: str) -> np.ndarray:
    """bool [side, spot]: where attackers (0) and defenders (1) can be, and put things, before the barrier drops."""
    return np.load(CACHE / "tracks" / f"{name}-waiting.npy")


@functools.lru_cache(maxsize=2)
def load(name: str) -> Tracks:
    folder = CACHE / "tracks"
    with np.load(folder / f"{name}.npz") as z:
        return Tracks(rounds=pl.read_parquet(folder / f"{name}.parquet"), **{k: z[k] for k in z.files})
