"""Everything a team placed, threw or fired on its tape, for the utility map of the app.

``scouting.setups`` keeps what is planned and can be forecast. Here nothing is left out: every ability of every round, who
used it, when and where. The positions are whole metres. For what is put down at the crosshair it is the place where it
stands; for everything else the feed only says where the player stood, and the app says so, too.
"""

from __future__ import annotations

import functools

import numpy as np
import polars as pl

from . import scouting
from .config import ABILITIES
from .scouting import FULL_BUY
from .store import table
from .tracks import Tracks

NOBODY = 255
#: Seconds are stored as one byte. The buy phase lasts 45 s at most, a round with a late plant 150 s.
EARLIEST = -60
LONGEST = 190_000  #: ms
NUMBER = {ability: i for i, ability in enumerate(ABILITIES)}


@functools.lru_cache(maxsize=2)
def every(name: str, side: str) -> pl.DataFrame:
    return scouting.located(name, side, ABILITIES, LONGEST, parts=False)


def on_tape(name: str, side: str, tr: Tracks, rounds: pl.DataFrame) -> np.ndarray:
    """[cast, 7]: round on tape, player 0-4, ability, second after ``EARLIEST``, x, y and place, in order of time."""
    seat_of = {
        (game, n, int(seat)): (i, p)
        for i, (game, n, row) in enumerate(rounds.select("game_id", "round", "row").iter_rows())
        for p, seat in enumerate(tr.seat[row][slice(0, 5) if side == "atk" else slice(5, 10)])
    }
    used = every(name, side).join(rounds.select("game_id", "round"), on=["game_id", "round"], how="semi")
    out = []
    for game, n, seat, ability, t, x, y, zone in used.select(
        "game_id", "round", "seat", "ability", "t", "x", "y", "zone"
    ).iter_rows():
        if (at := seat_of.get((game, n, seat))) is not None:  # one map had an eleventh player come in halfway
            out.append((*at, NUMBER[ability], min(254, max(0, t // 1000 - EARLIEST)), int(x), int(y), zone))
    return np.array(sorted(out), np.uint8).reshape(-1, 7)


def guns(side: str, tr: Tracks, rounds: pl.DataFrame) -> np.ndarray:
    """[round, 3]: which of the five has an Operator when the barrier drops, which one an Odin, and is it a full buy?"""
    held = {}
    armed = table("loadout").filter(pl.col("items").str.contains("Operator|Odin"))
    armed = armed.join(rounds.select("game_id", "round"), on=["game_id", "round"], how="semi")
    seats = {(g, p): s for g, p, s in table("roster").select("game_id", "player_id", "seat").iter_rows()}
    for game, n, player, items in armed.select("game_id", "round", "player_id", "items").iter_rows():
        for gun in ("Operator", "Odin"):
            if gun in items:
                held.setdefault((game, n, gun), []).append(seats.get((game, player), -1))
    out = np.full((len(rounds), 3), NOBODY, np.uint8)
    for i, (game, n, row, value) in enumerate(rounds.select("game_id", "round", "row", f"value_{side}").iter_rows()):
        five = tr.seat[row][slice(0, 5) if side == "atk" else slice(5, 10)].tolist()
        for k, gun in enumerate(("Operator", "Odin")):
            out[i, k] = next((five.index(s) for s in held.get((game, n, gun), []) if s in five), NOBODY)
        out[i, 2] = (value or 0) >= FULL_BUY
    return out
