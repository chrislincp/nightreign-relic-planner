"""Exercise the deployment Nginx routes on a loopback port."""

from contextlib import contextmanager
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

REPOSITORY = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPOSITORY / "deploy"))
from release import inspect_dist, smoke
from test_release import make_fixture, revision


def unused_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@contextmanager
def nginx_site(root, directory):
    nginx = os.environ.get("NGINX_BINARY", "nginx")
    mime_types = os.environ.get("NGINX_MIME_TYPES", "/etc/nginx/mime.types")
    port = unused_port()
    (root / "logs").mkdir()
    nginx_config = root / "nginx.conf"
    original = (REPOSITORY / "deploy" / "nginx-site.conf").read_text()
    mapping = original[: original.index("server {")]
    https_server = original[original.rindex("server {") :]
    server = https_server.replace("listen 443 ssl;", f"listen 127.0.0.1:{port};")
    server = re.sub(r"^    (listen \[::\]|ssl_).+\n", "", server, flags=re.MULTILINE)
    server = server.replace("/var/www/nightreign-relic-planner", str(directory))
    nginx_config.write_text(
        "daemon off;\n"
        f"pid \"{root / 'nginx.pid'}\";\n"
        "error_log stderr;\n"
        "events {}\n"
        "http {\n"
        f'    include "{mime_types}";\n'
        f'    client_body_temp_path "{root / "client-body"}";\n'
        f'    proxy_temp_path "{root / "proxy"}";\n'
        f'    fastcgi_temp_path "{root / "fastcgi"}";\n'
        f'    uwsgi_temp_path "{root / "uwsgi"}";\n'
        f'    scgi_temp_path "{root / "scgi"}";\n'
        "    access_log off;\n"
        f"{mapping}{server}\n"
        "}\n"
    )
    command = [nginx, "-p", str(root), "-c", str(nginx_config)]
    subprocess.run([*command, "-t"], check=True)
    with (root / "nginx.log").open("w+") as logfile:
        process = subprocess.Popen(command, stderr=logfile)
        try:
            url = f"http://127.0.0.1:{port}/"
            for _ in range(40):
                if process.poll() is not None:
                    raise RuntimeError("Nginx exited during startup")
                try:
                    with urlopen(url, timeout=1):
                        break
                except HTTPError:
                    break
                except URLError:
                    time.sleep(0.05)
            else:
                raise RuntimeError("Nginx did not start")
            yield url
        except Exception:
            logfile.seek(0)
            sys.stderr.write(logfile.read())
            raise
        finally:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


def check(dist, revision):
    _, samples = inspect_dist(dist, revision, require_wasm=False)
    with tempfile.TemporaryDirectory(prefix="nightreign-nginx-") as temporary:
        staging = Path(temporary)
        site = staging / "site"
        site.mkdir()
        with nginx_site(staging, site) as url:
            try:
                with urlopen(url, timeout=5):
                    raise ValueError("Nginx served a page before the first release")
            except HTTPError as error:
                if error.code != 503:
                    raise
            shutil.copytree(dist, site / "current")
            (site / "assets").symlink_to(site / "current" / "assets")
            smoke(dist, revision, url, require_wasm=False)
            (site / "current" / "download.json").write_text('{"drafts":[],"filters":[]}')
            try:
                with urlopen(url + "download.json", timeout=5):
                    raise ValueError("Nginx served an unlisted root file")
            except HTTPError as error:
                if error.code != 404:
                    raise
            with urlopen(url + "reference?tab=boss", timeout=5) as response:
                if response.read() != (dist / "index.html").read_bytes():
                    raise ValueError("public reference deep link did not serve the application")
                policy = response.headers.get("Content-Security-Policy", "")
                if "worker-src 'self' blob:" not in policy or "frame-ancestors 'none'" not in policy:
                    raise ValueError("missing local Worker and frame CSP")
                if response.headers.get("X-Content-Type-Options") != "nosniff":
                    raise ValueError("missing X-Content-Type-Options")
            try:
                with urlopen(Request(url, b"synthetic upload check", method="POST"), timeout=5):
                    raise ValueError("Nginx accepted a POST")
            except HTTPError as error:
                if error.code != 405:
                    raise
            for suffix in {".css", ".wasm"} - samples.keys():
                print(f"Static {suffix} MIME checked by isolated fixture. Build has no {suffix} file yet.")


if __name__ == "__main__":
    if sys.argv[1:] == ["--fixture"]:
        with tempfile.TemporaryDirectory(prefix="nightreign-nginx-fixture-") as temporary:
            synthetic_revision = revision(1)
            dist = make_fixture(Path(temporary) / "dist", synthetic_revision, 1)
            check(dist, synthetic_revision)
    else:
        check(Path(sys.argv[1]).resolve(), sys.argv[2])
