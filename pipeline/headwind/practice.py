"""A made-up league on a made-up map, written as if ``ingest`` had read it from GRID.

Nobody outside the hackathon can download the real feeds, and their licence keeps them out of this repository. The
practice league lets anyone run the whole pipeline and the app, lets CI test them end to end, and has something real
data never has: we know the truth. Teams here repeat their setups exactly as often as ``TEAMS`` says, so a test can check
that the forecast finds it.

    python -m headwind.cli practice      # writes web/public/practice
"""

from __future__ import annotations

import collections
import csv
import datetime as dt
import functools
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from .config import OPENING
from .ingest import ROUND_FIELDS, SCHEMA

NAME = "harbour"
CELL = 250.0  #: game units per character of the plan, 2.5 m
#: Attackers start at the bottom. ``#`` is wall, letters mark where a place name belongs, digits are waypoints.
PLAN = """
######################################
####..........D..........D.......#####
###...........D..........D........####
###...aaa....####......####...bbb..###
###...aaa....####..mm..####...bbb..###
###...aaa....####......####...bbb..###
###................................###
####...l.....####..n...####......r.###
####..####...####......####..####..###
####..####......................#..###
####..##########..####..##########.###
####..##########..####..##########.###
####..##########..####..##########.###
####..L...######..#..#..######....R###
####......######..#..#..######.....###
######..#########...c..#########..####
######..##########....##########..####
#####................................#
#####.............S..................#
#####................................#
######################################
""".strip().splitlines()
PLACES = {
    "a": ("Site", "A"),
    "b": ("Site", "B"),
    "m": ("Middle", "Mid"),
    "n": ("Window", "Mid"),
    "c": ("Doors", "Mid"),
    "l": ("Short", "A"),
    "r": ("Short", "B"),
    "L": ("Lobby", "A"),
    "R": ("Lobby", "B"),
    "S": ("Spawn", "Attacker Side"),
    "D": ("Spawn", "Defender Side"),
}
BARRIER = 12  #: first row of the plan that defenders cannot enter before the round begins
#: Ways to a site, as letters of the plan; attackers start at S, defenders at D.
WAYS = {"A": ["SLa", "Scnla"], "B": ["SRb", "Scnrb"]}
#: Where utility goes: ability -> spots, in plan coordinates, well inside a place and behind the barrier.
SPOTS = {
    "trapwire": [(4.9, 10.7), (34.3, 10.8), (20, 9.3)],
    "spycam": [(9, 2), (30, 2)],
    "alarmbot": [(34.3, 10.8), (4.9, 10.7)],
    "turret": [(30, 2), (9, 2)],
    "recon-bolt": [(14, 6), (25, 6)],
    "owl-drone": [(7, 14), (32, 14)],
}
#: Everybody plays the same four agents, the fifth is a sentinel: Cypher or Killjoy.
SETUP_AGENT = {ability: OPENING[ability][0] for ability in SPOTS}
AGENTS = ("sentinel", "jett", "sova", "omen", "sage")
GEAR = {"cypher": ("trapwire", "spycam"), "killjoy": ("alarmbot", "turret")}


class Team:
    """Habits we know, because we made them up."""

    def __init__(self, number: int, name: str, agent: str, often: float, first: float, second: float, dart: float, pace: float):
        self.id, self.name = str(900 + number), name
        self.agent, self.often = agent, often  #: favourite sentinel and how often they bring it
        self.other = next(a for a in GEAR if a != agent)
        here, there = number % 2, (number + 1) % 2
        self.habits = {  #: (side, ability, spot) -> share of rounds, if they have the agent
            ("dfn", GEAR[agent][0], number % len(SPOTS[GEAR[agent][0]])): first,
            ("dfn", GEAR[agent][1], there): second,
            ("dfn", GEAR[self.other][0], here): 0.5,
            ("dfn", "recon-bolt", there): dart,
            ("atk", "owl-drone", here): 0.95 - dart,
        }
        self.lean, self.pace = 0.4 + 0.05 * number, pace  #: share of attacks on A, metres per second
        self.players = [(f"{self.id}{k}", f"{name.lower()[:5]}{k + 1}") for k in range(5)]


TEAMS = [
    Team(0, "Foghorns", "cypher", 1.0, first=0.9, second=0.2, dart=0.4, pace=4.6),
    Team(1, "Lighthouse", "killjoy", 0.8, first=0.15, second=0.8, dart=0.7, pace=4.2),
    Team(2, "Tidewater", "cypher", 0.7, first=0.6, second=0.5, dart=0.1, pace=5.0),
    Team(3, "Dockers", "killjoy", 1.0, first=0.35, second=0.35, dart=0.5, pace=4.4),
    Team(4, "Breakwater", "cypher", 0.9, first=0.75, second=0.1, dart=0.2, pace=4.8),
    Team(5, "Sandbar", "killjoy", 0.5, first=0.05, second=0.65, dart=0.6, pace=4.3),
]


def floor_plan() -> np.ndarray:
    width = max(map(len, PLAN))
    return np.array([[c != "#" for c in row.ljust(width, "#")] for row in PLAN])


def _units(points) -> np.ndarray:
    """Plan coordinates -> game units, at the middle of a character."""
    return (np.asarray(points, float) + 0.5) * CELL


def _place(letter: str) -> tuple[int, int]:
    """Plan coordinates of a letter, or of the middle of a patch of them."""
    at = [(x, y) for y, row in enumerate(PLAN) for x, c in enumerate(row) if c == letter]
    middle = np.mean(at, 0)
    return min(at, key=lambda p: np.hypot(*(np.array(p) - middle)))


@functools.cache
def _steps_to(goal: tuple[int, int]) -> np.ndarray:
    """Walking distance from every character of the plan to one of them."""
    floor = floor_plan()
    dist, queue = np.full(floor.shape, np.inf), collections.deque([goal])
    dist[goal[1], goal[0]] = 0
    while queue:
        x, y = queue.popleft()
        for u, v in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if floor[v, u] and dist[v, u] == np.inf:
                dist[v, u] = dist[y, x] + 1
                queue.append((u, v))
    return dist


def _way(stops: list[tuple[int, int]], rng) -> list[tuple[int, int]]:
    """Shortest walk along the stops, ties broken at random so that people use the whole width of a passage."""
    way = [stops[0]]
    for goal in stops[1:]:
        dist = _steps_to(goal)
        while way[-1] != goal:
            x, y = way[-1]
            near = [(u, v) for u, v in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)) if dist[v, u] < dist[y, x]]
            way.append(near[rng.integers(len(near))])
    return way


def _sees(floor: np.ndarray, a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Which pairs have a clear line? a, b are [k, 2] in game units."""
    steps = np.linspace(0, 1, 80)[:, None, None]
    way = (a + (b - a) * steps) / CELL
    col, row = np.clip(way[..., 0].astype(int), 0, floor.shape[1] - 1), np.clip(way[..., 1].astype(int), 0, floor.shape[0] - 1)
    return floor[row, col].all(0)


def _walk(way, speed: float, delay: float, seconds: int, rng) -> np.ndarray:
    """Position every second on a walk, with some sideways scatter that stays inside the passage."""
    points = _units(way) + rng.uniform(-0.42, 0.42, (len(way), 2)) * CELL
    if len(points) > 4:  # cut corners, nobody walks in right angles
        points[1:-1] = (points[:-2] + 2 * points[1:-1] + points[2:]) / 4
    along = np.r_[0, np.cumsum(np.hypot(*np.diff(points, axis=0).T))]
    done = np.clip((np.arange(seconds) - delay) * speed * 100, 0, along[-1])
    return np.stack([np.interp(done, along, points[:, k]) for k in (0, 1)], 1)


class League:
    """Plays matches and keeps the rows ``ingest`` would have kept."""

    def __init__(self, series: int, rounds: int, seed: int):
        self.rng, self.floor = np.random.default_rng(seed), floor_plan()
        self.rows: dict[str, list[tuple]] = {name: [] for name in SCHEMA}
        self.calendar = []
        day = dt.date(2026, 2, 1)
        for n in range(series):
            home, away = self.rng.choice(len(TEAMS), 2, replace=False)
            self.calendar.append((f"p{n}", (day + dt.timedelta(days=n)).isoformat()))
            self._match(f"p{n}", n, TEAMS[home], TEAMS[away], rounds)

    def _match(self, series: str, n: int, home: Team, away: Team, rounds: int) -> None:
        game, start = f"{series}g", 1_770_000_000_000 + n * 86_400_000
        bounds = (0.0, 0.0, self.floor.shape[1] * CELL, self.floor.shape[0] * CELL)
        self.rows["games"].append((series, game, 1, NAME, "0.0", *bounds))
        mood = {}
        for t, team in enumerate((home, away)):
            sentinel = team.agent if self.rng.random() < team.often else team.other
            agents = [sentinel if a == "sentinel" else a for a in AGENTS]
            for (player, name), k in zip(team.players, range(5), strict=True):
                self.rows["roster"].append((series, game, t * 5 + k, player, team.id, name, agents[k]))
            seat = {a: agents.index(SETUP_AGENT[a]) for a in SPOTS if SETUP_AGENT[a] in agents}
            # habits wobble from match to match, as they do in real life
            mood[team.id] = [
                (side, ability, spot, t * 5 + seat[ability], float(np.clip(p + self.rng.normal(0, 0.08), 0, 1)))
                for (side, ability, spot), p in team.habits.items()
                if ability in seat
            ]
        for r in range(1, rounds + 1):
            swap = r > rounds // 2
            atk, dfn = (away, home) if swap else (home, away)
            self._round(series, game, r, start + r * 150_000, atk, dfn, (5, 0) if swap else (0, 5), mood)

    def _anywhere(self, top: int, bottom: int) -> tuple[int, int]:
        """A random piece of floor between two rows of the plan."""
        rows, cols = np.nonzero(self.floor[top:bottom])
        k = self.rng.integers(len(rows))
        return int(cols[k]), int(rows[k]) + top

    def _near(self, place: tuple[int, int], reach: int = 3) -> tuple[int, int]:
        rows, cols = np.nonzero(_steps_to(place) <= reach)
        k = self.rng.integers(len(rows))
        return int(cols[k]), int(rows[k])

    def _round(self, series, game, r, start, atk: Team, dfn: Team, seats, mood) -> None:
        rng, key, live, begin = self.rng, (game, r), start + 30_000, len(self.rows["kills"])
        site = "A" if rng.random() < atk.lean else "B"
        seconds, delay = 75, rng.uniform(0, 25)
        ways = [WAYS[site][0 if k < 3 else 1] for k in range(5)]
        if rng.random() < 0.4:  # somebody keeps an eye on the other side
            ways[4] = WAYS["B" if site == "A" else "A"][0][:2]
        runs = [[_place(c) for c in way] for way in ways]
        if rng.random() < 0.3:  # a slow round: look around first
            runs = [[r[0], self._anywhere(13, 20), *r[1:]] for r in runs]
        attack = [_walk(_way(way, rng), atk.pace, delay + k * 0.7, seconds, rng) for k, way in enumerate(runs)]
        usual = rng.random() < 0.8
        posts = [self._near(_place(c)) if usual else self._anywhere(1, 9) for c in "aabbm"]
        defend = [_walk(_way([self._near(_place("D"), 2), p], rng), 5.4, -2, seconds, rng) for p in posts]
        seat_of = [*(seats[0] + k for k in range(5)), *(seats[1] + k for k in range(5))]
        where = np.stack([walk for _, walk in sorted(zip(seat_of, attack + defend, strict=True), key=lambda x: x[0])], 1)
        alive, plant = np.ones(10, bool), None
        attackers, defenders = np.arange(5) + seats[0], np.arange(5) + seats[1]
        for t in range(-20_000, 0, 4000):  # the buy phase: defenders spread out behind the barrier, attackers wait
            spread = np.zeros((10, 2))
            spread[attackers] = _units([self._near(_place("S")) for _ in range(5)])
            spread[defenders] = _units([self._anywhere(1, BARRIER) for _ in range(5)])
            self.rows["snaps"].append((*key, t, 1023, (spread + rng.uniform(-0.5, 0.5, (10, 2)) * CELL).ravel().tolist()))
        target = _units([_place(site.lower())])[0]
        for s in range(seconds):
            mask = int((alive << np.arange(10)).sum())
            flat = [float(v) if alive[i // 2] else None for i, v in enumerate(where[s].ravel())]
            self.rows["snaps"].append((*key, s * 1000, mask, flat))
            a, b = (m.ravel() for m in np.meshgrid(attackers[alive[attackers]], defenders[alive[defenders]]))
            if len(a) and s:
                clear = _sees(self.floor, where[s, a], where[s, b]) & (np.hypot(*(where[s, a] - where[s, b]).T) < 4000)
                for x, y in zip(a[clear], b[clear], strict=True):
                    if rng.random() < 0.3 and alive[x] and alive[y]:
                        shot, hit = (x, y) if rng.random() < 0.5 else (y, x)
                        spots = [float(v) for v in (*where[s, shot], *where[s, hit])]
                        self.rows["damage"].append((*key, s * 1000 + 300, int(shot), int(hit), *spots, "vandal", 150, "damaged"))
                        self.rows["kills"].append((*key, s * 1000 + 300, int(shot), int(hit), *spots, "vandal", "killed"))
                        alive[hit] = False
            close = [p for p in attackers if alive[p] and np.hypot(*(where[s, p] - target)) < 500]
            if plant is None and close and rng.random() < 0.4:
                plant = (s, int(close[0]), float(where[s, close[0], 0]), float(where[s, close[0], 1]))
            if not alive[attackers].any() or not alive[defenders].any() or (plant and s > plant[0] + 15):
                break
        won = atk if alive[defenders].sum() == 0 or (plant and alive[attackers].any()) else dfn
        self._round_row(series, key, start, live, s, atk, dfn, won, plant)
        self._utility(key, where, [h for side, t in (("atk", atk), ("dfn", dfn)) for h in mood[t.id] if h[0] == side])
        armed = set()
        for team, side, seat in ((atk, "attacker", seats[0]), (dfn, "defender", seats[1])):
            for k, (player, _) in enumerate(team.players):
                items = "Operator" if k == 1 and rng.random() < 0.3 else "Vandal"
                armed |= {seat + k} if items == "Operator" else set()
                self.rows["loadout"].append((*key, player, team.id, side, "jett", items, 2000, 4500))
        # whoever holds an Operator has killed with it: the weapon is the last field but one
        kills = self.rows["kills"]
        kills[begin:] = [(*k[:-2], "operator" if k[3] in armed else k[-2], k[-1]) for k in kills[begin:]]

    def _round_row(self, series, key, start, live, last, atk, dfn, won, plant) -> None:
        row = dict.fromkeys(ROUND_FIELDS) | {
            "series_id": series, "session": 1, "game_id": key[0], "round": key[1], "t_start": start, "t_live": live,
            "t_end": live + last * 1000 + 2000, "atk": atk.id, "dfn": dfn.id, "winner": won.id, "win_type": "teamEliminated",
            "score_atk": 0, "score_dfn": 0, "value_atk": 22_500, "value_dfn": 22_500,
        }  # fmt: skip
        if plant:
            row |= {"t_plant": live + plant[0] * 1000, "planter": plant[1], "plant_x": plant[2], "plant_y": plant[3]}
        self.rows["rounds"].append(tuple(row[f] for f in ROUND_FIELDS))

    def _utility(self, key, where, habits) -> None:
        rng = self.rng
        for side, ability, spot, seat, chance in habits:
            others = [s for s in range(len(SPOTS[ability])) if s != spot]
            if rng.random() < chance:
                place = spot
            elif rng.random() < 0.15:
                place = int(rng.choice(others))
            else:
                continue
            x, y = _units([SPOTS[ability][place]])[0] + rng.normal(0, 60, 2)
            look = np.array([0.0, 1.0 if side == "dfn" else -1.0]) + rng.normal(0, 0.15, 2)
            look /= np.hypot(*look)
            when = -8000 if ability not in ("recon-bolt", "owl-drone") else int(rng.integers(500, 5000))
            pose = float(x), float(y), 100.0, float(look[0]), float(look[1]), -0.4
            self.rows["casts"].append((*key, when, seat, ability, *pose, when >= 0))
        for p in range(10):  # other abilities tell the pipeline how high the floor is
            s = int(rng.integers(0, len(where)))
            x, y = where[s, p]
            height = 100.0 + (200.0 if y < 7 * CELL else 0.0)
            self.rows["casts"].append((*key, s * 1000, p, "tailwind", float(x), float(y), height, 1.0, 0.0, 0.0, True))


def write(folder: Path, series: int = 70, rounds: int = 24, seed: int = 5) -> None:
    """Fill ``folder`` with the tables and the small index files the later steps read."""
    league = League(series, rounds, seed)
    for name, columns in SCHEMA.items():
        values = list(zip(*league.rows[name], strict=True))
        arrays = [pa.array(list(v), type=t) for v, (_, t) in zip(values, columns, strict=True)]
        path = folder / "cache" / "tables" / name / "0000.parquet"
        path.parent.mkdir(parents=True, exist_ok=True)
        pq.write_table(pa.table(arrays, names=[n for n, _ in columns]), path, compression="zstd")
    _table(
        folder / "data" / "val" / "series.csv",
        ["series_id", "event", "scheduled_start"],
        [(s, "Practice League", f"{d}T18:00:00Z") for s, d in league.calendar],
    )
    _table(folder / "data" / "meta" / "teams.csv", ["team_id", "name", "title"], [(t.id, t.name, "val") for t in TEAMS])
    anchors = {}
    for y, row in enumerate(PLAN):
        for x, c in enumerate(row):
            if c in PLACES:
                anchors.setdefault(c, []).append((x, y))
    rows = [(NAME, *PLACES[c], *_units([np.mean(at, 0)])[0]) for c, at in anchors.items()]
    _table(folder / "callouts.csv", ["map", "region", "super", "x", "y"], rows)


def _table(path: Path, header: list[str], rows: list[tuple]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as f:
        csv.writer(f).writerows([header, *rows])
