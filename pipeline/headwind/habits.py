"""From history to forecast.

A scouting sheet says "46% of rounds". That number is picked *because* it is high, it comes from a few matches, and
teams change. Next match it is a third of rounds on average. This module says what to expect next match, using nothing
but how similar habits held up in the past.

A *habit* is anything that can happen at most once per round: a trap at a spot, an Operator in hand, a site being hit.
Its history is a list of matches, newest first, as (rounds in which it happened, rounds played). Tape also goes stale:
within a week of a team's last match on a map most of a setup habit is left, after five months next to nothing.
"""

from __future__ import annotations

import dataclasses
from collections.abc import Sequence

import numpy as np
from sklearn.linear_model import LogisticRegression

MEMORY = 8  #: matches back
STALE = 120  #: days after which tape is simply old: hardly any pairs of matches lie further apart, so nothing is known


@dataclasses.dataclass
class Samples:
    """Habits as they looked before a match, and what that match brought. One row per habit and match."""

    when: np.ndarray  #: start of the match that was forecast
    hits: np.ndarray  #: [k, MEMORY], newest match first, zero padded
    rounds: np.ndarray  #: [k, MEMORY]
    normal: np.ndarray  #: share among all other teams on that map before that match
    next_hits: np.ndarray
    next_rounds: np.ndarray
    group: np.ndarray  #: label to break results down by, e.g. the ability
    gap: np.ndarray  #: days between their last match on this map and the one that is forecast

    @classmethod
    def of(cls, rows: Sequence[tuple]) -> Samples:
        """Rows are (when, [(hits, rounds), ...] newest first, normal, next_hits, next_rounds, group, gap)."""
        past = np.zeros((len(rows), 2, MEMORY))
        for i, row in enumerate(rows):
            for j, pair in enumerate(row[1][:MEMORY]):
                past[i, :, j] = pair
        when, normal, next_hits, next_rounds, group, gap = (np.array([r[j] for r in rows]) for j in (0, 2, 3, 4, 5, 6))
        return cls(when, past[:, 0], past[:, 1], normal.astype(float), next_hits, next_rounds, group, gap.astype(float))

    def __len__(self) -> int:
        return len(self.when)

    def take(self, index) -> Samples:
        return Samples(*(getattr(self, f.name)[index] for f in dataclasses.fields(self)))

    @property
    def sheet(self) -> np.ndarray:
        """What a scouting sheet would say: plain share of rounds."""
        return self.hits.sum(1) / self.rounds.sum(1)


def logit(p):
    p = np.clip(p, 1e-3, 1 - 1e-3)
    return np.log(p / (1 - p))


@dataclasses.dataclass
class Forecaster:
    """Pulls a share towards normal and lets newer matches count more, then corrects what is left with a small logistic
    model. Everything is learned from how earlier habits turned out."""

    strength: float = 10.0  #: rounds' worth of "normal" mixed in
    half_life: float = 1.0  #: matches until evidence counts half
    weights: np.ndarray | None = None  #: logistic weights, None = pull only
    bias: float = 0.0

    def pulled(self, s: Samples) -> np.ndarray:
        w = 0.5 ** (np.arange(MEMORY) / self.half_life)
        return ((s.hits * w).sum(1) + self.strength * s.normal) / ((s.rounds * w).sum(1) + self.strength)

    def _features(self, s: Samples) -> np.ndarray:
        played = np.maximum((s.rounds > 0).sum(1), 1)
        own, normal = logit(self.pulled(s)), logit(s.normal)
        age = np.log1p(np.minimum(s.gap, STALE) / 7)
        return np.c_[
            own,
            normal,
            (s.hits > 0).sum(1) / played,
            np.log(np.maximum(s.rounds.sum(1), 1)),
            logit((s.hits[:, 0] + 0.3) / (s.rounds[:, 0] + 0.6)),
            age,
            age * (own - normal),
            age * normal,
        ]

    def __call__(self, s: Samples) -> np.ndarray:
        if self.weights is None:
            return self.pulled(s)
        return 1 / (1 + np.exp(-(self._features(s) @ self.weights + self.bias)))

    @classmethod
    def learn(cls, s: Samples, stack: bool = True) -> Forecaster:
        grid = [(k, h) for k in (2, 5, 10, 15, 20, 40, 80, 160) for h in (1, 2, 3, 4, 8, 50)]
        best = max((cls(k, h) for k, h in grid), key=lambda f: score(f(s), s))
        if not stack:
            return best
        x = best._features(s)
        target = np.r_[np.ones(len(s)), np.zeros(len(s))]
        weight = np.r_[s.next_hits, s.next_rounds - s.next_hits]
        model = LogisticRegression(max_iter=2000).fit(np.r_[x, x], target, sample_weight=weight)
        return cls(best.strength, best.half_life, model.coef_[0], float(model.intercept_[0]))


def score(p: np.ndarray, s: Samples) -> float:
    """Mean log-likelihood per round of the next match. Higher is better."""
    p = np.clip(p, 1e-3, 1 - 1e-3)
    return float((s.next_hits * np.log(p) + (s.next_rounds - s.next_hits) * np.log(1 - p)).sum() / s.next_rounds.sum())


def reliability(
    p: np.ndarray, s: Samples, edges=(0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8), least: int = 25
) -> list[dict]:
    """Said versus happened, weighted by rounds."""
    out, bin_ = [], np.digitize(p, edges)
    for b in range(len(edges) + 1):
        k = bin_ == b
        if k.sum() >= least:
            n = s.next_rounds[k].sum()
            out.append(
                {
                    "said": float((p[k] * s.next_rounds[k]).sum() / n),
                    "happened": float(s.next_hits[k].sum() / n),
                    "n": int(k.sum()),
                    "rounds": int(n),
                }
            )
    return out


def survival(s: Samples, least: float = 0.25, draws: int = 1000, seed: int = 0) -> dict | None:
    """How much of a habit is still there next match?

    Takes the claims a scouting sheet would print (at least 25% of rounds and above normal) and compares the next match
    with normal: 100% means the habit carried over in full, 0% means the team was back to what everybody does. The 95%
    interval comes from drawing whole matches again and again, since habits of one match stand or fall together.
    """
    k = (s.sheet >= least) & (s.sheet > s.normal * 1.25)
    if k.sum() < 40:
        return None
    s = s.take(k)
    n = s.next_rounds
    above, kept = n * (s.sheet - s.normal), s.next_hits - n * s.normal
    match = np.unique(s.when, return_inverse=True)[1]
    above_by, kept_by = np.bincount(match, above), np.bincount(match, kept)
    picks = np.random.default_rng(seed).integers(len(above_by), size=(draws, len(above_by)))
    spread = kept_by[picks].sum(1) / above_by[picks].sum(1)
    return {
        "survives": float(kept.sum() / above.sum()),
        "low": float(np.quantile(spread, 0.025)),
        "high": float(np.quantile(spread, 0.975)),
        "sheet": float((s.sheet * n).sum() / n.sum()),
        "next": float(s.next_hits.sum() / n.sum()),
        "normal": float((s.normal * n).sum() / n.sum()),
        "claims": len(s),
    }


def densest(xy: np.ndarray, radius: float) -> np.ndarray:
    """Which points lie within ``radius`` of the place where most of them are. [k, 2] -> bool [k]"""
    near = ((xy[:, None] - xy[None]) ** 2).sum(-1) < radius**2
    centre = xy[near[near.sum(1).argmax()]].mean(0)
    inside = ((xy - centre) ** 2).sum(1) < radius**2
    return inside if inside.any() else near[near.sum(1).argmax()]
