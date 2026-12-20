"""Draw every map from telemetry alone.

Nobody hands out map geometry with the feeds, and the app ships no Riot artwork. So the pipeline measures the maps:

* **Floor** - where players have stood (34 million positions).
* **Height** - the ability supplement records the caster's altitude (1.5 million casts).
* **Walls** - a scan, like a CT: every gunfight is a ray that got through, every pair of opponents who were close and
  did not fight is a ray that probably did not. Each cell gets the opacity that explains both best.
"""

from __future__ import annotations

import dataclasses
import functools
import heapq
from pathlib import Path

import cv2
import numba as nb
import numpy as np
import polars as pl

from .config import CACHE, CALLOUTS, FINE, GUNS, PAD, THREE_SITES
from .store import games, map_rounds, scan, table


@dataclasses.dataclass(frozen=True)
class Terrain:
    """Fine grid: 0.5 m cells indexed [row = y, col = x]. Coarse cells ("spots") are 1 m, numbered 0..n-1."""

    name: str
    x0: float
    y0: float
    floor: np.ndarray  #: bool, walkable
    height: np.ndarray  #: float32, metres above the lowest floor
    opacity: np.ndarray  #: float32, absorption per fine cell
    xs: np.ndarray  #: coarse column per spot
    ys: np.ndarray  #: coarse row per spot
    nearest: np.ndarray  #: fine cell -> spot id, -1 when far from any floor
    sight: np.ndarray  #: uint8 [n, n], chance that two spots see each other (0-255)

    @property
    def shape(self) -> tuple[int, int]:
        return self.floor.shape

    @property
    def spots(self) -> int:
        return len(self.xs)

    @functools.cached_property
    def ids(self) -> np.ndarray:
        """Coarse grid with spot numbers, -1 where there is no floor. One cell of margin saves bounds checks."""
        grid = np.full((self.ys.max() + 3, self.xs.max() + 3), -1, np.int32)
        grid[self.ys, self.xs] = np.arange(self.spots)
        return grid

    def to_cells(self, xy: np.ndarray) -> np.ndarray:
        """Game units -> fine cells (float)."""
        return (np.asarray(xy, np.float32) - np.array([self.x0, self.y0], np.float32)) / FINE

    def spot_of(self, xy: np.ndarray) -> np.ndarray:
        """Game units -> spot id, -1 for positions off the map."""
        cells = self.to_cells(xy)
        ok = np.isfinite(cells).all(-1)
        col = np.where(ok, cells[..., 0], 0).astype(int)
        row = np.where(ok, cells[..., 1], 0).astype(int)
        h, w = self.shape
        ok &= (row >= 0) & (row < h) & (col >= 0) & (col < w)
        return np.where(ok, self.nearest[np.clip(row, 0, h - 1), np.clip(col, 0, w - 1)], -1).astype(np.int32)

    def walking(self, sources) -> np.ndarray:
        """Walking distance in metres from the nearest source spot to every spot."""
        return _walk(self, {int(s): 0.0 for s in np.atleast_1d(sources)})[0]

    def smooth(self, values: np.ndarray, sigma: float) -> np.ndarray:
        """Gaussian smoothing on the floor (not normalised, so ratios of two smoothed sums stay exact)."""
        grid = np.zeros((self.ys.max() + 1, self.xs.max() + 1), np.float32)
        grid[self.ys, self.xs] = values
        return cv2.GaussianBlur(grid, (0, 0), sigma)[self.ys, self.xs]

    def save(self) -> None:
        path = _path(self.name)
        path.parent.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(path, **{f.name: getattr(self, f.name) for f in dataclasses.fields(self) if f.name != "name"})


def _path(name: str) -> Path:
    return CACHE / "terrain" / f"{name}.npz"


@functools.lru_cache(maxsize=3)
def load(name: str) -> Terrain:
    with np.load(_path(name)) as z:
        fields = {k: z[k] for k in z.files}
    return Terrain(name=name, **(fields | {"x0": float(fields["x0"]), "y0": float(fields["y0"])}))


def _walk(t: Terrain, sources: dict[int, float]) -> tuple[np.ndarray, np.ndarray]:
    """Dijkstra over spots; also returns which source each spot belongs to."""
    dist, owner = np.full(t.spots, np.inf), np.full(t.spots, -1)
    queue = []
    for s, d in sources.items():
        dist[s], owner[s] = d, s
        queue.append((d, s))
    heapq.heapify(queue)
    ids = t.ids
    while queue:
        d, i = heapq.heappop(queue)
        if d > dist[i]:
            continue
        y, x = t.ys[i], t.xs[i]
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                j = ids[y + dy, x + dx]  # row or column -1 hits the empty margin
                if j < 0 or j == i or (dx and dy and (ids[y, x + dx] < 0 or ids[y + dy, x] < 0)):
                    continue
                reach = d + (1.4142 if dx and dy else 1.0)
                if reach < dist[j]:
                    dist[j], owner[j] = reach, owner[i]
                    heapq.heappush(queue, (reach, int(j)))
    return dist, owner


# --- building ---------------------------------------------------------------------------------------------


def _floor(xy: np.ndarray, h: int, w: int) -> np.ndarray:
    col, row = np.floor(xy[:, 0]).astype(int), np.floor(xy[:, 1]).astype(int)
    ok = (col >= 0) & (col < w) & (row >= 0) & (row < h)
    visits = np.bincount(row[ok] * w + col[ok], minlength=h * w).reshape(h, w)
    floor = visits >= 2
    count, labels, stats, _ = cv2.connectedComponentsWithStats(floor.astype(np.uint8), connectivity=4)
    big = np.zeros(count, bool)
    big[1:] = stats[1:, cv2.CC_STAT_AREA] >= 60  # drops players who fell off the map and tracking glitches
    floor = big[labels]
    closed = cv2.morphologyEx(floor.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((2, 2), np.uint8)).astype(bool)
    return floor | (closed & (visits >= 1))


def _height(cells: np.ndarray, z: np.ndarray, floor: np.ndarray) -> np.ndarray:
    """Median altitude per cell, spread outwards to cells nobody cast from."""
    h, w = floor.shape
    col, row = cells[:, 0].astype(int), cells[:, 1].astype(int)
    ok = (col >= 0) & (col < w) & (row >= 0) & (row < h)
    key, z = row[ok] * w + col[ok], z[ok]
    order = np.lexsort((z, key))
    key, z = key[order], z[order]
    starts = np.flatnonzero(np.r_[True, key[1:] != key[:-1]])
    ends = np.r_[starts[1:], len(key)]
    height, known = np.zeros(h * w, np.float32), np.zeros(h * w, bool)
    height[key[starts]], known[key[starts]] = z[(starts + ends) // 2], True
    height, known = height.reshape(h, w), known.reshape(h, w) & floor
    kernel = np.ones((3, 3), np.float32)
    while not known[floor].all():
        total = cv2.filter2D(height * known, -1, kernel, borderType=cv2.BORDER_CONSTANT)
        count = cv2.filter2D(known.astype(np.float32), -1, kernel, borderType=cv2.BORDER_CONSTANT)
        fresh = ~known & (count > 0.5)
        if not fresh.any():
            break
        height[fresh] = (total / np.maximum(count, 1))[fresh]
        known |= fresh
    base = np.percentile(height[floor], 1)
    return np.where(floor, (height - base) / 100, 0).astype(np.float32)


@nb.njit(cache=True, fastmath=True)
def _scan(rays, through, weight, opacity, prior, w, h, epochs, rate, pull, seed):
    """Fit opacities so that P(ray gets through) = exp(-sum of opacity along it). Plain stochastic gradient descent."""
    np.random.seed(seed)
    order = np.arange(len(rays))
    cells, lengths = np.empty(4096, np.int64), np.empty(4096, np.float32)
    for _ in range(epochs):
        np.random.shuffle(order)
        for k in order:
            ax, ay, bx, by = rays[k]
            d = ((ax - bx) ** 2 + (ay - by) ** 2) ** 0.5
            n, m, last, total = int(d * 1.5) + 1, 0, -1, 0.0
            for i in range(n + 1):
                x, y = int(ax + (bx - ax) * i / n), int(ay + (by - ay) * i / n)
                if x < 0 or y < 0 or x >= w or y >= h:
                    continue
                c = y * w + x
                if c == last:
                    lengths[m - 1] += d / n
                else:
                    cells[m], lengths[m], last = c, d / n, c
                    m += 1
            for i in range(m):
                total += opacity[cells[i]] * lengths[i]
            p = min(np.exp(-total), 0.98)
            slope = rate * weight[k] * (1.0 if through[k] else -p / (1 - p))
            slope = max(-0.15, min(0.15, slope))
            for i in range(m):
                c = cells[i]
                opacity[c] = max(0.0, opacity[c] - slope * lengths[i] - rate * pull * (opacity[c] - prior[c]))
        rate *= 0.7


@nb.njit(cache=True, fastmath=True)
def transparency(rays, opacity, w, h):
    """Chance that each ray (fine cells) is unobstructed."""
    out = np.empty(len(rays), np.float32)
    for k in range(len(rays)):
        ax, ay, bx, by = rays[k]
        d = ((ax - bx) ** 2 + (ay - by) ** 2) ** 0.5
        n, total = int(d * 1.5) + 1, 0.0
        for i in range(n + 1):
            x, y = int(ax + (bx - ax) * i / n), int(ay + (by - ay) * i / n)
            if 0 <= x < w and 0 <= y < h:
                total += opacity[y * w + x] * d / n
        out[k] = np.exp(-total)
    return out


@nb.njit(cache=True, fastmath=True)
def _sight_matrix(cx, cy, opacity, w, reach):
    n = len(cx)
    out = np.zeros((n, n), np.uint8)
    for i in range(n):
        for j in range(i, n):
            d = ((cx[i] - cx[j]) ** 2 + (cy[i] - cy[j]) ** 2) ** 0.5
            if d > reach:
                continue
            steps, total = int(d * 1.5) + 1, 0.0
            for k in range(steps + 1):
                x, y = int(cx[i] + (cx[j] - cx[i]) * k / steps), int(cy[i] + (cy[j] - cy[i]) * k / steps)
                total += opacity[y * w + x] * d / steps
                if total > 5:
                    break
            out[i, j] = out[j, i] = int(np.exp(-total) * 255)
    return out


def gunfight_rays(name: str) -> pl.DataFrame:
    """Every bullet that hurt an opponent: a proven line of sight, in game units."""
    ids = games().filter(pl.col("map") == name).select("game_id", "series_id", "date")
    hits = table("damage").filter((pl.col("kind") == "damaged") & pl.col("source").is_in(GUNS)).join(ids, on="game_id")
    far = ((pl.col("ax") - pl.col("bx")) ** 2 + (pl.col("ay") - pl.col("by")) ** 2).sqrt()
    # in a fixed order: the scan learns ray by ray, and a join promises none
    return hits.drop_nulls(["ax", "ay", "bx", "by", "a", "b"]).filter(far < 9000).sort("game_id", "round", "t", "a", "b")


def quiet_rays(name: str, hits: pl.DataFrame, sample: int = 260_000, seed: int = 7) -> pl.DataFrame:
    """Opponents within 60 m of each other, neither of whom hit or was hit for four seconds either way."""
    rng = np.random.default_rng(seed)
    ids = games().filter(pl.col("map") == name).select("game_id", "series_id", "date")
    snaps = scan("snaps").filter(pl.col("t") >= 0).join(ids.lazy(), on="game_id").collect()
    # in a fixed order, so that the same seed draws the same sample; some moments are on file twice
    snaps = snaps.sort("game_id", "round", "t", "alive", pl.col("pos").hash(0)).sample(n=min(len(snaps), sample), seed=seed)
    seats: dict[str, dict[int, str]] = {}
    for game, seat, team in table("roster").join(ids, on="game_id", how="semi").select("game_id", "seat", "team_id").iter_rows():
        seats.setdefault(game, {})[seat] = team
    busy: dict[tuple, list[int]] = {}
    for game, rnd, t, a, b in hits.select("game_id", "round", "t", "a", "b").iter_rows():
        busy.setdefault((game, rnd, a), []).append(t)
        busy.setdefault((game, rnd, b), []).append(t)
    rows = []
    for game, rnd, t, alive, pos, series, date in snaps.select(
        "game_id", "round", "t", "alive", "pos", "series_id", "date"
    ).iter_rows():
        teams = seats.get(game, {})
        names = sorted(set(teams.values()))
        if len(names) != 2:
            continue
        pick = []
        for side in names:
            group = [s for s in range(10) if alive >> s & 1 and teams.get(s) == side and pos[2 * s] is not None]
            if group:
                pick.append(group[rng.integers(len(group))])
        if len(pick) != 2:
            continue
        a, b = pick
        ax, ay, bx, by = pos[2 * a], pos[2 * a + 1], pos[2 * b], pos[2 * b + 1]
        if not 200 < np.hypot(ax - bx, ay - by) < 6000:
            continue
        if any(abs(u - t) < 4000 for p in pick for u in busy.get((game, rnd, p), ())):
            continue
        rows.append((series, date, ax, ay, bx, by))
    return pl.DataFrame(rows, schema=["series_id", "date", "ax", "ay", "bx", "by"], orient="row")


def fit_opacity(floor: np.ndarray, hits: np.ndarray, quiet: np.ndarray) -> np.ndarray:
    """CT scan. Rays are [k, 4] in fine cells."""
    h, w = floor.shape
    prior = np.where(floor, 0.0, 0.35).astype(np.float32).ravel()
    opacity = prior.copy()
    rays = np.r_[hits, quiet].astype(np.float32)
    through = np.r_[np.ones(len(hits), bool), np.zeros(len(quiet), bool)]
    # quiet pairs are weaker evidence: some do see each other and simply do not shoot
    weight = np.where(through, 1.0, 0.35).astype(np.float32)
    _scan(rays, through, weight, opacity, prior, w, h, 8, 0.03, 0.02, 1)
    return opacity.reshape(h, w)


def as_rays(frame: pl.DataFrame, x0: float, y0: float) -> np.ndarray:
    raw = frame.select("ax", "ay", "bx", "by").to_numpy().astype(np.float32)
    return (raw - np.array([x0, y0, x0, y0], np.float32)) / FINE


def build(name: str) -> Terrain:
    g = games().filter(pl.col("map") == name)
    x0, y0 = g["x0"].min() - PAD, g["y0"].min() - PAD
    w, h = int(np.ceil((g["x1"].max() + PAD - x0) / FINE)), int(np.ceil((g["y1"].max() + PAD - y0) / FINE))
    ids = g.lazy().select("game_id")
    snaps = scan("snaps").filter(pl.col("t") >= 0).join(ids, on="game_id", how="semi").select("pos", "alive").collect()
    pos = snaps["pos"].explode().to_numpy().reshape(-1, 10, 2)
    standing = (snaps["alive"].to_numpy()[:, None] >> np.arange(10) & 1).astype(bool) & np.isfinite(pos).all(-1)
    floor = _floor((pos[standing] - np.array([x0, y0])) / FINE, h, w)
    casts = scan("casts").join(ids, on="game_id", how="semi").select("x", "y", "z").drop_nulls().collect().to_numpy()
    height = _height((casts[:, :2] - np.array([x0, y0])) / FINE, casts[:, 2], floor)
    hits = gunfight_rays(name)
    opacity = fit_opacity(floor, as_rays(hits, x0, y0), as_rays(quiet_rays(name, hits), x0, y0))

    coarse = floor[: h // 2 * 2, : w // 2 * 2].reshape(h // 2, 2, w // 2, 2).sum((1, 3)) >= 2
    ys, xs = np.nonzero(coarse)
    ids_grid = np.full(coarse.shape, -1, np.int32)
    ids_grid[ys, xs] = np.arange(len(xs))
    fine_ids = np.full((h, w), -1, np.int32)
    fine_ids[: h // 2 * 2, : w // 2 * 2] = np.kron(ids_grid, np.ones((2, 2), np.int32))
    nearest = _nearest(fine_ids, reach=8)
    sight = _sight_matrix(xs * 2.0 + 1, ys * 2.0 + 1, opacity.ravel(), w, 140.0)
    terrain = Terrain(name, float(x0), float(y0), floor, height, opacity, xs, ys, nearest, sight)
    terrain.save()
    load.cache_clear()
    return terrain


def _nearest(ids: np.ndarray, reach: float) -> np.ndarray:
    """Give every cell the number of the closest numbered cell within ``reach`` cells."""
    empty = (ids < 0).astype(np.uint8)
    dist, labels = cv2.distanceTransformWithLabels(empty, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    lookup = np.full(labels.max() + 1, -1, np.int32)
    lookup[labels[ids >= 0]] = ids[ids >= 0]
    return np.where(dist <= reach, lookup[labels], -1).astype(np.int32)


# --- places -----------------------------------------------------------------------------------------------

SPAWN = {"Attacker Side": "Attacker spawn", "Defender Side": "Defender spawn"}


def callouts(name: str) -> pl.DataFrame:
    """Place names and their anchor points, from the community API valorant-api.com."""
    frame = pl.read_csv(CALLOUTS).filter(pl.col("map").str.to_lowercase() == name)
    label = pl.struct("super", "region").map_elements(
        lambda r: (
            r["region"]
            if r["super"] == "Defender Side" and r["region"] != "Spawn"
            else SPAWN.get(r["super"], "")
            if r["region"] == "Spawn"
            else f"{r['super']} {r['region']}".replace("Attacker Side ", "")
        ),
        return_dtype=pl.Utf8,
    )
    return frame.with_columns(label=label)


#: Further anchor points, set by hand, for places that their one label does not cover: without them the nook beside C Long
#: would own the lane, and a passage the room in front of it.
LONG_PLACES = {
    ("haven", "C Long"): [(-2650, -6950), (-2650, -6250)],
    ("ascent", "B Lobby"): [(-2000, -3650), (-1200, -3850)],
    ("pearl", "B Link"): [(5150, -2050)],
}


@functools.lru_cache(maxsize=12)
def zones(name: str) -> tuple[np.ndarray, list[str]]:
    """Zone number per spot: the callout one reaches first on foot, so zones stop at walls. A site is where the spike gets
    planted, whatever the closest label says."""
    t, c = load(name), callouts(name)
    labels = c["label"].to_list()
    points = [(i, xy) for i, xy in enumerate(c.select("x", "y").iter_rows())]
    points += [(labels.index(label), xy) for (where, label), more in LONG_PLACES.items() if where == name for xy in more]
    anchors = t.to_cells(np.array([xy for _, xy in points])) / 2
    nearest = [int(np.argmin((t.xs + 0.5 - ax) ** 2 + (t.ys + 0.5 - ay) ** 2)) for ax, ay in anchors]
    owner = _walk(t, {s: 0.0 for s in nearest})[1]
    number = {s: i for s, (i, _) in reversed(list(zip(nearest, points, strict=True)))}
    zone = np.array([number.get(int(o), 0) for o in owner])
    for site, area in zip(sites(name)[0], plantable(name), strict=True):
        zone[area] = labels.index(f"{site} Site")
    return zone, labels


@functools.lru_cache(maxsize=12)
def sites(name: str) -> tuple[list[str], np.ndarray]:
    """Bomb sites from where the spike was really planted: names and walking distance from each site to every spot."""
    t = load(name)
    plants = map_rounds(name).select("plant_x", "plant_y").drop_nulls().to_numpy().astype(np.float32)
    k = 3 if name in THREE_SITES else 2
    criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 60, 0.5)
    cv2.setRNGSeed(1)
    _, _, centres = cv2.kmeans(plants, k, None, criteria, 8, cv2.KMEANS_PP_CENTERS)
    c = callouts(name).filter(pl.col("region") == "Site")
    labels, dist = [], []
    for centre in centres:
        gap = (c["x"].to_numpy() - centre[0]) ** 2 + (c["y"].to_numpy() - centre[1]) ** 2
        labels.append(c["super"][int(gap.argmin())])
        dist.append(t.walking(int(t.spot_of(centre[None])[0])))
    order = np.argsort(labels)
    return [labels[i] for i in order], np.array(dist)[order]


ON_SITE = 9.0  #: metres of walking distance around the middle of all plants


@functools.lru_cache(maxsize=12)
def plantable(name: str) -> np.ndarray:
    """bool [site, spot]: where the spike gets planted, give or take a step."""
    t, (_, dist) = load(name), sites(name)
    plants = t.spot_of(map_rounds(name).select("plant_x", "plant_y").drop_nulls().to_numpy().astype(np.float32))
    often = np.bincount(plants[plants >= 0], minlength=t.spots) >= 2
    return (t.walking(np.flatnonzero(often)) <= 1.5) & (dist <= ON_SITE)
