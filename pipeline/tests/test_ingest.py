"""Synthetic feeds only: the licensed data never enters the repository."""

from headwind.ingest import ROUND_FIELDS, Series, flatten

T0 = "2026-01-01T00:00:{:06.3f}Z"


def player(pid, team, x, y, agent="cypher", items=()):
    return {
        "id": pid,
        "name": f"p{pid}",
        "character": {"id": agent},
        "position": {"x": x, "y": y},
        "money": 0,
        "loadoutValue": 4000,
        "inventory": {"items": [{"name": i} for i in items]},
    }


def teams(shift=0.0):
    return [
        {
            "id": "A",
            "side": "attacker",
            "score": 1,
            "loadoutValue": 20000,
            "players": [player(str(i), "A", 100.0 * i + shift, 0.0, "jett", ["Operator"] if i == 0 else []) for i in range(5)],
        },
        {
            "id": "B",
            "side": "defender",
            "score": 2,
            "loadoutValue": 19000,
            "players": [player(str(i), "B", 100.0 * i, 900.0) for i in range(5, 10)],
        },
    ]


def envelope(second, kind, correlation, actor=None, target=None, full=False, shift=0.0):
    state = {
        "games": [
            {
                "id": "g1",
                "sequenceNumber": 1,
                "titleVersion": {"name": "12.00"},
                "teams": teams(shift),
                "map": {"name": "toy", "bounds": {"min": {"x": 0, "y": 0}, "max": {"x": 1000, "y": 1000}}},
            }
        ]
    }
    event = {
        "id": f"{kind}-{correlation}",
        "type": kind,
        "actor": actor or {"type": "game", "id": "g1"},
        "target": target or {"type": "x", "id": "x"},
        "includesFullState": full,
        "seriesState": state,
    }
    return {"occurredAt": T0.format(second), "correlationId": correlation, "events": [event]}


def who(pid, **delta):
    return {"type": "player", "id": pid, "stateDelta": {"round": delta}}


def feed():
    start = {"type": "round", "id": "round-1"}
    return [
        {
            "occurredAt": T0.format(0),
            "correlationId": "f",
            "events": [{"id": "f", "type": "grid-started-feed", "actor": {"id": "grid"}, "target": {"id": "feed"}}],
        },
        envelope(1, "game-started-round", "c1", target=start, full=True),
        envelope(5, "round-ended-freezetime", "c2", actor=start, full=True),
        envelope(7, "player-used-ability", "c3", who("5"), {"type": "ability", "id": "trapwire"}),
        envelope(8, "player-killed-player", "c4", who("0", weaponKills={"operator": 1}), who("6"), shift=50.0),
        # a technical pause: the kill is rolled back with the same correlation id
        envelope(9, "player-!killed-player", "c4", who("0"), who("6")),
        envelope(12, "player-killed-player", "c5", who("7", weaponKills={"vandal": 1}), who("1")),
        envelope(
            20,
            "team-won-round",
            "c6",
            {"type": "team", "id": "B"},
            {"id": "round-1", "state": {"teams": [{"winType": "opponentEliminated"}]}},
        ),
        envelope(21, "game-ended-round", "c7", target=start, full=True),
    ]


def supplement():
    pose = {"position": {"x": 510.0, "y": 905.0, "z": 120.0}, "view": {"x": 1.0, "y": 0.0, "z": 0.0}}
    frame = {"offset_ms": -10, **pose}
    cast = {"game_id": "g1", "frame_before": frame, "frame_after": None, "interpolated": pose, "quality": "ok", "player_id": "5"}
    return [
        cast | {"in_grid": True, "grid_event_id": "player-used-ability-c3", "ability": "trapwire", "occurred_at": T0.format(7)},
        cast | {"in_grid": False, "grid_event_id": None, "ability": "spycam", "occurred_at": T0.format(3)},
    ]


def test_rolled_back_events_disappear():
    out = flatten(Series.read("s", iter(feed())), supplement())
    assert [(k[4], k[9]) for k in out["kills"]] == [(1, "vandal")]


def test_round_is_complete():
    out = flatten(Series.read("s", iter(feed())), supplement())
    r = dict(zip(ROUND_FIELDS, out["rounds"][0], strict=True))
    assert (r["atk"], r["dfn"], r["winner"], r["win_type"]) == ("A", "B", "B", "opponentEliminated")
    assert r["t_live"] - r["t_start"] == 4000 and r["value_atk"] == 20000
    assert any("Operator" in row[6] for row in out["loadout"])


def test_casts_prefer_the_precise_pose_and_keep_buy_phase_setups():
    out = flatten(Series.read("s", iter(feed())), supplement())
    live, early = sorted(out["casts"], key=lambda c: -c[2])
    assert live[4] == "trapwire" and live[2] == 2000 and live[5:8] == (510.0, 905.0, 120.0)
    assert early[4] == "spycam" and early[2] == -2000 and early[-1] is False


def test_dead_players_leave_the_alive_mask():
    out = flatten(Series.read("s", iter(feed())), supplement())
    first, last = out["snaps"][0], out["snaps"][-1]
    assert first[3] == 0b1111111111
    assert last[3] == 0b1111111101  # seat 1 was killed; the rolled-back death of seat 6 does not count
