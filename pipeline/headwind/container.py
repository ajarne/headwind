"""Files for the browser: JSON, and the small container that carries arrays.

A container is gzip( u32 header length, JSON header, raw little-endian arrays ). web/src/data/container.ts reads it.
"""

from __future__ import annotations

import gzip
import json
import math

import numpy as np


def pack(path, meta: dict, arrays: dict[str, np.ndarray]) -> None:
    header, offset, blobs = [], 0, []
    for name, a in arrays.items():
        a = np.ascontiguousarray(a)
        blob = a.astype(a.dtype.newbyteorder("<")).tobytes()
        blob += b"\0" * (-len(blob) % 4)
        header.append({"name": name, "type": a.dtype.name, "shape": a.shape, "offset": offset})
        offset += len(blob)
        blobs.append(blob)
    head = to_json({"meta": meta, "arrays": header}).encode()
    head += b" " * (-len(head) % 4)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(gzip.compress(len(head).to_bytes(4, "little") + head + b"".join(blobs), 9, mtime=0))


def to_json(value, digits: int = 4) -> str:
    """Compact JSON a browser accepts: NumPy types become plain ones, NaN and infinity become null. Four decimals are
    plenty for what is drawn; what is quoted in a document as a rounded number needs more, or it gets rounded twice."""

    def plain(v):
        if isinstance(v, dict):
            return {k: plain(x) for k, x in v.items()}
        if isinstance(v, np.ndarray):
            return plain(v.tolist())
        if isinstance(v, list | tuple):
            return [plain(x) for x in v]
        if isinstance(v, np.integer):
            return int(v)
        if isinstance(v, float | np.floating):
            return round(float(v), digits) if math.isfinite(v) else None
        return v

    return json.dumps(plain(value), separators=(",", ":"), allow_nan=False)


def write_json(path, value, digits: int = 4) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(to_json(value, digits))
