# Method

How every number in Headwind is made, how it is checked, and what did not work. Figures with a hidden source comment are written
by `headwind docs` from [`web/public/record.json`](web/public/record.json), and a test fails when one is out of date.

## The question

A coach does not need to know what a team did, but what it will do on Saturday. These are different questions, because

* tape is **short**: eight matches on a map are about a hundred rounds of defence,
* what stands out on it stands out **partly by luck**, and luck does not travel to the next match,
* teams **change**: their agents, their five, their ideas, and the opponents they prepare for.

Headwind shows the share of rounds with a setup alongside an estimate for the next match. The track record measures how well
those estimates travelled to later matches.

## 1. Data

856<!--=data.series:.0f--> VALORANT series of 2025 and 2026 from the hackathon's GRID repository: 42,589<!--=data.rounds:,.0f--> rounds on
thirteen maps. Twelve of them are used; the thirteenth, Summit, has 65 rounds. The event feeds are about 160 GB of JSON; `ingest.py`
streams them once and keeps compact tables.

* **Roll-backs.** An event type with `!` undoes an earlier event. Records are switched off by correlation id, so a round that was
  replayed counts once.
* **Positions.** There is no position stream, but every in-game event carries the position of all ten players. Together they sample
  a round every second or two, with gaps of up to a few seconds. `tracks.py` resamples them to half seconds. Between two samples a player moves in a straight line if
  that stays on the floor and along the shortest walk otherwise, so nobody is led through a wall.
* **Utility.** Casts come with the place and the aim of the caster. Traps, cameras and grenades that are put down at the crosshair
  are placed where the aim ray meets a wall or the floor, at most 12 m away. Where a thrown dart or flash lands is not in the feed;
  those are named after the place they come from.
* **The morning of a match.** Both halves of a map, and all that is known about a team, are dated by the first round of the match. A
  forecast for the second half must not know the first one.

## 2. Maps without a map

No file in the data describes the maps, and we use none of Riot's artwork.

* **Floor**: every half-metre cell where living players were, 22 million positions in all.
* **Height**: the altitude of ability casts, spread over the floor.
* **Walls**: a computed tomography. Every hit is a ray that got through from one player to another, and pairs of opponents who stood
  still for seconds without a shot are weak evidence that something stood between them. A few sweeps of the algebraic reconstruction
  used in scanners turn both into an opacity per cell.
* **The barrier**: the edge of where defenders ever stood before it dropped.

Refitted on the first 70% of matches, the scan calls 97.4%<!--=summary.sight.open:.1%--> of 251,104<!--=summary.sight.hits:,.0f--> later
hits an open line. Reading walls off the floor plan alone explains 63%<!--=summary.sight.floorOnly-->, because people shoot over boxes
and through windows.

Place names come from the community API valorant-api.com, the only outside data. A place is everything that one reaches from its name
first on foot. A bomb site is where the spike gets planted, whatever the closest label says.

## 3. The storm map: contact

*Chance that the round's first fight starts on you, or on a teammate beside you, within five seconds of standing here at this time.*

"Beside you" is at most 8 m away and in sight. Counting only the player who is shot first would make every lane that teams enter
together look five times safer than it is.

6,000 square metres times 200 half seconds are far more cells than fights, so the estimate is built like a climate map, from coarse
to fine: round clock, zone, zone at that time, spot in the zone, spot in that phase of the round. Each level says only how far it
departs from the one above, and only as far as its own evidence carries (a Gamma prior worth a fixed number of fights). High numbers
need 30 fights in the neighbourhood, or the forecast stops at 30%.

**People together.** A group of five is easier to run into than one player alone, above all in places that are quiet for others. One
curve per group size, learned on the tuning matches, turns the risk of the field into theirs. Fives are rare: they make up two
percent of the time attackers spend before the first fight, and the app prints numbers with little behind them in pale ink.

| Together | one | two | three | four | five |
| --- | --- | --- | --- | --- | --- |
| said | 4.9%<!--=contact.company.0.said:.1%--> | 7.9%<!--=contact.company.1.said:.1%--> | 11.3%<!--=contact.company.2.said:.1%--> | 13.6%<!--=contact.company.3.said:.1%--> | 15.7%<!--=contact.company.4.said:.1%--> |
| happened | 4.9%<!--=contact.company.0.happened:.1%--> | 8.0%<!--=contact.company.1.happened:.1%--> | 11.4%<!--=contact.company.2.happened:.1%--> | 13.9%<!--=contact.company.3.happened:.1%--> | 14.8%<!--=contact.company.4.happened:.1%--> |

**How good is it?** Take a moment that led to a fight and one that did not: the forecast rates the right one as rougher
71%<!--=summary.contact.auc--> of the time. Most of that is knowing the place. The same map without a clock gets
70%<!--=summary.contact.aucPlace-->, a heatmap of kills 67%<!--=summary.contact.aucKills-->, the clock alone
54%<!--=summary.contact.aucClock-->. On average over the maps it keeps its word from calm to rough. On a single map the rough places,
those from 20% up, can be 20%<!--=contact.worstMap--> off.

**What it is not.** It says nothing about who wins the fight. Where contact is rarest, attackers get the first kill in
46%<!--=contact.duels.0.won--> of equal full buys, in the roughest places in 43%<!--=contact.duels.3.won-->.

And it is the same against every opponent. We looked for teams that fight in particular places: what their own tape adds to the map
is too small to see in the next match.

## 4. What teams repeat

Everything a team repeats has the same shape (`scouting.Tape`): for every match, in how many rounds was something true, out of how
many in which it could have been?

| Kind | Fact | Counted |
| --- | --- | --- |
| Agents | they bring Viper | per match |
| Setups | Viper's Toxic Screen from B Site | defence, until 30 s after the barrier drops, matches with the agent |
| Openings | Sova's Owl Drone from A Garden | attack, first 10 s, matches with the agent |
| Operator | somebody holds one | full buys in defence |
| Posts | the Operator is in C Site at 5 to 12 s | by time window |
| Early positions | somebody is in A Lobby at 5 to 10 s | attack |
| Sites, tempo | the attack goes A; shots within 15 s | attack |

A setup is an ability in a place. Placements vote on the name of their place with everything of their kind within two or three metres,
so a favourite corner on the border of two places does not count as two half-hearted habits. Only the last placements before the
barrier drops count, because players move their traps around while they wait. A wall is named after what it runs across. Viper's cloud
is lobbed over roofs, so only its part of the map is known. Smokes that are placed on a map screen (Omen, Brimstone, Clove, Astra) are
left out: the feed says where the caster stood, and that tells nobody anything.

"Normal" is the share among other teams' rounds with the same agent in the 120 days before, steadied by 30 rounds' worth of the
long-run share, because patches change what is common.

### How the two rounds are chosen

**Compare two rounds** offers setups seen on the team's tape with a forecast of at least 5%. The
[selector](web/src/engine/drill.ts) considers only rounds with the agent on the same side of the same map. It finds the newest
match with both an example and an exception, then pairs its latest example with the exception closest in round number.
If the two cases only occur in different matches, it takes the latest of each and labels the difference. A setup needs both
cases to appear in the menu. [Reversing every win and loss](web/tests/unit/drill.test.ts) leaves the pairing unchanged.

Both clips run through the first 30 seconds. Crosshairs mark the usual spot. Squares mark recorded uses of this ability up to
that time, including uses elsewhere. A player can skip the usual spot and still cast the same ability. The two clips help a
coach practise how to respond. They contribute no extra weight to the forecast.

## 5. What is left next match

For every habit and every match on the calendar we wrote down what was on tape that morning and what the match then brought
(`Tape.samples`). Of what stands out on tape, this much was left a match later, measured from normal:

| | left | | left |
| --- | --- | --- | --- |
| Viper's Toxic Screen | 81%<!--=habits.any.byAbility.toxic-screen.survives--> | What an attack opens with | 54%<!--=habits.opening.survival.survives--> |
| Viper's Poison Cloud | 79%<!--=habits.any.byAbility.poison-cloud.survives--> | Trapwire | 51%<!--=habits.any.byAbility.trapwire.survives--> |
| Trademark | 70%<!--=habits.any.byAbility.trademark.survives--> | An Operator in hand | 45%<!--=habits.operator.survival.survives--> |
| Nanoswarm | 62%<!--=habits.any.byAbility.nanoswarm.survives--> | Early positions | 33%<!--=habits.early.survival.survives--> |
| Agents they bring | 60%<!--=habits.agent.survival.survives--> | A favourite site | 22%<!--=habits.site.survival.survives--> |
| Alarmbot | 57%<!--=habits.any.byAbility.alarmbot.survives--> | Shots within 15 s | 17%<!--=habits.tempo.survival.survives--> |
| Recon Bolt | 55%<!--=habits.any.byAbility.recon-bolt.survives--> | The Operator's post | 9%<!--=habits.post.survival.survives--> |

Tape goes stale, too. A week after a team's last match on a map 75%<!--=habits.any.byAge.0.survives--> of a setup habit is left, after one
to three weeks 58%<!--=habits.any.byAge.1.survives-->, after two to five months 29%<!--=habits.any.byAge.3.survives-->, later
15%<!--=habits.any.byAge.4.survives-->.

The forecast (`habits.Forecaster`) first pulls the share towards normal, letting newer matches count more. The fit finds that evidence
halves with every match: the last one weighs about as much as all earlier ones together. A small logistic model then corrects what is
left, using the share, the normal, in how many matches it appeared, the last match, the number of rounds and the age of the tape. Age
counts up to 120 days. Beyond that there are too few pairs of matches to learn from, tape predicts no better than what everybody does,
and the app says so. For kinds whose tape says next to nothing (sites, tempo, posts, early positions, the Operator) the pull towards
normal is all there is.

**Setups belong to a player in a team.** When the player who did it most has the agent again, 66%<!--=habits.setup.byHand.same.survives-->
of a setup that stands out on tape is left a match later. With somebody else on the agent it is
25%<!--=habits.setup.byHand.other.survives--> (95% range 20%<!--=habits.setup.byHand.other.low--> to
30%<!--=habits.setup.byHand.other.high-->). And when a player takes the agent to a new team, 37%<!--=habits.setup.byHand.moved.survives-->
goes along (26%<!--=habits.setup.byHand.moved.low--> to 49%<!--=habits.setup.byHand.moved.high-->). For what an attack opens with it is
63%<!--=habits.opening.byHand.same.survives-->, 23%<!--=habits.opening.byHand.other.survives--> and
20%<!--=habits.opening.byHand.moved.survives-->. Before a match nobody outside the team knows who will play what, so the forecast is an
average over all cases. Where the player has been seen with another team since, the app says so next to the setup and gives the first two
numbers, and it warns when two or more of their last five have moved on.

**Before the picks are known** the app shows P(agent) times P(setup if they bring the agent). On
16,476<!--=habits.any.product.n:,.0f--> forecasts in 765<!--=habits.any.product.matches:,.0f--> later matches:

| said | 8%<!--=habits.any.product.forecast.1.said--> | 17%<!--=habits.any.product.forecast.3.said--> | 25%<!--=habits.any.product.forecast.4.said--> | 35%<!--=habits.any.product.forecast.5.said--> | 44%<!--=habits.any.product.forecast.6.said--> | 55%<!--=habits.any.product.forecast.7.said--> | 65%<!--=habits.any.product.forecast.8.said--> | 75%<!--=habits.any.product.forecast.9.said--> | 88%<!--=habits.any.product.forecast.10.said--> |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| happened | 8%<!--=habits.any.product.forecast.1.happened--> | 18%<!--=habits.any.product.forecast.3.happened--> | 25%<!--=habits.any.product.forecast.4.happened--> | 35%<!--=habits.any.product.forecast.5.happened--> | 44%<!--=habits.any.product.forecast.6.happened--> | 52%<!--=habits.any.product.forecast.7.happened--> | 65%<!--=habits.any.product.forecast.8.happened--> | 75%<!--=habits.any.product.forecast.9.happened--> | 91%<!--=habits.any.product.forecast.10.happened--> |
| plain tape, when it says about the same | 7%<!--=habits.any.product.sheet.1.happened--> | 13%<!--=habits.any.product.sheet.3.happened--> | 18%<!--=habits.any.product.sheet.4.happened--> | 24%<!--=habits.any.product.sheet.5.happened--> | 31%<!--=habits.any.product.sheet.6.happened--> | 37%<!--=habits.any.product.sheet.7.happened--> | 51%<!--=habits.any.product.sheet.8.happened--> | 59%<!--=habits.any.product.sheet.9.happened--> | 72%<!--=habits.any.product.sheet.10.happened--> |

In a single match every number is off, even if all chances are exactly right: the agent may stay at home, and a setup that comes in
half of all rounds may come in three of twelve. How far off are we? Average over the same forecasts, in points:

| | the tape | the tape less a fifth | Headwind | with exactly the right chances |
| --- | --- | --- | --- | --- |
| what they set up | 17.8<!--=habits.any.product.miss.sheet:.1pt--> | 16.7<!--=habits.any.product.miss.rule:.1pt--> | 12.2<!--=habits.any.product.miss.forecast:.1pt--> | 9.8<!--=habits.any.product.miss.luck:.1pt--> |
| what their attack opens with | 17.0<!--=habits.any.attack.miss.sheet:.1pt--> | 15.9<!--=habits.any.attack.miss.rule:.1pt--> | 11.1<!--=habits.any.attack.miss.forecast:.1pt--> | 9.3<!--=habits.any.attack.miss.luck:.1pt--> |

Most of the gain comes from the matches in which the agent stayed at home. There the tape is off by
18.9<!--=habits.any.product.miss.stayed.sheet:.1pt--> points and Headwind by 7.4<!--=habits.any.product.miss.stayed.forecast:.1pt-->.
When the agent came it is 17.1<!--=habits.any.product.miss.came.sheet:.1pt--> against
15.4<!--=habits.any.product.miss.came.forecast:.1pt-->.

The headline selects up to two likely setups, favouring different places and habits that stand out from other teams. The detail
compares tape with other teams in rounds with that agent. A hypothetical pick takes priority where it leads to a likely setup.
For an agent missing from the tape, the app uses other teams' rates. The tape covers up to eight matches on the map.

In a row of the list, the forecast, the tape and the other teams all count the setup across all rounds.
Once somebody asks “what if they bring Viper?”, the agent is taken for granted, and all three count rounds with Viper.
The headline gives one number, the chance over all rounds, where the agent is at least 80% likely. Where the agent may well stay at
home it gives two ("If they bring Viper (26% likely), expect the wall in 98% of rounds"), because "in 26% of rounds" would be true of
no match. For picks and setups, values that would round to 100% read 99% in a list and “nearly every round” in a headline.
The highest class on the track record is about 90%. Actual counts keep their 100%.

For a gap of more than two points from their tape with the agent, the headline says which way the number moved. It names a
reason where one can be checked. “Viper is 89% likely to come” appears if the agent may stay at home and that takes more than a
point off. “Habits fade” means the forecast with the agent is more than a point below the tape with the agent. Where only one of two
fades, the sentence says which (“the second habit fades”). “Lately they have done it more” means their newest match with
the agent had more of it than the tape as a whole. “Other teams do it more” compares the same agent across teams.

The [language audit](web/tests/audit/check.ts) checks each opponent, map and side with tape. At each of three horizons it checks
the headline and the spoken setup lines with no picks and with each single agent pick. It checks the numbers, agents and reasons
against the setup rows, asking for an explanation for gaps of at least ten points. For route verdicts it checks every arrival
offered by any site, including the default, with groups of one to five. It does this for the three horizons with no picks and
up to two single picks at the first horizon. It compares the verdict with the contact rates, setup counts and costs. It runs on
the functions that generate the words. Multiple picks, the rest of the page and the rest of the spoken report are outside that audit.
`npm test` uses the practice league. `npm run audit` requires the licensed forecasts for a full local run.
The audit prints counts. Failures write private diagnostics in a temporary directory. Set `HEADWIND_AUDIT_TEXT=1` to include
the headlines and distinct verdicts there. Keep that file local and delete it after review.

**Further ahead.** For a month or three months ahead, the model uses a longer gap. We keep each agent rate and each setup rate
given the agent between the preceding forecast and the rate for other teams. These are separate bounds. Their product can move
either way, as can an estimate updated after a hypothetical pick. The model has seen few cases that far out. On the practice league it let
habits grow by being left alone, and on the real league it moved 7% of setup forecasts and a quarter of agent forecasts up to three
and nine points away from what others do. Nothing on the track record supports that, so it is cut back
([`reports.toward`](pipeline/headwind/reports.py)).

**What if they bring Cypher?** Both teams pick at the same time, so nobody can react to a line-up on the day. But one can prepare for
the likely ones. Every way to fill the five places is weighed (`reports.once_locked`): by the odds of its agents, and by how often
other teams bring each pair of them together, because two controllers of the same kind rarely meet. Two stories compete. In the first
one, which starts with nine tenths of the weight, the team brings what it has shown. In the second it brings something new, and then
the rates of all other teams count. Each agent says which story it is, so a surprise makes the whole tape count less. A twentieth of
the forecast from before always stays in the mix: without it the update was too sure of itself.

To check this we told Headwind one to four of the five agents a team really brought, drawn at random, and asked for the others. The
penalty for wrong guesses (log loss), next to a forecast that ignores what is known and one that only counts how many places are left:

| Agents known | one | two | three | four |
| --- | --- | --- | --- | --- |
| forecast from before | 0.348<!--=habits.agent.update.locked.0.plain:.3f--> | 0.361<!--=habits.agent.update.locked.1.plain:.3f--> | 0.387<!--=habits.agent.update.locked.2.plain:.3f--> | 0.427<!--=habits.agent.update.locked.3.plain:.3f--> |
| places counted | 0.342<!--=habits.agent.update.locked.0.seats:.3f--> | 0.315<!--=habits.agent.update.locked.1.seats:.3f--> | 0.284<!--=habits.agent.update.locked.2.seats:.3f--> | 0.216<!--=habits.agent.update.locked.3.seats:.3f--> |
| Headwind | 0.320<!--=habits.agent.update.locked.0.updated:.3f--> | 0.283<!--=habits.agent.update.locked.1.updated:.3f--> | 0.248<!--=habits.agent.update.locked.2.updated:.3f--> | 0.181<!--=habits.agent.update.locked.3.updated:.3f--> |

Those it gives 90%<!--=habits.agent.update.reliability.5.said--> come in 87%<!--=habits.agent.update.reliability.5.happened-->.

## 6. The quiet way in

A dynamic program over place and time (`routes.py`, `web/src/engine/planner.ts`). A state is a square metre and a half second, a step is
anything within 2.7 m on foot, waiting included, and its price is the risk of contact there and then. A step must lead closer to the
site or further from the spawn, so nobody is sent back, and ten metres of detour have to save one point of risk.
One sweep gives the best way for every arrival time at once. What the opponent is likely to set up on the way is added to the price with
the chance that it is there. Between sites the app compares contact and setups together. A setup in the way counts as much as thirty
points of contact times its chance, one around the site as ten. These weights are coaching judgements. Where another
site is quieter or less guarded and less than five points behind, the app calls it a close call. The five points are a judgement as
well. The comparison counts setups with at least a 25% chance and counts a setup crossed on the way only once. The on-screen
breakdown shows the round clock at arrival, contact and both setup costs. The lowest total before rounding determines the
suggestion. These points rank the routes and can add up to more than a hundred.

### Test the call

The main forecast can compare different arrival times. For this exercise, the [browser](web/src/engine/call.ts) takes the
whole seconds reachable at **every** site and starts with the fastest shared arrival. It then holds one path per site fixed.
Moving the slider changes only the assumed rate of one setup. Other setups keep their forecast rates and the usual 25%
cutoff. The selected setup counts all the way down to zero, so the cutoff cannot create a sudden switch.

For each path, round the cost without that setup to hundredths of a point. Call it `absent`. For `present`, add 3,000
hundredths if the path crosses the setup, 1,000 if the setup is only near the site, or zero otherwise. For each whole
percentage `p` from 0 to 100, compare `absent × (100 − p) + present × p`. The first site listed wins an exact tie.
Divide by 10,000 to display points. The exercise suggests rehearsing both routes when the gap is under two points.

On the [fictional Harbour card](examples/harbour.headwind.json), two attackers reach either site at 1:27. A costs
48.51 points. B costs 44.42 plus 10 times the assumed probability of the nearby wire. At 40% that gives 48.42,
at 41% it gives 48.52 and at the forecast 58% it gives 50.22. The switch depends on the paths and the chosen weights.
It says nothing about the odds of winning. The [WebStorm plugin](jetbrains/README.md) recomputes these comparisons from
the card. The browser independently checks its contents against the current practice routes on import.

### What if the call is wrong?

For the current call, subtract the cheapest route cost at each candidate setup rate from the cost of keeping that call. The largest difference is its maximum regret. Each pairwise difference is affine, so the largest difference across all competitors occurs at 0% or 100%. The [browser](web/src/engine/call.ts) and [WebStorm](jetbrains/src/dev/headwind/RouteScore.java) choose 0% on an equal maximum and suppress the stress action at zero cost. The nearest switch answers a separate question and can be an exact tie. For the pre-round briefing we enumerate all 101 whole rates. This includes a middle site even if it never wins at either endpoint. Choose a route before the round. The assumed rate is a planning input.

### A later target time

The [timing check](web/src/engine/flex.ts) searches up to five later whole seconds. A fixed later site must lead at that time and beat every original site by at least one full cost point. Check the selected setup absent and certain, first with the other rates fixed, then with one additional setup rated at least 25% set to each extreme. Pairwise costs are affine in the selected rate, so those checks cover all its intermediate values. The one-point threshold and five-second cap are coaching choices.

Previously a failure on the strongest apparent delay ended the search. Now each target competes on its weakest saving across the panel. Prefer the earlier time on a tie. A candidate’s original margin bounds its possible minimum, so the search can skip a candidate once the best minimum exceeds that bound.

**Overlapping setups.** With at least two other eligible setups, also test every combination of absence and certainty. For a fixed walk, round contact to hundredths and add the integer utility weights. To minimise a rival’s cost minus the proposed site’s cost, turn on each setup whose weight is smaller for the rival. Leave the others out. This finds a worst case for each rival in linear time in the number of setups. Check every original route for savings and every later rival for leadership, including tie order. The [implementation](web/src/engine/joint.ts) gives a concrete failing combination. This separate calculation starts with rounded contact. Under the original panel we round each total after weighting, so either check can be more conservative by a hundredth.

If the proposed target fails the overlap check, repeat both checks at the remaining targets. Rank acceptable alternatives by the minimum across both tests, preferring less delay. **Try** indicates that a fixed later site passed the applicable tests. **Keep** indicates no qualifying alternative. A rejected route stays available for inspection. These extremes can include impossible lineups. They describe sensitivity on existing paths under the chosen costs. They do not model joint probabilities, weaker setups, arrival costs from rotations, or time to plant. A path may arrive early and wait.

The planner caches legal steps separately for each site in source order. The order matters for ties.
A graph adds two arrays of neighbor indices and costs plus row offsets. Indices and backpointers fit in
16 bits because both coordinates occupy one byte each. A double-precision charge is shared by half-steps
on the same second. The running cost still uses the original single-precision comparison and storage.

### Checking the contact estimate

The contact component estimates the chance of a fight along the path *if the first fight does not start elsewhere*.
Summing exposure over a full walk gives a higher figure than a team experiences on average.

Planned on earlier matches, the walks promise 26%<!--=summary.routes.promised--> for usual company, about two together. The ways teams
really took to the same sites add up to 47%<!--=summary.routes.usual-->. For five together it is
44%<!--=summary.routes.five.promised--> instead of 66%<!--=summary.routes.five.usual-->. We checked the promise in two ways:

* **Priced again** with the risk measured in later matches only: 29%<!--=summary.routes.kept-->, and
  48%<!--=summary.routes.five.kept--> for five. This test leans towards the pessimistic side, because thin later data is pulled towards
  the average of each zone.
* **People.** Attackers in later matches who came by a planned walk at the planned time should have been found
  3,636<!--=passersBy.expected:,.0f--> times. They were found 3,736<!--=passersBy.found:,.0f--> times. By group size the test is less
  exact: two together were found 904<!--=passersBy.bySize.1.found:,.0f--> times instead of
  830<!--=passersBy.bySize.1.expected:,.0f-->, four together 799<!--=passersBy.bySize.3.found:,.0f--> times instead of
  881<!--=passersBy.bySize.3.expected:,.0f-->. Both are within what chance alone can do, if only just.

On Lotus some ways lead through doors that turn when somebody opens them, and everybody hears it. The directions say "loud" there. The
risk gets no extra charge, because the rounds we learned from are rounds in which people opened them. In later matches
944<!--=doors.a.attackers:,.0f--> attackers stepped into A Door in 435<!--=doors.a.rounds:.0f--> rounds, and the first fight found
336<!--=doors.a.found:,.0f--> of them on the rest of their way. Counted as the storm map counts, in half-seconds spent within five
seconds of being found, that is 2,874<!--=doors.a.happened:,.0f--> where the map expected 2,857<!--=doors.a.said:,.0f-->. For C Door it
is 2,303<!--=doors.c.happened:,.0f--> against 2,463<!--=doors.c.said:,.0f-->. Right behind A Door, in A Tree alone, it is
586<!--=doors.aTree.happened:,.0f--> against 457<!--=doors.aTree.said:,.0f-->: possibly more than the map says, but drawing the matches
again gives anything from 0.93<!--=doors.aTree.range.0:.2f--> to 1.71<!--=doors.aTree.range.1:.2f--> times, so the data cannot tell.

Copying the calmest walk anybody took on the earlier tape does even a little better (27%<!--=summary.routes.copied-->). What the planner
adds is an answer for every arrival time, and a way around this opponent's setups.

## 7. Where to listen

`stations.py` strings a line from wall to wall through every spot where defenders stand before the barrier drops, keeps it if its middle
is such a spot, too, and counts how many attacks cross it before the first fight and before the plant. It has to warn three seconds
before they reach a site. The best line per map, picked on earlier matches, notices 16%<!--=wires.best--> of later attacks.

Where teams really string their Trapwires it is about 6%<!--=wires.real-->. This rests on a guess. The feed says where Cypher stood and
looked, not where the wire went; we follow the aim to the first wall and go straight across. That gives a line for
10,534<!--=wires.guess.drawn:,.0f--> of the 21,090<!--=wires.guess.placed:,.0f--> wires that defenders placed before the barrier dropped.
The feed also says whom a wire hurt. In rounds in which every wire of that Cypher got a line, 98<!--=wires.guess.near:.0f--> of
183<!--=wires.guess.victims:.0f--> victims stood within two metres of one; of all 599<!--=wires.guess.victimsAll:.0f--> victims it is
153<!--=wires.guess.nearAll:.0f-->. So about half of the lines we draw are where a wire really was. Many wires have another job
anyway: they guard a site while its defender looks elsewhere.

The catch rate belongs to the map. Over 59<!--=wires.lines:.0f--> lines the later rate was 1.2<!--=wires.gap:.1pt--> points off the
earlier one on average, at worst 4.4<!--=wires.worstGap:.1pt-->. A team's own rate says nothing beyond that, so the app mixes it with
160 rounds of everybody else.

## 8. How the checks work

* **Contact, routes, walls, wires**: learned on the first 70% of each map's rounds in order of time, cut between matches, scored on the
  rest. Kernel widths, priors and group curves were chosen before on the first half of the calendar for fitting and the next 20% for
  choosing.
* **Habits and agents**: learned on the first half of the calendar, scored on the second. What goes into the model was chosen inside
  the first half.
* **`headwind trial`** does the choosing and never looks at the matches of the track record. An idea is kept if it wins there.
* **The map itself** is drawn once, from all matches: floor, heights, names and where the spike gets planted. Only the walls are
  refitted on earlier matches for the test in section 2. A floor plan is not a forecast, but it is not blind either.
* **Intervals** come from drawing whole matches again and again, because what happens in one match stands or falls together.
* **Another league.** All 309 series of 2026 in the data are Game Changers. So we also learned from everything before June 2025 and
  scored the matches of VCT Americas and Masters Toronto in that summer. Setups: 2,666<!--=otherLeague.setups.n:,.0f--> forecasts in
  130<!--=otherLeague.setups.matches:.0f--> matches, off by 13.6<!--=otherLeague.setups.miss.forecast:.1pt--> points in a single match, the tape by
  16.5<!--=otherLeague.setups.miss.sheet:.1pt-->. But Headwind was too low there. Setups came 10%<!--=otherLeague.setups.more--> more often
  than it said, in 11<!--=otherLeague.setups.low:.0f--> of 11<!--=otherLeague.setups.classes:.0f--> classes: those given
  44%<!--=otherLeague.setups.forecast.6.said--> came in 46%<!--=otherLeague.setups.forecast.6.happened-->, those given
  75%<!--=otherLeague.setups.forecast.9.said--> in 86%<!--=otherLeague.setups.forecast.9.happened-->, those given
  91%<!--=otherLeague.setups.forecast.10.said--> in 96%<!--=otherLeague.setups.forecast.10.happened-->. And in the
  41<!--=otherLeague.masters.matches:.0f--> matches of Masters Toronto alone, 629<!--=otherLeague.masters.n:,.0f--> forecasts, Headwind was off
  by 15.3<!--=otherLeague.masters.miss.forecast:.1pt--> points and the plain tape by 14.7<!--=otherLeague.masters.miss.sheet:.1pt-->: no
  better. A tournament of two weeks leaves little to forecast. The tape was 4<!--=otherLeague.masters.age:.0f--> days old at the median,
  against 32<!--=habits.any.product.age:.0f--> in the main test, and the agent came in 97%<!--=otherLeague.masters.came--> of the cases,
  against 61%<!--=habits.any.product.came-->. Nothing had time to fade, and Headwind, which has learned that habits fade, was too
  careful. First fights: 49,944<!--=otherLeague.contact.said:,.0f--> expected,
  46,511<!--=otherLeague.contact.happened:,.0f--> counted (in player half-seconds). Attackers on planned walks:
  781<!--=otherLeague.routes.said:,.0f--> expected to be found, 804<!--=otherLeague.routes.happened:,.0f--> were.
* **A league with known truth.** `practice.py` invents six teams on an invented map, with setups they repeat exactly as often as we say.
  A test runs the whole pipeline on it and fails if the forecasts miss the truth.

## 9. What did not work

* **Win chances.** We replayed planned executes against old rounds and scored them by what they ran into. The score could not tell won
  rounds from lost ones (no better than a coin), so the app has none.
* **Opponent-specific danger zones.** A team's own fights, by place and time, did not improve the forecast for its next match.
* **Where an Operator stands.** 9%<!--=habits.post.survival.survives--> of a favourite post survives. The sight lines on the map pool
  all teams. The early positions table lets a coach see the pull towards other teams. On a defensive full buy with an Operator,
  the holder's most frequent zone from five to twelve seconds counts as their post, given at least three half-second observations.
  The table shows up to three posts observed on tape. Each post has a separate estimate.
* **Weighting recent rounds more on the storm map.** Maps change less than teams do; all weightings we tried were worse than none.
* **A promise for smokes.** We had one ("this smoke turns 29% into 17%"), then only the share of sight lines a smoke hides, then neither.
  The feed does not say where smokes land, so nothing could check it.
* **Forecasts for half a year ahead.** We offered them until the test showed that they were no better than what everybody does.
* **Asking whether a player has left.** Two clues about the player behind an agent, missing from the team's latest match and how often
  they had picked it lately, won our trial and we praised them. On the exam the forecast was no better with them (log loss 0.3332
  with, 0.3325 without), so they are gone. The app shows who has left and leaves the number alone.
* **"Closer than the tape in 70% of cases."** True, and the wrong thing to count: taking a tenth off every number on the tape is closer
  in 68%. We now say how many points off we are.

## 10. What we do not know

* Who will play which agent next time. It matters more for a setup than anything else we measured.
* Whether a team that uses Headwind changes its opponents. Everything here assumes the other side does what it would have done.
* The risk of waiting. A team that stays in its spawn gives up the map, and the rounds we learned from are rounds in which attackers
  fought for it.
* How long a Toxic Screen is in metres. The feed does not say; we draw 50.
* Why habits end. We measure how many do, not which ones are dropped on purpose.
* Why the Operator forecast runs low. Where it says 35%<!--=habits.operator.forecast.2.said-->, one comes in
  40%<!--=habits.operator.forecast.2.happened--> of full buys. Operators have become more common, and the model follows with a delay.

## Run it yourself

`headwind all` rebuilds everything, `headwind check` prints the claims, `headwind practice` does the same for the invented league in
half a minute. See the [README](README.md).


### Reading the retrospective results

The published setup audit replays earlier habits at each observed match gap. The forecast screen instead
offers seven, thirty and ninety days and limits later estimates to movement toward normal. The historical
record uses a common map reconstructed from the archive, including later rounds, and votes among nearby
placements to assign zones. The forecast fit uses earlier targets. Map reconstruction and zone labels can
still benefit from hindsight. Multiple claims on one match share the same rounds. Neither forecasts nor
contact scores establish a causal effect on round wins.

A [second replay](docs/replay/README.md) freezes the geometry on early matches and excludes the placement vote.
