"""Run the public browser smoke while the SSH release process holds its lock."""

import asyncio
import os
import signal
import sys


async def run_browser(url):
    public_env = {key: value for key, value in os.environ.items() if not key.startswith("DEPLOY_")}
    public_env["PLAYWRIGHT_BASE_URL"] = url
    browser = await asyncio.create_subprocess_exec(
        "pnpm", "test:e2e:production", env=public_env, start_new_session=True,
    )
    try:
        return await asyncio.wait_for(browser.wait(), 90) == 0
    except (TimeoutError, asyncio.CancelledError):
        try:
            os.killpg(browser.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        await browser.wait()
        raise


async def verify(revision, url, connection):
    remote = await asyncio.create_subprocess_exec(
        *connection, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
    )
    accepted = False
    try:
        while line := await asyncio.wait_for(remote.stdout.readline(), 90):
            sys.stdout.buffer.write(line)
            sys.stdout.buffer.flush()
            if line == f"READY {revision}\n".encode():
                if not await run_browser(url):
                    break
                remote.stdin.write(f"accept {revision}\n".encode())
                await remote.stdin.drain()
                accepted = True
                break
    finally:
        remote.stdin.close()
        remaining, _ = await asyncio.wait_for(remote.communicate(), 90)
        sys.stdout.buffer.write(remaining)
        sys.stdout.buffer.flush()
    return accepted and remote.returncode == 0


if __name__ == "__main__":
    if not asyncio.run(verify(sys.argv[1], sys.argv[2], sys.argv[3:])):
        raise SystemExit("Production release or browser smoke failed")
