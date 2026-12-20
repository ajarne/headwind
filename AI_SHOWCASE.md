# When should the call change?

**How WebStorm shaped the build.** A comma warning in a loading hook led to a more serious question. Could an analyst see the wrong opponent’s tape during a slow switch? [Follow the warning, the fix and the regression tests](#the-right-forecast-under-the-wrong-name). A separate custom inspection now catches a bad call in the analyst’s own workflow.

Imagine an analyst opening the [Harbour practice card](examples/harbour.headwind.json) in JetBrains WebStorm. The coach expects
Cypher’s wire 58% of the time and wants to go A. The analyst changes the assumption to 20%. The file still says A.
WebStorm flags the stale A on line 25 of [the edited card](jetbrains/evidence/changed.headwind.json).
The [inspection report](jetbrains/evidence/HeadwindCall.xml) explains why.

> At 20% setup chance, call B. Route costs in points — A 48.51, B 46.42. Ties go to the first listed site.

The quick fix replaces A with B. The analyst can add a note and send the card back to Headwind. Before the plan can reach
the briefing, the browser checks it against the current routes. [Replay the two cards without installing anything](README.md#try-the-practice-example)
or [try the plugin in WebStorm](jetbrains/README.md).

[![WebStorm test summary. Only the call changed, leaving the original 58% forecast and the 20% assumption intact.](docs/images/webstorm.jpg)](jetbrains/evidence/HeadwindPreviewTest.xml)

*Summary of the headless editor preview. Select the image for the actual test output.* To replay the same example,
download the [offline practice league](offline/Headwind.html), open **Test the call** and expand **Review a practice card in WebStorm**.

**Inspect the results yourself.** Open [the replay](web/public/webstorm.html) as a downloaded file or use
`webstorm.html` at the hosted site. [The generator](jetbrains/replay.py) checks the released installer digest,
uses the sample cards from the IDE test harness and embeds both XML reports. The [browser test](web/tests/e2e/webstorm.spec.ts)
downloads all six cards, compares the reports byte for byte and takes each card back through Headwind.
Steps three and four use the restoration fixture. Steps five and six branch from the restored plan. The first finds the nearest switch, the other finds the costliest miss.

## What should the editor challenge?

At 58%, A is cheaper. Editing to 40% moves the call to B by just 0.09 points. A coach who practices only that change can miss a much larger consequence. **Stress-test A** holds the original call and finds the greatest saving available from switching. If the wire never appears, B saves 4.09 points. The reverse action on the 20% B card gives A at 100%, saving 5.91. Both are extreme assumptions.

We checked [the Java calculation](jetbrains/src/dev/headwind/RouteScore.java) against 2,500 full sweeps. The [IDE report](jetbrains/evidence/HeadwindPreviewTest.xml) includes both stress edits. A separate [round-trip test](web/tests/e2e/overlap.spec.ts) changes a reviewed assumption, restores it, compares the re-exported card and sends **both** timed routes with the note to print. The original evidence stays fixed throughout.

## What we asked the coding agents to solve

Claude agents built the original VALORANT scouting pipeline, browser app and validation record. In the revision, Codex
worked on the coaching exercise and a separate agent implemented **Headwind Call Check**, a Java plugin for WebStorm.
We needed both implementations to agree even when the routes were almost tied. A 41% assumption puts A ahead by just
0.01 points. That made Harbour a useful test case.

| What could go wrong | What we checked |
| --- | --- |
| The browser exports different evidence from the example. | [Playwright](web/tests/e2e/call.spec.ts) compares the actual download byte for byte with the sample. It also checks that a stale card fails and an analyst’s note reaches the briefing. |
| A rounding error changes the recommended site. | [TypeScript](web/src/engine/call.ts) and [Java](jetbrains/src/dev/headwind/RouteScore.java) compare integer costs. A [separate Java calculation](jetbrains/tests/RouteScoreTest.java) checked 101,000 route choices and 1,000 nearest switches across generated cases. |
| The editor misses an error or flags an ordinary file. | WebStorm 2026.3.2 loaded the release plugin in an isolated profile. Its [inspection](jetbrains/evidence/verified.txt) caught all 20 planted faults and left the nine controls clear. |
| An editor action rewrites the scouting evidence. | A [test inside WebStorm](jetbrains/evidence/HeadwindPreviewTest.xml) compared the full text of six proposed edits and checked the gutter tooltip. From 58%, the nearest switch action changes only the assumption and call to 40% and B. The repair at 20% changes only the call. Restore forecast takes either a 20% B call or a 70% A call back to 58% A and keeps the note. |

A review also found that the browser could round a fractional edit back to a whole percentage.
For example, JavaScript reads `58.0000000000000001` as `58`. The two readers now check the digits
and reject duplicate fields, hidden direction changes and broken notes. A [browser test](web/tests/e2e/call.spec.ts)
imports an annotated B call, saves it, restores the forecast, exports it again and compares every field.
Both versions of the call retain the note in the briefing.

A [practice league test](web/tests/unit/routes.test.ts) recalculates the cost from contact and geometry for all six fictional opponents, three forecast horizons and five group sizes. In 1,526 of 10,320 setup and arrival combinations, changing the rate alone could move the call. For the other 8,794, the coach can leave that decision alone under these weights. The test checks the displayed ranges at all 101 settings. It measures internal consistency and sensitivity on synthetic data.

These were headless checks of the IDE’s inspection and editing APIs. They leave the source cards untouched.
The [verification script](jetbrains/check.py) runs them again with a local WebStorm installation. Claude and Codex
provided the coding assistance. The IDE supplied the editor APIs, inspection engine and a second line of review.

## The right forecast under the wrong name

A coach switches from Breakwater to Lighthouse. The opponent selector changes immediately. On a slow connection,
Breakwater’s forecast could stay on screen under Lighthouse’s name. Every percentage could be correct for the wrong team.
This second finding began with a warning about a comma.

**1. Inspect the code.** WebStorm’s command-line inspector [flagged a comma expression](docs/webstorm/CommaExpressionJS.xml) in the function that handles a successful
request. The line packed two React state updates into a single expression.

**2. Check what the coach sees.** Codex split the updates and reviewed [the loading hook](web/src/state/useLoaded.ts).
The old hook kept returning its last successful result while it waited for the next one. That reduced flicker, but a team
name and its rounds could come from different requests. The inspection identified the expression. Reviewing the surrounding
state logic uncovered the timing issue.

**3. Make the timing reproducible.** The [Playwright tests](web/tests/e2e/drill.spec.ts) hold back Lighthouse's response.
Until the requested team and map match the loaded result, both the forecast and the briefing must hide the old content.
The print button also waits for the route. A fast laptop can now exercise the same gap a coach might encounter on a venue network.

**4. Check the revision.** WebStorm also [flagged a global React reference](docs/webstorm/TypeScriptUMDGlobal.xml)
in [the map](web/src/map/MapView.tsx). The event handler now uses an explicit type import. The project keeps the
[inspection profile](.idea/inspectionProfiles/Playbook.xml) and a [repeatable verification script](docs/webstorm/inspect.sh).
The [second run](docs/webstorm/verified.txt) cleared both targeted inspections. The browser tests cover the behaviour.

[Reproduce the WebStorm and Playwright checks](docs/webstorm/README.md)

## How a pair of clips can mislead

A viewer could learn the wrong lesson from a comparison between a round with a Trapwire and a round without one. If the second
lineup lacked Cypher, the apparent change in tactics would just be a change of agent.

In the revision, **Compare two rounds** pairs rounds with the same agent on the same side of the same map. It prefers a nearby
exception from the same match. When no such pair exists in one match, it labels the two different matches. If there is no
eligible contrast at all, the app leaves that setup out of the comparison.

[The test](web/tests/unit/drill.test.ts) checks both sides of the practice league. It also reverses every round's win or loss
and requires the same pair. That keeps the comparison independent of the outcome. Coaches can use the examples to rehearse
two responses and edit them on the printed briefing. The frequency comes from the full tape.

## How we checked the forecasts

The question behind Headwind is how much of a habit survives the next match. Over the forecasts in the track record, the
agent stayed home in 39%<!--=habits.any.product.stayed--> of cases. Splitting a setup into the chance they bring the agent and
the chance they use that setup with the agent made the estimate more useful.

| Decision | Evidence on later matches |
| --- | --- |
| Separate picks from setup frequency | The plain tape missed by 18<!--=habits.any.product.miss.sheet:.0pt--> percentage points on average. Headwind missed by 12<!--=habits.any.product.miss.forecast:.0pt-->. |
| Update the rest of the lineup when two agents are assumed | Log loss for the remaining agents fell from 0.361<!--=habits.agent.update.locked.1.plain:.3f--> to 0.283<!--=habits.agent.update.locked.1.updated:.3f-->. Lower is better. |
| Show the weakness of favourite Operator posts | Only 9%<!--=habits.post.survival.survives--> of the difference from other teams persisted. The map shows sight lines across teams. |
| Show who moved teams | With the same player, 66%<!--=habits.setup.byHand.same.survives--> of a setup persisted. With someone else it was 25%<!--=habits.setup.byHand.other.survives-->. Before the match the holder is unknown. |
| Leave out win predictions | The score for planned attacks could not tell wins from losses reliably. A route shows contact, never a promised result. |

`headwind trial` compares ideas on older matches. `headwind record` scores the forecasts on later matches.
`headwind docs` fills tagged figures in the documentation from the [aggregate record](web/public/record.json).
[A test](pipeline/tests/test_docs.py) compares those figures with the file. The practice league gives the pipeline
invented teams with known habits so another developer can test it without the licensed data.

## Why the review includes the words on screen

Earlier reviews found a route described as the quietest beside another route with less contact. They also found estimates
above the tape with no explanation. The first automated check covered too little, especially after dragging the arrival time.

Codex found another gap. The setup that leads the spoken report can differ from the first row ranked by probability.
The [language audit](web/tests/audit/check.ts) now checks the actual lead and catches changes of agent or location even if
the percentages are unchanged. It covers headlines and spoken setup lines at each horizon with every single pick, and
route verdicts at every available arrival time for a smaller set of picks. The expanded checks ran on the practice league.

[Method and limits](METHOD.md) · [Try the practice example](README.md#try-the-practice-example) · [Development briefs](docs/tasks/README.md)
