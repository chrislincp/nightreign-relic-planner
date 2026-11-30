"""Scan indexed Git blobs for likely local saves, player data, and credentials."""

from collections import Counter
from hashlib import sha256
from pathlib import Path
import re
import subprocess
import sys

REPOSITORY = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPOSITORY / "deploy"))
from release import PRIVATE_BYTES, contains_steam_id, looks_like_local_export

LOCAL_DIRECTORIES = {b".private", b"private", b".artifacts", b"test-results", b"playwright-report"}
LOCAL_FILENAME = re.compile(
    rb"^(?:\.env(?:$|[._-])|id_(?:rsa|dsa|ecdsa|ed25519)(?:$|[._-])|nr0000(?:$|[._-]))"
    rb"|\.(?:sl2|co2)[^.]*$|\.(?:sl2|co2|bak|pem|key|p12|pfx|log|zip|tar|gz|7z)(?:$|\.)",
)
PEM_PAYLOAD = re.compile(
    rb"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----\r?\n[A-Za-z0-9+/=]{16,}"
)


def risky_name(name):
    parts = name.lower().split(b"/")
    return (
        not LOCAL_DIRECTORIES.isdisjoint(parts)
        or LOCAL_FILENAME.search(parts[-1]) is not None
        or contains_steam_id(name)
    )


def content_issue(data):
    if data.startswith((b"BND3", b"BND4")):
        return "save container"
    if PEM_PAYLOAD.search(data) or any(
        not match[0].startswith(b"-----") for match in PRIVATE_BYTES.finditer(data)
    ):
        return "credential-shaped content"
    if contains_steam_id(data):
        return "player identifier"
    if looks_like_local_export(data):
        return "parsed save or planner export"
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        return "unreviewed binary"
    return "unreviewed binary" if b"\x00" in data else None


def git(repository, *args):
    return subprocess.check_output(["git", *args], cwd=repository)


def scan_tracked(repository):
    findings = Counter()
    scanned = 0
    for entry in git(repository, "ls-files", "--stage", "-z").split(b"\0"):
        if not entry:
            continue
        metadata, name = entry.split(b"\t", 1)
        mode, object_id, stage = metadata.split(b" ")
        if stage != b"0" or mode not in {b"100644", b"100755"}:
            findings["unreviewed Git entry type"] += 1
            continue
        scanned += 1
        if risky_name(name):
            findings["private path pattern"] += 1
            continue
        data = git(repository, "cat-file", "blob", object_id.decode("ascii"))
        # Only this reproducibly compiled, reviewed module is allowed in binary form.
        if name == b"src/domain/integrity/compare.wasm" and sha256(data).hexdigest() == (
            "50b2710872fb76d0b7ea525556756cb839db9f7af714585655ba700dbbfd1add"
        ):
            continue
        issue = content_issue(data)
        if issue:
            findings[issue] += 1
    return scanned, findings


if __name__ == "__main__":
    count, findings = scan_tracked(REPOSITORY)
    if findings:
        totals = ", ".join(f"{category} ({number})" for category, number in sorted(findings.items()))
        raise SystemExit(f"Tracked-file privacy check failed. {totals}")
    print(f"Checked indexed paths and contents for {count} tracked files")
