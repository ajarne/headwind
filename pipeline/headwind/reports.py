"""What to tell a coach about one opponent on one map.

Every statement is three numbers: what their tape says, what is normal, and what to expect next match.
"""

from __future__ import annotations

import collections
import dataclasses
import functools
import itertools
import math

import numpy as np
import polars as pl

from . import scouting, terrain
from .habits import Forecaster, Samples, densest
from .scouting import DAY, HABIT, PLANNED, Tape
from .store import table, team_names

#: Days between a team's latest match on file and the one to prepare for. The app offers all three: the further ahead,
#: the closer the forecast gets to normal. Beyond four months there is nothing to learn from (METHOD.md).
AHEAD = (7, 30, 90)
SAME_SPOT = 3.5  #: metres
WALL = 50  #: metres, about as long as a Toxic Screen gets; the feed does not say


class Scouts:
    """One forecaster per kind of habit, trained on everything before a given moment."""

    def __init__(self, samples: dict[str, Samples] | None = None, until: float = math.inf):
        self.samples = samples or scouting.all_samples()
        self.until = until

    @functools.cached_property
    def forecasters(self) -> dict[str, Forecaster]:
        kinds = self.samples.items() if math.isinf(self.until) else [(k, self.samples[k]) for k in ("agent", "setup", "opening")]
        return {k: Forecaster.learn(s.take(s.when < self.until), k in scouting.STACKED) for k, s in kinds}

    @functools.cache  # noqa: B019, there are a handful of these per run
    def before(self, month: int) -> Scouts | None:
        """What we would have known at the start of a month (counted in 30 days since 1970)."""
        until = month * 30 * DAY
        return Scouts(self.samples, until) if min((s.when < until).sum() for s in self.samples.values()) >= 100 else None

    def __call__(self, kind: str, reading: Reading, when: list[float]) -> list[float]:
        """Forecasts for matches that start at these moments, in order of time."""
        rows = [(0, reading.history, reading.normal, 0, 1, "", (w - reading.last) / DAY) for w in when]
        return toward([float(p) for p in self.forecasters[kind](Samples.of(rows))], reading.normal)


def toward(forecasts: list[float], normal: float) -> list[float]:
    """Each forecast between the one before it and what everybody does. Further ahead the model has seen few cases, and on
    the practice league it would let habits grow by being left alone; nothing on the track record supports that."""
    out = forecasts[:1]
    for p in forecasts[1:]:
        low, high = sorted((out[-1], normal))
        out.append(min(max(p, low), high))
    return out


@dataclasses.dataclass
class Reading:
    """One fact on a team's tape."""

    fact: object
    history: list[tuple[int, int]]  #: per match, newest first: rounds in which it was true, rounds in which it could be
    normal: float  #: share of everybody else's rounds
    last: int  #: start of the latest match in which it could have been true

    @property
    def sheet(self) -> dict:
        """The numbers on a scouting sheet, and what is normal."""
        return {
            "hits": sum(h for h, _ in self.history),
            "rounds": sum(n for _, n in self.history),
            "matches": sum(h > 0 for h, _ in self.history),
            "of": len(self.history),
            "normal": self.normal,
        }


def read(tape: Tape, team: str, before: float = math.inf, share: float = 0.0) -> list[Reading]:
    """Everything that was true in at least this share of the rounds of their latest matches."""
    past = tape.past(team, before)
    if not len(past):
        return []
    normal, _ = tape.normal(team, before)
    hits, rounds = tape.hits[past].sum(0), tape.rounds[past].sum(0)
    facts = np.flatnonzero((hits > 0) & (hits >= share * rounds))
    return [Reading(tape.facts[f], (seen := tape.history(past, f))[0], float(normal[f]), seen[1]) for f in facts]


# --- picks ------------------------------------------------------------------------------------------------


def whereabouts(player: str, team: str) -> str | None:
    """The team a player has moved on to, if any."""
    now = scouting.employers().get(player, team)
    return None if now == team else team_names().get(now)


def moved_on(team: str) -> int:
    """How many of their latest five have been seen with another team since."""
    return sum(whereabouts(player, team) is not None for player in scouting.appearances()[team][0][2].values())


def agents(name: str, team: str, scouts: Scouts, when: list[float]) -> list[dict]:
    """Who they will probably bring, and who has played it."""
    names = dict(scouting.lineups(name).sort("t_start").select("player_id", "name").iter_rows())
    out = []
    for r in read(scouting.agent_tape(name), team):
        who = scouting.who_plays(name, team, r.fact)
        row = {"agent": r.fact, "player": names[who], "now": whereabouts(who, team)}
        out.append(row | r.sheet | {"ahead": scouts("agent", r, when)})
    return sorted(out, key=lambda a: -a["ahead"][0])


#: Two stories about a team's picks: it brings what it has shown, or something new, and then the rates of all other teams
#: say more than its tape. The first one starts with this much of the weight. Chosen on earlier matches.
FAITHFUL = 0.9
DOUBT = 0.05  #: share of the forecast from before that stays in the mix, whatever the picks seem to say


def line_ups(p: np.ndarray, pairs: np.ndarray, locked: list[int]) -> tuple[float, np.ndarray]:
    """Every way to fill five places with the ``locked`` agents in it, weighed by the odds of the agents and by how well
    they go together. Returns the weight of them all and the share in which each agent is. Strangers, agents that are not in
    ``p``, count as many as the chances leave room for."""
    slots, strangers = 5 - len(locked), max(0.05, 5 - float(p.sum()))
    known = [i for i in locked if i < len(p)]
    rest = np.setdiff1d(np.arange(len(p)), known)
    odds = p / (1 - p)
    weight = odds[known].prod() * strangers ** (len(locked) - len(known))
    weight *= math.prod(pairs[a, b] for a, b in itertools.combinations(locked, 2))
    joins = odds[rest] * pairs[np.ix_(rest, locked)].prod(1)
    total, share = 0.0, np.zeros(len(rest))
    for k in range(min(slots, len(rest)) + 1):
        others = strangers ** (slots - k) / math.factorial(slots - k)
        sets = np.array(list(itertools.combinations(range(len(rest)), k)), int).reshape(math.comb(len(rest), k), k)
        ways = others * joins[sets].prod(1)
        for a, b in itertools.combinations(range(k), 2):
            ways = ways * pairs[rest[sets[:, a]], rest[sets[:, b]]]
        total += ways.sum()
        np.add.at(share, sets.ravel(), np.repeat(ways, k))
    out = np.zeros(len(p))
    out[known], out[rest] = 1, share / total
    return weight * total, out


def once_locked(chances: np.ndarray, normal: np.ndarray, pairs: np.ndarray, locked: list[int]) -> np.ndarray:
    """Chances of all agents on a team's tape once some of the five are known.

    Two stories compete, see ``FAITHFUL``: they bring what they have shown, or something new. Every pick says which of them is
    true, so a surprise makes the whole tape count less. ``normal`` is how often other teams bring the agents. ``locked`` are
    numbers into ``pairs`` (scouting.pairings), whose first rows are the agents with ``chances``.

    The app does the same when a coach asks "what if they bring these?" (web/src/engine/picks.ts)."""
    sure = lambda p: np.clip(p, 1e-3, 1 - 1e-3)  # noqa: E731
    shown = sure((chances - (1 - FAITHFUL) * normal) / FAITHFUL)
    out, total = np.zeros(len(chances)), 0.0
    for story, p in ((FAITHFUL, shown), (1 - FAITHFUL, sure(normal))):
        (before, _), (after, share) = line_ups(p, pairs, []), line_ups(p, pairs, locked)
        out += story * after / before * share
        total += story * after / before
    rest = np.setdiff1d(np.arange(len(chances)), locked)
    if len(locked) >= 5 or not len(rest):
        return out / total
    free = min(1.0, (5 - len(locked)) / chances[rest].sum())
    mixed = (1 - DOUBT) * out / total
    mixed[rest] += DOUBT * free * chances[rest]
    mixed[[i for i in locked if i < len(chances)]] = 1
    return mixed


# --- setups -----------------------------------------------------------------------------------------------


def usual_spot(members: pl.DataFrame, kind: str) -> dict:
    """Where exactly in the zone it mostly is, and which way it faces if it was thrown or shot."""
    at, aim = members.select("x", "y").to_numpy(), members.select("dx", "dy").to_numpy()
    aim = aim / np.maximum(np.hypot(*aim.T), 1e-6)[:, None]
    put = kind in scouting.PLACED
    inside = densest(at if put else at + 15 * aim, SAME_SPOT if put else 2 * SAME_SPOT)
    facing = aim[inside].mean(0)
    return {
        "x": float(at[inside, 0].mean()),
        "y": float(at[inside, 1].mean()),
        "aim": None if put else (facing / max(np.hypot(*facing), 1e-6)).tolist(),
        "spot": members.filter(pl.Series(inside)).select("game_id", "round").n_unique(),
    }


def covers(name: str, spot: dict) -> list[str]:
    """Places a wall runs across, the one it covers most first. A site comes first if it is among them."""
    t, (zone, labels) = terrain.load(name), terrain.zones(name)
    way = np.array([[spot["x"], spot["y"]]]) + np.arange(0, WALL, 0.5)[:, None] * np.array(spot["aim"])
    h, w = t.floor.shape
    col, row = (way * 2).astype(int).T
    inside = (col >= 0) & (row >= 0) & (col < w) & (row < h)
    col, row = col[inside], row[inside]
    at = t.nearest[row, col]
    names = [labels[z] for z in zone[at[t.floor[row, col] & (at >= 0)]]]
    home = names[0] if names else None
    length = collections.Counter(n for n in names if n != home)
    return sorted((n for n, k in length.items() if k >= 8), key=lambda n: (not n.endswith(" Site"), -length[n]))[:3]


def called(name: str, side: str, fact: tuple[str, int]) -> dict:
    """A setup in words."""
    agent, label, kind = PLANNED[side][0][fact[0]]
    zone = terrain.zones(name)[1][fact[1]]
    place = scouting.part(zone) if kind in scouting.LOBBED else zone
    return {"ability": fact[0], "label": label, "agent": agent, "kind": kind, "zone": place}


def described(name: str, side: str, fact: tuple[str, int], members: pl.DataFrame) -> dict:
    """What it is, where it goes and what it blocks."""
    row = called(name, side, fact)
    row |= usual_spot(members, row["kind"])
    return row | ({"covers": covers(name, row)} if row["kind"] == "wall" else {})


def setup_report(name: str, side: str, team: str, rounds: pl.DataFrame, scouts: Scouts, picks: list, when: list) -> list[dict]:
    """Everything they repeat, likeliest first, with the rounds it was seen in. ``given`` is the forecast once they have
    picked the agent, ``ahead`` the one before anybody has picked."""
    tape = scouting.setup_tape(name, side)
    series = tape.series[tape.past(team)]
    mine = scouting.setups(name, side).filter((pl.col("team") == team) & pl.col("series_id").is_in(series.tolist()))
    row_of = {k: i for i, k in enumerate(rounds.select("game_id", "round").iter_rows())}
    chance = {a["agent"]: a["ahead"] for a in picks}
    out = []
    for r in read(tape, team, share=HABIT):
        members = mine.filter((pl.col("ability") == r.fact[0]) & (pl.col("zone") == r.fact[1]))
        by = members.group_by("player_id").agg(pl.col("name").last(), n=pl.struct("game_id", "round").n_unique())
        who, known_as, _ = by.sort("n", "name", descending=[True, False]).row(0)
        row = described(name, side, r.fact, members) | {"player": known_as, "now": whereabouts(who, team)}
        given = scouts("setup" if side == "dfn" else "opening", r, when)
        ahead = [p * q for p, q in zip(chance[row["agent"]], given, strict=True)]
        seen = sorted({row_of[k] for k in members.select("game_id", "round").iter_rows() if k in row_of})
        out.append(row | r.sheet | {"given": given, "ahead": ahead, "seen": seen})
    return sorted(out, key=lambda w: -w["ahead"][0])


def usual_setups(name: str, side: str, share: float = 0.15, least: int = 150) -> list[dict]:
    """What teams with an agent usually do here, for opponents without tape and for agents they have not shown."""
    tape = scouting.setup_tape(name, side)
    normal, rounds = tape.normal()
    every = scouting.setups(name, side)
    out = []
    for f in np.flatnonzero((normal >= share) & (rounds >= least)):
        ability, zone = tape.facts[f]
        members = every.filter((pl.col("ability") == ability) & (pl.col("zone") == zone)).sort("t_start").tail(600)
        out.append(described(name, side, tape.facts[f], members) | {"normal": float(normal[f]), "rounds": int(rounds[f])})
    return sorted(out, key=lambda u: -u["normal"])


def hindcast(name: str, side: str, team: str, scouts: Scouts) -> dict | None:
    """What the app would have said on the morning of their latest match here, and what they then did."""
    tape, picked = scouting.setup_tape(name, side), scouting.agent_tape(name)
    rows = np.flatnonzero(tape.team == team)
    if len(rows) < 2:
        return None
    last, start = rows[-1], int(tape.start[rows[-1]])
    then = scouts.before(start // (30 * DAY))
    mine = (pl.col("team") == team) & (pl.col("series_id") == tape.series[last])
    played = scouting.matches(name, side).row(by_predicate=mine, named=True)["n"]
    if then is None or played < 6:
        return None
    brought = picked.hits[(picked.team == team) & (picked.series == tape.series[last])][0]
    came = {a for a, yes in zip(picked.facts, brought, strict=True) if yes}
    guessed = [{"agent": r.fact, "said": then("agent", r, [start])[0], "came": r.fact in came} for r in read(picked, team, start)]
    column = {fact: i for i, fact in enumerate(tape.facts)}
    calls = []
    for r in read(tape, team, start, HABIT):
        what = called(name, side, r.fact)
        if what["agent"] in came:
            [said] = then("setup" if side == "dfn" else "opening", r, [start])
            calls.append(what | r.sheet | {"said": said, "came": int(tape.hits[last, column[r.fact]])})
    return {
        "start": start,
        "rounds": played,
        "agents": sorted(guessed, key=lambda a: -a["said"]),
        "calls": sorted(calls, key=lambda c: -c["said"]),
    }


# --- Operator, sites, tempo -------------------------------------------------------------------------------


def operator_report(name: str, team: str, scouts: Scouts, when: list[float]) -> dict | None:
    """How often they field an Operator on a full buy, and who carries it."""
    tape = scouting.operator_tape(name)
    mine = read(tape, team)
    if not mine:
        return None
    recent = (pl.col("team") == team) & pl.col("series_id").is_in(tape.series[tape.past(team)].tolist())
    buys = scouting.full_buys().filter((pl.col("map") == name) & (pl.col("side") == "dfn") & recent)
    # most rounds first; between equals by player, so that two builds agree
    holders = buys.drop_nulls("holder").group_by("holder").len().sort(["len", "holder"], descending=[True, False])
    names = dict(table("roster").select("player_id", "name").iter_rows())
    posts = sorted(read(scouting.post_tape(name), team), key=lambda r: -sum(h for h, _ in r.history))
    return (
        {
            "holders": [{"name": names.get(h), "rounds": n, "now": whereabouts(h, team)} for h, n in holders.head(3).iter_rows()],
            "posts": [{"zone": r.fact[1]} | r.sheet | {"ahead": scouts("post", r, when)} for r in posts if r.fact[0] == 0][:3],
        }
        | mine[0].sheet
        | {"ahead": scouts("operator", mine[0], when)}
    )


def attack_report(name: str, team: str, scouts: Scouts, when: list[float]) -> dict:
    """Where they go early, which site they hit and when. Little of it survives to the next match, and the forecast says so."""
    _, labels = terrain.zones(name)
    told = lambda kind, r: r.sheet | {"ahead": scouts(kind, r, when)}  # noqa: E731
    early = [{"zone": labels[r.fact[1]]} | told("early", r) for r in read(scouting.early_tape(name), team)]
    early = [e for e in early if e["rounds"] >= 10 and abs(e["ahead"][0] - e["normal"]) >= 0.04]
    sites = [{"site": r.fact[1]} | told("site", r) for r in read(scouting.site_tape(name), team)]
    tempo = [told("tempo", r) for r in read(scouting.tempo_tape(name), team)]
    hits, tape = scouting.hits_on_sites(name), scouting.site_tape(name)
    mine = hits.filter((pl.col("team") == team) & pl.col("series_id").is_in(tape.series[tape.past(team)].tolist()))

    def quartiles(frame: pl.DataFrame) -> list[float] | None:
        known = frame["seconds"].drop_nans().drop_nulls()
        return [float(q) for q in np.quantile(known.to_numpy(), (0.25, 0.5, 0.75))] if len(known) else None

    return {
        "early": sorted(early, key=lambda e: -abs(e["ahead"][0] - e["normal"]))[:4],
        "sites": sites,
        "fast": tempo[0] if tempo else None,
        "arrive": quartiles(mine),
        "arriveNormal": quartiles(hits.filter(pl.col("team") != team)),
    }
