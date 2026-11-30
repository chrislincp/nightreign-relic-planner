"""Test release invariants using a synthetic static build and loopback HTTP."""

from contextlib import contextmanager
import fcntl
from hashlib import sha256
from io import BytesIO
import mimetypes
from pathlib import Path
import runpy
import select
import subprocess
import tarfile
import tempfile
from threading import Thread
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from release import deploy, inspect_dist, pack, smoke, unpack, write_json


privacy = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts" / "release-privacy.py"))


def revision(number):
    return f"{number:040x}"


def make_fixture(directory, sha, version):
    assets = directory / "assets"
    assets.mkdir(parents=True)
    (directory / "index.html").write_text(f"<!doctype html><title>Fixture {version}</title>")
    (directory / ".release").write_text(f"{sha}\n")
    (assets / f"index-{version:08d}.js").write_text(f"window.fixture = {version};")
    (assets / f"index-{version:08d}.css").write_text(f"body {{ z-index: {version}; }}")
    (assets / "module-00000000.wasm").write_bytes(b"\x00asm\x01\x00\x00\x00")
    return directory


@contextmanager
def serve(root, failed_revision=None):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_GET(self):
            request = urlsplit(self.path).path
            if request.startswith("/assets/"):
                file = root / request.lstrip("/")
                mime_type = mimetypes.guess_type(file.name)[0]
                cache = "public, max-age=31536000, immutable"
            elif request == "/.release":
                file = root / "current" / ".release"
                mime_type = "text/plain"
                cache = "no-store"
                if failed_revision is not None and file.is_file() and file.read_text().strip() == failed_revision:
                    self.send_error(503)
                    return
            else:
                file = root / "current" / "index.html"
                mime_type = "text/html"
                cache = "no-store"
            if not file.is_file():
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", mime_type)
            self.send_header("Cache-Control", cache)
            self.end_headers()
            self.wfile.write(file.read_bytes())

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            server.shutdown()
            thread.join()


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory(prefix="nightreign-release-")
        self.addCleanup(self.scratch.cleanup)
        self.working = Path(self.scratch.name).resolve()
        self.root = self.working / "site"
        self.root.mkdir()

    def bundle(self, number):
        sha = revision(number)
        source = make_fixture(self.working / f"dist-{number}", sha, number)
        archive = self.working / f"{number}.tar.gz"
        pack(source, sha, archive, require_wasm=True)
        return sha, source, archive

    def test_same_source_yields_byte_identical_artifact(self):
        sha, source, first = self.bundle(1)
        second = self.working / "repeat.tar.gz"
        pack(source, sha, second, require_wasm=True)
        self.assertEqual(sha256(first.read_bytes()).digest(), sha256(second.read_bytes()).digest())

    def test_reject_archive_traversal_links_duplicates_and_save_files(self):
        cases = {
            "traversal": ["../escaped"],
            "absolute": ["/escaped"],
            "backslash": ["a\\escaped"],
            "duplicate": ["index.html", "index.html"],
            "save": ["NR0000.sl2"],
            "private-name": ["config/.env"],
            "link": ["index.html"],
            "hardlink": ["index.html"],
        }
        for name, paths in cases.items():
            with self.subTest(name=name):
                archive = self.working / f"{name}.tar.gz"
                with tarfile.open(archive, "w:gz") as bundle:
                    for path in paths:
                        entry = tarfile.TarInfo(path)
                        if name in {"link", "hardlink"}:
                            entry.type = tarfile.SYMTYPE if name == "link" else tarfile.LNKTYPE
                            entry.linkname = "../escaped"
                            bundle.addfile(entry)
                        else:
                            entry.size = 1
                            bundle.addfile(entry, BytesIO(b"x"))
                destination = self.working / f"unpacked-{name}"
                destination.mkdir()
                with self.assertRaises(ValueError):
                    unpack(archive, destination)
                self.assertFalse((self.working / "escaped").exists())

    def test_reject_sensitive_artifact_content_and_missing_wasm(self):
        sha, source, _ = self.bundle(1)
        disguised = source / "assets" / "disguise-Aa0123z_.js"
        disguised.write_bytes(b"BND4 synthetic")
        with self.assertRaisesRegex(ValueError, "save container"):
            inspect_dist(source, sha, require_wasm=True)
        disguised.write_bytes(b"-----BEGIN OPENSSH PRIVATE KEY-----")
        with self.assertRaisesRegex(ValueError, "possible credential"):
            inspect_dist(source, sha, require_wasm=True)
        disguised.unlink()
        (source / "assets" / "module-00000000.wasm").unlink()
        with self.assertRaisesRegex(ValueError, "WASM asset"):
            inspect_dist(source, sha, require_wasm=True)

    def test_reject_unlisted_files_and_keep_public_notice(self):
        sha, source, _ = self.bundle(1)
        notice = source / "third-party-notices.txt"
        notice.write_text("Approved third-party notice\n")
        checked = self.working / "checked.tar.gz"
        pack(source, sha, checked, require_wasm=True)
        with tarfile.open(checked) as bundle:
            self.assertIn(notice.name, bundle.getnames())

        export = b'{"drafts":[{"name":"Synthetic draft"}],"filters":[]}'
        for name in ("download.json", "assets/download-Aa0123z_.json", "assets/unhashed.js"):
            with self.subTest(name=name):
                (source / name).write_bytes(export)
                refused = self.working / "refused.tar.gz"
                with self.assertRaisesRegex(ValueError, "outside the static allowlist"):
                    pack(source, sha, refused, require_wasm=True)
                self.assertFalse(refused.exists())
                (source / name).unlink()

        disguised = source / "assets" / "download-Aa0123z_.js"
        disguised.write_bytes(export)
        with self.assertRaisesRegex(ValueError, "possible local export"):
            inspect_dist(source, sha, require_wasm=True)

    def test_check_tracked_paths_and_content_without_reporting_raw_values(self):
        risky_name = privacy["risky_name"]
        content_issue = privacy["content_issue"]
        for name in (b"backup.SL2.backup", b"raw/.env.local", b"reports/.private/output.txt"):
            self.assertTrue(risky_name(name))
        for name in (
            b"tests/fixtures/planner-save.test.ts",
            b"src/domain/save/format.fixture.ts",
            b"data/nightreign-1.03.5.json",
        ):
            self.assertFalse(risky_name(name))

        synthetic_player_id = b"76561197" + b"960266000"
        synthetic_key = b"-----BEGIN OPENSSH PRIVATE KEY-----" + b"\n" + b"b" * 24
        self.assertEqual(content_issue(b"BND4 synthetic"), "save container")
        self.assertEqual(content_issue(b"account=" + synthetic_player_id), "player identifier")
        self.assertEqual(content_issue(synthetic_key), "credential-shaped content")
        self.assertEqual(content_issue(b'{"drafts":[],"filters":[]}'), "parsed save or planner export")
        self.assertEqual(content_issue(b"unknown\x00payload"), "unreviewed binary")
        self.assertIsNone(content_issue(b'documentation: "-----BEGIN OPENSSH PRIVATE KEY-----"'))
        self.assertIsNone(content_issue(b'{"dataVersion":"v1","effects":[{"effectId":11000}]}'))

    def test_retains_three_successes_and_old_assets_and_rejects_stale_run(self):
        with serve(self.root) as url:
            versions = [self.bundle(number) for number in range(1, 5)]
            for number, (sha, source, archive) in enumerate(versions, 1):
                deploy(self.root, sha, archive, [number, 1], url, local_test=True)
                smoke(source, sha, url, require_wasm=True)
            kept = sorted(path.name for path in (self.root / "releases").iterdir())
            self.assertEqual(kept, [revision(value) for value in (2, 3, 4)])
            for value in (2, 3, 4):
                self.assertTrue((self.root / "assets" / f"index-{value:08d}.js").is_file())
            self.assertFalse((self.root / "assets" / "index-00000001.js").exists())
            with self.assertRaisesRegex(ValueError, "stale"):
                deploy(self.root, versions[2][0], versions[2][2], [3, 4], url, local_test=True)
            deploy(self.root, revision(2), None, None, url, local_test=True, rollback=True)
            self.assertEqual((self.root / "current" / ".release").read_text().strip(), revision(2))
            with self.assertRaisesRegex(ValueError, "stale"):
                deploy(self.root, versions[2][0], versions[2][2], [3, 5], url, local_test=True)

    def test_http_failure_rolls_back_and_keeps_previous_release(self):
        first, _, first_archive = self.bundle(1)
        second, _, second_archive = self.bundle(2)
        with serve(self.root, failed_revision=second) as url, patch("release.time.sleep"):
            deploy(self.root, first, first_archive, [1, 1], url, local_test=True)
            with self.assertRaises(OSError):
                deploy(self.root, second, second_archive, [2, 1], url, local_test=True)
        self.assertEqual((self.root / "current" / ".release").read_text().strip(), first)
        self.assertFalse((self.root / "releases" / second).exists())
        self.assertFalse((self.root / "assets" / "index-00000002.js").exists())

    def test_first_browser_failure_withdraws_release(self):
        sha, _, archive = self.bundle(1)
        with serve(self.root) as url:
            result = self.run_browser_release(sha, archive, url, "")
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertIn(f"READY {sha}", result.stdout)
        self.assertIn("No previous release", result.stdout)
        self.assertFalse((self.root / "current").exists())

    def test_browser_approval_commits_and_bad_token_rolls_back(self):
        first, _, first_archive = self.bundle(1)
        second, _, second_archive = self.bundle(2)
        with serve(self.root) as url:
            accepted = self.run_browser_release(first, first_archive, url, f"accept {first}\n")
            rejected = self.run_browser_release(second, second_archive, url, f"accept {first}\n", version=2)
        self.assertEqual(accepted.returncode, 0, accepted.stdout)
        self.assertNotEqual(rejected.returncode, 0, rejected.stdout)
        self.assertEqual((self.root / "current" / ".release").read_text().strip(), first)

    def run_browser_release(self, sha, archive, url, token, version=1):
        cli = Path(__file__).resolve().with_name("release.sh")
        return subprocess.run(
            [
                "bash", str(cli), "deploy", str(self.root), sha, url, str(archive),
                str(version), "1", "--local-test", "--await-browser",
            ],
            input=token,
            encoding="utf-8",
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=15,
            check=False,
        )

    def test_publish_holds_mutex_until_browser_finishes(self):
        sha, _, archive = self.bundle(1)
        cli = Path(__file__).resolve().with_name("release.sh")
        with serve(self.root) as url:
            command = [
                "bash", str(cli), "deploy", str(self.root), sha, url, str(archive), "1", "1",
                "--local-test", "--await-browser",
            ]
            with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as pending:
                try:
                    self.assertTrue(select.select([pending.stdout], [], [], 5)[0])
                    self.assertIn(b"Verified", pending.stdout.readline())
                    self.assertEqual(pending.stdout.readline(), f"READY {sha}\n".encode())
                    with (self.root / ".deploy.lock").open("r+") as competitor:
                        with self.assertRaises(BlockingIOError):
                            fcntl.flock(competitor, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    pending.communicate(f"accept {sha}\n".encode(), timeout=10)
                    self.assertEqual(pending.returncode, 0)
                finally:
                    if pending.poll() is None:
                        pending.terminate()
                        pending.communicate(timeout=10)

    def test_recovers_interrupted_candidate_before_next_release(self):
        first, _, first_archive = self.bundle(1)
        second, _, second_archive = self.bundle(2)
        third, _, third_archive = self.bundle(3)
        with serve(self.root) as url:
            deploy(self.root, first, first_archive, [1, 1], url, local_test=True)
            stage = self.root / "releases" / second
            stage.mkdir()
            unpack(second_archive, stage)
            (self.root / "current").unlink()
            (self.root / "current").symlink_to(Path("releases") / second)
            write_json(self.root / ".deploy-pending.json", {"previous": first, "candidate": second})
            deploy(self.root, third, third_archive, [3, 1], url, local_test=True)
        self.assertEqual((self.root / "current" / ".release").read_text().strip(), third)
        self.assertFalse(stage.exists())
        self.assertFalse((self.root / ".deploy-pending.json").exists())

    def test_refuses_a_shared_asset_name_with_different_bytes(self):
        first, _, first_archive = self.bundle(1)
        second, source, _ = self.bundle(2)
        shared = source / "assets" / "module-00000000.wasm"
        shared.write_bytes(shared.read_bytes() + b"\x00\x01\x00")
        second_archive = self.working / "asset-conflict.tar.gz"
        pack(source, second, second_archive, require_wasm=True)
        with serve(self.root) as url:
            deploy(self.root, first, first_archive, [1, 1], url, local_test=True)
            with self.assertRaisesRegex(ValueError, "immutable asset name reused"):
                deploy(self.root, second, second_archive, [2, 1], url, local_test=True)
        self.assertEqual((self.root / "current" / ".release").read_text().strip(), first)


if __name__ == "__main__":
    unittest.main()
