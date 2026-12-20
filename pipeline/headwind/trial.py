"""A quick score for ideas, on matches that the track record is not made of.

``headwind record`` is the exam. Whoever looks at it after every change soon fits the exam and not the game. Ideas are
tried here instead, on the older part of the calendar only:

* habits: learn from the first 35% of the calendar, score on the next 15%. The exam starts after that.
* contact: on five maps, learn from the first half, score on the next 20%. The exam is the last 30%.

The result is compared with ``trial.json``, the score of the version in the repository. ``headwind trial --keep``
replaces it, which is how an idea is accepted. Only then does anybody look at the record.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from scipy.optimize import minimize

from . import contact, scouting, tracks
from .config import MAPS, PRACTICE
from .habits import Forecaster, score
from .record import split

KEPT = Path(__file__).with_name("trial.json")
FIVE = ("haven", "split", "pearl", "breeze", "icebox")
KINDS = {"agent": "Agents they bring", "setup": "Setups, with the agent", "opening": "Attack openings, with the agent"}


def habits() -> dict[str, float]:
    out, samples = {}, scouting.all_samples(KINDS)
    for kind, label in KINDS.items():
        s = samples[kind]
        s = s.take(s.when < np.median(s.when))
        early = s.when < np.quantile(s.when, 0.7)
        out[label] = -score(Forecaster.learn(s.take(early), kind in scouting.STACKED)(s.take(~early)), s.take(~early))
    return out


def contacts() -> float:
    """Compared with a forecast that knows nothing but the clock, because the plain loss depends on the map."""
    worse = []
    for name in FIVE:
        tr = tracks.load(name)
        first, until = split(tr.rounds, 0.5), split(tr.rounds, 0.7)
        here, fights = contact.count(tr, first, 10)
        test = contact.count(tr, until & ~first, 10)
        mean = fights.sum() / here.sum()
        clock = np.repeat(((fights.sum(1) + 1) / (here.sum(1) + 1 / mean))[:, None], here.shape[1], 1)
        worse.append(contact.log_loss(contact.fit(name, here, fights, 10), *test) / contact.log_loss(clock, *test))
    return float(np.mean(worse))


def company(horizon: int) -> list[tuple[float, float]]:
    """Learn ``contact.COMPANY``: how much more a group of one to five runs into than the field says, on all maps."""
    edges, plain = np.geomspace(0.002, 0.6, 40) * horizon / 10, ((1.0, 1.0),) * 5
    total = 0
    for name in MAPS:
        tr = tracks.load(name)
        first, until = split(tr.rounds, 0.5), split(tr.rounds, 0.7)
        field = contact.fit(name, *contact.count(tr, first, horizon), horizon)
        total = total + contact.outcomes(tr, until & ~first, field, tuple(edges), horizon, plain).sum(0)
    out = []
    for moments, said, fights in total.transpose(0, 2, 1):
        n, hits = moments[moments > 0], fights[moments > 0]
        risk = -np.log1p(-said[moments > 0] / n)

        def loss(x, risk=risk, n=n, hits=hits):
            p = np.clip(-np.expm1(-np.exp(x[0]) * risk ** x[1]), 1e-7, 1 - 1e-7)
            return -(hits * np.log(p) + (n - hits) * np.log(1 - p)).sum()

        b, a = minimize(loss, (0.0, 1.0), method="Nelder-Mead").x
        out.append((round(float(np.exp(b)), 2), round(float(a), 2)))
    return out


def run(keep: bool = False) -> dict[str, float]:
    if PRACTICE:
        raise SystemExit("The practice league is too small to choose between ideas.")
    now = habits() | {"Contact, against the clock alone": contacts()}
    before = json.loads(KEPT.read_text()) if KEPT.exists() else {}
    print(f"{'log loss, lower is better':34}{'now':>8}{'kept':>8}")
    for label, loss in now.items():
        was = before.get(label)
        change = "" if was is None else "same" if abs(loss - was) < 5e-5 else f"{loss / was - 1:+.2%}"
        print(f"{label:34}{loss:8.4f}{'' if was is None else f'{was:8.4f}'}  {change}")
    if keep:
        KEPT.write_text(json.dumps({k: round(v, 5) for k, v in now.items()}, indent=2) + "\n")
        print(f"kept in {KEPT.name}")
    return now
