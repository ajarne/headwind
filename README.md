# Headwind

**[Open the practice league](https://ajarne.github.io/headwind/)** · [Replay WebStorm](https://ajarne.github.io/headwind/webstorm.html) · [JetBrains workflow](AI_SHOWCASE.md)

**At 40%, call B. At 41%, call A.** How sure do you have to be that Cypher will put the wire back?

Headwind helps VALORANT coaches forecast an opponent’s habits and rehearse a second plan. Across
16,476<!--=habits.any.product.n:,.0f--> defensive setup forecasts tested on later matches, the average error fell from
18<!--=habits.any.product.miss.sheet:.0pt--> percentage points using raw tape to
12<!--=habits.any.product.miss.forecast:.0pt--> using Headwind. A [stricter replay](docs/replay/README.md) froze the map from early matches. On 9,243 forecasts in 198 later series, error fell from 16.85 to 11.68 points. Both evaluations use the same archive.

In the fictional practice league, Breakwater wired B Lobby in 56 of 96 rounds. With two attackers arriving at 1:27, B has less contact. At the forecast rate
of 58%, the wire makes A the cheaper route. Change just that assumption and watch the call move on the map.

![Testing Breakwater’s Trapwire on Harbour with both routes set to 1:27. The cost comparison changes from B to A between 40% and 41%.](docs/images/call.jpg)

[Try the practice example](#try-the-practice-example) · [Try the WebStorm plugin](#jetbrains-webstorm) · [Check the results](#does-it-work) · [AI workflow](AI_SHOWCASE.md) · [Method](METHOD.md)

## Try the practice example

**Quick start.** Download [Headwind.html](offline/Headwind.html) with the repository’s raw file download button.
Open it in Chrome or Edge. It contains the practice league, planner and track record. No server, login or plugin is needed.
To reproduce it, run `npm ci` and `npm run portable` in `web/`. With Playwright Chromium installed,
`npm run portable:check` or the WebStorm **Check offline practice** configuration tests the entire exchange without HTTP.

For development, use Node.js 22.12 or later and npm. From the repository root, run

```sh
cd web
npm ci
npm run dev
```

Open [Breakwater on Harbour](http://localhost:5173/#/forecast?map=harbour&vs=904&side=attack) in a browser. If Vite uses another
port, open the address it prints. A fresh checkout starts with six invented teams on a practice map. No account or GRID data is required.

1. Choose **Test the call**. Keep the two attackers, Cypher’s Trapwire at B Lobby and the first shared arrival of 1:27.
2. Try **40% · B**, then **41% · A**. B goes from 48.42 to 48.52 points. A stays at 48.51. The margin is tiny.
   Rehearse both routes. The [weights](METHOD.md#test-the-call) are coaching judgements.
3. Expand **Review a practice card in WebStorm**. Choose **Try stale card · 20% A**, then **Try fixed card · 20% B**.
   Headwind rejects A and accepts B. The original 58% forecast stays visible. This replay needs no installation.
4. Choose **Test 100%**. Sticking with B in this scenario costs up to 5.91 extra points. Select **Back to 20%**.
5. Choose **Add both calls**, **Open briefing** and **Jump to our calls**. The pre-round plan includes both switch ranges and both sets of timed directions. Edit it and use **Print or save as PDF** for the team meeting.
   Notes stay in this browser when local storage is available.

**Can we take five more seconds?** In **Test the call**, set **Reach any site by** to 1:09 and open
**Would a later target help?** With the other setups fixed, the tested A route at 1:04 saves at least 6.79
points at every wire rate. Check the extra scenario before changing the drill. A path can get there early and wait.

**When two assumptions fail together.** Open [Dockers with one attacker](http://localhost:5173/#/forecast?map=harbour&vs=903&size=1). Choose **Test the call**, keep the Recon Bolt from Mid Window and set **1:04**. Open the timing check. B at 1:00 can lose its lead when setups overlap. B at 1:01 still saves at least 6.02 points in both checks. Try it on the map. Some extreme combinations may be impossible in a real lineup.

**Check the tape.** Return to **Forecast** and choose **Compare two rounds**. Click **Play both** and pause near 1:22.
Breakwater’s Cypher placed the wire in round 23 against Sandbar and left it out in round 24. A square marks the recorded use.
**Test this setup** takes the question back to the map. The two clips illustrate the exception. The forecast uses the full sample.

![Consecutive rounds against Sandbar on a shared clock, with a Trapwire at B Lobby on the left and none there on the right.](docs/images/compare.jpg)

## JetBrains WebStorm

**See it in under a minute.** In the standalone file or the hosted demo, open **Test the call** and expand **Review a practice card in WebStorm**.
Follow **Replay the WebStorm edits**. Alternatively, download [webstorm.html](web/public/webstorm.html) and open it offline.
Step through the error, repair and restoration. Compare **Test 40%** with **Stress-test A**. One changes the call by a sliver. The other shows the most a wrong call can cost. Download a card and load it into the original drill.
The two XML downloads contain the actual inspection findings and editor checks. The page replays a recorded run.

We built **Headwind Call Check** so an analyst can challenge a call in WebStorm before it reaches the team.
The [plugin guide](jetbrains/README.md) covers installation of the [unsigned ZIP](jetbrains/release/Headwind-Call-Check-1.2.0.zip)
and a reproducible build from source. Only fictional practice cards can be exchanged.

1. Use **Export for WebStorm** at the original 58% or open a copy of the [sample](examples/harbour.headwind.json).
2. On `chancePct`, hover the gutter marker to see both ranges. Press Alt+Enter or Option+Return on `58` to test the nearest
   switch. The plugin changes the assumption to 40% and the call to B. The separate **Stress-test A** action from 58% tests B at 0%, saving 4.09 points. Both preserve the original forecast and note.
3. Choose **Restore forecast at 58% — call A**, then replace `58` in `chancePct` with `20`. On the highlighted A choose **Set call to B (46.42 points)**.
   Save and use **Load reviewed card** in the same exercise. Headwind checks the routes again before accepting the edit.
4. To return to the original plan after taking notes, use **Restore forecast** on the changed chance.
   The plugin updates the call and keeps the note. Headwind offers the same shortcut after a successful import.

[WebStorm 2026.3.2 ran the inspection](jetbrains/evidence/verified.txt) headlessly on 29 files. It caught all 20 planted faults
and cleared all nine controls. A [second check](jetbrains/evidence/HeadwindPreviewTest.xml) verified the tooltip, six edit previews and suppression of actions on invalid input inside the IDE. [How coding agents and WebStorm worked together](AI_SHOWCASE.md).

## What a coach gets

**Prepare for the exception.** Across the real match record, habits seen in 45%<!--=habits.any.survival.sheet--> of rounds on tape
returned in 32%<!--=habits.any.survival.next--> of rounds next time. Headwind separates the probability of a pick from the
probability of a setup with that agent. Open a row to compare the team's tape, what other teams do and the forecast.
Each mark on the tape opens a round. Where the tape permits a comparison, both rounds include the relevant agent on the
same side. Headwind prefers two rounds from the same match.

**Change the lineup.** Ask what happens if they bring Cypher. Setups, map markers and the suggested route update together.
A surprise gives their old lineup less influence. The example below shows a forecast with Omen, Sova and Cypher selected.

![Three hypothetical picks on a scouting forecast](docs/images/picks.jpg)

**The storm map.** The colours show the chance of first contact within five seconds at a location. The map uses telemetry.
Player tracks show where people walked and recorded hits provide evidence for sight lines. The map pools teams and gives
separate estimates for groups of one to five.

**The quiet way in.** Pick the group size and arrival time. Follow the calls to each site and check for likely setups on the route.
Open “How we compare sites” to see when each group arrives, how much contact to expect, and how much the setups count towards
our choice. The setup weights are a judgement call.

**The Operator.** Check how often they buy one on defence and who carries it. Open “Compare early Operator positions” to see
where the holder spent the opening seconds on full buys, with round counts, other teams and the forecast side by side.
A favourite post rarely lasts. Use the map to check which other angles have a clear line.

**Where to listen.** The passages where a tripwire notices most attacks, among those you can reach before the barrier drops. Tap any
passage on the map to string your own line and test it on the attacks on their tape.

**The weather report.** Play a short briefing with captions while the map follows along. Headwind uses speech only when the
browser offers a local English voice.

**Scout yourselves.** In the licensed version, the opponent list includes Cloud9 and Cloud9 GC. Pick your own team to see
what an opponent could prepare for.

**The track record.** Inspect the performance of each forecast family on later matches. Where there is enough earlier tape,
the forecast page also reconstructs the last match with its actual agent picks. It shows the misses alongside the hits.

![Tape overstates, Headwind does not](docs/images/record.jpg)

## Does it work?

For defensive setups before picks, Headwind's average miss was **12<!--=habits.any.product.miss.forecast:.0pt--> percentage points**,
compared with **18<!--=habits.any.product.miss.sheet:.0pt-->** for the raw tape. The test covered
16,476<!--=habits.any.product.n:,.0f--> forecasts of 5,878<!--=habits.any.product.habits:,.0f--> habits in
765<!--=habits.any.product.matches:,.0f--> later matches. The [aggregate record](web/public/record.json) supplies these figures.

| What a coach can check | Result on later matches |
| --- | --- |
| Do frequent setups come back? | Where tape said 90%<!--=habits.any.product.sheet.10.said-->, setups returned in 72%<!--=habits.any.product.sheet.10.happened--> of rounds. Where Headwind said 88%<!--=habits.any.product.forecast.10.said-->, they returned in 91%<!--=habits.any.product.forecast.10.happened-->. |
| What does their attack open with? | Over 13,625<!--=habits.any.attack.n:,.0f--> forecasts in 772<!--=habits.any.attack.matches:,.0f--> later matches, the tape missed by 17<!--=habits.any.attack.miss.sheet:.0pt--> points and Headwind by 11<!--=habits.any.attack.miss.forecast:.0pt-->. |
| Where does first contact happen? | In 12,493<!--=summary.contact.rounds:,.0f--> later rounds, the model ranked a moment leading to contact above one without contact 71%<!--=summary.contact.auc--> of the time. A kill heatmap scored 67%<!--=summary.contact.aucKills-->. |
| Are the planned routes quieter? | Across 26<!--=summary.routes.sites:.0f--> sites, estimated contact was 47%<!--=summary.routes.usual--> on usual routes and 26%<!--=summary.routes.promised--> on planned ones. Rescoring the plans on later match data gave 29%<!--=summary.routes.kept-->. |
| Does the reconstructed map preserve sight lines? | 97.4%<!--=summary.sight.open:.1%--> of 251,104<!--=summary.sight.hits:,.0f--> later hits followed a line classified as open. |
| How often does a suggested wire catch an attack before the first shot? | The best suggested line per map caught 16%<!--=wires.best--> of attacks, compared with about 6%<!--=wires.real--> for estimated real placements. |

These are retrospective tests. The route comparison estimates contact from telemetry. It cannot tell us whether following
a route or making a particular call wins more rounds. [METHOD.md](METHOD.md) describes the comparisons, data splits and limits.

**Could later games have helped reconstruct the map?** We repeated the setup test with terrain and site labels
frozen early. On 9,243 forecasts in 198 later series, mean error fell from 16.85 points on tape to 11.68.
The estimated reduction was 5.17 points with a 95% series bootstrap interval of 4.64 to 5.70.
[Inspect the replay, code and limits](docs/replay/README.md).

## Rebuild with licensed data

For authorised participants with the hackathon starter repository, use Python 3.11 or later. From the project root in a
fresh terminal, run

```sh
cd pipeline
python3 -m venv .venv
. .venv/bin/activate
pip install -e '.[dev]'
export STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter
headwind all
headwind check
```

The local development server uses the generated files in `web/public/data`. Keep that directory out of version control.
See [DATA.md](DATA.md) for what the pipeline reads and which files stay private.

## Build a static site

From `web/`, run `npm run build` and serve `web/dist` over HTTP. A clean checkout produces the public practice demo.
The [build plugin](web/scripts/forecasts.ts) seals any licensed forecasts present and prints a private link for authorised
judges. Keep the link, the build log and `web/.key` private. The separate `npm run build:open` command writes readable
forecasts to `web/dist-open` for local inspection only.

## How it is built

```mermaid
flowchart LR
  feed["GRID event feeds<br/>856 series"] --> ingest --> tables[("tables")]
  tables --> terrain["terrain<br/>floor, heights, walls"]
  tables --> tracks["tracks<br/>ten players, twice a second"]
  terrain --> tracks
  tracks --> contact["contact<br/>the storm map"]
  tracks --> stations["stations<br/>tripwire lines"]
  tables --> scouting["scouting<br/>what teams repeat"] --> habits["habits<br/>what is left next match"]
  contact --> record["record<br/>scored on later matches"]
  habits --> record
  stations --> record
  contact --> bundle["bundle<br/>one file per map and opponent"]
  habits --> bundle
  stations --> bundle
  bundle --> app["web app<br/>no server"]
  record --> app
```

| | |
| --- | --- |
| [`pipeline/`](pipeline/headwind) | Python. Streams 160 GB of JSON without unpacking it, builds maps, forecasts and scores |
| [`web/`](web/src) | TypeScript, React, three.js. The planner, the wire test and "what if they bring…" run in the browser |
| [`contract/`](contract) | A toy map on which the Python that is scored and the TypeScript that is shown have to agree |
| [`jetbrains/`](jetbrains/README.md) | Java plugin for WebStorm, independent route scoring, inspection and editor actions |
| [`METHOD.md`](METHOD.md) | How every number is made, what did not work, and what we do not know |
| [`AI_SHOWCASE.md`](AI_SHOWCASE.md) | How this was built with coding agents |
| [`DATA.md`](DATA.md) | What is read, what is never committed, whose work is used |

## Reproduce the checks

After installing the web dependencies, run the following from `web/`.

```sh
npm run lint
npm run format:check
npm test
npx playwright install chromium
npm run e2e
```

The unit tests include the practice league [language audit](web/tests/audit/check.ts). The browser tests exercise the paired
rounds, [call and card review](web/tests/e2e/call.spec.ts), briefing, keyboard navigation, phone layout, accessibility and fallback without WebGL. The separate `npm run audit`
command requires the licensed forecasts. Run `pytest` inside the configured `pipeline/` environment to test the Python pipeline,
including a synthetic league with known habits. The [CI workflow](.github/workflows/ci.yml) runs the public checks.

For the [plugin checks](jetbrains/README.md#verify-the-jetbrains-integration), run
`python3 jetbrains/check.py /Applications/WebStorm.app --verify` from the repository root.
The [separate WebStorm code review](docs/webstorm/README.md) led to a fix for stale tape during a slow opponent switch.

## Limits

* The feed says where a controller stood, not where the smoke landed. So smokes by Omen, Brimstone, Clove and Astra are left out, and
  Viper's cloud is only placed on its part of the map.
* Tape older than four months says hardly more than what everybody does. The app says so instead of pretending.
* Pistol rounds, saves and what follows a plant are not covered: too few rounds per team.
* All matches of 2026 in the data are Game Changers. In a test on VCT Americas and Masters in the summer of 2025 Headwind missed by
  14<!--=otherLeague.setups.miss.forecast:.0pt--> points and the tape by 17<!--=otherLeague.setups.miss.sheet:.0pt-->, but it was
  too low there: setups came 10%<!--=otherLeague.setups.more--> more often than it said. At Masters Toronto alone, where the
  tape was a few days old, it was no better than the tape (METHOD.md).
* The feed says where and when an ability was placed, not whether Viper's wall was switched on or a trap still stood when the
  attackers came. "Viper's wall in 71% of rounds" means rounds in which she laid it.
* A setup belongs to a player. Before a match nobody outside the team knows who will have the agent, so a forecast is an average over
  the cases in which the same player has it again and those in which somebody else takes over.

MIT licence. Headwind is a fan project for a hackathon and is not affiliated with or endorsed by Cloud9, GRID, JetBrains or Riot
Games.
