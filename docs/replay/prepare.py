"""Rebuild row-level predictors locally. Keep the .npz in a private, licensed cache."""

import dataclasses, os
import numpy as np
from headwind.config import CACHE, PRACTICE
from headwind import scouting as sc
from headwind.habits import Samples
from headwind.reports import read


def collect(frozen=None):
    assert not PRACTICE and "HEADWIND_CACHE" in os.environ
    # Match the published before_the_picks population, including agent absences.
    data = sc.all_samples(("agent", "setup", "any"))
    first, last = {}, {}
    delays = []
    # The latest earlier appearance on any eligible map anchors the three outlook buttons.
    appearances_by_team = sc.appearances()
    picks, given, sheet, series, appearances = [], [], [], [], []
    for name in sc.MAPS:
        tape, played = sc.setup_tape(name), sc.matches(name)["n"].to_numpy()
        for i, (start, team, sid) in enumerate(zip(tape.start, tape.team, tape.series, strict=True)):
            first[sid] = min(first.get(sid, start), start)
            last[sid] = max(last.get(sid, start), start)
            if played[i] < 6:
                continue
            past = tape.past(team, start)
            latest = next((t for t, _, _ in appearances_by_team.get(team, []) if t < start), None)
            chance = {r.fact: r for r in read(sc.agent_tape(name), team, start)}
            for r in read(tape, team, start, sc.HABIT):
                if sum(n for _, n in r.history) < 12:
                    continue
                fact = tape.facts.index(r.fact)
                a = chance[sc.PLANNED["dfn"][0][r.fact[0]][0]]
                sheet.append(sum(h for h, _ in r.history) / played[past].sum())
                picks.append((start, a.history, a.normal, 0, 1, "", (start - a.last) / sc.DAY))
                given.append(
                    (start, r.history, r.normal, tape.hits[i, fact], played[i], "", (start - r.last) / sc.DAY)
                )
                assert latest is not None
                delays.append((start - latest) / sc.DAY)
                series.append(sid)
                appearances.append(tape.rounds[i, fact] > 0)
    data.update(chance=Samples.of(picks), given=Samples.of(given))
    cut = np.median(data["any"].when)
    mask = data["given"].when >= cut
    print(int(mask.sum()), len(np.unique(data["given"].when[mask])), flush=True)
    if frozen is None:
        assert mask.sum() == 16476 and len(np.unique(data["given"].when[mask])) == 765
    arrays = {
        k + "_" + f.name: getattr(v, f.name)
        for k, v in data.items()
        for f in dataclasses.fields(Samples)
        if f.name != "group"
    }
    np.savez_compressed(
        CACHE / ("compare.npz" if frozen is None else "frozen.npz"),
        **arrays,
        sheet=sheet,
        delay=delays,
        came=appearances,
        series=np.unique(series, return_inverse=True)[1],
        day=[first[k] // sc.DAY for k in series]
        if frozen is None
        else [frozen[1][k] // sc.DAY for k in series],
        calendar=np.unique([x // sc.DAY for x in first.values()]) if frozen is None else frozen[0],
        span=max(last[k] - first[k] for k in first),
    )
    print("Local preparation complete", flush=True)


if __name__ == "__main__":
    collect()
