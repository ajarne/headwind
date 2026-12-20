"""Read access to the extracted tables."""

from __future__ import annotations

import functools

import polars as pl

from .config import CACHE, DATA


def scan(name: str) -> pl.LazyFrame:
    return pl.scan_parquet(CACHE / "tables" / name / "*.parquet")


@functools.cache
def table(name: str) -> pl.DataFrame:
    return scan(name).collect()


@functools.cache
def games() -> pl.DataFrame:
    """One row per map played, with the date of its series."""
    index = pl.read_csv(DATA / "val" / "series.csv", schema_overrides={"series_id": pl.Utf8})
    dates = index.select("series_id", "event", date=pl.col("scheduled_start").str.slice(0, 10))
    return table("games").join(dates, on="series_id", how="left")


@functools.cache
def team_names() -> dict[str, str]:
    """Most recent name per team id, without GRID's numbering suffix such as ``MIBR (1)``."""
    teams = pl.read_csv(DATA / "meta" / "teams.csv", schema_overrides={"team_id": pl.Utf8}).filter(pl.col("title") == "val")
    clean = pl.col("name").str.replace(r" \(\d+\)$", "")
    return dict(teams.select("team_id", clean).iter_rows())


def map_rounds(name: str) -> pl.DataFrame:
    """Completed rounds of one map in chronological order. ``began`` is the start of the match on this map: whatever is
    said about a match may only use matches that began earlier, whichever side somebody started on."""
    on_map = games().filter(pl.col("map") == name).select("game_id", "map", "date", "event", "patch")
    return (
        table("rounds")
        .join(on_map, on="game_id")
        .filter(pl.col("t_live").is_not_null() & pl.col("winner").is_not_null())
        .with_columns(began=pl.col("t_start").min().over("series_id"))
        .sort("t_start")
    )
