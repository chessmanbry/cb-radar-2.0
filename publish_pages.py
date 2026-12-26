"""Commit only a checked, static Vite build to a separate Pages ref."""
import json
import subprocess
from pathlib import Path

SITE = Path(__file__).resolve().parent / "market" / "dist"
REF = "refs/heads/codex/pages"


def git(*args, content=None):
    return subprocess.check_output(["git", *args], input=content).decode().strip()


def tree(files):
    return git("mktree", content="".join(
        f"{mode} {sha}\t{name}\n" for name, (mode, sha) in files.items()
    ).encode())


def blob(data):
    return "100644 blob", git("hash-object", "-w", "--stdin", content=data)


def build():
    payload = json.loads((SITE / "snapshot.json").read_text())
    assert len(payload["stocks"]) > 1000 and payload["events"] and payload["calendar"]
    assert payload.keys() <= {"stocks", "day", "events", "calendar", "research", "riskModel"}
    assert all(s.keys() <= {"market", "name", "bars", "bonds", "eligibility", "risk", "owners"}
               for s in payload["stocks"].values())
    quotes = json.loads((SITE / "quotes.json").read_text())
    assert set(quotes) <= {"markets", "brokers"} and quotes["markets"]
    for market in quotes["markets"].values():
        assert set(market) == {"day", "bars"} and len(market["bars"]) >= 600
    files = {}
    assets = {}
    for path in SITE.rglob("*"):
        if path.is_symlink():
            raise ValueError("Cannot publish links")
        if not path.is_file():
            continue
        content = path.read_bytes()
        if any(value in content for value in (b"PRIVATE KEY---", b"@gmail.com", b"ghp_", b"client_secret")):
            raise ValueError(f"Check {path.name} for non-public fields")
        if path.parent == SITE and path.name in {"index.html", "sitemap.xml", "snapshot.json", "radar.svg", "quotes.json"}:
            files[path.name] = blob(content)
        elif path.parent == SITE / "assets" and path.suffix in {".js", ".css"}:
            assets[path.name] = blob(content)
        else:
            raise ValueError(f"Unexpected output {path.name}")
    files[".nojekyll"] = blob(b"")
    files["assets"] = ("040000 tree", tree(assets))
    return tree(files)


if __name__ == "__main__":
    current = git("rev-parse", "--verify", "-q", REF) if subprocess.run(
        ["git", "show-ref", "--verify", "--quiet", REF]).returncode == 0 else ""
    commit = git("-c", "user.email=231539729+chessmanbry@users.noreply.github.com",
                 "commit-tree", build(), *(["-p", current] if current else []),
                 "-m", "Publish CB Radar stock research site")
    git("update-ref", REF, commit, current)
    print(commit)
