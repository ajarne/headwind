"""Run from either checkout with Python 3.11+. Pass the WebStorm app and the First Clear root."""

import argparse
import shutil
import tempfile
from pathlib import Path
from xml.etree import ElementTree

import build


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ide", type=Path)
    parser.add_argument("first_clear", type=Path)
    args = parser.parse_args()
    ide = args.ide.resolve()
    if (ide / "Contents/bin").is_dir():
        ide /= "Contents"
    plugin = (build.HERE / "release" / f"receipts-{build.VERSION}.zip").read_bytes()
    with tempfile.TemporaryDirectory(prefix="pair-") as work:
        sandbox = Path(work)
        project = sandbox / "project"
        expected = {}
        for slug, source, before, after in [
            ("headwind", build.REPO, "18", "17"),
            ("first-clear", args.first_clear.resolve(), "1.75", "1.74"),
        ]:
            settings = (source / ".receipts").read_text()
            config = dict(row.split(" = ", 1) for row in settings.splitlines() if " = " in row and not row.startswith("#"))
            for case in ("original", "edited"):
                folder = project / slug / case
                record = folder / config["record"]
                record.parent.mkdir(parents=True)
                shutil.copy(source / config["record"], record)
                (folder / ".receipts").write_text(settings)
                for name in config["files"].split(", "):
                    text = (source / name).read_text()
                    if case == "edited" and name == "README.md":
                        key = before + "<!--="
                        build.require(key in text, "Expected annotated figure missing")
                        text = text.replace(key, after + "<!--=", 1)
                        expected[f"{slug}/{case}/{name}"] = f"The record says {before}, not {after}"
                    (folder / name).write_text(text)
        build.inspect(ide, plugin, project, sandbox)
        found = []
        for report in ("StaleNumber.xml", "LooseNumber.xml"):
            path = sandbox / "report" / report
            if path.exists():
                for problem in ElementTree.parse(path).getroot():
                    filename = "/".join(problem.findtext("file").split("/")[-3:])
                    found.append((filename, problem.findtext("description")))
        for filename, message in sorted(found):
            print(filename, message)
        build.require(sorted(found) == sorted(expected.items()), "Unexpected findings")
        print("Both changed claims were caught. No findings on the originals.")


if __name__ == "__main__":
    main()
