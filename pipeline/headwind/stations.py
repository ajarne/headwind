"""Early-warning stations: where a tripwire or sensor would have noticed real attacks, how early, and what it tells.

A wire spans a passage from wall to wall, at a place where defenders can be before the barrier drops. It "catches" an attack
when an attacker crosses it before the first fight and before the plant, the part of a round in which attackers cannot yet
know where the defence stands.
"""

from __future__ import annotations

import cv2
import numba as nb
import numpy as np
import polars as pl

from . import terrain
from .config import STEP_MS
from .scouting import hits_on_sites, setups
from .tracks import Tracks, waiting_area

LONGEST, SHORTEST = 15.0, 1.5  #: metres, the game's limit for a Trapwire and the narrowest gap worth a wire
ANGLES = 12
SOONER = 3.0  #: seconds a warning has to come before they reach a site
WORTH = 0.05  #: rounds a line has to notice to be worth a place in the list, and at least a third of what the best does


@nb.njit(cache=True)
def _span(floor, x, y, dx, dy, limit):
    """Distance in cells from a point to the wall in one direction."""
    h, w = floor.shape
    k = 0.0
    while k <= limit:
        u, v = int(x + dx * k), int(y + dy * k)
        if u < 0 or v < 0 or u >= w or v >= h or not floor[v, u]:
            return k
        k += 0.5
    return limit + 1


def wires(t: terrain.Terrain, allowed: np.ndarray) -> np.ndarray:
    """The shortest wall-to-wall line through every spot a defender can set up on, if its middle is such a spot, too.
    [k, 4] in fine cells, no duplicates."""
    found = {}
    for s in np.flatnonzero(allowed):
        x, y = t.xs[s] * 2 + 1.0, t.ys[s] * 2 + 1.0
        best = None
        for a in range(ANGLES):
            dx, dy = np.cos(np.pi * a / ANGLES), np.sin(np.pi * a / ANGLES)
            ahead, behind = (_span(t.floor, x, y, sx * dx, sx * dy, LONGEST * 2) for sx in (1, -1))
            length = ahead + behind
            if SHORTEST * 2 <= length <= LONGEST * 2 and (best is None or length < best[0]):
                best = (length, x - dx * behind, y - dy * behind, x + dx * ahead, y + dy * ahead)
        if best and allowed[t.nearest[int((best[2] + best[4]) / 2), int((best[1] + best[3]) / 2)]]:
            found.setdefault(tuple(round(v / 2) for v in best[1:]), best[1:])
    return np.array(list(found.values()), np.float32).reshape(-1, 4)


def strung(t: terrain.Terrain, stood: np.ndarray, aim: np.ndarray) -> np.ndarray:
    """Real Trapwires, from where Cypher stood and looked: along the aim to the first wall within 20 m, and from there
    straight across to the opposite one. [k, 4] in metres, to the half metre. The feed does not have the lines, but it
    says whom they hurt; ``record.wire_lines`` counts how many of the victims stood near a line found this way."""
    blurred = cv2.GaussianBlur(t.floor.astype(np.float32), (0, 0), 1.5)
    slope = cv2.Sobel(blurred, cv2.CV_32F, 1, 0, ksize=3), cv2.Sobel(blurred, cv2.CV_32F, 0, 1, ksize=3)
    lines = []
    for (x, y), (ax, ay) in zip(stood, aim, strict=True):
        flat = np.hypot(ax, ay)
        if flat < 0.05:
            continue
        far = _span(t.floor, x, y, ax / flat, ay / flat, 40.0)
        if not 0 < far <= 40:
            continue
        x, y = x + ax / flat * (far - 0.5), y + ay / flat * (far - 0.5)
        dx, dy = (g[int(y), int(x)] for g in slope)
        steep = np.hypot(dx, dy)
        if steep < 1e-6:
            continue
        dx, dy = dx / steep, dy / steep
        length = 1 + _span(t.floor, x + dx, y + dy, dx, dy, LONGEST * 2)
        if SHORTEST * 2 <= length <= LONGEST * 2:
            lines.append((x, y, x + dx * length, y + dy * length))
    return np.round(np.array(lines, np.float32).reshape(-1, 4)) / 2


@nb.njit(cache=True)
def crossings(cells, dead, until, lines):
    """First step at which any attacker crosses each line, 30000 if none does. cells in quarter metres."""
    rounds, steps, n = cells.shape[0], cells.shape[2], len(lines)
    out = np.full((rounds, n), 30000, np.int16)
    for r in range(rounds):
        for p in range(5):
            px, py = -1.0, -1.0
            for t in range(min(until[r], steps - 1, dead[r, p] - 1) + 1):
                if cells[r, p, t, 0] == 65535:
                    px = -1.0
                    continue
                x, y = cells[r, p, t, 0] * 0.5, cells[r, p, t, 1] * 0.5
                if px >= 0 and (x - px) ** 2 + (y - py) ** 2 < 900 and (x != px or y != py):
                    lox, hix, loy, hiy = min(x, px), max(x, px), min(y, py), max(y, py)
                    for k in range(n):
                        if out[r, k] <= t:
                            continue
                        ax, ay, bx, by = lines[k]
                        if max(ax, bx) < lox or min(ax, bx) > hix or max(ay, by) < loy or min(ay, by) > hiy:
                            continue
                        d1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
                        d2 = (bx - ax) * (y - ay) - (by - ay) * (x - ax)
                        d3 = (x - px) * (ay - py) - (y - py) * (ax - px)
                        d4 = (x - px) * (by - py) - (y - py) * (bx - px)
                        if d1 * d2 <= 0 and d3 * d4 <= 0:
                            out[r, k] = t
                px, py = x, y
    return out


def seconds(steps: np.ndarray) -> np.ndarray:
    """Steps to seconds, as floats: crossing times are small integers and would overflow after 32 s."""
    return steps.astype(np.float64) * STEP_MS / 1000


def quiet_until(tr: Tracks) -> np.ndarray:
    plant = ((tr.rounds["t_plant"] - tr.rounds["t_live"]) / STEP_MS).fill_null(10**6).to_numpy().astype(np.int64)
    return np.minimum(np.minimum(tr.first_contact, plant), tr.cells.shape[2] - 1).astype(np.int64)


def strung_near(name: str, line: np.ndarray, reach: float = 3.0) -> int:
    """How many real Trapwires were put up within three metres of a line. ``line`` in metres."""
    wires = setups(name).filter((pl.col("ability") == "trapwire") & (pl.col("t") < 0)).select("x", "y").to_numpy()
    a, along = line[:2], line[2:] - line[:2]
    share = np.clip((wires - a) @ along / (along @ along), 0, 1)
    return int((np.hypot(*(a + share[:, None] * along - wires).T) < reach).sum())


def rank(name: str, tr: Tracks, use: np.ndarray, top: int = 8, apart: float = 8.0) -> list[dict]:
    """Best wires on a map, at least ``apart`` metres from each other, with what each catch says about the site."""
    t, (zone, names) = terrain.load(name), terrain.zones(name)
    lines = wires(t, waiting_area(name)[1])
    when = crossings(tr.cells[:, :5], tr.dead[:, :5].astype(np.int64), quiet_until(tr), lines)
    caught = when < 30000
    hits = hits_on_sites(name)
    site, arrival = hits["site"].to_numpy(), hits["seconds"].to_numpy()
    labels = terrain.sites(name)[0]
    known = use & (pl.Series(site).is_not_null().to_numpy())
    middle = (lines[:, :2] + lines[:, 2:]) / 4
    out: list[dict] = []
    taken: list[np.ndarray] = []
    share = caught[use].mean(0)
    for k in np.argsort(-share):
        if share[k] < (max(WORTH, out[0]["catches"] / 3) if out else WORTH):
            break
        if any(np.hypot(*(middle[k] - m)) < apart for m in taken):
            continue
        c = caught[:, k] & known
        if c.sum() < 25:
            continue
        ahead = (arrival[c] - seconds(when[c, k]))[np.isfinite(arrival[c])]
        lead = float(np.median(ahead)) if len(ahead) >= 10 else None
        if lead is not None and lead < SOONER:
            continue
        spot = t.nearest[int(middle[k][1] * 2), int(middle[k][0] * 2)]
        taken.append(middle[k])
        out.append(
            {
                "name": names[zone[spot]],
                "line": [float(v) / 2 for v in lines[k]],
                "catches": float(share[k]),
                "lead": lead,
                "sites": {s: float((site[c] == s).mean()) for s in labels},
                "real": strung_near(name, lines[k] / 2),
            }
        )
        if len(out) == top:
            break
    return out
