const wait = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms));
const results = JSON.parse(sessionStorage.getItem("jun1-ui-test-results") || "[]");
function check(name, condition) {
  results.push(`${condition ? "PASS" : "FAIL"} ${name}`);
  if (!condition) throw new Error(name);
}
function finish() {
  const pre = document.createElement("pre");
  pre.id = "test-results";
  pre.textContent = results.join("\n");
  document.body.append(pre);
  document.title = results.some((r) => r.startsWith("FAIL")) ? "TEST FAIL" : "TEST PASS";
}
function firstLongText(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (walker.currentNode.textContent.trim().length >= 18 && !walker.currentNode.parentElement.closest(".para-btn")) return walker.currentNode;
  }
  throw new Error("long text not found");
}
async function selectRange(range) {
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));
  await wait(100);
}
async function submitComposer(body, name = "検証") {
  const composer = document.getElementById("jun1-composer");
  check("composer visible", composer.style.display === "block");
  composer.querySelector("textarea").value = body;
  composer.querySelector('input[type="text"]:not(.jun1-honeypot)').value = name;
  composer.querySelector("form").requestSubmit();
  await wait(140);
}

async function desktop() {
  const phase = sessionStorage.getItem("jun1-ui-test-phase") || "0";
  check("tree groups", document.querySelectorAll("#toc details").length === 6);
  check("right panel", !!document.getElementById("jun1-panel"));
  check("mock ready", window.__jun1Comments.state.ready === true);

  if (phase === "0") {
    const block = document.getElementById("s31-points");
    block.scrollIntoView({ block: "center" });
    await wait(100);
    const node = firstLongText(block);
    const range = document.createRange();
    range.setStart(node, 2);
    range.setEnd(node, 14);
    const rect = range.getBoundingClientRect();
    await selectRange(range);
    const toolbar = document.getElementById("jun1-toolbar");
    check("floating toolbar visible", toolbar.style.display === "flex");
    check("toolbar above selection", toolbar.getBoundingClientRect().bottom <= rect.top + 2);
    document.getElementById("jun1-toolbar-comment").click();
    await submitComposer('ここは要確認 <img src=x onerror="window.__xss=1">');
    check("yellow highlight created", !!document.querySelector("mark.jun1-highlight"));
    check("thread in panel", document.querySelectorAll(".jun1-thread").length === 1);
    check("html shown as text", !document.querySelector(".jun1-comment-body img") && !window.__xss);
    sessionStorage.setItem("jun1-ui-test-phase", "1");
    sessionStorage.setItem("jun1-ui-test-results", JSON.stringify(results));
    location.reload();
    return;
  }

  check("highlight persists after reload", !!document.querySelector("mark.jun1-highlight"));
  document.querySelector("mark.jun1-highlight").click();
  await wait(80);
  check("highlight click activates thread", !!document.querySelector(".jun1-thread.active"));

  [...document.querySelectorAll(".jun1-thread button")].find((b) => b.textContent === "返信").click();
  await wait(60);
  const reply = document.querySelector(".jun1-reply");
  reply.querySelector("textarea").value = "返信です";
  reply.requestSubmit();
  await wait(140);
  check("reply added", document.querySelectorAll(".jun1-comment").length === 2);

  [...document.querySelectorAll(".jun1-thread button")].find((b) => b.textContent === "解決する").click();
  await wait(140);
  check("resolve removes highlight", !document.querySelector("mark.jun1-highlight"));
  check("resolved tab shows thread", !!document.querySelector(".jun1-thread.resolved"));

  [...document.querySelectorAll(".jun1-thread button")].find((b) => b.textContent === "未解決に戻す").click();
  await wait(140);
  check("reopen restores highlight", !!document.querySelector("mark.jun1-highlight"));

  document.querySelector("#s31-fig .para-btn").click();
  await submitComposer("図の軸を確認してください");
  check("figure badge", !!document.querySelector("#s31-fig .figure-badge"));

  const startBlock = document.getElementById("s31-example");
  const endBlock = document.getElementById("s31-pitfall");
  startBlock.scrollIntoView({ block: "center" });
  await wait(80);
  const startNode = firstLongText(startBlock);
  const endNode = firstLongText(endBlock);
  const range = document.createRange();
  range.setStart(startNode, 2);
  range.setEnd(endNode, Math.min(12, endNode.textContent.length));
  await selectRange(range);
  check("cross-block toolbar", document.getElementById("jun1-toolbar").style.display === "flex");
  document.getElementById("jun1-toolbar-comment").click();
  await submitComposer("段落をまたぐ指摘");
  check("cross-block threads", window.__jun1Comments.state.threads.length === 3);
  check("cross-block highlights", document.querySelectorAll("#s31-example mark.jun1-highlight, #s31-pitfall mark.jun1-highlight").length >= 2);
  finish();
}

async function mobile() {
  results.length = 0;
  check("mobile panel starts closed", document.body.classList.contains("comments-closed"));
  document.getElementById("tocbtn").click();
  check("mobile tree drawer", document.getElementById("toc").classList.contains("open"));
  document.getElementById("jun1-comments-button").click();
  await wait(60);
  check("mobile comment drawer", !document.body.classList.contains("comments-closed") && document.getElementById("jun1-panel").getBoundingClientRect().width <= window.innerWidth);
  document.querySelector(".jun1-panel-head button").click();

  const block = document.getElementById("s32-points");
  block.scrollIntoView({ block: "center" });
  await wait(80);
  const node = firstLongText(block);
  const range = document.createRange();
  range.setStart(node, 2);
  range.setEnd(node, 14);
  await selectRange(range);
  const toolbar = document.getElementById("jun1-toolbar");
  check("mobile selection toolbar", toolbar.style.display === "flex" && toolbar.getBoundingClientRect().bottom > window.innerHeight - 90);
  document.getElementById("jun1-toolbar-comment").click();
  await wait(60);
  const composer = document.getElementById("jun1-composer");
  check("mobile composer sheet", composer.style.display === "block" && composer.getBoundingClientRect().left >= 0 && composer.getBoundingClientRect().right <= window.innerWidth);
  finish();
}

try {
  await wait(120);
  if (new URLSearchParams(location.search).get("mobile") === "1") await mobile();
  else await desktop();
} catch (error) {
  results.push(`FAIL exception ${error.stack || error.message}`);
  finish();
}
