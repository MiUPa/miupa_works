#!/usr/bin/env python3
"""Run the shared-comment UI against a mock staging copy in headless Chromium."""

import functools
import http.server
import pathlib
import re
import shutil
import subprocess
import sys
import threading

HERE = pathlib.Path(__file__).resolve().parent
SHARED = HERE.parent
STAGING = pathlib.Path("/tmp/statistics-jun1-review-shared-test")
PROFILE = pathlib.Path("/tmp/statistics-jun1-review-chrome-profile")


def chrome() -> pathlib.Path:
    matches = sorted((pathlib.Path.home() / ".cache/ms-playwright").glob("chromium_headless_shell-*/**/chrome-headless-shell"))
    if not matches:
        raise SystemExit("chrome-headless-shell not found")
    return matches[-1]


def prepare() -> None:
    subprocess.run(
        [sys.executable, str(SHARED / "transform_pages.py"), "--dest", str(STAGING),
         "--mode", "mock", "--test", "--force"],
        check=True,
    )
    shutil.copy2(HERE / "ui-test.js", STAGING / "shared-comments/ui-test.js")
    for page in ("s31", "s32"):
        path = STAGING / page / "index.html"
        html = path.read_text(encoding="utf-8")
        # The UI test must not depend on analytics or a CDN.
        html = re.sub(r'<script async src="https://www\.googletagmanager\.com[^>]*></script><script>.*?</script>', "", html, flags=re.S)
        html = re.sub(r'<link rel="stylesheet" href="https://cdn\.jsdelivr\.net/npm/katex[^>]*>', "", html)
        html = re.sub(r'<script src="https://cdn\.jsdelivr\.net/npm/katex[^>]*></script>', "", html)
        html = html.replace(
            "</body>",
            '<script type="module" src="../shared-comments/ui-test.js"></script>\n</body>',
            1,
        )
        path.write_text(html, encoding="utf-8")


def run_chrome(url: str, size: str) -> str:
    result = subprocess.run(
        [str(chrome()), "--no-sandbox", "--disable-gpu", f"--user-data-dir={PROFILE}",
         f"--window-size={size}", "--virtual-time-budget=12000", "--dump-dom", url],
        text=True, capture_output=True, timeout=60,
    )
    match = re.search(r'<pre id="test-results">(.*?)</pre>', result.stdout, flags=re.S)
    if not match:
        raise SystemExit(f"test results missing for {url}\n{result.stderr[-3000:]}\n{result.stdout[-3000:]}")
    import html as html_lib
    return html_lib.unescape(match.group(1))


def main() -> int:
    prepare()
    if PROFILE.exists():
        shutil.rmtree(PROFILE)
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(STAGING))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    port = server.server_address[1]
    try:
        desktop = run_chrome(f"http://127.0.0.1:{port}/s31/", "1400,900")
        print("DESKTOP\n" + desktop)
        mobile = run_chrome(f"http://127.0.0.1:{port}/s32/?mobile=1", "390,844")
        print("MOBILE\n" + mobile)
    finally:
        server.shutdown()
    return 1 if "FAIL " in desktop + mobile else 0


if __name__ == "__main__":
    sys.exit(main())
