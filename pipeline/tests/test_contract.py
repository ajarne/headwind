"""The planner and the ray march exist twice, in Python to be scored and in TypeScript to run in the browser.

``contract/two_rooms.hw`` is a made-up map in the bundle format, ``contract/two_rooms.json`` holds what Python computes
on it. This test makes sure the files are up to date, web/tests/unit/contract.test.ts that the browser agrees.
Regenerate with ``python -m pytest tests/test_contract.py --write-contract``.
"""

import gzip
import json
from pathlib import Path

import numpy as np
from conftest import make_terrain

from headwind import bundle, contact, container, reports, routes, terrain

FOLDER = Path(__file__).resolve().parents[2] / "contract"
SECONDS = 50
USUAL = [{"second": s, "chance": [p / 2, p, p, p, 2 * p], "walks": 20} for s, p in ((15, 0.3), (20, 0.4))]


def build() -> tuple[dict, dict, dict]:
    floor = np.zeros((44, 104), bool)
    floor[2:42, 2:42] = floor[2:42, 62:102] = floor[18:26, 42:62] = True
    floor[14:20, 14:30] = False  # a block to walk around
    opacity = np.where(floor, 0.0, 0.9).astype(np.float32)
    opacity[10:30, 80:82] = 0.2  # a fence one can half see through
    t = make_terrain(floor, opacity)
    rng = np.random.default_rng(11)
    site = t.walking(int(t.ids[6, 46]))[None]
    risk = 10 ** rng.uniform(-3.8, -1.2, (SECONDS, t.spots))
    risk[:12, (t.xs > 20) & (t.xs < 31)] = 0.25  # the corridor is rough for twelve seconds
    half = np.full((SECONDS // 2, t.spots), 0.1)
    zone = (t.xs > 25).astype(int)
    goals, reach = site <= 9, t.xs > 35
    spawn = np.flatnonzero((t.xs < 4) & (t.ys < 4))
    walk = t.walking(spawn), site
    arrays = bundle.ground_arrays(t, zone, *walk, goals, reach, half, half, risk, np.zeros((3, t.spots)))
    walks = np.full((1, 5, 100, 2), bundle.GONE, np.uint8)
    walks[0, 0, :30] = np.stack([np.arange(5, 35), np.full(30, 11)], 1)  # one player runs straight through the corridor
    arrays |= {"attackers": walks, "defenders": walks}
    meta = {
        "name": "two_rooms",
        "rounds": 1,
        "width": 52,
        "height": 22,
        "tall": 1,
        "zones": ["West", "East"],
        "zoneAt": [[10, 10], [40, 10]],
        "sites": [{"site": "A", "x": 46, "y": 6, "walks": 40, "seconds": 20, "usual": USUAL}],
        "windows": [0, 5],
        "table": [],
        "outline": [],
        "firstFight": [0.01] * 100,
        "spawn": spawn,
        "stations": [],
        "opacityScale": bundle.OPACITY_SCALE,
        "riskScale": bundle.RISK_SCALE,
        "company": contact.COMPANY,
        "lineups": {"agents": [], "share": [], "pairs": []},
        "usual": {"dfn": [], "atk": []},
    }

    # what the browser sees after rounding to bytes
    low, span = bundle.RISK_SCALE
    seen_risk = np.repeat(10 ** (low + span * arrays["risk"].astype(np.float64) / 255), 2, 0)
    planner = object.__new__(routes.Planner)
    planner.t, planner.labels, planner.dist = t, ["A"], arrays["site"].astype(float)
    planner.next, planner.size, planner.far = routes.steps_from(t)
    planner.spawn, planner.goals = np.isin(np.arange(t.spots), spawn), goals
    planner.from_spawn = arrays["start"].astype(float)
    plans = {
        str(n): [routes.chance(seen_risk, planner.plan(seen_risk, 0, n, size), size) for size in (0, 1, 5)] for n in (50, 60, 80)
    }
    rays = rng.integers(2, 100, (40, 4)) % [102, 42, 102, 42] + 0.5
    walls = (arrays["opacity"] / 255 * bundle.OPACITY_SCALE).astype(np.float32).ravel()
    clear = terrain.transparency(rays.astype(np.float32), walls, 104, 44)
    # five agents on tape and a stranger; the second and the third do the same job
    chances, normal, pairs = np.array([0.97, 0.9, 0.62, 0.4, 0.08]), np.array([0.6, 0.2, 0.5, 0.3, 0.1]), np.ones((6, 6))
    pairs[1, 2] = pairs[2, 1] = 0.2
    pairs[3, 5] = pairs[5, 3] = 2.5
    locked = [[0], [1], [5], [1, 5], [0, 1, 3], [0, 2, 3, 5], [0, 1, 2, 3, 4]]
    locks = [{"locked": k, "chances": reports.once_locked(chances, normal, pairs, k)} for k in locked]
    expected = {
        "locks": {"chances": chances, "normal": normal, "pairs": pairs, "cases": locks},
        "plans": plans,
        "rays": (rays / 2).tolist(),
        "clear": clear,
        "walk": t.walking(int(t.ids[1, 1]))[:200],
    }
    return meta, arrays, expected


def test_contract_is_up_to_date(tmp_path, request):
    meta, arrays, expected = build()
    if request.config.getoption("--write-contract"):
        container.pack(FOLDER / "two_rooms.hw", meta, arrays)
        container.write_json(FOLDER / "two_rooms.json", expected)
    container.pack(tmp_path / "now.hw", meta, arrays)
    now, then = (gzip.decompress(path.read_bytes()) for path in (tmp_path / "now.hw", FOLDER / "two_rooms.hw"))
    assert now == then
    assert json.loads((FOLDER / "two_rooms.json").read_text()) == json.loads(container.to_json(expected))
