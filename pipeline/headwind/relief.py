"""Draw a map as a plaster model: floor plan, smoothed heights, soft light from the north-west."""

from __future__ import annotations

import cv2
import numpy as np

from . import terrain

PX = 8  #: pixels per metre


def ground_plan(t: terrain.Terrain) -> np.ndarray:
    """Floor as drawn: edges that fray because hardly anyone stands there are trimmed, real walls and crates stay."""
    floor = t.floor.astype(np.uint8)
    zone, labels = terrain.zones(t.name)
    spawns = np.isin(zone, [i for i, label in enumerate(labels) if label.endswith("spawn")])
    around = np.where(t.nearest >= 0, spawns[t.nearest], False).astype(np.uint8)
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    floor |= cv2.morphologyEx(floor, cv2.MORPH_CLOSE, disc) & around
    for value, least in ((0, 5), (1, 200)):  # specks of wall in the open, specks of floor outside
        count, specks, stats, _ = cv2.connectedComponentsWithStats((floor == value).astype(np.uint8), connectivity=4)
        small = np.zeros(count, bool)
        small[1:] = stats[1:, cv2.CC_STAT_AREA] < least
        floor[small[specks]] = 1 - value
    return floor


def outline(t: terrain.Terrain) -> list[dict]:
    """Floor plan as rings in metres. Holes are the blocks of wall inside the map."""
    up = cv2.resize(ground_plan(t) * 255, None, fx=4, fy=4, interpolation=cv2.INTER_CUBIC)
    mask = (cv2.GaussianBlur(up, (0, 0), 2.2) > 127).astype(np.uint8)
    rings, tree = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    out = []
    for ring, (_, _, _, parent) in zip(rings, tree[0], strict=True):
        if cv2.contourArea(ring) < 64:
            continue
        points = cv2.approxPolyDP(ring, 1.1, True)[:, 0] / 8
        out.append({"hole": bool(parent >= 0), "points": np.round(points, 2).tolist()})
    return out


def calm(height: np.ndarray, floor: np.ndarray) -> np.ndarray:
    """Altitudes without the bumps left by single casts in mid-jump."""
    known = floor.astype(np.float32)
    for _ in range(8):  # spread the edge outwards so that filters near walls only see floor
        total, count = cv2.blur(height * known, (3, 3)), cv2.blur(known, (3, 3))
        fresh = (known < 0.5) & (count > 1e-3)
        height = np.where(fresh, total / np.maximum(count, 1e-6), height).astype(np.float32)
        known = np.maximum(known, fresh)
    return cv2.GaussianBlur(cv2.medianBlur(cv2.medianBlur(height, 5), 5), (0, 0), 0.9)


def relief(t: terrain.Terrain) -> np.ndarray:
    """A plaster model photographed from above, in soft light from the north-west. BGRA."""
    plan = ground_plan(t)
    h, w = t.shape
    size = (w * PX // 2, h * PX // 2)
    up = cv2.resize(plan.astype(np.float32), size, interpolation=cv2.INTER_CUBIC)
    edge = cv2.GaussianBlur(up, (0, 0), 2.0)
    floor = np.clip((edge - 0.5) * 5 + 0.5, 0, 1)
    height = cv2.resize(calm(t.height, t.floor), size, interpolation=cv2.INTER_CUBIC)
    filled = np.zeros((h, w), np.uint8)
    rings, _ = cv2.findContours(plan, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    cv2.drawContours(filled, rings, -1, 1, cv2.FILLED)
    inside = cv2.GaussianBlur(cv2.resize(filled.astype(np.float32), size, interpolation=cv2.INTER_CUBIC), (0, 0), 2.0)
    inside = np.clip((inside - 0.5) * 5 + 0.5, 0, 1)
    solid = np.clip(inside - floor, 0, 1)
    top = height + solid * 3.0
    soft = cv2.GaussianBlur(height, (0, 0), 1.2)
    slope = np.clip(1 + (cv2.Sobel(soft, cv2.CV_32F, 1, 0) + cv2.Sobel(soft, cv2.CV_32F, 0, 1)) * 0.20, 0.8, 1.05)
    shade = np.ones_like(height)
    for k in range(1, 15):  # sun shadows: march towards the light
        moved = cv2.warpAffine(top, np.float32([[1, 0, k * 1.6], [0, 1, k * 1.6]]), size)
        shade = np.minimum(shade, 1 - 0.20 * np.clip(moved - height - k * 0.2, 0, 1))
    shade = cv2.GaussianBlur(shade, (0, 0), 1.6)
    nook = 1 - 0.20 * np.clip(cv2.GaussianBlur(solid + (1 - inside), (0, 0), 7) - 0.12, 0, 1)
    paper, ink, block = (np.array(c, np.float32) for c in ((255, 253, 250), (74, 46, 22), (231, 218, 205)))
    low, high = np.percentile(t.height[t.floor], (2, 98))
    tint = np.clip((height - low) / max(high - low, 1), 0, 1)
    light = (slope * shade * nook * (0.94 + 0.06 * tint))[..., None]
    rgb = (paper * light + ink * (1 - light)) * floor[..., None] + block * (1 - floor[..., None])
    rim = np.clip(1 - np.abs(edge - 0.5) * 3.2, 0, 1)[..., None] * inside[..., None]
    rgb = rgb * (1 - 0.55 * rim) + ink * 0.55 * rim
    return np.dstack([np.clip(rgb, 0, 255), inside * 255]).astype(np.uint8)
