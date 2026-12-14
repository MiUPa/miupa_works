#!/usr/bin/env python3
"""Prepare review pages for shared inline comments without touching production by default.

Default output is a staging copy in /tmp. In-place use is deliberately guarded:
it needs --allow-in-place and, for Firebase mode, a filled firebase-config.js.
"""

import argparse
import pathlib
import re
import shutil
import sys

HERE = pathlib.Path(__file__).resolve().parent
SOURCE = HERE.parent
HOWTO = (
    '<div class="howto"><strong>気になる部分を選択してください。</strong>'
    '選択範囲の上に出る「コメント」から、その場所に公開コメントを残せます。'
    '黄色い部分を押すとスレッドが開きます。図にもコメントできます。</div>'
)


def transform(html: str, page_id: str, section: int, prefix: str, mode: str, test: bool) -> str:
    if "shared-comments/comments.js" in html:
        raise ValueError(f"{page_id}: already transformed")
    html = re.sub(r'<div class="howto">.*?</div>', HOWTO, html, count=1, flags=re.S)
    html = re.sub(
        r'<button id="selbtn".*?<aside id="panel"[^>]*></aside>\s*',
        "",
        html,
        count=1,
        flags=re.S,
    )
    # Remove only the old Google-Form inline script, not GA or KaTeX.
    html, removed = re.subn(
        r"<script>\s*\(function\(\)\{'use strict';\s*var ENDPOINT=.*?</script>\s*",
        "",
        html,
        count=1,
        flags=re.S,
    )
    if removed != 1:
        raise ValueError(f"{page_id}: old comment script not found exactly once")
    attrs = (
        f'data-page-id="{page_id}" data-section="{section}" '
        f'data-comments-mode="{mode}"' + (' data-comments-test="1"' if test else "")
    )
    html = html.replace("<body>", f"<body {attrs}>", 1)
    html = html.replace(
        "</head>",
        f'<link rel="stylesheet" href="{prefix}shared-comments/comments.css">\n</head>',
        1,
    )
    html = html.replace(
        "</body>",
        f'<script type="module" src="{prefix}shared-comments/comments.js"></script>\n</body>',
        1,
    )
    return html


def pages(root: pathlib.Path):
    yield root / "index.html", "index", 0, ""
    for section in range(1, 61):
        page_id = f"s{section:02d}"
        yield root / page_id / "index.html", page_id, section, "../"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dest", type=pathlib.Path, default=pathlib.Path("/tmp/statistics-jun1-review-shared"))
    parser.add_argument("--mode", choices=("mock", "firebase"), default="mock")
    parser.add_argument("--test", action="store_true", help="disable client cooldowns for local UI tests")
    parser.add_argument("--force", action="store_true", help="replace an existing staging destination")
    parser.add_argument("--allow-in-place", action="store_true")
    args = parser.parse_args()

    dest = args.dest.expanduser().resolve()
    source = SOURCE.resolve()
    in_place = dest == source
    if in_place and not args.allow_in_place:
        parser.error("refusing in-place output without --allow-in-place")
    if in_place and args.mode == "firebase":
        config = (HERE / "firebase-config.js").read_text(encoding="utf-8")
        if re.search(r"export const firebaseConfig\s*=\s*null\s*;", config):
            parser.error("refusing production transform: firebase-config.js is still null")
    if in_place and args.mode == "mock":
        parser.error("refusing mock mode in production")

    if not in_place:
        if dest.exists():
            if not args.force:
                parser.error(f"destination exists: {dest} (use --force for staging)")
            if dest in (pathlib.Path("/"), pathlib.Path.home(), source):
                parser.error("unsafe destination")
            shutil.rmtree(dest)
        shutil.copytree(source, dest, ignore=shutil.ignore_patterns("shared-comments"))
        assets = dest / "shared-comments"
        assets.mkdir()
        for name in ("comments.css", "comments.js", "firebase-config.js"):
            shutil.copy2(HERE / name, assets / name)

    count = 0
    for path, page_id, section, prefix in pages(dest):
        original = path.read_text(encoding="utf-8")
        path.write_text(transform(original, page_id, section, prefix, args.mode, args.test), encoding="utf-8")
        count += 1
    print(f"transformed={count} mode={args.mode} dest={dest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
