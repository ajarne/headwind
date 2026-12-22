"""The whole pipeline on a league whose habits we made up, so we know what it has to find.

Teams in practice.py never change. A method that invents decay, or one that merely repeats the sheet, would fail here.
"""

import gzip
import json
import os
import subprocess
import sys

import numpy as np
import pytest

from headwind import practice


@pytest.fixture(scope="module")
def league(tmp_path_factory):
    folder = tmp_path_factory.mktemp("practice")
    practice.write(folder)
    env = os.environ | {"HEADWIND_PRACTICE": str(folder), "HEADWIND_BUNDLE": str(folder / "web")}
    for step in ("maps", "record", "bundle"):
        subprocess.run([sys.executable, "-m", "headwind.cli", step], env=env, check=True, capture_output=True)
    return folder


@pytest.fixture(scope="module")
def record(league):
    return json.loads((league / "cache" / "record.json").read_text())


def container(path) -> dict:
    raw = gzip.decompress(path.read_bytes())
    return json.loads(raw[4 : 4 + int.from_bytes(raw[:4], "little")])["meta"]


def array(path, name: str) -> np.ndarray:
    raw = gzip.decompress(path.read_bytes())
    body = 4 + int.from_bytes(raw[:4], "little")
    (a,) = (a for a in json.loads(raw[4:body])["arrays"] if a["name"] == name)
    return np.frombuffer(raw, a["type"], int(np.prod(a["shape"])), body + a["offset"]).reshape(a["shape"])


def test_draws_the_map(league, record):
    meta = container(league / "web" / "maps" / "harbour.hw")
    sites = {s["site"]: (s["x"], s["y"]) for s in meta["sites"]}
    bounds = np.array([practice._units([practice._place(c)])[0] for c in "ab"])
    for (x, y), site in zip(bounds, "AB", strict=True):
        assert np.hypot(sites[site][0] - (x / 100 + 6), sites[site][1] - (y / 100 + 6)) < 4  # 6 m of margin around the plan
    assert record["sight"]["harbour"]["open"] > 0.93
    assert record["sight"]["harbour"]["quietOpen"] < 0.05


def test_storm_map_beats_clock_and_heatmap(record):
    m = record["contact"]["maps"]["harbour"]
    assert m["auc"] > m["aucClock"] + 0.05
    assert m["auc"] > m["aucKills"]


def test_nothing_special_happens_behind_the_door(record):
    """Nobody in the practice league listens at doors, so the storm map needs no surcharge there."""
    door = record["doors"]["doors"]
    assert door["rounds"] > 100
    assert door["range"][0] < 1 < door["range"][1]
    assert 0.8 < door["happened"] / door["said"] < 1.25


def test_habits_that_never_change_survive(record):
    setup = record["habits"]["setup"]
    assert setup["survival"]["survives"] > 0.9
    assert setup["halfLife"] >= 8  # old matches are worth as much as new ones here, and the fit finds out
    assert setup["logLik"]["forecast"] > setup["logLik"]["normal"]


def test_forecasts_come_close_to_the_truth(league):
    """Shares were set in ``TEAMS``; the app must name the right spot and nearly the right chance."""
    misses, picks = [], []
    for team in practice.TEAMS:
        meta = container(league / "web" / "teams" / team.id / "harbour.hw")
        agents = {a["agent"]: a["ahead"][0] for a in meta["agents"]}
        picks.append(abs(agents[team.agent] - team.often))
        for (side, ability, _), truth in team.habits.items():
            mine = [s for s in meta[side]["setups"] if s["ability"] == ability]
            best = max(mine, key=lambda s: s["given"][0], default=None)
            if truth >= 0.35 and ability in (*practice.GEAR[team.agent], "recon-bolt", "owl-drone"):
                assert best, (team.name, ability)
                misses.append(best["given"][0] - truth)
    assert np.abs(misses).mean() < 0.1
    assert abs(np.mean(misses)) < 0.06
    assert np.mean(picks) < 0.2


def test_a_forecast_further_ahead_is_never_further_from_normal():
    from headwind.reports import toward

    assert toward([0.4, 0.56, 0.7], 0.15) == [0.4, 0.4, 0.4]
    assert toward([0.4, 0.3, 0.1], 0.15) == [0.4, 0.3, 0.15]
    assert toward([0.1, 0.2, 0.5], 0.3) == [0.1, 0.2, 0.3]
    assert toward([0.6], 0.2) == [0.6]


def test_an_operator_is_worth_nothing_where_everybody_shoots_alike(record):
    for side in ("dfn", "atk"):
        found = record["firstKill"][side]
        assert found["with"]["rounds"] > 200 and found["without"]["rounds"] > 200
        assert found["first"]["low"] < 0 < found["first"]["high"]
        assert 0 < found["with"]["shot"] < 0.2  # one of ten holds it


def test_kills_with_an_operator_belong_to_whoever_holds_it(league):
    file = league / "web" / "teams" / "900" / "harbour.hw"
    meta, seen = container(file), 0
    for side in ("dfn", "atk"):
        held, shots = array(file, f"{side}Guns")[:, 0], array(file, f"{side}Shots")
        for i, player, second, *_, opens in shots.tolist():
            assert held[i] == player
            first = min(step for _, step in meta[side]["rounds"][i]["deaths"])
            assert opens == (first == 2 * second + 2)  # half-seconds; everybody here dies 0.3 s after a full one
        seen += len(shots)
    assert seen > 10
