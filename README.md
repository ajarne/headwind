# Headwind

**[Open the app](https://ajarne.github.io/headwind/)** · [How the forecasts held up](#how-the-forecasts-held-up) · [Method](METHOD.md) · [How it was built with JetBrains tools and AI](AI_SHOWCASE.md)

**“Expect Viper’s wall across A Site in 7 of 10 rounds. Go C through C Long. No wall? Go A through A Lobby and A Sewer.”**

That is the first thing Headwind tells a coach about FlyQuest Red on Haven. It turns the official match data of VALORANT and Game
Changers into a forecast for one opponent on one map: what they will set up, where the first fight breaks out, which way in is quiet,
and what to do if they surprise you. Every number was tested on matches it had not seen.

![The forecast for FlyQuest Red on Haven: the expected wall, two calls, all 100 rounds of their tape as a strip, and the map with the risk of a fight, their setups and the planned way in](docs/images/forecast.jpg)

![A round behind the number: four of Cloud9 GC wait at Viper's wall outside A, move, and fall within three seconds](docs/images/round.webp)

*Every number leads back to its rounds. In this one, on July 20, four of Cloud9 GC wait at the wall that FlyQuest Red put up in 84 of 88 rounds
with Viper.*

## Try it in two minutes

1. **[Forecast](https://ajarne.github.io/headwind/#/forecast?map=haven&vs=52324)**. The sentence at the top is what to expect, the two
   cards under it are the call and the switch. Every box in the strip is a round on tape, tap one to watch it. Change the opponent, the
   map, the side or how many go together in the sentence above, and everything follows. Ask *what if they bring Cypher?* further down.
2. **[Utility map](https://ajarne.github.io/headwind/#/utility?map=haven&vs=52324)**. Everything they placed, threw or carried in
   those rounds, at once: traps, cameras, walls, recon, smokes, stalls, flashes, where their **Operator** and
   **Odin** stand, and every kill with the Operator as an arrow. Filter by
   ability, player, match and time in the round. A tap on a place gives the count: *77 of 100 rounds*. The clock plays all rounds on top of
   each other.
3. **[Briefing](https://ajarne.github.io/headwind/#/briefing?map=haven&vs=52324)**. The same in a minute, spoken, with captions and the map
   moving along. It prints on one page for the team room.
4. **Scout yourselves.** Choose Cloud9 or Cloud9 GC as the opponent and see what others can prepare for.

![The Operator on the utility map: 36 of 76 full buys, nearly always with edith, past their own barrier before 1:20 in 22 of 36 rounds, where the holder stood, and an arrow for each of the 21 kills with it](docs/images/operator.jpg)

![The utility map: 565 things FlyQuest Red placed in 100 rounds as dots, heat where a round had one within four metres, and a list with counts for every match](docs/images/utility.jpg)

## How the forecasts held up

Tape overstates. A setup that a team showed in 45%<!--=habits.any.survival.sheet--> of its rounds comes in
32%<!--=habits.any.survival.next--> of the rounds of the next match, because people change their minds, their agents and their opponents.
Headwind learned how much of a habit survives, and says that number. [Track record](https://ajarne.github.io/headwind/#/record) shows
how it did.

| Question | From the tape | Headwind |
| --- | --- | --- |
| How far off is the forecast of a setup on average? 16,477<!--=habits.any.product.n:,.0f--> forecasts, 765<!--=habits.any.product.matches:,.0f--> later matches | 18<!--=habits.any.product.miss.sheet:.0pt--> points | **12<!--=habits.any.product.miss.forecast:.0pt-->** points. Knowing the exact chances would give 10<!--=habits.any.product.miss.luck:.0pt--> |
| How often does “nearly always” happen? | said 90%<!--=habits.any.product.sheet.10.said-->, came in 72%<!--=habits.any.product.sheet.10.happened--> | said 88%<!--=habits.any.product.forecast.10.said-->, came in **91%<!--=habits.any.product.forecast.10.happened-->** |
| What does their attack open with? 13,624<!--=habits.any.attack.n:,.0f--> forecasts | 17<!--=habits.any.attack.miss.sheet:.0pt--> points off | **11<!--=habits.any.attack.miss.forecast:.0pt-->** points off |
| Which of two moments leads to the first fight? | 67%<!--=summary.contact.aucKills--> right with a heatmap of kills | **71%<!--=summary.contact.auc-->** right |
| How likely is a fight on the way to a site? | 47%<!--=summary.routes.usual--> on the usual ways | **26%<!--=summary.routes.promised-->** on the planned ones, 29%<!--=summary.routes.kept--> when priced with later matches |

![What was said and what happened: the tape lies below the line, Headwind on it](docs/images/record.jpg)

A [stricter replay](docs/replay/README.md) froze the maps and all place names early and forecast 198<!--=replay.series:.0f--> later series. The miss
fell from 16.9<!--=replay.tape.maePoints:.1f--> to 11.7<!--=replay.headwind.maePoints:.1f--> points.

**What to be careful about.** Tape older than four months says hardly more than what everybody does, and the app says so. A quiet way in
means less contact, it does not promise a round: we looked for a link between planned routes and wins and found none that holds. A
favourite spot of an Operator rarely survives to the next match, and neither does the way its first duels went, so the utility map shows both as history and not as a forecast.
[METHOD.md](METHOD.md) has all limits, and what did not work.

## Run it

```sh
cd web && npm ci && npm run dev      # http://localhost:5173, needs Node.js 22.12 or later
```

A fresh clone shows a made-up practice league, because GRID's match data may not be put into a repository. With access to the hackathon
data, build the real forecasts:

```sh
python3 -m pip install -e './pipeline[dev]'
export STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter
headwind all                         # about an hour on two cores
cd web && npm run build              # everything a web host needs, in web/dist
```

## How it is built

```mermaid
flowchart LR
  feed["GRID event feeds<br/>856 series, 160 GB"] --> ingest --> tables[("tables")]
  tables --> terrain["terrain<br/>floor, heights, walls<br/>from bullets and footsteps"]
  tables --> tracks["tracks<br/>ten players, twice a second"]
  terrain --> tracks
  tracks --> contact["contact<br/>where the first fight breaks out"]
  tables --> scouting["scouting<br/>what teams repeat"] --> habits["habits<br/>what is left next match"]
  contact --> routes["routes<br/>the quiet way in"]
  habits --> routes
  contact --> record["record<br/>scored on later matches"]
  habits --> record
  routes --> record
  habits --> bundle["bundle<br/>one file per map and opponent"]
  routes --> bundle
  bundle --> app["web app<br/>no server"]
  record --> app
```

There is no map in the data and no artwork of the game in the app. The 3D maps are reconstructed from the telemetry: the floor is where
people walked, a wall is what no bullet ever crossed.

| | |
| --- | --- |
| [`pipeline/`](pipeline/headwind) | Python: streams the feeds, builds the maps, writes the forecasts and scores them |
| [`web/`](web/src) | TypeScript, React, three.js. The planner, the switch and *what if they bring…* run in the browser |
| [`contract/`](contract) | a toy map on which the Python that is scored and the TypeScript that is shown have to agree |
| [`jetbrains/`](jetbrains/README.md) | **Receipts for numbers**, a plugin that checks every number of these documents while they are written |
| [`METHOD.md`](METHOD.md) · [`DATA.md`](DATA.md) · [`AI_SHOWCASE.md`](AI_SHOWCASE.md) | how every number is made · what is read and what is shown · how it was built |

## Checks

```sh
(cd pipeline && ruff check . && pytest)
cd web && npm run lint && npm test && npx playwright install chromium && npm run e2e
```

The pipeline is tested on a made-up league whose habits are known. An audit reads every headline, call and spoken line of the app, for
every opponent, map and side, and checks it against the numbers it was made from. The browser tests use the app with the keyboard, on a
phone, without WebGL and with an accessibility checker. In a JetBrains IDE all of them are [run configurations](.run).

## Limits

* The feed says where a controller stood, not where the smoke landed. Smokes by Omen, Brimstone, Clove and Astra are on the utility map
  where they were cast, and not in the forecast.
* It says that an ability was placed, not whether a wall was up or a trap still stood when the attackers came.
* Pistol rounds, saves and what follows a plant are not covered: too few rounds for each team.
* All matches of 2026 in the data are Game Changers. On VCT Americas and Masters in the summer of 2025 Headwind missed by
  14<!--=otherLeague.setups.miss.forecast:.0pt--> points and the tape by 17<!--=otherLeague.setups.miss.sheet:.0pt-->.

[MIT licence](LICENSE). Headwind is an independent hackathon project. Cloud9, GRID, JetBrains and Riot Games do not endorse it. VALORANT
is a trademark of Riot Games, Inc.
