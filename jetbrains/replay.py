"""Generate the self-contained evidence viewer from the plugin's verified files."""

import argparse
import base64
import hashlib
import json
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

from check import ROOT, RELEASE, fixtures


def build():
    evidence = ROOT / "evidence"
    digest = hashlib.sha256((ROOT / "release" / RELEASE).read_bytes()).hexdigest()
    assert digest in (evidence / "check.log.txt").read_text()
    with tempfile.TemporaryDirectory() as tmp:
        cards = Path(tmp) / "cards"
        expected = fixtures(cards)
        reports = ["HeadwindCall.xml", "HeadwindPreviewTest.xml"]
        inspection, actions = [(evidence / n).read_bytes() for n in reports]
        findings = {e.findtext("file").split("/")[-1]: e for e in ET.fromstring(inspection)}
        assert (
            set(findings) == set(expected) and len(findings) == 20 and len(list(cards.glob("*.json"))) == 29
        )
        assert all(text in findings[k].findtext("description") for k, text in expected.items())
        checks = [e.findtext("description") for e in ET.fromstring(actions)]
        assert len(checks) == 10 and all(c.startswith("PASS") for c in checks)
        fault = findings["changed.headwind.json"]
        assert fault.findtext("line") == "25" and fault.findtext("highlighted_element") == '"A"'

        def text(stem):
            return (cards / (stem + ".headwind.json")).read_text(encoding="utf8")

        for stem in ("changed", "corrected", "restore", "restored", "below"):
            assert text(stem) == (evidence / (stem + ".headwind.json")).read_text(encoding="utf8")
        assert text("changed").replace('"call": "A"', '"call": "B"') == text("corrected")
        restored = (
            text("restore")
            .replace('"chancePct": 20', '"chancePct": 58')
            .replace('"call": "B"', '"call": "A"')
        )
        assert json.loads(restored) == dict(
            json.loads(text("harbour")), note=json.loads(text("restore"))["note"]
        )

        assert restored == text("restored")
        stress = (evidence / "stress.headwind.json").read_text(encoding="utf8")
        assert stress == restored.replace('"chancePct": 58', '"chancePct": 0').replace('"call": "A"', '"call": "B"')
        target = json.loads(stress)
        held, better = target["routes"]
        assert held["absent"] - better["absent"] == 409
        assert target["chancePct"] == 0 and target["call"] == better["site"] == "B"

        def marker(part):
            return next(c for c in checks if part in c)

        states = [
            ["changed", text("changed"), fault.findtext("description")],
            ["corrected", text("corrected"), marker("Set call to B")],
            ["restore", text("restore"), marker("from 20%")],
            ["restored", restored, marker("from 20%")],
            ["below", text("below"), marker("Only chancePct")],
            ["stress", stress, marker("Stress-test A at 0% — B saves 4.09 points")],
        ]
        payload = json.dumps(states, ensure_ascii=False).replace("<", r"\u003c")
        view = (ROOT / "replay.template.html").read_text(encoding="utf8").replace("@@DATA@@", payload)
        for file in reports:
            view = view.replace("@@" + file + "@@", base64.b64encode((evidence / file).read_bytes()).decode())
        return view.replace("@@HASH@@", digest)


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--check", action="store_true")
    page = ROOT.parent / "web/public/webstorm.html"
    result = build().encode("utf-8")
    if args.parse_args().check:
        if result != page.read_bytes():
            raise SystemExit("Evidence out of date. Run python jetbrains/replay.py.")
    else:
        page.write_bytes(result)
    print("Recorded practice cards, editor markers, inspection and installer digest agree.")
