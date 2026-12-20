"""Re-estimate geometry on earlier games only in a separate process and cache."""

import numpy as np
import polars as pl
from headwind import scouting, store, terrain, tracks
from headwind.config import CACHE, MAPS
from headwind.scouting import DAY
from prepare import collect


def main():
    first = {}
    last = {}
    for name in MAPS:
        for sid, start in store.map_rounds(name).select("series_id", "began").unique().iter_rows():
            first[sid] = min(first.get(sid, start), start)
            last[sid] = max(last.get(sid, start), start)
    assert max(last[k] - first[k] for k in first) < 3 * DAY
    calendar = np.unique([x // DAY for x in first.values()])
    cut = (calendar[int(len(calendar) * 0.35)] - 3) * DAY
    # Use only games in which the whole series starts and finishes starting maps before cut.
    known = [k for k, end in last.items() if end < cut]
    games = store.games().filter(pl.col("series_id").is_in(known))
    rounds = lambda name: store.map_rounds(name).filter(pl.col("series_id").is_in(known))
    terrain.games = lambda: games
    terrain.map_rounds = tracks.map_rounds = rounds
    terrain.CACHE = tracks.CACHE = CACHE / "early"
    # Setup prediction never queries pairwise sight lines. Skip this unused matrix.
    terrain._sight_matrix = lambda *args: np.zeros((1, 1), np.uint8)
    # No voting among future placements at zone boundaries.
    scouting.settled = lambda at, zone, shape: zone
    supported = []
    for name in MAPS:
        if rounds(name)["series_id"].n_unique() < 10:
            continue
        terrain.build(name)
        for f in (terrain.zones, terrain.sites, terrain.plantable):
            f.cache_clear()
        tracks.build(name)
        supported.append(name)
        print(len(supported), "early maps ready", flush=True)
    scouting.MAPS = tuple(supported)
    collect((calendar, first))


if __name__ == "__main__":
    main()
