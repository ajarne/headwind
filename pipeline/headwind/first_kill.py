"""The first kill of a round, with and without an Operator.

What an Operator is worth can be counted over all teams. How often one team's Operator opened the rounds of a match looks
like a habit of that team and hardly is one: ``left`` says how much of it is still there in their next match.
"""

from __future__ import annotations

import functools

import numpy as np
import polars as pl

from . import scouting
from .config import MAPS
from .habits import survival
from .store import table

ROUND = ["game_id", "round"]
OTHER = {"dfn": "atk", "atk": "dfn"}


@functools.cache
def first_kills() -> pl.DataFrame:
    """Which team killed first in a round, with what, and which player fell."""
    who = table("roster").select("game_id", "seat", "team_id", "player_id")
    return (
        table("kills")
        .filter(pl.col("kind") == "killed")
        .sort("t", maintain_order=True)
        .group_by(ROUND, maintain_order=True)
        .first()
        .join(who.select("game_id", a="seat", opener="team_id"), on=["game_id", "a"])
        .join(who.select("game_id", b="seat", fell="player_id"), on=["game_id", "b"])
        .select(*ROUND, "opener", "weapon", "fell")
    )


def even_buys(side: str) -> pl.DataFrame:
    """Rounds in which both teams could buy everything and the other one has no Operator, seen from one side."""
    buys = scouting.full_buys().join(first_kills(), on=ROUND)
    theirs = buys.filter((pl.col("side") == OTHER[side]) & pl.col("holder").is_null()).select(ROUND)
    won = table("rounds").select(*ROUND, "winner")
    return (
        buys.filter(pl.col("side") == side)
        .join(theirs, on=ROUND)
        .join(won, on=ROUND)
        .select(
            "series_id",
            armed=pl.col("holder").is_not_null(),
            first=pl.col("opener") == pl.col("team"),
            won=pl.col("winner") == pl.col("team"),
            shot=(pl.col("opener") == pl.col("team")) & (pl.col("weapon") == "operator"),
            fell=(pl.col("fell") == pl.col("holder")).fill_null(False),
        )
    )


def worth(side: str, draws: int = 1000) -> dict:
    """First kills and rounds won with an Operator and without one. The intervals come from drawing whole matches."""
    rounds = even_buys(side)
    count = [pl.len().alias("n"), pl.col("first").sum(), pl.col("won").sum()]
    per = [
        rounds.select("series_id").unique().sort("series_id").join(
            rounds.filter(pl.col("armed") == armed).group_by("series_id").agg(count), on="series_id", how="left"
        ).fill_null(0).drop("series_id").to_numpy().astype(float)
        for armed in (True, False)
    ]  # fmt: skip
    weights = np.random.default_rng(0).multinomial(len(per[0]), np.ones(len(per[0])) / len(per[0]), draws)
    share = [(weights @ p)[:, 1:] / (weights @ p)[:, :1] for p in per]
    with_, without = (p.sum(0) for p in per)
    armed = rounds.filter(pl.col("armed"))
    out = {
        "with": {"rounds": int(with_[0]), "first": with_[1] / with_[0], "won": with_[2] / with_[0]}
        | {"shot": armed["shot"].mean(), "fell": armed["fell"].mean()},
        "without": {"rounds": int(without[0]), "first": without[1] / without[0], "won": without[2] / without[0]},
    }
    for i, what in enumerate(("first", "won")):
        low, high = np.quantile(share[0][:, i] - share[1][:, i], (0.025, 0.975))
        out[what] = {"more": out["with"][what] - out["without"][what], "low": low, "high": high}
    return out


def left(side: str = "dfn") -> dict | None:
    """Teams that had the first kill far more often than normal while they held an Operator: what about their next match?"""

    def tape(name: str) -> scouting.Tape:
        mine = (pl.col("map") == name) & (pl.col("side") == side) & pl.col("holder").is_not_null()
        rounds = scouting.full_buys().filter(mine).join(first_kills(), on=ROUND).sort("began", maintain_order=True)
        return scouting.tally(rounds, pl.when(pl.col("opener") == pl.col("team")).then(pl.lit("first")))

    answer = lambda fact: fact[1]  # noqa: E731
    return survival(scouting.join(tape(n).samples(answer, least=8, next_rounds=4, world=100) for n in MAPS))


def record() -> dict:
    return {side: worth(side) for side in ("dfn", "atk")} | {"left": left()}
