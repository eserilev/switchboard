// The phone screens (SPEC 42.9) at phone width, with a fake hub.
(async () => {
  const results = [];
  const check = (name, ok, info) => results.push({ name, ok: !!ok, info: ok ? undefined : info });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const calls = [];
  const called = (c) => calls.filter((x) => x[0] === c);
  const handlers = {};
  const emit = (ev, payload) => (handlers[ev] || []).forEach((f) => f({ payload }));
  const rows = [
    { kind: "@", old: null, new: null, text: "@@ -1,12 +1,12 @@" },
    ...Array.from({ length: 6 }, (_, k) => ({ kind: " ", old: k + 1, new: k + 1, text: `let a${k + 1} = ${k + 1};` })),
    { kind: "-", old: 7, new: null, text: "    .unwrap_or_default()" },
    { kind: "+", old: null, new: 7, text: "    .map_err(|e| Error::DBError { message: format!(\"data column keys of {block_root} and a very long line that must wrap: {e}\") })?" },
    { kind: "+", old: null, new: 8, text: "    .collect()" },
    ...Array.from({ length: 4 }, (_, k) => ({ kind: " ", old: k + 8, new: k + 9, text: `let b${k} = ${k};` })),
  ];
  const note = { severity: "must", text: "The LevelDB path still maps a read error to an empty list.", file: "src/a.rs", side: "new", line: 7, lens: "redb" };
  let R = {
    id: "r1", kind: "pr", repo: "sigp/lighthouse", number: 10566, title: "Fix redb backend bugs", head: "abc", round: 1, status: "ready",
    guide: { lens_run: [{ id: "redb", title: "Redb rules", version: 2, sources: [] }], take: { verdict: "change", summary: "compact() can fail.", notes: [], lenses: [{ id: "redb", verdict: "change", checked: "Every write goes through one transaction." }] }, steps: [
      { id: "s1", title: "The story", what: "**Before:** it swallowed errors.\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n**Now:** it returns them.", mermaid: "flowchart RL\n  b_B --> b_A" },
      { id: "s2", title: "Data column index: keep errors", what: "It returns the error now.", check: ["Do we want to log it too?"], take: { verdict: "change", notes: [note] }, ranges: [] },
    ] },
    steps: [{ id: "s1", checked: true, stale: false }], dismissed: [], drafts: [], threads: [], summary: "",
    drawn: [{ at: 1, step: "s1", title: "Read errors", kind: "message_flow", mermaid: "sequenceDiagram\n  autonumber\n  participant a_A as Store\n  a_A->>a_A: read\n  a_A->>a_A: fail", play: { steps: 2, notes: [], boxes: [] } }],
    lenses: { lenses: [{ id: "redb", title: "Redb rules", version: 2, picked: true, on: null }, { id: "prysm", title: "Compare with Prysm", version: 1, picked: false, on: null }], stale: false },
  };
  const prs = { repos: ["sigp/lighthouse", "ethereum-bounty/lighthouse"], prs: [
    { repo: "sigp/lighthouse", number: 10675, title: "Update to consensus-specs v1.7.0-beta.5", url: "https://github.com/sigp/lighthouse/pull/10675", author: "eserilev", draft: false, updated: Math.floor(Date.now() / 1000) - 3600, decision: "REVIEW_REQUIRED", additions: 120, deletions: 4, review: null },
    { repo: "sigp/lighthouse", number: 10566, title: "Fix redb backend bugs", url: "https://github.com/sigp/lighthouse/pull/10566", author: "michaelsproul", draft: true, updated: Math.floor(Date.now() / 1000) - 86400 * 2, decision: "", additions: 40, deletions: 9, review: "r1" },
    { repo: "ethereum-bounty/lighthouse", number: 12, title: "Report: a panic in gossip", url: "https://github.com/ethereum-bounty/lighthouse/pull/12", author: "someone", draft: false, updated: 0, decision: "APPROVED", additions: 1, deletions: 1, review: null },
  ] };
  const panes = [
    { id: "p61", kind: "claude", repo: "lighthouse", branch: "redb-fixes", title: "#10566 redb fixes", lamp: "needs", permit: { id: "p61-1", summary: "Bash: cargo test -p store" }, summary: null },
    { id: "p62", kind: "claude", repo: "switchboard", branch: "master", title: "switchboard", lamp: "needs", permit: { id: "p62-1", summary: "AskUserQuestion:" }, summary: null },
    { id: "p7", kind: "claude", repo: "lighthouse", branch: "x", title: "backfill", lamp: "working", permit: null, summary: "Running tests" },
    { id: "p9", kind: "claude", repo: "lighthouse", branch: "fix", title: "#10566 fix", lamp: "turn", permit: null, summary: "Done.", tail: ["\x1b[32mtest result: ok\x1b[0m. 48 passed", "<b>Done.</b>", "", "─".repeat(120), "❯ ", "│ > │", "─".repeat(120), "  ⏵⏵ auto mode on (shift+tab to cycle)", "  ? for shortcuts"] },
    { id: "p3", kind: "nvim", repo: "x", lamp: "none" },
  ];
  let chatFile = true;
  const chat = [
    { kind: "you", text: "Fix the failing test", at: 1 },
    { kind: "claude", text: "I'll look at it.\n\n```rust\nfn a_very_long_function_name_that_runs_past_the_edge_of_a_phone_screen(x: u64) -> u64 { x }\n```\n\n- one\n- **two**", at: 2 },
    { kind: "tool", id: "t1", name: "Read", label: "Read store/lib.rs", input: "/x/store/lib.rs", output: "line 1", error: false, at: 3 },
    { kind: "tool", id: "t2", name: "Bash", label: "Run the tests", input: "cargo test", output: "1 failed", error: true, at: 4 },
    { kind: "tool", id: "t2b", name: "Grep", label: "Searched for compact", input: "compact", output: "3 hits", error: false, at: 4 },
    { kind: "tool", id: "t3", name: "Edit", label: "Edited store/lib.rs", input: "/x/store/lib.rs", output: null, error: false, at: 5 },
    { kind: "claude", text: "<img src=x onerror=window.__x=2> Done.", at: 6 },
    { kind: "claude", text: "The fix:\n\n1. Round it:\n   ```python\n   (basis_points * SLOT_DURATION_MS + BASIS_POINTS // 2) // BASIS_POINTS\n   ```\n2. See `consensus/types/src/core/chain_spec.rs:1058` for the constant.", at: 7 },
  ];
  const answers = {
    open_prs: () => prs, reviews: () => [R, { ...R, id: "r2", kind: "local" }], panes: () => panes,
    review_diff: () => ({ head: "abc", sections: [{ path: "src/a.rs", rows, ranges: [] }] }),
    review_ask: () => "t1", review_post_preview: () => ({ login: "me", token: "tok", newer: null, plan: {} }), review_post: () => "https://github.com/x",
    review_open: () => "r1",
    lens_pick: (a) => { R.lenses.lenses.find((l) => l.id === a.id).picked = a.on; R.lenses.stale = true; return null; },
    review_work: () => ({ pane: "p9", branch: "redb-fixes", push: "me", reused: false, note: null }),
    // oldHub: a hub from before the wait, which says no while the agent works.
    pane_say: (a) => {
      const busy = !["idle", "turn"].includes(panes.find((x) => x.id === a.id)?.lamp);
      if (oldHub && busy) throw new Error("The agent is working. Send your message when it waits for you.");
      return { queued: busy };
    },
    pane_chat: (a) => (a.id === "p9" && chatFile ? { session: true, more: 3, items: chat, repo: "sigp/lighthouse" } : a.id === "p7" ? { session: true, more: 0, items: toolChat } : { session: false, items: [], more: 0 }),
  };
  let oldHub = false;
  let unpaired = false;
  // Four done tools in a row and one that runs: the four fold, the running one shows.
  const toolChat = [
    { kind: "you", text: "Run it all", at: 1 },
    ...["a", "b", "c", "d"].map((k, n) => ({ kind: "tool", id: `f${k}`, name: "Bash", label: `Step ${k}`, input: k, output: "ok", error: n === 2, at: 2 })),
    { kind: "tool", id: "fe", name: "Bash", label: "Step e runs", input: "e", output: null, error: false, at: 3 },
  ];
  const api = {
    call: async (cmd, args) => { calls.push([cmd, args]); const f = answers[cmd]; return f ? JSON.parse(JSON.stringify(f(args))) : null; },
    listen: (ev, f) => (handlers[ev] ||= []).push(f),
    hub: { name: "archlinux", linked: true },
    unpair: () => { unpaired = true; },
  };
  const ui = window.SBM.mount($("#app"), api);
  const extra = document.createElement("div");
  document.body.appendChild(extra);
  const again = window.SBM.mount(extra, { ...api, hub: { name: "archlinux", linked: true } });
  await wait(60);
  const tap = async (sel) => { const el = typeof sel === "string" ? $(sel) : sel; el?.click(); await wait(40); return el; };
  const swipe = async (el, dx) => {
    const r = el.getBoundingClientRect();
    const at = (x) => ({ bubbles: true, clientX: x, clientY: r.top + 10, pointerId: 1 });
    el.dispatchEvent(new PointerEvent("pointerdown", at(r.left + 150)));
    for (let k = 1; k <= 5; k++) el.dispatchEvent(new PointerEvent("pointermove", at(r.left + 150 + (dx * k) / 5)));
    el.dispatchEvent(new PointerEvent("pointerup", at(r.left + 150 + dx)));
    await wait(60);
  };
  const noSideScroll = () => document.documentElement.scrollWidth <= window.innerWidth && $$(".m .body").every((b) => b.scrollWidth <= b.clientWidth + 1);

  // The frame: Agents first (the user's order), then Reviews, PRs and You.
  check("a second mount gives the first copy, adds none, and moves it into the new root", again === ui && $$(".m").length === 1 && extra.contains(ui.root));
  document.body.insertBefore(ui.root, extra);
  extra.remove();
  check("the phone is at phone width", window.innerWidth === 390 && window.innerHeight === 844, [window.innerWidth, window.innerHeight]);
  check("four tabs, Agents first, with the hub on top", $$(".tabs button").map((b) => b.textContent.replace(/\d+/g, "").trim()).join() === "Agents,Reviews,PRs,You" && $(".tabs [aria-current]").textContent.includes("Agents") && $(".hub").textContent.includes("archlinux") && !!$(".hub .dot.on"));
  check("no Today tab and no Today call", !$('[data-tab="today"]') && !called("today").length);
  check("touch targets are at least 44 px", $$(".tabs button, .m .card").every((b) => b.getBoundingClientRect().height >= 44));

  // PRs: the open PRs of the repos you follow.
  await tap('[data-tab="prs"]');
  await wait(40);
  check("PRs loads the list once, from the hub", called("open_prs").length === 1 && $$("[data-pr]").length === 3);
  check("a PR card shows its number, title, author, size, age and state", (() => { const c = $$("[data-pr]")[0].textContent; return c.includes("lighthouse#10675") && c.includes("Update to consensus-specs") && c.includes("eserilev") && c.includes("+120 −4") && c.includes("1 h ago") && c.includes("Needs review"); })());
  check("a PR with an open review says so, and a draft says draft", $$("[data-pr]")[1].textContent.includes("In review") && $$("[data-pr]")[1].textContent.includes("draft"));
  check("two repos give repo chips, by owner when they share a name", $$("[data-repo]").map((b) => b.textContent).join("|") === "All|sigp|ethereum-bounty");
  check("cards name the owner when two repos share a name", $$("[data-pr]")[0].textContent.includes("sigp/lighthouse#10675") && $$("[data-pr]")[2].textContent.includes("ethereum-bounty/lighthouse#12"));
  await tap('[data-repo="ethereum-bounty/lighthouse"]');
  check("a repo chip shows only that repo", $$("[data-pr]").length === 1 && $("[data-pr]").textContent.includes("#12"));
  await tap('[data-repo=""]');
  const find = $("[data-find]");
  find.value = "redb";
  find.dispatchEvent(new Event("input", { bubbles: true }));
  await wait(30);
  check("the search finds by title, and keeps the keyboard", $$("[data-pr]").length === 1 && $("[data-pr]").textContent.includes("10566") && document.activeElement === $("[data-find]"));
  $("[data-find]").value = "#10675";
  $("[data-find]").dispatchEvent(new Event("input", { bubbles: true }));
  await wait(30);
  check("the search finds by number", $$("[data-pr]").length === 1 && $("[data-pr]").textContent.includes("10675"));
  $("[data-find]").value = "";
  $("[data-find]").dispatchEvent(new Event("input", { bubbles: true }));
  await wait(30);
  await tap('[data-pr="sigp/lighthouse#10675"]');
  check("a PR with no review offers Start review in a sheet", $(".sheet h3")?.textContent === "sigp/lighthouse#10675" && !!$(".sheet [data-startrev]"));
  await tap(".sheet [data-startrev]");
  await wait(60);
  check("Start review opens the review on the hub and shows it", called("review_open").at(-1)?.[1].url === "https://github.com/sigp/lighthouse/pull/10675" && $(".m h1")?.textContent === "Fix redb backend bugs");
  await tap('[data-go="reviews"]');
  await tap('[data-tab="prs"]');
  await tap('[data-pr="sigp/lighthouse#10566"]');
  check("a PR with an open review opens it at once", !$(".sheet") && $(".m h1")?.textContent === "Fix redb backend bugs");
  await tap('[data-go="reviews"]');
  await tap('[data-tab="prs"]');
  await tap("[data-reloadprs]");
  await wait(40);
  check("↻ loads the list again", called("open_prs").length === 2);

  // Reviews (42.4).
  await tap('[data-tab="reviews"]');
  check("Reviews lists the open PR reviews, not local ones", $$("[data-openrev]").length === 1 && $(".card .t2").textContent.includes("1 of 2 steps reviewed"));
  await tap("[data-openrev]");
  check("the overview shows the title, the counts, Claude's take and Continue at step 2", $(".m h1").textContent === "Fix redb backend bugs" && $(".m-take").textContent.includes("needs a change") && $(".m-take").textContent.includes("1 must") && $(".bar .gold").textContent === "Continue at step 2");
  await tap(".bar .gold");
  check("the review header's #N opens the PR on GitHub", $(".top a.ghpr")?.getAttribute("href") === "https://github.com/sigp/lighthouse/pull/10566" || $(".top a.ghpr")?.getAttribute("href") === R.url);
  check("the step shows its place, title, text and question", $(".top").textContent.includes("Step 2 of 2") && $(".m h1").textContent.includes("keep errors") && $(".m-q").textContent.includes("Do we want to log it") && $$(".m h2").some((h) => h.textContent === "For you to decide"));
  check("your place goes to the hub, so the desktop opens there", called("review_step_seen").at(-1)?.[1].step === "s2");
  await wait(60);
  check("the narrow diff has added and removed lines with line numbers", $$(".row.add").length === 2 && $$(".row.del").length === 1 && $(".row.add .ln").textContent === "+7" && !$(".row:not(.add):not(.del) .m-mark"));
  check("the file path breaks only after a slash", $(".code .fh .path").innerHTML.includes("/<wbr>") || !$(".code .fh .path").textContent.includes("/"));
  check("buttons use the page font, not the browser's", getComputedStyle($(".fold")).fontFamily === getComputedStyle($(".m")).fontFamily.split(",")[0] || getComputedStyle($(".fold")).fontFamily.startsWith("Inter"), getComputedStyle($(".fold")).fontFamily);
  check("the line button is a comment bubble, not a + that reads as an added line", $(".row .m-plus svg") && !$$(".row .m-plus").some((b) => b.textContent.trim() === "+"));
  check("added and removed rows also differ by a mark, not colour alone", $(".row.add .m-mark").textContent === "+" && $(".row.del .m-mark").textContent === "−" && $(".row.del .m-mark").getAttribute("aria-label") === "removed" && !$(".m .mk"));
  check("each line takes one row: the mark and the number fit the gutter", $$(".row").every((x) => { const n = x.querySelector(".ln"); return n.getBoundingClientRect().height <= parseFloat(getComputedStyle(n).lineHeight) * 1.5; }));
  check("a deep indent is capped, so the code starts on the number's row", $$(".row .tx").every((x) => parseFloat(x.style.paddingLeft || "0") <= 8) && !$$(".row .tx").some((x) => x.textContent.startsWith(" ")));
  check("context far from a change folds", !!$(".fold") && $(".fold").textContent.includes("Show 3 more"));
  check("long lines wrap, with no sideways scroll", noSideScroll(), [document.documentElement.scrollWidth, window.innerWidth]);
  await tap('[data-line="0|new|7"]');
  check("a + selects a line and shows its bar", $$(".row.sel").length === 1 && $(".selbar").textContent.includes("Line 7"));
  await tap('[data-line="0|new|8"]');
  check("a second + grows the selection, and the other side dims", $$(".row.sel").length === 2 && $(".selbar").textContent.includes("Lines 7–8") && $$(".row.del.dim").length === 1);
  await tap(".selbar [data-comment]");
  check("Comment opens the sheet for the range", $(".sheet h3").textContent === "Comment on lines 7–8");
  $(".sheet textarea").value = "Name the slot.";
  await tap("[data-savecomment]");
  const c = called("review_comment").at(-1)?.[1];
  check("Save draft sends one multi-line comment", c?.comment.line === 8 && c.comment.start_line === 7 && c.comment.side === "new" && c.comment.text === "Name the slot." && c.comment.line_text === "    .collect()" && !$(".sheet"));
  // Claude's notes as cards.
  check("a note shows as a card with its kind and line", $(".m-note .sev-must") && $(".m-note").textContent.includes("a.rs:7"));
  check("a note from a lens names the lens", $(".m-note .m-lenstag")?.textContent === "Redb rules", $(".m-note")?.innerHTML);
  await swipe($('[data-swipe="note"]'), 140);
  const nc = called("review_comment").at(-1)?.[1];
  check("swipe right on a note adds it as an agent draft", nc?.comment.agent === true && nc.comment.line === 7 && nc.comment.text === note.text);
  await swipe($('[data-swipe="note"]'), -140);
  R = { ...R, dismissed: ["s2|must|src/a.rs:7|" + note.text] };
  emit("review", R);
  await wait(40);
  check("a dismissed card says what it was", $(".m-note .t2")?.textContent.includes("The LevelDB path"), $(".m-note")?.textContent);
  R = { ...R, dismissed: [] };
  emit("review", R);
  await wait(40);
  check("swipe left on a note dismisses it, with undo", called("review_dismiss").at(-1)?.[1].on === true && called("review_dismiss").at(-1)[1].note === "s2|must|src/a.rs:7|" + note.text && !!$(".undo [data-undo]"));
  // Fix it (42.4): Work on this PR with the task from the note.
  await tap('[data-swipe="note"] [data-fixnote]');
  check("Fix it opens a sheet with the task from the note", $(".sheet h3").textContent === "Fix it with an agent" && $(".sheet textarea").value.includes(note.text) && $(".sheet textarea").value.includes("src/a.rs:7"));
  await tap("[data-startfix]");
  await wait(40);
  const w = called("review_work").at(-1)?.[1];
  check("Start agent starts the work with that task and shows the agent", w?.id === "r1" && w.task.includes(note.text) && $(".m-who")?.textContent.includes("#10566 fix") && $(".undo").textContent.includes("redb-fixes"));
  await wait(60);
  // The agent's screen is a chat, like the Claude app (42.5).
  check("the agent's screen is a chat from its session file", called("pane_chat").at(-1)?.[1].id === "p9" && $$(".m-msg").length === 4 && !$(".m-screen"));
  check("a code block indented under a list item is a code block", (() => { const m = $$(".m-msg.claude")[2]; const b = m?.querySelector(".m-block"); return b && b.textContent === "(basis_points * SLOT_DURATION_MS + BASIS_POINTS // 2) // BASIS_POINTS" && !m.textContent.includes("```"); })(), $$(".m-msg.claude")[2]?.innerHTML);
  check("the code block sits in its list item, and the next item is still 2", (() => { const m = $$(".m-msg.claude")[2]; const lis = m ? [...m.querySelectorAll("ol > li")] : []; return m?.querySelectorAll("ol").length === 1 && lis.length === 2 && !!lis[0].querySelector(".m-block") && lis[1].textContent.startsWith("See"); })(), $$(".m-msg.claude")[2]?.innerHTML);
  check("long inline code breaks only after / or :", (() => { const c = [...($$(".m-msg.claude")[2]?.querySelectorAll("li code") || [])].find((x) => !x.closest("pre")); return c && c.innerHTML.includes("chain_spec.rs:<wbr>1058") && c.innerHTML.includes("core/<wbr>") && getComputedStyle(c).overflowWrap === "break-word"; })());
  check("your message is a bubble on the right", (() => { const y = $(".m-msg.you"); return y && y.querySelector(".m-bub") && y.getBoundingClientRect().right > window.innerWidth - 30 && y.getBoundingClientRect().left > 40; })());
  check("Claude's text is markdown: a list, bold, and a code block that scrolls sideways", (() => { const c = $$(".m-msg.claude")[0]; const b = c.querySelector(".m-block"); return c.querySelectorAll("li").length === 2 && c.querySelector("li b") && b && getComputedStyle(b).overflowX === "auto" && b.scrollWidth > b.clientWidth; })());
  check("the page never scrolls sideways", document.documentElement.scrollWidth <= window.innerWidth && $(".m-stream").scrollWidth <= $(".m-stream").clientWidth + 1);
  check("a run of tools folds into one row, with the last one in view", $$(".m-tools").length === 1 && $(".m-tools > summary").textContent.includes("Used 3 tools · 1 failed") && !$(".m-tools").open && $$(".m-tool").at(-1).parentElement.classList.contains("m-stream") && $$(".m-tool").at(-1).textContent.includes("Edited store/lib.rs"));
  check("the last tool runs, so it shows as running", $$(".m-tool").at(-1).classList.contains("run"));
  $(".m-tools > summary").click();
  await wait(20);
  check("a tap on the fold shows each tool, as small closed rows", $(".m-tools").open && $$(".m-tools .m-tool .m-tl").map((x) => x.textContent).join("|") === "Read store/lib.rs|Run the tests|Searched for compact" && $$(".m-tools .m-tool")[1].classList.contains("err"));
  $$(".m-tools .m-tool summary")[1].click();
  await wait(20);
  check("a tap opens a tool row: its command and its output", $$(".m-tools .m-tool")[1].open && $$(".m-tools .m-tool")[1].textContent.includes("cargo test") && $$(".m-tools .m-tool")[1].textContent.includes("1 failed"));
  emit("panes", panes);
  await wait(20);
  check("the fold stays open across an update", $(".m-tools")?.open);
  location.hash = "#agent/p9/top";
  await wait(80);
  check("#agent/<id>/top opens the chat at its start", $(".m-who")?.textContent.includes("#10566 fix") && $(".m-stream").scrollTop === 0);
  history.replaceState(null, "", location.pathname);
  check("older messages are counted", $(".m-older")?.textContent.includes("3 earlier messages"));
  {
    // PR links in the chat: owner/repo#n, #n of the agent's repo, and GitHub URLs; never inside code.
    const c = ui.state.chat.get("p9");
    c.items.push({ kind: "claude", text: "See sigp/lighthouse#10510, #10675 and https://github.com/sigp/lighthouse/pull/9811. Not `#42` in code.", at: 9 });
    ui.state.chat.set("p9", { ...c });
    emit("panes", panes);
    await wait(20);
    const links = $$(".m-msg.claude").at(-1).querySelectorAll("a.ghpr");
    check("the chat links PRs: owner/repo#n, #n and GitHub URLs, not code", [...links].map((x) => x.getAttribute("href")).join(" ") === "https://github.com/sigp/lighthouse/pull/10510 https://github.com/sigp/lighthouse/pull/10675 https://github.com/sigp/lighthouse/pull/9811" && !$$(".m-msg.claude").at(-1).querySelector("code a"), [...links].map((x) => x.getAttribute("href")));
    const n = called("open_url").length;
    links[0].click();
    await wait(20);
    check("a tap on a PR link opens it through open_url, not in the app", called("open_url").length === n + 1 && called("open_url").at(-1)[1].url === "https://github.com/sigp/lighthouse/pull/10510" && location.href.startsWith("file:"));
    c.items.pop();
  }
  check("text from the agent is never markup", !$(".m-stream img") && window.__x === undefined && $$(".m-msg.claude")[1].textContent.includes("<img"));
  check("no terminal frame on the chat", !/[─━]{3}/.test($(".m-stream").textContent) && !$(".m-stream").textContent.includes("❯") && !$(".m-stream").textContent.includes("auto mode"));
  check("the composer is a rounded field with a round send arrow inside", (() => { const f = $(".m-field"); const b = $(".m-send"); return f && f.contains(b) && parseFloat(getComputedStyle(f).borderRadius) >= 18 && Math.round(b.getBoundingClientRect().width) === 34 && getComputedStyle(b).borderRadius === "50%"; })());
  check("no tab bar on the chat", getComputedStyle($(".tabs") || document.body).display === "none" || !$(".tabs"));
  check("Send waits for text", $("[data-saysend]").disabled);
  $("[data-say]").focus();
  $("[data-say]").value = "Also run clippy.\nAnd fmt.\n3\n4\n5\n6\n7\n8";
  $("[data-say]").dispatchEvent(new Event("input", { bubbles: true }));
  check("text in the box wakes Send", !$("[data-saysend]").disabled);
  check("the field grows, to about five lines", (() => { const h = $("[data-say]").getBoundingClientRect().height; return h > 60 && h <= 134; })(), $("[data-say]").getBoundingClientRect().height);
  emit("panes", panes);
  await wait(20);
  check("an update keeps your text and the keyboard", $("[data-say]").value.startsWith("Also run clippy.") && document.activeElement === $("[data-say]"));
  $("[data-say]").value = "Also run clippy.";
  $("[data-say]").dispatchEvent(new Event("input", { bubbles: true }));
  await tap("[data-saysend]");
  check("Send sends your message to the agent and clears the field", called("pane_say").at(-1)?.[1].text === "Also run clippy." && called("pane_say").at(-1)[1].id === "p9" && $("[data-say]").value === "" && $$(".m-msg.you").at(-1).textContent === "Also run clippy.");
  const p9 = panes.find((x) => x.id === "p9");
  const oldTail = p9.tail;
  check("no Send what waits button", !$("[data-sayenter]") && !$$(".m button").some((b) => /what waits/i.test(b.textContent)));
  // Claude Code's grey "Try …" hint in an empty prompt is no task.
  p9.lamp = "idle";
  p9.tail = ["\x1b[38;5;244m" + "─".repeat(90), "\x1b[39m❯\xa0\x1b[2mTry\x1b[0m \x1b[2m\"fix lint errors\"\x1b[0m", "\x1b[38;5;244m" + "─".repeat(90)];
  emit("panes", panes);
  await wait(20);
  check("an empty prompt with its grey hint shows no waiting task", !$(".m-wait") && !$("[data-sayenter]"));
  // A task that Fix it typed in: a card with its text and one button.
  p9.tail = ["\x1b[38;5;244m" + "─".repeat(90), "\x1b[39m❯\xa0Fix this review note on PR #10566, src/a.rs:7:", "  the LevelDB path. Then run the tests.", "\x1b[38;5;244m" + "─".repeat(90), "  \x1b[38;5;220m⏵⏵\x1b[39m auto mode on"];
  emit("panes", panes);
  await wait(20);
  check("a task that waits in the prompt is a card with its text", $(".m-wait")?.textContent.includes("Typed in its prompt, not sent yet") && $(".m-wait .m-bub").textContent.includes("Fix this review note on PR #10566") && $(".m-wait .m-bub").textContent.includes("Then run the tests.") && !$(".m-wait").textContent.includes("auto mode"));
  await tap(".m-wait [data-sayenter]");
  check("Send it presses Enter only", called("pane_say").at(-1)?.[1].text === "" && called("pane_say").at(-1)[1].id === "p9");
  p9.lamp = "working";
  p9.tail = ["\x1b[38;5;174m✢\x1b[39m \x1b[38;5;174mPontificating… \x1b[38;5;246m(10m 1s · ↓\x1b[39m \x1b[38;5;246m29.0k tokens)\x1b[39m", "─".repeat(90), "❯\xa0"];
  emit("panes", panes);
  await wait(20);
  check("a working agent shows how long, at the end of the stream", $(".m-working")?.textContent.trim() === "Working · 10m 1s" && !$(".m-wait"));
  p9.tail = oldTail;
  p9.lamp = "needs";
  p9.permit = { id: "p9-1", summary: "Bash: rm -rf target" };
  emit("panes", panes);
  await wait(20);
  check("a permit is a card at the end of the stream, with its buttons", $(".m-stream .permit:last-child pre")?.textContent === "Bash: rm -rf target" && !!$('.m-stream [data-permit="p9-1"][data-allow="1"]') && !$("[data-say]").disabled);
  p9.lamp = "turn";
  p9.permit = null;
  emit("panes", panes);
  chatFile = false;
  ui.state.chat.delete("p9");
  await tap('[data-go="agents"]');
  await tap('[data-agent="p9"]');
  await wait(40);
  check("with no session file, the last lines show, with no frame", !!$(".m-screen") && $(".m-screen").textContent.includes("test result: ok. 48 passed") && !/[─━]{3}/.test($(".m-screen").textContent) && !$(".m-screen").textContent.includes("❯") && !$(".m-screen").textContent.includes("for shortcuts"));
  chatFile = true;
  await tap('[data-go="agents"]');
  location.hash = "#review/r1/2";  await tap('[data-go="agents"]');
  location.hash = "#review/r1/2";
  await wait(60);

  // Wide code: Expand shows only the lines, unwrapped, with a sideways scroll in the box.
  check("the button says Expand", $(".m-wide").textContent === "Expand");
  await tap(".m-wide");
  check("the ✕ is a fixed round button", (() => { const b = $(".m-wide"); const r = b.getBoundingClientRect(); return b.textContent === "✕" && Math.round(r.width) === 30 && Math.round(r.height) === 30; })());
  check("Expand shows only the lines, unwrapped", $(".m").classList.contains("wide") && getComputedStyle($(".row .tx")).whiteSpace === "pre" && getComputedStyle($(".m .bar")).display === "none" && getComputedStyle($(".m h1")).display === "none");
  check("the wide view keeps the page from scrolling sideways", document.documentElement.scrollWidth <= window.innerWidth);
  {
    // Scrolled to the end, every row is as wide as the longest line, so the green
    // and red reach the end; the gutter stays at the left.
    const b = $(".m .body");
    const ln0 = $(".row .ln").getBoundingClientRect().left;
    b.scrollLeft = 1e6;
    await wait(30);
    const rs = $$(".row");
    const widest = Math.max(...rs.map((x) => x.querySelector(".tx").getBoundingClientRect().right));
    check("wide rows span the whole scroll width, all the same width", b.scrollLeft > 100 && rs.every((x) => Math.abs(x.getBoundingClientRect().width - rs[0].getBoundingClientRect().width) < 1 && x.getBoundingClientRect().right >= widest - 1), [b.scrollLeft, widest, rs.map((x) => Math.round(x.getBoundingClientRect().right)).slice(0, 4)]);
    check("the add and del rows keep their colour at the end of the scroll", (() => { const a = $(".row.add"); const r = a.getBoundingClientRect(); return r.right >= b.getBoundingClientRect().right - 1 && getComputedStyle(a).backgroundColor !== "rgba(0, 0, 0, 0)"; })());
    check("the gutter stays at the left when scrolled", rs.every((x) => Math.abs(x.querySelector(".ln").getBoundingClientRect().left - ln0) < 1) && getComputedStyle($(".row.add .ln")).backgroundColor === getComputedStyle($(".row.add")).backgroundColor);
    check("the file bar stays in view when scrolled", (() => { const f = $(".code .fh").getBoundingClientRect(); return f.left >= -1 && f.right <= window.innerWidth + 1; })());
    b.scrollLeft = 0;
  }
  await tap(".m-wide");
  check("✕ closes the wide view", !$(".m").classList.contains("wide") && getComputedStyle($(".row .tx")).whiteSpace === "pre-wrap");
  history.replaceState(null, "", location.pathname);

  // Ask.
  await tap(".bar [data-ask]");
  $(".sheet textarea").value = "Why map_err?";
  await tap("[data-sendask]");
  check("Ask sends the question for the step", called("review_ask").at(-1)?.[1].text === "Why map_err?" && called("review_ask").at(-1)[1].step === "s2");
  R = { ...R, threads: [{ id: "t1", step: "s2", busy: false, messages: [{ id: 1, me: true, text: "Why map_err?" }, { id: 2, me: false, text: "It keeps the **error**." }] }] };
  emit("review", R);
  await wait(40);
  check("the answer shows in the sheet when it comes", $(".answer")?.textContent === "It keeps the error." && !!$(".answer b"));
  await tap(".sheet [data-close]");
  // Reviewed.
  check("the gold button stays on one line", (() => { const b = $("[data-reviewed]"); return b.scrollHeight <= b.clientHeight + 2 && getComputedStyle(b).whiteSpace === "nowrap"; })());
  await tap("[data-reviewed]");
  check("Reviewed marks the step and goes on", called("review_mark").at(-1)?.[1].step === "s2" && called("review_mark").at(-1)[1].checked === true);
  R = { ...R, steps: [{ id: "s1", checked: true }, { id: "s2", checked: true }] };
  emit("review", R);
  await wait(40);
  check("after the last step, the overview offers Finish review", !!$(".bar [data-finish]") && $(".bar .gold").textContent === "Finish review");
  await tap(".bar [data-finish]");
  await wait(40);
  await tap('[data-event="APPROVE"]');
  await tap("[data-send]");
  const p = called("review_post").at(-1)?.[1];
  check("Finish sends the verdict with the plan token", p?.event === "APPROVE" && p.token === "tok");

  // A link opens a screen.
  location.hash = "#review/r1/2";
  await wait(60);
  check("#review/<id>/<n> opens that step", $(".top").textContent.includes("Step 2 of 2"));
  location.hash = "#review/r1/1";
  await wait(60);
  check("the hub's diagram of a step comes first, after the first paragraph", [...$$(".m-what > *")].map((x) => x.tagName + (x.textContent.includes("b_B --> b_A") ? "*" : "")).join() === "P,FIGURE*,FIGURE,P", [...$$(".m-what > *")].map((x) => x.tagName).join());
  check("the Ask pane's diagram shows on the phone too, with its player", $("section.drawn .dlabel")?.textContent === "Claude drew · Read errors" && $("section.drawn .dpos")?.textContent === "All 2 steps", $("section.drawn")?.outerHTML);
  check("the player's buttons are big enough for a thumb", [...$$("section.drawn .dbtn")].every((b) => b.getBoundingClientRect().height >= 40 && b.getBoundingClientRect().width >= 44), [...$$("section.drawn .dbtn")].map((b) => `${b.getBoundingClientRect().width}x${b.getBoundingClientRect().height}`).join(" "));
  check("a diagram keeps its dark colours in the phone's light theme", getComputedStyle($("section.drawn figure.diagram")).getPropertyValue("--fg").trim() === "#dfe4ec");
  $("section.drawn [data-dexp]")?.click();
  check("Expand on the phone shows the diagram over the whole screen", !!$(".dfull") && getComputedStyle($(".dfull")).display === "flex" && $(".dfull").getBoundingClientRect().width === innerWidth, $(".dfull")?.outerHTML.slice(0, 200));
  $(".dfull [data-dclose]")?.click();
  check("✕ closes it", !$(".dfull"));
  {
    const box = document.createElement("div");
    box.className = "m-what";
    $(".m-what")?.after(box);
    box.innerHTML = window.sbDiagram.html("%%sb-timeline\n" + JSON.stringify({ slot_ms: 12000, marks: [{ at: 3000, label: "attestation deadline" }, { at: 9000, label: "PTC deadline" }, { at: 9100, label: "another deadline right after" }], lanes: [{ actor: "Proposer prep", events: [{ n: 1, at: 9000, label: "first", late: false }, { n: 2, at: 9050, end: 9400, label: "second, <b>no html</b>", late: false }, { n: 3, at: 9100, label: "third", late: true }] }, { actor: "PTC", events: [{ n: 4, at: 9100, label: "votes", late: false }] }] }));
    await new Promise((ok) => setTimeout(ok, 50));
    const tl = box.querySelector("figure.diagram.tl");
    const svg = tl?.querySelector(".tlsvg");
    check("a slot timeline on the phone is laid out at the phone's width, with the lane names above their lanes", !!svg && +svg.getAttribute("width") <= innerWidth && [...tl.querySelectorAll(".tlactor")].every((t) => t.getAttribute("text-anchor") !== "end"), svg?.getAttribute("width"));
    box.remove();
  }
  {
    const box = document.createElement("div");
    box.className = "m-what";
    $(".m-what")?.after(box);
    box.innerHTML = window.sbDiagram.html("%%sb-tree\n" + JSON.stringify({ pos_name: "slot", nodes: [
        { id: "G", pos: 0, parts: ["EMPTY"], status: "canon", tags: [] },
        { id: "P", pos: 1, parent: "G", parts: ["FULL"], status: "normal", tags: [], label: "payload <b>invalidated</b>" },
        { id: "B", pos: 2, parent: "P", parent_part: "FULL", parts: [], status: "missing", tags: [], label: "B's bid.block_hash = A's payload hash" },
        { id: "A", pos: 3, parent: "G", parts: ["FULL", "EMPTY"], status: "canon", tags: [] },
        { id: "C", pos: 5, parent: "A", parent_part: "FULL", parts: [], status: "head", tags: ["40%", "+boost"] }],
      links: [{ from: "B", to: "A", to_part: "FULL", wrong: true, label: "old lookup" }] }));
    await new Promise((ok) => setTimeout(ok, 50));
    const svg = box.querySelector(".trsvg");
    check("a block tree on the phone fits the screen", !!svg && svg.getBoundingClientRect().width <= innerWidth, svg?.getBoundingClientRect().width);
    box.remove();
  }
  check("a mermaid block in a step is a diagram between its paragraphs", [...$$(".m-what figure.diagram")].some((f) => f.textContent.includes("flowchart LR")) && [...$$(".m-what > p")].map((p) => p.textContent).join("|") === "Before: it swallowed errors.|Now: it returns them.", $(".m-what")?.innerHTML);
  location.hash = "#review/r1/2/notes";
  await wait(400);
  check("#review/<id>/<n>/notes scrolls to the note cards", $(".body").scrollTop > 0 || $("#notes").getBoundingClientRect().top < window.innerHeight, $(".body").scrollTop);
  location.hash = "#review/r1";
  await wait(60);
  check("#review/<id> opens the overview", $(".m h1")?.textContent === "Fix redb backend bugs" && !$(".top").textContent.includes("Step"));
  check("the overview shows each lens's answer and the picks as chips", $(".m-lens")?.textContent === "Redb rules · needs a changeEvery write goes through one transaction." && [...$$(".m-lenses .m-chip")].map((c) => c.textContent + ":" + c.getAttribute("aria-pressed")).join() === "Redb rules:true,Compare with Prysm:false", $(".m-lenses")?.innerHTML);
  await tap('[data-lens="prysm"]');
  await wait(60);
  check("a tap on a lens picks it for the PR, and the overview says the guide ran with other lenses", JSON.stringify(called("lens_pick").at(-1)?.[1]) === JSON.stringify({ repo: "sigp/lighthouse", number: 10566, id: "prysm", on: true }) && $('[data-lens="prysm"]').getAttribute("aria-pressed") === "true" && $(".m-lenses").textContent.includes("A restart of the review uses them"), JSON.stringify(called("lens_pick")));
  location.hash = "#review/10566/2";
  await wait(60);
  check("#review/<PR number>/<n> opens that step too", $(".top").textContent.includes("Step 2 of 2"));
  location.hash = "#reviews";
  await wait(60);
  check("#reviews opens the tab", $(".tabs [aria-current]")?.textContent.includes("Reviews"));

  // Agents (42.5).
  await tap('[data-go="reviews"]');
  await tap('[data-tab="agents"]');
  check("Agents puts the permit first, with Allow and Deny", $$(".m h2")[0].textContent.startsWith("Needs you") && $(".permit pre").textContent === "Bash: cargo test -p store" && $$(".card").length === 2 && $$(".m h2")[1].textContent === "Your turn · 1");
  check("a question from an agent says so, with no Allow or Deny", (() => { const q = $$(".permit")[1]; return q.textContent.includes("asks you a question") && !q.querySelector("[data-permit]") && !q.textContent.includes("AskUserQuestion"); })());
  check("the tab bar counts what needs you", $('[data-tab="agents"] .m-badge')?.textContent === "2");
  await tap('[data-permit][data-allow="1"]');
  check("Allow answers the permit", called("permit_answer").at(-1)?.[1].permit === "p61-1" && called("permit_answer").at(-1)[1].allow === true);
  await tap('[data-agent="p7"]');
  await wait(40);
  check("you can write while it works, to the agent by name", !$("[data-say]").disabled && $("[data-say]").placeholder === "Message backfill");
  check("an empty field is one line high", $("[data-say]").getBoundingClientRect().height < 40, $("[data-say]").getBoundingClientRect().height);
  // Tools: three or more in a row fold into one row; the running one stays out.
  check("4 done tools in a row fold into one row that says so", (() => { const f = $(".m-tools"); return f && !f.open && f.querySelector(":scope > summary").textContent.includes("Used 4 tools · 1 failed") && f.classList.contains("err"); })());
  check("the running tool stays in sight, out of the fold", (() => { const r = $(".m-tool.run"); return r && !r.closest(".m-toolrun") && r.textContent.includes("Step e runs"); })());
  check("in the fold, each tool keeps its own mark", (() => { const ok = $(".m-toolrun .m-tool.ok .m-ti"); return ok && getComputedStyle(ok).color !== getComputedStyle($(".m-toolrun .m-tool.err .m-ti")).color; })());
  $(".m-tools > summary").click();
  await wait(20);
  check("a tap opens the fold: the 4 tools", $(".m-tools").open && $$(".m-toolrun > .m-tool").length === 4);
  $("[data-say]").value = "And then run clippy.";
  $("[data-say]").dispatchEvent(new Event("input", { bubbles: true }));
  await tap("[data-saysend]");
  check("a message to a working agent shows as waiting until it stops", called("pane_say").at(-1)?.[1].text === "And then run clippy." && $(".m-msg.queued")?.textContent.includes("And then run clippy.") && $(".m-msg.queued .m-q")?.textContent === "Sends when it stops" && $("[data-say]").value === "");
  check("the open fold stays open when the chat paints again", $(".m-tools")?.open);
  // A hub from before the wait says no: the text stays, and goes in when the agent waits.
  oldHub = true;
  const n0 = called("pane_say").length;
  $("[data-say]").value = "Then fmt.";
  $("[data-say]").dispatchEvent(new Event("input", { bubbles: true }));
  await tap("[data-saysend]");
  check("a no from the hub keeps your text, and says it sends when the agent stops", $("[data-say]").value === "Then fmt." && $(".m-pend")?.textContent.includes("Sends when it stops") && !/working/i.test($(".undo")?.textContent || "") && $("[data-saysend]").disabled, [$("[data-say]").value, $(".m-pend")?.textContent, $(".undo")?.textContent, $("[data-saysend]").disabled]);
  const p7 = panes.find((x) => x.id === "p7");
  p7.lamp = "turn";
  emit("panes", panes);
  await wait(40);
  check("it goes in by itself when the agent waits, and the field clears", called("pane_say").length === n0 + 2 && called("pane_say").at(-1)[1].text === "Then fmt." && $("[data-say]").value === "" && !$(".m-pend"));
  oldHub = false;
  p7.lamp = "working";
  emit("panes", panes);
  await tap('[data-go="agents"]');
  // You (42.6).
  await tap('[data-tab="you"]');
  check("You shows the hub", $(".body").textContent.includes("archlinux") && $(".body").textContent.includes("Linked"));
  ui.setHub({ linked: false, seen: "2 min ago" });
  check("a lost link shows grey, says Offline, and a strip says when it was last seen", !$(".hub .dot.on") && $(".hub").textContent.includes("Offline") && $(".m-offline")?.textContent.includes("Last seen 2 min ago"));
  {
    const n = called("panes").length;
    emit("link", { up: true });
    await wait(40);
    check("the link back up drops the strip and loads the agents again", !$(".m-offline") && !!$(".hub .dot.on") && called("panes").length > n);
    emit("link", { up: false });
    await wait(20);
    check("a link event that goes down shows the strip at once", !!$(".m-offline"));
    emit("link", { up: true });
    await wait(40);
  }
  await tap("[data-unpair]");
  check("Remove this phone asks first, and does nothing yet", $(".sheet h3")?.textContent === "Remove this phone?" && !!$(".sheet [data-unpairok]") && !unpaired);
  await tap(".sheet [data-close]");
  check("Cancel keeps the phone", !$(".sheet") && !unpaired);
  // The look: System, Light or Dark, kept on this phone.
  check("the look is System at first", $('button[data-theme="system"]').getAttribute("aria-checked") === "true" && $(".m").dataset.theme === "system");
  await tap('button[data-theme="light"]');
  check("Light gives the light colours whatever the phone says", $(".m").dataset.theme === "light" && getComputedStyle($(".m")).backgroundColor === "rgb(247, 247, 245)");
  await tap('button[data-theme="dark"]');
  check("Dark gives the dark colours whatever the phone says", $(".m").dataset.theme === "dark" && getComputedStyle($(".m")).backgroundColor === "rgb(17, 21, 28)");
  check("the look is kept on the phone", (() => { try { return localStorage.getItem("sbm.theme") === "dark"; } catch (_) { return true; } })());
  await tap('button[data-theme="system"]');

  check("no text from the hub becomes markup", (() => { prs.prs[0].title = "<img src=x onerror=window.__x=1>"; return true; })());
  await tap('[data-tab="prs"]');
  await tap("[data-reloadprs]");
  await wait(40);
  check("no script from the hub runs", window.__x === undefined && !$(".m img"));
  {
    let seed = 7;
    const rnd = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
    const frame = "─━│┃┌┐└┘├┤┬┴┼╭╮╯╰═║╔╗╚╝ ";
    let bad = null;
    for (let k = 0; k < 300 && !bad; k++) {
      const junk = Array.from({ length: 1 + rnd(150) }, () => frame[rnd(frame.length)]).join("");
      const word = `w${k} ok`;
      panes.find((x) => x.id === "p9").tail = [junk, `│ ${word} │`, junk];
      ui.state.view = { kind: "agent", id: "p9" };
      ui.state.chat.set("p9", { session: false, items: [], more: 0 });
      emit("panes", panes);
      const txt = $(".m-screen")?.textContent || "";
      if (/[─━═]/.test(txt) || !txt.includes(word)) bad = [junk, txt];
    }
    check("random frame lines never show, and the words inside a box always do", !bad, bad);
  }
  check("no page error", !window.__errors?.length, window.__errors);

  const pre = document.createElement("pre");
  pre.id = "__results";
  pre.textContent = JSON.stringify(results);
  (window.parent !== window ? window.parent.document.body : document.body).appendChild(pre);
  // In a browser with no --dump-dom (Safari in the iOS simulator), ?post on the page sends them.
  if ((window.parent !== window ? window.parent.location.search : location.search).includes("post")) fetch("/results", { method: "POST", body: pre.textContent }).catch(() => {});
})();
window.__errors = [];
window.addEventListener("error", (e) => window.__errors.push(String(e.message)));
