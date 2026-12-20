"""Audit the shipped model against the raw tape with one paired draw per series."""

import json
from pathlib import Path
import numpy as np
from headwind.config import CACHE
from headwind.habits import Samples, Forecaster, score
from headwind.scouting import DAY


def run():
    with np.load(CACHE / "frozen.npz", allow_pickle=False) as archive:

        def read(k):
            fields = {key[len(k) + 1 :]: archive[key] for key in archive.files if key.startswith(k + "_")}
            return Samples(**fields, group=np.full(len(fields["when"]), ""))

        cal = archive["calendar"]
        start = cal[int(0.8 * len(cal))]
        test = archive["day"] >= start
        cut = (start - 3) * DAY
        assert archive["span"] < 3 * DAY
        agent, setup = read("agent"), read("setup")
        a, s = read("chance").take(test), read("given").take(test)
        p = Forecaster.learn(agent.take(agent.when < cut))(a) * Forecaster.learn(
            setup.take(setup.when < cut)
        )(s)
        tape = archive["sheet"][test]
        blocks = np.unique(archive["series"][test], return_inverse=True)[1]
        dates = int(len(np.unique(archive["day"][test])))

    def calc(q):
        safe = np.clip(q, 0.001, 0.999)
        loss = -s.next_hits * np.log(safe) - (s.next_rounds - s.next_hits) * np.log1p(-safe)
        error = np.abs(q - s.next_hits / s.next_rounds)
        assert np.isclose(loss.sum() / s.next_rounds.sum(), -score(q, s))
        return loss, error

    def metrics(q):
        loss, error = calc(q)
        return {"maePoints": float(100 * error.mean()), "logLoss": float(loss.sum() / s.next_rounds.sum())}

    logloss, mae = calc(p)
    raw, absolute = calc(tape)
    matrix = np.vstack(
        [
            np.bincount(blocks, v)
            for v in [logloss - raw, 100 * (mae - absolute), s.next_rounds, np.ones(len(p))]
        ]
    ).T
    rng = np.random.default_rng(550)
    draws = np.concatenate(
        [matrix[rng.integers(len(matrix), size=(250, len(matrix)))].sum(1) for _ in range(40)]
    )
    intervals = np.quantile(draws[:, :2] / draws[:, 2:], [0.025, 0.975], axis=0).T.tolist()
    result = dict(
        rows=len(p),
        series=len(matrix),
        dates=dates,
        tape=metrics(tape),
        headwind=metrics(p),
        logLossChange95=intervals[0],
        maePointChange95=intervals[1],
    )
    print(json.dumps(result, indent=2))
    Path("verification.json").write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    run()
