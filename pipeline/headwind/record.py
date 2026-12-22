"""The track record: every kind of forecast, made with earlier matches only and scored on later ones.

Nothing here feeds back into the forecasts. The numbers go to ``record.json``, which the app's Track record page and the
figures in METHOD.md are drawn from, including the ones that say where forecasting does not work.
"""

from __future__ import annotations

import collections
import datetime as dt
import json
import math

import numpy as np
import polars as pl
from scipy.stats import binom

from . import contact, first_kill, routes, scouting, stations, terrain, tracks
from .config import CACHE, MAPS, PRACTICE, REPO, SETUP
from .container import to_json
from .habits import Forecaster, Samples, reliability, score, survival
from .reports import Reading, line_ups, once_locked, read
from .store import games, map_rounds, table

EARLIER = 0.7  #: share of a map's rounds that forecasts may learn from
PER_FIVE_SECONDS = (0.02, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.55)


def split(rounds: pl.DataFrame, share: float = EARLIER) -> np.ndarray:
    """True for rounds of earlier matches. Cuts between matches, never inside one."""
    start = rounds["t_start"].to_numpy()
    first = rounds.group_by("series_id").agg(pl.col("t_start").min())
    begin = rounds.select("series_id").join(first, on="series_id", how="left", maintain_order="left")["t_start"].to_numpy()
    return begin < np.quantile(start, share)


# --- sight lines ------------------------------------------------------------------------------------------


def sight_record(name: str) -> dict:
    """Refit the walls on earlier matches, then ask whether later gunfights run along lines the scan calls open."""
    t = terrain.load(name)
    hits = terrain.gunfight_rays(name)
    quiet = terrain.quiet_rays(name, hits)
    cut = hits["date"].sort()[int(len(hits) * EARLIER)]
    h, w = t.shape
    rays = [
        terrain.as_rays(f.filter(side), t.x0, t.y0)
        for f in (hits, quiet)
        for side in (pl.col("date") < cut, pl.col("date") >= cut)
    ]
    opacity = terrain.fit_opacity(t.floor, rays[0], rays[2]).ravel()
    seen, unseen = terrain.transparency(rays[1], opacity, w, h), terrain.transparency(rays[3], opacity, w, h)
    naive = np.where(t.floor, 0.0, 5.0).astype(np.float32).ravel()
    plain = terrain.transparency(rays[1], naive, w, h)
    return {
        "fights": len(seen),
        "open": float((seen > 0.5).mean()),
        "quietOpen": float((unseen > 0.5).mean()),
        "floorOnly": float((plain > 0.5).mean()),
        "auc": _auc(seen, unseen),
    }


def _auc(pos: np.ndarray, neg: np.ndarray) -> float:
    order = np.argsort(np.r_[pos, neg], kind="stable")
    rank = np.empty(len(order))
    rank[order] = np.arange(1, len(order) + 1)
    return float((rank[: len(pos)].sum() - len(pos) * (len(pos) + 1) / 2) / len(pos) / len(neg))


# --- contact ----------------------------------------------------------------------------------------------


def contact_record(name: str) -> tuple[dict, np.ndarray, pl.DataFrame]:
    """Skill against simpler maps, outcomes per match (see ``contact.outcomes``), and who won the first duel where."""
    tr, t = tracks.load(name), terrain.load(name)
    early = split(tr.rounds)
    here, fights = contact.count(tr, early, 10)
    later = contact.count(tr, ~early, 10)
    field = contact.fit(name, here, fights, 10)
    mean = fights.sum() / here.sum()

    def everywhen(per_spot: np.ndarray) -> np.ndarray:
        return np.repeat(per_spot[None].astype(np.float32), len(here), 0)

    clock = np.repeat(((fights.sum(1) + 1) / (here.sum(1) + 1 / mean))[:, None], t.spots, 1)
    place = everywhen((t.smooth(fights.sum(0), 1.5) + 2 * mean) / (t.smooth(here.sum(0), 1.5) + 2))
    kills = everywhen(t.smooth(kill_map(tr.rounds.filter(pl.Series(early)), t), 1.5))
    skill = {
        "rounds": int((~early).sum()),
        "matches": tr.rounds.filter(pl.Series(~early))["series_id"].n_unique(),
        "skill": 1 - contact.log_loss(field, *later) / contact.log_loss(clock, *later),
        "auc": contact.auc(field, *later),
        "aucPlace": contact.auc(place, *later),
        "aucKills": contact.auc(kills, *later),
        "aucClock": contact.auc(clock, *later),
    }
    return skill, contact.outcomes(tr, ~early, field, PER_FIVE_SECONDS), duels(tr, ~early, field)


def kill_map(rounds: pl.DataFrame, t: terrain.Terrain) -> np.ndarray:
    """The heatmap everybody draws: where people killed and died, at any time of a round."""
    kills = table("kills").filter(pl.col("kind") == "killed").join(rounds.select("game_id", "round"), on=["game_id", "round"])
    spots = np.r_[t.spot_of(kills.select("ax", "ay").to_numpy()), t.spot_of(kills.select("bx", "by").to_numpy())]
    return np.bincount(spots[spots >= 0], minlength=t.spots).astype(np.float32)


def duels(tr: tracks.Tracks, use: np.ndarray, field: np.ndarray) -> pl.DataFrame:
    """First fights with equal full buys: the forecast for the place, and whether the attackers got the first kill."""
    kills = table("kills").filter((pl.col("kind") == "killed") & (pl.col("t") >= 0)).sort("t")
    first = kills.group_by("game_id", "round", maintain_order=True).agg(pl.col("a").first())
    killer = tr.rounds.select("game_id", "round").join(first, on=["game_id", "round"], how="left", maintain_order="left")["a"]
    rows = np.flatnonzero(use & (tr.duel[:, 0] >= 0) & (tr.first_contact < len(field)) & killer.is_not_null().to_numpy())
    equal = ((tr.rounds["value_atk"] >= scouting.FULL_BUY) & (tr.rounds["value_dfn"] >= scouting.FULL_BUY)).to_numpy()
    rows = rows[equal[rows]]
    step = np.maximum(tr.first_contact[rows] - 1, 0)
    spot = tr.spots[rows, tr.duel[rows, 0], step]
    ok = spot >= 0
    rows, step, spot = rows[ok], step[ok], spot[ok]
    ours = (tr.seat[rows, :5] == killer.to_numpy()[rows, None]).any(1)
    return pl.DataFrame({"said": field[step, spot], "ours": ours})


def bootstrap(per_match: np.ndarray, draws: int = 1000) -> np.ndarray:
    """95% interval of happened / said when whole matches are drawn again and again: [..., 2]."""
    per_match = per_match[per_match[..., 0].reshape(len(per_match), -1).sum(1) > 0]
    weights = np.random.default_rng(0).multinomial(len(per_match), np.ones(len(per_match)) / len(per_match), draws)
    total = np.tensordot(weights, per_match, (1, 0))
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.quantile(total[..., 2] / total[..., 1], (0.025, 0.975), axis=0)


def worst_map(outcomes: list[np.ndarray], rough: float = 0.2) -> float:
    """By how much the forecast for rough places is off on the map where it fits least, as a share of itself."""
    first = PER_FIVE_SECONDS.index(rough) + 1
    per_map = np.array([o[:, :, first:].sum((0, 1, 2)) for o in outcomes])
    return float(np.abs(per_map[:, 2] / per_map[:, 1] - 1).max())


def contact_summary(outcomes: list[np.ndarray], fought: list[pl.DataFrame]) -> dict:
    every = np.concatenate(outcomes)
    by_bin, by_size = every.sum((0, 1)), every.sum((0, 2))
    size_range = bootstrap(every.sum(2))
    all_duels = pl.concat(fought)
    levels = [(0, 0.05), (0.05, 0.1), (0.1, 0.2), (0.2, 1)]
    return {
        "worstMap": worst_map(outcomes),
        "reliability": [{"said": s / n, "happened": h / n, "n": int(n)} for n, s, h in by_bin if n >= 300],
        "company": [
            {"size": k + 1, "said": s / n, "happened": h / n, "n": int(n), "low": size_range[0, k], "high": size_range[1, k]}
            for k, (n, s, h) in enumerate(by_size)
        ],
        "duels": [
            {"from": a, "to": b, "n": len(d), "won": float(d["ours"].mean())}
            for a, b in levels
            if len(d := all_duels.filter(pl.col("said").is_between(a, b, closed="left")))
        ],
    }


# --- routes -----------------------------------------------------------------------------------------------


def route_record(name: str, arrive: tuple[int, ...] = (30, 40, 50, 60, 80)) -> tuple[list[dict], np.ndarray]:
    """Plan on earlier matches, then price the walks with the risk measured in later ones, and look at the attackers
    who came by the planned walks in later matches."""
    tr = tracks.load(name)
    early = split(tr.rounds)
    before, after = (contact.fit(name, *contact.count(tr, use, 1), 1) for use in (early, ~early))
    planner, met = routes.Planner(name, tr), contact.found(tr)
    later = ~early & ((tr.duel[:, 0] >= 0) | (tr.first_contact >= len(before)))
    out, passed = [], 0
    for site, label in enumerate(planner.labels):
        real = routes.real_walks(tr, early, planner, site)
        plans = [planner.plan(before, site, a) for a in arrive]
        # the calmest walk anybody really took on the earlier tape, if it got there at about the same time
        copies = [[w for w in real if abs(len(w) - 1 - a) <= 5] for a in arrive]
        copies = [min(c, key=lambda w: routes.chance(before, w)) for c in copies if len(c) >= 8]
        fives = [planner.plan(before, site, a, 5) for a in arrive]

        def median(field, walks, size=0):
            return float(np.median([routes.chance(field, w, size) for w in walks])) if walks else None

        out.append(
            {
                "site": label,
                "walks": len(real),
                "usual": median(after, real),
                "promised": median(before, plans),
                "kept": median(after, plans),
                "copied": median(after, copies),
                "five": {"usual": median(after, real, 5), "promised": median(before, fives, 5), "kept": median(after, fives, 5)},
            }
        )
        passed = passed + sum(routes.passers_by(tr, later, p, before, met) for p in plans)
    return out, passed


def passed_summary(per_match: list[np.ndarray]) -> dict:
    """Happened / said for attackers near planned walks, by group size and over all."""
    every = np.concatenate(per_match)
    sizes, total = every.sum(0), every.sum((0, 1))
    size_range, total_range = bootstrap(every), bootstrap(every.sum(1))
    return {
        "expected": total[1],
        "found": int(total[2]),
        "low": total_range[0],
        "high": total_range[1],
        "bySize": [
            {"size": k + 1, "expected": s, "found": int(h), "low": size_range[0, k], "high": size_range[1, k]}
            for k, (_, s, h) in enumerate(sizes)
        ],
    }


# --- habits -----------------------------------------------------------------------------------------------


def habit_record(samples: Samples, stack: bool) -> dict:
    """Learn on the earlier half of the calendar, score on the later half."""
    early = samples.when < np.median(samples.when)
    future = samples.take(~early)
    forecaster = Forecaster.learn(samples.take(early), stack)
    said = forecaster(future)
    return {
        "strength": forecaster.strength,
        "halfLife": forecaster.half_life,
        "sheet": reliability(future.sheet, future),
        "miss": miss(said, future.sheet, future),
    } | scored(said, future)


def scored(p: np.ndarray, future: Samples) -> dict:
    """How a set of forecasts did against the plain sheet and against assuming the normal."""
    return {
        "n": len(future),
        "matches": len(np.unique(future.when)),
        "logLik": {"sheet": score(future.sheet, future), "normal": score(future.normal, future), "forecast": score(p, future)},
        "forecast": reliability(p, future),
    }


def before_the_picks(samples: dict[str, Samples], side: str, cut: float = 0, until: float = math.inf, only=None) -> dict:
    """The number the app leads with: chance of the agent times chance of the setup if they bring it. Learned before a
    moment (or on the earlier half of the calendar) and scored in every match after it, whether they brought the agent or
    not. ``only`` names the matches that count."""
    cut = cut or np.median(samples["any"].when)
    agent, setup = (
        Forecaster.learn(samples[k].take(samples[k].when < cut)) for k in ("agent", "setup" if side == "dfn" else "opening")
    )
    picks, given, sheet, brought, habits = [], [], [], [], set()
    for name in MAPS:
        tape, played = scouting.setup_tape(name, side), scouting.matches(name, side)["n"].to_numpy()
        counts = np.ones(len(tape.start), bool) if only is None else np.isin(tape.series, list(only))
        for i in np.flatnonzero((tape.start >= cut) & (tape.start < until) & (played >= 6) & counts):
            team, start = tape.team[i], tape.start[i]
            past = tape.past(team, start)
            chance = {r.fact: r for r in read(scouting.agent_tape(name), team, start)}
            for r in read(tape, team, start, scouting.HABIT):
                if sum(n for _, n in r.history) >= 12:
                    fact = tape.facts.index(r.fact)
                    came = tape.hits[i, fact]
                    brought.append(tape.rounds[i, fact] > 0)
                    a = chance[scouting.PLANNED[side][0][r.fact[0]][0]]
                    habits.add((name, team, r.fact))
                    sheet.append(sum(h for h, _ in r.history) / played[past].sum())
                    picks.append((start, a.history, a.normal, 0, 1, "", (start - a.last) / scouting.DAY))
                    given.append((start, r.history, r.normal, came, played[i], "", (start - r.last) / scouting.DAY))
    future, sheet, brought = Samples.of(given), np.array(sheet), np.array(brought)
    chance = agent(Samples.of(picks))
    said = chance * setup(future)
    out = scored(said, future) | {"sheet": reliability(sheet, future)}
    out["logLik"]["sheet"] = score(sheet, future)
    out |= {"habits": len(habits), "miss": miss(said, sheet, future, chance)}
    # how old the tape was in days, at the median, and how often they brought the agent: what there is to forecast at all
    out |= {"age": float(np.median(future.gap)), "came": float(brought.mean()), "stayed": float(1 - brought.mean())}
    # where does the gain come from? From matches with the agent or from those in which it stayed at home
    share = future.next_hits / future.next_rounds
    for name, those in (("came", brought), ("stayed", ~brought)):
        if those.any():
            off = {who: float(np.abs(p - share)[those].mean()) for who, p in (("forecast", said), ("sheet", sheet))}
            out["miss"][name] = {"n": int(those.sum())} | off
    return out


RULE = 0.8  #: the best single discount on everything the tape says, found on the earlier half


def miss(said: np.ndarray, sheet: np.ndarray, future: Samples, agent: np.ndarray | float = 1.0) -> dict:
    """How far off a number is in one match, on average: the forecast, the plain tape, and the tape with a rule of thumb, a
    fifth off everything. ``luck`` is what would be left if all chances were exactly right, because a match is short and
    because the agent may stay at home: ``agent`` is the chance that they bring it, 1 if that was known."""
    n, came = future.next_rounds.astype(int), future.next_hits / future.next_rounds
    k = np.arange(n.max() + 1)
    within = k[None] <= n[:, None]
    chance = np.where(within, binom.pmf(k[None], n[:, None], (said / agent)[:, None]), 0)
    luck = agent * (chance * np.abs(k[None] / n[:, None] - said[:, None])).sum(1) + (1 - agent) * said
    off = lambda p: float(np.abs(p - came).mean())  # noqa: E731
    return {"forecast": off(said), "sheet": off(sheet), "rule": off(RULE * sheet), "luck": float(luck.mean())}


def after_the_first_picks(samples: Samples) -> dict:
    """Once some of five agents are known, how much better do we know the rest? ``plain`` keeps the forecast from before,
    ``seats`` only counts how many places are left, ``updated`` is ``reports.once_locked``. Which agents are known first is
    drawn at random. Numbers are log losses."""
    cut = np.median(samples.when)
    forecaster, rng = Forecaster.learn(samples.take(samples.when < cut)), np.random.default_rng(0)
    rows = []
    for name in MAPS:
        tape = scouting.agent_tape(name)
        for i in np.flatnonzero(tape.start >= cut):
            team, start = tape.team[i], tape.start[i]
            known = read(tape, team, start)
            if not known:
                continue
            days = [(start - r.last) / scouting.DAY for r in known]
            rows_then = [(0, r.history, r.normal, 0, 1, "", d) for r, d in zip(known, days, strict=True)]
            p = forecaster(Samples.of(rows_then))
            came = np.flatnonzero(tape.hits[i])
            ours, normal = np.array([tape.facts.index(r.fact) for r in known]), np.array([r.normal for r in known])
            order = np.r_[ours, np.setdiff1d(came, ours)]
            pairs = scouting.pairings(name, team, start)[np.ix_(order, order)]
            place = {fact: j for j, fact in enumerate(order)}
            for k in range(1, 5):
                locked = [place[f] for f in rng.permutation(came)[:k]]
                rest = np.setdiff1d(np.arange(len(ours)), locked)
                updated, seats = once_locked(p, normal, pairs, locked), line_ups(p, np.ones_like(pairs), locked)[1]
                rows += [(k, p[j], seats[j], updated[j], tape.hits[i, ours[j]]) for j in rest]
    k, plain, seats, updated, came = np.array(rows, float).T
    loss = lambda p, y: float(-np.log(np.clip(np.where(y > 0, p, 1 - p), 1e-3, None)).mean())  # noqa: E731
    level = np.digitize(updated, (0.05, 0.2, 0.4, 0.6, 0.8, 0.95))

    def row(mask: np.ndarray) -> dict:
        return {"said": float(updated[mask].mean()), "happened": float(came[mask].mean()), "n": int(mask.sum())}

    return {
        "locked": [
            {"k": j, "n": int(m.sum())}
            | {what: loss(p[m], came[m]) for what, p in (("plain", plain), ("seats", seats), ("updated", updated))}
            for j in range(1, 5)
            if (m := k == j).any()
        ],
        "reliability": [row(level == b) for b in range(7) if (level == b).sum() >= 100],
    }


def habits(samples: dict[str, Samples]) -> dict:
    out = {kind: habit_record(s, kind in scouting.STACKED) | {"survival": survival(s)} for kind, s in samples.items()}
    out["any"] |= {
        "byAbility": {a: v for a in SETUP if (v := survival(samples["any"].take(samples["any"].group == a))) is not None},
        "byAge": [
            {"from": a, "to": b} | v
            for a, b in AGES
            if (v := survival(samples["any"].take((samples["any"].gap >= a) & (samples["any"].gap < b)))) is not None
        ],
        "product": before_the_picks(samples, "dfn"),
        "attack": before_the_picks(samples, "atk"),
    }
    out["agent"]["update"] = after_the_first_picks(samples["agent"])
    out["setup"]["byHand"], out["opening"]["byHand"] = by_hand("dfn"), by_hand("atk")
    return out


AGES = ((0, 7), (7, 21), (21, 60), (60, 150), (150, 10**6))  #: days since the last tape


def by_hand(side: str) -> dict:
    """Does a setup belong to the team or to the player? What is left of it when the player who did it most on tape has the
    agent again (``same``), when somebody else does (``other``), and when a player takes the agent to a new team
    (``moved``)."""
    rows, abilities = [], scouting.PLANNED[side][0]

    def check(tape: scouting.Tape, i: int, r: Reading, who: str) -> None:
        f, start = tape.facts.index(r.fact), tape.start[i]
        if tape.rounds[i, f] >= 6 and sum(n for _, n in r.history) >= 12:
            rows.append((start, r.history, r.normal, tape.hits[i, f], tape.rounds[i, f], who, (start - r.last) / scouting.DAY))

    for name in MAPS:
        tape, done = scouting.setup_tape(name, side), collections.defaultdict(collections.Counter)
        cast = scouting.setups(name, side).select("team", "series_id", "ability", "zone", "player_id", "game_id", "round")
        for team, series, ability, zone, player, *_ in cast.unique().iter_rows():
            done[team, series, ability, zone][player] += 1
        lines = scouting.lineups(name).select("team_id", "series_id", "agent", "player_id")
        played = {(team, series, agent): player for team, series, agent, player in lines.iter_rows()}
        before = collections.defaultdict(list)  # rows of the tape in which a player had the agent so far, with any team
        for i, (team, series, start) in enumerate(zip(tape.team, tape.series, tape.start, strict=True)):
            past = tape.past(team, start)
            for r in read(tape, team, start, scouting.HABIT):
                usual = sum((done[team, tape.series[j], *r.fact] for j in past), collections.Counter()).most_common(1)[0][0]
                now = played.get((team, series, abilities[r.fact[0]][0]))
                check(tape, i, r, "same" if now == usual else "other")
            normal, _ = tape.normal(team, start)
            for agent in sorted({owner for owner, _, _ in abilities.values()}):
                player = played.get((team, series, agent))
                own = np.array(before[player, agent][::-1][: scouting.MEMORY], int)
                if player and len(own) and not (tape.team[own] == team).any():
                    for f, fact in enumerate(tape.facts):
                        hits, rounds = tape.hits[own, f].sum(), tape.rounds[own, f].sum()
                        if abilities[fact[0]][0] == agent and hits and hits >= scouting.HABIT * rounds:
                            history, last = tape.history(own, f)
                            check(tape, i, Reading(fact, history, float(normal[f]), last), "moved")
                before[player, agent].append(i)
    s = Samples.of(rows)
    return {who: survival(s.take(s.group == who)) for who in ("same", "other", "moved")}


# --- another league ---------------------------------------------------------------------------------------


def other_league(samples: dict, learn_until: str = "2025-06-01", score_until: str = "2025-09-01") -> dict:
    """The last 30% of the calendar is all Game Changers. So: learn from everything before the summer of 2025 and score on
    that summer's matches of the top circuit, VCT Americas and Masters. ``masters`` is the second of them on its own."""
    top = ~pl.col("event").str.starts_with("Game Changers")
    outcomes, passed = [], []
    for name in MAPS:
        tr = tracks.load(name)
        date = tr.rounds["date"].cast(pl.Utf8)
        early = (date < learn_until).to_numpy()
        test = (tr.rounds.select(top).to_series() & (date >= learn_until) & (date < score_until)).to_numpy()
        if early.sum() < 300 or not test.any():
            continue
        field = contact.fit(name, *contact.count(tr, early, 10), 10)
        outcomes.append(contact.outcomes(tr, test, field))
        risk, planner, met = contact.fit(name, *contact.count(tr, early, 1), 1), routes.Planner(name, tr), contact.found(tr)
        known = test & (tr.duel[:, 0] >= 0)
        walks = [planner.plan(risk, site, a) for site in range(len(planner.labels)) for a in (30, 40, 50, 60, 80)]
        passed.append(sum(routes.passers_by(tr, known, w, risk, met) for w in walks))
    cut, end = (int(dt.datetime.fromisoformat(f"{d}T00:00:00+00:00").timestamp() * 1000) for d in (learn_until, score_until))
    series = games().filter(top)["series_id"]
    masters = games().filter(pl.col("event").str.starts_with("VALORANT Masters"))["series_id"]
    setups = before_the_picks(samples, "dfn", cut, end, set(series))
    said, came = (sum(b["rounds"] * b[k] for b in setups["forecast"]) for k in ("said", "happened"))
    low = sum(b["happened"] > b["said"] for b in setups["forecast"])
    contacts, walked = np.concatenate(outcomes).sum((1, 2)), np.concatenate(passed).sum(1)
    ratio = lambda x: {"said": x[..., 1].sum(), "happened": x[..., 2].sum(), "range": bootstrap(x)}  # noqa: E731
    return {
        "matches": int((contacts[:, 0] > 0).sum()),
        "contact": ratio(contacts),
        "routes": ratio(walked),
        # how much more often they came than was said, and in how many classes of the forecast
        "setups": setups | {"more": came / said - 1, "low": low, "classes": len(setups["forecast"])},
        "masters": before_the_picks(samples, "dfn", cut, end, set(masters)),
    }


# --- loud doors -------------------------------------------------------------------------------------------

#: Doors that turn when somebody opens them, for everybody to hear: per map the name in the record, the door, and a place
#: right behind it to count on its own. The practice league has a door, too, so that the count is tested.
LOUD_DOORS = {
    "lotus": {"a": ("A Door", None), "c": ("C Door", None), "aTree": ("A Door", "A Tree")},
    "harbour": {"doors": ("Mid Doors", None)},
}


def behind_door(name: str, door: str, only: str | None = None) -> dict:
    """Does the storm map need a surcharge behind a door that everybody hears? For attackers of later matches from the
    moment they step into the door until the first fight: fights that the map expected to find them, and fights that did,
    in player half-seconds. ``only`` counts the place right behind the door and nothing after it."""
    tr = tracks.load(name)
    zone, labels = terrain.zones(name)
    early = split(tr.rounds)
    field = contact.fit(name, *contact.count(tr, early, 10), 10)
    met, first = contact.found(tr), tr.first_contact
    known = ~early & ((tr.duel[:, 0] >= 0) | (first >= len(field)))
    match = tr.rounds["series_id"].rank("dense").to_numpy().astype(np.int64) - 1
    per_match, rounds, attackers, caught = np.zeros((int(match.max()) + 1, 3)), 0, 0, 0
    for r in np.flatnonzero(known):
        end, went = min(int(first[r]), len(field)), 0
        for p in range(5):
            spots = tr.spots[r, p, :end]
            place = np.where(spots >= 0, zone[np.maximum(spots, 0)], -1)
            inside = np.flatnonzero(place == labels.index(door))
            if not len(inside):
                continue
            went += 1
            steps = np.arange(inside[0], end)
            steps = steps[(place[steps] == labels.index(only)) if only else (spots[steps] >= 0)]
            found = met[r, p] & (steps >= first[r] - 10)
            caught += bool(found.any())
            per_match[match[r]] += len(steps), field[steps, spots[steps]].sum(), found.sum()
        rounds, attackers = rounds + (went > 0), attackers + went
    _, said, happened = per_match.sum(0)
    # ``said`` and ``happened`` count half seconds within five seconds of being found; ``found`` counts people
    return {
        "rounds": rounds,
        "attackers": attackers,
        "found": caught,
        "said": said,
        "happened": happened,
        "range": bootstrap(per_match),
    }


# --- tripwires --------------------------------------------------------------------------------------------

TEAM_WEIGHT = 160  #: rounds of everybody else that a team's own catch rate is mixed with


def caught_by(tr: tracks.Tracks, lines: np.ndarray) -> np.ndarray:
    """bool [round, line]: would a wire there have noticed the attack? ``lines`` in metres."""
    cells, dead = tr.cells[:, :5], tr.dead[:, :5].astype(np.int64)
    return stations.crossings(cells, dead, stations.quiet_until(tr), lines.astype(np.float32) * 2) < 30000


def real_wires(tr: tracks.Tracks, use: np.ndarray) -> tuple[float, int]:
    """Attacks caught by wires where teams really string them before the barrier drops: the sum over wires of the share
    each one catches, and how many wires that is."""
    name = tr.rounds["map"][0]
    cast = scouting.setups(name).filter((pl.col("ability") == "trapwire") & (pl.col("t") < 0))
    lines = stations.strung(
        terrain.load(name), 2 * cast.select("from_x", "from_y").to_numpy(), cast.select("dx", "dy").to_numpy()
    )
    if not len(lines):
        return 0.0, 0
    lines, times = np.unique(lines, axis=0, return_counts=True)
    return float(caught_by(tr, lines)[use].mean(0) @ times), int(times.sum())


def wire_lines() -> dict:
    """How well do we know where real Trapwires ran? The feed says where Cypher stood and looked, not where the wire went,
    but it says whom a wire hurt. ``drawn`` of the ``placed`` wires of a defence before the barrier drops get a line at
    all. Of ``victimsAll`` players hurt by such a wire, ``nearAll`` stood within two metres of a line of that Cypher;
    ``victims`` and ``near`` are the same for rounds in which every wire of that Cypher got a line."""
    hurt = table("damage").filter((pl.col("source") == "trapwire") & (pl.col("kind") == "damaged")).drop_nulls(["bx", "by"])
    hurt = hurt.sort("game_id", "round", "t").unique(["game_id", "round", "a", "b"], keep="first", maintain_order=True)
    count = collections.Counter()
    for name in MAPS:
        t = terrain.load(name)
        cast = scouting.setups(name).filter((pl.col("ability") == "trapwire") & (pl.col("t") < 0))
        count["placed"] += len(cast)
        wires: dict[tuple, list] = {}
        for game, rnd, seat, *where in cast.select("game_id", "round", "seat", "from_x", "from_y", "dx", "dy").iter_rows():
            wires.setdefault((game, rnd, seat), []).append(where)
        lines = {key: stations.strung(t, 2 * np.array(w)[:, :2], np.array(w)[:, 2:]) for key, w in wires.items()}
        count["drawn"] += sum(len(found) for found in lines.values())
        games_here = set(cast["game_id"])
        for game, rnd, a, x, y in hurt.select("game_id", "round", "a", "bx", "by").iter_rows():
            if game not in games_here or (game, rnd, a) not in lines:
                continue
            mine, at = lines[game, rnd, a], t.to_cells(np.array([[x, y]], np.float32))[0] / 2  # metres
            along = mine[:, 2:] - mine[:, :2]
            share = np.clip(((at - mine[:, :2]) * along).sum(1) / np.maximum((along**2).sum(1), 1e-9), 0, 1)
            close = len(mine) > 0 and float(np.hypot(*(mine[:, :2] + share[:, None] * along - at).T).min()) <= 2
            count["victimsAll"] += 1
            count["nearAll"] += close
            if len(mine) == len(wires[game, rnd, a]):
                count["victims"] += 1
                count["near"] += close
    return {key: int(count[key]) for key in ("placed", "drawn", "victimsAll", "nearAll", "victims", "near")}


def wire_record() -> dict:
    """Pick the best lines on earlier matches and count again on later ones, for everybody and team by team."""
    then, later, teams, best, real, strung = [], [], [], [], 0.0, 0
    for name in MAPS:
        tr = tracks.load(name)
        early = split(tr.rounds)
        caught = caught_by(tr, np.array([w["line"] for w in stations.rank(name, tr, early)]))
        normal, lines = caught[early].mean(0), range(caught.shape[1])
        best.append(caught[~early, 0].mean())
        total, n = real_wires(tr, ~early)
        real, strung = real + total, strung + n
        then += list(normal)
        later += list(caught[~early].mean(0))
        attackers = tr.rounds["atk"].to_numpy()
        for team in np.unique(attackers):
            a, b = early & (attackers == team), ~early & (attackers == team)
            if a.sum() >= 30 and b.sum() >= 20:
                teams += [(caught[a, k].mean(), normal[k], caught[b, k].mean(), a.sum(), b.sum()) for k in lines[:4]]
    own, normal, seen, n, m = np.array(teams).T
    mixed = (own * n + normal * TEAM_WEIGHT) / (n + TEAM_WEIGHT)
    luck = np.sqrt(2 / np.pi) * np.sqrt(normal * (1 - normal) / m)  # mean miss of a perfect forecast, rounds being few
    return {
        "lines": len(then),
        "best": float(np.mean(best)),
        "real": real / max(strung, 1),
        "strung": strung,
        "gap": float(np.abs(np.subtract(then, later)).mean()),
        "worstGap": float(np.abs(np.subtract(then, later)).max()),
        "r": float(np.corrcoef(then, later)[0, 1]),
        "teams": len(teams),
        "missOwn": float(np.abs(own - seen).mean()),
        "missNormal": float(np.abs(normal - seen).mean()),
        "missForecast": float(np.abs(mixed - seen).mean()),
        "missPerfect": float(luck.mean()),
    }


def totals() -> dict:
    """Size of the data, as quoted in the app. Positions are those that draw the floor: living players, barrier down."""
    alive = table("snaps").filter(pl.col("t") >= 0)["alive"].to_numpy()
    return {
        "series": games()["series_id"].n_unique(),
        "maps": len(games()),
        "rounds": len(table("rounds")),
        "positions": int(np.bitwise_count(alive).sum()),
        "casts": len(table("casts")),
        "hits": len(table("damage")),
    }


def summary(out: dict) -> dict:
    """The few totals that the app, the README and METHOD.md quote most."""
    sight, tests = out["sight"].values(), out["contact"]["maps"].values()
    ways = [site for sites in out["routes"].values() for site in sites]
    hits = sum(s["fights"] for s in sight)
    mean = lambda rows, key: float(np.mean([r[key] for r in rows if r[key] is not None]))  # noqa: E731
    return {
        "sight": {
            "hits": hits,
            "open": sum(s["open"] * s["fights"] for s in sight) / hits,
            "floorOnly": sum(s["floorOnly"] * s["fights"] for s in sight) / hits,
        },
        "contact": {"rounds": sum(m["rounds"] for m in tests), "matches": sum(m["matches"] for m in tests)}
        | {key: mean(tests, key) for key in ("auc", "aucPlace", "aucKills", "aucClock")},
        "routes": {"sites": len(ways)}
        | {key: mean(ways, key) for key in ("usual", "promised", "kept", "copied")}
        | {"five": {key: mean([w["five"] for w in ways], key) for key in ("usual", "promised", "kept")}},
    }


def build() -> dict:
    samples = scouting.all_samples()
    sight = {m: sight_record(m) for m in MAPS}
    contacts, routed = [contact_record(m) for m in MAPS], [route_record(m) for m in MAPS]
    out = {
        "data": {"lastMatch": str(max(map_rounds(m)["date"].max() for m in MAPS)), **totals()},
        "sight": sight,
        "contact": {"maps": {m: c[0] for m, c in zip(MAPS, contacts, strict=True)}}
        | contact_summary([c[1] for c in contacts], [c[2] for c in contacts]),
        "routes": {m: r[0] for m, r in zip(MAPS, routed, strict=True)},
        "passersBy": passed_summary([r[1] for r in routed]),
        "wires": wire_record() | ({} if PRACTICE else {"guess": wire_lines()}),
        "habits": habits(samples),
        "firstKill": first_kill.record(),
    }
    out["summary"] = summary(out)
    out["doors"] = {key: behind_door(m, *door) for m in MAPS for key, door in LOUD_DOORS.get(m, {}).items()}
    if not PRACTICE:
        out["otherLeague"] = other_league(samples)
        # the stricter test runs on its own (docs/replay), its result belongs to the record
        out["replay"] = json.loads((REPO / "docs/replay/verification.json").read_text())
    (CACHE / "record.json").write_text(to_json(out, 6))  # six decimals: documents round these numbers once more
    return out
