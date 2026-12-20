"""The contact forecast: how likely is the round's first fight to find an attacker, by place and time?

A fight finds you when it starts on you or on a teammate beside you, at most 8 m away and in sight. Counting only the
player who is shot first would make every lane that teams enter together look five times safer than it is.

Counting alone is too noisy for 6,000 spots x 200 time steps, so the estimate is built like a climate map, from coarse to
fine. Every level only says how far it departs from the level above, and only as far as its own evidence carries:

    round clock  ->  zone  ->  zone at that time  ->  spot inside the zone  ->  spot in that phase

``horizon=1`` gives the risk per half second, which the route planner adds up along a path. ``horizon=10`` gives the
number shown to coaches: the chance that the first fight finds you within the next five seconds.
"""

from __future__ import annotations

import dataclasses

import numba as nb
import numpy as np

from . import terrain
from .config import ROUND_SECONDS, STEPS
from .tracks import Tracks

PHASES = ((0, 20), (20, 50), (50, STEPS))  #: 0-10 s, 10-25 s, later (steps)
BESIDE = 8.0  #: metres


@dataclasses.dataclass(frozen=True)
class Tuning:
    """Strength of each level, as the number of expected fights at which its own evidence counts half, and kernel widths."""

    zone: float
    zone_time: float
    spot: float
    phase: float
    width: float  #: metres
    early: float = 0.8  #: steps, kernel width at the start of the round
    growth: float = 0.3  #: later events are rarer, so the kernel widens
    widest: float = 14.0


#: Chosen on five maps by log loss: fit on the first half of the calendar, scored on the next 20%. The last 30% is what
#: the track record is made of. Windows of five seconds overlap, hence the larger numbers.
TUNED = {
    1: Tuning(3.0, 2.0, 0.3, 0.6, 1.4, early=0.5, growth=0.4, widest=20.0),
    10: Tuning(30.0, 40.0, 0.6, 5.0, 1.8, early=2.0, growth=0.4, widest=20.0),
}

#: Loud numbers need loud evidence: unless fights in the zone have found 30 attackers within four seconds either way,
#: the forecast does not go above a 30% chance per five seconds.
ENOUGH, AROUND, LOUDEST = 30, 8, 0.3


#: The field speaks for an attacker in usual company, with about one teammate near. But a group of five is easier to run
#: into than one player alone, above all in places that are quiet otherwise. (b, a) for one to five attackers together: a
#: risk of h, as in chance = 1 - exp(-h), becomes b * h ** a. Per horizon, learned on the tuning matches (trial.company)
#: and scored on later ones (record.py).
COMPANY = {
    1: ((1.38, 1.13), (0.88, 0.97), (0.69, 0.86), (0.74, 0.83), (0.54, 0.72)),
    10: ((0.72, 0.99), (0.79, 0.91), (0.82, 0.80), (0.86, 0.75), (1.13, 0.79)),
}


def together(p: np.ndarray, size: int, horizon: int) -> np.ndarray:
    """The field for so many attackers together, 0 for usual company."""
    if not size:
        return p
    b, a = COMPANY[horizon][size - 1]
    return -np.expm1(-b * (-np.log1p(-p)) ** a)


@nb.njit(cache=True)
def _count(spots, first_contact, found, use, side, horizon, steps, n):
    here, fights = np.zeros((steps, n), np.float32), np.zeros((steps, n), np.float32)
    for r in range(len(spots)):
        if not use[r]:
            continue
        end = min(first_contact[r], steps)
        for p in range(5):
            for t in range(end):
                s = spots[r, side * 5 + p, t]
                if s >= 0:
                    here[t, s] += 1
                    if found[r, p] and t >= first_contact[r] - horizon:
                        fights[t, s] += 1
    return here, fights


def found(tracks: Tracks, side: int = 0) -> np.ndarray:
    """bool [round, 5]: does the first fight find this player? side 0 = attackers, 1 = defenders."""
    t = terrain.load(tracks.rounds["map"][0])
    rows = np.arange(len(tracks.rounds))
    step = np.minimum(tracks.first_contact, STEPS - 1)
    team = slice(side * 5, side * 5 + 5)
    shot = np.maximum(tracks.duel[:, side].astype(int) - side * 5, 0)
    at = np.take_along_axis(tracks.cells[:, team], step[:, None, None, None], 2)[:, :, 0] / 4.0  # metres
    spot = np.take_along_axis(tracks.spots[:, team], step[:, None, None], 2)[:, :, 0]
    near = np.hypot(*np.moveaxis(at - at[rows, shot][:, None], -1, 0)) <= BESIDE
    centre = spot[rows, shot][:, None]
    sees = (spot >= 0) & (centre >= 0) & (t.sight[np.maximum(spot, 0), np.maximum(centre, 0)] > 127)
    out = near & sees
    out[rows, shot] = True
    out[(tracks.duel[:, side] < 0) | (tracks.first_contact >= STEPS)] = False
    return out


def count(tracks: Tracks, use: np.ndarray, horizon: int = 1, side: int = 0) -> tuple[np.ndarray, np.ndarray]:
    """Visits and fights per [step, spot] before first contact. side 0 = attackers, 1 = defenders."""
    n = terrain.load(tracks.rounds["map"][0]).spots
    known = use & ((tracks.duel[:, side] >= 0) | (tracks.first_contact >= STEPS))
    return _count(tracks.spots, tracks.first_contact, found(tracks, side), known, side, horizon, STEPS, n)


def fit(name: str, here: np.ndarray, fights: np.ndarray, horizon: int, tune: Tuning | None = None) -> np.ndarray:
    """Forecast per [step, spot] from visit and fight counts made with the same ``horizon``."""
    tune = tune or TUNED[horizon]
    t = terrain.load(name)
    zone, labels = terrain.zones(name)
    steps, zones = len(here), len(labels)
    visits, hits = np.zeros((zones, steps)), np.zeros((zones, steps))
    for z in range(zones):
        visits[z], hits[z] = here[:, zone == z].sum(1), fights[:, zone == z].sum(1)

    clock = np.arange(steps)
    width = np.clip(tune.early + tune.growth * clock, None, tune.widest)
    kernel = np.exp(-0.5 * ((clock[:, None] - clock) / width[:, None]) ** 2)
    overall = hits.sum() / visits.sum()
    by_time = (kernel @ hits.sum(0) + 5) / (kernel @ visits.sum(0) + 5 / overall)
    by_zone = (hits.sum(1) + tune.zone) / ((visits * by_time).sum(1) + tune.zone)
    base = by_zone[:, None] * by_time
    zone_time = base * (hits @ kernel.T + tune.zone_time) / ((visits * base) @ kernel.T + tune.zone_time)

    field = zone_time[zone].T.astype(np.float32)  # [step, spot]
    field *= _ratio(t, fights.sum(0), (here * field).sum(0), tune.width, tune.spot)
    local = np.ones_like(field)
    for a, b in PHASES:
        local[a:b] = _ratio(t, fights[a:b].sum(0), (here[a:b] * field[a:b]).sum(0), tune.width, tune.phase)
    field = np.clip(field * local, 1e-6, 0.95)

    total = np.cumsum(np.pad(hits / horizon, ((0, 0), (AROUND + 1, AROUND))), 1)
    evidence = total[:, 2 * AROUND + 1 :] - total[:, : -2 * AROUND - 1]
    ceiling = 1 - (1 - LOUDEST) ** (horizon / 10)
    return np.where(evidence[zone].T < ENOUGH, np.minimum(field, ceiling), field).astype(np.float32)


def _ratio(t: terrain.Terrain, seen: np.ndarray, expected: np.ndarray, width: float, strength: float) -> np.ndarray:
    return (t.smooth(seen, width) + strength) / (t.smooth(expected, width) + strength)


# --- scoring ----------------------------------------------------------------------------------------------


def log_loss(field: np.ndarray, here: np.ndarray, fights: np.ndarray) -> float:
    p = np.clip(field, 1e-6, 1 - 1e-6)
    return float(-(fights * np.log(p) + (here - fights) * np.log(1 - p)).sum() / here.sum())


def auc(field: np.ndarray, here: np.ndarray, fights: np.ndarray) -> float:
    """Chance that a random visit that led to a fight was rated riskier than a random one that did not."""
    order = np.argsort(field, axis=None)
    p, hit, miss = field.ravel()[order], fights.ravel()[order], (here - fights).ravel()[order]
    edge = np.r_[True, p[1:] != p[:-1]]
    group = np.cumsum(edge) - 1
    hit, miss = np.bincount(group, hit), np.bincount(group, miss)
    below = np.cumsum(miss) - miss
    return float((hit * (below + miss / 2)).sum() / hit.sum() / miss.sum())


@nb.njit(cache=True)
def group_size(cells, r, t, p, beside):
    """How many attackers are within reach of attacker p at step t, p included."""
    size = 0
    for q in range(5):
        if cells[r, q, t, 0] != 65535:
            dx = (float(cells[r, q, t, 0]) - cells[r, p, t, 0]) / 4
            dy = (float(cells[r, q, t, 1]) - cells[r, p, t, 1]) / 4
            size += dx * dx + dy * dy <= beside * beside
    return size


@nb.njit(cache=True)
def _crowds(cells, spots, first_contact, zone, zones, edges, beside):
    windows = len(edges) - 1
    out, seen = np.zeros((zones, windows, 5), np.int32), np.full((zones, windows, 5), -1, np.int32)
    for r in range(len(spots)):
        for w in range(windows):
            for t in range(edges[w], min(edges[w + 1], first_contact[r])):
                for p in range(5):
                    s = spots[r, p, t]
                    if s < 0:
                        continue
                    z, k = zone[s], group_size(cells, r, t, p, beside) - 1
                    if seen[z, w, k] != r:
                        seen[z, w, k] = r
                        out[z, w, k] += 1
    return out


def crowds(tracks: Tracks, seconds: tuple[int, ...]) -> np.ndarray:
    """In how many rounds there were one to five attackers together in a place, by time window: [zone, window, size]."""
    zone, labels = terrain.zones(tracks.rounds["map"][0])
    edges = np.array([2 * s for s in seconds] + [2 * ROUND_SECONDS])
    args = tracks.cells[:, :5], tracks.spots[:, :5], tracks.first_contact
    return _crowds(*args, zone.astype(np.int64), len(labels), edges, BESIDE)


@nb.njit(cache=True)
def _outcomes(cells, spots, first_contact, found, match, field, company, edges, horizon, beside, matches):
    out = np.zeros((matches, 5, len(edges) + 1, 3))
    for r in range(len(spots)):
        if match[r] < 0:
            continue
        for t in range(min(first_contact[r], field.shape[0])):
            for p in range(5):
                s = spots[r, p, t]
                if s < 0:
                    continue
                k = group_size(cells, r, t, p, beside) - 1
                said = -np.expm1(-company[k, 0] * (-np.log1p(-field[t, s])) ** company[k, 1])
                cell = out[match[r], k, np.searchsorted(edges, said, side="right")]
                cell[0] += 1
                cell[1] += said
                cell[2] += found[r, p] and t >= first_contact[r] - horizon
    return out


def outcomes(tracks: Tracks, use: np.ndarray, field: np.ndarray, edges=(), horizon: int = 10, company=None) -> np.ndarray:
    """What was said for a group of that size and what happened, for every half second an attacker spent before the first
    fight: [match, group size 1-5, bin of the forecast, (moments, sum of forecasts, fights)]."""
    known = use & ((tracks.duel[:, 0] >= 0) | (tracks.first_contact >= STEPS))
    ids = tracks.rounds["series_id"].rank("dense").to_numpy().astype(np.int64) - 1
    args = tracks.cells[:, :5], tracks.spots[:, :5], tracks.first_contact, found(tracks), np.where(known, ids, -1), field
    company = np.array(company or COMPANY[horizon], np.float64)
    return _outcomes(*args, company, np.array(edges, np.float64), horizon, BESIDE, int(ids.max()) + 1)
