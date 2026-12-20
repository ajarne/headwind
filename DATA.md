# Data

## What Headwind reads

The official GRID telemetry of the hackathon: 857 VALORANT series from 2025 and 2026 (one holds no rounds), from the repository
`cloud9esports/stl-hackathon-2026-grid-starter`. From each series the pipeline uses the live event feed and the
ability supplement. League of Legends files are not used.

## What is not in this repository, and never may be

Keep the feeds, parquet tables, terrain, tracks and forecast files for real teams out of version control. The pipeline builds
these files locally. The repository's `.gitignore` covers the working folders and file types.

| Where | What | Size |
| --- | --- | --- |
| `STL_DATA_DIR` | your clone of the starter repository | 1.4 GB |
| `HEADWIND_CACHE` (default `.cache/`) | tables, maps, tracks | 0.5 GB |
| `web/public/data/` | what the browser loads | 29 MB |

## What a published site carries

`npm run build` copies the practice league, aggregate track record, icon and notices from `web/public/`. If licensed forecasts
are present, [the build plugin](web/scripts/forecasts.ts) encrypts them with AES-GCM and uses opaque file names. Anyone with
the private link can read the forecasts. Share it only with authorised recipients and keep the build log and `web/.key`
private. Without the link, the site defaults to the practice league.

`npm run build:open` copies the forecasts as they are, for a look on your own machine. It writes to `web/dist-open`, never to the
folder that gets uploaded.

## What is in this repository

* `web/public/record.json`: totals over all matches, the numbers on the Track record page. No match, team or player
  can be read from it.
* `docs/images/` contains screenshots of the practice comparison, scouting views and aggregate record.
* `web/public/practice/`: a made-up league on a made-up map (`pipeline/headwind/practice.py`). The app falls back to it,
  so it runs right after cloning.
* `contract/`: a made-up map that checks that the Python and the TypeScript planner agree.
* `pipeline/headwind/callouts.csv`: names and anchor points of places on the maps ("A Main"), from the community API
  [valorant-api.com](https://valorant-api.com), with five points added by hand for long places (`LONG_PLACES` in
  `terrain.py`). This is the only outside data. Nothing else comes from the game: the app contains no artwork by Riot
  Games, the maps are drawn from telemetry.

## Browser storage and speech

[Briefing notes](web/src/state/useNotes.ts) use local storage in the current browser. Clear the notes after a session on
a shared machine. If storage is unavailable, copy the calls before leaving the comparison.
[The spoken report](web/src/state/useReport.ts) selects only English voices the browser marks as local. Captions keep
playing when there is no such voice.

## Other people's work

| | Licence |
| --- | --- |
| [B612](https://b612-font.com), the typeface Airbus commissioned for cockpit displays | SIL Open Font License 1.1 |
| three.js, React, d3-contour, Vite | MIT, MIT, ISC, MIT |
| NumPy, SciPy, Numba, scikit-learn, zstandard | BSD |
| Polars | MIT |
| OpenCV, PyArrow | Apache 2.0 |
| orjson | MPL 2.0 and, at your choice, Apache 2.0 or MIT |

Headwind is not affiliated with or endorsed by Cloud9, GRID, JetBrains or Riot Games. VALORANT is a trademark of Riot
Games, Inc.
