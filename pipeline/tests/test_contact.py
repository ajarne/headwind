import numpy as np
import pytest

from headwind import contact, terrain


@pytest.fixture
def toy_map(two_rooms, monkeypatch):
    zone = (two_rooms.xs > 20).astype(int) + (two_rooms.xs > 30).astype(int)
    monkeypatch.setattr(terrain, "load", lambda name: two_rooms)
    monkeypatch.setattr(terrain, "zones", lambda name: (zone, ["left", "corridor", "right"]))
    return two_rooms, zone


def simulate(t, truth, visits, seed=0):
    rng = np.random.default_rng(seed)
    here = rng.poisson(visits, truth.shape).astype(np.float32)
    return here, rng.binomial(here.astype(int), truth).astype(np.float32)


def test_recovers_place_and_time(toy_map):
    """The corridor is dangerous early and calms down, the rooms are quiet throughout."""
    t, zone = toy_map
    steps = 80
    truth = np.full((steps, t.spots), 0.002)
    truth[:, zone == 1] = np.where(np.arange(steps) < 20, 0.08, 0.01)[:, None]
    field = contact.fit("toy", *simulate(t, truth, 6.0), 1)
    middle = (t.xs > 23) & (t.xs < 28)
    assert field[5][middle].mean() == pytest.approx(0.08, rel=0.3)
    assert field[60][middle].mean() == pytest.approx(0.01, rel=0.4)
    assert field[:, t.xs < 15].mean() == pytest.approx(0.002, rel=0.3)


def test_loud_claims_need_evidence(toy_map):
    """Two fights in a zone nobody visits are not enough to call it dangerous; twenty are."""
    _, zone = toy_map
    here = np.where(zone == 1, 0.02, 4.0)[None].repeat(80, 0).astype(np.float32)
    fights = np.zeros_like(here)
    fights[::4, zone == 0] = 0.01
    door = np.flatnonzero(zone == 1)
    ceiling = 1 - 0.8**0.1
    fights[40, door[:2]] = 1.0
    assert contact.fit("toy", here, fights, 1)[40, door].max() <= ceiling + 1e-6
    fights[36:44, door[:3]] = 1.0
    assert contact.fit("toy", here, fights, 1)[40, door].max() > ceiling


def test_scores():
    here = np.array([[100.0, 100.0]])
    fights = np.array([[10.0, 40.0]])
    good, bad = np.array([[0.1, 0.4]]), np.array([[0.4, 0.1]])
    assert contact.log_loss(good, here, fights) < contact.log_loss(bad, here, fights)
    assert contact.auc(good, here, fights) == pytest.approx(1 - contact.auc(bad, here, fights))


def test_outcomes_count_moments_forecasts_and_fights_by_group_size():
    """Two rounds: in one a pair is found after three steps, in the other nobody."""
    cells = np.full((2, 5, 6, 2), 65535, np.uint16)
    cells[:, 0, :] = cells[:, 1, :] = (40, 40)  # the same place, so they are two
    cells[:, 2, :] = (400, 400)  # alone
    spots = np.where(cells[..., 0] != 65535, 0, -1).astype(np.int32)
    spots[:, 2] = 1
    found = np.zeros((2, 5), bool)
    found[0, :2] = True
    field = np.tile([0.2, 0.1], (6, 1))
    first, curves = np.array([3, 10**6]), np.array([(1.0, 1.0), (2.0, 1.0), (1, 1), (1, 1), (1, 1)])
    out = contact._outcomes(cells, spots, first, found, np.array([0, 1]), field, curves, np.array([0.15]), 2, 8.0, 2)
    alone, pair = out.sum(0)[0], out.sum(0)[1]
    assert alone[0].tolist() == pytest.approx([9, 0.9, 0])  # 3 + 6 moments at 10%
    assert pair[1].tolist() == pytest.approx([18, 18 * (1 - 0.8**2), 4])  # two players, found within the last two steps
