"""What each team repeats, counted match by match: agents, setups, Operator, sites, tempo.

All of it has the same shape, a ``Tape``: for every match of every team, in how many rounds was something true, out of
how many in which it could have been? The forecasts, their track record and the reports in the app are made from tapes.
"""

from __future__ import annotations

import dataclasses
import functools
import math
from collections.abc import Iterable

import cv2
import numba as nb
import numpy as np
import polars as pl

from . import terrain, tracks
from .config import FINE, MAPS, OPENING, SETUP, STEP_MS
from .habits import MEMORY, Samples
from .store import map_rounds, scan, table

DAY = 86_400_000
#: What is normal changes with the patches: the last so many days count, and all rounds before them as much as RESERVE.
RECENT, RESERVE = 120, 30
#: What counts as planned, per side: abilities, and ms after the barrier drops. Later utility answers what happened.
PLANNED = {"dfn": (SETUP, 30_000), "atk": (OPENING, 10_000)}
HABIT = 0.12  #: share of rounds on tape from which something is a habit worth a forecast
FULL_BUY = 18_000  #: team loadout value from which a round counts as a full buy

#: How many of an ability can be up at once. Sentinels re-place traps during the buy phase; only the last ones count.
CHARGES = {"trapwire": 2, "cyber-cage": 2, "nanoswarm": 2, "razorvine": 2, "sonic-sensor": 2, "snake-bite": 2}
#: Kinds that are put down at the crosshair and named after that place. All others are thrown or shot. The feed does not
#: say where they land, so they are named after the place they come from, and Viper's cloud, which is lobbed over walls,
#: only after the part of the map.
PLACED = ("trap", "eye", "stall")
LOBBED = ("smoke",)


def stays(ability: str) -> bool:
    """Does it stand where the crosshair was? Of everything else only the place of the player is known."""
    return ability in SETUP and SETUP[ability][2] in PLACED


def part(zone: str) -> str:
    """The part of the map a place belongs to: "C" for "C Link"."""
    first = zone.split(" ")[0]
    return first if first in ("A", "B", "C", "Mid") else zone


@dataclasses.dataclass(frozen=True)
class Tape:
    """One row per team and match on one map, oldest first, one column per fact."""

    team: np.ndarray  #: [row]
    series: np.ndarray  #: [row]
    start: np.ndarray  #: [row], ms
    facts: list  #: [fact], what the columns stand for
    hits: np.ndarray  #: [row, fact], rounds in which it was true
    rounds: np.ndarray  #: [row, fact], rounds in which it could have been true

    def past(self, team: str, before: float = math.inf) -> np.ndarray:
        """Rows of a team's latest matches, newest first."""
        return np.flatnonzero((self.team == team) & (self.start < before))[::-1][:MEMORY]

    def normal(self, team: str | None = None, before: float = math.inf) -> tuple[np.ndarray, np.ndarray]:
        """Share among the rounds of all other teams so far, and how many rounds that are. [fact]"""
        rows = (self.team != team) & (self.start < before)
        recent = rows & (self.start > min(before, self.start[-1]) - RECENT * DAY)
        rounds = self.rounds[rows].sum(0)
        ever = (self.hits[rows].sum(0) + 0.5) / (rounds + 10)
        return (self.hits[recent].sum(0) + RESERVE * ever) / (self.rounds[recent].sum(0) + RESERVE), rounds

    def samples(self, group, least: int = 12, share: float = 0.0, next_rounds: int = 6, world: int = 150) -> Samples:
        """Replay the calendar: before each match write down what is on tape, after it look what came of it. ``group``
        labels a fact. A fact counts as a habit from ``share`` of at least ``least`` rounds on."""
        rows = []
        for i, (team, start) in enumerate(zip(self.team, self.start, strict=True)):
            past = self.past(team, start)
            if not len(past):
                continue
            normal, others = self.normal(team, start)
            seen, played = self.hits[past].sum(0), self.rounds[past].sum(0)
            known = (played >= least) & (self.rounds[i] >= next_rounds) & (others >= world)
            for f in np.flatnonzero(known & (seen > 0) & (seen >= share * played)):
                fact = self.facts[f]
                history, last = self.history(past, f)
                gap = (start - last) / DAY
                rows.append((start, history, normal[f], self.hits[i, f], self.rounds[i, f], group(fact), gap))
        return Samples.of(rows)

    def history(self, past: np.ndarray, fact: int) -> tuple[list[tuple[int, int]], int]:
        """(hits, rounds) of the matches in which a fact could have been true, newest first, and when the newest began."""
        rows = [r for r in past if self.rounds[r, fact]]
        return [(int(self.hits[r, fact]), int(self.rounds[r, fact])) for r in rows], int(self.start[rows[0]]) if rows else 0


def count(rows: pl.DataFrame, seen: pl.DataFrame, facts: list, rounds: np.ndarray | None = None) -> Tape:
    """``rows`` has team, series_id, t_start and n, the rounds played. ``seen`` has team, series_id, fact (its number) and
    n, the rounds in which it was true. ``rounds`` [row, fact] overrides in how many it could have been."""
    rows = rows.sort("t_start", "team")
    number = {key: i for i, key in enumerate(rows.select("team", "series_id").iter_rows())}
    hits = np.zeros((len(rows), len(facts)))
    for team, series, fact, n in seen.select("team", "series_id", "fact", "n").iter_rows():
        hits[number[team, series], fact] = n
    if rounds is None:
        rounds = np.repeat(rows["n"].to_numpy()[:, None].astype(float), len(facts), 1)
    return Tape(*(rows[c].to_numpy() for c in ("team", "series_id", "t_start")), facts, hits, rounds)


def matches(name: str, side: str = "dfn") -> pl.DataFrame:
    """One row per team and match: when the match began and rounds played on that side."""
    rounds = map_rounds(name).group_by(pl.col(side).alias("team"), "series_id")
    return rounds.agg(t_start=pl.col("began").first(), n=pl.len()).sort("t_start", "team")


# --- agents -----------------------------------------------------------------------------------------------


@functools.lru_cache(maxsize=12)
def lineups(name: str) -> pl.DataFrame:
    """Who played which agent: one row per player and match."""
    games = map_rounds(name).group_by("game_id", "series_id").agg(t_start=pl.col("began").first())
    known = table("roster").filter(pl.col("agent") != "")
    return known.join(games, on="game_id").select("team_id", "series_id", "t_start", "player_id", "name", "agent")


@functools.lru_cache(maxsize=12)
def agent_tape(name: str) -> Tape:
    """Which agents a team brought."""
    seen = lineups(name).select(team="team_id", series_id="series_id", agent="agent").unique()
    agents = sorted(seen["agent"].unique())
    numbers = pl.DataFrame({"agent": agents, "fact": range(len(agents))})
    rows = matches(name).with_columns(n=pl.lit(1))
    seen = seen.join(numbers, on="agent").join(rows, on=["team", "series_id"])
    return count(rows, seen, agents)


@functools.cache
def appearances() -> dict[str, list[tuple[int, str, dict[str, str]]]]:
    """Every match of a team on any map, newest first: when it began, on which map, and who played which agent."""
    every = pl.concat([lineups(n).with_columns(map=pl.lit(n)) for n in MAPS]).sort("t_start", "map", descending=[True, False])
    out: dict[str, dict] = {}
    for team, series, start, name, player, agent in every.select(
        "team_id", "series_id", "t_start", "map", "player_id", "agent"
    ).iter_rows():
        out.setdefault(team, {}).setdefault((series, name), (start, name, {}))[2][agent] = player
    return {team: list(matches.values()) for team, matches in out.items()}


def who_plays(name: str, team: str, agent: str) -> str | None:
    """Who played an agent for this team here last."""
    return next((line[agent] for _, where, line in appearances()[team] if where == name and agent in line), None)


@functools.cache
def employers() -> dict[str, str]:
    """The team each player was seen with last, on any map."""
    latest: dict[str, tuple[int, str]] = {}
    for team, played in appearances().items():
        for start, _, line in played:
            for player in line.values():
                latest[player] = max(latest.get(player, (0, "")), (start, team))
    return {player: team for player, (_, team) in latest.items()}


PAIRED = 240  #: days of line-ups that say which agents go together


def pairings(name: str, team: str | None = None, before: float = math.inf) -> np.ndarray:
    """How much more or less often than by chance two agents are brought together, e.g. 0.3 for two that do the same job.
    [agent, agent] in the order of ``agent_tape``, from everybody else's line-ups."""
    tape = agent_tape(name)
    then = (tape.start < before) & (tape.start > min(before, tape.start[-1]) - PAIRED * DAY) & (tape.team != team)
    brought = tape.hits[then]
    alone, both = brought.sum(0), brought.T @ brought
    return (both + 5) / (np.outer(alone, alone) / max(1, len(brought)) + 5)


# --- setups -----------------------------------------------------------------------------------------------


@nb.njit(cache=True)
def landing(floor, opacity, start, aim, reach=24.0):
    """Where a device put down at the crosshair ends up, in fine cells: the first wall or floor on the aim ray, at most
    12 m away. ``aim`` is a direction in space, ``floor`` the cells it may cross."""
    h, w = floor.shape
    out = np.empty((len(start), 2))
    for i in range(len(start)):
        (x, y), (dx, dy, dz) = start[i], aim[i]
        flat, gone = (dx * dx + dy * dy) ** 0.5, 0.0
        limit = reach if dz >= -0.02 else min(reach, 3.0 / -dz * flat)
        while flat > 0.05 and gone < limit:
            u, v = x + dx / flat * 0.5, y + dy / flat * 0.5
            c, r = int(u), int(v)
            if not (0 <= c < w and 0 <= r < h) or opacity[r, c] > 0.3 or not floor[r, c]:
                break
            x, y, gone = u, v, gone + 0.5
        out[i] = x, y
    return out


def settled(at: np.ndarray, zone: np.ndarray, shape: Iterable[int]) -> np.ndarray:
    """Zone per placement after a vote among everything of its kind within two or three metres. Without it a favourite spot
    on the border of two places would look like two half-hearted habits."""
    rows, cols = shape
    col, row = at.astype(int).T
    names = np.unique(zone)
    votes = np.zeros((len(names), rows, cols), np.float32)
    np.add.at(votes, (np.searchsorted(names, zone), row, col), 1)
    votes = np.stack([cv2.GaussianBlur(v, (0, 0), 1.2) for v in votes])
    return names[votes[:, row, col].argmax(0)]


@functools.lru_cache(maxsize=24)
def setups(name: str, side: str = "dfn") -> pl.DataFrame:
    """Every piece of planned utility on this map, see ``located``."""
    return located(name, side, *PLANNED[side])


def located(name: str, side: str, abilities: dict[str, tuple[str, str, str]], until: int, parts: bool = True) -> pl.DataFrame:
    """What was used of these abilities before a moment of the round, one row per placement that stayed. ``x``, ``y`` is
    where it stands or was launched from (see ``PLACED``) in metres, ``from_x``, ``from_y`` where its owner stood, ``dx``,
    ``dy`` the direction of the view. ``parts``: name what is lobbed after a part of the map only."""
    rounds = map_rounds(name).select("game_id", "round", "series_id", "t_start", pl.col(side).alias("team"))
    seats = table("roster").select("game_id", "seat", "player_id", "team_id", "name", "agent")
    owner = pl.col("ability").replace_strict({a: agent for a, (agent, _, _) in abilities.items()})
    casts = (
        scan("casts")
        .filter(pl.col("ability").is_in(list(abilities)) & (pl.col("t") < until))
        .join(rounds.lazy(), on=["game_id", "round"])
        .join(seats.lazy(), on=["game_id", "seat"])
        .filter((pl.col("team_id") == pl.col("team")) & (pl.col("agent") == owner))
        .drop_nulls(["x", "y"])
        .sort("t_start", "t", "seat", "ability")
        .collect()
    )
    charges = pl.col("ability").replace_strict(CHARGES, default=1, return_dtype=pl.Int64)
    group = ["game_id", "round", "seat", "ability"]
    before = pl.col("t") < 0
    from_end = pl.col("t").cum_count(reverse=True).over([*group, before.alias("pre")])
    casts = casts.filter(~before | (from_end <= charges))

    t, (zone, labels) = terrain.load(name), terrain.zones(name)
    stood = t.to_cells(casts.select("x", "y").to_numpy()).astype(np.float64)
    at = stood.copy()
    aim = casts.select("dx", "dy", "dz").fill_null(0.0).to_numpy().astype(np.float64)
    put = np.array([stays(a) for a in casts["ability"]], bool)
    early = (casts["t"] < 0).to_numpy()
    waiting = tracks.waiting_area(name)[("atk", "dfn").index(side)]
    inside = t.floor & (t.nearest >= 0) & waiting[np.maximum(t.nearest, 0)]  # nothing gets through the barrier
    for when, floor in ((put & early, inside), (put & ~early, t.floor)):
        at[when] = landing(floor, t.opacity, at[when], aim[when])
    spot = t.spot_of(at * FINE + (t.x0, t.y0))
    named = np.where(spot >= 0, zone[np.maximum(spot, 0)], -1)
    for ability in casts["ability"].unique():
        same = (casts["ability"] == ability).to_numpy() & (named >= 0)
        if not same.any():
            continue
        if parts and ability in SETUP and abilities[ability][2] in LOBBED:  # one number for all places in that part
            within = [part(label) for label in labels]
            named[same] = np.array([within.index(p) for p in within])[named[same]]
        else:
            named[same] = settled(at[same] / 2, named[same], (h // 2 + 1 for h in t.floor.shape))
    metres = {"x": at[:, 0] / 2, "y": at[:, 1] / 2, "from_x": stood[:, 0] / 2, "from_y": stood[:, 1] / 2}
    places = pl.DataFrame(metres | {"dx": aim[:, 0], "dy": aim[:, 1], "zone": named})
    return pl.concat([casts.drop("x", "y", "dx", "dy"), places], how="horizontal").filter(pl.col("zone") >= 0)


@functools.lru_cache(maxsize=24)
def setup_tape(name: str, side: str = "dfn", picked: bool = True) -> Tape:
    """Facts are (ability, zone). ``picked`` counts only matches in which the team had the agent: what to expect once the
    picks are known."""
    once = setups(name, side).select("team", "series_id", "ability", "zone", "game_id", "round").unique()
    seen = once.group_by("team", "series_id", "ability", "zone").len("n")
    facts = sorted(seen.select("ability", "zone").unique().iter_rows())
    numbers = pl.DataFrame(facts, schema=["ability", "zone"], orient="row").with_row_index("fact")
    rows, rounds = matches(name, side), None
    if picked:
        agents = agent_tape(name)
        column = {a: i for i, a in enumerate(agents.facts)}
        row = {key: i for i, key in enumerate(zip(agents.team, agents.series, strict=True))}
        had = agents.hits[[row[key] for key in rows.select("team", "series_id").iter_rows()]]
        rounds = had[:, [column[PLANNED[side][0][a][0]] for a, _ in facts]] * rows["n"].to_numpy()[:, None]
    return count(rows, seen.join(numbers, on=["ability", "zone"]), facts, rounds)


# --- Operator ---------------------------------------------------------------------------------------------


@functools.cache
def full_buys() -> pl.DataFrame:
    """Full-buy rounds per team and side, with who holds an Operator when the barrier drops."""
    rounds = pl.concat(
        [
            map_rounds(n).select("game_id", "round", "series_id", "began", "map", "atk", "dfn", "value_atk", "value_dfn")
            for n in MAPS
        ]
    )
    sides = pl.concat(
        [
            rounds.select(
                "game_id", "round", "series_id", "began", "map", team=pl.col(s), value=pl.col(f"value_{s}"), side=pl.lit(s)
            )
            for s in ("atk", "dfn")
        ]
    )
    holders = (
        table("loadout")
        .filter(pl.col("items").str.contains("Operator"))
        .group_by("game_id", "round", team=pl.col("team_id"))
        .agg(holder=pl.col("player_id").first())
    )
    return (
        sides.filter(pl.col("value") >= FULL_BUY)
        .join(holders, on=["game_id", "round", "team"], how="left")
        .with_columns(yes=pl.col("holder").is_not_null().cast(pl.Int64))
    )


WINDOWS = ((10, 24), (24, 50), (50, 90))  #: 5-12 s, 12-25 s, 25-45 s (steps)


@functools.cache
def operator_posts() -> pl.DataFrame:
    """Where the defending Operator holder stands: one row per round and time window, plus walking distance from the
    attackers' spawn (how far forward the post is)."""
    seat_of = {(g, p): s for g, p, s in table("roster").select("game_id", "player_id", "seat").iter_rows()}
    rows = []
    for name in MAPS:
        held = full_buys().filter((pl.col("map") == name) & (pl.col("side") == "dfn") & (pl.col("yes") == 1))
        tr, t = tracks.load(name), terrain.load(name)
        zone, labels = terrain.zones(name)
        spots = tr.spots
        out = spots[:, :5, 1]
        barrier = np.argsort(-np.bincount(out[out >= 0], minlength=t.spots))[:150]
        depth = t.walking(barrier)
        row_of = {k: i for i, k in enumerate(tr.rounds.select("game_id", "round").iter_rows())}
        for game, rnd, series, start, team, holder in held.select(
            "game_id", "round", "series_id", "began", "team", "holder"
        ).iter_rows():
            r = row_of.get((game, rnd))
            if r is None or (game, holder) not in seat_of:
                continue
            player = np.flatnonzero(tr.seat[r] == seat_of[game, holder])
            if len(player) == 0:
                continue
            for w, (a, b) in enumerate(WINDOWS):
                path = spots[r, player[0], a : min(b, int(tr.dead[r, player[0]]))]
                path = path[path >= 0]
                if len(path) >= 3:
                    home = labels[np.bincount(zone[path]).argmax()]
                    spot = int(path[len(path) // 2])
                    rows.append((name, team, holder, series, start, game, rnd, w, home, float(np.median(depth[path])), spot))
    schema = ["map", "team", "player", "series_id", "began", "game_id", "round", "window", "zone", "depth", "spot"]
    return pl.DataFrame(rows, schema=schema, orient="row")


# --- attack -----------------------------------------------------------------------------------------------


@functools.lru_cache(maxsize=12)
def hits_on_sites(name: str) -> pl.DataFrame:
    """Which site each attack went for and when: the plant, or else the first site two attackers stood on."""
    tr = tracks.load(name)
    t, (labels, dist) = terrain.load(name), terrain.sites(name)
    plant = t.spot_of(tr.rounds.select("plant_x", "plant_y").to_numpy().astype(np.float32))
    planted = np.where(plant >= 0, dist[:, np.maximum(plant, 0)].argmin(0), -1)
    here = tr.spots[:, :5]
    alive = np.arange(here.shape[2]) < tr.dead[:, :5, None]
    near = np.stack([((here >= 0) & alive & (d[np.maximum(here, 0)] <= 13)).sum(1) >= 2 for d in dist], -1)
    arrival = np.where(near.any(1), near.argmax(1), 10**6)
    entered = np.where(arrival.min(1) < 10**6, arrival.argmin(1), -1)
    site = np.where(planted >= 0, planted, entered)
    when = np.where(site >= 0, np.take_along_axis(arrival, np.maximum(site, 0)[:, None], 1)[:, 0], 10**6)
    plant_step = ((tr.rounds["t_plant"] - tr.rounds["t_live"]) / STEP_MS).fill_null(10**6).to_numpy()
    when = np.minimum(when, plant_step)
    return tr.rounds.select("game_id", "round", "series_id", "began", "map", team=pl.col("atk")).with_columns(
        site=pl.Series([labels[s] if s >= 0 else None for s in site], dtype=pl.Utf8),
        seconds=pl.Series(np.where(when < 10**6, when * STEP_MS / 1000, np.nan)),
        contact=pl.Series(np.where(tr.first_contact < 10**6, tr.first_contact * STEP_MS / 1000, np.nan)),
    )


# --- facts that have one answer per round ---------------------------------------------------------------------


def tally(frame: pl.DataFrame, answer: pl.Expr, window: pl.Expr = pl.lit(0)) -> Tape:  # noqa: B008
    """Tape of a question with one answer per round (and time window), null for "none of them". Facts are
    (window, answer)."""
    frame = frame.select("team", "series_id", "began", window=window, answer=answer)
    rows = frame.group_by("team", "series_id").agg(t_start=pl.col("began").first(), n=pl.len()).sort("t_start", "team")
    facts = sorted(frame.drop_nulls("answer").select("window", "answer").unique().iter_rows())
    numbers = pl.DataFrame(facts, schema={"window": frame["window"].dtype, "answer": pl.Utf8}, orient="row").with_row_index(
        "fact"
    )
    asked = {(t, s, w): n for t, s, w, n in frame.group_by("team", "series_id", "window").len().iter_rows()}
    rounds = [[asked.get((t, s, w), 0) for w, _ in facts] for t, s in rows.select("team", "series_id").iter_rows()]
    seen = frame.join(numbers, on=["window", "answer"]).group_by("team", "series_id", "fact").len("n")
    return count(rows, seen, facts, np.array(rounds, float))


@functools.lru_cache(maxsize=12)
def operator_tape(name: str) -> Tape:
    buys = full_buys().filter((pl.col("map") == name) & (pl.col("side") == "dfn"))
    return tally(buys, pl.when(pl.col("holder").is_not_null()).then(pl.lit("operator")))


@functools.lru_cache(maxsize=12)
def post_tape(name: str) -> Tape:
    return tally(operator_posts().filter(pl.col("map") == name), pl.col("zone"), pl.col("window"))


@functools.lru_cache(maxsize=12)
def site_tape(name: str) -> Tape:
    return tally(hits_on_sites(name).drop_nulls("site"), pl.col("site"))


@functools.lru_cache(maxsize=12)
def tempo_tape(name: str, limit: float = 15.0) -> Tape:
    """Attack rounds with a fight in the first 15 seconds."""
    return tally(hits_on_sites(name), pl.when(pl.col("contact") < limit).then(pl.lit("fast")))


@functools.lru_cache(maxsize=12)
def early_tape(name: str, steps: tuple[int, int] = (10, 20)) -> Tape:
    """Where attackers are five to ten seconds in: at least one of them spends two seconds in a zone. Rounds in which the
    shooting has started by then do not count."""
    tr, (zone, labels) = tracks.load(name), terrain.zones(name)
    here = tr.spots[:, :5, slice(*steps)]
    alive = np.arange(*steps) < tr.dead[:, :5, None]
    where = np.where((here >= 0) & alive, zone[np.maximum(here, 0)], -1)
    calm = tr.first_contact > steps[0]
    there = np.stack([((where == z).sum(2) >= 4).any(1) for z in range(len(labels))], 1)[calm]
    rounds = tr.rounds.filter(pl.Series(calm)).select(pl.col("atk").alias("team"), "series_id", "began")
    rows = rounds.group_by("team", "series_id").agg(t_start=pl.col("began").first(), n=pl.len())
    seen = pl.concat(
        [rounds.filter(pl.Series(there[:, z])).with_columns(fact=pl.lit(z)) for z in range(len(labels)) if there[:, z].any()]
    )
    facts = [(0, z) for z in range(len(labels))]
    return count(rows, seen.group_by("team", "series_id", "fact").len("n"), facts)


def join(samples: Iterable[Samples]) -> Samples:
    parts = list(samples)
    return Samples(*(np.concatenate([getattr(p, f.name) for p in parts]) for f in dataclasses.fields(Samples)))


#: Kinds of habits whose tape carries enough for the logistic correction in habits.py. The others are too close to normal.
STACKED = ("agent", "setup", "opening", "any")


def all_samples(kinds: Iterable[str] | None = None) -> dict[str, Samples]:
    """Every kind of habit (or some of them), replayed over the whole calendar. ``setup`` and ``opening`` speak of teams
    that brought the agent. ``any`` is the plain scouting sheet, which does not ask about picks."""
    ability = lambda fact: fact[0]  # noqa: E731
    answer = lambda fact: fact[1]  # noqa: E731
    replay = {
        "agent": lambda n: agent_tape(n).samples(str, 1, next_rounds=1, world=20),
        "setup": lambda n: setup_tape(n).samples(ability, share=HABIT),
        "opening": lambda n: setup_tape(n, "atk").samples(ability, share=HABIT),
        "any": lambda n: setup_tape(n, picked=False).samples(ability, share=HABIT),
        "operator": lambda n: operator_tape(n).samples(answer, least=8, next_rounds=4, world=100),
        "post": lambda n: post_tape(n).samples(answer, least=5, next_rounds=1, world=50),
        "early": lambda n: early_tape(n).samples(answer, least=10, next_rounds=5),
        "site": lambda n: site_tape(n).samples(answer, least=8, next_rounds=4, world=100),
        "tempo": lambda n: tempo_tape(n).samples(answer, least=8, next_rounds=4, world=100),
    }
    return {kind: join(replay[kind](n) for n in MAPS) for kind in kinds or replay}
