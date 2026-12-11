#!/usr/bin/env python3
"""miupa.jp ブログ生成。

2026-12-11以降、公開HTML（トップ／ブログ）は非公開WordPress（Blocksy）から
静的書き出ししたもの。通常の記事追加ではこのスクリプトを丸ごと実行しないこと
（WordPress版を旧HTMLで上書きする）。sitemap.xmlとllms.txtだけなら --meta-only。
運用手順の正本は作業側の wordpress-prototype-v2/OPERATIONS.md（公開リポジトリ外）。
以下は旧・静的HTML生成の手順（退避した本文の雛形作成等に使う）。

記事メタデータの正本は blog/posts.json。新しい記事を足す手順はこれだけ:

  1. blog/posts.json の posts に1件追加する。
     自サイト記事: {"slug": "2026-12-11-vba-study", "title": ..., "date": "2026-12-11",
                    "date_label": "2026年12月11日", "modified": "2026-12-11",
                    "category": "VBA勉強記録", "excerpt": ...}
     slug は 日付-短い英字。URL は https://miupa.jp/blog/<slug>/ になる。
     外部記事（note等）: slug の代わりに "url" と "external": "note" を書く。
  2. python3 scripts/build_blog.py --init-missing
     本文が無い自サイト記事には blog/<slug>/index.html の雛形を作る。
  3. 雛形の <!-- 本文 --> の中を書き、head の description を直す。
  4. python3 scripts/build_blog.py
     次を posts.json から一括で更新する（手で直さない）:
       blog/index.html（一覧）/ blog/feed.xml（RSS）/ トップの最新5件 /
       sitemap.xml のブログ分 / llms.txt のブログ分 / 各記事の前後リンク
  5. 変更ファイルを snapshot push する。

マーカー（この間は生成物なので手で編集しない）:
  index.html  <!-- blog:latest:start --> ... <!-- blog:latest:end -->
  sitemap.xml <!-- blog:start --> ... <!-- blog:end -->
  llms.txt    <!-- blog:start --> ... <!-- blog:end -->
  記事HTML    <!-- blog:pager:start --> ... <!-- blog:pager:end -->
"""
import argparse
import html
import json
import re
import sys
from datetime import datetime, timezone, timedelta
from email.utils import format_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://miupa.jp"
BLOG_TITLE = "ブログ"
BLOG_DESC = ("MiUPaのブログ。Chrome拡張や小さなツールの開発の話と、"
             "VBAエキスパート Excel VBA スタンダードの勉強記録を、日付順に置いています。")
GA = ('<script async src="https://www.googletagmanager.com/gtag/js?id=G-3Q0TK9GK8H"></script>'
      "<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}"
      "gtag('js',new Date());gtag('config','G-3Q0TK9GK8H');</script>")
FAVICON = ("<link rel=\"icon\" href=\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' "
           "viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%230F3562'/%3E"
           "%3Ctext x='32' y='44' font-family='sans-serif' font-size='34' font-weight='bold' "
           "fill='%23ffffff' text-anchor='middle'%3EM%3C/text%3E%3C/svg%3E\">")
RSS_LINK = (f'<link rel="alternate" type="application/rss+xml" title="MiUPa ブログ" '
            f'href="{SITE}/blog/feed.xml">')
JST = timezone(timedelta(hours=9))


def esc(s):
    return html.escape(s, quote=True)


def post_url(p):
    return p.get("url") or f"{SITE}/blog/{p['slug']}/"


def load_posts():
    data = json.loads((ROOT / "blog" / "posts.json").read_text(encoding="utf-8"))
    posts = data["posts"]
    for p in posts:
        for key in ("title", "date", "date_label", "category", "excerpt"):
            if not p.get(key):
                sys.exit(f"posts.json: {key} が無い記事があります: {p}")
        if not p.get("slug") and not p.get("url"):
            sys.exit(f"posts.json: slug か url が要ります: {p['title']}")
        datetime.strptime(p["date"], "%Y-%m-%d")
    slugs = [p["slug"] for p in posts if p.get("slug")]
    if len(slugs) != len(set(slugs)):
        sys.exit("posts.json: slug が重複しています")
    return sorted(posts, key=lambda p: p["date"], reverse=True)


def replace_between(path, start, end, body):
    s = path.read_text(encoding="utf-8")
    pat = re.compile(re.escape(start) + r".*?" + re.escape(end), re.S)
    if not pat.search(s):
        sys.exit(f"{path}: マーカー {start} が見つかりません")
    s = pat.sub(lambda _: start + body + end, s, count=1)
    path.write_text(s, encoding="utf-8")


def head(title, desc, url, og_type, jsonld, css):
    return f"""<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="color-scheme" content="light only">
<title>{esc(title)}</title><meta name="description" content="{esc(desc)}"><meta name="author" content="MiUPa"><meta name="robots" content="index,follow"><link rel="canonical" href="{url}">
<meta property="og:type" content="{og_type}"><meta property="og:url" content="{url}"><meta property="og:title" content="{esc(title)}"><meta property="og:description" content="{esc(desc)}"><meta property="og:site_name" content="MiUPa"><meta property="og:locale" content="ja_JP"><meta property="og:image" content="{SITE}/assets/images/og-image.jpg">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{esc(title)}"><meta name="twitter:description" content="{esc(desc)}"><meta name="twitter:image" content="{SITE}/assets/images/og-image.jpg">
{RSS_LINK}
<script type="application/ld+json">{json.dumps(jsonld, ensure_ascii=False)}</script>{GA}{FAVICON}<link rel="stylesheet" href="{css}">
</head><body>
<header class="site-bar"><a class="brand" href="{SITE}/">MiUPa</a><nav><a href="{SITE}/blog/">Blog</a><a href="{SITE}/#tools">Tools</a></nav></header>"""


def entry_html(p, latest=False, href=None):
    href = href or (post_url(p) if p.get("url") else f"{p['slug']}/")
    ext = ""
    attrs = ""
    if p.get("external"):
        ext = f' <span class="where">（{esc(p["external"])}）</span>'
        attrs = ' target="_blank" rel="noopener noreferrer"'
    cls = "entry latest" if latest else "entry"
    return (f'<article class="{cls}"><p class="when"><time datetime="{p["date"]}">{esc(p["date_label"])}</time>'
            f'<span class="cat">{esc(p["category"])}</span></p>'
            f'<div><h2><a href="{esc(href)}"{attrs}>{esc(p["title"])}</a>{ext}</h2>'
            f'<p>{esc(p["excerpt"])}</p></div></article>')


def build_index(posts):
    jsonld = {
        "@context": "https://schema.org", "@type": "Blog", "name": "MiUPa ブログ",
        "url": f"{SITE}/blog/", "description": BLOG_DESC, "inLanguage": "ja",
        "author": {"@type": "Person", "name": "MiUPa", "url": f"{SITE}/"},
        "blogPost": [{"@type": "BlogPosting", "headline": p["title"], "url": post_url(p),
                      "datePublished": p["date"], "articleSection": p["category"]}
                     for p in posts],
    }
    parts = [head(f"{BLOG_TITLE}｜開発とVBA勉強記録", BLOG_DESC, f"{SITE}/blog/",
                  "website", jsonld, "blog.css")]
    oldest = posts[-1]["date"]
    parts.append(
        f'<main><p class="date">{oldest[:4]}年{int(oldest[5:7])}月から{len(posts)}本</p>'
        f'<h1>{BLOG_TITLE}</h1><p class="author">MiUPa</p>\n'
        '<p class="intro">作ったものの話と、勉強の記録。新しいものが上です。</p>\n'
        '<p>VBAエキスパートのExcel VBA スタンダードを12月末に受ける予定で、'
        '予想問題の初回は60%と55%。8割に届くまでは申し込まず、その日の数字と間違えた問題をここに足しています。'
        '載せている問題は自作問題だけです。</p>\n')
    month = None
    for i, p in enumerate(posts):
        m = p["date"][:7]
        if m != month:
            month = m
            parts.append(f'<h2 class="month">{m[:4]}年{int(m[5:7])}月</h2>\n')
        parts.append(entry_html(p, latest=(i == 0)) + "\n")
    parts.append(f'<div class="foot"><p><a href="feed.xml">RSS</a>　'
                 f'<a href="https://note.com/miupa_" target="_blank" rel="noopener noreferrer">note</a>　'
                 f'<a href="{SITE}/">トップへ</a></p></div></main></body></html>\n')
    (ROOT / "blog" / "index.html").write_text("".join(parts), encoding="utf-8")


def build_rss(posts):
    items = []
    for p in posts:
        dt = datetime.strptime(p["date"], "%Y-%m-%d").replace(hour=12, tzinfo=JST)
        items.append(
            "  <item>\n"
            f"    <title>{esc(p['title'])}</title>\n"
            f"    <link>{esc(post_url(p))}</link>\n"
            f"    <guid isPermaLink=\"true\">{esc(post_url(p))}</guid>\n"
            f"    <pubDate>{format_datetime(dt)}</pubDate>\n"
            f"    <category>{esc(p['category'])}</category>\n"
            f"    <description>{esc(p['excerpt'])}</description>\n"
            "  </item>")
    newest = datetime.strptime(posts[0]["date"], "%Y-%m-%d").replace(hour=12, tzinfo=JST)
    feed = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n<channel>\n'
        "  <title>MiUPa ブログ</title>\n"
        f"  <link>{SITE}/blog/</link>\n"
        f'  <atom:link href="{SITE}/blog/feed.xml" rel="self" type="application/rss+xml"/>\n'
        f"  <description>{esc(BLOG_DESC)}</description>\n"
        "  <language>ja</language>\n"
        f"  <lastBuildDate>{format_datetime(newest)}</lastBuildDate>\n"
        + "\n".join(items) + "\n</channel>\n</rss>\n")
    (ROOT / "blog" / "feed.xml").write_text(feed, encoding="utf-8")


def build_top(posts):
    rows = []
    for p in posts[:5]:
        href = post_url(p) if p.get("url") else f"blog/{p['slug']}/"
        attrs = ' target="_blank" rel="noopener noreferrer"' if p.get("external") else ""
        where = f' <span class="post-where">（{esc(p["external"])}）</span>' if p.get("external") else ""
        rows.append(
            f'<article class="post-row"><p class="post-when"><time datetime="{p["date"]}">'
            f'{esc(p["date_label"])}</time><span class="post-cat">{esc(p["category"])}</span></p>'
            f'<div><h3><a href="{esc(href)}"{attrs}>{esc(p["title"])}</a>{where}</h3>'
            f'<p>{esc(p["excerpt"])}</p></div></article>')
    body = "\n" + "\n".join(rows) + "\n"
    replace_between(ROOT / "index.html", "<!-- blog:latest:start -->",
                    "<!-- blog:latest:end -->", body)


def build_sitemap(posts):
    def url(loc, lastmod, freq, pri):
        return (f"    <url>\n        <loc>{loc}</loc>\n        <lastmod>{lastmod}</lastmod>\n"
                f"        <changefreq>{freq}</changefreq>\n        <priority>{pri}</priority>\n    </url>")
    rows = [url(f"{SITE}/blog/", max(p.get("modified", p["date"]) for p in posts), "weekly", "0.8")]
    for p in reversed(posts):
        if p.get("slug"):
            rows.append(url(post_url(p), p.get("modified", p["date"]), "monthly", "0.7"))
    replace_between(ROOT / "sitemap.xml", "<!-- blog:start -->", "<!-- blog:end -->",
                    "\n" + "\n".join(rows) + "\n    ")


def build_llms(posts):
    rows = [f"- [ブログ]({SITE}/blog/): MiUPaのブログ。開発の話と、VBAエキスパート "
            "Excel VBA スタンダードの勉強記録（その日解いた問題、実際に間違えた自作問題と解説、"
            "初回正答率60%・55%などの実数）を日付順に置いています。RSS: "
            f"{SITE}/blog/feed.xml"]
    for p in posts:
        rows.append(f"  - [{p['title']}]({post_url(p)}): {p['date_label']}、{p['category']}。{p['excerpt']}")
    replace_between(ROOT / "llms.txt", "<!-- blog:start -->", "<!-- blog:end -->",
                    "\n" + "\n".join(rows) + "\n")


def build_pagers(posts):
    chrono = list(reversed(posts))  # 古い順
    for i, p in enumerate(chrono):
        if not p.get("slug"):
            continue
        path = ROOT / "blog" / p["slug"] / "index.html"
        if not path.exists():
            sys.exit(f"本文がありません: {path}（--init-missing で雛形を作れます）")

        def cell(q, label, cls=""):
            if q is None:
                return f'<div class="{cls}"></div>' if cls else "<div></div>"
            href = post_url(q) if q.get("url") else f"../{q['slug']}/"
            attrs = ' target="_blank" rel="noopener noreferrer"' if q.get("external") else ""
            return (f'<div class="{cls}"><span>{label}</span>'
                    f'<a href="{esc(href)}"{attrs}>{esc(q["title"])}</a></div>')

        older = chrono[i - 1] if i > 0 else None
        newer = chrono[i + 1] if i + 1 < len(chrono) else None
        body = (f'<nav class="pager">{cell(older, "前の記事")}'
                f'{cell(newer, "次の記事", "next")}</nav>')
        replace_between(path, "<!-- blog:pager:start -->", "<!-- blog:pager:end -->", body)


def init_missing(posts):
    for p in posts:
        if not p.get("slug"):
            continue
        path = ROOT / "blog" / p["slug"] / "index.html"
        if path.exists():
            continue
        url = post_url(p)
        title = f"{p['title']}｜{p['category']}"
        jsonld = {
            "@context": "https://schema.org", "@type": "BlogPosting",
            "headline": p["title"], "url": url, "description": p["excerpt"],
            "inLanguage": "ja", "datePublished": p["date"],
            "dateModified": p.get("modified", p["date"]),
            "articleSection": p["category"],
            "author": {"@type": "Person", "name": "MiUPa", "url": f"{SITE}/"},
            "publisher": {"@type": "Person", "name": "MiUPa", "url": f"{SITE}/"},
            "isPartOf": {"@type": "Blog", "name": "MiUPa ブログ", "url": f"{SITE}/blog/"},
        }
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(
            head(title, p["excerpt"], url, "article", jsonld, "../blog.css")
            + f'<main><p class="crumbs"><a href="{SITE}/">MiUPa</a> / '
              f'<a href="{SITE}/blog/">Blog</a></p><article>'
              f'<p class="date"><time datetime="{p["date"]}">{esc(p["date_label"])}</time>'
              f'　{esc(p["category"])}</p><h1>{esc(p["title"])}</h1><p class="author">MiUPa</p>\n'
              "<!-- 本文 -->\n<p>（本文を書く）</p>\n</article>\n"
              '<div class="foot"><!-- blog:pager:start --><!-- blog:pager:end -->'
              f'<p><a href="../">ブログの記事一覧へ</a></p></div></main></body></html>\n',
            encoding="utf-8")
        print(f"雛形を作成: {path.relative_to(ROOT)}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--meta-only", action="store_true",
                    help="sitemap.xmlとllms.txtのブログ分だけ更新する（WordPress運用時）")
    ap.add_argument("--init-missing", action="store_true",
                    help="本文が無い自サイト記事の雛形を作ってから生成する")
    args = ap.parse_args()
    posts = load_posts()
    if args.meta_only:
        build_sitemap(posts); build_llms(posts)
        print(f"ブログ{len(posts)}本で sitemap.xml / llms.txt のみ更新完了")
        return
    if args.init_missing:
        init_missing(posts)
    build_index(posts)
    build_rss(posts)
    build_top(posts)
    build_sitemap(posts)
    build_llms(posts)
    build_pagers(posts)
    print(f"ブログ{len(posts)}本で生成完了: 一覧 / RSS / トップ最新5件 / sitemap / llms.txt / 前後リンク")


if __name__ == "__main__":
    main()
