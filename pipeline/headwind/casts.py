"""Everything a team placed, threw or fired on its tape, for the utility map of the app.

``scouting.setups`` keeps what is planned and can be forecast. Here nothing is left out: every ability of every round, who
used it, when and where. The positions are whole metres. For what is put down at the crosshair it is the place where it
stands; for everything else the feed only says where the player stood, and the app says so, too.
"""

from __future__ import annotations

import functools

import numpy as np
import polars as pl

from . import scouting, terrain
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


def shots(name: str, side: str, tr: Tracks, rounds: pl.DataFrame) -> np.ndarray:
    """[kill, 8]: everybody one of the five killed with an Operator: round on tape, player 0-4, second, where the player
    stood (x, y), where the other one fell (x, y), and whether it was the first kill of the round."""
    key = ["game_id", "round"]
    row_of = {k: i for i, k in enumerate(rounds.select(key).iter_rows())}
    kills = table("kills").filter(pl.col("kind") == "killed").join(rounds.select(key), on=key, how="semi")
    kills = kills.with_columns(opens=pl.col("t") == pl.col("t").min().over(key)).filter(pl.col("weapon") == "operator")
    t, out = terrain.load(name), []
    for game, n, ms, killer, opens, *at in kills.select(*key, "t", "a", "opens", "ax", "ay", "bx", "by").iter_rows():
        i = row_of[game, n]
        five = tr.seat[rounds["row"][i]][slice(0, 5) if side == "atk" else slice(5, 10)].tolist()
        if killer in five and None not in at:
            spots = np.clip(t.to_cells(np.array(at).reshape(2, 2)) / 2, 0, 254).astype(int).ravel()
            out.append((i, five.index(killer), min(254, max(0, ms // 1000)), *spots, opens))
    return np.array(sorted(out), np.uint8).reshape(-1, 8)
