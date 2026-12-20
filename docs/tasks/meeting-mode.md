# Meeting mode

## The job

The evening before a match the coach has the team in front of a big screen. The spoken report (`web/src/ui/script.ts`,
`web/src/state/useReport.ts`) already walks through the forecast with the map following along, but it speaks and sets the pace. Let the
coach do the talking: the same steps, one key press at a time.

## What it should do

* A button "Present" next to "Play the weather report". It opens the map over the whole window with one caption at the bottom, in
  type that can be read from the back of a room.
* Right arrow, space and Page Down go on, left arrow and Page Up go back, Escape leaves. (Clickers send Page Up and Page Down.)
* Each step shows what the spoken report shows at that point: same pins, same clock, same path.
* A quiet "3 of 7" so that everybody knows how long it takes.

## What to leave alone

* No new numbers and no new sentences. The captions are the lines of the script.
* Nothing under `pipeline/`.

## Done when

* Unit tests cover stepping forward, back and off both ends.
* An end-to-end test in `web/tests/e2e` goes through all steps with the keyboard on the practice league, and axe has nothing to say.
* With "reduce motion" switched on the map jumps instead of gliding.
* `npm run lint`, `npm test` and `npm run e2e` pass.
