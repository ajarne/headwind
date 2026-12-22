"""Paths, constants and vocabulary shared by every step of the pipeline."""

from __future__ import annotations

import csv
import os
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]

#: Set by ``headwind practice``: work on a made-up league in this folder instead of real matches (practice.py).
PRACTICE = os.environ.get("HEADWIND_PRACTICE")

#: Local clone of cloud9esports/stl-hackathon-2026-grid-starter. Read-only, never inside this repository.
DATA = Path(os.environ.get("STL_DATA_DIR", REPO.parent / "stl-hackathon-2026-grid-starter"))
#: Everything extracted from the feeds. Git-ignored, as the data licence requires.
CACHE = Path(os.environ.get("HEADWIND_CACHE", REPO / ".cache"))
#: What the web app loads. Real forecasts are git-ignored, too; they are published with the site, not with the code.
BUNDLE = Path(os.environ.get("HEADWIND_BUNDLE", REPO / "web" / "public" / ("practice" if PRACTICE else "data")))
#: Place names and their anchor points, from the community API valorant-api.com (see DATA.md).
CALLOUTS = Path(__file__).with_name("callouts.csv")

# --- grid -------------------------------------------------------------------------------------------
FINE = 50.0  #: side of a terrain cell in game units (1 unit = 1 cm)
PAD = 600.0  #: margin around the bounds GRID reports, some maps spill over them
STEP_MS = 500  #: time step of resampled tracks
STEPS = 220  #: 110 s, longer than any round before the plant
ROUND_SECONDS = 100  #: the round clock starts at 1:40

MAPS = (
    "abyss",
    "ascent",
    "bind",
    "breeze",
    "corrode",
    "fracture",
    "haven",
    "icebox",
    "lotus",
    "pearl",
    "split",
    "sunset",
)
THREE_SITES = ("haven", "lotus")
#: Summit entered the pool in 2026 and has three maps in the data, too few to draw a floor plan from.

if PRACTICE:
    DATA, CACHE, CALLOUTS = Path(PRACTICE) / "data", Path(PRACTICE) / "cache", Path(PRACTICE) / "callouts.csv"
    MAPS = ("harbour",)

# --- vocabulary ---------------------------------------------------------------------------------------
#: Every ability in the data: id -> (agent, label, kind). Its place in this list is its number in the files of the app.
with Path(__file__).with_name("abilities.csv").open(encoding="utf-8") as _file:
    ABILITIES = {row["id"]: (row["agent"], row["label"], row["kind"]) for row in csv.DictReader(_file)}
GUNS = (
    "classic",
    "shorty",
    "frenzy",
    "ghost",
    "bandit",
    "sheriff",
    "stinger",
    "spectre",
    "bucky",
    "judge",
    "bulldog",
    "guardian",
    "phantom",
    "vandal",
    "marshal",
    "outlaw",
    "operator",
    "ares",
    "odin",
)

#: Utility that waits for the other team, and the recon a round opens with: ability id -> (agent, label, kind)
SETUP = {
    "trapwire": ("cypher", "Trapwire", "trap"),
    "spycam": ("cypher", "Spycam", "eye"),
    "cyber-cage": ("cypher", "Cyber Cage", "stall"),
    "alarmbot": ("killjoy", "Alarmbot", "trap"),
    "turret": ("killjoy", "Turret", "eye"),
    "nanoswarm": ("killjoy", "Nanoswarm", "stall"),
    "trademark": ("chamber", "Trademark", "trap"),
    "razorvine": ("vyse", "Razorvine", "stall"),
    "shear": ("vyse", "Shear", "trap"),
    "arc-rose": ("vyse", "Arc Rose", "flash"),
    "sonic-sensor": ("deadlock", "Sonic Sensor", "trap"),
    "barrier-mesh": ("deadlock", "Barrier Mesh", "stall"),
    "barrier-orb": ("sage", "Barrier Orb", "stall"),
    "poison-cloud": ("viper", "Poison Cloud", "smoke"),
    "toxic-screen": ("viper", "Toxic Screen", "wall"),
    "snake-bite": ("viper", "Snake Bite", "stall"),
    "recon-bolt": ("sova", "Recon Bolt", "recon"),
    "haunt": ("fade", "Haunt", "recon"),
    "zero-point": ("kay/o", "ZERO/point", "recon"),
}
#: What an attack may open with on top of that. The smokes of Omen, Brimstone, Clove and Astra are missing: they can go
#: anywhere, and the feed only says where the caster stood.
OPENING = SETUP | {
    "owl-drone": ("sova", "Owl Drone", "recon"),
    "stealth-drone": ("tejo", "Stealth Drone", "recon"),
    "guided-salvo": ("tejo", "Guided Salvo", "strike"),
    "fault-line": ("breach", "Fault Line", "strike"),
    "flashpoint": ("breach", "Flashpoint", "flash"),
    "guiding-light": ("skye", "Guiding Light", "flash"),
    "blindside": ("yoru", "Blindside", "flash"),
    "gatecrash": ("yoru", "Gatecrash", "move"),
}
