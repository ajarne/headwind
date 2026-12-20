"""Build the local plugin with the installed IDE's SDK, then optionally exercise WebStorm in isolation."""

import argparse
import hashlib
import io
import json
import os
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SAMPLE = ROOT.parent / "examples/harbour.headwind.json"
ENC = "utf-8"
RELEASE = "Headwind-Call-Check-1.2.0.zip"


def zip_bytes(files):
    """Fixed entry order, timestamps and permissions. Include only project-owned files."""
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        for name, blob in sorted(files.items()):
            info = zipfile.ZipInfo(name)
            info.external_attr = 0o100644 << 16
            archive.writestr(info, blob, compress_type=zipfile.ZIP_DEFLATED)
    return stream.getvalue()


def package(classes, resources):
    files = {}
    for folder, suffixes in [(classes, {".class"}), (resources, {".html", ".template", ".xml", ".svg"})]:
        for path in folder.rglob("*"):
            if path.is_file() and path.suffix in suffixes:
                files[path.relative_to(folder).as_posix()] = path.read_bytes()
    return zip_bytes(files)


def compile_java(jdk, output, sources, classpath):
    subprocess.run(
        [
            jdk / "javac",
            "--release",
            "21",
            "-encoding",
            "UTF-8",
            "-proc:none",
            "-cp",
            os.pathsep.join(map(str, classpath)),
            "-d",
            output,
            *sorted(sources),
        ],
        check=True,
    )


def fixtures(folder):
    """Each deliberately broken card should produce the named finding. Others must remain clear."""
    folder.mkdir(parents=True)
    master = json.loads(SAMPLE.read_text(encoding=ENC))
    expected = {}

    def add(name, issue=None, **changes):
        filename = name + ".headwind.json"
        data = json.dumps({**master, **changes}, ensure_ascii=False, indent=2) + "\n"
        (folder / filename).write_text(data, encoding=ENC)
        if issue:
            expected[filename] = issue

    shutil.copyfile(SAMPLE, folder / "harbour.headwind.json")
    add("changed", "At 20% setup chance, call B.", chancePct=20)
    add("corrected", chancePct=20, call="B")
    add("restore", chancePct=20, call="B", note="Keep this note · 走路 🧭")
    add("restored", note="Keep this note · 走路 🧭")
    add("same-site", chancePct=70, note="Hold the cross.")
    add("below", chancePct=40, call="B")
    add("above", chancePct=41, call="A")
    add(
        "three",
        routes=[*master["routes"], {"site": "C", "contact": 3221, "absent": 3221, "present": 3221}],
        call="C",
    )
    add("hits", "for hits", hits=97)
    add("rounds", "for rounds", rounds=0, hits=0)
    add("forecast", "for forecastPct", forecastPct=101)
    add("chance", "for chancePct", chancePct=0.25)
    add("private", "Only practice cards", practice=False)
    add("note", "one line", note="First\nSecond")
    add("separator", "one line", note="First\u2028Second")
    add("direction", "one line", note="Entry \u202eB")
    add("long", "maximum length 180", note="x" * 181)
    add("unknown", "Unexpected field", extra=0)
    add("short", "Compare two or three", routes=master["routes"][:1])
    first, second = master["routes"]
    add("duplicate-site", "once per site", routes=[first, first])
    add("surcharge", "add only", routes=[first, {**second, "present": 4900}])
    add("contact", "for contact", routes=[{**first, "contact": -1}, second])
    data = SAMPLE.read_text(encoding=ENC)
    (folder / "fraction.headwind.json").write_text(
        data.replace('"chancePct": 58', '"chancePct": 58.0000000000000001'), encoding=ENC
    )
    expected["fraction.headwind.json"] = "for chancePct"
    (folder / "exponent.headwind.json").write_text(
        data.replace('"chancePct": 58', '"chancePct": 0e2147483648').replace('"call": "A"', '"call": "B"'),
        encoding=ENC,
    )
    expected["exponent.headwind.json"] = "for chancePct"
    (folder / "multibyte.headwind.json").write_text(
        data.replace('"note": ""', '"note": "' + "歩" * 100 + '"').ljust(16300), encoding=ENC
    )
    expected["multibyte.headwind.json"] = "16,384 bytes"
    (folder / "missing.headwind.json").write_text(data.replace('  "version": 1,\n', ""), encoding=ENC)
    expected["missing.headwind.json"] = "Missing fields"
    (folder / "duplicate.headwind.json").write_text(
        data.replace('"hits": 56', '"hits": 56, "hits": 56'), encoding=ENC
    )
    expected["duplicate.headwind.json"] = "Duplicate field"
    (folder / "ordinary.json").write_text('{"chancePct": -5}', encoding=ENC)
    return expected


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def verify(ide, jdk, cp, production, sandbox, out):
    probe = ROOT / "tests/probe"
    classes = sandbox / "probe-classes"
    compile_java(jdk, classes, probe.rglob("*.java"), [*cp, sandbox / "classes"])
    plugins = sandbox / "plugins"
    with zipfile.ZipFile(production) as built:
        built.extractall(plugins)
    test_jar = plugins / "Probe/lib/test.jar"
    test_jar.parent.mkdir(parents=True)
    test_jar.write_bytes(package(classes, probe))
    project = sandbox / "project"
    cards = project / "cards"
    expected = fixtures(cards)
    report = sandbox / "report"
    options = sandbox / "webstorm.vmoptions"
    base = next(
        (p for p in (ide / "bin/webstorm.vmoptions", ide / "bin/webstorm64.vmoptions") if p.is_file()), None
    )
    require(base, "Missing WebStorm VM options")
    settings = [base.read_text(encoding=ENC)]
    settings.extend(f"-Didea.{part}.path={sandbox / part}" for part in ["config", "plugins", "system", "log"])
    settings.extend(["-XX:ActiveProcessorCount=1", "-Xmx1400m", ""])
    options.write_text("\n".join(settings), encoding=ENC)
    cmd = [ide / "bin/inspect.sh", project, ROOT / "tests/Headwind.xml", report, "-v2", "-d", cards]
    run = subprocess.run(
        cmd,
        check=False,
        cwd=sandbox,
        env={**os.environ, "WEBIDE_VM_OPTIONS": str(options), "WEBSTORM_VM_OPTIONS": str(options)},
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        timeout=240,
    )
    if run.returncode:
        raise SystemExit(run.stdout[-1500:])
    log = (sandbox / "log/idea.log").read_text(encoding=ENC, errors="replace")
    require("dev.headwind.callcheck" in log, "WebStorm did not load the sandbox plugin")
    descriptions = (report / ".descriptions.xml").read_text(encoding=ENC)
    require('shortName="HeadwindCall"' in descriptions, "Headwind inspection missing")
    problems = ET.parse(report / "HeadwindCall.xml").getroot()
    test = ET.parse(report / "HeadwindPreviewTest.xml").getroot()
    markers = sorted(element.findtext("description") for element in test)
    require(
        len(markers) == 10 and all(t.startswith("PASS") for t in markers), f"Live preview or gutter check failed: {markers}"
    )
    actual = {Path(p.findtext("file")).name: p.findtext("description") for p in problems}
    require(len(problems) == len(expected) and actual.keys() == expected.keys(), f"Unexpected findings: {actual}")
    for name, message in expected.items():
        require(message in actual[name], f"Wrong finding for {name}: {actual[name]}")
    for item in cards.glob("*.json"):
        require(item.name in run.stdout, f"Could not confirm inspection of {item.name}")
    print(
        f"PASS   WebStorm checked {len(list(cards.glob('*.json')))} fixtures and found exactly {len(expected)} issues"
    )
    for marker in markers:
        print(marker)

    proof = out / "evidence"
    proof.mkdir(exist_ok=True)
    for name in ("HeadwindCall.xml", "HeadwindPreviewTest.xml"):
        data = (report / name).read_bytes()
        require(bytes(str(sandbox), ENC) not in data and b"file:///" not in data, "Report includes absolute paths")
        (proof / name).write_bytes(data)
    for stem in ("changed", "corrected", "restore", "restored", "below"):
        name = stem + ".headwind.json"
        shutil.copyfile(cards / name, proof / name)
    # The test-only inspection compared the entire proposed edit to this exact transformation.
    result = (cards / "restored.headwind.json").read_text(encoding=ENC)
    result = result.replace('"chancePct": 58', '"chancePct": 0').replace('"call": "A"', '"call": "B"')
    (proof / "stress.headwind.json").write_text(result, encoding=ENC)
    lines = [
        line
        for line in run.stdout.splitlines()
        if line.startswith(("Starting up WebStorm", "Inspecting with", "Analyzing code", "Done."))
    ]
    lines = [s.replace(str(sandbox), "<temporary directory>") for s in lines]
    lines += ["", f"Expected findings matched: {len(expected)}", *markers]
    (proof / "verified.txt").write_text("\n".join(lines) + "\n", encoding=ENC)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("webstorm", type=Path, help="Local WebStorm.app or WebStorm installation directory")
    parser.add_argument("--out", type=Path, default=ROOT / "build", help="Build and test results directory")
    parser.add_argument("--verify", action="store_true", help="Run the real inspector in a temporary IDE sandbox")
    args = parser.parse_args()
    ide = args.webstorm.expanduser().resolve()
    if (ide / "Contents/bin").is_dir():
        ide /= "Contents"
    jdk = ide / "jbr/Contents/Home/bin" if (ide / "jbr/Contents/Home/bin").is_dir() else ide / "jbr/bin"
    require((jdk / "javac").is_file(), "Need WebStorm 2026.3 with bundled JBR 25 javac")
    cp = [ide / "lib/*", ide / "plugins/json/lib/*"]
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="headwind-check-") as path:
        sandbox = Path(path).resolve()
        classes = sandbox / "classes"
        compile_java(jdk, classes, (ROOT / "src").rglob("*.java"), cp)
        tests = sandbox / "test-classes"
        compile_java(jdk, tests, [ROOT / "tests/RouteScoreTest.java"], [classes])
        subprocess.run(
            [jdk / "java", "-cp", os.pathsep.join([str(classes), str(tests)]), "dev.headwind.RouteScoreTest"],
            check=True,
        )
        plugin = zip_bytes({"Headwind/lib/headwind.jar": package(classes, ROOT / "resources")})
        archive = out / RELEASE
        archive.write_bytes(plugin)
        print(f"Built  {RELEASE}  SHA-256 {hashlib.sha256(plugin).hexdigest()}", flush=True)
        if args.verify:
            verify(ide, jdk, cp, archive, sandbox, out)


if __name__ == "__main__":
    main()
