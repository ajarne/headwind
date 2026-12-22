"""Write what the web app loads: one file per map, one per opponent and map, the index and the track record.

Positions are rounded to whole metres and seconds; nothing in a bundle can be turned back into a GRID feed.
"""

from __future__ import annotations

import functools
import math

import cv2
import numpy as np
import polars as pl

from . import casts, contact, routes, scouting, stations, terrain, tracks
from .config import ABILITIES, BUNDLE, CACHE, MAPS, PRACTICE, ROUND_SECONDS
from .container import pack, write_json
from .habits import MEMORY
from .relief import outline, relief
from .reports import AHEAD, Scouts, agents, attack_report, hindcast, moved_on, operator_report, setup_report, usual_setups
from .scouting import DAY
from .store import games, table, team_names

#: Cloud9's two VALORANT teams in the data, and the circuits whose teams they prepare for.
US = {"3429": "Cloud9 GC", "79": "Cloud9"}
CIRCUITS = {"Game Changers NA": "2026", "VCT Americas": "2025"}

WINDOWS = (0, 5, 10, 15, 20, 30, 40, 55, 75)  #: seconds since the barrier dropped, columns of the forecast table
SAMPLE = 160  #: rounds of everybody's defence shown as "typical"
ATTACKS = 640  #: rounds of everybody's attacks that a line drawn in the app is tested on
GONE = 255


def forecast_table(name: str, here: np.ndarray, fights: np.ndarray, field: np.ndarray, crowds: np.ndarray) -> list[dict]:
    """Chance of contact within five seconds by zone and time window, ordered by distance from the attackers' spawn."""
    t, (zone, labels) = terrain.load(name), terrain.zones(name)
    spawn = np.argsort(-here[1])[:150]
    walk = t.walking(spawn)
    rows = []
    edges = [2 * s for s in WINDOWS] + [2 * ROUND_SECONDS]
    for z, label in enumerate(labels):
        mine = zone == z
        if not mine.any():
            continue
        cells = []
        for w, (a, b) in enumerate(zip(edges[:-1], edges[1:], strict=True)):
            visits = here[a:b, mine]
            n = visits.sum()
            if n < 120:  # a minute of standing there, over all rounds
                cells.append(None)
                continue
            said, met = (visits * field[a:b, mine]).sum() / n, fights[a:b, mine].sum() / 10
            cells.append({"p": float(said), "seconds": int(n / 2), "fights": int(met), "crowd": crowds[z, w].tolist()})
        if sum(c is not None for c in cells) >= 3:
            rows.append({"zone": z, "name": label, "walk": float(np.median(walk[mine])), "cells": cells})
    return sorted(rows, key=lambda r: r["walk"])


def operator_cover(name: str) -> np.ndarray:
    """Share of Operator rounds in which the holder has a clear line to each spot, by time window."""
    t = terrain.load(name)
    posts = scouting.operator_posts().filter(pl.col("map") == name)
    out = np.zeros((len(scouting.WINDOWS), t.spots), np.float32)
    for w in range(len(scouting.WINDOWS)):
        spot = posts.filter(pl.col("window") == w)["spot"].to_numpy()
        if len(spot):
            out[w] = (t.sight[spot] > 200).mean(0)
    return out


def middle(t: terrain.Terrain, members: np.ndarray) -> list[float] | None:
    """Where to write a place's name: its spot closest to the centre, because the centre itself may be inside a wall."""
    if not members.any():
        return None
    xs, ys = t.xs[members] + 0.5, t.ys[members] + 0.5
    k = int(((xs - xs.mean()) ** 2 + (ys - ys.mean()) ** 2).argmin())
    return [float(xs[k]), float(ys[k])]


def line_ups(name: str) -> dict:
    """Agents in general: how often teams bring them here these days, and which go together. For opponents without tape
    and for "what if they bring…" (web/src/engine/picks.ts)."""
    tape = scouting.agent_tape(name)
    share, _ = tape.normal()
    return {"agents": tape.facts, "share": share.tolist(), "pairs": np.round(scouting.pairings(name), 2).tolist()}


def coverage(t: terrain.Terrain, here: np.ndarray) -> np.ndarray:
    """How well each place is known at each moment, 0-1: attackers seen there within two seconds and a few metres.

    The app paints the forecast only as strongly as this, so places nobody can have reached yet stay blank.
    """
    total = np.cumsum(np.pad(here, ((5, 4), (0, 0))), 0)
    nearby = (total[9:] - total[:-9])[: 2 * ROUND_SECONDS : 4]
    seen = np.stack([t.smooth(row, 1.5) for row in nearby])
    return seen / (seen + 2)


def small_walks(tr: tracks.Tracks, rows: np.ndarray, players: slice, quiet: bool) -> np.ndarray:
    """[round, player, second, xy] in whole metres; GONE after death, or once a fight or a plant ends the quiet."""
    cells = tr.cells[rows][:, players, : 2 * ROUND_SECONDS : 2]
    known = cells[..., 0] != 65535
    second = np.arange(ROUND_SECONDS)
    until = tr.dead[rows][:, players, None] / 2
    if quiet:
        until = np.minimum(until, stations.quiet_until(tr)[rows][:, None, None] / 2)
    keep = known & (second < until)
    return np.where(keep[..., None], cells // 4, GONE).astype(np.uint8)


#: Scales of the two arrays that do not fit 0-1: wall opacity, and contact risk per half second as log10 (from, span).
OPACITY_SCALE, RISK_SCALE = 1.5, (-4.0, 3.5)


def ground_arrays(
    t: terrain.Terrain, zone, from_spawn, to_site, goals, reach, chance, seen, risk, cover
) -> dict[str, np.ndarray]:
    """What web/src/engine/ground.ts reads: geometry and forecasts, one byte each. ``risk`` is per second and spot,
    ``reach`` says where a defender can put something before the barrier drops."""
    low, span = RISK_SCALE
    byte = lambda share: np.round(np.clip(share, 0, 1) * 255).astype(np.uint8)  # noqa: E731
    return {
        "floor": t.floor.astype(np.uint8),
        "height": byte(t.height / max(t.height.max(), 1e-6)),
        "opacity": byte(t.opacity / OPACITY_SCALE),
        "xs": t.xs.astype(np.uint8),
        "ys": t.ys.astype(np.uint8),
        "zone": zone.astype(np.uint8),
        "start": np.minimum(from_spawn, 255).astype(np.uint8),
        "site": np.minimum(to_site, 255).astype(np.uint8),
        "goal": goals.astype(np.uint8),
        "reach": reach.astype(np.uint8),
        "chance": byte(chance),
        "seen": byte(np.round(seen * 15) / 15),
        "risk": byte((np.log10(risk) - low) / span),
        "operator": byte(cover),
    }


def usual_walks(risk: np.ndarray, walks: list[np.ndarray], every: int = 10, least: int = 15) -> list[dict]:
    """What the ways attackers really took to a site add up to for one to five people, by the time they got there."""
    arrive = np.array([len(w) - 1 for w in walks])
    met = np.array([[routes.chance(risk, w, size) for size in range(1, 6)] for w in walks])
    out = []
    for a in range(20, 2 * ROUND_SECONDS, every):
        near = np.abs(arrive - a) <= every
        if near.sum() >= least:
            out.append({"second": a / 2, "chance": np.median(met[near], 0).tolist(), "walks": int(near.sum())})
    return out


def map_bundle(name: str) -> dict:
    t, tr = terrain.load(name), tracks.load(name)
    every = np.ones(len(tr.rounds), bool)
    zone, labels = terrain.zones(name)
    site_names, dist = terrain.sites(name)
    here, fights = contact.count(tr, every, 10)
    chance = contact.fit(name, here, fights, 10)
    risk = contact.fit(name, *contact.count(tr, every, 1), 1)
    planner = routes.Planner(name, tr)
    usual = []
    for s, label in enumerate(site_names):
        walks = routes.real_walks(tr, every, planner, s)
        centre = int(dist[s].argmin())
        usual.append(
            {
                "site": label,
                "x": int(t.xs[centre]),
                "y": int(t.ys[centre]),
                "walks": len(walks),
                "seconds": float(np.median([len(w) / 2 for w in walks])),
                "usual": usual_walks(risk, walks),
            }
        )
    some = np.random.default_rng(9).permutation(len(tr.rounds))
    first = tr.first_contact
    seconds = np.arange(ROUND_SECONDS)
    still = np.array([(first >= 2 * s).sum() for s in seconds])
    starts = np.array([((first >= 2 * s) & (first < 2 * s + 2)).sum() for s in seconds])
    stepped = risk[1 : 2 * ROUND_SECONDS : 2]
    meta = {
        "name": name,
        "rounds": len(tr.rounds),
        "width": t.shape[1] / 2,
        "height": t.shape[0] / 2,
        "tall": float(t.height.max()),
        "zones": labels,
        "sites": usual,
        "windows": WINDOWS,
        "zoneAt": [middle(t, zone == z) for z in range(len(labels))],
        "table": forecast_table(name, here, fights, chance, contact.crowds(tr, WINDOWS)),
        "outline": outline(t),
        "firstFight": np.round(starts / np.maximum(still, 1), 4).tolist(),
        "spawn": np.flatnonzero(planner.spawn).tolist(),
        "stations": stations.rank(name, tr, every),
        "opacityScale": OPACITY_SCALE,
        "riskScale": RISK_SCALE,
        "company": contact.COMPANY,
        "lineups": line_ups(name),
        "usual": {side: usual_setups(name, side) for side in ("dfn", "atk")},
    }
    reach = tracks.waiting_area(name)[1]
    ground = t, zone, planner.from_spawn, dist, planner.goals, reach, chance[: 2 * ROUND_SECONDS : 4], coverage(t, here), stepped
    arrays = ground_arrays(*ground, operator_cover(name)) | {
        "attackers": small_walks(tr, np.sort(some[:ATTACKS]), slice(0, 5), True),
        "defenders": small_walks(tr, np.sort(some[:SAMPLE]), slice(5, 10), True),
    }
    pack(BUNDLE / "maps" / f"{name}.hw", meta, arrays)
    cv2.imwrite(str(BUNDLE / "maps" / f"{name}.webp"), relief(t), [cv2.IMWRITE_WEBP_QUALITY, 88])
    return {"id": name, "rounds": len(tr.rounds)}


def teams_on_circuit() -> list[str]:
    """Teams on our circuits, or simply everybody if none of those circuits is in the data."""
    played = games().select("series_id", "game_id", "event", "date")
    ours = pl.any_horizontal(
        pl.col("event").str.starts_with(c) & pl.col("date").str.starts_with(year) for c, year in CIRCUITS.items()
    )
    roster = table("roster")
    ids = roster.join(played.filter(ours), on="game_id", how="semi")["team_id"].unique().to_list()
    return sorted(ids or roster["team_id"].unique().to_list())


def round_info(t: terrain.Terrain, tr: tracks.Tracks, row: int, team: str) -> dict:
    """What the app says about one round on tape."""
    r = tr.rounds.row(int(row), named=True)
    plant = None
    if r["t_plant"] and r["plant_x"]:
        x, y = t.to_cells(np.array([r["plant_x"], r["plant_y"]])) / 2
        plant = [int((r["t_plant"] - r["t_live"]) / 1000), int(x), int(y)]
    first = tr.first_contact[row]
    return {
        "n": r["round"],
        "won": r["winner"] == team,
        "first": first / 2 if first < 10**6 else None,
        "plant": plant,
        "deaths": [[p, int(step)] for p, step in enumerate(tr.dead[row]) if step < tr.cells.shape[2]],
    }


@functools.cache
def minutes() -> dict[str, int]:
    """How long each map took, from the first buy phase to the last round: what somebody would have to watch."""
    length = (pl.col("t_end").max() - pl.col("t_start").min()) / 60_000
    return {game: round(m) for game, m in table("rounds").group_by("game_id").agg(length).iter_rows()}


def match_info(tr: tracks.Tracks, row: int, side: str, names: dict[str, str]) -> dict:
    """Date, opponent and who played what. ``players`` are in the order of the tracks: attackers, then defenders."""
    r = tr.rounds.row(int(row), named=True)
    seats = table("roster").filter(pl.col("game_id") == r["game_id"])
    who = {seat: [name, agent] for seat, name, agent in seats.select("seat", "name", "agent").iter_rows()}
    return {
        "date": r["date"],
        "event": r["event"],
        "patch": r["patch"],
        "minutes": minutes()[r["game_id"]],
        "vs": names.get(r["atk" if side == "dfn" else "dfn"], "?"),
        "players": [who[int(s)] for s in tr.seat[row]],
    }


def gear_by_round(name: str, side: str, rounds: pl.DataFrame) -> list[list[list]]:
    """Planned utility in every round on tape, for the replay: [ability, x, y, second, degrees]."""
    row_of = {k: i for i, k in enumerate(rounds.select("game_id", "round").iter_rows())}
    out: list[list[list]] = [[] for _ in row_of]
    placed = scouting.setups(name, side).join(rounds.select("game_id", "round"), on=["game_id", "round"], how="semi")
    for game, n, ability, x, y, t, dx, dy in placed.select("game_id", "round", "ability", "x", "y", "t", "dx", "dy").iter_rows():
        turn = round(math.degrees(math.atan2(dy, dx)))
        out[row_of[game, n]].append([ability, round(x), round(y), max(0, t // 1000), turn])
    return out


def tape_info(tr: tracks.Tracks, rounds: pl.DataFrame, team: str, side: str, names: dict[str, str]) -> dict:
    """The rounds behind a report, for the replay."""
    name = rounds["map"][0]
    t, rows = terrain.load(name), rounds["row"].to_list()
    matches = rounds.group_by("series_id", maintain_order=True).agg(pl.col("row").first())
    number = {s: i for i, s in enumerate(matches["series_id"])}
    gear = gear_by_round(name, side, rounds)
    return {
        "matches": [match_info(tr, r, side, names) for r in matches["row"]],
        "rounds": [
            {"match": number[s]} | round_info(t, tr, r, team) | {"gear": g}
            for r, s, g in zip(rows, rounds["series_id"], gear, strict=True)
        ],
    }


def team_bundle(team: str, name: str, scouts: Scouts) -> dict | None:
    tr, names = tracks.load(name), team_names()
    latest = scouting.appearances()[team][0][0]
    when = [latest + days * DAY for days in AHEAD]
    index, arrays, meta = tr.rounds.with_row_index("row"), {}, {}
    for side in ("dfn", "atk"):
        every = index.filter(pl.col(side) == team)
        series = every["series_id"].unique(maintain_order=True).to_list()[-MEMORY:]
        mine = every.filter(pl.col("series_id").is_in(series))
        if len(mine) < 12:
            continue
        if not meta:
            picks = agents(name, team, scouts, when)
            age = (latest - mine["began"][-1]) // DAY
            meta = {"team": team, "name": names[team], "map": name, "latest": latest, "age": age, "agents": picks}
        arrays[side] = small_walks(tr, mine["row"].to_numpy(), slice(0, 10), False)
        arrays[f"{side}Casts"] = casts.on_tape(name, side, tr, mine)
        arrays[f"{side}Guns"] = casts.guns(side, tr, mine)
        arrays[f"{side}Shots"] = casts.shots(name, side, tr, mine)
        meta[side] = tape_info(tr, mine, team, side, names) | {
            "setups": setup_report(name, side, team, mine, scouts, picks, when),
            "check": hindcast(name, side, team, scouts),
        }
        if side == "dfn":
            meta[side]["operator"] = operator_report(name, team, scouts, when)
        else:
            meta[side] |= attack_report(name, team, scouts, when)
    if not arrays:
        return None
    pack(BUNDLE / "teams" / team / f"{name}.hw", meta, arrays)
    return {side: len(meta[side]["rounds"]) for side in ("dfn", "atk") if side in meta}


def build() -> None:
    maps = [map_bundle(n) for n in MAPS]
    scouts = Scouts()
    names, teams = team_names(), []
    dates = (
        games()
        .join(table("roster").select("game_id", "team_id").unique(), on="game_id")
        .group_by("team_id")
        .agg(pl.col("date").max(), pl.col("event").sort_by("date").last(), pl.col("series_id").n_unique().alias("series"))
    )
    last = {t: (d, e, n) for t, d, e, n in dates.iter_rows()}
    for team in teams_on_circuit():
        on = {n: r for n in MAPS if (r := team_bundle(team, n, scouts))}
        if on:
            teams.append(
                {
                    "id": team,
                    "name": names[team],
                    "last": last[team][0],
                    "moved": moved_on(team),
                    "event": last[team][1],
                    "series": last[team][2],
                    "maps": on,
                }
            )
    write_json(
        BUNDLE / "index.json",
        {
            "maps": maps,
            "teams": sorted(teams, key=lambda t: t["name"].lower()),
            "practice": bool(PRACTICE),
            "us": {i: name for i, name in US.items() if i in names},
            "abilities": [[ability, *row, scouting.stays(ability)] for ability, row in ABILITIES.items()],
        },
    )
    record = CACHE / "record.json"
    if record.exists() and not PRACTICE:  # totals over all matches, the one result that may live in the repository
        BUNDLE.parent.mkdir(parents=True, exist_ok=True)
        (BUNDLE.parent / "record.json").write_text(record.read_text())  # as it is: its numbers are quoted in documents
