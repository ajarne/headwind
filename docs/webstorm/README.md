# Reproduce the WebStorm inspection

Headwind used JetBrains WebStorm 2026.3.2, build WS-263.9005.87, on Apple silicon. The inspections ran through the IDE's
command-line launcher against `web/src`. Codex reviewed the findings, edited the source and wrote regression tests.

| Finding from the first inspection | Revision | How to check it |
| --- | --- | --- |
| [CommaExpressionJS](CommaExpressionJS.xml) flagged a comma joining two state updates in the success handler. | [useLoaded.ts](../../web/src/state/useLoaded.ts) now has an explicit early return and two separate updates. Reviewing that hook also exposed a stale result during a team change. The hook now only returns data matching the requested team and map. | [The slow-switch tests](../../web/tests/e2e/drill.spec.ts) pause the next team's response on both Forecast and Briefing. There must be no previous headline, story or print sheet during the wait. |
| [TypeScriptUMDGlobal](TypeScriptUMDGlobal.xml) flagged a reference to the global React namespace in the map's event handler. | [MapView.tsx](../../web/src/map/MapView.tsx) imports the `PointerEvent` type directly from React. | The TypeScript check and the WebStorm inspection cover the updated reference. |

The comma expression was legal JavaScript. WebStorm drew attention to the handler. The timing bug was a separate finding from
reviewing which value the hook returned between requests. The browser test exercises that interval.

## Run the same checks

Use a fresh checkout with the practice league. From the repository root, on a machine with WebStorm installed, set
`WEBSTORM_INSPECT` to the full path of its `bin/inspect.sh` launcher. On a Mac with the standard application location, run

```sh
(cd web && npm ci)
export WEBSTORM_INSPECT="/Applications/WebStorm.app/Contents/bin/inspect.sh"
sh docs/webstorm/inspect.sh
```

[The wrapper](inspect.sh) loads the [Playbook profile](../../.idea/inspectionProfiles/Playbook.xml), scopes the inspection to
`web/src` and uses a fresh temporary output directory. It checks that the report describes both inspections and exits with an
error if either reports a problem. The directory is printed at launch.

[Verified output](verified.txt) contains selected lines from the second run, in order. The launcher reports its version, profile
and files. The two final `Clear` lines come from the wrapper reading WebStorm's XML results. They cover these two inspections.
Other diagnostics are outside this check. The original XML files above preserve WebStorm's project-relative paths and earlier
line numbers.

Run the behaviour checks separately from the repository root.

```sh
cd web
npm run typecheck
npx playwright install chromium
npm run e2e -- tests/e2e/drill.spec.ts
```

The same browser file tests the two-round comparison, saving a call to the briefing, clearing a replay after a pick change and
falling back to captions when the only available speech voice is remote.
