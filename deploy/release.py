"""Pack and publish a checked Nightreign static build."""

import argparse
from contextlib import contextmanager
import fcntl
import gzip
from hashlib import sha256
import json
import os
from pathlib import Path, PurePosixPath
import re
import select
import shutil
import signal
import sys
import tarfile
import tempfile
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, build_opener


PRODUCTION_ROOT = Path("/var/www/nightreign-relic-planner")
PRODUCTION_URL = "https://nightreign.lincp94.com/"
SHA = re.compile(r"[0-9a-f]{40}\Z")
ROOT_FILES = frozenset({".release", "index.html", "third-party-notices.txt"})
ASSET_NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]*-[A-Za-z0-9_-]{8}\.(?:js|css|wasm)\Z")
PRIVATE_BYTES = re.compile(
    rb"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----"
    rb"|(?<![A-Za-z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Za-z0-9])"
    rb"|(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{82})(?![A-Za-z0-9_])"
)
STEAM_ID = re.compile(rb"(?<![A-Za-z0-9])7656[0-9]{13}(?![A-Za-z0-9])")
MAX_FILE_BYTES = 64 * 1024 * 1024
MAX_RELEASE_BYTES = 256 * 1024 * 1024
MAX_FILES = 4096
RELEASE_KEEP = 3
STATE_NAME = ".deploy-state.json"
PENDING_NAME = ".deploy-pending.json"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify_sha(value):
    require(isinstance(value, str) and SHA.fullmatch(value), "invalid Git SHA")
    return value


def safe_name(name):
    path = PurePosixPath(name)
    require(path.as_posix() == name and not path.is_absolute(), "noncanonical artifact path")
    require(
        name in ROOT_FILES or (path.parent == PurePosixPath("assets") and ASSET_NAME.fullmatch(path.name)),
        "artifact path is outside the static allowlist",
    )
    return path


def contains_steam_id(data):
    # Public individual accounts use this prefix, with the account number in the low 32 bits.
    return any(int(match[0]) >> 32 == 0x01100001 for match in STEAM_ID.finditer(data))


def looks_like_local_export(data):
    if not data.removeprefix(b"\xef\xbb\xbf").lstrip().startswith((b"{", b"[")):
        return False
    try:
        payload = json.loads(data)
    except (ValueError, RecursionError):
        return False

    pending = [payload]
    while pending:
        value = pending.pop()
        if isinstance(value, list):
            pending.extend(value)
        elif isinstance(value, dict):
            fields = value.keys()
            if (
                {"sourceHash", "slots", "writeCapability"} <= fields
                or {"sourceSaveFingerprint", "slotId", "orderedSlotAssignments"} <= fields
                or {"slotId", "name", "relics", "presets"} <= fields
                or {"stableInstanceId", "rawReference", "positiveEffects"} <= fields
                or {"drafts", "filters"} <= fields
            ):
                return True
            pending.extend(value.values())
    return False


def check_content(path):
    data = path.read_bytes()
    require(not data.startswith((b"BND3", b"BND4")), "save container in artifact")
    require(not PRIVATE_BYTES.search(data), "possible credential in artifact")
    require(not contains_steam_id(data), "possible player identifier in artifact")
    require(not looks_like_local_export(data), "possible local export in artifact")
    if path.suffix == ".wasm":
        require(data.startswith(b"\x00asm\x01\x00\x00\x00"), "invalid WASM module header")


def inspect_dist(dist, revision, require_wasm):
    verify_sha(revision)
    require(dist.is_dir() and not dist.is_symlink(), "missing dist directory")
    files = []
    size = 0
    for path in sorted(dist.rglob("*")):
        require(not path.is_symlink(), "symlink in dist")
        name = path.relative_to(dist).as_posix()
        if name == "assets":
            require(path.is_dir(), "assets must be a directory")
            continue
        safe_name(name)
        require(path.is_file(), "special file in dist")
        size += path.stat().st_size
        require(path.stat().st_size <= MAX_FILE_BYTES and size <= MAX_RELEASE_BYTES, "artifact exceeds size limit")
        require(len(files) < MAX_FILES, "artifact exceeds file count limit")
        check_content(path)
        files.append(path)
    require(dist / "index.html" in files, "missing index.html")
    require(dist / ".release" in files, "missing .release")
    require((dist / ".release").read_bytes() == f"{revision}\n".encode(), "artifact Git SHA does not match")
    samples = {}
    for file in files:
        if file.parent == dist / "assets":
            samples.setdefault(file.suffix, file)
    require(".js" in samples, "missing JS asset")
    if require_wasm:
        require(".css" in samples and ".wasm" in samples, "missing production CSS or WASM asset")
    return files, samples


def pack(dist, revision, archive, require_wasm):
    files, _ = inspect_dist(dist, revision, require_wasm)
    with archive.open("xb") as output, gzip.GzipFile(filename="", fileobj=output, mode="wb", mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode="w", format=tarfile.PAX_FORMAT) as bundle:
            for path in files:
                entry = tarfile.TarInfo(path.relative_to(dist).as_posix())
                entry.mode = 0o644
                entry.size = path.stat().st_size
                with path.open("rb") as source:
                    bundle.addfile(entry, source)
    print(f"Packed {len(files)} files for {revision}")


def unpack(archive, directory):
    require(archive.is_file() and not archive.is_symlink(), "missing deployment archive")
    require(archive.stat().st_size <= MAX_RELEASE_BYTES, "compressed artifact exceeds size limit")
    size = 0
    seen = set()
    with tarfile.open(archive, mode="r|gz") as bundle:
        for entry in bundle:
            path = safe_name(entry.name)
            require(entry.isfile() and not entry.issparse(), "archive contains a link or special file")
            require(path not in seen and len(seen) < MAX_FILES, "duplicate path or too many files")
            seen.add(path)
            size += entry.size
            require(0 <= entry.size <= MAX_FILE_BYTES and size <= MAX_RELEASE_BYTES, "archive exceeds size limit")
            destination = directory / path
            destination.parent.mkdir(parents=True, exist_ok=True)
            with bundle.extractfile(entry) as source, destination.open("xb") as target:
                shutil.copyfileobj(source, target)
            destination.chmod(0o644)


def verify_bundle(archive, revision, require_wasm):
    with tempfile.TemporaryDirectory(prefix="nightreign-verify-") as temporary:
        stage = Path(temporary)
        unpack(archive, stage)
        inspect_dist(stage, revision, require_wasm)
    print(f"Archive and manifest verified for {revision}")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def smoke(directory, revision, url, require_wasm):
    _, samples = inspect_dist(directory, revision, require_wasm)
    opener = build_opener(ProxyHandler({}), NoRedirect())
    opener.addheaders = [("User-Agent", "Nightreign-Relic-Planner-Release-Check/1.0 (+https://github.com/chrislincp/nightreign-relic-planner)")]

    def check(path, file, media_types, cache_control=None):
        with opener.open(url + path, timeout=8) as response:
            require(response.status == 200, f"unexpected HTTP status for /{path}")
            media_type = response.headers.get_content_type()
            require(media_type in media_types, f"unexpected MIME for /{path}: {media_type}")
            if cache_control:
                cache_tokens = response.headers.get("Cache-Control", "").split(",")
                require(cache_control in [token.strip() for token in cache_tokens], f"invalid cache policy for /{path}")
            expected = file.read_bytes()
            require(response.read(len(expected) + 1) == expected, f"content mismatch for /{path}")

    check("", directory / "index.html", {"text/html"})
    check("manual-builder", directory / "index.html", {"text/html"})
    check(".release", directory / ".release", {"text/plain"}, "no-store")
    asset_types = {
        ".js": {"application/javascript", "text/javascript"},
        ".css": {"text/css"},
        ".wasm": {"application/wasm"},
    }
    for suffix, accepted in asset_types.items():
        if suffix in samples:
            file = samples[suffix]
            check(f"assets/{file.name}", file, accepted, "immutable")
    try:
        with opener.open(url + "assets/missing-nightreign-verification.js", timeout=8):
            raise ValueError("missing static asset returned a page")
    except HTTPError as error:
        require(error.code == 404, "missing static asset did not return 404")
    print(f"Verified {revision} at {url}")


def verified_online(directory, revision, url, require_wasm):
    for attempt in range(3):
        try:
            smoke(directory, revision, url, require_wasm)
            return
        except (OSError, ValueError) as error:
            if attempt == 2:
                raise
            print(f"Verification retry after {error}", flush=True)
            time.sleep(1)


def ensure_directory(path):
    path.mkdir(exist_ok=True)
    require(path.is_dir() and not path.is_symlink(), "expected real release directory")


def read_json(path, default=None):
    require(not path.is_symlink(), "deployment state is a symlink")
    if not path.exists():
        return default
    require(path.is_file(), "invalid state file")
    return json.loads(path.read_text())


def write_json(path, value):
    fd, filename = tempfile.mkstemp(prefix=".state-", dir=path.parent)
    temporary = Path(filename)
    try:
        with os.fdopen(fd, "w") as stream:
            json.dump(value, stream)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def current_revision(root):
    current = root / "current"
    if not current.is_symlink():
        require(not current.exists(), "current is not a release symlink")
        return None
    target = current.readlink()
    require(target.parent == Path("releases"), "current points outside releases")
    revision = verify_sha(target.name)
    require((root / target).is_dir() and not (root / target).is_symlink(), "current target is invalid")
    return revision


def switch(root, revision):
    current_revision(root)
    if revision is None:
        (root / "current").unlink(missing_ok=True)
        return
    with tempfile.TemporaryDirectory(prefix=".switch-", dir=root) as temporary:
        link = Path(temporary) / "current"
        link.symlink_to(Path("releases") / revision)
        os.replace(link, root / "current")


def deploy_state(root):
    state = read_json(root / STATE_NAME, {"active": None, "retained": [], "order": [0, 0]})
    for revision in state["retained"]:
        verify_sha(revision)
    require(len(state["retained"]) <= RELEASE_KEEP, "invalid retention state")
    require(state["active"] is None or state["active"] in state["retained"], "invalid active state")
    require(len(state["order"]) == 2 and all(type(value) is int and value >= 0 for value in state["order"]), "invalid run order")
    return state


@contextmanager
def locked(root):
    descriptor = os.open(root / ".deploy.lock", os.O_CREAT | os.O_NOFOLLOW | os.O_RDWR, 0o600)
    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX)
        yield
    finally:
        os.close(descriptor)


def publish_assets(directory, shared):
    for file in (directory / "assets").iterdir():
        destination = shared / file.name
        if destination.exists() or destination.is_symlink():
            require(not destination.is_symlink() and destination.is_file(), "invalid shared asset destination")
            require(sha256(file.read_bytes()).digest() == sha256(destination.read_bytes()).digest(), "immutable asset name reused with different bytes")
        else:
            os.link(file, destination)


def recover(root, state, url, require_wasm):
    journal = read_json(root / PENDING_NAME)
    current = current_revision(root)
    if journal is None:
        require(current == state["active"], "current diverges from the verified deployment state")
        return
    candidate = verify_sha(journal["candidate"])
    previous = journal["previous"]
    if previous is not None:
        verify_sha(previous)
    require(current in {previous, candidate} and state["active"] in {previous, candidate}, "unexpected interrupted release state")
    if current != state["active"]:
        switch(root, state["active"])
    if state["active"] is not None:
        revision = state["active"]
        verified_online(root / "releases" / revision, revision, url, require_wasm)
    else:
        require(current_revision(root) is None, "failed to withdraw first release")
        print("First deployment withdrawn. No previous release was available.", flush=True)
    (root / PENDING_NAME).unlink()


def wait_for_browser(revision):
    print(f"READY {revision}", flush=True)
    readable, _, _ = select.select([sys.stdin], [], [], 120)
    require(readable and sys.stdin.readline(64) == f"accept {revision}\n", "browser verification did not approve the release")


def activate(root, state, target, revision, url, require_wasm, await_browser=False):
    write_json(root / PENDING_NAME, {"previous": state["active"], "candidate": revision})
    try:
        switch(root, revision)
        verified_online(root / "releases" / revision, revision, url, require_wasm)
        if await_browser:
            wait_for_browser(revision)
        write_json(root / STATE_NAME, target)
    except BaseException:
        recover(root, deploy_state(root), url, require_wasm)
        raise
    (root / PENDING_NAME).unlink()


def prune(root, retained):
    releases = root / "releases"
    kept_assets = set()
    for revision in retained:
        kept_assets.update(file.name for file in (releases / revision / "assets").iterdir())
    for path in releases.iterdir():
        if SHA.fullmatch(path.name) and path.name not in retained and path.is_dir() and not path.is_symlink():
            shutil.rmtree(path)
    for file in (root / "assets").iterdir():
        if ASSET_NAME.fullmatch(file.name) and file.name not in kept_assets and file.is_file() and not file.is_symlink():
            file.unlink()


def validate_target(root, url, local_test):
    if local_test:
        parsed = urlsplit(url)
        require(root.is_absolute() and root != PRODUCTION_ROOT, "invalid local test root")
        require(parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1"} and parsed.path == "/", "local test requires loopback URL")
        require(parsed.netloc == f"{parsed.hostname}:{parsed.port}" and not parsed.query and not parsed.fragment, "invalid local test URL")
    else:
        require(root == PRODUCTION_ROOT and url == PRODUCTION_URL, "unexpected production destination")
    require(root.is_dir() and root.resolve() == root, "deployment root must be an existing real directory")


def deploy(root, revision, archive, order, url, local_test, rollback=False, await_browser=False):
    verify_sha(revision)
    validate_target(root, url, local_test)
    require_wasm = not local_test
    with locked(root):
        ensure_directory(root / "releases")
        ensure_directory(root / "assets")
        state = deploy_state(root)
        recover(root, state, url, require_wasm)
        release = root / "releases" / revision
        if rollback:
            require(revision in state["retained"], "rollback requires a retained successful release")
            inspect_dist(release, revision, require_wasm)
            publish_assets(release, root / "assets")
            activate(root, state, {**state, "active": revision}, revision, url, require_wasm)
            return
        require(order > state["order"], "stale deployment run")
        with tempfile.TemporaryDirectory(prefix=".stage-", dir=root / "releases") as temporary:
            stage = Path(temporary)
            unpack(archive, stage)
            files, _ = inspect_dist(stage, revision, require_wasm)
            if release.exists() or release.is_symlink():
                if revision in state["retained"]:
                    existing, _ = inspect_dist(release, revision, require_wasm)
                    fresh_files = {file.relative_to(stage): sha256(file.read_bytes()).digest() for file in files}
                    existing_files = {file.relative_to(release): sha256(file.read_bytes()).digest() for file in existing}
                    require(fresh_files == existing_files, "release SHA already names different bytes")
                else:
                    require(release.is_dir() and not release.is_symlink(), "unsafe existing release path")
                    shutil.rmtree(release)
            if not release.exists():
                stage.chmod(0o755)
                os.replace(stage, release)
        retained = [revision, *[old for old in state["retained"] if old != revision]][:RELEASE_KEEP]
        try:
            publish_assets(release, root / "assets")
            activate(root, state, {"active": revision, "retained": retained, "order": order}, revision, url, require_wasm, await_browser)
        finally:
            if not (root / PENDING_NAME).exists():
                prune(root, deploy_state(root)["retained"])


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("pack", "smoke"):
        command = commands.add_parser(name)
        command.add_argument("dist", type=Path)
        command.add_argument("revision")
        if name == "pack":
            command.add_argument("output", type=Path)
        else:
            command.add_argument("url")
        command.add_argument("--require-wasm", action="store_true")
    audit = commands.add_parser("verify-bundle")
    audit.add_argument("archive", type=Path)
    audit.add_argument("revision")
    audit.add_argument("--require-wasm", action="store_true")
    for name in ("deploy", "rollback"):
        command = commands.add_parser(name)
        command.add_argument("root", type=Path)
        command.add_argument("revision")
        command.add_argument("url")
        command.add_argument("--local-test", action="store_true")
        if name == "deploy":
            command.add_argument("archive", type=Path)
            command.add_argument("run", type=int)
            command.add_argument("attempt", type=int)
            command.add_argument("--await-browser", action="store_true")
    args = parser.parse_args()
    if args.command == "pack":
        pack(args.dist, args.revision, args.output, args.require_wasm)
    elif args.command == "smoke":
        smoke(args.dist, args.revision, args.url, args.require_wasm)
    elif args.command == "verify-bundle":
        verify_bundle(args.archive, args.revision, args.require_wasm)
    else:
        order = [args.run, args.attempt] if args.command == "deploy" else None
        require(order is None or all(value > 0 for value in order), "invalid workflow run order")
        require(
            args.command != "deploy" or args.local_test or args.await_browser,
            "production activation requires the browser verification protocol",
        )
        os.umask(0o022)
        deploy(
            args.root,
            args.revision,
            getattr(args, "archive", None),
            order,
            args.url,
            args.local_test,
            rollback=args.command == "rollback",
            await_browser=getattr(args, "await_browser", False),
        )


def terminate(signum, _frame):
    raise SystemExit(128 + signum)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, terminate)
    signal.signal(signal.SIGHUP, terminate)
    try:
        main()
    except (ValueError, OSError, tarfile.TarError) as error:
        raise SystemExit(f"Release failed: {error}") from None
