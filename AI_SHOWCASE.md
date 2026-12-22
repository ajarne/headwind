# The editor that asks where a number comes from

Coding agents wrote nearly all of Headwind: a pipeline that reads 160 GB of match data, an app with 3D maps, and a thousand lines of
documents about how well the forecasts did. The mistake they make most easily is not a bug. It is a sentence that was true last week.

This is how the check for such sentences moves into the editor, what JetBrains tools found in the code, and what an agent needs so that one can believe it.

## Every number has a receipt

The documents of this repository quote the [track record](web/public/record.json) more than two hundred times. Every model change moves some of these numbers. So a
number never stands alone. A hidden comment behind it says which field it is and how it is written:

```markdown
the average miss fell from 18<!--=habits.any.product.miss.sheet:.0pt--> to 12<!--=habits.any.product.miss.forecast:.0pt--> points
```

`headwind docs` writes the current values in front of the comments and [a test](pipeline/tests/test_docs.py) compares them. That worked, and still a wrong number got through.
In December an agent found that substitutes on the bench had taken the places of starters on 64 maps. It fixed the reader, rebuilt everything and refreshed all
documents. The README went on saying that the stricter test ends at *11.68<!--by hand--> points<!--by hand-->*. The new result was 11.69. Two sentences had been typed by hand, and a check of receipts
cannot see a number that has none. (They have one now.)

So the check has to live in the editor, and it has to ask. **[Receipts for numbers](jetbrains/README.md)** is a plugin for every JetBrains IDE:

| | |
| --- | --- |
| *The record says 12, not 13.* | An error. Alt+Enter writes the right number. |
| *The record has no number at habits.any.product.mis.* | An error. An agent has made up a field, or renamed one. |
| *Where does 44%<!--by hand--> come from?* | A warning. Alt+Enter offers the fields that would be written like this, those that fit the sentence first. |
| ✓ | Receipts fold to a tick, so the source reads like the page. |

**An agent should see the same problems as a person.** The IDEs offer the problems of a file through their MCP server. The [guidelines](AGENTS.md) tell an agent that is connected to ask for them
after every change of a document and to leave none. Then *the record says 12, not 13* reaches the agent before anybody reviews anything.

The plugin is Java, the numbers are written by Python, and both have to agree on every tie and every thousands separator. The part that does the writing uses no class of the
IDE, so [its test](jetbrains/tests/dev/headwind/receipts/ReceiptsTest.java) runs without one and goes over all numbers of these documents, and over the three hundred of our entry for
League of Legends, which uses the same receipts. [One command](jetbrains/build.py) builds the plugin with the compiler and the libraries of an installed IDE, without a download. JetBrains’ own
[plugin verifier](https://github.com/JetBrains/intellij-plugin-verifier) calls the result [compatible](jetbrains/evidence/compatible.md) with IntelliJ IDEA and PyCharm 2026.2.4 and 2026.3.2, without any use of deprecated or internal API.

**What happens when an agent edits the wrong number?** On December 22, Codex ran the plugin inside WebStorm 2026.3.2 in command-line inspection mode. It [caught all seven planted mistakes](jetbrains/evidence/verified.txt). Then we copied the actual documents of both scouting tools into a temporary project. We changed the raw error in Headwind and the opening-ban result in First Clear, leaving each source reference intact. WebStorm [flagged exactly the two edits](jetbrains/evidence/review.txt) and left the originals clear. [Repeat the check](jetbrains/README.md#check-both-projects). The run exercised IDE inspections. Interactive quick fixes and the agent connection remain untested.

WebStorm also [flagged two comma expressions](docs/webstorm/utility-before.xml) in the new utility map. We separated the playback and seek actions from the state change that dismisses the initial overview. The shared inspection profile now clears both handlers.

## The plugin we threw away

It was our second one. The first, *Call Check*, opened a practice card in WebStorm, recalculated the route and flagged a call that no longer fitted its assumptions. It worked. WebStorm
2026.3.2 found all 20 planted faults and cleared all nine controls ([step through it](https://ajarne.github.io/headwind/webstorm.html), [reports](https://github.com/ajarne/headwind/tree/af4f9a751125fc79a19fd93390e4a016a596c65a/jetbrains/evidence)). Then we asked who would use it. A coach does not edit JSON in an IDE.

What a coach needs from that idea is one sentence, and it is on the first screen now: *No wall? Go A through A Lobby and A Sewer.* [The calculation](web/src/engine/decide.ts) takes every likely setup once
as certain and once as missing and says which one would change the call. What we kept from the plugin is the way to test one: plant mistakes, and demand exactly those.

## What WebStorm found in our own code

WebStorm’s command-line inspections ran over the app. One of them [flagged a comma](docs/webstorm/CommaExpressionJS.xml): two updates squeezed into one expression in the function that receives a forecast. The comma was
legal. Reading the function to remove it showed something else. When a coach changed the opponent on a slow connection, the old forecast stayed on screen under the new name. Every number was
right, for the wrong team.

The [loading hook](web/src/state/useLoaded.ts) now returns a result only if it belongs to what was asked, and [browser tests](web/tests/e2e/drill.spec.ts) hold back the answer to look at the moment in between.
[All reports and the script that repeats them](docs/webstorm/README.md) are in the repository.

## What an agent needs so that one can believe it

**An exam it cannot study for.** `headwind trial` compares ideas on older matches, `headwind record` scores the winner on later ones. An agent that looks at the exam after every change learns the exam.
Two ideas about players who had left a team won the trial and were praised in the documents. On the exam they added nothing. They are gone, and [the method](METHOD.md#9-what-did-not-work) says so.

**A league whose truth is known.** [`practice.py`](pipeline/headwind/practice.py) invents six teams that repeat their setups exactly as often as we say. The whole pipeline runs on it in a test, and fails if it finds anything else.
Everybody who clones the repository can work on it without the licensed data.

**Somebody who reads every sentence.** The app writes its own headlines, and a wrong word is as bad as a wrong number. [An audit](web/tests/audit/check.ts) takes every opponent, map, side and horizon, reads every headline, call and
spoken line, and checks it against the numbers behind it, with a calculation of its own. It runs a quarter of an hour on the real forecasts. It exists because reviews had found a route praised as the
quietest beside a quieter one, and a number above the tape without a reason.

**A second implementation.** The planner exists in Python, where it is scored, and in TypeScript, where it is used. They meet on [a toy map](contract) and have to agree on every step.

## Who did what

Claude Code built the pipeline, the app and the validation. Codex reviewed them, ran the WebStorm inspections and wrote the first plugin. Claude Code then rebuilt the first screen, added the utility map and
wrote the second plugin. A person set the goal and the rules, and is responsible for what stands here.

[Method and limits](METHOD.md) · [The plugin](jetbrains/README.md) · [Guidelines for agents](AGENTS.md)
