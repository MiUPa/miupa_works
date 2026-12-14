import { firebaseConfig } from "./firebase-config.js";

const bodyEl = document.body;
const article = document.getElementById("doc");
const layout = document.querySelector(".layout");
const toc = document.getElementById("toc");
const mode = bodyEl.dataset.commentsMode || "firebase";
const isTest = bodyEl.dataset.commentsTest === "1";
const pageId = bodyEl.dataset.pageId || pageIdFromPath();
const section = Number(bodyEl.dataset.section || (pageId.startsWith("s") ? pageId.slice(1) : 0));

const state = {
  threads: [],
  comments: [],
  filter: "open",
  activeId: null,
  pending: null,
  store: null,
  ready: false,
  error: "",
  replyDrafts: new Map(),
};

let toolbar, contextMenu, composer, panel, threadList, panelStatus, commentsButton, scrim;

function pageIdFromPath() {
  const m = location.pathname.match(/\/(s\d{2})\/?(?:index\.html)?$/);
  return m ? m[1] : "index";
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
function normalizeText(value) { return String(value || "").replace(/\s+/g, " ").trim(); }
function byCreated(a, b) { return (a.createdAt || 0) - (b.createdAt || 0); }
function formatDate(ms) {
  if (!ms) return "";
  return new Intl.DateTimeFormat("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
}

/* ---------- document preparation ---------- */

function renderMath() {
  if (typeof window.katex === "undefined") return;
  article.querySelectorAll(".math[data-tex]").forEach((node) => {
    try {
      window.katex.render(node.dataset.tex, node, { displayMode: !!node.dataset.display, throwOnError: false });
      node.dataset.done = "1";
    } catch (_) { /* Keep the TeX text if KaTeX cannot render it. */ }
  });
}

function prepareBlocks() {
  // The visual summary in the current build is not wrapped in .blk.
  // Give those direct children stable ids so every visible part can be discussed.
  [...article.children].forEach((node, index) => {
    if (node.classList.contains("blk") || node.tagName === "DETAILS") return;
    let role = `part-${index + 1}`;
    let label = section ? `節${section}` : "冒頭";
    if (node.tagName === "UL") { role = "points"; label += " 要点"; }
    else if (node.classList.contains("math")) { role = "formula"; label += " 式"; }
    else if (node.tagName === "H2") { role = "listing"; label = "全60節"; }
    else if (node.tagName === "OL") { role = "section-list"; label = "全60節 一覧"; }
    else if (node.tagName === "P") {
      const head = node.querySelector("strong")?.textContent || "";
      if (head.includes("例")) { role = "example"; label += " 例"; }
      else if (head.includes("落とし穴")) { role = "pitfall"; label += " 落とし穴"; }
      else if (node.textContent.trim().startsWith("用語")) { role = "terms"; label += " 用語"; }
    }
    node.classList.add("blk");
    if (!node.id) node.id = `${pageId}-${role}`;
    node.dataset.sec = String(section);
    node.dataset.label = label;
  });

  article.querySelectorAll(".blk").forEach((block) => {
    if (block.tagName === "H2") return;
    let button = block.querySelector(":scope > .para-btn");
    if (!button) {
      button = el("button", "para-btn", "コメント");
      button.type = "button";
      block.append(button);
    }
    if (block.id.endsWith("-fig")) button.textContent = "図にコメント";
    button.setAttribute("aria-label", `${block.dataset.label || block.id}にコメント`);
  });
}

function enhanceTree() {
  if (!toc || toc.dataset.sharedTree) return;
  toc.dataset.sharedTree = "1";
  const links = [...toc.querySelectorAll("ol a")];
  const oldHeading = toc.querySelector("h2");
  const oldList = toc.querySelector("ol");
  const root = el("div", "tree-root");
  const rootLink = el("a", "", "統計検定準1級");
  rootLink.href = pageId === "index" ? "./" : "../";
  root.append(rootLink, el("span", "", "私の勉強用まとめ・全60節"));
  toc.replaceChildren(root);
  if (oldHeading) oldHeading.remove();
  if (oldList) oldList.remove();

  for (let start = 1; start <= 60; start += 10) {
    const details = document.createElement("details");
    if (section >= start && section < start + 10 || section === 0 && start === 1) details.open = true;
    details.append(el("summary", "", `節 ${start}–${start + 9}`));
    const list = document.createElement("ol");
    links.slice(start - 1, start + 9).forEach((link, i) => {
      const n = start + i;
      if (n === section) { link.classList.add("on"); link.setAttribute("aria-current", "page"); }
      const item = document.createElement("li");
      item.append(link);
      list.append(item);
    });
    details.append(list);
    toc.append(details);
  }
}

function buildChrome() {
  bodyEl.classList.add("shared-comments");
  if (window.innerWidth <= 1180) bodyEl.classList.add("comments-closed");
  const header = document.querySelector("header.top");
  header?.querySelector("span:not(.sp)")?.classList.add("doc-space");
  commentsButton = document.getElementById("minebtn") || el("button", "", "コメント");
  commentsButton.id = "jun1-comments-button";
  commentsButton.className = "top-action";
  commentsButton.type = "button";
  commentsButton.textContent = "コメント";
  if (!commentsButton.parentElement) header?.append(commentsButton);
  commentsButton.addEventListener("click", () => setPanelOpen(bodyEl.classList.contains("comments-closed")));

  document.getElementById("tocbtn")?.addEventListener("click", () => {
    toc.classList.toggle("open");
    bodyEl.classList.toggle("drawer-open", toc.classList.contains("open"));
  });
  toc?.addEventListener("click", (event) => {
    if (event.target.closest("a")) { toc.classList.remove("open"); bodyEl.classList.remove("drawer-open"); }
  });

  toolbar = el("div"); toolbar.id = "jun1-toolbar"; toolbar.setAttribute("role", "toolbar");
  const commentButton = el("button", "", "コメント"); commentButton.type = "button"; commentButton.id = "jun1-toolbar-comment";
  const copyButton = el("button", "", "コピー"); copyButton.type = "button";
  toolbar.append(commentButton, el("span", "toolbar-sep"), copyButton);
  commentButton.addEventListener("mousedown", (e) => e.preventDefault());
  commentButton.addEventListener("click", () => { hideToolbar(); openComposer(state.pending); });
  copyButton.addEventListener("click", async () => {
    if (state.pending && navigator.clipboard) await navigator.clipboard.writeText(state.pending.quote);
    hideToolbar();
  });

  contextMenu = el("div"); contextMenu.id = "jun1-context"; contextMenu.setAttribute("role", "menu");
  const ctxComment = el("button", "", "この部分にコメント"); ctxComment.type = "button";
  const ctxCopy = el("button", "", "コピー"); ctxCopy.type = "button";
  contextMenu.append(ctxComment, ctxCopy);
  ctxComment.addEventListener("click", () => { contextMenu.style.display = "none"; openComposer(state.pending); });
  ctxCopy.addEventListener("click", async () => {
    if (state.pending && navigator.clipboard) await navigator.clipboard.writeText(state.pending.quote);
    contextMenu.style.display = "none";
  });

  composer = el("section"); composer.id = "jun1-composer"; composer.setAttribute("aria-label", "コメント入力");
  scrim = el("div"); scrim.id = "jun1-scrim";
  scrim.addEventListener("click", () => { toc.classList.remove("open"); setPanelOpen(false); });

  panel = el("aside"); panel.id = "jun1-panel"; panel.setAttribute("aria-label", "共有コメント");
  const head = el("div", "jun1-panel-head");
  head.append(el("h2", "", "コメント"));
  const close = el("button", "", "×"); close.type = "button"; close.setAttribute("aria-label", "コメントを閉じる");
  close.addEventListener("click", () => setPanelOpen(false));
  head.append(close);
  const tabs = el("div", "jun1-tabs"); tabs.setAttribute("role", "tablist");
  [["open", "未解決"], ["resolved", "解決済み"]].forEach(([value, label]) => {
    const tab = el("button", "", label); tab.type = "button"; tab.dataset.filter = value; tab.setAttribute("role", "tab");
    tab.addEventListener("click", () => { state.filter = value; render(); });
    tabs.append(tab);
  });
  threadList = el("div"); threadList.id = "jun1-thread-list";
  panelStatus = el("div", "jun1-status");
  panel.append(head, tabs, threadList, panelStatus);
  layout.append(panel);
  document.body.append(toolbar, contextMenu, composer, scrim);
  syncPanelButton();
}

function setPanelOpen(open) {
  bodyEl.classList.toggle("comments-closed", !open);
  bodyEl.classList.toggle("drawer-open", open && window.innerWidth <= 820);
  if (open && window.innerWidth <= 820) toc.classList.remove("open");
  syncPanelButton();
}

function syncPanelButton() {
  if (!commentsButton) return;
  const openCount = state.threads.filter((t) => t.status === "open").length;
  commentsButton.replaceChildren(document.createTextNode("コメント"));
  if (openCount) commentsButton.append(el("span", "comment-count", String(openCount)));
  commentsButton.setAttribute("aria-pressed", String(!bodyEl.classList.contains("comments-closed")));
}

/* ---------- text anchors ---------- */

function textNodes(block) {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.textContent) return NodeFilter.FILTER_REJECT;
      if (node.parentElement?.closest(".pno,.para-btn,.katex-mathml,script,style,.figure-badge")) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  return nodes;
}

function blockText(block) { return textNodes(block).map((n) => n.textContent).join(""); }
function allBlocks() { return [...article.querySelectorAll(".blk")]; }
function blockOf(node) {
  const element = node?.nodeType === 1 ? node : node?.parentElement;
  return element?.closest(".blk") || null;
}

function offsetAt(block, container, offset) {
  let total = 0;
  for (const node of textNodes(block)) {
    if (node === container) return total + clamp(offset, 0, node.textContent.length);
    const range = document.createRange();
    range.selectNodeContents(node);
    let where;
    try { where = range.comparePoint(container, offset); } catch (_) { where = 1; }
    if (where < 0) return total;
    if (where === 0) return total;
    total += node.textContent.length;
  }
  return total;
}

function texFor(blocks) {
  return blocks.flatMap((b) => [...b.querySelectorAll(".math[data-tex]")].map((m) => m.dataset.tex)).join(" / ").slice(0, 600);
}

function captureSelection() {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!article.contains(range.commonAncestorContainer)) return null;
  const startBlock = blockOf(range.startContainer);
  const endBlock = blockOf(range.endContainer);
  if (!startBlock || !endBlock) return null;
  const blocks = allBlocks();
  const startIndex = blocks.indexOf(startBlock);
  const endIndex = blocks.indexOf(endBlock);
  if (startIndex < 0 || endIndex < startIndex) return null;
  const quote = normalizeText(selection.toString());
  if (!quote) return null;
  const startOffset = offsetAt(startBlock, range.startContainer, range.startOffset);
  const endOffset = offsetAt(endBlock, range.endContainer, range.endOffset);
  if (startBlock === endBlock && endOffset <= startOffset) return null;
  const selectedBlocks = blocks.slice(startIndex, endIndex + 1);
  return {
    pageId, section,
    blockId: startBlock.id,
    endBlockId: endBlock.id,
    targetType: "text",
    label: (startBlock === endBlock ? startBlock.dataset.label : `${startBlock.dataset.label}〜${endBlock.dataset.label}`).slice(0, 80),
    quote: quote.slice(0, 600),
    prefix: blockText(startBlock).slice(Math.max(0, startOffset - 120), startOffset),
    suffix: blockText(endBlock).slice(endOffset, endOffset + 120),
    startOffset, endOffset,
    tex: texFor(selectedBlocks),
    rect: range.getBoundingClientRect(),
  };
}

function anchorForBlock(block) {
  const figure = block.id.endsWith("-fig");
  const caption = block.querySelector("figcaption")?.textContent || "";
  const text = normalizeText(caption || blockText(block));
  return {
    pageId, section, blockId: block.id, endBlockId: block.id,
    targetType: figure ? "figure" : "block",
    label: (block.dataset.label || block.id).slice(0, 80),
    quote: (text || block.dataset.label || block.id).slice(0, 600),
    prefix: "", suffix: "", startOffset: -1, endOffset: -1,
    tex: texFor([block]), rect: block.getBoundingClientRect(),
  };
}

function hideToolbar() { toolbar.style.display = "none"; }

function showToolbar() {
  if (!state.ready) return;
  const captured = captureSelection();
  if (!captured) { hideToolbar(); return; }
  state.pending = captured;
  toolbar.style.display = "flex";
  const width = toolbar.offsetWidth;
  const height = toolbar.offsetHeight;
  if (window.innerWidth <= 820) {
    // The operating system selection menu sits by the text on phones.
    toolbar.style.left = `${Math.max(8, (window.innerWidth - width) / 2)}px`;
    toolbar.style.top = `${window.innerHeight - height - 18}px`;
    return;
  }
  const rect = captured.rect;
  toolbar.style.left = `${clamp(rect.left + rect.width / 2 - width / 2, 8, window.innerWidth - width - 8)}px`;
  const above = rect.top - height - 8;
  toolbar.style.top = `${above >= 58 ? above : Math.min(window.innerHeight - height - 8, rect.bottom + 8)}px`;
}

/* ---------- stores ---------- */

class MockStore {
  constructor() {
    this.key = "jun1-shared-comments-mock-v1";
    this.callback = null;
    window.addEventListener("storage", (e) => { if (e.key === this.key) this.emit(); });
  }
  load() {
    try { return JSON.parse(localStorage.getItem(this.key) || '{"threads":[],"comments":[]}'); }
    catch (_) { return { threads: [], comments: [] }; }
  }
  save(data) { localStorage.setItem(this.key, JSON.stringify(data)); this.emit(); }
  emit() {
    if (!this.callback) return;
    const data = this.load();
    this.callback({
      threads: data.threads.filter((t) => t.pageId === pageId),
      comments: data.comments.filter((c) => c.pageId === pageId),
    });
  }
  subscribe(callback) { this.callback = callback; this.emit(); }
  async createThread(thread, comment) {
    const data = this.load();
    const id = crypto.randomUUID();
    const now = Date.now();
    data.threads.push({ ...thread, id, status: "open", createdAt: now, updatedAt: now, resolvedAt: null });
    data.comments.push({ ...comment, id: crypto.randomUUID(), pageId, threadId: id, createdAt: now });
    this.save(data);
    return id;
  }
  async addComment(threadId, comment) {
    const data = this.load();
    data.comments.push({ ...comment, id: crypto.randomUUID(), pageId, threadId, createdAt: Date.now() });
    this.save(data);
  }
  async setStatus(threadId, status) {
    const data = this.load();
    const thread = data.threads.find((t) => t.id === threadId);
    if (thread) {
      thread.status = status;
      thread.updatedAt = Date.now();
      thread.resolvedAt = status === "resolved" ? Date.now() : null;
    }
    this.save(data);
  }
}

class FirebaseStore {
  static async create(config) {
    const [{ initializeApp }, firestore] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js"),
    ]);
    return new FirebaseStore(firestore, firestore.getFirestore(initializeApp(config)));
  }
  constructor(f, db) { this.f = f; this.db = db; }
  normalize(snapshot) {
    return snapshot.docs.map((doc) => {
      const data = doc.data({ serverTimestamps: "estimate" });
      for (const key of ["createdAt", "updatedAt", "resolvedAt"]) {
        if (data[key]?.toMillis) data[key] = data[key].toMillis();
      }
      return { ...data, id: doc.id };
    });
  }
  subscribe(callback, onError) {
    const f = this.f;
    let threads = [], comments = [], loaded = 0;
    const emit = () => { if (loaded === 3) callback({ threads, comments }); };
    f.onSnapshot(
      f.query(f.collection(this.db, "jun1ReviewThreads"), f.where("pageId", "==", pageId), f.limit(500)),
      (snap) => { threads = this.normalize(snap); loaded |= 1; emit(); }, onError);
    f.onSnapshot(
      f.query(f.collection(this.db, "jun1ReviewComments"), f.where("pageId", "==", pageId), f.limit(1000)),
      (snap) => { comments = this.normalize(snap); loaded |= 2; emit(); }, onError);
  }
  async createThread(thread, comment) {
    const f = this.f;
    const threadRef = f.doc(f.collection(this.db, "jun1ReviewThreads"));
    const commentRef = f.doc(f.collection(this.db, "jun1ReviewComments"));
    const batch = f.writeBatch(this.db);
    batch.set(threadRef, {
      ...thread, status: "open",
      createdAt: f.serverTimestamp(), updatedAt: f.serverTimestamp(), resolvedAt: null,
    });
    batch.set(commentRef, { ...comment, pageId, threadId: threadRef.id, createdAt: f.serverTimestamp() });
    await batch.commit();
    return threadRef.id;
  }
  async addComment(threadId, comment) {
    const f = this.f;
    await f.addDoc(f.collection(this.db, "jun1ReviewComments"), {
      ...comment, pageId, threadId, createdAt: f.serverTimestamp(),
    });
  }
  async setStatus(threadId, status) {
    const f = this.f;
    await f.updateDoc(f.doc(this.db, "jun1ReviewThreads", threadId), {
      status,
      updatedAt: f.serverTimestamp(),
      resolvedAt: status === "resolved" ? f.serverTimestamp() : null,
    });
  }
}

/* ---------- highlights ---------- */

function clearHighlights() {
  article.querySelectorAll("mark.jun1-highlight").forEach((mark) => mark.replaceWith(...mark.childNodes));
  article.querySelectorAll(".figure-badge").forEach((n) => n.remove());
  article.querySelectorAll(".figure-commented,.block-commented").forEach((n) => n.classList.remove("figure-commented", "block-commented"));
  article.normalize();
}

function wrapBlockRange(block, start, end, threadId) {
  const segments = [];
  let total = 0;
  for (const node of textNodes(block)) {
    const next = total + node.textContent.length;
    const from = Math.max(start, total);
    const to = Math.min(end, next);
    if (to > from) segments.push([node, from - total, to - total]);
    total = next;
  }
  for (const [original, from, to] of segments) {
    let node = original;
    if (from > 0) node = node.splitText(from);
    if (to - from < node.textContent.length) node.splitText(to - from);
    if (!node.textContent) continue;
    const mark = el("mark", "jun1-highlight");
    mark.dataset.threadId = threadId;
    mark.tabIndex = 0;
    node.replaceWith(mark);
    mark.append(node);
  }
}

function applyTextHighlight(thread) {
  const blocks = allBlocks();
  const startBlock = document.getElementById(thread.blockId);
  const endBlock = document.getElementById(thread.endBlockId || thread.blockId);
  if (!startBlock || !endBlock) return;
  let { startOffset, endOffset } = thread;
  if (startBlock === endBlock) {
    const text = blockText(startBlock);
    const selected = normalizeText(text.slice(startOffset, endOffset));
    if (startOffset < 0 || endOffset > text.length || (thread.quote.length < 600 && selected !== normalizeText(thread.quote))) {
      const found = text.indexOf(thread.quote);
      if (found >= 0) { startOffset = found; endOffset = found + thread.quote.length; }
      else if (startOffset < 0 || endOffset <= startOffset) return;
    }
  }
  const startIndex = blocks.indexOf(startBlock);
  const endIndex = blocks.indexOf(endBlock);
  if (startIndex < 0 || endIndex < startIndex) return;
  blocks.slice(startIndex, endIndex + 1).forEach((block, i, selected) => {
    const length = blockText(block).length;
    const from = i === 0 ? clamp(startOffset, 0, length) : 0;
    const to = i === selected.length - 1 ? clamp(endOffset, 0, length) : length;
    if (to > from) wrapBlockRange(block, from, to, thread.id);
  });
}

function applyHighlights() {
  clearHighlights();
  const open = state.threads.filter((t) => t.status === "open").sort(byCreated);
  const figures = new Map();
  for (const thread of open) {
    if (thread.targetType === "figure") {
      if (!figures.has(thread.blockId)) figures.set(thread.blockId, []);
      figures.get(thread.blockId).push(thread);
    } else if (thread.targetType === "block") {
      document.getElementById(thread.blockId)?.classList.add("block-commented");
    } else {
      applyTextHighlight(thread);
    }
  }
  for (const [blockId, threads] of figures) {
    const block = document.getElementById(blockId);
    if (!block) continue;
    block.classList.add("figure-commented");
    const badge = el("button", "figure-badge", `コメント ${threads.length}`);
    badge.type = "button";
    badge.addEventListener("click", () => activateThread(threads[0].id, false));
    block.querySelector("figure")?.append(badge);
  }
  article.querySelectorAll("mark.jun1-highlight").forEach((mark) => {
    mark.classList.toggle("active", mark.dataset.threadId === state.activeId);
  });
}

/* ---------- forms and panel ---------- */

function validateComment(body, honeypot, openedAt) {
  if (!body) return "コメントを入力してください。";
  if (body.length > 2000) return "コメントは2,000字以内にしてください。";
  if ((body.match(/https?:\/\//g) || []).length > 3) return "リンクは3つまでにしてください。";
  if (honeypot) return "送信できませんでした。";
  if (!isTest && Date.now() - openedAt < 1000) return "内容を確認してから送信してください。";
  const last = Number(localStorage.getItem("jun1-comment-last-write") || 0);
  if (!isTest && Date.now() - last < 15000) return "連続送信を防ぐため、少し待ってから送信してください。";
  return "";
}

function rememberWrite(name) {
  try {
    localStorage.setItem("jun1-comment-last-write", String(Date.now()));
    localStorage.setItem("jun1-comment-name", name === "匿名" ? "" : name);
  } catch (_) {}
}

function commentFields(prefix, draft = {}) {
  const wrap = document.createDocumentFragment();
  const bodyLabel = el("label", "", "コメント"); bodyLabel.htmlFor = `${prefix}-body`;
  const textarea = el("textarea"); textarea.id = `${prefix}-body`; textarea.rows = 4; textarea.maxLength = 2000; textarea.required = true;
  textarea.value = draft.body || "";
  textarea.placeholder = "どこがどう違うか、正しいと思う内容を書いてください";
  const nameLabel = el("label", "", "名前（任意）"); nameLabel.htmlFor = `${prefix}-name`;
  const name = el("input"); name.id = `${prefix}-name`; name.type = "text"; name.maxLength = 40; name.autocomplete = "off";
  name.value = draft.name ?? localStorage.getItem("jun1-comment-name") ?? "";
  const honeypot = el("input", "jun1-honeypot"); honeypot.type = "text"; honeypot.tabIndex = -1; honeypot.autocomplete = "off"; honeypot.setAttribute("aria-hidden", "true");
  wrap.append(bodyLabel, textarea, nameLabel, name, honeypot);
  return { wrap, textarea, name, honeypot };
}

function openComposer(anchor) {
  if (!anchor || !state.ready) return;
  state.pending = anchor;
  const openedAt = Date.now();
  composer.replaceChildren();
  const close = el("button", "composer-close", "×"); close.type = "button"; close.setAttribute("aria-label", "閉じる");
  close.addEventListener("click", () => { composer.style.display = "none"; });
  const form = el("form", "jun1-form");
  const fields = commentFields("jun1-new");
  const error = el("p", "jun1-error");
  const actions = el("div", "jun1-actions");
  const submit = el("button", "jun1-primary", "コメントする"); submit.type = "submit";
  const cancel = el("button", "jun1-secondary", "キャンセル"); cancel.type = "button";
  cancel.addEventListener("click", () => { composer.style.display = "none"; });
  actions.append(submit, cancel);
  form.append(fields.wrap, error, actions, el("p", "jun1-note", "コメントと名前はこのページに公開されます。メールアドレスなどの個人情報は書かないでください。"));
  composer.append(close, el("h2", "", "インラインコメント"), el("div", "jun1-quote", anchor.quote), el("p", "jun1-where", anchor.label), form);
  composer.style.display = "block";

  if (window.innerWidth > 820) {
    const rect = anchor.rect || document.getElementById(anchor.blockId)?.getBoundingClientRect();
    const width = composer.offsetWidth;
    const height = composer.offsetHeight;
    composer.style.left = `${clamp((rect?.left || 80), 12, window.innerWidth - width - 12)}px`;
    const below = (rect?.bottom || 80) + 10;
    composer.style.top = `${below + height <= window.innerHeight - 8 ? below : Math.max(60, (rect?.top || 80) - height - 10)}px`;
  }
  fields.textarea.focus();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = fields.textarea.value.trim();
    const problem = validateComment(body, fields.honeypot.value, openedAt);
    if (problem) { error.textContent = problem; return; }
    const authorName = fields.name.value.trim().slice(0, 40) || "匿名";
    const { rect, ...thread } = anchor;
    submit.disabled = true; submit.textContent = "送信中…";
    try {
      state.activeId = await state.store.createThread(
        { schemaVersion: 1, ...thread },
        { schemaVersion: 1, body, authorName });
      rememberWrite(authorName);
      state.filter = "open";
      composer.style.display = "none";
      window.getSelection()?.removeAllRanges();
      setPanelOpen(true);
      render();
    } catch (err) {
      console.error(err);
      error.textContent = "送信できませんでした。時間をおいてもう一度お試しください。";
      submit.disabled = false; submit.textContent = "コメントする";
    }
  });
}

function activateThread(id, scroll = true) {
  const thread = state.threads.find((t) => t.id === id);
  if (!thread) return;
  state.activeId = id;
  state.filter = thread.status;
  setPanelOpen(true);
  render();
  if (scroll) {
    const target = article.querySelector(`mark[data-thread-id="${CSS.escape(id)}"]`) || document.getElementById(thread.blockId);
    target?.closest("details")?.setAttribute("open", "");
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  requestAnimationFrame(() => threadList.querySelector(`[data-thread-card="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" }));
}

function replyForm(thread) {
  const draft = state.replyDrafts.get(thread.id) || { open: true, body: "", openedAt: Date.now() };
  draft.open = true;
  state.replyDrafts.set(thread.id, draft);
  const form = el("form", "jun1-form jun1-reply");
  const fields = commentFields(`jun1-reply-${thread.id}`, draft);
  fields.textarea.rows = 3;
  fields.textarea.addEventListener("input", () => { draft.body = fields.textarea.value; });
  fields.name.addEventListener("input", () => { draft.name = fields.name.value; });
  const error = el("p", "jun1-error");
  const actions = el("div", "jun1-actions");
  const submit = el("button", "jun1-primary", "返信"); submit.type = "submit";
  const cancel = el("button", "jun1-secondary", "キャンセル"); cancel.type = "button";
  cancel.addEventListener("click", () => { state.replyDrafts.delete(thread.id); render(); });
  actions.append(submit, cancel);
  form.append(fields.wrap, error, actions);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = fields.textarea.value.trim();
    const problem = validateComment(body, fields.honeypot.value, draft.openedAt || 0);
    if (problem) { error.textContent = problem; return; }
    const authorName = fields.name.value.trim().slice(0, 40) || "匿名";
    submit.disabled = true;
    try {
      await state.store.addComment(thread.id, { schemaVersion: 1, body, authorName });
      rememberWrite(authorName);
      state.replyDrafts.delete(thread.id);
      render();
    } catch (err) {
      console.error(err);
      error.textContent = "返信できませんでした。";
      submit.disabled = false;
    }
  });
  return form;
}

function threadCard(thread) {
  const card = el("article", `jun1-thread ${thread.status}${thread.id === state.activeId ? " active" : ""}`);
  card.dataset.threadCard = thread.id;
  const quote = el("div", "jun1-quote", thread.quote);
  quote.title = "本文の場所へ移動";
  quote.addEventListener("click", () => activateThread(thread.id, true));
  card.append(quote, el("p", "jun1-where", `${thread.label}${thread.targetType === "figure" ? "・図" : ""}`));

  const comments = state.comments.filter((c) => c.threadId === thread.id).sort(byCreated);
  if (!comments.length) card.append(el("p", "jun1-empty", "コメントを読み込んでいます。"));
  for (const comment of comments) {
    const item = el("div", "jun1-comment");
    const meta = el("div", "jun1-comment-meta");
    meta.append(el("strong", "", comment.authorName || "匿名"), el("time", "", formatDate(comment.createdAt)));
    item.append(meta, el("p", "jun1-comment-body", comment.body));
    card.append(item);
  }

  const draft = state.replyDrafts.get(thread.id);
  if (draft?.open) card.append(replyForm(thread));
  const actions = el("div", "jun1-thread-actions");
  if (!draft?.open) {
    const reply = el("button", "jun1-secondary", "返信"); reply.type = "button";
    reply.addEventListener("click", () => {
      state.replyDrafts.set(thread.id, { open: true, body: "", openedAt: Date.now() });
      state.activeId = thread.id;
      render();
      threadList.querySelector(`[data-thread-card="${CSS.escape(thread.id)}"] textarea`)?.focus();
    });
    actions.append(reply);
  }
  const toggle = el("button", "jun1-secondary", thread.status === "open" ? "解決する" : "未解決に戻す");
  toggle.type = "button";
  toggle.addEventListener("click", async () => {
    toggle.disabled = true;
    try {
      const next = thread.status === "open" ? "resolved" : "open";
      await state.store.setStatus(thread.id, next);
      state.filter = next;
      state.activeId = thread.id;
      render();
    } catch (err) {
      console.error(err);
      panelStatus.textContent = "状態を変更できませんでした。";
      toggle.disabled = false;
    }
  });
  actions.append(toggle);
  card.append(actions);
  return card;
}

function render() {
  applyHighlights();
  panel.querySelectorAll(".jun1-tabs button").forEach((tab) => {
    const count = state.threads.filter((t) => t.status === tab.dataset.filter).length;
    tab.textContent = `${tab.dataset.filter === "open" ? "未解決" : "解決済み"} ${count}`;
    tab.setAttribute("aria-selected", String(tab.dataset.filter === state.filter));
  });
  threadList.replaceChildren();
  if (state.error) {
    threadList.append(el("p", "jun1-empty", state.error));
  } else if (!state.ready) {
    threadList.append(el("p", "jun1-empty", mode === "firebase" && !firebaseConfig ? "共有コメントは接続設定待ちです。" : "コメントを読み込んでいます。"));
  } else {
    const threads = state.threads.filter((t) => t.status === state.filter).sort(byCreated);
    if (!threads.length) {
      threadList.append(el("p", "jun1-empty", state.filter === "open" ? "未解決のコメントはありません。本文を選択すると、その場所にコメントできます。" : "解決済みのコメントはありません。"));
    } else {
      threads.forEach((thread) => threadList.append(threadCard(thread)));
    }
  }
  panelStatus.textContent = mode === "mock" ? "ローカル検証用・この端末内だけ" : "共有コメント・匿名で投稿できます";
  syncPanelButton();
}

/* ---------- events and start ---------- */

function bindEvents() {
  document.addEventListener("mouseup", (e) => { if (e.button === 0 && !composer.contains(e.target)) setTimeout(showToolbar, 10); });
  document.addEventListener("touchend", (e) => { if (!composer.contains(e.target)) setTimeout(showToolbar, 280); });
  document.addEventListener("keyup", (e) => { if (e.shiftKey || e.key.startsWith("Arrow")) setTimeout(showToolbar, 10); });
  document.addEventListener("selectionchange", () => {
    const s = window.getSelection();
    if (!s || s.isCollapsed) hideToolbar();
  });
  article.addEventListener("contextmenu", (event) => {
    if (!state.ready) return;
    const captured = captureSelection();
    if (!captured) return;
    event.preventDefault();
    state.pending = captured;
    hideToolbar();
    contextMenu.style.display = "block";
    contextMenu.style.left = `${clamp(event.clientX, 8, window.innerWidth - 205)}px`;
    contextMenu.style.top = `${clamp(event.clientY, 58, window.innerHeight - 110)}px`;
  });
  document.addEventListener("click", (event) => {
    if (!contextMenu.contains(event.target)) contextMenu.style.display = "none";
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      contextMenu.style.display = "none";
      composer.style.display = "none";
      hideToolbar();
    }
  });
  article.addEventListener("click", (event) => {
    const mark = event.target.closest("mark.jun1-highlight");
    if (mark) { activateThread(mark.dataset.threadId, false); return; }
    const button = event.target.closest(".para-btn");
    if (button && state.ready) openComposer(anchorForBlock(button.closest(".blk")));
  });
  article.addEventListener("keydown", (event) => {
    const mark = event.target.closest?.("mark.jun1-highlight");
    if (mark && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      activateThread(mark.dataset.threadId, false);
    }
  });
  window.addEventListener("resize", hideToolbar);
}

async function init() {
  if (!article || !layout) return;
  renderMath();
  prepareBlocks();
  enhanceTree();
  buildChrome();
  bindEvents();
  render();

  try {
    if (mode === "mock") {
      state.store = new MockStore();
    } else if (firebaseConfig) {
      state.store = await FirebaseStore.create(firebaseConfig);
    } else {
      return;
    }
    state.store.subscribe(({ threads, comments }) => {
      state.threads = threads;
      state.comments = comments;
      state.ready = true;
      state.error = "";
      render();
    }, (err) => {
      console.error(err);
      state.error = "コメントを読み込めませんでした。時間をおいて再読み込みしてください。";
      render();
    });
  } catch (err) {
    console.error(err);
    state.error = "コメントへ接続できませんでした。";
    render();
  }
}

window.__jun1Comments = { state, captureSelection, openComposer, activateThread };
init();
