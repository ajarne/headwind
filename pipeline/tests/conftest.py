import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from headwind import terrain


def pytest_addoption(parser):
    parser.addoption("--write-contract", action="store_true", help="refresh the files the web tests compare with")


def make_terrain(floor: np.ndarray, opacity: np.ndarray | None = None, name: str = "toy") -> terrain.Terrain:
    """A terrain from a fine floor mask, without any telemetry."""
    h, w = floor.shape
    if opacity is None:
        opacity = np.where(floor, 0.0, 1.0).astype(np.float32)
    coarse = floor.reshape(h // 2, 2, w // 2, 2).sum((1, 3)) >= 2
    ys, xs = np.nonzero(coarse)
    ids = np.full(coarse.shape, -1, np.int32)
    ids[ys, xs] = np.arange(len(xs))
    nearest = terrain._nearest(np.kron(ids, np.ones((2, 2), np.int32)), 8)
    sight = terrain._sight_matrix(xs * 2.0 + 1, ys * 2.0 + 1, opacity.ravel().astype(np.float32), w, 140.0)
    return terrain.Terrain(name, 0.0, 0.0, floor, np.zeros((h, w), np.float32), opacity, xs, ys, nearest, sight)


@pytest.fixture
def two_rooms():
    """Two 20 x 20 m rooms joined by a 4 m wide, 10 m long corridor in the middle."""
    floor = np.zeros((44, 104), bool)
    floor[2:42, 2:42] = True
    floor[2:42, 62:102] = True
    floor[18:26, 42:62] = True
    return make_terrain(floor)
