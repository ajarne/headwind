"""headwind <step>: ingest, maps, record, bundle, docs or all of them in order; check, trial, or practice for a made-up league."""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time

from . import bundle, docs, ingest, practice, record, terrain, tracks, trial
from .config import CACHE, DATA, MAPS, REPO


def maps() -> None:
    for name in MAPS:
        start = time.time()
        t = terrain.build(name)
        for cached in (terrain.zones, terrain.sites, terrain.plantable):
            cached.cache_clear()
        tracks.build(name)
        print(
            f"{name}: {t.spots:,} m² of floor, {len(tracks.load(name).rounds):,} rounds, {time.time() - start:.0f} s", flush=True
        )


def check() -> None:
    """Print the claims the app, the README and the video make, straight from the record: your own, or the one in the
    repository if there is none yet."""
    own = CACHE / "record.json"
    r = json.loads((own if own.exists() else docs.RECORD).read_text())
    said = lambda rows: "  ".join(f"{x['said']:.0%}/{x['happened']:.0%}" for x in rows)  # noqa: E731
    total, c = r["summary"], r["contact"]
    print(f"Sight: {total['sight']['open']:.1%} of {total['sight']['hits']:,} later hits on open lines")
    print(f"Contact, {total['contact']['rounds']:,} later rounds, said/happened:", said(c["reliability"]))
    print(
        "Contact, right order:", "  ".join(f"{k} {total['contact'][k]:.2f}" for k in ("auc", "aucPlace", "aucKills", "aucClock"))
    )
    print("Contact by group size, said/happened:", said(c["company"]))
    print("First kill for attackers by risk of the place:", "  ".join(f"{d['from']:.0%}+ {d['won']:.1%}" for d in c["duels"]))
    # the totals as the documents quote them: averaging the rounded numbers of the sites again can be a point off
    print("Routes:", "  ".join(f"{k} {r['summary']['routes'][k]:.0%}" for k in ("usual", "promised", "kept", "copied")))
    p = r["passersBy"]
    print(f"Attackers near planned walks: {p['expected']:.0f} expected to be found, {p['found']} were")
    for what, p in (("Setups", r["habits"]["any"]["product"]), ("Attack openings", r["habits"]["any"]["attack"])):
        print(f"{what}, {p['n']:,} forecasts in {p['matches']} later matches, said/happened:", said(p["forecast"]))
        print(
            "  mean miss in one match: "
            + ", ".join(
                f"{name} {p['miss'][k]:.1%}"
                for k, name in (
                    ("forecast", "Headwind"),
                    ("sheet", "the tape"),
                    ("rule", "tape less a fifth"),
                    ("luck", "luck alone"),
                )
            )
        )
    for kind, h in r["habits"].items():
        s = h["survival"]
        if s:
            numbers = f"sheet {s['sheet']:.0%}, next match {s['next']:.0%}, normal {s['normal']:.0%}"
            print(f"{kind}: {numbers}, survives {s['survives']:.0%}; said/happened {said(h['forecast'])}")
    w = r["wires"]
    print(
        f"Wires: best line per map catches {w['best']:.0%}, real Trapwires {w['real']:.0%}; later catch rate {w['gap']:.1%} off"
    )


def play() -> None:
    """Run every step after ingest on the practice league. Other settings are read on import, hence the new processes."""
    folder = REPO / ".practice"
    practice.write(folder)
    for step in ("maps", "record", "bundle"):
        command = [sys.executable, "-m", "headwind.cli", step]
        subprocess.run(command, env=os.environ | {"HEADWIND_PRACTICE": str(folder)}, check=True)


def main() -> None:
    steps = {"ingest": ingest.run, "maps": maps, "record": record.build, "bundle": bundle.build, "docs": docs.update}
    extra = {"check": check, "practice": play, "trial": trial.run}
    parser = argparse.ArgumentParser(prog="headwind", description=__doc__)
    parser.add_argument("step", choices=[*steps, "all", *extra])
    parser.add_argument("--limit", type=int, default=0, help="ingest only the first N series (smoke test)")
    parser.add_argument("--workers", type=int, default=None, help="processes for ingest, default one per core")
    parser.add_argument("--keep", action="store_true", help="trial: make this the score to beat")
    args = parser.parse_args()
    print(f"data: {DATA}\ncache: {CACHE}")
    for name in steps if args.step == "all" else [args.step]:
        start = time.time()
        if name == "ingest":
            ingest.run(args.workers, args.limit)
        elif name == "trial":
            trial.run(args.keep)
        else:
            (steps | extra)[name]()
        print(f"{name} done in {time.time() - start:.0f} s", flush=True)


if __name__ == "__main__":
    main()
