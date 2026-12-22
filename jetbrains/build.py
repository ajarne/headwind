"""Builds the plugin with the compiler and the libraries of an installed JetBrains IDE, tests it, and tries it in that IDE.

    python3 jetbrains/build.py /Applications/WebStorm.app             # build and test, nothing is started
    python3 jetbrains/build.py /Applications/WebStorm.app --verify    # and let the IDE inspect documents with planted mistakes
    python3 jetbrains/build.py /Applications/WebStorm.app --verifier verifier-cli-1.411-all.jar
                                                                      # and let JetBrains' plugin verifier compare it with the IDE

``--verify`` starts the IDE without a window and with settings of its own in a temporary folder. The IDE must have been
opened once before, so that its terms are accepted. The reports go to jetbrains/evidence.
"""

from __future__ import annotations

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

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
VERSION = ET.parse(HERE / "resources/META-INF/plugin.xml").getroot().findtext("version")
CORE = ("Json.java", "Receipts.java")
DOCUMENTS = ("README.md", "METHOD.md", "AI_SHOWCASE.md")

#: A small project with planted mistakes: what the IDE has to find in every document, and nothing else.
RECORD = {"miss": {"tape": 0.178, "ours": 0.1223}, "rounds": 16477, "wins": [0.5, 0.44]}
PLANTED = {
    "right.md": (
        "The miss fell from 18<!--=miss.tape:.0pt--> to 12<!--=miss.ours:.0pt--> points over 16,477<!--=rounds:,.0f--> rounds.\n"
        "A coin has 50%<!--by hand-->, `99%` is code and 44%<!--=wins.1--> has the format of the settings.\n",
        [],
    ),
    "stale.md": (
        "The miss fell to 11<!--=miss.ours:.0pt--> points, 45%<!--=wins.1--> of the time, in 16,470<!--=rounds:,.0f--> rounds.\n",
        ["The record says 12, not 11", "The record says 44%, not 45%", "The record says 16,477, not 16,470"],
    ),
    "nowhere.md": (
        "It is 12<!--=miss.theirs:.0pt--> or 7<!--=wins.7:.0pt-->.\n",
        ["The record has no number at miss.theirs", "The record has no number at wins.7"],
    ),
    "loose.md": (
        "We were 12.2 points off, and right in 44% of the cases.\n",
        ["Where does 12.2 points come from?", "Where does 44% come from?"],
    ),
    "notes.md": ("Not in the list of the settings: 45%<!--=wins.1--> and 12%.\n", []),
}
SETTINGS = "record = results/record.json\ndefault = .0%\nfiles = right.md, stale.md, nowhere.md, loose.md\n"


def require(condition: object, message: str) -> None:
    if not condition:
        raise SystemExit(message)


def compile_java(jdk: Path, sources: list[Path], output: Path, classpath: list[Path]) -> None:
    path = os.pathsep.join(map(str, classpath))
    options = ["--release", "21", "-encoding", "UTF-8", "-proc:none", *(["-cp", path] if path else [])]
    subprocess.run([jdk / "javac", *options, "-d", output, *sorted(sources)], check=True)


def package(classes: Path) -> bytes:
    """The jar in the zip that an IDE installs. The same files give the same bytes everywhere, so nothing is compressed."""
    folders = (classes, HERE / "resources")
    files = {p.relative_to(f).as_posix(): p.read_bytes() for f in folders for p in f.rglob("*") if p.is_file()}
    return zipped({"receipts/lib/receipts.jar": zipped(files)})


def zipped(files: dict[str, bytes]) -> bytes:
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        for name, content in sorted(files.items()):
            info = zipfile.ZipInfo(name)
            info.external_attr = 0o100644 << 16
            archive.writestr(info, content, compress_type=zipfile.ZIP_STORED)
    return stream.getvalue()


def inspect(ide: Path, plugin: bytes, project: Path, sandbox: Path) -> tuple[dict[str, list[str]], str]:
    """What the IDE says about every document of a project, and its log."""
    plugins, report = sandbox / "plugins", sandbox / "report"
    shutil.rmtree(report, ignore_errors=True)
    if not plugins.exists():
        with zipfile.ZipFile(io.BytesIO(plugin)) as archive:
            archive.extractall(plugins)
    info = next(p for p in (ide / "product-info.json", ide / "Resources/product-info.json") if p.exists())
    product = json.loads(info.read_text())
    # settings of its own, so nothing changes for the person who works in this IDE
    options = sandbox / "ide.vmoptions"
    usual = (info.parent / product["launch"][0]["vmOptionsFilePath"]).resolve().read_text()
    paths = [f"-Didea.{part}.path={sandbox / part}" for part in ("config", "plugins", "system", "log")]
    options.write_text("\n".join([usual.rstrip(), *paths, ""]))
    run = subprocess.run(
        [ide / "bin/inspect.sh", project, HERE / "tests/Receipts.xml", report, "-v2"],
        cwd=sandbox,
        env={**os.environ, f"{product['envVarBaseName']}_VM_OPTIONS": str(options)},
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        timeout=600,
        check=False,
    )
    require(run.returncode == 0, run.stdout[-3000:])
    require('shortName="StaleNumber"' in (report / ".descriptions.xml").read_text(), "The IDE did not load the plugin")
    found: dict[str, list[str]] = {}
    for file in ("StaleNumber.xml", "LooseNumber.xml"):
        for problem in ET.parse(report / file).getroot() if (report / file).exists() else ():
            found.setdefault(Path(problem.findtext("file")).name, []).append(problem.findtext("description"))
    return found, run.stdout


def verify(ide: Path, plugin: bytes, sandbox: Path) -> None:
    project = sandbox / "project"
    (project / "results").mkdir(parents=True)
    (project / "results/record.json").write_text(json.dumps(RECORD))
    (project / ".receipts").write_text(SETTINGS)
    for name, (text, _) in PLANTED.items():
        (project / name).write_text(text)
    found, log = inspect(ide, plugin, project, sandbox)
    for name, (_, expected) in PLANTED.items():
        require(sorted(found.get(name, [])) == sorted(expected), f"{name}: {found.get(name)} instead of {expected}")
    planted = sum(len(expected) for _, expected in PLANTED.values())
    print(f"The IDE found the {planted} planted mistakes and nothing else")

    documents = sandbox / "documents"
    documents.mkdir()
    for name in (".receipts", *DOCUMENTS):
        shutil.copy(REPO / name, documents)
    (documents / "web/public").mkdir(parents=True)
    shutil.copy(REPO / "web/public/record.json", documents / "web/public")
    ours, _ = inspect(ide, plugin, documents, sandbox)
    require(not ours, f"Our own documents: {ours}")
    print("It has nothing to say about the documents of this repository")

    evidence = HERE / "evidence"
    evidence.mkdir(exist_ok=True)
    lines = [line for line in log.splitlines() if line.startswith(("Starting up", "Inspecting with", "Done"))]
    lines += ["", *(f"{name}: {message}" for name in PLANTED for message in found.get(name, []))]
    text = "\n".join(lines).replace(str(sandbox), "<temporary folder>") + "\n"
    (evidence / "verified.txt").write_text(text)


def compare(ide: Path, jdk: Path, verifier: Path, plugin: Path, sandbox: Path) -> None:
    """JetBrains' plugin verifier, the check of their Marketplace. It reads the plugin and the IDE and starts neither."""
    report = sandbox / "verifier"
    command = [jdk / "java", f"-Dplugin.verifier.home.dir={sandbox / 'cache'}", "-jar", verifier, "check-plugin", plugin, ide]
    options = ["-offline", "-runtime-dir", jdk.parent, "-verification-reports-dir", report]
    run = subprocess.run([*command, *options], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False)
    verdicts = sorted(report.rglob("verification-verdict.txt"))
    require(run.returncode == 0 and verdicts, run.stdout[-3000:])
    for file in verdicts:
        verdict = file.read_text().strip()
        # next to it lie lists of uses of deprecated, experimental and internal API, if there are any
        also = [other.stem for other in sorted(file.parent.glob("*usages*.txt"))]
        print(f"{file.relative_to(report).parts[0]}: {verdict}", *also, sep=", " if also else "")
        require(verdict == "Compatible" and not also, "The plugin does not fit this IDE")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("ide", type=Path, help="an installed JetBrains IDE of 2026.2 or later")
    parser.add_argument("--verify", action="store_true", help="also let the IDE inspect documents with planted mistakes")
    parser.add_argument(
        "--verifier", type=Path, metavar="JAR", help="JetBrains' plugin verifier: compare the plugin with the IDE"
    )
    args = parser.parse_args()
    ide = args.ide.expanduser().resolve()
    ide = ide / "Contents" if (ide / "Contents/bin").is_dir() else ide
    jdk = next((p for p in (ide / "jbr/Contents/Home/bin", ide / "jbr/bin") if (p / "javac").is_file()), None)
    require(jdk, f"No Java compiler in {ide}. It comes with the IDEs of 2026.2 and later.")
    with tempfile.TemporaryDirectory(prefix="receipts-") as folder:
        sandbox = Path(folder).resolve()
        source = HERE / "src/dev/headwind/receipts"
        core, classes = sandbox / "core", sandbox / "classes"
        compile_java(jdk, [*(source / name for name in CORE), *(HERE / "tests").rglob("*.java")], core, [])
        record = REPO / "web/public/record.json"
        test = [jdk / "java", "-cp", core, "dev.headwind.receipts.ReceiptsTest"]
        subprocess.run([*test, record, ".0%", *(REPO / name for name in DOCUMENTS)], check=True)
        compile_java(jdk, list(source.glob("*.java")), classes, sorted((ide / "lib").rglob("*.jar")))
        plugin = package(classes)
        release = HERE / "release" / f"receipts-{VERSION}.zip"
        release.parent.mkdir(exist_ok=True)
        release.write_bytes(plugin)
        print(f"{release.relative_to(REPO)}, {len(plugin):,} bytes, SHA-256 {hashlib.sha256(plugin).hexdigest()}")
        if args.verifier:
            compare(ide, jdk, args.verifier.expanduser().resolve(), release, sandbox)
        if args.verify:
            verify(ide, plugin, sandbox)


if __name__ == "__main__":
    main()
