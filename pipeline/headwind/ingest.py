"""Stream every VALORANT feed once and keep compact tables (local only, see DATA.md).

One series decompresses to 100 MB - 1 GB of JSON, 160 GB in total, so nothing is ever unpacked to disk: each line is
parsed, boiled down to a small record and dropped. Two properties of the feeds shape this module:

* **Roll-backs.** An event type with ``!`` before the action undoes an earlier event. It carries the same
  ``correlationId``, so undoing means switching off the matching record.
* **Positions ride on events.** There is no position stream, but every in-game event carries the position of all ten
  players. Together the events sample a round about once a second.
"""

from __future__ import annotations

import collections
import csv
import datetime as dt
import io
import os
import time
from collections.abc import Iterator
from multiprocessing import Pool

import orjson
import pyarrow as pa
import pyarrow.parquet as pq
import zstandard

from .config import CACHE, DATA

#: Times count from the moment the barrier drops, so the buy phase is negative. In the few rounds where the feed misses
#: that moment, this much is taken off the time since round start: still negative, and easy to filter out.
UNKNOWN_DROP = 10**7

KILLS = ("player-killed-player", "player-selfkilled-player", "player-teamkilled-player")
DAMAGE = ("player-damaged-player", "player-selfdamaged-player", "player-teamdamaged-player")
REVIVES = ("player-revived-player", "player-selfrevived-player")


def epoch_ms(text: str) -> int:
    return int(dt.datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp() * 1000)


def read_lines(path: os.PathLike | str) -> Iterator[dict]:
    with zstandard.open(path, "rb") as stream:
        for line in io.BufferedReader(stream, 1 << 20):
            yield orjson.loads(line)


def _round_delta(actor: dict) -> dict:
    return (actor.get("stateDelta") or {}).get("round") or {}


def _details(kind: str, event: dict, game: dict | None):
    """The few fields of an event that later steps need."""
    actor, target = event["actor"], event["target"]
    if kind == "player-used-ability":
        return actor["id"], target["id"], event["id"]
    if kind in KILLS:
        delta = _round_delta(actor)
        weapons = delta.get("weaponKills") or delta.get("weaponTeamkills") or {}
        return actor["id"], target["id"], next(iter(weapons), None)
    if kind in DAMAGE:
        delta = _round_delta(actor)
        sources = delta.get("damageDealtSources") or []
        amount = delta.get("damageDealt") or delta.get("selfdamageDealt") or delta.get("teamdamageDealt") or 0
        return actor["id"], target["id"], sources[0]["source"]["name"] if sources else None, amount
    if kind == "team-won-round":
        sides = (target.get("state") or {}).get("teams") or []
        return actor["id"], next((s.get("winType") for s in sides if s.get("winType")), None)
    if kind in ("game-started-round", "game-ended-round"):
        return (target["id"],)
    if kind == "round-ended-freezetime" and game:
        players = [
            (
                p["id"],
                team["id"],
                team.get("side"),
                (p.get("character") or {}).get("id"),
                "|".join(i["name"] for i in (p.get("inventory") or {}).get("items", [])),
                p.get("money"),
                p.get("loadoutValue"),
            )
            for team in game["teams"]
            for p in team["players"]
        ]
        teams = [(t["id"], t.get("side"), t.get("score"), t.get("loadoutValue")) for t in game["teams"]]
        return players, teams
    if kind.startswith("player-completed-") or kind in REVIVES:
        return actor["id"], target.get("id")
    return None


class Series:
    """Compact, roll-back-free record of one series."""

    def __init__(self, series_id: str):
        self.id = series_id
        self.records: list[list] = []  # [alive, t, kind, game_id, details, positions, session]
        self.games: dict[str, dict] = {}
        self.rosters: dict[str, dict[str, list]] = {}  # game -> player -> [index 0-9, team, name, agent]

    @classmethod
    def read(cls, series_id: str, envelopes: Iterator[dict]) -> Series:
        self = cls(series_id)
        open_records: dict[tuple, list[int]] = collections.defaultdict(list)
        session, game_id = 0, None
        for envelope in envelopes:
            t, correlation = epoch_ms(envelope["occurredAt"]), envelope["correlationId"]
            for event in envelope["events"]:
                kind = event["type"]
                if kind == "grid-started-feed":
                    session += 1
                    continue
                games = (event.get("seriesState") or {}).get("games") or []
                game = games[-1] if games else None
                if game is not None:
                    game_id = game["id"]
                key = (correlation, kind.replace("!", ""), event["actor"].get("id"), event["target"].get("id"))
                if "!" in kind:
                    if open_records[key]:
                        self.records[open_records[key].pop()][0] = False
                    continue
                if event.get("includesFullState") and game is not None:
                    self._learn_game(game)
                positions = None
                if game is not None:
                    positions = [
                        (p["id"], p["position"]["x"], p["position"]["y"])
                        for team in game.get("teams") or []
                        for p in team.get("players") or []
                        if p.get("position")
                    ]
                open_records[key].append(len(self.records))
                self.records.append([True, t, kind, game_id, _details(kind, event, game), positions, session])
        return self

    def _learn_game(self, game: dict) -> None:
        gid, teams = game["id"], game.get("teams") or []
        if game.get("map") and gid not in self.games:
            b = game["map"].get("bounds") or {}
            lo, hi = b.get("min", {}), b.get("max", {})
            self.games[gid] = {
                "map": game["map"].get("name"),
                "patch": (game.get("titleVersion") or {}).get("name"),
                "number": game.get("sequenceNumber"),
                "bounds": (lo.get("x"), lo.get("y"), hi.get("x"), hi.get("y")),
            }
        roster = self.rosters.setdefault(gid, {})
        for team in teams:
            for p in team.get("players", []):
                agent = (p.get("character") or {}).get("id")
                entry = roster.setdefault(p["id"], [len(roster), team["id"], p.get("name"), agent])
                entry[3] = entry[3] or agent


def _barrier_drops(series: Series) -> dict[tuple, int]:
    drops, current = {}, None
    for ok, t, kind, gid, details, _, _ in series.records:
        if ok and kind == "game-started-round":
            current = (gid, int(details[0].split("-")[1]))
        elif ok and kind == "round-ended-freezetime":
            drops[current] = t
    return drops


def _clock(rnd: dict, t: int) -> int:
    return t - rnd["t_live"] if rnd["t_live"] is not None else t - rnd["t_start"] - UNKNOWN_DROP


def flatten(series: Series, supplement: list[dict]) -> dict[str, list[tuple]]:
    """Second pass: put every surviving record into its round and join the ability supplement."""
    out: dict[str, list[tuple]] = collections.defaultdict(list)
    by_event = {c["grid_event_id"]: c for c in supplement if c["in_grid"] and c["grid_event_id"]}
    for roster in series.rosters.values():
        # who sat out is on the list, too, but has no agent: the ten who played come first
        for i, entry in enumerate(sorted(roster.values(), key=lambda e: (not e[3], e[0]))):
            entry[0] = i
    barrier = _barrier_drops(series)
    rounds: dict[tuple, dict] = {}
    current = None
    alive: dict[str, bool] = {}
    for ok, t, kind, gid, details, positions, session in series.records:
        if not ok:
            continue
        roster = series.rosters.get(gid, {})
        if kind == "game-started-round":
            current = (gid, int(details[0].split("-")[1]))
            rounds[current] = dict.fromkeys(ROUND_FIELDS) | {
                "series_id": series.id,
                "session": session,
                "game_id": gid,
                "round": current[1],
                "t_start": t,
                "t_live": barrier.get(current),
            }
            alive = dict.fromkeys(roster, True)
        if current is None or current[0] != gid:
            continue
        rnd = rounds[current]
        if kind == "round-ended-freezetime" and details:
            for team, side, score, loadout in details[1]:
                s = "atk" if side == "attacker" else "dfn"
                rnd[s], rnd[f"score_{s}"], rnd[f"value_{s}"] = team, score, loadout
            out["loadout"] += [(*current, *p) for p in details[0]]
        elif kind == "team-won-round":
            rnd["winner"], rnd["win_type"] = details
        elif kind == "game-ended-round":
            rnd["t_end"] = t
        when = _clock(rnd, t)
        where = {p: (x, y) for p, x, y in positions or ()}

        def index(player, roster=roster):
            return roster.get(player, [None])[0]

        def spot(player, where=where):
            return where.get(player, (None, None))

        if kind in KILLS:
            a, b, weapon = details
            out["kills"].append((*current, when, index(a), index(b), *spot(a), *spot(b), weapon, kind.split("-")[1]))
            alive[b] = False
        elif kind in DAMAGE:
            a, b, source, amount = details
            out["damage"].append((*current, when, index(a), index(b), *spot(a), *spot(b), source, amount, kind.split("-")[1]))
        elif kind == "player-used-ability":
            player, ability, event_id = details
            out["casts"].append(_cast(current, when, index(player), ability, spot(player), by_event.get(event_id), True))
        elif kind in REVIVES:
            alive[details[1] if kind == "player-revived-player" else details[0]] = True
        elif kind == "player-completed-plantBomb":
            rnd["t_plant"], rnd["planter"] = t, index(details[0])
            rnd["plant_x"], rnd["plant_y"] = spot(details[0])
        if len(where) >= 8:
            flat: list[float | None] = [None] * 20
            for p, (x, y) in where.items():
                i = index(p)
                if i is not None and i < 10:
                    flat[2 * i], flat[2 * i + 1] = x, y
            mask = sum(1 << e[0] for p, e in roster.items() if e[0] < 10 and alive.get(p, True))
            out["snaps"].append((*current, when, mask, flat))
    _buy_phase_casts(out, series, supplement, rounds)
    out["rounds"] = [tuple(r[f] for f in ROUND_FIELDS) for r in rounds.values()]
    played = {gid for gid, _ in rounds}
    for gid, g in series.games.items():
        if gid in played:
            out["games"].append((series.id, gid, g["number"], g["map"], g["patch"], *g["bounds"]))
            out["roster"] += [
                (series.id, gid, i, p, team, name, agent) for p, (i, team, name, agent) in series.rosters[gid].items()
            ]
    return dict(out)


def _buy_phase_casts(out, series: Series, supplement: list[dict], rounds: dict[tuple, dict]) -> None:
    """Casts GRID leaves out are mostly sentinel setups placed behind the barrier: exactly what scouts look for."""
    for c in supplement:
        if c["in_grid"]:
            continue
        t = epoch_ms(c["occurred_at"])
        home = None
        for key, r in rounds.items():
            if key[0] == c["game_id"] and r["t_start"] - 8000 <= t <= (r["t_end"] or r["t_start"] + 200_000) + 8000:
                home = key
        if home is None:
            continue
        who = series.rosters.get(home[0], {}).get(c["player_id"], [None])[0]
        out["casts"].append(_cast(home, _clock(rounds[home], t), who, c["ability"], (None, None), c, False))


def _cast(key, when, who, ability, grid_spot, extra: dict | None, in_grid: bool) -> tuple:
    """Prefer the supplement's interpolated 3D pose; fall back to the nearest frame, then to GRID's 2D position."""
    pose = None
    if extra is not None:
        pose = extra["interpolated"]
        if extra["quality"] == "gap_exceeded":
            frames = [f for f in (extra["frame_before"], extra["frame_after"]) if f]
            pose = min(frames, key=lambda f: abs(f["offset_ms"])) if frames else None
    if pose is None:
        return (*key, when, who, ability, *grid_spot, None, None, None, None, in_grid)
    p, v = pose["position"], pose["view"]
    return (*key, when, who, ability, p["x"], p["y"], p["z"], v["x"], v["y"], v["z"], in_grid)


F, I, L, S, B = pa.float32(), pa.int32(), pa.int64(), pa.string(), pa.bool_()
KEY = [("game_id", S), ("round", I)]
SCHEMA = {
    "games": [
        ("series_id", S),
        ("game_id", S),
        ("number", I),
        ("map", S),
        ("patch", S),
        ("x0", F),
        ("y0", F),
        ("x1", F),
        ("y1", F),
    ],
    "roster": [("series_id", S), ("game_id", S), ("seat", I), ("player_id", S), ("team_id", S), ("name", S), ("agent", S)],
    "rounds": [
        ("series_id", S),
        ("session", I),
        *KEY,
        ("t_start", L),
        ("t_live", L),
        ("t_end", L),
        ("atk", S),
        ("dfn", S),
        ("winner", S),
        ("win_type", S),
        ("t_plant", L),
        ("planter", I),
        ("plant_x", F),
        ("plant_y", F),
        ("score_atk", I),
        ("score_dfn", I),
        ("value_atk", I),
        ("value_dfn", I),
    ],
    "loadout": [*KEY, ("player_id", S), ("team_id", S), ("side", S), ("agent", S), ("items", S), ("money", I), ("value", I)],
    "kills": [*KEY, ("t", I), ("a", I), ("b", I), ("ax", F), ("ay", F), ("bx", F), ("by", F), ("weapon", S), ("kind", S)],
    "damage": [
        *KEY,
        ("t", I),
        ("a", I),
        ("b", I),
        ("ax", F),
        ("ay", F),
        ("bx", F),
        ("by", F),
        ("source", S),
        ("amount", I),
        ("kind", S),
    ],
    "casts": [
        *KEY,
        ("t", I),
        ("seat", I),
        ("ability", S),
        ("x", F),
        ("y", F),
        ("z", F),
        ("dx", F),
        ("dy", F),
        ("dz", F),
        ("in_grid", B),
    ],
    "snaps": [*KEY, ("t", I), ("alive", I), ("pos", pa.list_(F, 20))],
}
ROUND_FIELDS = [name for name, _ in SCHEMA["rounds"]]


def _work(job: tuple[int, list[dict]]):
    number, rows = job
    tables: dict[str, list[tuple]] = collections.defaultdict(list)
    for row in rows:
        series = Series.read(row["series_id"], read_lines(DATA / row["file"]))
        extra = list(read_lines(DATA / row["ability_supplement"])) if row["ability_supplement"] else []
        for name, records in flatten(series, extra).items():
            tables[name] += records
    for name, columns in SCHEMA.items():
        records = tables.get(name, [])
        values = list(zip(*records, strict=True)) if records else [[] for _ in columns]
        arrays = [pa.array(list(v), type=t) for v, (_, t) in zip(values, columns, strict=True)]
        folder = CACHE / "tables" / name
        folder.mkdir(parents=True, exist_ok=True)
        pq.write_table(pa.table(arrays, names=[n for n, _ in columns]), folder / f"{number:04d}.parquet", compression="zstd")
    return {name: len(records) for name, records in tables.items()}


def run(workers: int | None = None, limit: int = 0) -> None:
    index = DATA / "val" / "series.csv"
    if not index.exists():
        raise SystemExit(f"No data at {DATA}. Clone the GRID starter repository there or set STL_DATA_DIR.")
    with open(index, encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    rows = rows[:limit] if limit else rows
    jobs = [(i, rows[k : k + 12]) for i, k in enumerate(range(0, len(rows), 12))]
    total, start = collections.Counter(), time.time()
    with Pool(workers or os.cpu_count()) as pool:
        for done, counts in enumerate(pool.imap_unordered(_work, jobs), 1):
            total.update(counts)
            print(f"\r{done}/{len(jobs)} batches, {total['rounds']:,} rounds, {time.time() - start:.0f} s", end="", flush=True)
    print()
