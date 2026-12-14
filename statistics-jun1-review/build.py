#!/usr/bin/env python3
"""Build the inline-review page from the statistics jun1 note markdown.

Paragraph anchors are content hashes (s<section>-<hash8>) so edits to other
paragraphs do not break them. template.html still contains the legacy form
markup, so this script always runs shared-comments/transform_pages.py in
Firebase mode after rendering; regeneration must not restore that old UI.
Canonical points to the note article: this page is the review tool, not a
second search target, so it is not added to sitemap.xml.

An inline figure is a line of its own in the source, exactly
![caption](figs/sNN-slug.svg), with the SVG under the visual layer's figs/
(the *.svg copy below carries it over). The caption is plain text: no math,
no "]". Figure blocks are not counted as paragraphs, so inserting one
renumbers nothing; the id comes from the file name and ends in -fig, which
is what shared-comments/comments.js keys figure comments on.
"""
import hashlib, html, re, pathlib, json, shutil, subprocess, sys

SRC = pathlib.Path.home() / "workspace/learning/statistics-jun1-private-note.md"
OUT = pathlib.Path(__file__).parent / "index.html"
NOTE = "https://note.com/miupa_/n/n4b4ed2fd7a69"
DATE = "2026-12-14"

def inline(t):
    # math first: $${...}$$  (content may contain braces, not $$)
    parts, i = [], 0
    while True:
        j = t.find("$$", i)
        if j < 0: parts.append(("t", t[i:])); break
        k = t.find("$$", j + 2)
        if k < 0: parts.append(("t", t[i:])); break
        parts.append(("t", t[i:j])); parts.append(("m", t[j+2:k])); i = k + 2
    out = []
    for kind, s in parts:
        if kind == "m":
            tex = s.strip()
            if tex.startswith("{") and tex.endswith("}"): tex = tex[1:-1]
            out.append(f'<span class="math" data-tex="{html.escape(tex, quote=True)}">{html.escape(tex)}</span>')
        else:
            s = html.escape(s)
            s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
            s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)
            out.append(s)
    return "".join(out)

lines = SRC.read_text(encoding="utf-8").split("\n")
blocks, buf, i = [], [], 0
def flush():
    if buf: blocks.append(("p", " ".join(x.strip() for x in buf))); buf.clear()
while i < len(lines):
    ln = lines[i]
    if ln.strip() == "$$":
        flush(); j = i + 1; tex = []
        while j < len(lines) and lines[j].strip() != "$$": tex.append(lines[j]); j += 1
        blocks.append(("math", "\n".join(tex).strip())); i = j + 1; continue
    m = re.match(r"^(#{1,3}) (.+)", ln)
    if m: flush(); blocks.append((f"h{len(m.group(1))}", m.group(2).strip())); i += 1; continue
    # Inline figure, only as a whole line and only an SVG directly under figs/
    # (no subdirectories, no "..", no other extension); anything else stays text.
    m = re.fullmatch(r"!\[([^\]]+)\]\((figs/[\w-]+(?:\.[\w-]+)*\.svg)\)", ln.strip())
    if m: flush(); blocks.append(("fig", (m.group(2), m.group(1).strip()))); i += 1; continue
    if ln.startswith("|"):
        flush(); rows = []
        while i < len(lines) and lines[i].startswith("|"): rows.append(lines[i]); i += 1
        blocks.append(("table", rows)); continue
    if ln.startswith("- "):
        flush(); items = []
        while i < len(lines) and lines[i].startswith("- "): items.append(lines[i][2:]); i += 1
        blocks.append(("ul", items)); continue
    if not ln.strip(): flush()
    else: buf.append(ln)
    i += 1
flush()

sec, pno, seen, toc, npara, figids = 0, 0, {}, [], 0, set()
pages={0:[]}
body=pages[0]
for kind, val in blocks:
    if kind == "h1": continue
    if kind == "h2":
        m = re.match(r"(\d+) ", val); sec = int(m.group(1)) if m else sec + 1; pno = 0
        toc.append((sec, val)); pages[sec]=[]; body=pages[sec]
        body.append(f'<h2 id="s{sec}" class="blk" data-sec="{sec}" data-label="節{sec} 見出し">{inline(val)}</h2>'); continue
    if kind == "fig":
        # Same skeleton as the section-head figure below, inline styles and all,
        # so template.html stays untouched. Not a paragraph: no pno, no npara.
        path, cap = val
        fid = re.sub(r"[^\w-]+", "-", path.rsplit("/", 1)[1][:-len(".svg")]) + "-fig"
        if fid in figids or re.fullmatch(r"s\d+-fig", fid):
            raise SystemExit(f"inline figure id {fid} ({path}) is already used or is a section-head figure")
        figids.add(fid)
        label = f"節{sec} 図：{cap}" if sec else f"冒頭 図：{cap}"
        body.append(f'<div id="{fid}" class="blk" data-sec="{sec}" data-label="{html.escape(label, quote=True)}">'
          f'<figure style="margin:0">'
          f'<img src="{"../" if sec else ""}{path}" alt="{html.escape(cap, quote=True)}" style="width:100%;height:auto">'
          f'<figcaption>{html.escape(cap)}</figcaption></figure>'
          f'<button type="button" class="para-btn">コメント</button></div>'); continue
    pno += 1; npara += 1
    raw = val if isinstance(val, str) else "\n".join(val)
    h = hashlib.sha256(re.sub(r"\s+", "", raw).encode()).hexdigest()[:8]
    pid = f"s{sec}-{h}"
    seen[pid] = seen.get(pid, 0) + 1
    if seen[pid] > 1: pid += f"-{seen[pid]}"
    label = f"節{sec}・段落{pno}" if sec else f"冒頭・段落{pno}"
    btn = f'<button type="button" class="para-btn" aria-label="{label}にコメント">コメント</button>'
    attrs = f'id="{pid}" class="blk" data-sec="{sec}" data-label="{label}"'
    if kind == "h3": inner = f"<h3>{inline(val)}</h3>"
    elif kind == "math":
        inner = f'<div class="math display" data-tex="{html.escape(val, quote=True)}" data-display="1">{html.escape(val)}</div>'
    elif kind == "ul": inner = "<ul>" + "".join(f"<li>{inline(x)}</li>" for x in val) + "</ul>"
    elif kind == "table":
        rows = [r for r in val if not re.match(r"^\|[\s:|-]+\|$", r)]
        trs = []
        for n, r in enumerate(rows):
            cells = [c.strip() for c in r.strip("|").split("|")]
            tag = "th" if n == 0 else "td"
            trs.append("<tr>" + "".join(f"<{tag}>{inline(c)}</{tag}>" for c in cells) + "</tr>")
        inner = '<div class="tbl"><table>' + "".join(trs) + "</table></div>"
    else: inner = f"<p>{inline(val)}</p>"
    body.append(f'<div {attrs}><span class="pno">{pno}</span>{inner}{btn}</div>')

tpl = (pathlib.Path(__file__).parent / "template.html").read_text(encoding="utf-8")
def render(out, title, h1, meta, canonical, body_html, pager, prefix):
    toc_html = "".join(f'<li><a href="{prefix}s{n:02d}/">{html.escape(t)}</a></li>' for n, t in toc)
    s = tpl.replace("{{TOC}}", toc_html).replace("{{BODY}}", body_html).replace("{{TITLE}}", title)
    s = s.replace("{{H1}}", h1).replace("{{META}}", meta).replace("{{CANONICAL}}", canonical)
    s = s.replace("{{PAGER}}", pager).replace("{{NPARA}}", str(npara)).replace("{{DATE}}", DATE).replace("{{NOTE}}", NOTE)
    out.parent.mkdir(parents=True, exist_ok=True); out.write_text(s, encoding="utf-8")
base = pathlib.Path(__file__).parent
VD=pathlib.Path.home()/"workspace/learning/statistics-jun1-visual"
VIS={}
for f in VD.glob("sections-*.json"):
    for x in json.loads(f.read_text()): VIS[x["n"]]=x
(base/"figs").mkdir(exist_ok=True)
for f in (VD/"figs").glob("*.svg"): shutil.copy(f, base/"figs"/f.name)
# Section titles already carry their number, so .section-list hides the ol markers.
listing = '<h2>全60節</h2><ol class="section-list">' + "".join(f'<li><a href="s{n:02d}/">{html.escape(t)}</a></li>' for n,t in toc) + '</ol>'
render(base/"index.html", "統計検定準1級 私の勉強用まとめ｜行ごとに指摘できるレビュー版｜MiUPa",
 "統計検定準1級 私の勉強用まとめ（全60節・確認問題60問）",
 f'レビュー版 ・ 最終更新 {DATE} ・ 段落 {npara}件 ・ 本文の正本は <a href="{NOTE}" target="_blank" rel="noopener">note</a>',
 NOTE, "\n".join(pages[0]) + listing, "", "")
for n,t in toc:
    prev = f'<a href="../s{n-1:02d}/">前の節</a>　' if n>1 else ''
    nxt = f'<a href="../s{n+1:02d}/">次の節</a>' if n<60 else ''
    v=VIS[n]
    pts="".join(f"<li>{html.escape(x)}</li>" for x in v["points"])
    terms="・".join(html.escape(x) for x in v["terms"])
    form=f'<div class="math display" data-tex="{html.escape(v["formula"],quote=True)}" data-display="1">{html.escape(v["formula"])}</div>' if v.get("formula") else ""
    visual=(f'<div id="s{n}-fig" class="blk" data-sec="{n}" data-label="節{n} 図"><figure style="margin:0">'
      f'<img src="../figs/s{n:02d}.svg" alt="{html.escape(v["caption"],quote=True)}" style="width:100%;height:auto">'
      f'<figcaption>{html.escape(v["caption"])}</figcaption></figure>'
      f'<button type="button" class="para-btn">コメント</button></div>'
      f'<ul>{pts}</ul>{form}'
      f'<p><strong>例</strong>　{html.escape(v["example"])}</p>'
      f'<p><strong>落とし穴</strong>　{html.escape(v["pitfall"])}</p>'
      f'<p class="meta">用語: {terms}</p>'
      f'<details><summary><strong>詳しい説明と確認問題</strong>（文字版）</summary>')
    render(base/f"s{n:02d}"/"index.html", f"統計検定準1級 勉強用まとめ｜{t}｜レビュー版",
     f"統計検定準1級 勉強用まとめ {n}/60",
     f'レビュー版 ・ 最終更新 {DATE} ・ <a href="../">目次</a> ・ 本文の正本は <a href="{NOTE}" target="_blank" rel="noopener">note</a>',
     NOTE, visual+"\n".join(pages[n])+"</details>", f'<p class="meta">{prev}{nxt}</p>', "../")
subprocess.run([sys.executable, str(base/"shared-comments"/"transform_pages.py"),
                "--dest", str(base), "--mode", "firebase", "--allow-in-place"], check=True)
print(f"sections={len(toc)} paragraphs={npara}")
