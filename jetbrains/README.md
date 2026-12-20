# Headwind Call Check for WebStorm

A coach expects the B Lobby wire. An analyst thinks Breakwater will move it. **When should we switch sites, and how much could it cost to stick with A?**

With the [Harbour card](../examples/harbour.headwind.json) the forecast favours A at 58%. B first wins at 40% as the estimate falls, by just 0.09 points. If the wire never appears, B saves 4.09 points. The editor can rehearse either change and keep the analyst’s note. Headwind checks the returned file against the original practice routes.

## Try it without installing anything

Open the [recorded WebStorm check](../web/public/webstorm.html). Choose **Test 40%** to see a close call, then **Stress-test A** to see the largest gap. The latter starts from step 4, with the note intact. Download the file from either step and load it into the same exercise.

Open the public practice league on Breakwater, Harbour, attacking with two players. Choose **Test the call** with Cypher’s Trapwire at B Lobby, at the first shared arrival (1:27). Expand **Review a practice card in WebStorm**.

1. Choose **Try stale card · 20% A**. The file still calls A after the assumed chance has dropped to 20%. The app rejects it and preserves your current settings.
2. Choose **Try fixed card · 20% B**. The only difference is the call. Check B at 46.42 points versus A at 48.51. The original forecast still reads 58%.
3. Select **Add to briefing** and **Open briefing** to take the scenario into practice.

The buttons load the same [stale](evidence/changed.headwind.json) and [corrected](evidence/corrected.headwind.json) fixtures as **Load reviewed card**. The inspection message in the practice view comes from the recorded WebStorm result. The [live WebStorm preview test](evidence/HeadwindPreviewTest.xml) compared the entire proposed edit to the expected text. The verification process leaves its input files unchanged.

## Build and install the plugin

The [prebuilt installer](release/Headwind-Call-Check-1.2.0.zip) is the same local build verified in the headless IDE checks. Compare its SHA-256 with the [build report](evidence/check.log.txt) or reproduce it with the instructions below.

The optional editor tool targets IntelliJ Platform build 263 with the bundled JSON plugin. Tested on macOS, Apple silicon, WebStorm 2026.3.2, build WS-263.9005.87. Use Python 3.11 or later and the IDE’s bundled JBR 25 compiler. From the repository root run

```sh
python3 jetbrains/check.py /Applications/WebStorm.app
```

This compiles the Java source for release 21 against the installed IDE, runs the numerical checks and builds `jetbrains/build/Headwind-Call-Check-1.2.0.zip`. Only project-owned classes and resources enter that archive. The IDE libraries stay in the local installation.

In WebStorm go to **Settings → Plugins → gear → Install Plugin from Disk**. Select the ZIP and follow WebStorm’s prompts. This is a locally built, unsigned plugin. Review the source before installation. See [JetBrains’ installation guide](https://www.jetbrains.com/help/webstorm/managing-plugins.html).

## Review a card in the editor

Choose **Export for WebStorm** in the practice exercise, or use a copy of the [sample](../examples/harbour.headwind.json). Keep the `.headwind.json` suffix and open the file as JSON.

| Editor action | Expected result on the supplied card |
| --- | --- |
| Hover the information marker beside `chancePct`. | The tooltip gives the winning ranges, the current cost and the largest extra cost of keeping the recommended site. |
| With the caret on `58`, open context actions with Alt+Enter or Option+Return. | **Test the nearest switch at 40% — call B** updates only the assumption and the call together. The original forecast stays at 58%. |
| With the caret on 40, choose **Restore forecast at 58% — call A**. Replace `chancePct` with `20` and leave `call` unchanged. | The inspection flags the stale A at line 25 and shows both costs. |
| Open context actions on the highlighted A. | **Set call to B (46.42 points)** recalculates from the current file and replaces only the recommendation. |
| Put the caret on `20`. | **Stress-test B at 100% — A saves 5.91 points** shows the largest penalty for sticking with B. |
| Restore the forecast, then put the caret on `58`. | **Stress-test A at 0% — B saves 4.09 points** tests the opposite limit. The forecast and note stay intact. |

Add a single-line `note` of up to 180 UTF-16 code units, save and load the file back into the same exercise. The switch action appears only when the call is consistent and an alternative site wins somewhere from 0 to 100%.

To compare the rehearsal with the original plan after taking notes, put the caret on the changed `chancePct` and choose **Restore forecast**. It uses the file’s `forecastPct`, updates the call if necessary and keeps your notes. It works even when the same site wins at both chances. Fix a stale call first.

Keep the card within 16,384 UTF-8 bytes. Use whole numbers, including for the percentage. Both readers accept exact equivalents such as `5.8e1` and reject fractional edits that round to integers in a browser. Keep each numeric literal within 64 characters. Its exponent and decimal scale must each fit a signed 32-bit integer. Ordinary multilingual text and emoji are welcome. The note must be one line, with no control characters, isolated surrogates or explicit direction overrides.

## What the numbers mean

Each route stores contact and two planning costs in hundredths of a point. `absent` and `present` hold all other factors fixed. Crossing the chosen setup adds 30 points, finding it near the site adds 10 and avoiding it adds zero. Those weights are modelling choices. Cost does not estimate a win rate.

The [Java implementation](src/dev/headwind/RouteScore.java) and the [browser implementation](../web/src/engine/call.ts) each minimize the same integer expression before rounding for display.

```text
cost in points = (absent × (100 − chancePct) + present × chancePct) / 10,000
```

The first listed route wins exact ties. The editor tests the whole percentages from 0 through 100. If two alternative percentages are equally close, it chooses the lower one.

The stress test holds the current site fixed. At each chance its extra cost is the gap between that route and the cheapest available route. Each pairwise cost difference is linear in the chance, so one of the endpoints gives the largest gap across all competitors. Equal endpoint gaps select 0%. The action stays hidden if changing sites could never save points, even when a tie would change the listed winner. The two endpoints are deliberately extreme scenarios. The tool leaves the forecast untouched.

The [inspection](src/dev/headwind/HeadwindCallInspection.java) checks the structure, round counts, route constraints and arithmetic. It cannot verify that an analyst entered authentic observations. The app independently rebuilds and compares all exported evidence on import, including route order. Group size and arrival influence the scores but are not stored separately. Two scenarios with identical card fields are indistinguishable. Return to the same exercise before loading a review. The exchange is limited to fictional practice data. The plugin checks the current file using the IDE’s bundled strict JSON reader and syntax tree. It needs no server, key or event feed.

## Verify the JetBrains integration

From the repository root, with the same WebStorm installation, run

```sh
python3 jetbrains/check.py /Applications/WebStorm.app --verify
```

The [harness](check.py) unpacks the actual release ZIP in a temporary plugin directory, creates separate config, system and log directories, and invokes [WebStorm’s command-line inspector](https://www.jetbrains.com/help/webstorm/command-line-code-inspector.html). It does not install plugins in your regular profile.

- **Independent numerical check.** The [Java test](tests/RouteScoreTest.java) uses a second calculation on 1,000 generated two- and three-site cases across all 101 whole percentages. It also checks nearest switches and exact ties, then verifies each of 2,500 routes against a full sweep of extra costs.
- **Inspection.** Among 29 fixtures, 20 deliberately contain an error. The harness requires the right finding for each and zero Headwind findings on the nine controls. See the [original inspection report](evidence/HeadwindCall.xml), [inspected filenames](evidence/verified.txt) and [build output](evidence/check.log.txt).
- **Editor actions.** A separate [test-only plugin](tests/probe/dev/headwind/test/PreviewTestInspection.java) asks WebStorm for the production quick fix and exercises the [gutter marker](src/dev/headwind/ChanceMarker.java), [switch intention](src/dev/headwind/TestSwitchAction.java), [stress test](src/dev/headwind/StressTestAction.java) and [forecast restoration](src/dev/headwind/RestoreForecastAction.java). It compares each ModCommand edit against the complete expected file, reads the actual tooltip and checks that invalid notes suppress scenario actions. Its [separate XML report](evidence/HeadwindPreviewTest.xml) records ten PASS markers including six full edit previews using inspection messages. The test plugin is excluded from the release ZIP.

The integration checks ran inside WebStorm in headless mode. They exercise the public [inspection](https://plugins.jetbrains.com/docs/intellij/code-inspections.html), [line marker](https://plugins.jetbrains.com/docs/intellij/line-marker-provider.html) and [ModCommand](https://plugins.jetbrains.com/docs/intellij/mod-command.html) APIs. They do not measure screen layout, menu visibility or a human editor session.

## Replaying the evidence offline

Open [webstorm.html](../web/public/webstorm.html) as a downloaded file. The viewer works offline and includes
the native XML reports. It presents recorded checks, with selected lines from each card. To bring a card back,
open the Harbour drill with the original 1:27 clock and select **Load reviewed card**.

After deliberately refreshing the evidence with the IDE harness, run `python jetbrains/replay.py` from the
repository root. To check for drift without rewriting the page, use `python jetbrains/replay.py --check`.
The **Web end-to-end tests** configuration includes the check of all six cards. To run just that test,
use `npm run e2e -- webstorm.spec.ts` from web with Playwright Chromium installed.
