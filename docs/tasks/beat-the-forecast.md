# Beat the forecast

Give this brief to two or more agents at the same time, each in its own worktree. They do not see each other. The score decides.

## The job

Headwind forecasts what a team will do from what it did (`pipeline/headwind/habits.py`) and where the first fight breaks out
(`pipeline/headwind/contact.py`). Make one of these forecasts better.

```sh
cd pipeline
headwind trial        # about a minute: your log loss against the one that is kept
```

Lower is better. `trial` learns on the older third of the calendar and scores on the matches right after it.

## Rules

1. Change `habits.py`, `contact.py` or the facts in `scouting.py`. Do not touch `trial.py`, `record.py`, the tests or the data.
2. Do not run `headwind record`. It is the exam, and it is taken once, by the winner.
3. A forecast may use nothing that was not known on the morning of the match.
4. It stays explainable. `METHOD.md` has to be able to say in three sentences what you did.
5. At most ten ideas. Write down every one of them with its score, also those that failed.

## Already tried

Do not spend your ten ideas on these. They lost, or won here and lost the exam:

* Newer rounds count more on the storm map.
* The opponent's own fights, added to the storm map.
* Has the player behind an agent left, and how often did they pick it lately?
* Start again when three or more of the five are new.
* A strength per ability instead of one for all (0.1% better, too little).
* How often they use the ability at all, on this map and on others (nothing).

Not tried yet: a patch that changed an agent, how strong the last opponent was, whether a team won with what it did, what the coming
opponent tends to do.

The best lead we have: at Masters Toronto the forecast was too low (METHOD.md, "Another league"). The tape there was four days old at
the median, and teams repeated themselves more than the model expects. Does tape from the same tournament, or from the last few days,
deserve more trust than the age of the tape gives it now?

## Done when

* `headwind trial` is at least 0.3% lower on one line and not higher on any other, or ten ideas are used up.
* `ruff check headwind tests` and `pytest` pass.
* You have written a table: idea, why it might work, score, kept or dropped.

## Afterwards (a person does this)

Compare the diffs. Keep the winner with `headwind trial --keep`, run `headwind record`, `headwind check` and `headwind docs`, and
read what the exam says. If the gain does not show up there, drop it and say so in METHOD.md under "What did not work".
