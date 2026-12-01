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


# Exact reviewed blobs. Updating an illustration requires reviewing its new image bytes.
REVIEWED_BINARIES = {
    b"src/domain/integrity/compare.wasm": "50b2710872fb76d0b7ea525556756cb839db9f7af714585655ba700dbbfd1add",
    b"src/assets/heroes/duchess.webp": "e15fbfc305e40a69bf79645f24f73273ebb9b2ee4f7f2b1e34f63f147f04c7b8",
    b"src/assets/heroes/executor.webp": "1b1f4406302f577d8fd8fb3b65ad978278cd816d4297e7b92eb6f66b7e1e2b26",
    b"src/assets/heroes/guardian.webp": "3745faf6f9cc55c84fbb021ee460f371b04c4f3a60deb69f51e2d516792deb8e",
    b"src/assets/heroes/ironeye.webp": "3bcfc0e07b536284958f1861840526ec89f53d1a9285573bb478d6e031e58c70",
    b"src/assets/heroes/raider.webp": "d97f64b7bbaabc5a509213508145d4418889108992349b51afca0ae48a19b404",
    b"src/assets/heroes/recluse.webp": "ca0ad13dca37995f76a37c46c820df7d7a75cb427069231b170b78bca1c954db",
    b"src/assets/heroes/revenant.webp": "771d7c5b8b5140f279c0f8bdf506f8b65fb925ef1e488812bf68b4e3b86c0396",
    b"src/assets/heroes/scholar.webp": "ad47288ae5bac6b1752732acb3873ac4dd2e44b5373751d55dfd69773e009c58",
    b"src/assets/heroes/undertaker.webp": "20992b0d7f8ec7d07e37a64990c8ffd9d3c6561b883003cdc6aada78b64441c4",
    b"src/assets/heroes/wylder.webp": "f56a5a90c7ccaa13b3b36e115b62dc9b2768c8a9b25627dc1b4cb9fae8242d21",
}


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
        if name in REVIEWED_BINARIES and sha256(data).hexdigest() == REVIEWED_BINARIES[name]:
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
