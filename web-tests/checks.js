// Clicks through the UI and writes the results into #__results as JSON.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const results = [];
  // The results so far stay in the page, with a last line that says the checks did
  // not finish: a check that hangs past the time budget still shows where.
  const out = document.createElement("pre");
  out.id = "__results";
  out.hidden = true;
  document.body.appendChild(out);
  const show = (end) => {
    out.textContent = JSON.stringify(end ? results : [...results, { name: `the checks did not finish (last: ${results.at(-1)?.name ?? "none"})`, ok: false }]);
    // In a browser with no --dump-dom (Safari in a simulator), ?post sends the end.
    if (end && location.search.includes("post")) fetch("/results", { method: "POST", body: out.textContent }).catch(() => {});
  };
  const check = (name, ok, info) => { results.push({ name, ok: !!ok, info: ok ? undefined : info }); show(false); };
  show(false);
  const called = (cmd) => window.__calls.filter((c) => c[0] === cmd);
  const local_mode = () => $("#rsteps .fileitem, #rsteps [data-f]") ? "files" : "guide";
  const key = (k, o = {}) => window.dispatchEvent(new KeyboardEvent("keydown", { key: k, code: o.code || (k === " " ? "Space" : "Key" + k.toUpperCase()), ctrlKey: !!o.ctrl, shiftKey: !!o.shift, bubbles: true }));
  const screen = () => { const b = window.SB.term.buffer.active; let s = ""; for (let i = 0; i < b.length; i++) s += b.getLine(i).translateToString(true) + "\n"; return s; };
  const docKey = (k) => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));

  await wait(400);

  // Board
  check("three tiles", $$("#board .pane").length === 3, $$("#board .pane").length);
  check("unseen tiles get the class", $$(".pane.unseen").length === 2);
  check("tally lists needs before turn", /1 needs you.*1 your turn/.test($("#tally").textContent), $("#tally").textContent);
  check("ANSI is stripped from tails", !$("#board").textContent.includes("\x1b") && $("#board").textContent.includes("test result: ok"));
  // The shell (SPEC 33): a wide rail on the Board, one 52 px header, no tab bar.
  check("the rail is wide on the Board, with Board, Tasks, Today, Work, Lenses, Writing, Plugins and Reviews", document.body.classList.contains("rail-wide") && Math.round($("#rail").getBoundingClientRect().width) === 184
    && $$("#tabs .nav").map((b) => b.querySelector(".nl").textContent).join() === "Board,Tasks,Today,Work,Lenses,Writing,Plugins,Reviews" && $('#tabs [data-tab="board"]').getAttribute("aria-current") === "page",
    `${$("#rail").getBoundingClientRect().width} ${$$("#tabs .nav").map((b) => b.textContent).join("|")}`);
  check("the board header is 52 px, with the state chips and Next waiting", Math.round($("#bhead").getBoundingClientRect().height) === 52 && !!$('#tally [data-jump="needs"]') && !!$("#bnext") && !$("#bhead h1"));
  check("the leader shows only while it waits for its key", $("#leader").hidden);
  check("each state chip has the shape of its lamp", $('#tally [data-jump="needs"] svg.lamp')?.dataset.shape === "needs" && $('#tally [data-jump="turn"] svg.lamp')?.dataset.shape === "turn");
  check("permit buttons on the tile", !!$('[data-allow="p2-1"]') && !!$('[data-deny="p2-1"]'));
  check("nvim tile has no nvim button", !$('.pane[data-id="p3"] [data-nvim]'));
  check("connection button shows a", $("#conn").textContent === "a");
  {
    // The title row has only the unseen dot, the name, the state and Close: the chips
    // and the other buttons sit on the last row, so a long name keeps its room.
    const row = $('.pane[data-id="p1"] .ptitle');
    check("the title row holds only the name, the state and Close; the last row holds the chips and the task", [...row.querySelectorAll("button")].every((b) => b.dataset.close !== undefined) && !!row.querySelector("[data-close]") && row.querySelector(".state")?.textContent === "Your turn"
      && $$('.pane[data-id="p1"] .pfoot [data-part]').length === 2 && !!$('.pane[data-id="p1"] .pfoot [data-ptask]'), $('.pane[data-id="p1"]').innerHTML);
    const name = $('.pane[data-id="p1"] .name');
    check("the name takes most of the title row", name.getBoundingClientRect().width > row.getBoundingClientRect().width * 0.5, `${name.getBoundingClientRect().width} of ${row.getBoundingClientRect().width}`);
    check("the nvim and term chips show with no hover (SPEC 28.3)", getComputedStyle($('.pane[data-id="p2"] [data-part="nvim"]')).display !== "none" && getComputedStyle($('.pane[data-id="p2"] [data-part="term"]')).display !== "none");
    check("an unseen tile has a dot, a seen one none", getComputedStyle($('.pane[data-id="p1"] .udot')).display !== "none" && getComputedStyle($('.pane[data-id="p3"] .udot')).display === "none");
    check("a tile shows two tail lines at most, with no ANSI", $('.pane[data-id="p1"] .term-tail').textContent === "test result: ok\nDone.", JSON.stringify($('.pane[data-id="p1"] .term-tail').textContent));
  }
  check("worktree tile is named by branch", $('.pane[data-id="p2"] .name').textContent === "il", $('.pane[data-id="p2"] .name').textContent);

  // Drag p3 onto the left half of p1: p3 goes first.
  {
    const from = $('.pane[data-id="p3"]').getBoundingClientRect();
    const to = $('.pane[data-id="p1"]').getBoundingClientRect();
    const pt = (x, y) => ({ clientX: x, clientY: y, bubbles: true, button: 0, pointerId: 1 });
    const fy = from.top + from.height / 2, ty = to.top + to.height / 2;
    $('.pane[data-id="p3"] .term-tail').dispatchEvent(new PointerEvent("pointerdown", pt(from.left + 40, fy)));
    window.dispatchEvent(new PointerEvent("pointermove", pt(from.left + 30, fy)));
    window.dispatchEvent(new PointerEvent("pointermove", pt(to.left + 20, ty)));
    check("drag marks the drop side", $('.pane[data-id="p1"]').classList.contains("drop-before"));
    window.dispatchEvent(new PointerEvent("pointerup", pt(to.left + 20, ty)));
    $('.pane[data-id="p3"] .term-tail')?.click();
    await wait(50);
    const order = called("pane_reorder")[0]?.[1].ids;
    check("drop saves the new order", JSON.stringify(order) === '["p3","p1","p2"]', JSON.stringify(order));
    check("board shows the new order", $$("#board .pane").map((p) => p.dataset.id).join() === "p3,p1,p2");
    check("a drag is not a click", !called("pane_expand").length);
    window.__emit("panes", structuredClone(window.__data.panes));
    await wait(50);
  }

  // The inspector (SPEC 33): closed at first; Leader i opens it on the focused tile.
  {
    const facts = () => Object.fromEntries($$("#insp .ifacts dt").map((d) => [d.textContent, d.nextElementSibling.textContent]));
    check("the inspector starts closed, with its toggle in the header", $("#insp").hidden && !$("#itoggle").hidden && $("#itoggle").getAttribute("aria-pressed") === "false");
    $('.pane[data-id="p1"]').focus();
    await wait(60);
    key(" ", { ctrl: true, code: "Space" });
    key("i");
    await wait(20);
    check("Leader i opens the inspector of the focused tile, 280 px wide", !$("#insp").hidden && Math.round($("#insp").getBoundingClientRect().width) === 280 && $("#insp .ititle").textContent === "lighthouse" && $("#itoggle").getAttribute("aria-pressed") === "true",
      `${$("#insp").hidden} ${$("#insp").getBoundingClientRect().width} ${$("#insp .ititle")?.textContent}`);
    check("the inspector shows the repo, the branch and the rust-analyzer memory", facts().Repo === "lighthouse" && facts().Branch === "unstable" && facts()["rust-analyzer"] === "2.4 GB" && !facts().Bash && facts().Task === "Review PR 10071", JSON.stringify(facts()));
    check("the inspector has the repeat actions, then Close pane at the end", $$("#insp .iacts [data-iact]").map((b) => b.dataset.iact).join() === "lreview,taskmenu,rename,left,right" && $$("#insp .idanger [data-iact]").map((b) => b.dataset.iact).join() === "close",
      $$("#insp [data-iact]").map((b) => b.dataset.iact).join());
    check("the open inspector is remembered for the board", localStorage.getItem("sb.insp.board") === "1");
    $('.pane[data-id="p2"]').focus();
    await wait(80);
    check("a sandboxed agent says so in the inspector, others do not (SPEC 31)", facts().Bash === "sandbox" && $("#insp .ititle").textContent === "il", JSON.stringify(facts()));
    check("Allow is gold on the focused tile", $('[data-allow="p2-1"]').classList.contains("primary"));
    $('.pane[data-id="p1"]').focus();
    await wait(80);
    check("Allow is neutral on a tile without the focus", !$('[data-allow="p2-1"]').classList.contains("primary") && facts().Repo === "lighthouse");
    $('#insp [data-iact="close"]').click();
    await wait(20);
    check("Close pane in the inspector closes the focused pane", called("pane_close").at(-1)?.[1].id === "p1");
    const t3 = $('.pane[data-id="p3"]');
    t3.focus();
    t3.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
    await wait(20);
    check("Delete on a focused tile closes its pane", called("pane_close").at(-1)?.[1].id === "p3");
    $('.pane[data-id="p2"] [data-close]').click();
    await wait(20);
    check("the close button of a tile closes its pane and opens nothing", called("pane_close").at(-1)?.[1].id === "p2" && window.SB.S.live !== "p2");
    window.SB.expand("p1");
    for (let i = 0; i < 30 && window.SB.S.live !== "p1"; i++) await wait(40);
    const live = window.SB.S.live;
    $("#livetitle [data-close]")?.click();
    await wait(20);
    check("the close button of the live title closes the live pane", !!live && called("pane_close").at(-1)?.[1].id === live, live);
    window.SB.setTab("tasks");
    await wait(30);
    check("the Tasks screen has no inspector, and the rail is narrow there", $("#insp").hidden && $("#itoggle").hidden && Math.round($("#rail").getBoundingClientRect().width) === 52 && !document.body.classList.contains("rail-wide"));
    window.SB.setTab("board");
    await wait(30);
    check("back on the board its inspector is open again", !$("#insp").hidden);
    $("#itoggle").click();
    await wait(20);
    check("the toggle closes it, and that is remembered", $("#insp").hidden && localStorage.getItem("sb.insp.board") === "0");
  }

  $('[data-allow="p2-1"]').click();
  await wait(50);
  check("allow calls permit_answer", called("permit_answer").some((c) => c[1].permit === "p2-1" && c[1].allow === true));

  // Expand and the live pane
  $('.pane[data-id="p1"] .term-tail').click();
  await wait(300);
  check("click expands", called("pane_expand").some((c) => c[1].id === "p1"));
  check("live section shows", !$("#live").hidden && $("#view-board").classList.contains("has-live"));
  check("the live pane keeps its tile, in its place and marked", $$("#board .pane").map((p) => p.dataset.id).join() === "p1,p2,p3" && $('#board .pane[data-id="p1"]').classList.contains("is-live"), $$("#board .pane").map((p) => p.dataset.id + ":" + p.className).join());
  check("the live tile is light blue", getComputedStyle($('#board .pane[data-id="p1"]')).borderTopColor === "rgb(124, 196, 240)", getComputedStyle($('#board .pane[data-id="p1"]')).borderTopColor);
  {
    const before = window.__calls.filter((c) => c[0] === "pane_expand").length;
    $('.pane[data-id="p1"] .term-tail').click();
    await wait(100);
    check("a click on the live tile does not expand it again", window.__calls.filter((c) => c[0] === "pane_expand").length === before);
  }
  // Many tiles with a live pane: they wrap in rows and stay inside the window.
  {
    const extra = Array.from({ length: 14 }, (_, i) => Object.assign(structuredClone(window.__data.panes[2]), { id: `px${i}`, tree: `/c/extra-${i}` }));
    window.__emit("panes", [...window.__data.panes, ...extra]);
    await wait(150);
    const tiles = $$("#board .pane");
    const right = Math.max(...tiles.map((t) => t.getBoundingClientRect().right));
    const rows = new Set(tiles.map((t) => Math.round(t.getBoundingClientRect().top))).size;
    check("tiles wrap into rows and stay inside the window", right <= window.innerWidth + 1 && rows > 1 && document.documentElement.scrollWidth <= window.innerWidth, `right=${right} width=${window.innerWidth} rows=${rows}`);
    check("the tile rows scroll under the live pane", $("#board").scrollHeight > $("#board").clientHeight && $("#live").getBoundingClientRect().height >= 228, `${$("#board").scrollHeight} ${$("#board").clientHeight} live=${$("#live").getBoundingClientRect().height}`);
    window.__emit("panes", window.__data.panes);
    await wait(100);
  }
  // Without parts, the agent's terminal takes the full height of the live pane.
  {
    await wait(150);
    const t = window.SB.term;
    const cell = t._core._renderService.dimensions.css.cell.height;
    // The tiles above went: the pane grows, and the fit follows 60 ms after the
    // resize observer. Wait for it, up to a second, as for the review terminal.
    const fits = () => { const h = $("#term").getBoundingClientRect().height; return t.rows * cell <= h - 6 && (t.rows + 1) * cell > h - 6; };
    // The test browser does not fire the ResizeObserver reliably: a window resize fits too.
    for (let i = 0; i < 20 && !fits(); i++) { if (i % 5 === 4) window.dispatchEvent(new Event("resize")); await wait(50); }
    const box = $("#term").getBoundingClientRect().height, part = $("#pagent").getBoundingClientRect().height;
    const sent = window.__calls.filter((c) => c[0] === "pane_resize").at(-1)?.[1];
    check("the live terminal fills the pane in height", box === part && t.rows * cell <= box - 6 && (t.rows + 1) * cell > box - 6 && sent?.rows === t.rows, JSON.stringify({ box, part, rows: t.rows, cell, sent }));
    // At every height the last row shows: the fit takes off the 6 px of padding.
    const cut = [];
    for (let h = 300; h < 300 + Math.ceil(cell) + 2; h++) {
      $("#term").style.height = `${h}px`;
      // The test browser does not fire the ResizeObserver reliably: a window resize fits too.
      window.dispatchEvent(new Event("resize"));
      // The fit runs 60 ms later, and xterm repaints a moment after it.
      const fitted = () => t.rows * cell <= h - 6 && (t.rows + 1) * cell > h - 6;
      // Where the last row ends: the screen's top plus the rows. Headless Chrome on
      // newer runners can leave the painted screen at its old size for a while.
      const bottom = () => $("#term .xterm-screen").getBoundingClientRect().top + t.rows * cell, edge = () => $("#term").getBoundingClientRect().bottom;
      await wait(100);
      for (let i = 0; i < 15 && !(fitted() && bottom() <= edge() + 0.5); i++) await wait(40);
      if (!fitted() || bottom() > edge() + 0.5) cut.push({ h, rows: t.rows, bottom: bottom(), edge: edge() });
    }
    $("#term").style.height = "";
    window.dispatchEvent(new Event("resize"));
    await wait(200);
    check("no height cuts off the last row of the live terminal", cut.length === 0, JSON.stringify(cut));
  }
  check("pane_resize before expand", window.__calls.findIndex((c) => c[0] === "pane_resize") < window.__calls.findIndex((c) => c[0] === "pane_expand"));
  await wait(100);
  check("terminal drew the screen", screen().includes("hello from the live pane"), screen().slice(0, 80));
  // A copy of a program in the pane (OSC 52) goes to the clipboard here (SPEC 29.11).
  {
    const t = window.SB.term;
    const n = called("clip_write").length;
    const text = "copied ✓ line";
    const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(text)));
    await new Promise((ok) => t.write(`\x1b]52;c;${b64}\x07`, ok));
    await new Promise((ok) => t.write("\x1b]52;c;?\x07", ok));
    await wait(20);
    check("an OSC 52 copy in the pane writes the clipboard here, and a query writes nothing", called("clip_write").length === n + 1 && called("clip_write").at(-1)[1].text === text, JSON.stringify(called("clip_write")));
    // Claude Code in tmux wraps it: ESC P tmux; ESC ESC ] 52 ; c ; <b64> BEL ESC \.
    await new Promise((ok) => t.write(`\x1bPtmux;\x1b\x1b]52;c;${btoa("in tmux")}\x07\x1b\\`, ok));
    await wait(20);
    check("an OSC 52 in tmux's wrap writes the clipboard too", called("clip_write").length === n + 2 && called("clip_write").at(-1)[1].text === "in tmux", JSON.stringify(called("clip_write").at(-1)));
  }
  // An image on the clipboard goes to the hub as a file (SPEC 29.10); text pastes as text.
  {
    const paste = (files, text) => {
      const dt = new DataTransfer();
      if (text) dt.setData("text/plain", text);
      for (const f of files) dt.items.add(f);
      $("#term textarea").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    };
    const png = new File([new Uint8Array([137, 80, 78, 71, 1, 2, 3])], "shot.png", { type: "image/png" });
    const before = called("pane_image").length;
    window.SB.S.pasting = null;
    paste([png]);
    await window.SB.S.pasting;
    const sent = called("pane_image").at(-1)?.[1];
    check("an image paste sends the image to the hub for the live pane", sent?.id === window.SB.S.live && sent?.ext === "png" && sent?.data === btoa(String.fromCharCode(137, 80, 78, 71, 1, 2, 3)), JSON.stringify({ sent, live: window.SB.S.live, ta: !!$("#term textarea"), toast: $("#toast")?.textContent }));
    window.SB.S.pasting = null;
    paste([png], "some text");
    await wait(20);
    check("a paste with text and an image pastes the text, not the image", called("pane_image").length === before + 1 && window.SB.S.pasting === null);
  }
  window.__emit("pane_output", { pane: "p1", data: btoa("streamed bytes") });
  await wait(100);
  check("stream writes to the terminal", screen().includes("streamed bytes"), screen().slice(0, 120));

  // Rename on the live title survives a pane update.
  $("#livetitle .name").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  window.__emit("pane", Object.assign({}, window.__data.panes[0], { tail: ["new line"] }));
  await wait(50);
  check("rename survives a pane event", $("#livetitle .name")?.contentEditable === "true");
  $("#livetitle .name").textContent = "my title";
  $("#livetitle .name").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await wait(50);
  check("rename saves", called("pane_rename").some((c) => c[1].id === "p1" && c[1].title === "my title"));
  {
    // The Work environment tab finds its agent by its title (SPEC 30): no other pane gets it.
    $("#livetitle .name").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    $("#livetitle .name").textContent = window.SB.WORK_TITLE;
    $("#livetitle .name").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await wait(20);
    check("a rename to the work agent's title is refused", !called("pane_rename").some((c) => c[1].title === window.SB.WORK_TITLE) && !$("#toast").hidden && $("#toast").textContent.includes("Pick another name"), $("#toast").textContent);
    $("#toast").hidden = true;
  }

  // Leader keys: Ctrl+Space, then x collapses.
  key(" ", { ctrl: true, code: "Space" });
  check("leader shows", !$("#leader").hidden);
  key("x");
  await wait(100);
  check("leader x collapses, and the leader hides", $("#live").hidden && called("pane_collapse").length === 1 && $("#leader").hidden);
  key(" ", { ctrl: true, code: "Space" });
  key("j");
  await wait(300);
  check("leader j opens the most urgent unseen tile", called("pane_expand").slice(-1)[0]?.[1].id === "p2", JSON.stringify(called("pane_expand")));

  // A pane event updates one tile.
  window.__emit("pane", Object.assign({}, window.__data.panes[0], { lamp: "limit", unseen: true, summary: "API Error: Rate limit reached", alert: true }));
  await wait(50);
  check("limit tile offers a switch", $('.pane[data-id="p1"] [data-switch]')?.textContent === "Switch to b", "live=" + window.SB.S.live + " board=" + $$("#board .pane").map((p) => p.dataset.id + ":" + p.dataset.lamp).join() + " title=" + $("#livetitle").innerHTML.slice(0, 300));
  {
    // A state chip of the board header goes to the next tile in that state.
    $('#tally [data-jump="limit"]').click();
    await wait(150);
    check("a state chip goes to the next tile in its state", called("pane_expand").at(-1)?.[1].id === "p1", JSON.stringify(called("pane_expand").at(-1)));
    $("#bnext").click();
    await wait(150);
    check("Next waiting goes to the most urgent unseen tile", called("pane_expand").at(-1)?.[1].id === "p2", JSON.stringify(called("pane_expand").at(-1)));
  }

  // Launcher
  $("#newpane").click();
  await wait(100);
  check("launcher opens", !$("#launcher").hidden);
  const q = $("#lq");
  q.value = "time";
  q.dispatchEvent(new Event("input"));
  await wait(50);
  check("fuzzy filter", $$("#lrepos li[data-i]").length === 1 && $("#lrepos").textContent.includes("timeways"));
  q.value = "light";
  q.dispatchEvent(new Event("input"));
  await wait(50);
  check("dirty repo defaults to new worktree", $('#lwhere [data-v="new"]').getAttribute("aria-pressed") === "true");
  check("branch input shows for new worktree", !$("#lbranch").hidden);
  q.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await wait(50);
  check("no branch: an error, no open", $("#lerr").textContent.includes("branch") && !called("pane_open").length, $("#lerr").textContent);
  $("#lbranch").value = "feat-x";
  $("#lgo").click();
  await wait(400);
  const open = called("pane_open")[0]?.[1].req;
  check("open sends the request", open && open.repo === "/c/lighthouse" && open.place === "new" && open.branch === "feat-x" && open.run === "claude", JSON.stringify(open));
  check("launcher closes after open", $("#launcher").hidden);

  // A PR with a closed round: the launcher offers the next round, or a full review.
  $("#newpane").click();
  await wait(50);
  q.value = "https://github.com/sigp/lighthouse/pull/999";
  q.dispatchEvent(new Event("input"));
  await wait(100);
  check("a closed review offers a fresh full review first, picked", $$("#lrepos li[data-pr]")[0]?.dataset.pr === "1" && $('#lrepos li[data-pr="1"]').getAttribute("aria-selected") === "true" && $('#lrepos li[data-pr="0"]').textContent.includes("Round 2 of #999") && $("#lrepos").textContent.includes("you sent 2 reviews"), $("#lrepos").textContent);
  q.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  await wait(20);
  check("down picks the next round", $('#lrepos li[data-pr="0"]').getAttribute("aria-selected") === "true");
  $("#lgo").click();
  await wait(400);
  check("the next round opens from the closed round", called("review_open")[0]?.[1].roundOf === "r0", JSON.stringify(called("review_open")[0]?.[1]));
  window.SB.setTab("board");

  $("#newpane").click();
  await wait(50);
  q.value = "https://github.com/sigp/lighthouse/pull/10071";
  q.dispatchEvent(new Event("input"));
  await wait(50);
  check("PR URL shows a review item", $("#lrepos").textContent.includes("Review 10071") && $("#lrows").hidden);
  $("#lgo").click();
  await wait(400);
  check("PR URL opens the review tab", called("review_open").length === 2 && called("review_open")[1][1].roundOf === null && !$("#view-review").hidden);

  // Review
  check("the open review is in the Reviews menu and under Reviews on the wide rail", $$('#revmenu [data-tab="r1"]').length === 1 && $$('#revsubs [data-tab="r1"]').length === 1);
  {
    // The rail is narrow on a review: icons with tooltips that name the Leader key.
    check("a review tab has the narrow rail and no tab bar", !document.body.classList.contains("rail-wide") && Math.round($("#rail").getBoundingClientRect().width) === 52 && !$(".bar") && !$("#tabs .tab"));
    check("the rail tooltips name the Leader keys", $('#tabs [data-tab="board"]').title.endsWith("(Leader b)") && $('#tabs [data-tab="tasks"]').title.endsWith("(Leader t)") && $('#tabs [data-tab="work"]').title.endsWith("(Leader w)") && $("#revtab").title.endsWith("(Leader r)"), $("#revtab").title);
    check("the Board icon has a badge of the tiles that wait on you", $('#tabs [data-tab="board"] .rbadge').textContent !== "" && $('#tabs [data-tab="board"] .rbadge').classList.contains("hot"));
    check("the Reviews entry shows the open review", $("#revtab").getAttribute("aria-current") === "page" && $("#revtab").title.includes("#10071") && $("#revtab .rbadge").textContent === String(window.SB.S.reviews.size), $("#revtab").title);
    check("the review menu starts closed", $("#revmenu").hidden);
    $("#revtab").click();
    check("a click opens the menu of open reviews", !$("#revmenu").hidden && $$('#revmenu [data-tab]').length === window.SB.S.reviews.size && $("#revmenu").textContent.includes("Add IL transactions"), $("#revmenu").textContent);
    // A review that works sends many updates: the open menu and its items stay.
    const item = $('#revmenu [data-tab]');
    const r = window.SB.S.reviews.get(item.dataset.tab);
    window.__emit("review", { ...r, status: "writing" });
    window.__emit("review", { ...r, status: "writing" });
    check("a review update keeps the open menu and the item under the mouse", !$("#revmenu").hidden && $('#revmenu [data-tab]') === item && item.isConnected && item.textContent.includes("writing"), item.textContent);
    window.__emit("review", r);
    document.body.click();
    check("a click outside closes the menu", $("#revmenu").hidden);
    $("#revtab").click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    check("Escape closes the menu", $("#revmenu").hidden);
    // The inspector of a review: the facts and Close review (phase 2 adds the rest).
    window.SBInsp.open();
    check("a review has its own inspector, with its facts and Close review", !$("#insp").hidden && $("#insp").textContent.includes("sigp/lighthouse #10071") && !!$('#insp .idanger [data-iact="close"]') && localStorage.getItem("sb.insp.review") === "1", $("#insp").textContent);
    window.SBInsp.close();
    check("the review header leaves room for the inspector toggle", parseInt(getComputedStyle($("#rhead")).paddingRight) >= 60 && $("#rhead").getBoundingClientRect().height >= 52);
    // C v2 (SPEC 11.1): the title, #N · round, the state of the guide, and one gold button.
    check("the review header is one 52 px row: the title, the number and round, the guide state, Finish review, Close", Math.round($("#rhead").getBoundingClientRect().height) === 52
      && $("#rtitle").textContent === "Add IL transactions" && getComputedStyle($("#rtitle")).fontSize === "20px" && $("#rmeta").textContent === "#10071 · round 1"
      && $("#rstat").textContent.includes("guide ready") && !!$("#rstat .sdot.s-ready")
      && $$("#view-review .btn.primary").length === 1 && $('#rhead [data-act="finish"]').classList.contains("primary") && $('#rhead [data-act="finish"]').textContent === "Finish review · 1"
      && !$('#rhead [data-act="newcommits"]') && !!$('#rhead [data-act="close"]') && !$('#rhead [data-act="restart"]'), $("#rhead").textContent);
    check("the columns: steps 232 px and Claude 290 px by default", Math.round($("#rcols > .rside").getBoundingClientRect().width) === 232 && Math.round($("#rcols > .rclaude").getBoundingClientRect().width) === 290,
      [...$$("#rcols > .col")].map((c) => Math.round(c.getBoundingClientRect().width)).join());
    check("the steps column has the Guide and Files switch and how many steps are reviewed", !!$('#rshead #rmode [data-mode="guide"][aria-pressed="true"]') && $("#rshead .rcount").textContent === "1 / 2 reviewed", $("#rshead").textContent);
    check("a step row has a tick or its number, the title and at most one mark; the rest is in its tooltip", $('#rsteps [data-i="0"]').classList.contains("checked") && $('#rsteps [data-i="0"] .n').textContent === "1" && $$('#rsteps [data-i="1"] > *').length === 3
      && !$("#rsteps").textContent.includes("no notes") && !$("#rsteps .badge") && $('#rsteps [data-i="1"]').title.includes("1 thread"), $('#rsteps [data-i="1"]')?.outerHTML);
  }
  check("steps render", $$("#rsteps .step").length === 2);
  docKey("j");
  await wait(300);
  check("j goes to step 2", $('#rsteps [aria-current="step"]')?.dataset.i === "1");
  check("a reviewed step that is not the current one shows a tick", $('#rsteps [data-i="0"] .n').textContent === "✓");
  // The Claude column: a real Claude Code pane that forks the guide session.
  {
    const first = called("review_term")[0]?.[1];
    check("the review starts its Claude pane on the current step", first && first.id === "r1" && first.start === true && first.step === "s1", JSON.stringify(first));
    check("the live terminal moves into the Claude column", !!$("#rterm #live") && !$("#live").hidden && window.SB.S.live === "p8" && window.SB.S.termHost === "r1");
    check("the place is saved for a restart", JSON.parse(localStorage.getItem("sb.review.place.r1") || "{}").cur === 1);
  }
  check("guide text renders markdown", !!$("#rguide .what strong") && !!$("#rguide .checks code"));
  {
    // A copy from an agent (SPEC 29.14) goes to this computer's clipboard, with a toast.
    window.__emit("clip", { who: "box", text: "cargo test\n<b>x</b>" });
    await wait(40);
    check("an agent's copy goes to the clipboard as it is", called("clip_write").at(-1)?.[1].text === "cargo test\n<b>x</b>" && $("#toast").textContent.includes("box copied 19 characters: cargo test"), $("#toast").textContent);
    window.__emit("clip", { who: "box", text: "<b>x</b>" });
    await wait(40);
    check("the toast shows a copy as text", $("#toast").textContent.includes("<b>x</b>") && !$("#toast b"), $("#toast").innerHTML);
    const n = called("clip_write").length;
    window.__emit("clip", { who: "box", text: "" });
    await wait(20);
    check("an empty copy does nothing", called("clip_write").length === n);
  }
  {
    // Edit mode (SPEC 11.17): the button says the mode and sends the other one.
    const b = () => $('#rhead [data-act="edit"]');
    check("a review is read only at first", b().textContent === "Read only" && b().getAttribute("aria-pressed") === "false");
    b().click();
    await wait(30);
    check("a click turns edit mode on", called("review_edit").at(-1)?.[1].id === "r1" && called("review_edit").at(-1)[1].on === true);
    window.__emit("review", Object.assign({}, window.__data.reviews[0], { edit: true }));
    await wait(30);
    check("the button says Can edit", b().textContent === "Can edit" && b().getAttribute("aria-pressed") === "true");
    b().click();
    await wait(30);
    check("a click turns edit mode off", called("review_edit").at(-1)[1].on === false);
    window.__emit("review", window.__data.reviews[0]);
    await wait(30);
  }
  {
    // Work on this PR (SPEC 11.16): a new agent on the PR's branch, with a task.
    $('#rhead [data-act="work"]').click();
    await wait(20);
    check("Work on this PR asks what the agent does, with the cursor in the box", !$("#rfinish").hidden && document.activeElement === $("#rfinish .wtask") && $("#rfinish h4").textContent.startsWith("Work on #"));
    $("#rfinish .wtask").value = "Make compact() commit first.";
    $("#rfinish .wtask").dispatchEvent(new Event("input"));
    [...$$("#rfinish [data-b]")].find((b) => b.textContent === "Start agent").click();
    await wait(80);
    const w = called("review_work").at(-1)?.[1];
    check("Start agent sends the task and shows the new agent", w?.id === "r1" && w.task === "Make compact() commit first." && $("#rfinish").hidden && $("#toast").textContent.includes("redb-fixes, pushes to me"), JSON.stringify(w) + $("#toast").textContent);
  }
  {
    // A remote image would load at once and could carry the code out in its URL.
    const w = $("#rguide .what");
    check("guide markdown shows an image as text and keeps only http(s) links", !!w && !w.querySelector("img") && w.textContent.includes("leak") && !w.querySelector('a[href^="javascript"]') && !!w.querySelector('a[href="https://example.com/spec"]'), w?.innerHTML);
  }
  {
    // A diagram of the Ask pane shows on its step, with a player for a message_flow.
    const d = [...$$("#rguide section.drawn")];
    check("the Ask pane's diagram shows on its step only, with its title", d.length === 1 && d[0].querySelector(".dlabel")?.textContent === "Claude drew · Prep run race", d.map((x) => x.textContent.slice(0, 40)).join("|"));
    check("a message_flow has a player that starts on the whole diagram", d[0]?.querySelector(".dplay .dpos")?.textContent === "All 3 steps" && d[0].querySelector('[data-dact="prev"]').disabled, d[0]?.querySelector(".dplay")?.outerHTML);
    d[0]?.querySelector('[data-dact="next"]').click();
    $("#rguide section.drawn")?.querySelector('[data-dact="next"]').click();
    check("› moves the player one step at a time", $("#rguide section.drawn .dpos")?.textContent === "Step 2 of 3", $("#rguide section.drawn .dpos")?.textContent);
    $("#rguide section.drawn")?.querySelector('[data-dact="prev"]').click();
    check("‹ moves back", $("#rguide section.drawn .dpos")?.textContent === "Step 1 of 3", $("#rguide section.drawn .dpos")?.textContent);
    {
      // A card never scrolls sideways: a wide diagram shrinks to its box, also after a resize.
      const st = document.createElement("div");
      st.style.width = "300px";
      st.innerHTML = window.sbDiagram.html("flowchart LR\n  a --> b");
      document.body.appendChild(st);
      const g = st.querySelector(".dstage");
      g.innerHTML = '<svg viewBox="0 0 900 100" width="900" height="100"></svg>';
      g.classList.remove("wait");
      g.setAttribute("data-fit", "1");
      window.sbDiagram.draw();
      await wait(150);
      const svg = g.querySelector("svg");
      check("a wide diagram fits its card, with no sideways scroll", svg.getBoundingClientRect().width <= g.clientWidth + 1 && g.scrollWidth <= g.clientWidth + 1, `${svg.getBoundingClientRect().width} in ${g.clientWidth}`);
      st.style.width = "200px";
      check("it fits again when the box gets narrower", svg.getBoundingClientRect().width <= g.clientWidth + 1, `${svg.getBoundingClientRect().width} in ${g.clientWidth}`);
      st.remove();
    }
    {
      const box = document.createElement("div");
      box.style.width = "700px";
      box.innerHTML = window.sbDiagram.html("%%sb-timeline\n" + JSON.stringify({ slot_ms: 12000, marks: [{ at: 3000, label: "attestation deadline" }, { at: 9000, label: "PTC deadline" }, { at: 9100, label: "another deadline right after" }], lanes: [{ actor: "Proposer prep", events: [{ n: 1, at: 9000, label: "first", late: false }, { n: 2, at: 9050, end: 9400, label: "second, <b>no html</b>", late: false }, { n: 3, at: 9100, label: "third", late: true }] }, { actor: "PTC", events: [{ n: 4, at: 9100, label: "votes", late: false }] }] }));
      document.body.appendChild(box);
      await wait(50);
      const tl = box.querySelector("figure.diagram.tl");
    // Each point sits on its lane; no two points touch, and no two deadline names touch.
    const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const none = (els) => els.every((a, i) => els.every((b, j) => i === j || !overlap(a.getBoundingClientRect(), b.getBoundingClientRect())));
    const pts = [...tl.querySelectorAll(".tlev circle")];
    check("a slot timeline draws one numbered point per event, with no overlaps", pts.length === 4 && none(pts), pts.map((c) => JSON.stringify(c.getBoundingClientRect())).join(" "));
    check("its deadline names do not overlap", none([...tl.querySelectorAll(".tlmark")]));
    check("its list has one row per event, in time order, with text as text", [...tl.querySelectorAll(".tllegend li")].map((li) => li.dataset.n).join() === "1,2,3,4" && tl.querySelector('.tllegend li[data-n="2"]').textContent.includes("<b>no html</b>") && !tl.querySelector(".tllegend b"));
    check("a late event is red in the chart and the list", tl.querySelector('.tlev[data-n="3"]').classList.contains("late") && tl.querySelector('.tllegend li[data-n="3"]').classList.contains("late"));
    tl.querySelector('.tlev[data-n="2"]').dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    check("a hover on a point lights up its row in the list", tl.querySelector('.tllegend li[data-n="2"]').classList.contains("hot") && !tl.querySelector('.tllegend li[data-n="1"]').classList.contains("hot"));
    check("the timeline fits its box", tl.querySelector(".tlsvg").getBoundingClientRect().width <= tl.querySelector(".laystage").clientWidth + 1);
      box.style.width = "420px";
      window.sbDiagram.draw();
      await wait(150);
      check("a narrower box lays it out again at its width", tl.querySelector(".tlsvg").getAttribute("width") <= 420 && none([...tl.querySelectorAll(".tlev circle")]), tl.querySelector(".tlsvg").getAttribute("width"));
      box.remove();
    }
    {
      const box = document.createElement("div");
      box.style.width = "900px";
      box.innerHTML = window.sbDiagram.html("%%sb-tree\n" + JSON.stringify({ pos_name: "slot", nodes: [
        { id: "G", pos: 0, parts: ["EMPTY"], status: "canon", tags: [] },
        { id: "P", pos: 1, parent: "G", parts: ["FULL"], status: "normal", tags: [], label: "payload <b>invalidated</b>" },
        { id: "B", pos: 2, parent: "P", parent_part: "FULL", parts: [], status: "missing", tags: [], label: "B's bid.block_hash = A's payload hash" },
        { id: "A", pos: 3, parent: "G", parts: ["FULL", "EMPTY"], status: "canon", tags: [] },
        { id: "C", pos: 5, parent: "A", parent_part: "FULL", parts: [], status: "head", tags: ["40%", "+boost"] }],
      links: [{ from: "B", to: "A", to_part: "FULL", wrong: true, label: "old lookup" }] }));
      document.body.appendChild(box);
      await wait(50);
      const tr = box.querySelector("figure.diagram.tree");
      const node = (id) => [...tr.querySelectorAll(".trnode")].find((g) => g.querySelector(".trid")?.textContent === id);
      const x = (id) => node(id)?.querySelector(".trbox").getBoundingClientRect().left;
      const y = (id) => { const r = node(id)?.querySelector(".trbox").getBoundingClientRect(); return r && Math.round(r.top + r.height / 2); };
      check("a block tree puts each block in the column of its slot, left to right", x("G") < x("P") && x("P") < x("B") && x("B") < x("A") && x("A") < x("C"), ["G", "P", "B", "A", "C"].map(x).join());
      check("an empty slot keeps its column", [...tr.querySelectorAll(".trruler")].map((t) => t.textContent).join() === "slot 0,slot 1,slot 2,slot 3,slot 4,slot 5");
      check("the head's chain is the top row, and a fork gets its own row", y("G") === y("A") && y("A") === y("C") && y("P") > y("G") && y("B") === y("P"), ["G", "P", "B", "A", "C"].map(y).join());
      const boxes = [...tr.querySelectorAll(".trbox")].map((b) => b.getBoundingClientRect());
      check("no two blocks overlap", boxes.every((a, i) => boxes.every((b, j) => i === j || !(a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom))));
      check("a block with two payloads has two ports", node("A")?.querySelectorAll(".trport").length === 2);
      check("one arrow per parent and one per link; the wrong link is red", tr.querySelectorAll(".tredge").length === 4 && tr.querySelectorAll(".trlink.wrong").length === 1);
      check("a label is text, not HTML", !tr.querySelector(".trsvg b") && tr.querySelector(".trsvg").textContent.includes("<b>invalidated</b>"));
      check("the key lists only the statuses that show", [...tr.querySelectorAll(".trkey")].map((k) => k.textContent).join() === "head,the head's chain,missing (withheld)");
      check("the key does not take the header's style", getComputedStyle(tr.querySelector(".trkey")).height !== "52px");
      box.remove();
    }
    // Expand shows the diagram alone over the window; its player is the same player.
    $("#rguide section.drawn [data-dexp]")?.click();
    const full = $(".dfull");
    check("Expand opens the diagram full screen, with its title", !!full && full.querySelector(".dfull-title")?.textContent === "Prep run race" && full.querySelector("figure.diagram")?.dataset.dkey === $("#rguide section.drawn figure.diagram")?.dataset.dkey, full?.outerHTML.slice(0, 300));
    full?.querySelector('[data-dact="next"]')?.click();
    check("a step in the full view moves the player on the page too", $("#rguide section.drawn .dpos")?.textContent === "Step 2 of 3" && full?.querySelector(".dpos")?.textContent === "Step 2 of 3", $("#rguide section.drawn .dpos")?.textContent);
    full?.querySelector("[data-dclose]")?.click();
    check("✕ closes the full view", !$(".dfull"));
    $("#rguide section.drawn [data-dexp]")?.click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    check("Escape closes the full view", !$(".dfull"));
  }
  {
    // A ```mermaid block is a diagram; until Mermaid draws it, it shows its source as text.
    const f = [...$$("#rguide .what figure.diagram")].find((x) => x.textContent.includes("flowchart LR"));
    // The hub's diagram of the step (SPEC 11.18) comes right after the first paragraph.
    const w = $("#rguide .what");
    const kids = w ? [...w.children] : [];
    // With a diagram of before the PR, two show there: Before, then After, each with its caption.
    check("the hub's diagrams of a step show after its first paragraph: Before, then After", kids[0]?.tagName === "P"
      && kids[1]?.matches(".dcap") && kids[1].textContent === "Before" && kids[2]?.matches("figure.diagram") && kids[2].textContent.includes("b_X --> b_A")
      && kids[3]?.matches(".dcap") && kids[3].textContent === "After" && kids[4]?.matches("figure.diagram") && kids[4].textContent.includes("b_B --> b_A") && !kids[4].textContent.includes("sb-cap"),
      kids.map((k) => `${k.tagName}.${k.className}`).join());
    check("a mermaid block in the guide is a diagram, and its source stays text", !!f && f.textContent.includes("flowchart LR") && !f.querySelector("img") && !window.__xss, f?.outerHTML || $("#rguide .what")?.innerHTML);
  }
  // Why, Claude's answers to the checks, and Claude's take (SPEC 11.12).
  check("the step says what breaks as its own sentence, with no set lead and no step-of-its-own line", $("#rguide .lead")?.textContent === "A wrong slot builds a block with the wrong inclusion list." && getComputedStyle($("#rguide .lead")).fontWeight === "600"
    && !$("#rguide .whysplit") && !$("#rguide").textContent.includes("It matters because"), $("#rguide .lead")?.textContent);
  check("each finding shows in purple with ✓, ! or ?, with no Yes or label in front", [...$$("#rguide .checks .ans")].map((x) => x.textContent).join("|") === "✓ It matches the spec at line 4.|! See the note on line 11|? The spec says nothing on slot 0"
    && getComputedStyle($("#rguide .checks .ans")).color === "rgb(179, 165, 220)" && $("#rguide .cklabel")?.textContent === "What Claude looked into", [...$$("#rguide .checks .ans")].map((x) => x.textContent).join("|"));
  check("the take line shows the opinion, the verdict and the counts", $("#rtake .tk-label")?.title.includes("not verified") && $("#rtake .verdict")?.textContent === "needs a change" && $$("#rtake > .sevchip").map((x) => x.textContent).join() === "1 must,1 should,1 nit", $("#rtake")?.textContent);
  check("severity has its own colors: should is teal, not the gold of needs you", getComputedStyle($("#rtake > .sevchip.sev-should")).borderTopColor === "rgb(108, 196, 192)" && getComputedStyle($("#rtake > .sevchip.sev-must")).borderTopColor === "rgb(236, 143, 184)");
  check("a note with a line shows under its line, with a dot", !!$('#rdiff tr.noted-must td.ln[data-ln="11"]') && $("#rdiff .tnote")?.textContent.includes("saturates") && !!$("#rdiff .tnote .sev-must"));
  check("notes with no line on screen wait in the take list", $("#rtake [data-tk=list]")?.textContent === "Show list (2)");
  $("#rtake [data-tk=list]").click();
  await wait(50);
  check("Show list shows the note with no line", $("#rtake .tk-list").textContent.includes("No test covers slot 0") && $("#rtake .tk-list").textContent.includes("A name far below"));
  window.__calls.length = 0;
  [...$$("#rtake .tk-list .tnote")].find((x) => x.textContent.includes("far below")).querySelector("[data-tadd]").click();
  await wait(100);
  check("Add as comment on a line that is not on screen says so and opens no form", !$("#rcform") && $("#toast")?.textContent.includes("not on screen"), $("#toast")?.textContent);
  check("the steps list shows the worst severity as a dot, and the counts in the tooltip", !!$('#rsteps [data-i="1"] .sevdot.sev-must') && $('#rsteps [data-i="1"]').title.includes("Claude: 1 must fix, 1 should fix, 1 nit"), $('#rsteps [data-i="1"]')?.title);
  {
    // Claude's take on the PR, in the inspector.
    window.SBInsp.open();
    window.SBInsp.refresh(true);
    const f = Object.fromEntries($$("#insp .ifacts dt").map((dt) => [dt.textContent, dt.nextElementSibling.textContent]));
    check("the inspector shows Claude's take on the PR, with its notes", f.Claude === "needs a change · 1 should fix" && $("#insp .iextra").textContent.includes("no test for slot 0") && $("#insp .iextra").textContent.includes("No test covers slot 0") && !!$("#insp .iextra .tnote .sev-should"), JSON.stringify(f));
    check("the inspector shows the coverage line of the checker", f.Coverage === "✓ All 3 changed lines in 1 files covered", f.Coverage);
    check("the inspector has Copy all comments, Re-run take and the Files switch", ["copy", "prretake", "mode"].every((a) => !!$(`#insp .iacts [data-iact="${a}"]`)) && $('#insp [data-iact="mode"] kbd')?.textContent === "f");
    // Lenses (SPEC 44.4): the toggles, each lens's answer, the stale line, and a lens note's chip.
    const rv = window.SB.S.reviews.get(window.SB.S.tab);
    check("a review with no lens offers to add one", $("#insp .iextra").textContent.includes("No lenses yet") && !!$('#insp [data-iact="lens-open"]'));
    const keep = { lenses: rv.lenses, guide: rv.guide };
    rv.lenses = { stale: true, lenses: [{ id: "prysm", title: "Compare with Prysm", version: 2, picked: true, on: null }, { id: "spec", title: "Check the spec", version: 1, picked: false, on: false }] };
    rv.guide = structuredClone(rv.guide);
    rv.guide.lens_run = [{ id: "prysm", title: "Compare with Prysm", version: 1, sources: [{ source: "OffchainLabs/prysm@develop", folder: "/s/prysm", commit: "a1b2c3d4e5f6" }] }];
    rv.guide.take.lenses = [{ id: "prysm", verdict: "change", checked: "on_block against Prysm's." }];
    rv.guide.take.notes[0].lens = "prysm";
    window.SBInsp.refresh(true);
    const tog = $$("#insp .lntog");
    check("each lens is a toggle that says whether it runs on this PR", tog.length === 2 && tog[0].getAttribute("aria-pressed") === "true" && tog[1].getAttribute("aria-pressed") === "false" && tog[1].title.includes("your pick"), tog.map((t) => t.outerHTML).join());
    check("each lens that ran shows its answer and the commit it read", $("#insp .lnans")?.textContent.includes("needs a change") && $("#insp .lnans").textContent.includes("on_block against Prysm's.") && $("#insp .lnans").textContent.includes("OffchainLabs/prysm at a1b2c3d"), $("#insp .lnans")?.textContent);
    check("a guide behind its lenses says so and offers Restart", $("#insp .lnstale")?.textContent.includes("The lenses changed") && !!$('#insp .lnstale [data-iact="restart"]'));
    check("a lens note shows its lens", $("#insp .iextra .tnote .lnnote")?.textContent === "Compare with Prysm");
    window.__calls.length = 0;
    tog[1].click();
    await wait(50);
    const pk = called("lens_pick").at(-1)?.[1];
    check("a toggle turns the lens on or off for this PR", pk && pk.id === "spec" && pk.on === true && pk.number === rv.number && pk.repo === rv.repo, JSON.stringify(pk));
    Object.assign(rv, keep);
    window.SBInsp.close();
  }
  window.__calls.length = 0;
  $("#rdiff .tnote [data-task]").click();
  await wait(100);
  check("Ask types the note into Claude's prompt", called("pane_input").some((c) => c[1].data.includes("beacon_node/gloas.rs:11 Your note")), JSON.stringify(called("pane_input")));
  check("Re-run is in the menu of the take line", !$("#rtake [data-tk=rerun]"));
  $("#rtake [data-tk=menu]").click();
  $("#rtake [data-tk=rerun]").click();
  await wait(50);
  check("Re-run asks for the take of this step again", called("review_retake")[0]?.[1].step === "s2" && !$("#rtake .tk-menu"));
  $("#rdiff .tnote [data-tdis]").click();
  await wait(50);
  const dkey = called("review_dismiss")[0]?.[1];
  check("Dismiss sends the note's key", dkey?.on === true && dkey.note.startsWith("s2|must|beacon_node/gloas.rs:11|"), JSON.stringify(dkey));
  window.__emit("review", Object.assign({}, window.__data.reviews[0], { dismissed: [dkey.note] }));
  await wait(150);
  check("a dismissed note folds, with Undo, and leaves the counts", !$("#rdiff .tnote .sev-must") && !!$("#rdiff .tdismissed [data-tundo]") && $("#rtake").textContent.includes("1 dismissed") && !$('#rdiff tr.noted-must'), $("#rtake").textContent);
  window.__errors.length = 0;
  $("#rdiff .tdismissed [data-tshow]").click();
  await wait(100);
  check("Show opens a dismissed note again, with Undo", !!$("#rdiff .tnote .sev-must") && !!$("#rdiff .tnote [data-tundo]") && !window.__errors.length, JSON.stringify(window.__errors));
  window.__emit("review", window.__data.reviews[0]);
  await wait(150);
  window.__calls.length = 0;
  $("#rdiff .tnote [data-tadd]").click();
  await wait(100);
  check("Add as comment asks Claude for a comment from the note, on its line", called("review_note_comment")[0]?.[1].line === 11 && called("review_note_comment")[0][1].file.endsWith("gloas.rs") && called("review_note_comment")[0][1].note.includes("saturates"), JSON.stringify(called("review_note_comment")));
  check("Add as comment opens the form on the line with Claude's comment", $("#rcform .cat")?.textContent.includes("gloas.rs:11") && $("#rctext").value.startsWith("Voice comment:") && $("#rctext").value.includes("saturates"), $("#rctext")?.value);
  window.__calls.length = 0;
  $("#rcform").requestSubmit();
  await wait(150);
  check("the comment from a note saves as an agent draft", called("review_comment")[0]?.[1].comment.agent === true, JSON.stringify(called("review_comment")[0]?.[1]));
  // The chat of each step, above the Claude pane.
  check("the chat shows the questions of this step", $("#rchat")?.hidden === false && $("#rchat .chead").textContent.includes("On this step · 1") && $("#rchat summary").textContent.includes("is slot 0 real?"), $("#rchat")?.textContent);
  {
    // An answer you closed stays closed when the chat draws again.
    $("#rchat details").open = false;
    window.__emit("review", window.__data.reviews[0]);
    await wait(150);
    check("a closed answer stays closed after a redraw", $("#rchat details") && !$("#rchat details").open);
    $("#rchat details").open = true;
  }
  $("#rchat [data-chall]").click();
  await wait(50);
  check("All steps shows every question with its step", $$("#rchat summary").length === 2 && $("#rchat .cstep").textContent === "Step 1");
  $("#rchat [data-chall]").click();
  await wait(50);
  check("pin shows in the guide", $("#rguide").textContent.includes("Use safe_sub, not -."));
  check("diff renders with focus lines", $$("#rdiff tr.focus").length === 3, $$("#rdiff tr.focus").length);
  check("step shows its first range in its tooltip", $('#rsteps [data-i="1"]').title.startsWith("beacon_node/gloas.rs:11-12 +1"), $('#rsteps [data-i="1"]').title);
  check("removed line has the old number", [...$$("#rdiff tr.del td.ln")].map((t) => t.textContent).join() === "11");
  check("thread anchor dot on line 11", !!$('#rdiff tr.anchored td.ln[data-ln="11"][data-side="new"]'));
  window.__calls.length = 0;
  $('#rdiff td.ln[data-ln="12"]').click();
  await wait(100);
  {
    const typed = called("pane_input").map((c) => c[1]);
    check("a click on a line number types the line into Claude's prompt", typed.some((t) => t.id === "p8" && t.data === "\x1b[200~beacon_node/gloas.rs:12 `let b = 2;` \x1b[201~"), JSON.stringify(typed));
  }
  window.__calls.length = 0;
  $("#rstep").click();
  await wait(100);
  {
    const typed = called("pane_input").map((c) => c[1]);
    check("Send step types the step into Claude's prompt, without Enter", called("review_step_note")[0]?.[1].step === "s2" && typed.some((t) => t.id === "p8" && t.data.startsWith("\x1b[200~I am on step s2") && !/[\r\n]/.test(t.data)), JSON.stringify(typed));
  }
  // No typing while Claude asks for a permission: a "1" in the text would answer it.
  {
    const p8 = window.SB.paneById("p8");
    p8.permit = { id: "p8-1", summary: "Bash: ls" };
    window.__calls.length = 0;
    $('#rdiff td.ln[data-ln="11"]').click();
    await wait(100);
    check("no typing into a permission prompt", !called("pane_input").length);
    p8.permit = null;
  }
  // A tab switch while the pane list loads: the terminal stays off the hidden review.
  {
    const keep = window.SB.refreshPanes;
    window.SB.refreshPanes = async () => { await wait(150); return keep(); };
    $("#livetitle [data-collapse]").click();
    await wait(50);
    window.SB.S.panes = window.SB.S.panes.filter((x) => x.id !== "p8");
    $("#raskwait [data-show]").click();
    window.SB.setTab("board");
    await wait(400);
    check("a tab switch during the load keeps the terminal on the board", window.SB.S.termHost === null && $("#live").parentElement === $("#view-board"), `${window.SB.S.termHost} ${$("#live").parentElement?.id}`);
    window.SB.refreshPanes = keep;
    await keep();
    window.SB.setTab("r1");
    await wait(300);
  }
  // The chat history stays when you move between steps: one conversation for the review.
  {
    const lines = Array.from({ length: 100 }, (_, i) => `history line ${i}\r\n`).join("");
    window.__emit("pane_output", { pane: "p8", data: btoa(lines) });
    await wait(100);
    const has = (t) => { const b = window.SB.term.buffer.active; for (let i = 0; i < b.length; i++) if (b.getLine(i)?.translateToString(true).includes(t)) return true; return false; };
    const expands = called("pane_expand").length;
    docKey("k");
    await wait(300);
    docKey("j");
    await wait(300);
    check("moving between steps keeps the chat history", has("history line 0") && has("history line 99") && called("pane_expand").length === expands, JSON.stringify({ first: has("history line 0"), last: has("history line 99"), expands: called("pane_expand").length - expands }));
  }
  // A smaller window shrinks the terminal to its box, at once and not one column
  // at a time (full screen to a window). Else the program draws too wide.
  {
    const fits = () => {
      const t = window.SB.term;
      const col = $("#rterm").getBoundingClientRect();
      const screen = $("#term .xterm-screen").getBoundingClientRect();
      return { ok: screen.right <= col.right + 1, cols: t.cols, screen: Math.round(screen.width), col: Math.round(col.width) };
    };
    const shrink = async (px) => { if (px) SBSplit.save("sb.split.review", [280, px]); else localStorage.removeItem("sb.split.review"); window.dispatchEvent(new Event("resize")); await wait(400); };
    await shrink(800);
    const wide = window.SB.term.cols;
    await shrink(400);
    // xterm repaints a moment after the fit: wait for it, up to a second.
    for (let i = 0; i < 20 && !fits().ok; i++) await wait(50);
    const f = fits();
    const sent = called("pane_resize").at(-1)?.[1];
    check("after a smaller window the review terminal fits its box", f.ok && f.cols < wide - 10 && sent?.cols === f.cols, JSON.stringify({ ...f, wide, sent }));
    await shrink("");
  }
  window.SB.setTab("board");
  await wait(100);
  check("the board takes the terminal back", $("#live").parentElement === $("#view-board") && window.SB.S.live === window.SB.S.boardLive && $("#live").hidden === !window.SB.S.boardLive && window.SB.S.live !== "p8" && window.SB.S.termHost === null, `${window.SB.S.live} ${window.SB.S.boardLive}`);
  check("the review's Claude pane has no tile on the board", !!window.SB.paneById("p8") && !$('#board .pane[data-id="p8"]') && $$("#board .pane").length >= 3, $$("#board .pane").map((t) => t.dataset.id).join());
  window.SB.setTab("r1");
  await wait(200);
  check("the review shows its Claude pane again", !!$("#rterm #live") && !$("#live").hidden && window.SB.S.live === "p8" && called("review_term").every((c) => c[1].id === "r1"));
  // A pane open on the board opens again after a visit to a review tab.
  {
    window.SB.setTab("board");
    await wait(100);
    await window.SB.expand("p1");
    await wait(100);
    window.SB.setTab("r1");
    await wait(300);
    check("the review takes the terminal from the board pane", window.SB.S.live === "p8" && window.SB.S.termHost === "r1", `${window.SB.S.live} ${window.SB.S.termHost}`);
    window.SB.setTab("board");
    await wait(300);
    check("the board pane opens again after the review", window.SB.S.live === "p1" && !$("#live").hidden && $("#live").parentElement === $("#view-board") && window.SB.S.termHost === null, `${window.SB.S.live} ${window.SB.S.termHost}`);
    window.SB.setTab("tasks");
    await wait(100);
    window.SB.setTab("board");
    await wait(200);
    check("the board pane stays open across the Tasks tab", window.SB.S.live === "p1" && !$("#live").hidden);
    $("#livetitle [data-collapse]").click();
    await wait(100);
    window.SB.setTab("r1");
    await wait(300);
    window.SB.setTab("board");
    await wait(300);
    check("a pane closed on the board does not open again", window.SB.S.live === null && $("#live").hidden, window.SB.S.live);
    window.SB.setTab("r1");
    await wait(300);
  }
  // The right column of a review shows Claude or nvim. nvim opens at the file you are on.
  {
    const leader = (k) => { key(" ", { ctrl: true }); key(k); };
    const inCol = (id) => window.SB.S.live === id && !!$("#rterm #live") && window.SB.S.termHost === "r1";
    const pressed = () => $('[data-rview][aria-pressed="true"]')?.dataset.rview;
    check("the column shows Claude first", inCol("p8") && pressed() === "agent", `${window.SB.S.live} ${pressed()}`);
    $('[data-rview="nvim"]').click();
    await wait(200);
    const first = called("review_nvim").at(-1)?.[1];
    const shownPaths = $$("#rdiff .file > .fp").map((x) => x.firstChild.textContent.trim());
    check("nvim takes the column, at a file of the step", inCol("p3") && pressed() === "nvim" && first?.id === "r1" && shownPaths.includes(first.path) && first.line > 0, JSON.stringify({ first, shownPaths, live: window.SB.S.live }));
    check("the review stays open", window.SB.S.tab === "r1" && !$("#view-review").hidden);
    leader("e");
    await wait(200);
    check("Leader e goes back to Claude", inCol("p8") && pressed() === "agent", window.SB.S.live);
    leader("e");
    await wait(200);
    check("Leader e opens nvim again", inCol("p3") && pressed() === "nvim", window.SB.S.live);
    // A clicked line is the spot: nvim opens there.
    const td = $('#rdiff td.ln[data-side="new"]');
    td.click();
    await wait(200);
    check("a click on a line types into Claude, so Claude shows", inCol("p8"), window.SB.S.live);
    $('[data-rview="nvim"]').click();
    await wait(200);
    const at = called("review_nvim").at(-1)?.[1];
    check("nvim opens at the clicked line", at?.line === +td.dataset.ln && at?.path === $$("#rdiff .file > .fp")[+td.dataset.sec].firstChild.textContent.trim() && inCol("p3"), JSON.stringify(at));
    td.click();
    await wait(100);
    // The nvim button of a file opens it in the column too, not on the board.
    $("#rdiff [data-nvim]").click();
    await wait(200);
    check("the nvim button of a file opens nvim in the column", inCol("p3") && window.SB.S.tab === "r1" && called("review_nvim").at(-1)?.[1].path === shownPaths[0], window.SB.S.live);
    $('[data-rview="agent"]').click();
    await wait(200);
    check("the Claude button shows Claude again", inCol("p8") && pressed() === "agent" && $("#raskwait").hidden, window.SB.S.live);
  }
  // Restart (SPEC 11.13): a confirm first, then the review starts again.
  {
    window.SBInsp.open();
    window.SBInsp.refresh(true);
    const btn = $('#insp .idanger [data-iact="restart"]');
    check("a PR review has Restart in the inspector", !!btn && btn.title.includes("unstable"), btn?.title);
    btn.click();
    await wait(50);
    check("Restart asks first, and names the base branch", !$("#rfinish").hidden && $("#rfinish").textContent.includes("unstable") && called("review_restart").length === 0);
    [...$$("#rfinish [data-b]")].find((b) => b.textContent === "Cancel").click();
    await wait(50);
    check("Cancel restarts nothing", $("#rfinish").hidden && called("review_restart").length === 0);
    $('#insp [data-iact="restart"]').click();
    await wait(50);
    [...$$("#rfinish [data-b]")].find((b) => b.textContent === "Restart").click();
    await wait(100);
    check("Restart starts the review again", called("review_restart").length === 1 && called("review_restart")[0][1].id === "r1");
    check("Restart goes back to the first step", $('#rsteps [aria-current="step"]')?.dataset.i === "0");
    window.SBInsp.close();
    // Back to step 2, where the checks below expect to be.
    docKey("j");
    await wait(300);
  }
  $("#livetitle [data-collapse]").click();
  await wait(100);
  check("a collapsed Claude pane leaves a Show button", $("#live").hidden && !!$("#raskwait [data-show]") && !$("#raskwait").hidden);
  $("#raskwait [data-show]").click();
  await wait(200);
  check("Show brings the pane back", !$("#live").hidden && window.SB.S.live === "p8");
  // A long guide: the steps list scrolls inside its column.
  {
    const many = Object.assign({}, window.__data.reviews[0]);
    many.guide = { steps: Array.from({ length: 60 }, (_, i) => ({ id: `s${i + 1}`, title: `Step number ${i + 1} with a title`, ranges: [] })) };
    window.__emit("review", many);
    await wait(100);
    const list = $("#rsteps");
    check("a long steps list scrolls inside its column", list.scrollHeight > list.clientHeight && list.getBoundingClientRect().bottom <= window.innerHeight + 1, `${list.scrollHeight} ${list.clientHeight} ${list.getBoundingClientRect().bottom}`);
    window.__emit("review", window.__data.reviews[0]);
    await wait(100);
  }
  {
    window.SBInsp.open();
    window.SBInsp.refresh(true);
    check("drafts list with copy, in the inspector", $("#insp #rdrafts")?.textContent.includes("nit: use safe_sub") && !!$('#insp [data-iact="copy"]') && !$("#rcols #rdrafts"));
    window.__calls.length = 0;
    $('#insp [data-iact="copy"]').click();
    await wait(50);
    check("Copy all comments copies the drafts", called("review_drafts_text")[0]?.[1].id === "r1");
    window.SBInsp.close();
  }
  // The pending review on GitHub (SPEC 11.8.1): each comment says where it is, and
  // the inspector counts the comments on GitHub.
  {
    const r = structuredClone(window.__data.reviews[0]);
    const d = r.drafts[0];
    r.sync = { running: false, error: null, blocked: null, pending: 1, drafts: [{ id: d.id, state: "synced", note: null }] };
    window.__emit("review", r);
    await wait(100);
    window.SBInsp.open();
    window.SBInsp.refresh(true);
    const tag = () => $(`#insp #rdrafts .draft[data-d="${d.id}"] .dsync`);
    check("a comment on GitHub says so, and the inspector counts it", tag()?.textContent === "on GitHub" && $("#insp .ifacts")?.textContent.includes("Pending on GitHub1 comment"), `${tag()?.textContent} | ${$("#insp .ifacts")?.textContent}`);
    r.sync = { running: false, error: "GitHub: something went wrong", blocked: "You have a pending review on GitHub at commit abc, from the website.", pending: 0, drafts: [{ id: d.id, state: "error", note: "GitHub: something went wrong" }] };
    window.__emit("review", r);
    await wait(100);
    window.SBInsp.refresh(true);
    check("a comment that is not on GitHub shows why, and a blocked sync shows in the alert", tag()?.classList.contains("error") && tag()?.title.includes("went wrong") && $("#insp .ialert")?.textContent.includes("from the website"), `${tag()?.className} | ${$("#insp .ialert")?.textContent}`);
    window.SBInsp.close();
    window.__emit("review", window.__data.reviews[0]);
    await wait(100);
  }
  // Diff colors come from the row kind, and the step bar does not hide them.
  {
    const bg = (sel) => { const el = $(sel); return el ? getComputedStyle(el).backgroundColor : "none"; };
    check("removed rows are red", bg("#rdiff tr.del td.src").includes("201, 122, 116"), bg("#rdiff tr.del td.src"));
    check("added rows are green, also in the step range", bg("#rdiff tr.add.focus td.src").includes("90, 168, 128"), bg("#rdiff tr.add.focus td.src"));
    check("signs are in their own span", $("#rdiff tr.add .sg")?.textContent === "+" && $("#rdiff tr.del .sg")?.textContent === "-");
  }
  // Your own comments: a + on a line, Shift for a range, then Add to review.
  check("agent draft shows on its line in the diff", $('#rdiff .dcard[data-d="1"]')?.textContent.includes("Agent draft"));
  $('#rdiff [data-cm][data-side="new"][data-n="12"]').click();
  await wait(50);
  check("+ opens the comment form", !!$("#rcform") && $("#rcform .cat").textContent.includes("gloas.rs:12"));
  $('#rdiff [data-cm][data-side="new"][data-n="11"]').dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
  await wait(50);
  check("shift-click makes a range", $("#rcform .cat").textContent.includes("gloas.rs:11-12") && $$("#rdiff tr.sel").length === 2, $("#rcform")?.textContent);
  $("#rctext").value = "Both lines need a test.";
  $("#rcform").requestSubmit();
  await wait(100);
  const cm = called("review_comment")[0]?.[1].comment;
  check("Add to review sends path, side, range, head and line text", cm && cm.path === "beacon_node/gloas.rs" && cm.side === "new" && cm.line === 12 && cm.start_line === 11 && cm.text === "Both lines need a test." && cm.head === "ac92ae9aaaa" && cm.line_text === "let b = 2;", JSON.stringify(cm));
  check("the form closes after the add", !$("#rcform"));
  {
    // A drag from a line's + over another line: one comment on the range, in either order.
    const plus = (n) => $(`#rdiff [data-cm][data-side="new"][data-n="${n}"]`);
    const at = (el) => { const b = el.getBoundingClientRect(); return { clientX: b.left + b.width / 2, clientY: b.top + b.height / 2, bubbles: true, button: 0, pointerId: 1 }; };
    const from = plus(12), to = plus(11);
    from.dispatchEvent(new PointerEvent("pointerdown", at(from)));
    window.dispatchEvent(new PointerEvent("pointermove", at(to)));
    await wait(20);
    check("a drag over lines marks them", $$("#rdiff tr.dragsel").length === 2, $$("#rdiff tr.dragsel").length);
    window.dispatchEvent(new PointerEvent("pointerup", at(to)));
    to.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await wait(50);
    check("letting go opens one form for the range, upward too", !!$("#rcform") && $("#rcform .cat").textContent.includes("gloas.rs:11-12") && !$$("#rdiff tr.dragsel").length, $("#rcform")?.textContent);
    $("#rcform [data-ccancel]").click();
    await wait(30);
  }
  // Finish review: a popover under the header. Preview from GitHub, pick a type, send only on the click.
  $('#rhead [data-act="finish"]').click();
  await wait(150);
  check("finish shows the GitHub check", !$("#rfinpop").hidden && $("#rfinish").hidden && $("#rpreview").textContent.includes("@eserilev") && $("#rpreview").textContent.includes("On lines") && $("#rpreview").textContent.includes("1 comment")
    && $("#rpreview").textContent.includes("In the summary") && $("#rpreview").textContent.includes("outside GitHub's diff"), $("#rpreview")?.textContent);
  check("agent drafts are marked in the preview", $("#rpreview").textContent.includes("agent draft"));
  check("while the popover is open, Submit is the one gold button", !$('#rhead [data-act="finish"]').classList.contains("primary") && $('#rhead [data-act="finish"]').getAttribute("aria-expanded") === "true" && $$("#view-review .btn.primary").length === 1 && $("#rfinpop [data-fsend]").classList.contains("primary"));
  check("the popover has Comment, Approve and Request changes, Comment first", $$("#rfinpop [data-ev]").map((b) => b.textContent).join() === "Comment,Approve,Request changes" && $('#rfinpop [data-ev="COMMENT"]').getAttribute("aria-checked") === "true");
  check("nothing is sent before the click", !called("review_post").length);
  $("#rfinpop").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await wait(30);
  check("Escape closes the popover and keeps the summary", $("#rfinpop").hidden && $('#rhead [data-act="finish"]').classList.contains("primary") && !called("review_post").length && called("review_summary").length > 0);
  $('#rhead [data-act="finish"]').click();
  await wait(150);
  $('#rfinpop [data-ev="APPROVE"]').click();
  $("#rsummary").value = "LGTM";
  $("#rfinpop [data-fsend]").click();
  await wait(150);
  const post = called("review_post")[0]?.[1];
  check("submit sends the type, summary and preview token", post && post.event === "APPROVE" && post.summary === "LGTM" && post.token === "tok1", JSON.stringify(post));
  check("after the send, the dialog offers Close review", $("#rfinpop").hidden && !$("#rfinish").hidden && $("#rfinish").textContent.includes("Review sent") && [...$$("#rfinish [data-b]")].map((b) => b.textContent).join() === "Keep open,Close review");
  $('#rfinish [data-b="0"]').click();
  await wait(50);
  check("Keep open keeps the review", $("#rfinish").hidden && !called("review_close").length);
  check("the footer has Prev and Mark reviewed & next", $("#rfoot [data-foot=prev]")?.textContent.includes("Prev") && $("#rfoot [data-foot=next]")?.textContent.includes("Mark reviewed") && $("#rfoot [data-foot=next] kbd")?.textContent === "n" && Math.round($("#rfoot").getBoundingClientRect().height) === 40, $("#rfoot")?.textContent);
  docKey("n");
  await wait(100);
  check("n marks the step", called("review_mark").some((c) => c[1].step === "s2" && c[1].checked));

  // Expand: hidden rows above and below a part of the file, like GitHub.
  check("each gap has expand buttons", !!$('#rdiff [data-exp="up"]') && !!$('#rdiff [data-exp="down"]'));
  $('#rdiff [data-exp="up"]').click();
  await wait(150);
  check("up shows the hidden lines above", called("review_file_rows").length === 1 && !!$('#rdiff td.ln[data-side="new"][data-ln="1"]') && $$("#rdiff .gapbar").length === 1 && $("#rdiff .gapbar").textContent.includes("49 hidden lines"), $$("#rdiff .gapbar").map((x) => x.textContent).join(" | "));
  $('#rdiff [data-exp="down"]').click();
  await wait(150);
  check("down shows 20 lines below", !!$('#rdiff td.ln[data-side="new"][data-ln="32"]') && !$('#rdiff td.ln[data-side="new"][data-ln="33"]') && $("#rdiff .gapbar")?.textContent.includes("29 hidden lines"), $$("#rdiff .gapbar").map((x) => x.textContent).join(" | "));
  check("revealed rows keep their numbers and colors", $$("#rdiff tr.add").length === 2 && $$("#rdiff tr.del").length === 1);
  $('#rdiff [data-exp="all"]').click();
  await wait(150);
  check("show all ends the gap", !!$('#rdiff td.ln[data-side="new"][data-ln="61"]') && !$("#rdiff .gapbar"));

  // A step shows only its part of a file; a short note says how much is elsewhere.
  check("a short note says how much of the file is in other steps", $("#rdiff .other")?.textContent === "+4 lines in 1 other step" && $("#rdiff .other")?.title === "Steps 1", $("#rdiff .other")?.textContent);
  $("#rdiff [data-whole]").click();
  await wait(150);
  check("Show the whole file opens it in Files", $('#rmode [data-mode="files"]').getAttribute("aria-pressed") === "true" && $('#rsteps [aria-current="step"]')?.dataset.f === "beacon_node/gloas.rs" && !$("#rdiff .other"));

  // Files: every changed file, like GitHub's "Files changed".
  $('#rmode [data-mode="files"]').click();
  await wait(150);
  check("Files lists every changed file", $$("#rsteps .fitem").length === 2 && $("#rsteps").textContent.includes("gloas.rs") && $("#rsteps").textContent.includes("binary file"), $("#rsteps").textContent.slice(0, 120));
  check("a file diff loads from the model", called("review_file_diff").some((c) => c[1].path === "beacon_node/gloas.rs") && !!$("#rdiff tr.add"));
  check("the file head links to its step, and the file header has the counts", !!$('#rguide [data-step="1"]') && $("#rdiff .file .fp").textContent === "beacon_node/gloas.rs" && $("#rdiff .file .fstat").textContent === "+2−1", $("#rdiff .file")?.textContent);
  check("the + comment works in Files", !!$('#rdiff [data-cm][data-n="12"]'));
  docKey("n");
  await wait(150);
  check("n marks the file viewed and opens the next one", $('#rsteps .fitem.viewed[data-f="beacon_node/gloas.rs"]') && $('#rsteps [aria-current="step"]')?.dataset.f === "docs/img.png");
  check("the files column counts what you have seen", $("#rshead .rcount").textContent === "1 / 2 seen" && $('#rsteps [data-f="beacon_node/gloas.rs"] .vbox').textContent === "✓", $("#rshead").textContent);
  check("a binary file shows its note", $("#rdiff").textContent.includes("binary file"));
  docKey("k");
  await wait(150);
  check("k goes to the previous file", $('#rsteps [aria-current="step"]')?.dataset.f === "beacon_node/gloas.rs");
  check("the mode and file are saved for a restart", (() => { const p = JSON.parse(localStorage.getItem("sb.review.place.r1") || "{}"); return p.mode === "files" && p.file === "beacon_node/gloas.rs" && p.viewed.includes("beacon_node/gloas.rs"); })());
  $('#rguide [data-step="1"]').click();
  await wait(150);
  check("a step link goes back to the guide at that step", $('#rmode [data-mode="guide"]').getAttribute("aria-pressed") === "true" && $('#rsteps [aria-current="step"]')?.dataset.i === "1");
  docKey("f");
  await wait(150);
  check("f switches to Files", $('#rmode [data-mode="files"]').getAttribute("aria-pressed") === "true" && $$("#rsteps .fitem").length === 2);
  docKey("f");
  await wait(150);

  // Round 2: after new commits, a new review of only the changes since this head.
  window.__emit("review", Object.assign({}, window.__data.reviews[0], { new_head: "fff0000bbbb" }));
  await wait(100);
  check("new commits show a button in the header", !!$('#rhead [data-act="newcommits"]') && $("#insp").hidden);
  $('#rhead [data-act="newcommits"]').click();
  window.SBInsp.refresh(true);
  check("New commits opens the inspector, whose alert offers the next round", !$("#insp").hidden && $("#insp .ialert").textContent.includes("ac92ae9aa → fff0000bb") && $('#insp .ialert [data-iact="round"]')?.textContent === "Start round 2" && !!$('#insp .ialert [data-iact="update"]'), $("#insp .ialert").textContent);
  $('#insp [data-iact="round"]').click();
  await wait(200);
  check("the round opens in its own tab", $('#tabs [data-tab="r2"]')?.textContent.includes("#10071 R2") && $('#tabs [data-tab="r2"]').getAttribute("aria-selected") === "true", $("#tabs").textContent);
  window.SBInsp.refresh(true);
  {
    const f = Object.fromEntries($$("#insp .ifacts dt").map((dt) => [dt.textContent, dt.nextElementSibling.textContent]));
    check("the round names its scope: the header and the inspector", $("#rmeta").textContent === "#10071 · round 2" && f.Round === "2 · changes since ac92ae9aa" && f.Scope?.includes("leaves out the changes from the base branch"), JSON.stringify(f));
  }
  window.SBInsp.close();
  window.SB.setTab("r1");
  await wait(100);

  // Property test of the expand logic: random files, random first rows, random clicks.
  {
    const { items, reveal, STEP } = window.SBReview._test;
    let seed = 12345;
    const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const key = (r) => `${r.kind}|${r.old ?? ""}|${r.new ?? ""}`;
    let bad = null, cases = 0, clicks = 0, big = 0;
    for (let c = 0; c < 400 && !bad; c++) {
      // A file as the numbering makes it: removed, added and same rows in order.
      const full = [];
      let o = 0, n = 0;
      const len = 1 + rnd(400);
      for (let i = 0; i < len; i++) {
        const k = rnd(10);
        if (k === 0) full.push({ kind: "-", old: ++o, new: null, text: "r" });
        else if (k === 1) full.push({ kind: "+", old: null, new: ++n, text: "a" });
        else full.push({ kind: " ", old: ++o, new: ++n, text: "s" });
        if (rnd(40) === 0) full.push({ kind: "@", old: null, new: null, text: "\\ No newline at end of file" });
      }
      const lines = full.filter((r) => !(r.kind === "@"));
      // The first rows: a random set, with a header before each run, as the server cuts.
      const sparse = 2 + rnd(40);
      const first = new Set(lines.map((_, k) => k).filter(() => rnd(sparse) === 0));
      if (!first.size) first.add(rnd(lines.length));
      const rows = [];
      lines.forEach((r, k) => { if (first.has(k)) { if (!first.has(k - 1)) rows.push({ kind: "@", old: null, new: null, text: "@@ old 1 · new 1 @@" }); rows.push(r); } });
      const sec = { path: "f.rs", rows, note: null };
      const l = { full: new Map([["f.rs", full]]), shown: new Map() };
      cases++;
      for (let step = 0; step < 12 && !bad; step++) {
        const it = items(l, "k", sec);
        const shownRows = it.filter((x) => !x.gap && x.row.kind !== "@").map((x) => x.row);
        const idx = shownRows.map((r) => lines.findIndex((y) => key(y) === key(r)));
        const gaps = it.filter((x) => x.gap);
        const hidden = gaps.reduce((a, g) => a + g.count, 0);
        if (idx.some((v, i) => i > 0 && v <= idx[i - 1])) bad = `rows out of order or twice in case ${c}`;
        else if (idx.length + hidden !== lines.length) bad = `shown ${idx.length} + hidden ${hidden} != ${lines.length} in case ${c}`;
        else if ([...first].some((k) => !idx.includes(k))) bad = `a first row went away in case ${c}`;
        else if (it.some((x, i) => x.gap && (x.count < 1 || it[i + 1]?.gap))) bad = `an empty or double gap in case ${c}`;
        if (bad || !gaps.length) break;
        const g = gaps[rnd(gaps.length)];
        if (g.count > STEP) big++;
        const dir = ["up", "down", "all"][rnd(3)];
        const before = idx.length;
        reveal(l, "k", sec, g.prev, g.next, dir);
        clicks++;
        const after = items(l, "k", sec).filter((x) => !x.gap && x.row.kind !== "@").length;
        const want = dir === "all" ? g.count : Math.min(STEP, g.count);
        if (after - before !== want) bad = `${dir} showed ${after - before}, not ${want}, in case ${c}`;
      }
    }
    check("expand: rows stay in order, once each, and every click shows the right count", !bad && big > 100, `${bad} (${cases} files, ${clicks} clicks, ${big} clicks on gaps over ${STEP})`);
  }

  // The leader comes from the config: cmd+; on a Mac, for example.
  {
    const was = window.SB.S.settings.leader;
    window.SB.S.settings.leader = "cmd+;";
    window.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", ctrlKey: true, bubbles: true }));
    const oldKey = !$("#leader").hidden;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: ";", code: "Semicolon", metaKey: true, bubbles: true }));
    const newKey = !$("#leader").hidden;
    key("Escape");
    window.SB.S.settings.leader = was;
    check("the leader key comes from the config", !oldKey && newKey, `old=${oldKey} new=${newKey}`);
    $("#leader").hidden = true;
  }

  // A stale draft: the code changed after an update. It shows in the list with a note,
  // and not in the diff.
  {
    const r = structuredClone(window.__data.reviews[0]);
    r.drafts = [Object.assign({}, r.drafts[0], { stale: true })];
    window.__emit("review", r);
    await wait(100);
    check("a stale draft shows a button in the header", $('#rhead [data-act="stale"]')?.textContent === "1 comment to place");
    $('#rhead [data-act="stale"]').click();
    window.SBInsp.refresh(true);
    check("a stale draft shows a note in the list and not in the diff", !$("#insp").hidden && $("#rdrafts .draft.stale .stalenote")?.textContent.includes("code changed") && !$('#rdiff .dcard[data-d="1"]'), $("#rdrafts")?.textContent);
    $('#rdrafts [data-place="1"]').click();
    await wait(50);
    $('#rdiff [data-cm][data-side="new"][data-n="12"]').click();
    await wait(50);
    check("Place again opens the form with the draft's text", $("#rctext")?.value === "nit: use safe_sub");
    const before = called("review_draft_edit").length;
    $("#rcform").requestSubmit();
    await wait(150);
    const drop = called("review_draft_edit").slice(before).find((c) => c[1].draft === 1 && c[1].text === null);
    check("Place again adds the comment and removes the stale draft", called("review_comment").slice(-1)[0]?.[1].comment.line === 12 && !!drop);
    // Place again, then Cancel, then a different comment: the stale draft stays.
    $('#rdrafts [data-place="1"]').click();
    await wait(50);
    $('#rdiff [data-cm][data-side="new"][data-n="12"]').click();
    await wait(50);
    $("#rcform [data-ccancel]").click();
    await wait(50);
    $('#rdiff [data-cm][data-side="new"][data-n="11"]').click();
    await wait(50);
    const n2 = called("review_draft_edit").length;
    $("#rctext").value = "Another comment.";
    $("#rcform").requestSubmit();
    await wait(150);
    check("Cancel ends Place again, so a new comment keeps the stale draft", $("#rctext") === null && !called("review_draft_edit").slice(n2).some((c) => c[1].draft === 1 && c[1].text === null));
    // An edit in the list saves on blur; a blur with no change sends nothing.
    const ed = $('#rdrafts [data-dedit="1"]');
    const n3 = called("review_draft_edit").length;
    ed.focus();
    ed.blur();
    ed.textContent = "nit: use safe_sub here";
    ed.focus();
    ed.blur();
    await wait(30);
    const edits = called("review_draft_edit").slice(n3);
    check("an edit of a comment in the list saves once, on blur", edits.length === 1 && edits[0][1].draft === 1 && edits[0][1].text === "nit: use safe_sub here", JSON.stringify(edits));
    window.SBInsp.close();
    window.__emit("review", window.__data.reviews[0]);
    await wait(100);
  }

  // A diff of an older head never takes a click: the window refetches it.
  {
    const r = Object.assign({}, window.__data.reviews[0], { head: "fff0000bbbb" });
    window.__emit("review", r);
    await wait(100);
    check("a diff of an older head shows Loading and no + button", $("#rdiff .rnote")?.textContent.includes("Loading the new commit") && !$("#rdiff [data-cm]"), $("#rdiff").textContent.slice(0, 80));
    window.__emit("review", window.__data.reviews[0]);
    await wait(1200);
  }

  // Capitals and spaces stay in xterm's hidden text box. A key of the input method
  // (229) must not send them again.
  {
    const t = window.SB.term, box = t.textarea, got = [];
    const sub = t.onData((d) => got.push(d));
    const key = (type, keyCode, k, charCode = 0) => {
      const e = new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true });
      for (const [n, v] of [["keyCode", keyCode], ["charCode", charCode], ["which", charCode || keyCode]]) Object.defineProperty(e, n, { get: () => v });
      box.dispatchEvent(e);
    };
    const type = (c) => { key("keydown", c.charCodeAt(0), c); key("keypress", c.charCodeAt(0), c, c.charCodeAt(0)); box.value += c; key("keyup", c.charCodeAt(0), c); };
    box.value = "";
    for (const c of "I AM SHOUTING") type(c);
    check("typed capitals go in once", got.join("") === "I AM SHOUTING", got.join("|"));
    // The input method changes the last letter: same length, other text.
    got.length = 0;
    key("keydown", 229, "Process");
    box.value = box.value.slice(0, -1) + "X";
    await wait(80);
    check("an input method key does not paste what you typed before", got.join("") === "X", JSON.stringify(got));
    // The input method types a letter by itself: it is not lost.
    got.length = 0;
    key("keydown", 229, "Process");
    box.value += "Y";
    key("keydown", 16, "Shift");
    await wait(80);
    check("a letter of the input method is not lost to the next key", got.join("") === "Y", JSON.stringify(got));
    // A composition keeps its text.
    got.length = 0;
    box.value = "";
    box.dispatchEvent(new CompositionEvent("compositionstart"));
    box.value = "é";
    box.dispatchEvent(new CompositionEvent("compositionupdate", { data: "é" }));
    await wait(5);
    box.dispatchEvent(new CompositionEvent("compositionend", { data: "é" }));
    key("keydown", 16, "Shift");
    await wait(80);
    check("a composed letter goes in once", got.join("") === "é", JSON.stringify(got));
    box.value = "";
    sub.dispose();
  }

  // Claude points to the code (SPEC 11.15): links in the Claude column, Mentioned,
  // and the tour of review_show. None of them takes the keys from the terminal.
  {
    const till = async (ok) => { for (let i = 0; i < 30 && !ok(); i++) await wait(40); return ok(); };
    const cur = () => $('#rsteps [aria-current="step"]')?.dataset.i;
    const term = window.SB.term;
    const keys = () => document.activeElement === term.textarea;
    $('#rsteps [data-i="0"]').click();
    await till(() => cur() === "0");
    await till(() => window.SB.S.live === "p8" && window.SB.S.termHost === "r1");
    window.__emit("pane_output", { pane: "p8", data: btoa("\x1b[2J\x1b[HFix gloas.rs:12 now. Not nothing.rs:3, hello.\r\n") });
    await till(() => screen().includes("Fix gloas.rs:12"));
    const b = term.buffer.active;
    let y = 0;
    for (let i = 0; i < b.length; i++) if (b.getLine(i).translateToString(true).includes("Fix gloas.rs:12")) y = i + 1;
    const links = async () => { let got; window.SBReview._test.provideLinks(y, (x) => (got = x)); if (!got) { await wait(80); window.SBReview._test.provideLinks(y, (x) => (got = x)); } return got || []; };
    const got = await links();
    const x0 = b.getLine(y - 1).translateToString(true).indexOf("gloas.rs:12") + 1;
    check("a file:line of a changed file in the Claude column is a link, other text is not", got.length === 1 && got[0].text === "gloas.rs:12" && got[0].range.start.x === x0 && got[0].range.end.x === x0 + 10, JSON.stringify(got.map((l) => [l.text, l.range])));
    term.focus();
    got[0]?.activate(new MouseEvent("click"), got[0].text);
    await till(() => cur() === "1" && $('#rdiff tr.flash td.ln[data-side="new"][data-ln="12"]'));
    check("the link goes to the step and the line, and flashes it", cur() === "1" && !!$('#rdiff tr.flash td.ln[data-side="new"][data-ln="12"]'), cur());
    check("the keys stay in the Claude column", keys(), document.activeElement?.className);
    docKey("'");
    await till(() => cur() === "0");
    check("' goes back to where you were", cur() === "0");

    // Mentioned: the places of the last answer, under the Claude column.
    const ment = [
      { file: "beacon_node/gloas.rs", line: 11, end: null, side: "new", name: null, changed: true },
      { file: "beacon_node/gloas.rs", line: 40, end: null, side: "new", name: "far_fn", changed: false },
      { file: "a/<img src=x onerror=\"window.__xss=8\">.rs", line: 1, end: null, side: "new", name: null, changed: false },
    ];
    window.__emit("review", Object.assign({}, window.__data.reviews[0], { mentions: ment }));
    await till(() => $$("#rment .mchip").length === 3);
    const chips = $$("#rment .mchip");
    check("Mentioned shows a chip for each place, dashed for a line the PR did not change", !$("#rment").hidden && chips.length === 3 && chips[0].textContent.endsWith("gloas.rs:11") && chips[1].textContent.endsWith("far_fn :40") && chips[1].classList.contains("unchanged") && !chips[0].classList.contains("unchanged"), $("#rment").innerHTML);
    check("Mentioned escapes what the agent wrote", !$("#rment img") && chips[2].textContent.includes("<img") && window.__xss === undefined);
    term.focus();
    chips[0].dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    chips[0].click();
    await till(() => cur() === "1" && $('#rdiff tr.flash td.ln[data-ln="11"]'));
    check("a chip goes to its step and line, and the keys stay in the terminal", cur() === "1" && !!$('#rdiff tr.flash td.ln[data-side="new"][data-ln="11"]') && keys(), `${cur()} ${document.activeElement?.className}`);
    $$("#rment .mchip")[1].click();
    await till(() => $('#rdiff tr.flash td.ln[data-side="new"][data-ln="40"]'));
    check("a chip on a line outside the steps opens the file in Files, with the line shown", local_mode() === "files" && !!$('#rdiff tr.flash td.ln[data-side="new"][data-ln="40"]'), local_mode());
    docKey("'");
    await till(() => local_mode() === "guide");
    check("' goes back to the guide", local_mode() === "guide" && cur() === "1");

    // review_show: a tour of Claude's places.
    const marks0 = called("review_mark").length;
    const pts = [
      { file: "beacon_node/gloas.rs", line: 11, end: null, side: "new", kind: "must", note: "Use `safe_sub`. <img src=x onerror=\"window.__xss=9\">", changed: true },
      { file: "beacon_node/gloas.rs", line: 11, end: null, side: "old", kind: "nit", note: "The old line.", changed: true },
      { file: "README.md", line: 30, end: null, side: "new", kind: "question", note: "Why here?", changed: false },
    ];
    $('#rsteps [data-i="0"]').click();
    await till(() => cur() === "0");
    window.__emit("review", Object.assign({}, window.__data.reviews[0], { mentions: ment, show: { at: Date.now(), points: pts } }));
    await till(() => $("#rtour") && cur() === "1" && $("#rdiff .pbox"));
    check("review_show jumps to place 1 and shows the tour in the file header", cur() === "1" && !!$("#rdiff .file #rtour") && $("#rtour").title.includes("Claude pointed to 3 places") && $("#rtour .tpos").textContent === "◆ 1/3", $("#rtour")?.outerHTML);
    check("during a tour the footer button shows Shift+N", $("#rfoot [data-foot=next] kbd")?.textContent === "⇧N", $("#rfoot")?.textContent);
    check("each place in the diff has its number and note, the current one marked", $$("#rdiff .pbox").length === 2 && $('#rdiff .pbox.cur[data-pt="0"]')?.textContent.includes("must fix") && !!$('#rdiff tr.ptcur td.ln[data-side="new"][data-ln="11"]') && !!$('#rdiff .pbox[data-pt="1"]')
      && $('#rdiff td.ln[data-side="new"][data-ln="11"]').dataset.mk === "1" && $('#rdiff td.ln[data-side="new"][data-ln="11"]').textContent === "11", $$("#rdiff .pbox").map((x) => x.outerHTML).join(" | "));
    check("a note renders Markdown and escapes HTML", !!$('#rdiff .pbox[data-pt="0"] code') && !$("#rdiff .pbox img") && $('#rdiff .pbox[data-pt="0"]').textContent.includes("<img") && window.__xss === undefined);
    check("the step list names its places in the tooltip", $('#rsteps [data-i="1"]').title.includes("Claude's places 1, 2"), $('#rsteps [data-i="1"]')?.title);
    check("a Mentioned chip of a place shows its number", $$("#rment .mchip")[0].querySelector(".mk").textContent === "1" && $$("#rment .mchip")[0].classList.contains("on"));
    docKey("n");
    await till(() => $("#rtour .tpos")?.textContent === "◆ 2/3");
    check("n goes to the next place, not the next step", $("#rtour .tpos").textContent === "◆ 2/3" && !!$('#rdiff .pbox.cur[data-pt="1"]') && !!$('#rdiff tr.ptcur td.ln[data-side="old"][data-ln="11"]') && called("review_mark").length === marks0);
    docKey("n");
    await till(() => $("#rtour .tpos")?.textContent === "◆ 3/3" && $('#rdiff tr.flash td.ln[data-ln="30"]'));
    check("a place in a file the PR does not change shows its lines, marked Not changed", $("#rguide").textContent.includes("Not changed in this PR") && $("#rdiff .file").textContent.includes("Not changed in this PR") && !!$("#rdiff .file #rtour") && !!$('#rdiff tr.flash td.ln[data-ln="30"]') && !!$('#rdiff .pbox.cur[data-pt="2"]') && !$("#rdiff [data-padd]") && called("review_context").some((c) => c[1].path === "README.md" && c[1].line === 30), $("#rguide").textContent);
    docKey("p");
    await till(() => $("#rtour .tpos")?.textContent === "◆ 2/3");
    check("p goes to the place before", $("#rtour .tpos").textContent === "◆ 2/3" && cur() === "1");
    // Shift+N marks the step and goes on, also during a tour.
    const marks1 = called("review_mark").length;
    docKey("N");
    await till(() => called("review_mark").length > marks1 || cur() === "1" && false);
    await wait(60);
    check("Shift+N marks the step during a tour", called("review_mark").length > marks1 && called("review_mark").at(-1)[1].step === "s2", JSON.stringify(called("review_mark").slice(-2)));
    $('#rsteps [data-i="1"]').click();
    await till(() => cur() === "1" && $("#rtour"));
    window.__calls.length = 0;
    $('#rdiff [data-padd="0"]').click();
    await till(() => $("#rctext"));
    check("Add as comment opens the form on the place's line with the note", $("#rcform .cat")?.textContent.includes("gloas.rs:11") && $("#rctext").value.includes("safe_sub"));
    $("#rcform").requestSubmit();
    await till(() => called("review_comment").length);
    const pc = called("review_comment")[0]?.[1].comment;
    check("the comment from a place saves as an agent draft at that line", pc && pc.agent === true && pc.line === 11 && pc.side === "new" && pc.text.includes("safe_sub"), JSON.stringify(pc));
    term.focus();
    $('#rtour [data-tour="back"]').dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    $('#rtour [data-tour="back"]').click();
    await till(() => !$("#rtour"));
    check("Back ends the tour and goes back to where you were", !$("#rtour") && !$("#rdiff .pbox") && cur() === "0" && keys(), cur());
    window.__emit("review", window.__data.reviews[0]);
    await till(() => $("#rment").hidden);
    check("an answer with no places hides Mentioned, and no tour starts again", $("#rment").hidden && !$("#rtour"));
  }

  // The close button of the header and of the rail ask first. Cancel closes nothing.
  $('#racts [data-act="close"]').click();
  await wait(50);
  check("the header close button asks first", !$("#rfinish").hidden && $("#rfinish").textContent.includes("Close review #10071?") && !called("review_close").length, $("#rfinish").textContent);
  [...$$("#rfinish [data-b]")].find((b) => b.textContent === "Cancel").click();
  window.SB.setTab("board");
  await wait(50);
  $('#revsubs [data-rclose="r1"]').click();
  await wait(80);
  check("the rail close button opens the review and asks", window.SB.S.tab === "r1" && !$("#rfinish").hidden && !called("review_close").length, window.SB.S.tab);
  [...$$("#rfinish [data-b]")].find((b) => b.textContent === "Cancel").click();
  await wait(50);
  check("Cancel keeps the review", $("#rfinish").hidden && !called("review_close").length && window.SB.S.reviews.has("r1"));

  // Close: a worktree with changes asks first, and nothing closes before the choice.
  window.SBInsp.open();
  window.SBInsp.refresh(true);
  $('#insp .idanger [data-iact="close"]').click();
  await wait(150);
  check("a close with changes lists them and asks", !$("#rfinish").hidden && $("#rfinish").textContent.includes("notes.txt") && called("review_close").length === 1 && called("review_close")[0][1].discard === null && called("review_close")[0][1].keep === false, $("#rfinish").textContent);
  [...$$("#rfinish [data-b]")].find((b) => b.textContent === "Discard the changes").click();
  await wait(150);
  check("Discard sends the changes you saw", called("review_close").length === 2 && JSON.stringify(called("review_close")[1][1].discard) === JSON.stringify([" M beacon_node/gloas.rs", "?? notes.txt"]) && $("#rfinish").hidden);
  window.SBInsp.close();
  window.__emit("review_cleanup", { review: "r1", note: "/c/lighthouse-pr10071 stays: in use by nvim." });
  await wait(50);
  check("a kept folder shows a note", $("#toast")?.textContent.includes("stays: in use by nvim"), $("#toast")?.textContent);

  // A review of an agent's unpushed commits (SPEC 11.11).
  window.SB.setTab("board");
  await wait(100);
  {
    // Review the commits not pushed: in the inspector of an agent; nvim has none.
    $('.pane[data-id="p3"]').focus();
    await wait(60);
    window.SBInsp.open();
    const nvimHas = !!$('#insp [data-iact="lreview"]');
    $('.pane[data-id="p1"]').focus();
    await wait(60);
    window.SBInsp.refresh();
    await wait(60);
    check("the inspector of an agent has Review the commits not pushed, nvim's has none", !nvimHas && !!$('#insp [data-iact="lreview"]'));
  }
  window.__calls.length = 0;
  $('#insp [data-iact="lreview"]').click();
  window.SBInsp.close();
  await wait(400);
  check("review opens a local review of that pane", called("review_open_local")[0]?.[1].pane === "p1" && window.SB.S.tab === "rL", JSON.stringify(called("review_open_local")));
  check("the tab says it is local commits", $('#tabs [data-tab="rL"]')?.textContent.includes("lighthouse commits"));
  check("a local review shows Files only, with no Guide switch and no Send step", !$("#rmode") && !$("#rstep") && local_mode() === "files");
  check("the header shows the range and what it compares with", $("#rtitle").textContent === "2 commits on feat" && $("#rmeta").textContent === "lighthouse · on upstream/unstable · b0b0b0b0b..ac92ae9aa · New", $("#rhead").textContent);
  window.SBInsp.refresh(true);
  check("a local review opens its inspector the first time, with its controls, its note and its commits", !$("#insp").hidden && localStorage.getItem("sb.insp.local") === null && !!$('#insp [data-range="new"]') && !!$("#insp [data-base]")
    && $("#insp .scopenote")?.textContent.includes("not on upstream/unstable") && $$("#insp .rcommits .mono").map((x) => x.textContent).join() === "a41c2e9" && $("#insp .rcommits").textContent.includes("Drop the table lifetime")
    && !!$('#insp .idanger [data-iact="close"]') && !!$('#insp [data-iact="copy"]'), $("#insp").textContent);
  check("the agent pane is in the right column", window.SB.S.live === "p1" && !!$("#rterm #live"));
  docKey("f");
  await wait(50);
  check("f does not switch a local review to Guide", local_mode() === "files" && !!$("#rsteps [data-f]"));
  check("Send to agent replaces Finish review: the one gold button of the header", $('#rhead [data-act="agent"]')?.textContent === "Send 1 comment to agent" && $('#rhead [data-act="agent"]').classList.contains("primary") && !$('#rhead [data-act="finish"]'), $("#rhead").textContent);
  $('#rhead [data-act="agent"]').click();
  await wait(100);
  check("Send to agent sends the review's comments", called("review_send_agent")[0]?.[1].id === "rL" && $("#toast")?.textContent.includes("Press Enter"), $("#toast")?.textContent);
  window.__emit("review", Object.assign({}, window.__data.reviews.find((x) => x.id === "rL"), { new_head: "fffeee0000" }));
  await wait(100);
  window.SBInsp.refresh(true);
  check("new changes show in the header and in the inspector's alert", $('#rhead [data-act="newcommits"]')?.textContent === "New changes" && $("#insp .ialert").textContent.includes("New changes"), $("#insp .ialert").textContent);
  $('#insp .ialert [data-iact="update"]').click();
  await wait(50);
  check("new commits offer Refresh, which reads the commits again", called("review_update").some((c) => c[1].id === "rL"));
  {
    // The agent's work in steps (SPEC 11.14): New or All, Mark reviewed, and o for nvim.
    window.__emit("review", Object.assign({}, window.__data.reviews.find((x) => x.id === "rL"), { new_head: null }));
    await wait(100);
    check("the work view says New changes, not New commits", !$("#rhead").textContent.includes("New commits"));
    window.SBInsp.refresh(true);
    check("New is on, with All next to it", $('#insp [data-range="new"]')?.getAttribute("aria-pressed") === "true" && $('#insp [data-range="all"]')?.getAttribute("aria-pressed") === "false");
    $('#insp [data-range="all"]').click();
    await wait(50);
    check("All asks for the whole range", called("review_range").at(-1)?.[1].range === "all" && called("review_range").at(-1)?.[1].id === "rL", JSON.stringify(called("review_range")));
    $('#insp [data-iact="mark"]').click();
    await wait(50);
    check("Mark reviewed marks the view", called("review_mark_reviewed").at(-1)?.[1].id === "rL");
    window.__emit("review", Object.assign({}, window.__data.reviews.find((x) => x.id === "rL"), { status: "fetching" }));
    await wait(100);
    window.SBInsp.refresh(true);
    check("while the work loads, the switch and Mark reviewed wait", $('#insp [data-range="all"]').disabled && $('#insp [data-iact="mark"]').disabled && $("#rstat").textContent.includes("reading the work"));
    window.__emit("review", Object.assign({}, window.__data.reviews.find((x) => x.id === "rL"), { reviewed: true, reviewed_at: "3f9c2d1aaaaa" }));
    await wait(50);
    window.SBInsp.refresh(true);
    check("the inspector names the commit you marked reviewed", [...$$("#insp .rlf dt")].find((dt) => dt.textContent === "Reviewed")?.nextElementSibling.textContent === "3f9c2d1aa");
    window.__emit("review", Object.assign({}, window.__data.reviews.find((x) => x.id === "rL"), { status: "ready" }));
    await wait(100);
    const before = called("review_nvim").length;
    docKey("o");
    await wait(100);
    check("o opens nvim at the line you are on", called("review_nvim").length === before + 1 && called("review_nvim").at(-1)[1].id === "rL", JSON.stringify(called("review_nvim").slice(-2)));
    // Back to the agent, as the checks below expect.
    $('[data-rview="agent"]')?.click();
    await wait(150);
  }
  // A review of local commits has Restart too: it fetches the remotes and reads the range again.
  {
    window.SBInsp.refresh(true);
    const btn = $('#insp .idanger [data-iact="restart"]');
    check("a local review has Restart", !!btn && btn.title.includes("Fetch the remotes"), btn?.title);
    btn?.click();
    await wait(50);
    check("Restart of a local review runs at once", called("review_restart").some((c) => c[1].id === "rL") && $("#rfinish").hidden);
  }
  // The base of a local review (SPEC 11.11): the menu, a ref you type, a refusal,
  // Automatic, Update base, and escaping.
  {
    const rL = window.__data.reviews.find((x) => x.id === "rL");
    // The inspector draws once per frame: draw it at once here.
    const show = async (o) => { window.__emit("review", Object.assign({}, rL, { new_head: null, status: "ready" }, o)); await wait(20); window.SBInsp.refresh(true); };
    const change = (v) => { const s = $("#insp [data-base]"); s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); };
    const last = () => called("review_base").at(-1)?.[1];
    await show({});
    const sel = $("#insp [data-base]");
    const vals = [...(sel?.options || [])].map((o) => o.value);
    check("the Base menu sits in the inspector after New and All: Automatic with the rule's ref, the other refs, Pick a ref…",
      !!sel && !!(sel.compareDocumentPosition($('#insp [data-range="new"]')) & Node.DOCUMENT_POSITION_PRECEDING) && sel.options[0].textContent === "Automatic: upstream/unstable" && sel.value === ""
      && vals.includes("origin/unstable") && vals.includes("upstream/main") && !vals.includes("upstream/unstable") && sel.options[sel.options.length - 1].textContent === "Pick a ref…", JSON.stringify(vals));
    const fetched = [...$$("#insp .rlf dt")].find((dt) => dt.textContent === "Fetched")?.nextElementSibling.textContent;
    check("the note names the parent, and the age of the base is a fact", $("#insp .scopenote")?.textContent === "Commits not on upstream/unstable (sigp/lighthouse, the parent of this fork)." && fetched === "2 h ago", `${$("#insp .scopenote")?.textContent} ${fetched}`);
    change("origin/unstable");
    await wait(20);
    check("a ref from the menu asks for it", last()?.id === "rL" && last()?.pick === "origin/unstable", JSON.stringify(last()));
    change(sel.options[sel.options.length - 1].value);
    await wait(20);
    let input = $("#insp [data-baseref]");
    check("Pick a ref… opens a text field that has the keys", !!input && document.activeElement === input);
    input.value = "upstream/v8";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const before = called("review_nvim").length;
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "o", bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await wait(20);
    check("Enter uses the typed ref, and a key typed there is no shortcut", last()?.pick === "upstream/v8" && !$("#insp [data-baseref]") && called("review_nvim").length === before, JSON.stringify(last()));
    change(sel.options[sel.options.length - 1].value);
    await wait(20);
    input = $("#insp [data-baseref]");
    input.value = "-x";
    $('#insp [data-iact="baseuse"]').click();
    await wait(30);
    check("a ref the hub refuses says why", last()?.pick === "-x" && $("#toast")?.textContent.includes("never starts with -"), $("#toast")?.textContent);
    $("#toast").hidden = true;
    await show({ base_pick: "origin/unstable", base_ref: "origin/unstable", scope_note: "Commits not on origin/unstable (your choice)." });
    check("a chosen base shows as chosen, and Automatic goes back", $("#insp [data-base]").value === "origin/unstable" && $("#insp [data-base]").options[0].textContent === "Automatic");
    change("");
    await wait(20);
    check("Automatic asks for the usual rule", last()?.pick === "", JSON.stringify(last()));
    await show({});
    const upd = $('#insp [data-iact="basefetch"]');
    check("Update base names the ref and its age", !!upd && upd.title.includes("upstream/unstable") && upd.title.includes("2 h ago"), upd?.title);
    upd?.click();
    await wait(20);
    check("Update base fetches the base of this review", called("review_base_update").at(-1)?.[1].id === "rL");
    const bad = "x\"><img src=x onerror=\"window.__xss=11\">";
    await show({ base_ref: bad, base_pick: bad, base_label: bad, bases: [{ ref: bad, why: "<b>why</b>" }], scope_note: `Commits not on ${bad} (your choice).` });
    check("refs in the header and the inspector are escaped", !$("#rhead img") && !$("#rhead b") && !$("#insp img") && !$("#insp b") && $("#insp [data-base]").value === bad && $("#insp [data-base]").textContent.includes("<b>why</b>") && $("#rmeta").textContent.includes(bad) && window.__xss === undefined, $("#insp").innerHTML.slice(0, 400));
    await show({});
  }
  {
    const rL = window.__data.reviews.find((x) => x.id === "rL");
    const terms = called("review_term").filter((c) => c[1].id === "rL").length;
    window.__emit("review", Object.assign({}, rL, { pane: "p2", new_head: null }));
    await wait(150);
    check("a new agent pane for the folder is found again", called("review_term").filter((c) => c[1].id === "rL").length > terms);
    const files = called("review_files").filter((c) => c[1].id === "rL").length;
    window.__emit("review", Object.assign({}, rL, { pane: "p2", base: "c1c1c1c1c1c1", status: "fetching" }));
    await wait(100);
    check("no file list loads while the commits load", called("review_files").filter((c) => c[1].id === "rL").length === files);
    window.__emit("review", Object.assign({}, rL, { pane: "p2", base: "c1c1c1c1c1c1", status: "ready" }));
    await wait(150);
    check("a new base alone loads the file list again", called("review_files").filter((c) => c[1].id === "rL").length > files);
  }

  // The same on the board: full width, then a smaller window.
  {
    window.SB.setTab("board");
    await wait(100);
    await window.SB.expand("p1");
    await wait(200);
    const shrink = async (px) => { $("#view-board").style.width = px; window.dispatchEvent(new Event("resize")); await wait(400); };
    await shrink("2400px");
    const wide = window.SB.term.cols;
    // The cell width, from the wide screen. The check is on columns: the test browser
    // can skip the frame in which xterm repaints its screen.
    const cell = $("#term .xterm-screen").getBoundingClientRect().width / wide;
    await shrink("500px");
    const area = $("#view-board").getBoundingClientRect();
    const screen = { width: window.SB.term.cols * cell };
    check("after a smaller window the board terminal fits its box", screen.width <= area.width + 1 && window.SB.term.cols < wide - 10, JSON.stringify({ cols: window.SB.term.cols, wide, screen: Math.round(screen.width), area: Math.round(area.width), live: Math.round($("#live").getBoundingClientRect().width), hidden: $("#live").hidden, S: window.SB.S.live, parent: $("#live").parentElement.id, tab: window.SB.S.tab }));
    await shrink("");
  }

  // Draggable sizes (SPEC 6.7). The rules first: random cases against their spec.
  {
    let seed = 12345;
    const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    let bad = null;
    for (let i = 0; i < 5000 && !bad; i++) {
      const min = 40 + rnd(200), mid = 100 + rnd(400), total = rnd(3000);
      const want = rnd(4000) - 500, other = min + rnd(1500);
      const v = SBSplit.side(total, want, other, min, mid);
      const room = total - other - mid;
      // A side keeps its minimum; the middle keeps its own when there is room; a
      // value inside the range stays as asked.
      if (v < min) bad = ["side below min", { total, want, other, min, mid, v }];
      else if (room >= min && v > room) bad = ["side takes the middle's room", { total, want, other, min, mid, v }];
      else if (want >= min && want <= room && v !== Math.round(want)) bad = ["side moved a fitting value", { total, want, v }];
      const [l, r] = SBSplit.fit(total, min + rnd(1500), min + rnd(1500), min, mid);
      const [l2, r2] = SBSplit.fit(total, l, r, min, mid);
      if (!bad && (l < min || r < min)) bad = ["fit below min", { total, l, r, min }];
      else if (!bad && total >= 2 * min + mid && l + r + mid > total) bad = ["fit leaves the middle short", { total, l, r, min, mid }];
      else if (!bad && (l2 !== l || r2 !== r)) bad = ["fit is not stable", { total, l, r, l2, r2 }];
      const [a1, b1] = [min + rnd(300), min + rnd(300)];
      if (!bad && a1 + b1 + mid <= total) { const [fa, fb] = SBSplit.fit(total, a1, b1, min, mid); if (fa !== a1 || fb !== b1) bad = ["fit changed sizes that fit", { total, a1, b1, fa, fb }]; }
    }
    check("the size rules hold on 5000 random cases", !bad, JSON.stringify(bad));
  }
  // The review handles: drag, keys, limits, double-click, and the other side stays.
  {
    window.SB.setTab("r1");
    await wait(300);
    localStorage.removeItem("sb.split.review");
    window.dispatchEvent(new Event("resize"));
    await wait(100);
    const widths = () => [...$("#rcols").children].filter((c) => c.classList.contains("col")).map((c) => Math.round(c.getBoundingClientRect().width));
    const drag = async (el, dx) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + 50;
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: x, clientY: y, button: 0 }));
      window.dispatchEvent(new PointerEvent("pointermove", { clientX: x + dx / 2, clientY: y }));
      window.dispatchEvent(new PointerEvent("pointermove", { clientX: x + dx, clientY: y }));
      window.dispatchEvent(new PointerEvent("pointerup", { clientX: x + dx, clientY: y }));
      await wait(100);
    };
    const [l0, , r0] = widths();
    await drag($("#rgutl"), 60);
    const [l1, , r1] = widths();
    check("dragging the left handle widens the steps and leaves the right column", l1 === l0 + 60 && r1 === r0, JSON.stringify({ l0, l1, r0, r1 }));
    check("the size is saved", JSON.stringify(SBSplit.load("sb.split.review")) === JSON.stringify([l1, r1]), localStorage.getItem("sb.split.review"));
    await drag($("#rgutr"), -40);
    const [l2, m2, r2] = widths();
    check("dragging the right handle to the left widens the Claude column", r2 === r1 + 40 && l2 === l1, JSON.stringify({ l1, l2, r1, r2 }));
    await drag($("#rgutl"), 5000);
    const [, m3] = widths();
    check("a drag past the limit stops at the middle column's minimum", Math.abs(m3 - 320) <= 1, JSON.stringify(widths()));
    await drag($("#rgutl"), -5000);
    check("a drag past the other end stops at the side minimum", widths()[0] === 160, JSON.stringify(widths()));
    const before = widths()[0];
    $("#rgutl").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await wait(50);
    $("#rgutl").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, bubbles: true }));
    await wait(50);
    check("arrow keys move a handle by 16 and Shift by 64", widths()[0] === before + 80, JSON.stringify({ before, now: widths()[0] }));
    check("a handle is a focusable separator", $("#rgutl").getAttribute("role") === "separator" && $("#rgutl").tabIndex === 0);
    check("a handle tells screen readers its value and limits", $("#rgutl").getAttribute("aria-valuenow") === String(widths()[0]) && $("#rgutl").getAttribute("aria-valuemin") === "160" && $("#rgutl").getAttribute("aria-controls") === "rsteps");
    const key = (k) => { $("#rgutl").dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })); return wait(50); };
    await key("Home");
    check("Home goes to the smallest size", widths()[0] === 160, JSON.stringify(widths()));
    await key("End");
    check("End goes to the largest size, and the middle keeps its minimum", Math.abs(widths()[1] - 320) <= 1, JSON.stringify(widths()));
    await key("Home");
    $("#rgutl").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, bubbles: true }));
    await wait(50);
    const mid = widths()[0];
    await key("Enter");
    const small = widths()[0];
    await key("Enter");
    check("Enter goes to the smallest size and back", small === 160 && widths()[0] === mid, JSON.stringify({ mid, small, now: widths()[0] }));
    const right = widths()[2];
    $("#rgutl").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await wait(50);
    check("double-click resets only the column of that handle", widths()[0] === 232 && widths()[2] === right, JSON.stringify({ right, now: widths() }));
    // A new review tab takes the saved size.
    await drag($("#rgutl"), 30);
    window.SB.setTab("board");
    window.SB.setTab("r1");
    await wait(200);
    check("a redrawn review keeps the dragged size", widths()[0] === 262, JSON.stringify(widths()));
    $("#rgutl").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    $("#rgutr").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await wait(50);
    localStorage.removeItem("sb.split.review");
  }
  // The board handle: the tile strip under the live terminal.
  {
    window.SB.setTab("board");
    await wait(100);
    await window.SB.expand("p1");
    await wait(200);
    const g = $("#bgutter");
    check("the board handle shows with a live terminal", !g.hidden);
    const strip = () => Math.round($("#board").getBoundingClientRect().height);
    const r = g.getBoundingClientRect();
    const y = r.top + r.height / 2;
    const s0 = strip();
    g.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: r.left + 40, clientY: y, button: 0 }));
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: r.left + 40, clientY: y - 120 }));
    window.dispatchEvent(new PointerEvent("pointerup", { clientX: r.left + 40, clientY: y - 120 }));
    await wait(150);
    const rows = (h) => (h - 24 + 10) / 146;
    check("dragging the board handle up makes the tiles taller, in whole rows", strip() > s0 && Number.isInteger(rows(strip())), JSON.stringify({ s0, now: strip(), rows: rows(strip()) }));
    g.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: r.left + 40, clientY: y, button: 0 }));
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: r.left + 40, clientY: y + 5000 }));
    window.dispatchEvent(new PointerEvent("pointerup", { clientX: r.left + 40, clientY: y + 5000 }));
    await wait(150);
    check("the tiles keep one row at least", strip() === 160, JSON.stringify({ now: strip() }));
    g.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    await wait(100);
    check("an arrow key moves the board handle 16 px, with no snap", strip() === 176, JSON.stringify({ now: strip() }));
    g.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: r.left + 40, clientY: y, button: 0 }));
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: r.left + 40, clientY: y - 5000 }));
    window.dispatchEvent(new PointerEvent("pointerup", { clientX: r.left + 40, clientY: y - 5000 }));
    await wait(150);
    check("the terminal keeps its minimum height", Math.round($("#live").getBoundingClientRect().height) >= 238, JSON.stringify({ live: $("#live").getBoundingClientRect().height }));
    g.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await wait(100);
    check("double-click resets the board", !$("#view-board").classList.contains("sized") && !localStorage.getItem("sb.split.board"));
    window.SB.collapse();
    await wait(100);
    check("the board handle hides with no live terminal", g.hidden);
  }

  // Back to the board with the leader.
  key(" ", { ctrl: true, code: "Space" });
  key("b");
  await wait(50);
  check("leader b shows the board", !$("#view-board").hidden);

  // Tasks (SPEC 27)
  {
    const reviewMarks = called("review_mark").length;
    key(" ", { ctrl: true, code: "Space" });
    key("t");
    await wait(100);
    const tv = $("#view-tasks");
    check("leader t shows the Tasks tab", !tv.hidden && $("#view-board").hidden && $("#view-review").hidden && $('#tabs [data-tab="tasks"]').getAttribute("aria-current") === "page");
    check("the Tasks header is the 52 px header with the sprint name as its title", $(".thead").getBoundingClientRect().height >= 52 && getComputedStyle($(".thead .tsname")).fontSize === "20px");
    check("the board has a column for each status", $$("#view-tasks .tcol").map((c) => c.dataset.status).join() === "todo,doing,blocked,review,done");
    check("cards sit in their status columns", $('.tcol[data-status="doing"] [data-task="t1"]') && $('.tcol[data-status="blocked"] [data-task="t3"]') && !$('#view-tasks .tboard [data-task="t5"]'));
    check("a blocked card shows who blocks it", $('[data-task="t3"]').textContent.includes("Blocked by spec PR 4512"));
    check("the sprint header shows the name, goal, days left and done count", /Sprint 1.*Ship inclusion lists.*11 days left.*0\/3/s.test($(".thead").textContent), $(".thead").textContent);
    // Linked panes: a lamp dot for each, a hint when an agent finished, a task line on the tile.
    window.__emit("pane", Object.assign(structuredClone(window.__data.panes.find((x) => x.id === "p1")), { lamp: "turn" }));
    await wait(80);
    check("a card has a lamp dot for each linked pane", $('[data-task="t1"] .tdot')?.dataset.lamp === "turn" && $('[data-task="t3"] .tdot')?.dataset.lamp === "ended");
    check("an agent at Your turn on a task In progress shows the hint", !!$('[data-task="t1"] [data-hint="review"]'));
    $('[data-task="t1"] [data-hint="hush"]').click();
    await wait(30);
    check("dismiss hides the hint and changes nothing", !$('[data-task="t1"] .thint') && !called("task_status").length);
    const p1 = window.__data.panes.find((x) => x.id === "p1");
    window.__emit("pane", Object.assign(structuredClone(p1), { lamp: "working" }));
    await wait(30);
    window.__emit("pane", Object.assign(structuredClone(p1), { lamp: "turn" }));
    await wait(50);
    check("the hint comes back when the agent finishes again", !!$('[data-task="t1"] [data-hint="review"]'));
    $('[data-task="t1"] [data-hint="review"]').click();
    await wait(80);
    check("the hint sets In review", called("task_status").some((c) => c[1].id === "t1" && c[1].status === "review") && !!$('.tcol[data-status="review"] [data-task="t1"]'));
    await window.SB.call("task_status", { id: "t1", status: "doing" });
    await wait(50);
    window.__calls.splice(0, window.__calls.length, ...window.__calls.filter((c) => c[0] !== "task_status"));
    check("a tile shows the title of its task", ($('.pane[data-id="p1"] .ptask') || $("#livetitle .ptask"))?.textContent.includes("Review PR 10071"));
    docKey("j");
    await wait(50);
    check("j focuses the first task, and review keys stay off", $('[data-task="t2"]').classList.contains("focused") && called("review_mark").length === reviewMarks);
    docKey("l");
    await wait(50);
    check("l moves to the next column", $('[data-task="t1"]').classList.contains("focused"));
    docKey("3");
    await wait(50);
    check("3 asks who blocks the task", !$("#tbox").hidden && !!$("#tb-reason"));
    $("#tb-reason").value = "Sean's review";
    $("#tbox .btn.primary").click();
    await wait(80);
    check("Blocked sends the reason", called("task_status").some((c) => c[1].id === "t1" && c[1].status === "blocked" && c[1].blockedBy === "Sean's review") && $("#tbox").hidden);
    check("the card moves to Blocked", !!$('.tcol[data-status="blocked"] [data-task="t1"]'));
    docKey("Enter");
    await wait(80);
    check("Enter opens the panel with the history", $(".tpanel")?.dataset.panel === "t1" && $("#tp-title").value === "Review PR 10071" && $("#tp-hist").textContent.includes("In progress"), $("#tp-hist")?.textContent);
    $("#tp-title").value = "Review PR 10071 again";
    $("#tp-title").dispatchEvent(new Event("change", { bubbles: true }));
    await wait(80);
    check("a title edit saves all the fields", called("task_edit").some((c) => c[1].id === "t1" && c[1].fields.title === "Review PR 10071 again" && c[1].fields.priority === "high" && c[1].fields.repo === "/c/lighthouse"));
    document.activeElement?.blur();
    docKey("Escape");
    await wait(50);
    check("Esc closes the panel", !$(".tpanel") && !tv.classList.contains("has-panel"));
    // The status select: the panel follows the change, and an empty reason goes back.
    $('[data-task="t1"]').click();
    await wait(50);
    $("#tp-status").focus();
    $("#tp-status").value = "doing";
    $("#tp-status").dispatchEvent(new Event("change", { bubbles: true }));
    await wait(80);
    check("a status change from the select hides Blocked by", $("#tp-blocked").closest("label").hidden && $("#tp-status").value === "doing");
    $("#tp-status").value = "blocked";
    $("#tp-status").dispatchEvent(new Event("change", { bubbles: true }));
    await wait(30);
    check("Blocked in the select asks for the reason", !$("#tp-blocked").closest("label").hidden && document.activeElement === $("#tp-blocked"));
    $("#tp-blocked").blur();
    await wait(50);
    check("an empty reason puts the status back", $("#tp-status").value === "doing" && !called("task_status").some((c) => c[1].id === "t1" && c[1].status === "blocked" && !c[1].blockedBy));
    $("#tp-status").value = "blocked";
    $("#tp-status").dispatchEvent(new Event("change", { bubbles: true }));
    await wait(30);
    const nStatus = called("task_status").length;
    $("#tp-blocked").value = "typed, then Esc";
    $("#tp-blocked").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await wait(50);
    check("Esc in the reason field cancels", called("task_status").length === nStatus && !$(".tpanel"));
    // Back to Blocked for the checks below.
    await window.SB.call("task_status", { id: "t1", status: "blocked", blockedBy: "Sean's review" });
    await wait(50);
    docKey("h"); docKey("h");
    await wait(50);
    docKey("o");
    await wait(50);
    check("o opens a new-task field in the focused column", $(".tadd")?.dataset.status === "todo" && document.activeElement === $(".tadd"));
    $(".tadd").value = "Write the IL tests";
    $(".tadd").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await wait(80);
    check("Enter adds the task to the sprint", called("task_add").some((c) => c[1].task.title === "Write the IL tests" && c[1].task.sprint === "s1" && c[1].task.status === "todo") && $('.tcol[data-status="todo"]').textContent.includes("Write the IL tests"));
    // A short drag that ends on the same card changes nothing.
    {
      const n = called("task_move").length;
      const dt = new DataTransfer();
      const c = $('[data-task="t2"]');
      c.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
      c.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      c.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
      c.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: dt }));
      await wait(50);
      check("a drop on itself does not move the card", called("task_move").length === n);
    }
    // Drag t2 onto the Done column.
    {
      const dt = new DataTransfer();
      $('[data-task="t2"]').dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
      const zone = $('.tdrop[data-status="done"]');
      zone.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      check("a drag marks the drop column", zone.classList.contains("drop-in"));
      zone.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
      await wait(80);
      check("a drop on a column sets the status", called("task_move").some((c) => c[1].id === "t2" && c[1].to.status === "done" && c[1].to.sprint === "s1") && !!$('.tcol[data-status="done"] [data-task="t2"]'));
    }
    // The list view: sprint, backlog, and closed sprints.
    $('#tview [data-v="list"]').click();
    await wait(50);
    const secs = $$("#view-tasks .tsec .tsname").map((x) => x.textContent);
    check("the list shows the sprint, the backlog and the closed sprint", secs.join("|") === "Sprint 1|Backlog|Sprint 0", secs.join("|"));
    {
      const dt = new DataTransfer();
      $('.trow[data-task="t5"]').dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
      const before = $('.trow[data-task="t1"]');
      before.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      check("a drag over a row marks the place", before.classList.contains("drop-before"));
      before.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
      await wait(80);
      const mv = called("task_move").slice(-1)[0]?.[1];
      check("a drop in a sprint plans the task there, before the row", mv?.id === "t5" && mv.to.sprint === "s1" && mv.to.status === "todo" && mv.to.before === "t1", JSON.stringify(mv));
    }
    $('[data-closed="s0"]').click();
    await wait(50);
    check("a closed sprint opens read-only", $('.trow[data-task="t4"]')?.getAttribute("draggable") === "false");
    $('.trow[data-task="t4"]').click();
    await wait(50);
    check("a closed task has Copy to backlog and no edits", !!$('[data-act="copy"]') && !$('[data-act="delete"]') && $("#tp-title").disabled && $("#tp-status").disabled);
    $('.trow[data-task="t5"]').click();
    await wait(50);
    $('#tp-nseg [data-v="preview"]').click();
    await wait(50);
    const notes = $(".tnotes-md");
    check("notes render Markdown with no script, image or bad link", !!notes?.querySelector("strong") && notes.textContent.includes("<script>") && !notes.querySelector("img, script") && !notes.querySelector('a[href^="javascript"]') && !!notes.querySelector('a[href="https://example.com"]') && window.__xss === undefined, notes?.innerHTML);
    $('#tp-nseg [data-v="edit"]').click();
    $('[data-act="panel-close"]').click();
    // Close the sprint: every open task to the backlog, no next sprint.
    $('[data-act="sprint-close"]').click();
    await wait(50);
    check("close lists each task that is not done", $$("#tbox [data-place]").length === 4, $$("#tbox [data-place]").length);
    $("#tc-all").value = "backlog";
    $("#tc-all").dispatchEvent(new Event("change", { bubbles: true }));
    $("#tc-next").checked = false;
    $("#tc-next").dispatchEvent(new Event("change", { bubbles: true }));
    $("#tbox .btn.primary").click();
    await wait(80);
    const cl = called("sprint_close")[0]?.[1];
    check("close sends a place for each task", cl?.id === "s1" && cl.next === null && cl.places.length === 4 && cl.places.every(([, p]) => p === "backlog"), JSON.stringify(cl));
    $('#tview [data-v="board"]').click();
    await wait(50);
    check("with no open sprint the board shows the backlog and New sprint", $(".tsprint").textContent.includes("No sprint is open") && !!$('.tempty [data-act="sprint-new"]') && $$("#view-tasks .tsec .trow").length === 4, $$("#view-tasks .tsec .trow").length);
    $('.tempty [data-act="sprint-new"]').click();
    await wait(50);
    $("#ts-name").value = "";
    $("#tbox .btn.primary").click();
    await wait(30);
    check("a sprint with no name is refused in the dialog", $("#tb-err").textContent.includes("name") && !called("sprint_new").length);
    $("#ts-name").value = "Sprint 3";
    $("#tbox .btn.primary").click();
    await wait(80);
    const ns = called("sprint_new")[0]?.[1].sprint;
    check("New sprint sends 14 days from today", ns?.name === "Sprint 3" && /^\d{4}-\d\d-\d\d$/.test(ns.start) && Math.round((new Date(ns.end) - new Date(ns.start)) / 86400000) === 13, JSON.stringify(ns));
    check("the new sprint shows on the board", $(".tsprint").textContent.includes("Sprint 3") && $$("#view-tasks .tcol").length === 5);
    {
      const d = structuredClone(window.__data.tasks);
      const y = new Date(); y.setDate(y.getDate() - 1);
      d.sprints.find((x) => x.state === "open").end = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`;
      window.__emit("tasks", d);
      await wait(30);
      check("a sprint that ended yesterday says so, in amber", $(".tsdays").textContent === "ended 1 day ago" && $(".tsdays").classList.contains("late"), $(".tsdays").textContent);
    }
    $('[data-act="sprint-edit"]').click();
    await wait(30);
    key(" ", { ctrl: true, code: "Space" });
    key("b");
    await wait(50);
    check("leaving the tab closes a task dialog", $("#tbox").hidden && !$("#view-board").hidden);

    // Phase 2: agents from a task (SPEC 27.6).
    key(" ", { ctrl: true, code: "Space" });
    key("t");
    await wait(50);
    $('#tview [data-v="list"]').click();
    await wait(30);
    check("a task whose repo folder is gone says so", $('.trow[data-task="t5"] .tmiss')?.textContent === "repo missing");
    $('.trow[data-task="t5"]').click();
    await wait(50);
    check("Start agent is off when the repo is missing", $('[data-act="start"]')?.disabled === true);
    $('.trow[data-task="t3"]').click();
    await wait(50);
    check("the panel lists the linked pane as ended, with Resume", $(".tpa")?.textContent.includes("spec agent") && $(".tpa")?.textContent.includes("Ended") && !!$('.tpa [data-pact="resume"]'));
    $('.tpa [data-pact="resume"]').click();
    await wait(80);
    check("Resume asks the hub to resume that pane", called("task_resume").some((c) => c[1].pane === "p7"));
    window.SB.setTab("tasks");
    await wait(30);
    $('.trow[data-task="t3"]').click();
    await wait(50);
    $('.tpa [data-pact="unlink"]').click();
    await wait(80);
    check("× unlinks the pane", called("task_unlink").some((c) => c[1].pane === "p7") && !$(".tpa"));
    $('[data-act="link"]').click();
    await wait(30);
    check("Link pane lists the open panes", $$("[data-linkpane]").map((b) => b.dataset.linkpane).includes("p2") && !$$("[data-linkpane]").some((b) => b.dataset.linkpane === "p3"));
    $('[data-linkpane="p2"]').click();
    await wait(80);
    check("a pick links the pane to the task", called("task_link").some((c) => c[1].task === "t3" && c[1].pane === "p2") && $(".tpa")?.dataset.pane === "p2");
    $('[data-act="start"]').click();
    await wait(80);
    check("Start agent fills the launcher from the task", !$("#launcher").hidden && !$("#ltask").hidden && $("#ltasktitle").textContent === "Wait for the spec" && $("#lbranch").value === "sb/wait-for-the-spec" && $("#lfirst").value === "Wait for the spec" && $('#lwhere [data-v="new"]').getAttribute("aria-pressed") === "true" && $('#lrun [data-v="claude"]').getAttribute("aria-pressed") === "true", JSON.stringify({ b: $("#lbranch").value, f: $("#lfirst").value }));
    check("the launcher picks the task's repo", $('#lrepos li[aria-selected="true"] .rp')?.textContent.startsWith("/c/lighthouse "), $('#lrepos li[aria-selected="true"]')?.textContent);
    $("#lfirst").value = "Wait for the spec, then rebase.";
    $("#lgo").click();
    await wait(100);
    const req = called("pane_open").slice(-1)[0]?.[1].req;
    check("Open sends the task, the title and the first message", req?.task === "t3" && req.title === "Wait for the spec" && req.first === "Wait for the spec, then rebase." && req.place === "new" && req.branch === "sb/wait-for-the-spec" && req.run === "claude", JSON.stringify(req));
    window.SB.openLauncher();
    await wait(30);
    check("a plain launcher has no task part", $("#ltask").hidden && !$("#lsave").hidden);
    $("#lcancel").click();
    window.__emit("paste_failed", { pane: "p9", text: "hello", why: "the agent did not start in time" });
    await wait(30);
    check("a failed first message shows in a dialog to copy", !$("#tbox").hidden && $("#tb-text").value === "hello" && $("#tbox").textContent.includes("did not start in time"));
    window.SB.setTab("board");
    await wait(30);
    check("a tab change keeps that dialog", !$("#tbox").hidden);
    $("#tbox .btn.primary").click();
    await wait(30);
    check("Copy closes it and says if the copy worked", $("#tbox").hidden && /Copied|did not work/.test($("#toast").textContent), $("#toast").textContent);
    window.SB.setTab("tasks");
    await wait(30);
    // A task whose repo is not in the repo list: an error, never another repo.
    {
      const d = structuredClone(window.__data.tasks);
      d.tasks.find((t) => t.id === "t3").repo = "/c/elsewhere";
      window.__data.tasks.tasks.find((t) => t.id === "t3").repo = "/c/elsewhere";
      window.__emit("tasks", d);
      await wait(30);
      $('.trow[data-task="t3"]').click();
      await wait(50);
      const n = called("pane_open").length;
      $('[data-act="start"]').click();
      await wait(120);
      check("a task repo that is not in the list is an error", $("#lerr").textContent.includes("not in your repo list"), $("#lerr").textContent);
      $("#lgo").click();
      await wait(50);
      check("Open does not start the agent in another repo", called("pane_open").length === n && !$("#launcher").hidden);
      $("#lcancel").click();
      window.__data.tasks.tasks.find((t) => t.id === "t3").repo = "/c/lighthouse";
    }
    // The + button opens a plain launcher: no task, no first message.
    $("#newpane").click();
    await wait(80);
    check("the + button opens a launcher with no task part", !$("#launcher").hidden && $("#ltask").hidden && !$("#view-board").hidden);
    $("#lbranch").value = "plain";
    $('#lwhere [data-v="new"]').click();
    $("#lbranch").value = "plain";
    $("#lgo").click();
    await wait(80);
    const plain = called("pane_open").slice(-1)[0]?.[1].req;
    check("a plain open sends no task and no first message", plain && !plain.task && !plain.first && plain.title === null, JSON.stringify(plain));
    window.SB.setTab("tasks");
    await wait(30);
    // The task menu of a tile.
    window.SB.setTab("board");
    await wait(50);
    // Link to a task is in the inspector of the focused tile.
    const tm = () => $('#insp [data-iact="taskmenu"]');
    $('.pane[data-id="p3"]').focus();
    await wait(60);
    window.SBInsp.open();
    check("an nvim tile has no task menu", !tm() && $("#insp .ititle").textContent === "timeways · nvim", $("#insp .ititle").textContent);
    $('.pane[data-id="p2"]').focus();
    await wait(60);
    window.SBInsp.refresh();
    await wait(60);
    tm().click();
    await wait(30);
    check("the task button opens the task menu", !$("#taskmenu").hidden);
    tm().click();
    await wait(30);
    check("a second click on the task button closes the menu", $("#taskmenu").hidden);
    tm().click();
    await wait(30);
    check("the tile task menu offers a new task and open tasks", !$("#taskmenu").hidden && $("#taskmenu").textContent.includes("New task from this pane") && $("#taskmenu").textContent.includes("Unlink from"));
    $('#taskmenu [data-tm="link"]').click();
    await wait(80);
    check("a pick in the menu links the pane", called("task_link").slice(-1)[0]?.[1].pane === "p2" && $("#taskmenu").hidden);
    tm().click();
    await wait(30);
    $('#taskmenu [data-tm="new"]').click();
    await wait(120);
    const na = called("task_add").slice(-1)[0]?.[1].task;
    check("New task from this pane adds a task and links it", na?.title === "il" && na.repo === "/c/lighthouse" && called("task_link").slice(-1)[0]?.[1].pane === "p2", JSON.stringify(na));
    window.SBInsp.close();
    $('.pane[data-id="p2"] .ptask').click();
    await wait(50);
    check("the task line of a tile opens the task", !$("#view-tasks").hidden && $(".tpanel")?.dataset.panel === called("task_link").slice(-1)[0]?.[1].task);
    document.activeElement?.blur();
    const plans = called("task_start_plan").length;
    docKey("s");
    await wait(80);
    check("s starts an agent for the focused task", called("task_start_plan").length === plans + 1 && !$("#launcher").hidden);
    $("#lcancel").click();
    {
      const noRepo = window.__data.tasks.tasks.find((t) => t.title === "Write the IL tests");
      window.SB.setTab("tasks");
      await wait(30);
      $('#tview [data-v="list"]').click();
      await wait(30);
      $(`.trow[data-task="${noRepo.id}"]`).click();
      await wait(50);
      $('[data-act="start"]').click();
      await wait(120);
      check("Start on a task with no repo lets you pick the repo", !$("#launcher").hidden && !$("#ltask").hidden && $("#lsave").hidden && $$("#lrepos li[data-i]").length === 2 && $("#lfirst").value === "Write the IL tests", JSON.stringify({ ltask: $("#ltask").hidden, n: $$("#lrepos li[data-i]").length, f: $("#lfirst").value, err: window.__errors }));
      $("#lcancel").click();
    }

  // Tasks, phase 3 (SPEC 27): points, the burndown, planned sprints, Markdown, tags and
  // the filter, the archive, PR merged, Review from a task, and Shift+J/K. A fresh list.
  {
    const TT = window.SBTasks._test;
    const at = (d, hm) => new Date(`${d}T${hm}`).getTime() / 1000;
    const pr = "https://github.com/sigp/lighthouse/pull/10071";
    const d3 = {
      sprints: [{ id: "s1", name: "Sprint 1", goal: "Plan", start: dayOff(-2), end: dayOff(11), state: "open" }],
      tasks: [
        tk({ id: "a1", title: "Alpha infra task", rank: 1024, points: 5, tags: ["infra"], status: "done", done: at(dayOff(-1), "12:00") }),
        tk({ id: "a2", title: "Beta ci task", rank: 2048, points: 3, tags: ["ci"], status: "doing", links: ["https://example.com/doc"] }),
        tk({ id: "a3", title: "Gamma", rank: 3072, points: 2, priority: "high", repo: "/c/lighthouse", notes: "needle in the notes", links: [pr] }),
        tk({ id: "a4", title: "Delta", rank: 4096, links: ["https://example.com/a"] }),
      ],
      links: [
        { pane: "p1", task: "a2", kind: "claude", title: null, tree: "/c/lighthouse", session: "s1", connection: "a", closed: false },
        { pane: "p2", task: "a2", kind: "claude", title: null, tree: "/c/lighthouse-il", session: "s2", connection: "a", closed: false },
      ],
      missing: [],
      archive: [tk({ id: "z1", title: "Old deleted task", sprint: "s0", rank: 1024, deleted: at(dayOff(-1), "09:00") })],
      burn: ["a1", "a2", "a3", "a4"].map((task) => ({ task, at: at(dayOff(-2), "10:00"), status: "todo" })).concat([{ task: "a1", at: at(dayOff(-1), "12:00"), status: "done" }]),
      merged: [pr],
    };
    window.__data.tasks = structuredClone(d3);
    window.__data.history.a2 = [{ at: 1760000000, by: "you", kind: "points", value: "3" }, { at: 1760000001, by: "p1", kind: "link", value: "https://example.com/doc" },
      { at: 1760000002, by: "you", kind: "deleted", value: null }, { at: 1760000003, by: "you", kind: "restored", value: null }];
    window.SB.setTab("tasks");
    $('#tview [data-v="board"]').click();
    window.__emit("tasks", structuredClone(d3));
    await wait(80);
    document.querySelector('[data-act="panel-close"]')?.click();
    await wait(30);
    check("a card shows its points and its tags", $('[data-task="a2"] .tpts')?.textContent === "3" && $('[data-task="a2"] .ttag')?.textContent === "#ci");
    check("the sprint header shows done points over total points", $(".tscount")?.textContent === "5/10 pts", $(".tscount")?.textContent);
    check("the burndown line shows the points left", $("svg.tburn")?.getAttribute("aria-label") === "Burndown: 5 of 10 points left" && !!$("svg.tburn polyline.real"), $("svg.tburn")?.outerHTML);
    {
      const b = TT.burnLeft(d3.sprints[0], TT.T.tasks.filter((t) => t.sprint === "s1"));
      check("the burndown has one value for each day up to today", JSON.stringify(b.left) === "[10,5,5]" && b.days.length === 14, JSON.stringify(b));
      // Local midnight, over the DST change of March 2026 (the checks run in America/New_York).
      const keep = TT.T.burn;
      TT.T.burn = [{ task: "x", at: at("2026-03-06", "09:00"), status: "todo" }, { task: "y", at: at("2026-03-06", "09:00"), status: "todo" },
        { task: "x", at: at("2026-03-08", "23:30"), status: "done" }, { task: "y", at: at("2026-03-09", "00:30"), status: "done" }];
      const d = TT.burnLeft({ start: "2026-03-06", end: "2026-03-10" }, [{ id: "x", points: 1 }, { id: "y", points: 2 }]);
      TT.T.burn = keep;
      check("the burndown splits days at local midnight, also over a DST change", JSON.stringify(d.days) === '["2026-03-06","2026-03-07","2026-03-08","2026-03-09","2026-03-10"]' && JSON.stringify(d.left) === "[3,3,2,0,0]", JSON.stringify(d));
    }

    // The filter.
    const filter = async (text) => { const f = $("#tfilter"); f.focus(); f.value = text; f.dispatchEvent(new Event("input", { bubbles: true })); await wait(30); };
    const cards = () => $$("#view-tasks .tboard [data-task]").map((x) => x.dataset.task).sort().join();
    await filter("#infra");
    check("a #tag filter shows only the tasks with the tag", cards() === "a1", cards());
    check("the filter keeps its focus while you type", document.activeElement?.id === "tfilter" && $("#tfilter").value === "#infra");
    await filter("prio:high");
    check("prio: filters by priority", cards() === "a3", cards());
    await filter("repo:lighth");
    check("repo: filters by repo", cards() === "a3", cards());
    await filter("needle");
    check("a word matches the notes too", cards() === "a3", cards());
    await filter("beta task");
    check("every word must match", cards() === "a2", cards());
    $("#tfilter").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await wait(30);
    check("Esc in the filter clears it", $("#tfilter").value === "" && cards() === "a1,a2,a3,a4" && document.activeElement?.id !== "tfilter", cards());
    docKey("/");
    await wait(20);
    check("/ focuses the filter", document.activeElement?.id === "tfilter");
    document.activeElement.blur();
    $('[data-task="a1"] .ttag').click();
    await wait(30);
    check("a click on a tag filters by it and opens no panel", $("#tfilter").value === "#infra" && cards() === "a1" && !$(".tpanel"), cards());
    await filter("");
    document.activeElement.blur();
    $('#tview [data-v="list"]').click();
    await wait(30);
    await filter("zzz");
    check("the filter applies to the list view too", $$("#view-tasks .trow").length === 0 && $(".tsec .tnone")?.textContent === "No task matches the filter.");
    await filter("");
    document.activeElement.blur();
    $('#tview [data-v="board"]').click();
    await wait(30);

    // PR merged.
    check("a merged PR link shows the PR merged hint", !!$('[data-task="a3"] [data-hint="done"]') && !$('[data-task="a4"] [data-hint="done"]'));
    const st = called("task_status").length;
    $('[data-task="a3"] [data-hint="done"]').click();
    await wait(30);
    check("PR merged → Done sets the task to Done", called("task_status").slice(-1)[0]?.[1].status === "done" && called("task_status").length === st + 1);
    window.__data.tasks = structuredClone(d3);
    window.__emit("tasks", structuredClone(d3));
    await wait(30);
    $('[data-task="a3"] [data-hint="hush-merged"]').click();
    await wait(30);
    window.__emit("pane", Object.assign(structuredClone(window.__data.panes.find((x) => x.id === "p2")), { lamp: "working" }));
    window.__emit("tasks", structuredClone(d3));
    await wait(40);
    check("Dismiss hides the PR merged hint, also after pane and task events", !$('[data-task="a3"] [data-hint="done"]'));

    // The panel: points, tags and links.
    $('[data-task="a2"]').click();
    await wait(60);
    check("the panel shows the points, the tags and the links", $("#tp-points")?.value === "3" && $("#tp-tags")?.value === "ci" && $$("#tp-linklist a").length === 1);
    check("the history names the new rows", /Points: 3.*Link added: https:\/\/example\.com\/doc.*Moved to the archive.*Restored/s.test([...$$("#tp-hist li")].reverse().map((x) => x.textContent).join("|")), $("#tp-hist")?.textContent);
    const edits = () => called("task_edit");
    const ne = edits().length;
    $("#tp-points").value = "8";
    $("#tp-points").dispatchEvent(new Event("change", { bubbles: true }));
    await wait(30);
    check("a points edit sends the points", edits().length === ne + 1 && edits().slice(-1)[0][1].fields.points === 8, JSON.stringify(edits().slice(-1)[0]));
    $("#tp-points").value = "120";
    $("#tp-points").dispatchEvent(new Event("change", { bubbles: true }));
    await wait(30);
    check("points out of range stay in the window", edits().length === ne + 1 && $("#tp-points").value === "8");
    $("#tp-tags").value = "#Infra, CI  docs";
    $("#tp-tags").dispatchEvent(new Event("change", { bubbles: true }));
    await wait(30);
    check("a tags edit sends lowercase words with no #", JSON.stringify(edits().slice(-1)[0][1].fields.tags) === '["infra","ci","docs"]', JSON.stringify(edits().slice(-1)[0][1].fields));
    {
      // An agent note arrives while you type a link: the next edit keeps the note.
      const d = structuredClone(window.__data.tasks);
      d.tasks.find((t) => t.id === "a2").notes = "**Note from p1:**\ntests pass";
      window.__data.tasks = d;
      $("#tp-link").focus();
      window.__emit("tasks", structuredClone(d));
      await wait(40);
      $("#tp-link").value = "https://example.com/n";
      $("#tp-link").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await wait(60);
      const f = edits().slice(-1)[0][1].fields;
      check("an edit while the panel stays keeps a note that arrived meanwhile", f.notes === "**Note from p1:**\ntests pass" && f.points === 8 && JSON.stringify(f.tags) === '["infra","ci","docs"]', JSON.stringify(f));
      $("#tp-linklist [data-unlinkurl='https://example.com/n']").click();
      await wait(60);
    }
    const ln = $("#tp-link");
    ln.focus();
    ln.value = "javascript:alert(1)";
    ln.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await wait(30);
    check("a link that is not http(s) is refused", edits().length === ne + 4 && $("#tp-link").value === "javascript:alert(1)");
    $("#tp-link").value = "https://example.com/new";
    $("#tp-link").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await wait(60);
    check("Enter in the link field adds the link", JSON.stringify(edits().slice(-1)[0][1].fields.links) === '["https://example.com/doc","https://example.com/new"]' && $("#tp-link").value === "" && $$("#tp-linklist a").length === 2,
      JSON.stringify(edits().slice(-1)[0][1].fields.links));
    document.activeElement.blur();
    $('#tp-linklist [data-unlinkurl="https://example.com/doc"]').click();
    await wait(60);
    check("× removes a link", JSON.stringify(edits().slice(-1)[0][1].fields.links) === '["https://example.com/new"]');
    const opens = called("open_url").length;
    $("#tp-linklist a").click();
    await wait(30);
    check("a link opens in the browser, not in the window", called("open_url").length === opens + 1 && called("open_url").slice(-1)[0][1].url === "https://example.com/new" && location.protocol === "file:");

    // A web link in a terminal opens in the browser, without the dot after it.
    const box = document.createElement("div");
    box.style.cssText = "position:absolute;left:-9999px;width:600px;height:100px";
    document.body.appendChild(box);
    const wt = new Terminal({ cols: 80, rows: 4 });
    wt.open(box);
    const prov = window.SB.webLinks(wt);
    await new Promise((r) => wt.write("See https://example.com/a?b=1. ok\r\n", r));
    let wl;
    prov.provideLinks(1, (x) => (wl = x));
    const wo = called("open_url").length;
    wl?.[0]?.activate();
    await wait(30);
    check("a web link in a terminal opens in the browser", wl?.length === 1 && wl[0].text === "https://example.com/a?b=1" && wl[0].range.start.x === 5 && called("open_url").length === wo + 1 && called("open_url").slice(-1)[0][1].url === "https://example.com/a?b=1", JSON.stringify(wl?.map((l) => [l.text, l.range])));
    wt.options.linkHandler.activate(null, "javascript:alert(1)");
    await wait(30);
    check("an OSC 8 link that is not http(s) does not open", called("open_url").length === wo + 1);
    wt.dispose();
    box.remove();

    // Review from a task: two linked panes, so you pick one.
    $('[data-act="review"]').click();
    await wait(30);
    check("Review with two linked panes asks which one", $$("[data-reviewpane]").length === 2);
    const rv = called("review_open_local").length;
    $('[data-reviewpane="p2"]').click();
    await wait(80);
    check("the pick opens a review of that pane's commits", called("review_open_local").length === rv + 1 && called("review_open_local").slice(-1)[0][1].pane === "p2");
    window.SB.setTab("tasks");
    await wait(30);
    // A PR link of a review open in Switchboard opens its tab.
    $('[data-task="a3"]').click();
    await wait(60);
    const urls = called("open_url").length;
    $("#tp-linklist a").click();
    await wait(30);
    check("a PR link of an open review opens the review tab", window.SB.S.tab === "r1" && called("open_url").length === urls, window.SB.S.tab);
    window.SB.setTab("tasks");
    await wait(30);
    $('[data-act="panel-close"]').click();
    await wait(30);

    // Shift+J and Shift+K move the focused task in its column.
    $('[data-task="a3"]').click();
    await wait(30);
    $('[data-act="panel-close"]').click();
    await wait(30);
    const moves = called("task_move").length;
    docKey("J");
    await wait(40);
    check("J with no Shift (Caps Lock) moves no task", called("task_move").length === moves);
    const shiftKey = (k) => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: k, shiftKey: true, bubbles: true }));
    shiftKey("J");
    await wait(40);
    const mv = called("task_move").slice(-1)[0]?.[1];
    check("Shift+J moves the task down one place", mv?.id === "a3" && mv.to.before === null && mv.to.status === null && mv.to.sprint === "s1", JSON.stringify(mv));
    check("the board shows the new order", $$('.tcol[data-status="todo"] [data-task]').map((x) => x.dataset.task).join() === "a4,a3");
    shiftKey("K");
    await wait(40);
    const mv2 = called("task_move").slice(-1)[0]?.[1];
    check("Shift+K moves it up again", mv2?.id === "a3" && mv2.to.before === "a4" && $$('.tcol[data-status="todo"] [data-task]').map((x) => x.dataset.task).join() === "a3,a4", JSON.stringify(mv2));

    // Copy as Markdown.
    const mdText = TT.sprintMarkdown(TT.T.sprints.find((s) => s.id === "s1"));
    check("Copy as Markdown groups the tasks by status, with points and links",
      /^## Sprint 1 — Plan\n/.test(mdText) && mdText.includes("1 of 4 tasks done · 5 of 15 points done") && /### Done \(1\)\n- Alpha infra task \(5 pts\)/.test(mdText)
      && /### In progress \(1\)\n- Beta ci task \(8 pts\)\n  - https:\/\/example\.com\/new/.test(mdText) && mdText.indexOf("### Done") < mdText.indexOf("### To do"), mdText);
    $('.thead [data-act="sprint-md"]').click();
    await wait(40);
    check("the Copy as Markdown button copies, or shows the text to copy", !$("#toast").hidden || $("#tb-text")?.value === mdText);
    if (!$("#tbox").hidden) $("#tbox [data-b='0']").click();
    await wait(20);

    // A planned sprint.
    check("the head offers Plan next sprint", [...$$('.thead [data-act="sprint-new"]')].some((b) => b.textContent === "Plan next sprint"));
    $('.thead [data-act="sprint-new"]').click();
    await wait(40);
    check("the plan dialog says when the sprint opens", $("#tbox h4")?.textContent === "Plan the next sprint" && $("#tbox").textContent.includes("It opens when you close Sprint 1") && $("#ts-start").value === dayOff(12), $("#ts-start")?.value);
    $("#ts-name").value = "Sprint 2";
    $("#tbox .btn.primary").click();
    await wait(60);
    check("Plan sprint makes a planned sprint", called("sprint_new").slice(-1)[0]?.[1].sprint.name === "Sprint 2" && window.__data.tasks.sprints.find((s) => s.name === "Sprint 2")?.state === "planned");
    check("with a planned sprint the head offers no Plan next sprint", ![...$$('.thead [data-act="sprint-new"]')].length);
    $('#tview [data-v="list"]').click();
    await wait(30);
    check("the list view shows the planned sprint after the open one", $$("#view-tasks .tsec .tsname").slice(0, 3).map((x) => x.textContent).join() === "Sprint 1,Sprint 2,Backlog" && !!$(".tsec .tplan"),
      $$("#view-tasks .tsec .tsname").map((x) => x.textContent).join());
    $('.thead [data-act="sprint-close"]').click();
    await wait(40);
    check("Close names the planned sprint and asks for no new one", $("#tbox").textContent.includes("Sprint 2 opens next.") && !$("#tc-next") && $("#tbox [data-place] option")?.textContent === "Sprint 2");
    $("#tbox .btn.primary").click();
    await wait(60);
    const cl = called("sprint_close").slice(-1)[0]?.[1];
    check("Close sends no new sprint when one is planned", cl?.next === null && cl.places.length === 3, JSON.stringify(cl));
    check("the planned sprint opens", $$("#view-tasks .tsec .tsname")[0]?.textContent === "Sprint 2" && !$(".tsec .tplan"));

    // The archive.
    const live = window.__data.tasks.tasks.find((t) => t.sprint === window.__data.tasks.sprints.find((s) => s.name === "Sprint 2").id);
    $(`.trow[data-task="${live.id}"]`).click();
    await wait(50);
    $('[data-act="delete"]').click();
    await wait(30);
    check("Delete says the task goes to the archive", $("#tbox").textContent.includes("to the archive") && $("#tbox").textContent.includes("30 days"));
    $("#tbox .btn.primary").click();
    await wait(60);
    check("Delete sends task_delete", called("task_delete").slice(-1)[0]?.[1].id === live.id && !$(`.trow[data-task="${live.id}"]`));
    $('#tview [data-v="archive"]').click();
    await wait(30);
    check("the Archive view lists the deleted tasks, newest first", $$("#view-tasks [data-arch]").map((x) => x.dataset.arch).join() === `${live.id},z1` && $$("#view-tasks [data-restore]").length === 2,
      $$("#view-tasks [data-arch]").map((x) => x.dataset.arch).join());
    check("the Archive view has no new-task button", !$('.thead [data-act="new"]'));
    $('[data-restore="z1"]').click();
    await wait(60);
    {
      // The keys do nothing on the Archive view, also with a task focused before.
      TT.T.focus = "a4";
      const n = called("task_status").length + called("task_start_plan").length;
      docKey("5");
      docKey("s");
      docKey("o");
      await wait(40);
      check("the status, start and new-task keys do nothing on the Archive view", called("task_status").length + called("task_start_plan").length === n && !TT.T.adding && $("#launcher").hidden);
    }
    check("Restore takes the task out of the archive", called("task_restore").slice(-1)[0]?.[1].id === "z1" && !$('[data-arch="z1"]') && window.__data.tasks.tasks.find((t) => t.id === "z1")?.sprint === null);
    $('#tview [data-v="board"]').click();
    await wait(30);
  }
    window.SB.setTab("board");
  }

  // Parts of the live pane (SPEC 28): nvim and the shell next to an agent.
  {
    const PT = window.SBParts;
    const leader = (k) => { key(" ", { ctrl: true }); key(k); };
    const text = (t) => { const b = t.buffer.active; let s = ""; for (let i = 0; i < b.length; i++) s += b.getLine(i).translateToString(true) + "\n"; return s; };
    if (window.SB.S.live) window.SB.collapse();
    await window.SB.expand("p1");
    await wait(60);
    check("a lone agent shows no part headers", !$("#lparts").classList.contains("split") && $("#pnvim").hidden && $("#pterm").hidden);
    leader("e");
    await wait(150);
    check("Leader e opens nvim in the agent's worktree, next to it", called("nvim_open").at(-1)?.[1].tree === "/c/lighthouse" && called("pane_attach").at(-1)?.[1].id === "pn1" && !$("#pnvim").hidden && !$("#pagent").hidden && $("#lparts").classList.contains("split"));
    check("the hub gets the size of the nvim terminal", [...called("pane_attach"), ...called("part_resize")].filter((c) => c[1].id === "pn1").length && [...window.__calls].reverse().find((c) => (c[0] === "pane_attach" || c[0] === "part_resize") && c[1].id === "pn1")?.[1].cols === PT.T.nvim.term.cols && PT.T.nvim.term.cols > 10, JSON.stringify(called("pane_attach").at(-1)?.[1]) + " " + PT.T.nvim.term.cols);
    check("nvim draws its screen in its own terminal", text(PT.T.nvim.term).includes("part pn1") && !screen().includes("part pn1"));
    check("the nvim of an agent has no tile", !$('#board .pane[data-id="pn1"]') && !!$('#board .pane[data-id="p3"]'));
    check("the agent tile shows a running nvim chip", $('.pane[data-id="p1"] [data-part="nvim"]')?.classList.contains("on") && !!$('.pane[data-id="p1"] [data-part="nvim"] .cdot'), $('.pane[data-id="p1"] .pfoot')?.innerHTML);
    check("the live title shows nvim pressed", $('#livetitle [data-ptoggle="nvim"]')?.getAttribute("aria-pressed") === "true" && $('#livetitle [data-ptoggle="term"]')?.getAttribute("aria-pressed") === "false");
    check("the nvim header has the keys", $("#pnvim .parthead").classList.contains("on") && !$("#pagent .parthead").classList.contains("on"));
    check("a part header is slim: its name, and zoom only on the part with the keys", Math.round($("#pnvim .parthead").getBoundingClientRect().height) === 24 && !$("#pnvim .parthead [data-stop], #pnvim .parthead [data-hide]")
      && getComputedStyle($("#pnvim .parthead [data-zoom]")).display !== "none" && getComputedStyle($("#pagent .parthead [data-zoom]")).display === "none");
    leader("s");
    await wait(150);
    check("Leader s opens the shell under the agent", called("shell_open").at(-1)?.[1].tree === "/c/lighthouse" && !$("#pterm").hidden && !$("#pnvim").hidden && $("#pterm").parentElement === $("#lleft"));
    window.__emit("pane_output", { pane: "ps1", data: btoa("shell-bytes-1") });
    window.__emit("pane_output", { pane: "pn1", data: btoa("nvim-bytes-1") });
    await wait(90);
    check("output goes to the terminal of its part", text(PT.T.term.term).includes("shell-bytes-1") && text(PT.T.nvim.term).includes("nvim-bytes-1") && !screen().includes("shell-bytes-1"));
    {
      // Keys in a part go to its pane.
      const n = called("pane_input").length;
      PT.T.term.term.input("ls");
      await wait(90);
      check("keys in the shell part go to the shell pane", called("pane_input").slice(n).some((c) => c[1].id === "ps1" && c[1].data === "ls"));
    }
    {
      // A narrow window has no zoom to change.
      const w = Object.getOwnPropertyDescriptor(window, "innerWidth");
      Object.defineProperty(window, "innerWidth", { value: 900, configurable: true });
      const before = PT.P.zoom;
      const r = PT.zoom("nvim");
      Object.defineProperty(window, "innerWidth", w || { value: 1600, configurable: true });
      check("Leader z does nothing in a narrow window", r === false && PT.P.zoom === before);
    }
    leader("z");
    await wait(60);
    check("Leader z zooms the part with the keys", PT.P.zoom === "term" && $("#pagent").hidden && $("#pnvim").hidden && !$("#pterm").hidden);
    leader("x");
    await wait(60);
    check("Leader x takes the zoom back first", PT.P.zoom === null && window.SB.S.live === "p1" && !$("#pagent").hidden && !$("#pnvim").hidden);
    leader("l");
    await wait(30);
    check("Leader l moves the keys to nvim", PT.P.focus === "nvim");
    leader("h");
    await wait(30);
    check("Leader h moves the keys back left", PT.P.focus === "term");
    leader("o");
    await wait(30);
    check("Leader o goes to the next part", PT.P.focus === "nvim");
    window.SBInsp.open();
    check("the inspector of the live agent has its parts: show or hide, the sizes, stop", ["hide-nvim", "hide-term", "reset"].every((a) => !!$(`#insp .iacts [data-iact="${a}"]`)) && !!$('#insp .idanger [data-iact="stop-nvim"]') && !!$('#insp .idanger [data-iact="stop-term"]'),
      $$("#insp [data-iact]").map((b) => b.dataset.iact).join());
    $('#insp [data-iact="hide-nvim"]').click();
    await wait(60);
    check("Hide nvim hides it and it keeps running", $("#pnvim").hidden && called("pane_detach").at(-1)?.[1].id === "pn1" && !called("pane_close").some((c) => c[1].id === "pn1"));
    check("the Board tooltip counts the hidden parts", $('#tabs [data-tab="board"]').title.includes("1 part runs hidden"), $('#tabs [data-tab="board"]').title);
    window.SB.collapse();
    await wait(90);
    check("a collapse hides the parts", $("#pterm").hidden && !$("#lparts").classList.contains("split") && PT.T.term.id === null);
    {
      const n = called("pane_attach").length;
      await window.SB.expand("p1");
      await wait(120);
      const again = called("pane_attach").slice(n).map((c) => c[1].id);
      check("the next open shows the parts of the last time", again.join() === "ps1" && !$("#pterm").hidden && $("#pnvim").hidden, again.join());
    }
    $('#livetitle [data-ptoggle="nvim"]').click();
    await wait(150);
    check("the nvim switch in the title shows nvim", !$("#pnvim").hidden && PT.T.nvim.id === "pn1");
    window.__emit("pane", Object.assign(structuredClone(window.__data.panes.find((x) => x.id === "pn1")), { modified: true }));
    await wait(90);
    check("a buffer that is not saved shows [+] on the chip and in the header", /\[\+\]/.test($('.pane[data-id="p1"] [data-part="nvim"]')?.textContent || "") && $("#pnvim .parthead .pmod")?.textContent === "[+]");
    window.SBInsp.refresh();
    await wait(60);
    $('#insp [data-iact="stop-nvim"]').click();
    await wait(80);
    check("Stop asks first when a buffer is not saved", !!$('#insp .ialert [data-iact="stopyes-nvim"]') && !called("pane_close").some((c) => c[1].id === "pn1"));
    $('#insp [data-iact="stopyes-nvim"]').click();
    await wait(90);
    check("Stop anyway closes nvim", called("pane_close").some((c) => c[1].id === "pn1") && $("#pnvim").hidden);
    window.__emit("nvim_reloaded", "/c/lighthouse");
    window.__emit("pane", Object.assign(structuredClone(window.__data.panes.find((x) => x.id === "ps1")), { busy: true }));
    await wait(90);
    check("a busy shell shows ▸ on the chip", /term ▸/.test($('.pane[data-id="p1"] [data-part="term"]')?.textContent || ""), $('.pane[data-id="p1"] .pfoot')?.innerHTML);
    window.__emit("pane", Object.assign(structuredClone(window.__data.panes.find((x) => x.id === "ps1")), { busy: false }));
    await wait(90);
    check("an ended command shows ✓ done for a short time", /term ✓ done/.test($('.pane[data-id="p1"] [data-part="term"]')?.textContent || ""));
    window.SBInsp.close();
    // Without an agent, the shell gets its tile back.
    window.SB.collapse();
    window.__data.panes = window.__data.panes.filter((x) => x.id !== "pn1");
    const p1 = window.__data.panes.find((x) => x.id === "p1");
    window.__emit("panes", window.__data.panes.filter((x) => x.id !== "p1"));
    await wait(90);
    check("a shell with no agent in its worktree has its own tile", !!$('#board .pane[data-id="ps1"]'));
    {
      // An ended agent gives its shell the tile back.
      window.__emit("panes", window.__data.panes.map((x) => x.id === "p1" ? Object.assign(structuredClone(x), { lamp: "ended" }) : x));
      await wait(90);
      check("an ended agent gives its shell its tile back", !!$('#board .pane[data-id="ps1"]') && !!$('#board .pane[data-id="p1"]'));
    }
    window.__data.panes = window.__data.panes.filter((x) => x.id !== "ps1");
    window.__emit("panes", window.__data.panes);
    await wait(90);
    check("the agent is back", !!$('#board .pane[data-id="p1"]') && !!p1);
  }

  // Two expands of one pane: only the newest answer draws, also when the older
  // one comes last (models/windows.qnt, W6).
  {
    let n = 0;
    window.__expandHook = () => {
      n += 1;
      return n === 1 ? wait(250).then(() => btoa("\x1b[H\x1b[2Jold screen")) : btoa("\x1b[H\x1b[2Jnew screen");
    };
    window.SB.collapse();
    await wait(50);
    window.SB.expand("p1");
    await wait(20);
    window.SB.expand("p1");
    await wait(400);
    window.__expandHook = null;
    check("an older expand answer never draws over the newer one", screen().includes("new screen") && !screen().includes("old screen"), screen().slice(0, 80));
    window.SB.collapse();
    await wait(50);
  }

  // The link to a remote hub (SPEC 29).
  {
    window.SB.setTab("board");
    await window.SB.expand("p1");
    await wait(60);
    window.__emit("link", { up: false, host: "box", why: "ssh: connect to host box port 22: Connection timed out", taken: false });
    await wait(30);
    check("a lost link shows a banner with the host and the reason", !$("#link").hidden && $("#linktext").textContent.includes("box") && $("#linktext").textContent.includes("timed out") && $("#linkgo").textContent === "Reconnect");
    check("the top bar names the host, marked down", !$("#hostsw").hidden && $("#host").textContent === "box" && $("#host").classList.contains("down"));
    check("with no server in this computer's config, no machine rows", $("#linklocal").hidden && $("#machines").hidden);
    window.__emit("link", { up: false, host: "box", why: "the hub on the server stopped", taken: false, retry: true });
    await wait(30);
    check("a lost link says it reconnects on its own (SPEC 29.12)", $("#linktext").textContent.includes("Reconnecting on its own") && $("#linkgo").textContent === "Reconnect");
    $("#linkx").click();
    await wait(10);
    window.__emit("link", { up: false, host: "box", why: "no answer from the server in 20 s", taken: false, retry: true });
    await wait(30);
    check("Hide puts the banner away for this outage, and the host stays marked down", $("#link").hidden && $("#host").classList.contains("down"));
    window.__emit("link", { up: true, host: "box" });
    await wait(30);
    window.__emit("link", { up: false, host: "box", why: "the hub on the server stopped", taken: false, retry: true });
    await wait(30);
    check("the next outage shows the banner again", !$("#link").hidden);
    {
      // Restart (SPEC 29.12): the hub on the server, or this app.
      $("#host").click();
      await wait(10);
      const r = $$("#hostmenu [data-restart]");
      check("the host menu offers a restart of the hub and of this app", !$("#hostmenu").hidden && r.length === 2 && r[0].textContent === "Restart the hub on box" && r[1].textContent === "Restart this app");
      r[0].click();
      await wait(30);
      const a = called("app_restart").at(-1)?.[1];
      check("Restart the hub asks the app to restart the server's hub", a?.hub === true && $("#hostmenu").hidden && $("#toast").textContent.includes("links back on its own"), JSON.stringify(a));
      $("#host").click();
      $$("#hostmenu [data-restart]")[1].click();
      await wait(30);
      check("Restart this app restarts the app", called("app_restart").at(-1)?.[1].hub === false);
    }
    check("the banner keeps the board in its place", $("#view-board").getBoundingClientRect().top >= $("#link").getBoundingClientRect().bottom - 1);
    {
      // A command while the link is down: the banner says it, no toast.
      $("#toast").hidden = true;
      window.__failNext = "the link to the server is down";
      await window.SB.call("pane_seen", { id: "p1" }).catch(() => {});
      check("no toast while the link is down", $("#toast").hidden);
    }
    window.__linkFail = "ssh: Could not resolve hostname box";
    $("#linkgo").click();
    await wait(60);
    check("a failed reconnect says why", !$("#link").hidden && $("#linktext").textContent.includes("Could not resolve") && called("link_reconnect").length === 1);
    window.__linkFail = null;
    const stubToday = { job: "Everything", jobs: [], sections: [], done: [], later: [], hidden: [], notes: [], loaded: true };
    window.SBToday.D.v = structuredClone(stubToday);
    window.__today = stubToday;
    const todayCalls = called("today").length;
    const n = { settings: called("settings").length, panes: called("panes").length, reviews: called("reviews").length, tasks: called("tasks").length, expand: called("pane_expand").length };
    $("#linkgo").click();
    await wait(30);
    window.__emit("link", { up: true, host: "box" });
    await wait(200);
    check("a reconnect hides the banner", $("#link").hidden && !$("#host").classList.contains("down"));
    check("a reconnect loads everything again", called("settings").length > n.settings && called("panes").length > n.panes && called("reviews").length > n.reviews && called("tasks").length > n.tasks,
      JSON.stringify(n) + " " + called("panes").length);
    check("a reconnect opens the live pane again", called("pane_expand").length > n.expand && window.SB.S.live === "p1");
    check("a reconnect asks for Today again, so it never stays on refreshing", called("today").length > todayCalls);
    window.SBToday.D.v = null;
    window.__today = undefined;
    window.__emit("link", { up: false, host: "box", why: "another window took over", taken: true });
    await wait(30);
    check("a takeover says so and offers to take it back", $("#linktext").textContent.includes("took over") && $("#linkgo").textContent === "Take it back");
    {
      // An error from while the link was down is old: the review tries its Claude pane again.
      const real = window.SBReview.linkUp;
      let n = 0;
      window.SBReview.linkUp = () => { n++; real(); };
      window.__emit("link", { up: true, host: "box" });
      await wait(200);
      window.SBReview.linkUp = real;
      check("a link that comes back tells the review to try its Claude pane again", n === 1, n);
    }
    window.SB.collapse();
    {
      // Both machines at once (SPEC 29.13): a click on a machine shows it, with no restart.
      Object.assign(window.SB.LINK, { both: true, here: "mac" });
      window.__emit("link", { up: false, host: "box", why: "ssh: Host key verification failed.", taken: false });
      await wait(30);
      const rows = () => $$("#machines .machine");
      check("the machines show under Board, the server shown and marked down", !$("#machines").hidden && !$("#mtoggle").hidden && $("#machines").closest(".boardgrp")?.querySelector('[data-tab="board"]') && rows().length === 2
        && rows()[0].textContent.includes("mac") && rows()[1].textContent.includes("box") && rows()[1].getAttribute("aria-pressed") === "true" && rows()[1].classList.contains("down"), $("#machines").innerHTML);
      $("#mtoggle").click();
      check("the caret folds the machines", $("#machines").hidden && $("#mtoggle").getAttribute("aria-expanded") === "false");
      $("#mtoggle").click();
      check("and unfolds them", !$("#machines").hidden && $("#mtoggle").getAttribute("aria-expanded") === "true");
      check("a lost link offers this computer", !$("#linklocal").hidden);
      const restarts = called("app_restart").length;
      const waits = (list) => list.filter((p) => p.unseen && ["needs", "limit", "error", "turn"].includes(p.lamp)).length;
      const there = waits(window.SB.S.panes);
      $("#linklocal").click();
      await wait(100);
      let m = called("machine_show");
      check("Use this computer shows this computer's agents, with no restart", m.length === 1 && m[0][1].remote === false && called("app_restart").length === restarts && !window.SB.LINK.remote, JSON.stringify(m));
      check("the banner goes, and the board loads this computer's panes", $("#link").hidden && rows()[0].getAttribute("aria-pressed") === "true" && called("panes").length > 0);
      check("the server's row counts the agents that wait on you there", there > 0 && rows()[1].querySelector(".mn")?.textContent === String(there), $("#machines").innerHTML);
      window.__emit("other_pane", { ...structuredClone(window.__data.panes[0]), id: "px1", title: "from the news", lamp: "turn", unseen: true });
      await wait(20);
      check("the other machine's panes update its count", rows()[1].querySelector(".mn")?.textContent === String(there + 1));
      rows()[0].click();
      await wait(10);
      check("a click on the machine shown goes to the Board", window.SB.S.tab === "board" && called("machine_show").length === 1);
      window.__boxUp = true;
      rows()[1].click();
      await wait(100);
      m = called("machine_show");
      check("a click on the server shows it again", m.length === 2 && m[1][1].remote === true && window.SB.LINK.remote && rows()[1].getAttribute("aria-pressed") === "true" && $("#link").hidden);
      check("the news of the server from before the switch is on its board", window.SB.S.panes.some((p) => p.id === "px1") && !!$('#board .pane[data-id="px1"]'));
      {
        // A switch loads nothing: the window has both machines (SPEC 29.13).
        const LOADS = ["settings", "connections", "panes", "reviews", "tasks", "machine_other"];
        const since = (n) => window.__calls.slice(n).map((c) => c[0]);
        const mac = window.SB.S.reviews;
        await window.SB.expand("p1");
        await wait(60);
        window.__emit("pane_output", { pane: "p1", data: btoa("\r\nlast words here") });
        await wait(120);
        let n = window.__calls.length;
        rows()[0].click();
        await wait(60);
        check("a switch loads nothing from the machine left or the machine shown", !since(n).some((c) => LOADS.includes(c)) && !window.SB.LINK.remote, since(n).join());
        check("the collapse of the old machine's pane goes out before the switch", since(n).indexOf("pane_collapse") >= 0 && since(n).indexOf("pane_collapse") < since(n).indexOf("machine_show"), since(n).join());
        const rv = [...mac.values()][0];
        window.__emit("other_review", { ...structuredClone(rv), id: "rNews", title: "came while away" });
        window.__emit("other_review_closed", "nope");
        window.__emit("other_tasks", { sprints: [], tasks: [{ id: "tn", title: "task while away", status: "todo", rank: 1, notes: "", sprint: null }] });
        // An answer of the old machine that comes after the switch is dropped.
        let free;
        window.__hold = { panes: () => new Promise((r) => (free = r)) };
        const late = window.SB.refreshPanes();
        await wait(10);
        const real = window.__data.panes;
        window.__data.panes = [];
        // The server is far: its screen takes a while. The last picture shows meanwhile.
        window.__hold.pane_expand = () => wait(150);
        n = window.__calls.length;
        rows()[1].click();
        await wait(60);
        check("the switch back shows the board at once", !since(n).some((c) => LOADS.includes(c)) && !!$('#board .pane[data-id="px1"]'), since(n).join());
        check("a review and a task that came while away are there", window.SB.S.reviews.has("rNews") && window.SBTasks.kept().tasks.some((t) => t.id === "tn"));
        check("the pane you had open opens again", window.SB.S.live === "p1" && !$("#live").hidden, window.SB.S.live);
        check("its last picture shows while its screen is on the way", !!$("#term .frame"));
        free();
        await late;
        check("a late answer of the other machine changes nothing", window.SB.S.panes.some((p) => p.id === "px1"));
        await wait(400);
        check("the real screen takes the place of the picture", !$("#term .frame"));
        window.__hold = null;
        window.__data.panes = real;
        window.SB.collapse();
      }
      window.__other = null;
      window.__emit("link", { up: true, host: "box" });
      await wait(200);
      await window.SB.refreshPanes();
      await window.SB.refreshReviews();
      await window.SBTasks.refresh();
    }
    {
      // Handover (SPEC 38): an agent on the server continues on this computer.
      await window.SB.expand("p1");
      await wait(60);
      check("a server agent's live title offers Continue here", !!$("#livetitle [data-handover]"));
      const hand = () => !$("#handover").hidden;
      // The dialog shows its progress while the server and the fetch work.
      let go = null;
      window.__handHook = (cmd) => cmd === "handover_check" ? new Promise((ok) => (go = ok)) : null;
      $("#livetitle [data-handover]").click();
      for (let i = 0; i < 20 && !go; i++) await wait(10);
      check("Continue here opens the dialog and shows its progress", hand() && $("#htitle").textContent.includes("on this computer") && $$("#handover .hsteps li").length === 2
        && $("#handover .hs-done").textContent.includes("Snapshot") && $("#handover .hs-now").textContent.includes("Fetch") && $("#hgo").disabled, $("#handover .hbody").innerHTML);
      go();
      window.__handHook = null;
      await wait(40);
      const body = () => $("#handover .hbody").textContent;
      check("then it shows what comes along and where it lands", body().includes("What comes along") && body().includes("3 files") && body().includes("c1c1c1c") && body().includes("300 KB")
        && body().includes("~/code/lighthouse-feat-2") && body().includes("feat-2") && body().includes("commits that the server does not have") && !$("#hgo").disabled && $("#hstop").checked, body());
      $('#handover [data-h="files"]').click();
      await wait(10);
      check("the changed files show on a click, with their state", $$("#handover .hfiles li").length === 3 && $("#handover .hst-D")?.parentElement.textContent.includes("gone.rs"));
      // Continue: the worktree, the stop on the server, then the switch, in that order.
      const n0 = window.__calls.length;
      $("#hgo").click();
      await wait(60);
      const after = window.__calls.slice(n0).map((c) => c[0]).filter((c) => ["handover_in", "pane_close", "machine_show"].includes(c));
      check("Continue here makes the worktree, stops the agent there, then shows this computer", JSON.stringify(after) === '["handover_in","pane_close","machine_show"]'
        && called("handover_in").at(-1)[1].plan.snap === "5a5a5a5a5a5a" && called("pane_close").at(-1)[1].id === "p1" && called("machine_show").at(-1)[1].remote === false, JSON.stringify(after));
      check("then the dialog closes and the window shows this computer, with no restart", !hand() && !window.SB.LINK.remote);
      // Back to the server for the next case.
      await window.SB.showMachine(true);
      await wait(60);
      window.SBHandover.open("p1");
      await wait(60);
      $("#hstop").click();
      const n1 = window.__calls.length;
      $("#hgo").click();
      await wait(60);
      const after2 = window.__calls.slice(n1).map((c) => c[0]).filter((c) => ["handover_in", "pane_close", "machine_show"].includes(c));
      check("with Stop off, the agent on the server keeps running", JSON.stringify(after2) === '["handover_in","machine_show"]', JSON.stringify(after2));
      await window.SB.showMachine(true);
      await wait(60);
      // A failure says why, and offers Try again; Escape closes.
      window.__handFail = "No clone of git@github.com:sigp/lighthouse.git on this computer. Clone it into a scan folder, then try again.";
      window.SBHandover.open("p1");
      await wait(60);
      check("a failure shows the step and the reason, with Try again", $("#handover .hs-fail")?.textContent.includes("Fetch") && $("#handover .herr").textContent.includes("No clone") && $("#hgo").textContent === "Try again" && !$("#hgo").disabled);
      window.__handFail = null;
      $("#hgo").click();
      await wait(60);
      check("Try again starts over", body().includes("What comes along"));
      $("#handover").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      check("Escape closes the dialog", !hand());
      window.SB.collapse();
      await wait(30);
      check("an nvim pane has no handover", !window.SBHandover.can(window.SB.paneById("p3")));
    }
    Object.assign(window.SB.LINK, { remote: false, up: true, switch: null });
    $("#hostsw").hidden = true;
    {
      // On this computer: no handover from here, and an arrived agent opens with a note.
      window.SBHandover.open("p1");
      await wait(20);
      check("on a hub here, Leader m only says why", $("#handover").hidden && $("#toast").textContent.includes("from the server"));
      window.__arrive = { pane: window.SB.paneById("p2"), from: "box", branch: "feat-2", changes: 3, resumed: true };
      await window.SBHandover.arrive();
      await wait(60);
      check("an agent that arrived opens, with a note on what came along", window.SB.S.live === "p2" && $("#toast").textContent.includes("Continued from box: branch feat-2, 3 changed files, the conversation."), $("#toast").textContent);
      window.SB.collapse();
      await wait(30);
    }
    {
      // Messages between agents (SPEC 40): the inspector lists them, and a new one shows a note.
      const t0 = Math.floor(Date.now() / 1000);
      window.__mail = { address: "p1@box", here: true, on: true, messages: [
        { id: 2, at: t0 - 120, from: "p1@box", label: "", to: "p4@mac", text: "Tests pass here.", state: "new" },
        { id: 1, at: t0 - 600, from: "p4@mac", label: "lighthouse · feat", to: "p1@box", text: "Run the tests <b>please</b>", state: "handed" },
      ] };
      // A list loaded before is old now: an event clears it, as the hub sends one for each change.
      window.__emit("mail", { id: 9, at: 0, from: "a@b", label: "", to: "c@d", text: "x", state: "handed" });
      $('.pane[data-id="p1"]').focus();
      window.SBInsp.open();
      await wait(80);
      const mails = () => $$("#insp .imail li");
      check("the inspector lists an agent's messages, in and out, with waiting ones marked", mails().length === 2 && mails()[0].textContent.includes("→ to p4@mac") && mails()[0].textContent.includes("waiting")
        && mails()[1].textContent.includes("← from p4@mac") && mails()[1].textContent.includes("<b>please</b>") && !$("#insp .imail b"), $("#insp .iextra").innerHTML);
      window.__mail.messages[0].state = "handed";
      const n = called("mail_list").length;
      window.__emit("mail", { id: 3, at: 0, from: "p4@mac", label: "", to: "p1@box", text: "One more thing\nsecond line", state: "new" });
      await wait(80);
      check("a new message shows a note and reloads the list", $("#toast").textContent === "✉ p4@mac → p1@box: One more thing" && called("mail_list").length > n && !$("#insp .imail .mst"), $("#toast").textContent);
      window.__mail = { address: "p1@mac", here: false, on: true, messages: [] };
      window.__emit("mail", { id: 4, at: 0, from: "a@b", label: "", to: "c@d", text: "x", state: "handed" });
      // Wait for the reload, not a fixed time: on a busy machine it takes longer than 80 ms.
      const onServer = () => $("#insp .iextra")?.textContent.includes("mailbox is on the server");
      for (let k = 0; k < 40 && !onServer(); k++) await wait(50);
      check("on a computer whose mailbox is on the server, the inspector says so", onServer(), $("#insp .iextra")?.textContent);
      window.__mail = null;
      window.SBInsp.close();
    }
  }

  {
    // Settings (SPEC 14.1): the lists, a bad site, and a save that works at once.
    $("#gear").click();
    await wait(100);
    const rows = (k) => $$(`#sbody input[data-list="${k}"]`).map((i) => i.value);
    check("the gear opens Settings with the saved lists", !$("#settings").hidden && rows("scan").join() === "~/code,~/gone" && rows("web_domains").join() === "github.com" && !$("#swebsearch").checked, JSON.stringify({ scan: rows("scan"), web: rows("web_domains") }));
    check("a folder that does not exist says so", $$("#sbody .miss").length === 1 && $$("#sbody .srow")[1].textContent.includes("not found"));
    $('#sbody [data-add="scan"]').click();
    const fresh = $$('#sbody input[data-list="scan"]').at(-1);
    check("Add puts an empty row and focuses it", rows("scan").length === 3 && document.activeElement === fresh);
    fresh.value = "~/notes";
    fresh.dispatchEvent(new Event("input", { bubbles: true }));
    $('#sbody [data-del="scan"][data-i="1"]').click();
    const web = $('#sbody input[data-list="web_domains"]');
    web.value = "https://github.com/x";
    web.dispatchEvent(new Event("input", { bubbles: true }));
    $("#ssave").click();
    await wait(100);
    check("a bad site is refused and Settings stays open", !$("#settings").hidden && $("#serr").textContent.includes("not a host name"), $("#serr").textContent);
    web.value = "github.com";
    web.dispatchEvent(new Event("input", { bubbles: true }));
    $("#swebsearch").click();
    $("#ssave").click();
    await wait(100);
    const sent = called("settings_save").at(-1)?.[1].set;
    check("Save sends the lists and closes", $("#settings").hidden && JSON.stringify(sent?.scan) === JSON.stringify(["~/code", "~/notes"]) && sent?.web_search === true, JSON.stringify(sent));
    check("the leader of this computer stays after a save", window.SB.S.settings.leader === "ctrl+space" && window.SB.S.settings.web_search === true, JSON.stringify(window.SB.S.settings));
    $("#gear").click();
    await wait(100);
    $("#settings").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    check("Escape closes Settings", $("#settings").hidden);
  }
  {
    // Settings, the sandbox part (SPEC 31): the mode, the lists, the Linux warning.
    $("#gear").click();
    await wait(100);
    const rows = (k) => $$(`#sbody input[data-list="${k}"]`).map((i) => i.value);
    check("Settings shows the sandbox mode and its lists", $("#ssandbox")?.value === "review" && rows("sandbox_domains").join() === "github.com,*.githubusercontent.com" && rows("sandbox_unsandboxed").join() === "gh *" && !!$('#sbody [data-add="sandbox_write"]'),
      JSON.stringify({ mode: $("#ssandbox")?.value, d: rows("sandbox_domains") }));
    check("a missing sandbox tool shows a warning", $("#ssandboxwarn")?.textContent.includes("socat"));
    const mode = (v) => { $("#ssandbox").value = v; $("#ssandbox").dispatchEvent(new Event("change", { bubbles: true })); };
    mode("off");
    check("Off hides the sandbox lists and the warning", !$('#sbody [data-add="sandbox_domains"]') && !$("#ssandboxwarn") && $("#ssandbox").value === "off");
    mode("all");
    $('#sbody [data-add="sandbox_write"]').click();
    const dir = $$('#sbody input[data-list="sandbox_write"]').at(-1);
    dir.value = "build";
    dir.dispatchEvent(new Event("input", { bubbles: true }));
    $("#ssave").click();
    await wait(100);
    check("a folder that is not a full path is refused", !$("#settings").hidden && $("#serr").textContent.includes("not a full path"), $("#serr").textContent);
    dir.value = "~/.cache/build";
    dir.dispatchEvent(new Event("input", { bubbles: true }));
    $("#ssave").click();
    await wait(100);
    const sent = called("settings_save").at(-1)?.[1].set;
    check("Save sends the sandbox table", $("#settings").hidden && sent?.sandbox?.mode === "all" && JSON.stringify(sent.sandbox.write) === JSON.stringify(["~/.cache/build"]) && JSON.stringify(sent.sandbox.unsandboxed) === JSON.stringify(["gh *"]) && !("sandbox_mode" in sent),
      JSON.stringify(sent));
    // Back to the first state, for the checks after this one.
    window.__data.settings.sandbox = { mode: "review", domains: ["github.com", "*.githubusercontent.com"], write: [], unsandboxed: ["gh *"] };
  }
  {
    // A repo made while the app runs shows after the window gets the focus back.
    const was = window.__data.repos;
    window.__data.repos = [...was, { name: "fresh", path: "/c/fresh", branch: "main", dirty: false, worktrees: [], last_used: 0, rust: false }];
    window.dispatchEvent(new Event("focus"));
    await wait(100);
    check("the focus loads the repo list again", window.SB.S.repos.some((r) => r.path === "/c/fresh"), window.SB.S.repos.map((r) => r.path).join());
    window.__data.repos = was;
  }
  {
    // The Work environment tab (SPEC 30): nvim on the left, Claude top right, the
    // terminal under it, in the repo you pick. It never shares an agent with the board.
    const S = window.SB.S;
    const repo = S.repos[0].path;
    const base = window.__data.panes[0];
    // A board agent in the repo, live on the board, with a layout of its own.
    window.__data.panes.push({ ...base, id: "pb1", kind: "claude", tree: repo, title: null, lamp: "turn" });
    window.__emit("panes", window.__data.panes);
    await wait(100);
    const layoutKey = `sb.parts.${repo}`;
    const boardLayout = JSON.stringify({ nvim: false, term: false });
    try { localStorage.setItem(layoutKey, boardLayout); } catch (_) { /* no storage */ }
    window.SB.setTab("board");
    await window.SB.expand("pb1");
    await wait(100);
    $('#tabs [data-tab="work"]').click();
    await wait(150);
    check("the Work environment tab shows a repo picker", !$("#view-work").hidden && $("#view-board").hidden && $$("#wrepo option").length === S.repos.length + 1, $("#wbar").innerHTML);
    const sel = $("#wrepo");
    sel.value = repo;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    await wait(100);
    const n = called("pane_open").length;
    check("an agent of the board is not taken: the tab offers Start Claude", $("#wgo")?.textContent === "Start Claude" && called("pane_open").length === n, $("#wbar").innerHTML);
    $("#wgo").click();
    const req = called("pane_open").at(-1)?.[1].req;
    check("Start Claude opens the tab's own Claude in the repo's main checkout", called("pane_open").length === n + 1 && req?.repo === repo && req?.place === "main" && req?.run === "claude" && req?.title === window.SB.WORK_TITLE, JSON.stringify(req));
    // The hub's answer: the new pane is in the list.
    window.__data.panes.push({ ...base, id: "p9", kind: "claude", tree: repo, title: window.SB.WORK_TITLE, lamp: "turn" });
    window.__emit("panes", window.__data.panes);
    for (let i = 0; i < 30 && !(S.live === "p9" && window.SBParts.P.shown.term); i++) await wait(50);
    await wait(150);
    const box = (id) => $(id).getBoundingClientRect();
    const [nv, ag, tm, lp] = ["#pnvim", "#pagent", "#pterm", "#lparts"].map(box);
    check("the tab's agent shows, with nvim and the terminal", $("#live").parentElement === $("#whost") && $("#live").classList.contains("work") && S.live === "p9" && S.termHost === "work" && !$("#pnvim").hidden && !$("#pterm").hidden && !$("#pagent").hidden,
      JSON.stringify({ live: S.live, host: S.termHost, parent: $("#live").parentElement?.id, shown: window.SBParts.P.shown }));
    check("nvim takes the left half", nv.right <= ag.left + 1 && Math.abs(nv.width - lp.width / 2) < lp.width * 0.08, JSON.stringify({ nv, lp }));
    check("Claude is top right and the terminal under it", tm.top >= ag.bottom - 1 && Math.abs(tm.left - ag.left) < 2 && ag.left > lp.left + lp.width / 3, JSON.stringify({ ag, tm }));
    check("the Work header: the repo picker is the title, then the checkout and branch, and the agent's state", getComputedStyle($("#wrepo")).fontSize === "20px" && $("#wmeta").textContent === "main checkout · unstable" && $("#wstate").textContent === "Claude: Your turn" && $("#wbar").getBoundingClientRect().height === 52 && $("#wgo").hidden,
      $("#wbar").textContent);
    check("the Work tab has no live title: the header has the state", getComputedStyle($("#livetitle")).display === "none");
    {
      // With no title, the parts still fill the pane down to its foot.
      const lv = box("#live");
      check("the Work parts fill the live pane", Math.abs(lp.bottom - (lv.bottom - 1)) < 3 && Math.abs(lp.top - (lv.top + 1)) < 3, JSON.stringify({ lp, lv }));
    }
    {
      // The inspector of the work tab: closed at first, its own memory, the parts.
      check("the work inspector starts closed", $("#insp").hidden && !$("#itoggle").hidden);
      window.SBInsp.toggle();
      const wkey = `sb.parts.work.${repo}`;
      check("the work inspector has the facts, Hide nvim, Hide the terminal and Reset the sizes", $("#insp .ititle").textContent === "Work details" && $("#insp .ifacts").textContent.includes("nvim")
        && ["hide-nvim", "hide-term", "reset", "lreview"].every((a) => !!$(`#insp [data-iact="${a}"]`)) && !!$('#insp [data-iact="stop-term"]'), $$("#insp [data-iact]").map((b) => b.dataset.iact).join());
      $('#insp [data-iact="reset"]').click();
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(wkey) || "{}"); } catch (_) { /* no storage */ }
      check("Reset the sizes clears the divider sizes of the tab", saved && saved.nvimW == null && saved.termH == null, JSON.stringify(saved));
      window.SBInsp.toggle();
      check("the work inspector closes, and the board's stays as it was", $("#insp").hidden && localStorage.getItem("sb.insp.work") === "0" && localStorage.getItem("sb.insp.board") === "0");
    }
    check("nvim and the shell open in the repo", called("nvim_open").some((c) => c[1].tree === repo) && called("shell_open").some((c) => c[1].tree === repo));
    let kept = boardLayout;
    try { kept = localStorage.getItem(layoutKey); } catch (_) { /* no storage */ }
    check("the tab keeps its own layout, not the board's", kept === boardLayout, kept);
    window.SB.setTab("board");
    for (let i = 0; i < 30 && S.live !== "pb1"; i++) await wait(50);
    check("the board gets its own live pane back, the right way round", S.live === "pb1" && $("#live").parentElement === $("#view-board") && !$("#live").classList.contains("work") && S.termHost === null && !window.SBParts.P.shown.nvim, JSON.stringify({ live: S.live, shown: window.SBParts.P.shown }));
    check("the tab's agent has no tile on the board", !$('#board .pane[data-id="p9"]') && !!$('#board .pane[data-id="pb1"]'));
    window.SB.expand("p9");
    for (let i = 0; i < 30 && !(S.live === "p9" && S.termHost === "work"); i++) await wait(50);
    check("a work agent opened from elsewhere shows in its tab, not on the board", S.tab === "work" && S.live === "p9" && $("#live").parentElement === $("#whost"));
    {
      const renames = called("pane_rename").length;
      $("#livetitle .name").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      check("the work agent can not be renamed", $("#livetitle .name")?.contentEditable !== "true" && called("pane_rename").length === renames);
    }
    {
      // A link resync opens the work agent again in its tab: the tab stays.
      window.__emit("link", { up: false, host: "box", why: "x", taken: false });
      window.__emit("link", { up: true, host: "box" });
      await wait(30);
      for (let i = 0; i < 30 && !(S.live === "p9" && S.termHost === "work" && !$("#live").hidden); i++) await wait(50);
      check("after a resync the work agent is back in its tab, not on the board", S.tab === "work" && S.live === "p9" && S.termHost === "work" && $("#live").parentElement === $("#whost") && !$("#board .pane[data-id=\"p9\"]"),
        JSON.stringify({ tab: S.tab, live: S.live, host: S.termHost, parent: $("#live").parentElement?.id }));
      Object.assign(window.SB.LINK, { remote: false, up: true });
      $("#host").hidden = true;
    }
    {
      // nvim from a tile goes next to a board agent that runs: never the work agent or an ended one.
      const shown = [];
      const show = window.SBParts.show;
      window.SBParts.show = (kind, id) => { shown.push(id); return Promise.resolve(); };
      const keep = window.__data.panes;
      const work = keep.find((p) => p.id === "p9");
      const ended = { ...keep.find((p) => p.id === "pb1"), lamp: "ended" };
      window.__data.panes = [work, ended, ...keep.filter((p) => p.id !== "p9" && p.id !== "pb1")];
      await window.SB.refreshPanes();
      await window.SB.openNvim(repo);
      check("nvim never goes next to the work agent or an ended agent", !shown.includes("p9") && !shown.includes("pb1"), JSON.stringify(shown));
      window.SBParts.show = show;
      window.__data.panes = keep;
      await window.SB.refreshPanes();
    }
    window.SB.setTab("board");
    await wait(100);
    window.SB.collapse();
  }
  {
    // Redraws change things in place: a pane event comes about once a second, and a
    // new element under the mouse drops the click.
    const S = window.SB.S;
    const W = window.SBWork.W;
    const now = (id) => S.panes.find((p) => p.id === id);
    const upto = async (ok) => { for (let i = 0; i < 40 && !ok(); i++) await wait(50); };
    const leaderKey = (k) => { key(" ", { ctrl: true, code: "Space" }); key(k); };
    window.SB.setTab("board");
    await window.SB.expand("pb1");
    await wait(100);
    const t = $('#board .pane[data-id="p2"]');
    const x = t.querySelector("[data-allow]");
    const col = $("#livetitle [data-collapse]");
    window.__emit("pane", { ...now("p2"), tail: ["a new tail line"], summary: "a new summary", rss: 3 * 1073741824 });
    window.__emit("pane", { ...now("pb1"), tail: ["more"], summary: "pb1 works" });
    await wait(100);
    check("a pane event keeps the tile and its buttons, and shows the change", $('#board .pane[data-id="p2"]') === t && x.isConnected && t.textContent.includes("a new tail line") && t.textContent.includes("a new summary"), t.textContent);
    {
      S.focus = "p2";
      window.SBInsp.open();
      check("the inspector shows the change too", $("#insp").textContent.includes("3.0 GB"), $("#insp").textContent);
      window.SBInsp.close();
    }
    check("a pane event keeps the buttons of the live title", col.isConnected && $("#livetitle [data-collapse]") === col);
    {
      const list = structuredClone(S.panes);
      list.splice(list.findIndex((p) => p.id === "p1") + 1, 0, { ...list.find((p) => p.id === "p1"), id: "px", tree: "/c/px", title: "px", unseen: false });
      window.__emit("panes", list);
      await wait(100);
      const ids = $$("#board .pane").map((p) => p.dataset.id);
      check("a new tile goes in its place, and the others stay", ids[ids.indexOf("p1") + 1] === "px" && $('#board .pane[data-id="p2"]') === t, ids.join());
      window.__emit("panes", list.filter((p) => p.id !== "px"));
      await wait(100);
      check("a gone tile goes", !$('#board .pane[data-id="px"]') && $('#board .pane[data-id="p2"]') === t);
    }

    // The work tab: its bar and the part heads stay too.
    $('#tabs [data-tab="work"]').click();
    await upto(() => S.live === "p9" && S.termHost === "work" && window.SBParts.P.shown.term);
    await wait(100);
    const sel = $("#wrepo"), go = $("#wgo"), stop = $("#pterm .parthead [data-zoom]");
    window.__emit("panes", structuredClone(S.panes));
    window.__emit("pane", { ...now("p9"), tail: ["busy"] });
    await wait(100);
    check("a pane event keeps the repo picker, the button and the part heads", $("#wrepo") === sel && $("#wgo") === go && go.hidden && !!stop && stop.isConnected, $("#wbar").innerHTML);
    {
      sel.focus();
      const first = sel.options[1];
      const repos = S.repos;
      S.repos = [...repos, { name: "extra", path: "/c/extra", branch: "main", dirty: false, worktrees: [], last_used: 0, rust: false }];
      window.SBWork.panes();
      check("a repo picker that has the focus keeps its list", sel.options[1] === first && sel.options.length === repos.length + 1, sel.options.length);
      sel.blur();
      window.SBWork.panes();
      check("the picker takes the new list after it lets go", sel.options.length === repos.length + 2 && sel.value === W.repo, sel.options.length + " " + sel.value);
      S.repos = repos;
      window.SBWork.panes();
    }

    // An open stops when you pick another repo or leave the tab while it runs.
    const tw = "/c/timeways";
    try { localStorage.removeItem(`sb.parts.work.${tw}`); } catch (_) { /* no storage */ }
    window.__data.panes.push({ ...window.__data.panes[0], id: "pw2", repo: "timeways", tree: tw, branch: "master", title: window.SB.WORK_TITLE, lamp: "turn", unseen: false, session: "s2" });
    window.__emit("panes", structuredClone(window.__data.panes));
    await wait(100);
    const pick = (v) => { sel.value = v; sel.dispatchEvent(new Event("change", { bubbles: true })); };
    let release = null;
    window.__hold = { nvim_open: () => new Promise((r) => (release = r)) };
    pick(tw);
    await upto(() => release);
    check("the open of the new repo waits at nvim", !!release && S.live === "pw2", S.live);
    pick("/c/lighthouse");
    window.__hold = null;
    release?.();
    await upto(() => S.live === "p9" && S.termHost === "work" && window.SBParts.P.shown.term);
    check("a repo picked while another opens wins: its agent opens, and the old open stops", S.tab === "work" && S.live === "p9" && W.repo === "/c/lighthouse" && !called("shell_open").some((c) => c[1].tree === tw), JSON.stringify({ live: S.live, repo: W.repo }));
    release = null;
    window.__hold = { nvim_open: () => new Promise((r) => (release = r)) };
    pick(tw);
    await upto(() => release);
    window.SB.setTab("board");
    window.__hold = null;
    release?.();
    await wait(400);
    check("leaving the tab while it opens stops the open: the board stays", S.tab === "board" && S.live === "pb1" && !called("shell_open").some((c) => c[1].tree === tw), JSON.stringify({ tab: S.tab, live: S.live }));

    // The pane of the work tab is no focus on the board.
    S.focus = "pw2";
    window.SB.setTab("tasks");
    window.SB.setTab("board");
    check("the board drops a focus on the work tab's pane", S.focus !== "pw2", S.focus);
    S.focus = "pw2";
    leaderKey("s");
    await wait(300);
    check("Leader s acts on the board's pane, not on a work pane left in the focus", S.tab === "board" && S.live === "pb1", JSON.stringify({ tab: S.tab, live: S.live }));
    if (window.SBParts.P.shown.term) { leaderKey("s"); await wait(100); }

    // An ended agent of the tab: Leader j goes to an urgent pane first, then shows
    // the ended one in its tab with Resume and Close, and does not come back to it.
    for (const p of window.__data.panes) p.unseen = false;
    const pw = window.__data.panes.find((p) => p.id === "pw2");
    Object.assign(pw, { lamp: "ended", unseen: true });
    const d1 = window.__data.panes.find((p) => p.id === "p1");
    Object.assign(d1, { lamp: "turn", unseen: true });
    window.__emit("panes", structuredClone(window.__data.panes));
    await wait(100);
    leaderKey("j");
    await wait(300);
    check("Leader j takes an urgent pane before an ended one", S.tab === "board" && called("pane_expand").at(-1)?.[1].id === "p1", JSON.stringify({ tab: S.tab, last: called("pane_expand").at(-1), live: S.live, host: S.termHost, unseen: S.panes.filter((p) => p.unseen).map((p) => p.id + ":" + p.lamp + ":" + (p.title || "")), focus: document.activeElement?.id || document.activeElement?.className, toast: $("#toast").hidden ? "" : $("#toast").textContent, link: $("#link").hidden, keys: called("pane_input").slice(-2) }));
    d1.unseen = false;
    window.__emit("panes", structuredClone(window.__data.panes));
    await wait(100);
    leaderKey("j");
    await upto(() => S.tab === "work" && $("#whost [data-wclose]"));
    check("an ended agent of the tab shows there with Resume and Close", S.tab === "work" && W.repo === tw && !!$('#whost [data-wresume="pw2"]') && !!$('#whost [data-wclose="pw2"]'), $("#whost").innerHTML);
    check("it is seen, so Leader j does not come back to it", called("pane_seen").some((c) => c[1].id === "pw2") && now("pw2")?.unseen === false);
    pw.unseen = false;
    const n = called("pane_expand").length;
    leaderKey("j");
    await wait(300);
    check("a second Leader j has nothing to go to", called("pane_expand").length === n && S.tab === "work", JSON.stringify({ tab: S.tab, n: called("pane_expand").length - n }));
    // The hub's answer to Resume: the pane runs again.
    pw.lamp = "idle";
    $('#whost [data-wresume="pw2"]').click();
    await upto(() => S.live === "pw2" && S.termHost === "work");
    check("Resume starts it again, and it opens in the tab", called("pane_resume").some((c) => c[1].id === "pw2") && S.live === "pw2" && S.termHost === "work", JSON.stringify({ live: S.live, host: S.termHost }));
    await wait(200);
    window.SB.setTab("board");
    await wait(150);
    pw.lamp = "ended";
    window.__emit("panes", structuredClone(window.__data.panes));
    window.SB.setTab("work");
    await upto(() => $('#whost [data-wclose="pw2"]'));
    window.__data.panes = window.__data.panes.filter((p) => p.id !== "pw2" && !(p.kind === "shell" && p.tree === tw));
    $('#whost [data-wclose="pw2"]')?.click();
    await upto(() => !$("#whost [data-wclose]"));
    check("Close ends it, and the tab offers Start Claude", called("pane_close").some((c) => c[1].id === "pw2") && !now("pw2") && $("#wgo").textContent === "Start Claude" && !$("#wgo").hidden, $("#wbar").innerHTML + $("#whost").textContent);
    window.SB.setTab("board");
    await wait(100);
    window.SB.collapse();
  }
  // Plugins (SPEC 43): Gnomish Relay's chats, a request to approve, and a folder level.
  {
    const all = (s) => [...document.querySelectorAll(s)];
    const upto = async (ok) => { for (let i = 0; i < 40 && !ok(); i++) await wait(50); };
    window.__relay = {
      installed: true, version: "0.7.0", status: ["Desktop app: running", "Last message from the game: 2 s ago"],
      chats: [{ id: "c1", name: "healpad", agent: "claude", folder: "/Users/me/Code/healpad", state: "working", last: "push the tag", full_auto: false },
        { id: "c2", name: "imagine", agent: "claude", folder: "/Users/me/Code/imagine", state: "your-turn", last: "Done.", full_auto: true }],
      requests: [{ id: "a1b2", agent: "claude", folder: "/Users/me/Code/healpad", text: "git push origin v0.4.2", age_seconds: 30 }],
      rules: [{ id: "9f3c", folder: "/Users/me/Code", pattern: "cargo test", days_unused: 1 }],
      folders: [{ folder: "/Users/me/Code/imagine", level: "full-auto" }],
    };
    window.SB.setTab("plugins");
    await upto(() => $("#view-plugins .plchat"));
    check("Plugins shows Gnomish Relay with its rail entry marked", window.SB.S.tab === "plugins" && !$("#view-plugins").hidden && $('#tabs [data-tab="plugins"]').getAttribute("aria-current") === "page" && $("#view-plugins .plword").textContent === "Connected");
    check("the chats of the game show their state", all("#view-plugins .plchat").length === 2 && $("#view-plugins .plcstate.working").textContent === "Working" && $("#view-plugins .plclevel.full").textContent === "full-auto");
    check("a request that waits shows its text", $("#view-plugins .plrtext").textContent === "git push origin v0.4.2");
    $('#view-plugins [data-approve="a1b2"]').click();
    await wait(60);
    const a = called("relay_answer").at(-1)?.[1];
    check("Approve answers the request on the desktop", a && a.id === "a1b2" && a.approve === true, JSON.stringify(a));
    $('#view-plugins [data-page="permissions"]').click();
    await upto(() => $("#view-plugins .plfrow"));
    check("Permissions lists each folder with its level", all("#view-plugins .plfrow").length === 2 && $('#view-plugins [data-folder="/Users/me/Code/imagine"][data-level="full-auto"]').getAttribute("aria-pressed") === "true" && !!$("#view-plugins .plwarn"));
    $('#view-plugins [data-folder="/Users/me/Code/healpad"][data-level="auto-edit"]').click();
    await wait(60);
    const f = called("relay_folder").at(-1)?.[1];
    check("a level button sets the level of the folder", f && f.folder === "/Users/me/Code/healpad" && f.level === "auto-edit", JSON.stringify(f));
    $('#view-plugins [data-rule="9f3c"]').click();
    await wait(60);
    check("Delete removes an Always allow rule", called("relay_rule_remove").at(-1)?.[1].id === "9f3c");
    window.__relay = null;
    window.SBPlugins.D.page = "overview";
    await window.SBPlugins.refresh();
    check("with no gnomish-relay the page says how to get it", $("#view-plugins .plbody").textContent.includes("isn't installed"));
    window.SB.setTab("board");
    await wait(50);
  }
  // Kurtosis (SPEC 43.3): the enclaves, the nodes, a log to send to the pane, the
  // slots, Dora in a window of the app, and Remove after a second click.
  {
    const $ = (s) => document.querySelector(s);
    const all = (s) => [...document.querySelectorAll(s)];
    const upto = async (ok) => { for (let i = 0; i < 40 && !ok(); i++) await wait(50); };
    const svc = (name, ports = []) => ({ name, container: "abc123", image: `${name}:x`, running: true, ports });
    window.__kurtosis = { installed: true, engine: true, remove: true, enclaves: [
      { uuid: "u1", name: "ab-pr", created: 0, age: 2520, pane: "p8", pane_label: "pr-10811", pane_alive: true, state: "running", running: 6, image: "lighthouse:pr-10811",
        nodes: [{ n: 1, cl: "cl-1-lighthouse-geth", cl_client: "lighthouse", el: "el-1-geth-lighthouse", el_client: "geth", vc: "vc-1-geth-lighthouse", beacon: 32001 },
          { n: 2, cl: "cl-2-lighthouse-geth", cl_client: "lighthouse", el: "el-2-geth-lighthouse", el_client: "geth", vc: null, beacon: 32002 }],
        tools: [{ name: "dora", running: true, ports: [{ name: "http", private: 8080, host: 32804, http: true }] }],
        services: ["cl-1-lighthouse-geth", "el-1-geth-lighthouse", "vc-1-geth-lighthouse", "cl-2-lighthouse-geth", "el-2-geth-lighthouse"].map((n) => svc(n)).concat([svc("dora", [{ name: "http", private: 8080, host: 32804, http: true }])]) },
      { uuid: "u2", name: "old-test", created: 0, age: 200000, pane: "p5", pane_label: null, pane_alive: false, state: "running", running: 1, image: null, nodes: [], tools: [], services: [svc("x")] },
    ] };
    window.__kurtosisNodes = { uuid: "u1", nodes: [{ n: 1, beacon: { head: 412, distance: 0, syncing: false, finalized: 50, peers: 3 } }, { n: 2, beacon: { head: 375, distance: 0, syncing: false, finalized: 46, peers: 1 } }] };
    window.__kurtosisLogs = { "cl-1-lighthouse-geth": [
      { at: 1, time: "14:02:11.004", level: "info", text: "Dec 17 14:02:11.004 INFO Synced slot: 410, peers: 3" },
      { at: 2, time: "14:02:14.950", level: "warn", text: "Dec 17 14:02:14.950 WARN Peer downscored peer: 16Uiu2" },
      { at: 3, time: "14:02:19.661", level: "error", text: "Dec 17 14:02:19.661 ERRO RPC error protocol: data_column_sidecars_by_root" },
    ] };
    window.__kurtosisSlots = { uuid: "u1", node: 1, head: 412, per_epoch: 8, slots: [
      { slot: 412, proposed: true, proposer: 7, root: "0x27bd000000000091a0" }, { slot: 411, proposed: true, proposer: 3, root: "0x8a1f0000000000c4e2" },
      { slot: 410, proposed: false, proposer: null, root: null }, { slot: 409, proposed: true, proposer: 12, root: "0x5e0200000000007d13" }] };
    window.SB.setTab("plugins");
    await upto(() => $('#view-plugins [data-plugin="kurtosis"]'));
    $('#view-plugins [data-plugin="kurtosis"]').click();
    await upto(() => $("#view-plugins .kttable tbody tr") && $("#view-plugins .ktchip.bad"));
    check("Kurtosis lists the enclaves, and those whose pane ended apart", all("#view-plugins .ktenc").length === 2 && $("#view-plugins .kthead.bad").textContent.includes("Left over")
      && $('#view-plugins .ktenc[aria-current="true"]')?.dataset.enc === "u1", $("#view-plugins .plside").textContent);
    check("the enclave shows who started it, its stats and a row for each node", $("#view-plugins .ktmeta").textContent.includes("p8 · pr-10811")
      && all("#view-plugins .ktstat .ktv")[0].textContent === "412" && all("#view-plugins .ktstat .ktv")[3].textContent === "1 / 2"
      && all("#view-plugins .kttable tbody tr").length === 2 && $("#view-plugins .ktchip.bad").textContent === "Behind 37", $("#view-plugins .ktbody").textContent);
    $('#view-plugins [data-log="cl-1-lighthouse-geth"]').click();
    await upto(() => all("#view-plugins .ktline").length === 3);
    check("CL of a node opens its log", $('#view-plugins .kttab[aria-selected="true"]').dataset.tab === "logs" && called("kurtosis_logs").at(-1)?.[1].service === "cl-1-lighthouse-geth"
      && $('#view-plugins .ktsvc[aria-current="true"]').textContent === "cl-1-lighthouse-geth");
    $('#view-plugins [data-level="error"]').click();
    await wait(30);
    check("Errors shows only the error lines", all("#view-plugins .ktline").length === 1 && $("#view-plugins .ktline").classList.contains("error"));
    $('#view-plugins [data-level="all"]').click();
    await wait(30);
    const lines = all("#view-plugins .ktline");
    lines[0].click();
    await wait(30);
    all("#view-plugins .ktline")[2].dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
    await upto(() => $("#view-plugins .ktpicked"));
    check("a click and a Shift-click pick a range of lines, and the follow stops", $("#view-plugins .ktpicked b").textContent === "3 lines picked" && all("#view-plugins .ktline.on").length === 3
      && $("#view-plugins [data-follow]").getAttribute("aria-pressed") === "false");
    const note = $("#kt-note");
    note.value = "why the timeout?";
    note.dispatchEvent(new Event("input", { bubbles: true }));
    $("#view-plugins [data-send]").click();
    await upto(() => called("pane_say").length);
    const said = called("pane_say").at(-1)?.[1];
    check("Send gives the lines to the pane that started the enclave, with where they come from and the note", said && said.id === "p8"
      && said.text.startsWith("Log lines of cl-1-lighthouse-geth in the Kurtosis enclave ab-pr (14:02:11.004 to 14:02:19.661 UTC):")
      && said.text.includes("ERRO RPC error") && said.text.endsWith("why the timeout?"), JSON.stringify(said));
    const find = $("#kt-find");
    find.focus();
    find.value = "peer";
    find.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(30);
    check("Find keeps the lines with the text, and the field keeps its focus", all("#view-plugins .ktline").length === 2 && document.activeElement?.id === "kt-find");
    const long = window.SBKurtosis.compose({ name: "e" }, "s", Array.from({ length: 400 }, (_, i) => ({ time: `t${i}`, text: "x".repeat(40) })), "");
    check("a long pick is cut to fit one message, and says so", long.length <= 7400 && long.includes("earlier picked lines left out"));
    $('#view-plugins [data-tab="slots"]').click();
    await upto(() => all("#view-plugins .ktsq").length === 4);
    check("Slots shows the last slots oldest first, a missed one apart", all("#view-plugins .ktsq.miss").length === 1 && all("#view-plugins .ktsq")[3].classList.contains("head")
      && all("#view-plugins .kttable tbody tr")[2].textContent.includes("Missed") && $("#view-plugins .ktstripx").textContent.includes("8 slots an epoch"));
    $("#view-plugins [data-dora]").click();
    await upto(() => called("web_window").length);
    const w = called("web_window").at(-1)?.[1];
    check("Dora opens in a window of the app at its port", called("port_url").at(-1)?.[1].port === 32804 && w && w.url === "http://127.0.0.1:32804" && w.title === "Dora · ab-pr", JSON.stringify(w));
    $("#view-plugins [data-remove]").click();
    await upto(() => $("#view-plugins .ktconfirm"));
    check("Remove asks first, with the name and what goes", !called("kurtosis_remove").length && $("#view-plugins .ktconfirm").textContent.includes("Remove ab-pr? This stops and deletes its 6 services"));
    $("#view-plugins [data-really]").click();
    await upto(() => called("kurtosis_remove").length);
    check("the second click removes the enclave", called("kurtosis_remove").at(-1)?.[1].uuid === "u1");
    $('#view-plugins [data-enc="u2"]').click();
    await upto(() => $("#view-plugins .kttitle")?.textContent === "old-test");
    check("a left over enclave says its pane ended and has no Go to pane", $("#view-plugins .ktmeta").textContent.includes("pane ended") && !$("#view-plugins [data-pane]"));
    window.__kurtosis = null;
    await window.SBKurtosis.refresh();
    check("with no Docker the page says so", $("#view-plugins .plbody").textContent.includes("Docker isn't installed"));
    $('#view-plugins [data-plugin="relay"]').click();
    await wait(30);
    check("Gnomish Relay comes back from the side column", !!$('#view-plugins [data-page="overview"]') && !$("#view-plugins .ktenc"));
    window.SB.setTab("board");
    await wait(50);
  }
  // Lenses (SPEC 44): the library, a lens card, Add lens and Remove.
  {
    const $ = (s) => document.querySelector(s);
    const all = (s) => [...document.querySelectorAll(s)];
    const upto = async (ok) => { for (let i = 0; i < 40 && !ok(); i++) await wait(50); };
    window.__lenses = { kinds: ["block_tree", "message_flow"], broken: [{ id: "old", error: "The head does not parse: expected =" }], lenses: [
      { id: "prysm", title: "Compare with Prysm", description: "Where the PR differs from Prysm.", repos: ["sigp/lighthouse"], when: ["consensus/**"], sources: ["OffchainLabs/prysm@develop"], diagrams: [{ kind: "block_tree", when: "a change to fork choice" }], version: 3, text: "For each changed rule, find Prysm's code." },
    ] };
    window.SB.setTab("lenses");
    await upto(() => $("#view-lenses .lncard"));
    check("Lenses shows the library with its rail entry marked", !$("#view-lenses").hidden && $('#tabs [data-tab="lenses"]').getAttribute("aria-current") === "page" && all("#view-lenses .lnitem").length === 1);
    const card = $("#view-lenses .lncard")?.textContent || "";
    check("a lens card shows its title, version, repos, sources, diagrams and text", ["Compare with Prysm", "version 3", "sigp/lighthouse", "consensus/**", "OffchainLabs/prysm@develop", "block_tree when a change to fork choice", "find Prysm's code"].every((t) => card.includes(t)), card);
    check("a lens file that does not parse is listed with its error", $("#view-lenses .lnbroken")?.textContent.includes("old.md: The head does not parse"));
    $("#view-lenses .lnadd").click();
    await upto(() => $("#ln-form") && $("#ln-said"));
    check("Add lens opens a chat with Claude above the form", !!$("#view-lenses .lnchat") && $("#view-lenses .lnchat").textContent.includes("Nothing is saved until you press Create lens"));
    $("#ln-said").value = "compare with prysm";
    $("#ln-say").requestSubmit();
    await upto(() => called("lens_chat").length);
    const t1 = called("lens_chat").at(-1)?.[1];
    check("Send asks Claude with the chat so far", t1 && t1.turn === 1 && t1.talk.length === 1 && t1.talk[0].text === "compare with prysm" && t1.draft === null && $("#view-lenses .lnmsg.wait"), JSON.stringify(t1));
    window.__emit("lens_chat", { turn: 1, ask: "Which branch of Prysm: develop?" });
    await upto(() => !$("#view-lenses .lnmsg.wait"));
    check("Claude's question shows in the chat", all("#view-lenses .lnmsg.claude").at(-1)?.textContent === "Which branch of Prysm: develop?");
    $("#ln-said").value = "yes, develop";
    $("#ln-say").requestSubmit();
    await upto(() => called("lens_chat").length === 2);
    window.__emit("lens_chat", { turn: 1, ask: "an old answer" });
    window.__emit("lens_chat", { turn: 2, said: "A lens that compares with Prysm's develop.", lens: { id: "compare-with-prysm", title: "Compare with Prysm", description: "Where it differs from Prysm.", text: "Find Prysm's code for each rule.", repos: ["sigp/lighthouse"], when: [], sources: ["OffchainLabs/prysm@develop"], web: [], diagrams: [] } });
    await upto(() => $("#ln-t")?.value === "Compare with Prysm");
    check("Claude's lens fills the form, and an old answer is ignored", $("#ln-s").value === "OffchainLabs/prysm@develop" && $("#ln-x").value === "Find Prysm's code for each rule." && !$("#view-lenses .lnchat").textContent.includes("an old answer"), $("#view-lenses .lnchat").textContent);
    $("#ln-x").value = "Find Prysm's code for each rule. Be strict.";
    $("#ln-said").value = "only fork choice";
    $("#ln-say").requestSubmit();
    await upto(() => called("lens_chat").length === 3);
    const t3 = called("lens_chat").at(-1)?.[1];
    check("a change sends the lens as it is on screen, with your edits", t3.draft?.text === "Find Prysm's code for each rule. Be strict." && t3.talk.length === 5, JSON.stringify(t3));
    window.__emit("lens_chat", { turn: 3, error: "Claude failed: usage limit" });
    await upto(() => !$("#view-lenses .lnmsg.wait"));
    check("an error shows in the chat, and the form keeps the lens", all("#view-lenses .lnmsg.claude").at(-1)?.textContent.includes("usage limit") && $("#ln-x").value === "Find Prysm's code for each rule. Be strict.");
    $('#view-lenses [data-cancel]').click();
    await upto(() => !$("#ln-form"));
    $("#view-lenses .lnadd").click();
    await upto(() => $("#ln-form"));
    $("#ln-t").value = "Check the consensus spec";
    $("#ln-x").value = "Compare every changed rule with the spec.";
    $("#ln-r").value = "sigp/lighthouse, \n";
    $("#ln-s").value = "~/specs";
    $('#view-lenses [data-kind="message_flow"]').click();
    check("a diagram's when opens with its kind", !$('#view-lenses [data-when="message_flow"]').disabled && $('#view-lenses [data-when="block_tree"]').disabled);
    $("#ln-form").requestSubmit();
    await upto(() => called("lens_save").length && $("#view-lenses .lncard"));
    const sv = called("lens_save").at(-1)?.[1].lens;
    check("Create lens saves it with an id from its title and the lists split", sv && sv.id === "check-the-consensus-spec" && JSON.stringify(sv.repos) === '["sigp/lighthouse"]' && JSON.stringify(sv.sources) === '["~/specs"]' && JSON.stringify(sv.diagrams) === '[{"kind":"message_flow","when":""}]', JSON.stringify(sv));
    check("then the new lens shows, as version 1", $("#view-lenses .lncard h2")?.textContent === "Check the consensus spec" && $("#view-lenses .lncard").textContent.includes("version 1") && all("#view-lenses .lnitem").length === 2);
    $('#view-lenses [data-remove="check-the-consensus-spec"]').click();
    await upto(() => all("#view-lenses .lnitem").length === 1);
    check("Remove takes the lens out, and says its notes stay", called("lens_remove").at(-1)?.[1].id === "check-the-consensus-spec" && $("#toast").textContent.includes("Its notes in reviews stay"), $("#toast").textContent);
    window.__lenses = { kinds: [], broken: [], lenses: [] };
    await window.SBLenses.refresh();
    check("with no lens the page says what a lens is and offers Add lens", $("#view-lenses .lnempty")?.textContent.includes("A lens is one more angle") && !!$("#view-lenses .lnempty [data-new]"));
    window.__lenses = null;
    window.SB.setTab("board");
    await wait(50);
  }
  // Today (SPEC 39): the rail entry, the job tabs, the rows, the panel, Done, Later and Undo.
  {
    const it = (n, section, line, extra = {}) => ({ repo: "sigp/lighthouse", number: n, title: `PR ${n}`, url: `https://github.com/sigp/lighthouse/pull/${n}`, section, line, tags: [], reasons: [{ rule: "x", line, weight: 50, at: 0 }], detail: [], size: 3, release: false, last_event: 0, came_back: null, done_at: null, later_until: null, why: `Ranked 1st in X: ${line}`, ...extra });
    const sec = (key, title, items) => ({ key, title, items });
    window.__today = {
      job: "Everything", jobs: [{ name: "Everything", count: 2 }, { name: "Lighthouse dev", count: 1 }], repos: [], many_repos: false,
      sections: [sec("mine", "Your PRs", [it(8123, "mine", "Reply to michael's 2 open threads.", { detail: ["Open thread on `a.rs` waits on you: last comment by michael."], tags: ["came back"], came_back: "Someone acted on it after you marked it done." })]),
        sec("reviews", "Reviews", [it(8155, "reviews", "Review asked of you 2 days ago.")]), sec("area", "In your area", []), sec("changed", "What changed", [])],
      done: [it(8030, "mine", "Your #8030 merged.", { done_at: Math.floor(Date.now() / 1000) })], later: [],
      since: "#8140 merged · 1 item with news", login: "eserilev", updated: Math.floor(Date.now() / 1000) - 120, refreshing: false, error: null, loaded: true,
    };
    const all = (s) => [...document.querySelectorAll(s)];
    const upto = async (ok) => { for (let i = 0; i < 40 && !ok(); i++) await wait(50); };
    window.SB.setTab("board");
    key(" ", { ctrl: true }); key("y");
    await upto(() => $("#view-today .tdrow"));
    check("Leader y opens Today, with its rail entry marked", window.SB.S.tab === "today" && !$("#view-today").hidden && $('#tabs [data-tab="today"]').getAttribute("aria-current") === "page");
    check("Today shows the job tabs with counts", all("#view-today .tdjob").map((b) => b.textContent).join("|") === "Everything2|Lighthouse dev1", all("#view-today .tdjob").map((b) => b.textContent).join("|"));
    check("Today shows sections with rows, and skips empty ones", all("#view-today .tdsec h2").map((h) => h.textContent).join("|") === "Your PRs 1|Reviews 1" && all("#view-today .tdsec .tdrow").length === 2);
    const before = called("open_url").length;
    $("#view-today .tdrow .tdname a.ghpr").click();
    await wait(30);
    check("a PR's name on a Today row is a link that opens GitHub in the browser", called("open_url").length === before + 1 && called("open_url").at(-1)[1].url === "https://github.com/sigp/lighthouse/pull/8123", JSON.stringify(called("open_url").at(-1)));
    check("#123 in a line is a link to that PR", (() => { const t = document.createElement("div"); t.innerHTML = window.SB.prLinks("Rebase: it conflicts with #10474. See sigp/beacon#7.", "sigp/lighthouse"); const as = [...t.querySelectorAll("a.ghpr")]; return as.length === 2 && as[0].getAttribute("href") === "https://github.com/sigp/lighthouse/pull/10474" && as[1].getAttribute("href") === "https://github.com/sigp/beacon/pull/7" && t.textContent === "Rebase: it conflicts with #10474. See sigp/beacon#7."; })());
        check("the top row is selected and the panel says why", $("#view-today .tdrow.sel")?.dataset.k === "sigp/lighthouse#8123#" && $(".tdpanel .tdwhy").textContent.includes("Ranked 1st") && $(".tdpanel").textContent.includes("last comment by michael"));
    check("a row that came back says so", $(".tdpanel .tdback")?.textContent.includes("after you marked it done") && !!$("#view-today .tdtag.back"));
    check("the progress counts what was done today", $(".tdprog span").textContent === "1 of 3 done today" && $(".tdsince").textContent.includes("#8140 merged"));
    key("j");
    await wait(30);
    check("j moves to the next row", $("#view-today .tdrow.sel")?.dataset.k === "sigp/lighthouse#8155#");
    key("x");
    await wait(60);
    const d = called("today_done").at(-1)?.[1];
    check("x marks the row done", d && d.number === 8155 && d.on === true && d.changed === false, JSON.stringify(d));
    key("u");
    await wait(60);
    const u = called("today_done").at(-1)?.[1];
    check("u takes it back", u && u.number === 8155 && u.on === false);
    key("l");
    await wait(30);
    check("l opens the Later choices with keys", all(".tdlater [data-later]").length === 3);
    key("2");
    await wait(60);
    const l = called("today_later").at(-1)?.[1];
    const mon = new Date((l?.until || 0) * 1000);
    check("2 sets Later to Monday morning", l && l.number === 8155 && mon.getDay() === 1 && mon.getHours() === 9 && l.until * 1000 > Date.now(), JSON.stringify(l));
    $('#view-today [data-job="Lighthouse dev"]').click();
    await wait(60);
    check("a job tab asks for that job and marks the last one looked at", called("today").at(-1)?.[1].job === "Lighthouse dev" && called("today_looked").some((c) => c[1].job === "Everything"));
    // Any repo (SPEC 39.13): a severity chip, + Add a job with the repo check, and the job menu.
    {
      window.__today = { ...window.__today, sections: window.__today.sections.map((x) => x.key === "reviews" ? { ...x, items: [...x.items, it(172, "reviews", "Shota replied 2 days ago. Answer.", { repo: "eb/lh", severity: "High", issue: true })] } : x) };
      window.__emit("today", { refreshing: false });
      await upto(() => $("#view-today .tdsev"));
      check("a report shows its severity as a chip", $("#view-today .tdsev.sev-high")?.textContent === "High");
      $("#view-today [data-addjob]").click();
      await wait(30);
      check("+ opens Add a job with the cursor in the repo box", !$("#tdform").hidden && $("#tdft").textContent === "Add a job" && document.activeElement === $("#tdfrepo"));
      $("#tdfrepo").value = "eb/lh";
      $("#tdfrepo").dispatchEvent(new Event("input", { bubbles: true }));
      $("#tdfrepo").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await upto(() => $("#tdform .tdfcheck.ok"));
      check("Enter checks the repo with gh and says what it found", $("#tdform .tdfcheck.ok")?.textContent.includes("40 open issues · 3 open PRs") && called("today_repo_check").at(-1)?.[1].repo === "eb/lh");
      check("the form guesses bug reports, with severity and hide from the repo's labels", $('#tdform [name="tdfkind"][value="reports"]').checked && $('#tdform [name="tdfscope"][value="all"]').checked
        && [...$$('#tdform [data-chipx="severity"]')].length === 3 && $("#tdfname").value === "lh");
      $("#tdfname").value = "Bug bounty";
      $("#tdfname").dispatchEvent(new Event("input", { bubbles: true }));
      $("#tdform [data-fsave]").click();
      await wait(80);
      const sv = called("today_job_save").at(-1)?.[1].form;
      check("Add job saves the form and opens the job", sv?.name === "Bug bounty" && sv.repos.join() === "eb/lh" && sv.kind === "reports" && sv.severity.join() === "Critical,High,Low" && sv.hide_labels.join() === "wontfix" && sv.read.join() === "issues,prs"
        && $("#tdform").hidden && called("today").at(-1)?.[1].job === "Bug bounty", JSON.stringify(sv));
      $("#view-today [data-addjob]").click();
      await wait(20);
      $("#tdfrepo").value = "no/such";
      $("#tdfrepo").dispatchEvent(new Event("input", { bubbles: true }));
      $("#tdform [data-repoadd]").click();
      await upto(() => $("#tdform .tdfcheck.bad"));
      check("a repo you can't read says so", $("#tdform .tdfcheck.bad")?.textContent.includes("can't read"));
      $("#tdfrepo").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await wait(20);
      check("Escape closes the form", $("#tdform").hidden);
      $('#view-today [data-jmenu="Lighthouse dev"]').click();
      await wait(20);
      check("a job tab's menu has Edit, Refresh and Remove", all("#view-today .tdjmenu [data-jact]").map((b) => b.textContent).join("|") === "Edit job…|Refresh this job|Remove job");
      {
        // The menu floats under its ⋯, outside the strip of tabs that scrolls.
        const m = $("#view-today .tdjmenu"), b = $('#view-today [data-jmenu="Lighthouse dev"]').getBoundingClientRect();
        const r = m.getBoundingClientRect(), strip = $("#view-today .tdjobs");
        check("the job menu is not inside the tab strip, and sits under its ⋯", !strip.contains(m) && getComputedStyle(m).position === "fixed" && Math.abs(r.top - b.bottom - 4) <= 2 && r.right <= innerWidth && strip.scrollHeight <= strip.clientHeight + 1);
      }
      $('#view-today [data-jact="edit"]').click();
      await upto(() => !$("#tdform").hidden);
      check("Edit job opens the form with the job", $("#tdft").textContent === "Edit job" && $("#tdfname").value === "Lighthouse dev" && called("today_job").at(-1)?.[1].name === "Lighthouse dev");
      $("#tdform [data-fclose]").click();
      $('#view-today [data-jmenu="Lighthouse dev"]').click();
      await wait(20);
      const conf = window.confirm;
      window.confirm = () => true;
      $('#view-today [data-jact="remove"]').click();
      await wait(80);
      window.confirm = conf;
      check("Remove job takes it out and goes to Everything", called("today_job_remove").at(-1)?.[1].name === "Lighthouse dev" && called("today").at(-1)?.[1].job === "Everything");
    }
    // Tell Claude (39.11): the box, a note, the reply, the Hidden list and Forget.
    $('#view-today [data-job="Everything"]').click();
    await wait(60);
    const inp = $("#tdtellin");
    check("Today has a box to tell Claude what is wrong", !!inp && $("#tdtell button").textContent === "Tell Claude");
    key("c");
    await wait(20);
    check("c puts the cursor in the box", document.activeElement === $("#tdtellin"));
    $("#tdtellin").value = "FOCIL work does not matter now";
    $("#tdtell").requestSubmit();
    await wait(60);
    check("Enter sends the note, clears the box and says Claude is reading", called("today_tell").at(-1)?.[1].text === "FOCIL work does not matter now" && $("#tdtellin").value === "" && $(".tdreply")?.textContent.includes("Claude is reading"));
    $("#tdtellin").value = "half typed";
    $("#tdtellin").focus();
    window.__today = { ...window.__today, notes: [{ id: 3, text: "FOCIL work does not matter now", at: Math.floor(Date.now() / 1000) }], judging: false, reply: "Hid #8155: FOCIL is on hold.",
      sections: window.__today.sections.map((s) => s.key === "reviews" ? { ...s, items: [] } : s),
      hidden: [it(8155, "reviews", "Review asked of you 2 days ago.", { claude: { act: "hide", why: "FOCIL is on hold" } })] };
    window.__emit("today", { refreshing: false });
    await upto(() => $(".tdreply")?.textContent.includes("Hid #8155"));
    check("a redraw keeps what you typed and the focus", $("#tdtellin").value === "half typed" && document.activeElement === $("#tdtellin"));
    check("Claude's reply shows under the box", $(".tdreply").textContent === "Claude: Hid #8155: FOCIL is on hold.");
    check("the hidden item goes to its own fold, with Claude's why", $('[data-fold="Hidden by your notes"] summary')?.textContent === "Hidden by your notes (1)" && $('[data-fold="Hidden by your notes"]').textContent.includes("FOCIL is on hold"));
    check("your notes are listed with Forget", $('[data-fold="Notes"] summary')?.textContent === "What you told Claude (1)" && !!$('[data-forget="3"]'));
    $("#tdtellin").value = "";
    $("#tdtellin").blur();
    $('[data-fold="Hidden by your notes"] .tdrow').click();
    await wait(30);
    check("a hidden row's panel says Claude hid it, and how to show it again", $(".tdpanel .tdclaude")?.textContent === "Hidden by Claude, from your notes: FOCIL is on hold" && $(".tdpanel").textContent.includes("forget the note"));
    $('.tdpanel [data-act="about"]').click();
    await wait(20);
    check("Tell Claude about this one fills the box with the PR", $("#tdtellin").value === "About sigp/lighthouse#8155 (PR 8155): " && document.activeElement === $("#tdtellin"));
    $("#tdtellin").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    check("Escape leaves the box", document.activeElement !== $("#tdtellin"));
    $('[data-forget="3"]').click();
    await wait(60);
    check("Forget drops the note", called("today_forget").at(-1)?.[1].id === 3);
    window.__today = { ...window.__today, sections: window.__today.sections.map((s) => ({ ...s, items: [] })), done: [], hidden: [], notes: [], reply: null, since: null };
    window.__emit("today", { refreshing: false });
    await upto(() => $(".tdall"));
    check("an empty list says all done", $(".tdall")?.textContent === "All done for today.");
    // A job whose repo no fetch has read: never "All done" (39.13).
    window.__today = { ...window.__today, refreshing: true, unread: ["ethereum-bounty/lighthouse"] };
    window.__emit("today", { refreshing: true });
    await upto(() => $(".tdwait")?.textContent.includes("Fetching"));
    check("a repo never fetched says it is being fetched, not all done", !$(".tdall") && $(".tdwait")?.textContent === "Fetching ethereum-bounty/lighthouse from GitHub…", $(".tdwait")?.textContent);
    window.__today = { ...window.__today, refreshing: false };
    window.__emit("today", { refreshing: false });
    await upto(() => $("[data-unread]"));
    window.__calls.length = 0;
    $("[data-unread]").click();
    await wait(30);
    check("after a fetch that missed it, it offers Refresh", called("today_refresh").length === 1 && !$(".tdall"));
    window.__today = { ...window.__today, refreshing: true, unread: [] };
    window.__emit("today", { refreshing: true });
    await upto(() => $(".tdwait")?.textContent === "Fetching from GitHub…");
    check("an empty list during a refresh says it is fetching", !$(".tdall") && $(".tdwait")?.textContent === "Fetching from GitHub…");
    window.SB.setTab("board");
    await wait(50);
  }
  // Writing (SPEC 45): the rail entry, the drafts by kind, a draft with nvim, the
  // preview and Claude, and a preview that draws again when nvim saves.
  {
    const S = window.SB.S;
    const upto = async (ok) => { for (let i = 0; i < 40 && !ok(); i++) await wait(50); };
    window.__writing = { dir: "/h/.config/switchboard/writing", root: "/h/.switchboard/writing/drafts", broken: [{ id: "issue", error: "The head does not parse: unknown field `shell`" }],
      kinds: [
        { id: "blog-post", title: "Blog post", samples: [{ feed: "https://unclebill.blog/feed.xml" }], facts: ["code", "spec"], publish: "copy", plain: false, version: 4, text: "Background first." },
        { id: "pr-description", title: "PR description", facts: ["code"], publish: "gh_pr_body", plain: false, version: 1, text: "What and why." },
      ],
      drafts: [
        { kind: "blog-post", name: "slot-off-by-one", title: "Why the slot was off by one", modified: 5 },
        { kind: "blog-post", name: "redb", title: "Moving to redb", modified: 4 },
        { kind: "pr-description", name: "pr-10674", title: "Fix the IL slot", modified: 3 },
      ] };
    window.__writingText = { "blog-post/slot-off-by-one": "# Why the slot was off by one\n\nIt **saturates**. <script>window.__xss = 9</script> ![remote](https://evil.example/x.png) ![chart](img/chart.png)" };
    await window.SBWriting.refresh();
    $('#tabs [data-tab="writing"]').click();
    await upto(() => $("#wrside .wrdraft"));
    check("Writing is a rail entry after Lenses, marked when it shows", !$("#view-writing").hidden && $('#tabs [data-tab="writing"]').getAttribute("aria-current") === "page"
      && $('#tabs [data-tab="writing"]').previousElementSibling?.dataset.tab === "lenses" && $('#tabs [data-tab="writing"]').title.includes("3 drafts"), $('#tabs [data-tab="writing"]').title);
    const groups = $$("#wrside .wrgroup").map((g) => [g.querySelector(".wrkind").textContent, ...[...g.querySelectorAll(".wrdraft")].map((b) => b.textContent)].join("|"));
    check("the side column lists the drafts by kind, then New draft and Voice with a row per kind",
      groups.join(";") === "Blog post|Why the slot was off by one|Moving to redb;PR description|Fix the IL slot" && !!$("#wrside .wrnew") && $$("#wrside .plhead").map((h) => h.textContent).join() === "Drafts,Voice"
      && $$("#wrside .wrvoice").map((b) => b.textContent).join() === "Blog post,PR description" && $("#wrside .lnbroken")?.textContent.includes("issue.md"), groups.join(";"));
    $('#wrside .wrdraft[data-name="slot-off-by-one"]').click();
    await upto(() => S.live === "pw-blog-post" && window.SBParts.P.shown.nvim && $("#wprev h1"));
    await wait(100);
    const op = called("writing_open").at(-1)?.[1];
    check("a draft opens in its kind's own nvim and Claude pane", op?.kind === "blog-post" && op?.name === "slot-off-by-one" && S.termHost === "writing" && $("#live").parentElement === $("#wrhost") && $("#live").classList.contains("writing")
      && called("nvim_open").some((c) => c[1].tree === "/h/.switchboard/writing/drafts/blog-post"), JSON.stringify({ op, live: S.live, host: S.termHost, shown: window.SBParts.P.shown }));
    const bx = (s) => $(s).getBoundingClientRect();
    const [nv, pv, ag] = ["#pnvim", "#pprev", "#pagent"].map(bx);
    check("nvim is on the left, the preview top right and Claude under it, with no terminal", nv.right <= pv.left + 1 && Math.abs(pv.left - ag.left) < 2 && ag.top >= pv.bottom - 1 && $("#pterm").hidden && pv.height > ag.height,
      JSON.stringify({ nv, pv, ag }));
    check("the header names the draft, its kind and its file", $("#wrbar .wrtitle")?.textContent === "Why the slot was off by one" && $("#wrbar .wrmeta")?.textContent === "Blog post · slot-off-by-one.md", $("#wrbar").textContent);
    await upto(() => $("#wprev img")?.src.startsWith("data:"));
    const pv1 = $("#wprev");
    check("the preview draws the Markdown; raw HTML and a remote image stay text; an image of the folder shows",
      pv1.querySelector("strong")?.textContent === "saturates" && pv1.textContent.includes("<script>") && !pv1.querySelector("script") && !window.__xss && pv1.textContent.includes("remote") && !pv1.querySelector('img[src*="evil"]')
      && pv1.querySelector('img[data-wimg="img/chart.png"]')?.src.startsWith("data:image/png") && called("writing_image").every((c) => c[1].src === "img/chart.png"), pv1.innerHTML);
    check("the draft's Claude pane has no tile on the board", !$('#board .pane[data-id="pw-blog-post"]') && !$('#board .pane[data-id="pwn-blog-post"]'));
    window.__writingText["blog-post/slot-off-by-one"] = "# Why the slot was off by one\n\nA new paragraph from nvim.";
    const reads = called("writing_text").length;
    window.__emit("writing_saved", { id: "blog-post/slot-off-by-one", kind: "blog-post", name: "slot-off-by-one" });
    await upto(() => $("#wprev").textContent.includes("A new paragraph from nvim."));
    check("a save in nvim draws the preview again", $("#wprev").textContent.includes("A new paragraph from nvim.") && called("writing_text").length > reads, $("#wprev").textContent);
    const before = called("writing_text").length;
    window.__emit("writing_saved", { id: "pr-description/pr-10674", kind: "pr-description", name: "pr-10674" });
    await wait(100);
    check("a save of another draft does not read this one again", called("writing_text").length === before);
    // The sync with the other machine (45.7).
    check("with one machine there is no line about a sync", !$("#wrside .wrsync"));
    window.__writing.sync = { machine: "box", up: true, at: 9, error: null };
    window.__writing.drafts.push({ kind: "blog-post", name: "redb-from-box", title: "Moving to redb", modified: 2 }, { kind: "blog-post", name: "news-from-box", title: "News from box", modified: 1 });
    window.__writingText["blog-post/slot-off-by-one"] = "# Why the slot was off by one\n\nTyped on the box.";
    window.__emit("writing_synced", { id: "sync", changed: ["drafts/blog-post/slot-off-by-one.md", "drafts/blog-post/redb-from-box.md"], copies: ["drafts/blog-post/redb.md"] });
    await upto(() => $("#wprev").textContent.includes("Typed on the box.") && $("#wrside .wrsync"));
    check("a sync draws the list, its state and the preview again", $("#wprev").textContent.includes("Typed on the box.") && $("#wrside .wrsync")?.textContent === "Synced with box", $("#wrside").textContent);
    const named = $$("#wrside .wrdraft").map((b) => b.textContent);
    check("a draft that both machines changed shows twice, and the second says where it is from", named.includes("Moving to redb") && named.includes("Moving to redb (from box)") && named.includes("News from box"), named.join("|"));
    check("and a note says that both versions are there", document.body.textContent.includes("Both machines changed Moving to redb."));
    window.__writing.sync = { machine: "box", up: false, at: 9, error: null };
    window.__emit("writing_synced", { id: "sync", changed: [], copies: [] });
    await upto(() => $("#wrside .wrsync")?.textContent.startsWith("No link"));
    check("with no link, the line says that changes wait", $("#wrside .wrsync")?.textContent === "No link to box. Your changes sync when it is back.");
    window.__writing.sync = { machine: "box", up: true, at: 9, error: "<b>disk</b> full" };
    window.__emit("writing_synced", { id: "sync", changed: [], copies: [] });
    await upto(() => $("#wrside .wrsync.bad"));
    check("a problem shows as text", $("#wrside .wrsync.bad")?.textContent === "Sync problem: <b>disk</b> full");
    window.__writing.drafts.splice(-2);
    window.__writing.sync = null;
    await window.SBWriting.refresh();
    $("#wrside .wrnew").click();
    await upto(() => $("#wr-form"));
    check("New draft asks for a kind and a title, and the draft leaves the screen", $$("#wr-kind option").map((o) => o.textContent).join() === "Blog post,PR description" && !!$("#wr-title") && S.live === null);
    $("#wr-title").value = "Inclusion lists";
    $("#wr-form").requestSubmit();
    await upto(() => S.live === "pw-blog-post" && window.SB.S.termHost === "writing");
    const nw = called("writing_new").at(-1)?.[1];
    check("Create makes the draft and opens it", nw?.kind === "blog-post" && nw?.title === "Inclusion lists" && called("writing_open").at(-1)?.[1].name === "inclusion-lists" && $$("#wrside .wrdraft")[0]?.textContent === "Inclusion lists", JSON.stringify(nw));
    $('#wrside .wrvoice[data-voice="blog-post"]').click();
    await upto(() => $("#wrhost .lncard"));
    check("a kind under Voice shows its file", $("#wrhost .lncard").textContent.includes("feed: https://unclebill.blog/feed.xml") && $("#wrhost .lncard").textContent.includes("copy") && $("#wrbar .wrtitle").textContent === "Voice");
    window.SB.setTab("board");
    await wait(100);
    check("the board has no preview after Writing", $("#pprev").hidden && !$("#live").classList.contains("writing"));
  }
  check("no script errors", window.__errors.length === 0, window.__errors);
  show(true);
})().catch((e) => {
  const out = document.getElementById("__results");
  const done = out ? JSON.parse(out.textContent).filter((r) => !r.name.startsWith("the checks did not finish")) : [];
  const pre = out || document.body.appendChild(Object.assign(document.createElement("pre"), { id: "__results", hidden: true }));
  pre.textContent = JSON.stringify([...done, { name: "checks crashed", ok: false, info: String(e && e.stack || e) }]);
});
