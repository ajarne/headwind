# Data

## What Headwind reads

The official GRID telemetry of the hackathon: 857 VALORANT series from 2025 and 2026 (one holds no rounds), from the repository
`cloud9esports/stl-hackathon-2026-grid-starter`. From each series the pipeline uses the live event feed and the
ability supplement. League of Legends files are not used.

## What may be shown

The licence of the data is in the starter repository (`LICENSE.md`). In short, and this is our reading of it, not legal advice: the data may be used to build
and show a project for the hackathon, and GRID's own files may not be passed on.

What that means for a public demo was asked on the hackathon's forum, and the organisers answered in writing in December 2026:

* Derived statistics are a permitted use, and a hosted demo that shows them works ([topic 45930](https://cloud9.devpost.com/forum_topics/45930)).
* Data points may be shown in any form ([topic 46045](https://cloud9.devpost.com/forum_topics/46045)).
* Demo, repository and video may be open to everybody, team names included ([topic 46150](https://cloud9.devpost.com/forum_topics/46150)).
* GRID's own files, and anything from which they could be put together again, stay out of a repository.

So the [public app](https://ajarne.github.io/headwind/) shows real teams. This repository holds the code, the totals and a made-up league.

| Where | What | Who may see it |
| --- | --- | --- |
| `STL_DATA_DIR` | your clone of the starter repository, 1.4 GB | whoever has access to it |
| `HEADWIND_CACHE` (default `.cache/`) | tables, maps, tracks, 0.5 GB | nobody else |
| `web/public/data/`, and `data/` in a built site | what the browser loads, 31 MB | shown in the demo, not committed to `main` |

`.gitignore` and a [check in CI](.github/workflows/ci.yml) keep the first two and `web/public/data/` out of the history.

## What the public forecasts hold

* For every team and map the forecasts, and in which of the rounds on tape a setup happened.
* The rounds on tape, up to eight matches for each team and map: where the ten players stood, once a second and in whole metres, who won, the seconds of the first fight and of
  the plant, and every use of an ability with its place and second. That is what the replay and the utility map draw.
* The maps, reconstructed from telemetry, and tables with the chance of a first fight.

A feed cannot be put together again from it: there are no events, shots, weapons, prices or scores in it.

## What is in this repository

* `web/public/record.json`: totals over all matches, the numbers on the Track record page. No match, team or player
  can be read from it.
* `docs/images/`: pictures of the app with real matches, as in the demo.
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
