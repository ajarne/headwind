# Working on Headwind

Guidance for contributors and coding agents. Update this document with the code.

## What this is

A weather forecast for VALORANT rounds, made for coaches. `pipeline/` (Python) turns GRID telemetry into forecasts and
scores them on later matches. `web/` (TypeScript, React, three.js) shows them. Nothing runs on a server.

## Hard rules

1. **Never commit match data.** Not the feeds, not parquet or `.npz` files made from them, not `web/public/data`. Tests use `contract/` and the practice league,
   both made up. What the public demo may show, and the organisers' answers about it, are in DATA.md.
2. **No number without a check.** Anything the app claims is produced by `pipeline/headwind/record.py` on matches the
   forecast has not seen. If you change a model, run `headwind record`, `headwind check` and `headwind docs`. The last one
   rewrites the numbers in README.md, METHOD.md and AI_SHOWCASE.md that carry a source comment such as
   `45%<!--=habits.any.survival.sheet-->`. The documentation tests compare them with the record, and so does the plugin in
   [`jetbrains/`](jetbrains/README.md) while you write. An agent that is connected to a JetBrains IDE asks its MCP server for the problems of every document it
   changed, and leaves none.
3. **Three numbers, always, on one footing.** A statement about an opponent shows what the tape says, what other teams do,
   and what to expect, all three counted over the same rounds: all rounds, or rounds with the agent once it is taken for
   granted. Never show only the tape. Never show a chance of winning, we cannot forecast it.
4. **Choose on `headwind trial`, not on the record.** The record is the exam. Whoever looks at it after every change fits
   the exam.
5. **Two implementations, one behaviour.** The planner (`routes.py`, `web/src/engine/planner.ts`) and the pick update
   (`reports.once_locked`, `web/src/engine/picks.ts`) exist twice and must agree. After a change run
   `pytest tests/test_contract.py --write-contract` and the web unit tests.

## Commands

| | |
| --- | --- |
| Everything, web | `cd web && npm ci && npm run lint && npm test && npm run build && npm run e2e` (once: `npx playwright install chromium`) |
| A site for a web host | `cd web && npm run build` (takes the real forecasts if they were built here, or else the practice league) |
| App on practice data | `cd web && npm run dev` |
| Everything, pipeline | `cd pipeline && pip install -e '.[dev]' && ruff check headwind tests && pytest` (PowerShell: `pip install -e .[dev]`) |
| Headlines, spoken setup lines and route verdicts against their numbers | `cd web && npm run audit` requires licensed forecasts. `npm test` runs the audit on the practice league. |
| Practice league | `headwind practice` (writes `web/public/practice`) |
| Is an idea better? | `headwind trial` (a minute, on older matches; `--keep` accepts it) |
| Real forecasts | `STL_DATA_DIR=... headwind all` (needs the hackathon data, about an hour on two cores) |
| Numbers in the documents | `headwind docs` (reads `web/public/record.json`) |
| The plugin | `python3 jetbrains/build.py /Applications/WebStorm.app` (add `--verify` to try it in the IDE) |

The [shared run configurations](.run/) cover common development and test commands.

## Where things are

| | |
| --- | --- |
| `ingest.py` | feeds to tables, the only module that knows GRID's event format |
| `terrain.py`, `tracks.py` | floor, heights, walls and bomb sites; where everybody was, twice a second; the barrier |
| `contact.py` | the storm map: chance that the round's first fight finds you, by place, time and group size |
| `scouting.py` | `Tape`: in how many rounds of which match a team did something. Agents, setups, openings, Operator |
| `habits.py` | `Forecaster`: what to expect of a share on tape in the next match |
| `routes.py`, `stations.py` | calmest ways to a site, best tripwire lines |
| `reports.py` | what is said about one team: before the picks, with the picks, and looking back at their last match |
| `record.py`, `docs.py` | the score on later matches, and its numbers in the documents |
| `casts.py` | every use of an ability on tape, packed for the utility map |
| `bundle.py` | files for the browser |
| `jetbrains/` | the plugin that checks the numbers of the documents in the editor |
| `practice.py` | the invented league that tests and fresh clones run on |
| `web/src/engine/` | planner, picks, wires, directions; no React, no three.js, unit tested |
| `web/src/engine/decide.ts` | the switch: which single setup would change the call |
| `web/src/engine/used.ts`, `web/src/pages/Utility.tsx` | everything on tape by ability, place, player, match and time; the Operator and the Odin |
| `web/src/engine/drill.ts`, `web/src/ui/DrillRoom.tsx` | choose comparable rounds and rehearse a call for each |
| `web/src/scene/` | the 3D model; knows nothing about React |
| `web/src/map/`, `ui/`, `pages/`, `state/` | components and hooks |
| `web/src/ui/outlook.ts`, `script.ts` | the sentences: headline, climate, spoken report |

## Conventions

* Distances are metres and times are seconds since the barrier dropped, everywhere after `ingest.py`. The interface shows
  the round clock (1:40 counting down) through `clock()` in `web/src/ui/format.ts`.
* Blue is us, crimson is them, the storm ramp (`web/src/scene/palette.ts`) is risk. No other meaning for these colours.
* Words: plain, short, nothing a player would not say on voice. Players are "they" or have a name. The chance on the storm map is called contact: "contact
  within five seconds", not "hazard", "risk score" or "danger" (it does not say who wins the fight).
* Python: ruff, 130 columns, docstrings say why. TypeScript: strict, no `any`, prettier.
* Every input works with the keyboard, every chart has its numbers as text. `npm run e2e` runs axe on all pages.
