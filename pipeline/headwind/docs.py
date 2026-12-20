"""Numbers in README.md and METHOD.md, straight from the track record.

A number is followed by a comment that says where it comes from and how it is written, which nobody sees on the rendered
page::

    46%<!--=habits.any.survival.sheet--> of rounds, 3,655<!--=passersBy.found:,.0f--> times

``headwind docs`` writes the current values in front of the comments, and tests/test_docs.py fails when one is out of
date. So the text can be wrong, but it cannot be wrong about a number.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from .config import REPO

RECORD = REPO / "web" / "public" / "record.json"
FILES = ("README.md", "METHOD.md", "AI_SHOWCASE.md")
QUOTE = re.compile(r"([^\s|(*]+)<!--=([\w./-]+)(?::([^>]+?))?-->")
OPEN = re.compile(r"<!-- TODO ([^:\n]*)")


def look_up(record: dict, path: str):
    """``a.b.0.c`` in nested dictionaries and lists."""
    value = record
    for key in path.split("."):
        value = value[int(key)] if isinstance(value, list) else value[key]
    return value


def filled(text: str, record: dict) -> str:
    """The text with current values. Formats are Python's, a whole percentage by default, and ``.1pt`` for points of a
    percentage without the sign."""

    def quote(match: re.Match) -> str:
        _, path, spec = match.groups()
        value = look_up(record, path)
        shown = format(100 * value, spec[:-2] + "f") if spec and spec.endswith("pt") else format(value, spec or ".0%")
        return f"{shown}<!--={path}{f':{spec}' if spec else ''}-->"

    return QUOTE.sub(quote, text)


def files() -> list[Path]:
    return [path for name in FILES if (path := REPO / name).exists()]


def update() -> None:
    record = json.loads(RECORD.read_text())
    for path in files():
        text = path.read_text()
        path.write_text(filled(text, record))
        missing = f", still to write: {', '.join(gaps)}" if (gaps := OPEN.findall(text)) else ""
        print(f"{path.name}: {len(QUOTE.findall(text))} numbers{missing}")
