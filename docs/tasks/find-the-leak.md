# Find the leak

## The job

README.md and METHOD.md claim that every number on the Track record page comes from matches the forecast had not seen. Try to prove
that wrong. You win if you find a way in which anything from a later match gets into an earlier forecast, or a test that is easier
than its description.

Start from the claims and not from the code: take one number, recompute it with a script of your own straight from the tables in
`HEADWIND_CACHE/tables`, and only then read how `pipeline/headwind/record.py` does it.

## Places where it has happened before

* "Normal" was once the average over all matches, the future and the team itself included.
* A constant was once chosen on the same rounds it was scored on.
* A match was once dated by its second half, so a forecast for the first half knew who had played the second.
* Where a bomb site is was once derived from all matches. It still is. Does it matter? Show it.

## Done when

* For at least three claims there is your own number next to ours, with the script in `/tmp`, not in the repository.
* Every leak has a size: how much does the published number change without it?
* Nothing in the repository has changed. Fixes are a separate task.
