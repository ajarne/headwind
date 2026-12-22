# A harder test for the scouting model

What if the map itself learned from future games? The usual record uses one set of walls, waiting areas and placement neighborhoods for the whole archive. Here we rebuilt the geometry with early games and stopped nearby future casts from affecting the zone assigned to an older placement.

## Result on the last fifth of playing dates

| Before picks on defense | Raw tape | Headwind | Difference, with 95% interval |
| --- | ---: | ---: | ---: |
| Mean absolute error in percentage points | 16.85 | 11.69 | −5.17 [−5.70, −4.64] |
| Mean negative log likelihood per claim-round | 0.4296 | 0.3658 | −0.0639 [−0.0749, −0.0525] |

The evaluation includes **9,243 forecasts in 198 series over 56 playing dates**. Each forecast counts once for absolute error and once per eligible round for log loss. Several claims can describe the same physical round. Both estimates use the same test observations. The interval resamples entire series in pairs 10,000 times, with the fitted model held fixed. Repeated teams across series can still be correlated.

We used the first 35% of distinct playing dates, with a three-day buffer, for terrain, barriers, sight opacity and site labels. We kept the ten maps with at least ten qualifying early series. No voting among nearby placements was used. The pairwise sight matrix is unnecessary for setup forecasts and omitted here. Series belong to the UTC date of their first supported map. The model learns from map starts before the last 20% of dates with the same buffer. Histories and peer rates roll forward using earlier map starts, as in the main replay. See [the geometry filter](frozen.py), [sample construction](prepare.py) and [paired comparison](verify.py).

The main model separates the chance an agent plays from the chance of a setup if that agent plays. We score the product on all qualifying defense matches including agent absences. A team must have at least twelve eligible rounds on tape, a prior setup share of 12% or more and at least six defensive rounds to score. The comparison uses the unadjusted share across the same recent matches. The probability in the logarithm is limited to 0.001 through 0.999.

These matches overlap the historical archive used in earlier development. The split was reserved for this comparison. It is a historical replay with the actual time to the next match. The interactive forecast offers three fixed horizons. Coaches should treat the numbers as scouting evidence. No gameplay or coaching benefit was measured.

## Reproduce locally

Only for participants authorised under the [starter data licence](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter/blob/main/LICENSE.md). From the repository root, activate a fresh Python 3.13 environment and point the two variables at separate local folders outside this repository. Use a fresh cache. The reference starter revision was `af2355877299e99b27e247951415e6fb5a40fc82`.

```sh
export STL_DATA_DIR=/absolute/path/to/authorised/starter
export HEADWIND_CACHE=/absolute/path/to/private/empty/cache
export POLARS_MAX_THREADS=2 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 NUMBA_NUM_THREADS=1
umask 077
python -m pip install -e ./pipeline
headwind ingest --workers 2
python docs/replay/frozen.py
repo="$PWD"
(cd "$HEADWIND_CACHE" && python "$repo/docs/replay/verify.py")
```

Compare the generated file with [verification.json](verification.json). Leave the cache, extracted tables and row-level arrays private. Use an isolated process for the geometry check because it binds the map loaders to the early calendar for that run only. The production pipeline remains unchanged.
