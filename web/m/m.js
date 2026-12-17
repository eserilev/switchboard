// The phone screens (SPEC 42). The phone app mounts them after pairing:
//
//   SBM.mount(el, { call, listen, hub })
//
// `call(cmd, args)` runs one hub command and gives a promise of its answer, `listen(event, fn)`
// gets the hub's events, and `hub` is { name, linked } for the bar at the top. The screens hold no
// secret and no state of their own that matters: the hub has it, so the desktop and the phone agree.
(function () {
  "use strict";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // A small markdown: paragraphs, **bold**, `code`. Everything else stays text.
  // PR links (the user's ask: every PR that a screen names opens on GitHub). GitHub
  // URLs, owner/repo#123, and #123 when the screen knows its repo (`linkRepo`). Text
  // inside <code> stays code. The input is HTML that esc made, so no tag comes from text.
  let linkRepo = null;
  const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
  const prUrl = (repo, n) => `https://github.com/${repo}/pull/${n}`;
  const a = (href, text) => `<a class="ghpr" href="${href}">${text}</a>`;
  function linkify(html) {
    let inCode = 0;
    return html.split(/(<[^>]+>)/).map((part) => {
      if (part.startsWith("<")) { if (/^<code\b/.test(part)) inCode++; if (part === "</code>") inCode--; return part; }
      if (inCode) return part;
      return part
        .replace(/https:\/\/github\.com\/[A-Za-z0-9_.\-/#?=&;%+]+/g, (u) => { const m = /^(.*?)((?:&[a-z]+;|[.,);:])*)$/.exec(u); return a(m[1], m[1]) + m[2]; })
        .replace(/(^|[\s(\[])([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#(\d{1,7})\b/g, (m, pre, repo, n) => `${pre}${a(prUrl(repo, n), `${repo}#${n}`)}`)
        .replace(/(^|[\s(\[,;])#(\d{1,7})\b/g, (m, pre, n) => (linkRepo ? `${pre}${a(prUrl(linkRepo, n), `#${n}`)}` : m));
    }).join("");
  }
  const mdi = (s) => linkify(esc(s).replace(/`([^`]+)`/g, (_, c) => `<code>${c.replace(/([/:])/g, "$1<wbr>")}</code>`).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>"));
  const para = (s) => String(s ?? "").split(/\n\s*\n/).filter((p) => p.trim()).map((p) => `<p>${mdi(p.trim()).replace(/\n/g, "<br>")}</p>`).join("");
  // A ```mermaid block is a diagram (web/diagram.js); the text around it is paragraphs.
  const md = (s) => String(s ?? "").split(/^```mermaid[^\n]*\n([\s\S]*?)^```[ \t]*$/m).map((part, i) => (i % 2 ? (window.sbDiagram ? window.sbDiagram.html(part) : `<pre>${esc(part)}</pre>`) : para(part))).join("");
  const SEVS = ["must", "should", "nit", "question"];
  const noteKey = (sid, n) => `${sid}|${n.severity}|${n.file || ""}:${n.line || ""}|${n.text}`;
  const ICON = {
    reviews: '<path d="M10 6h10M10 12h10M10 18h10"/><path d="M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5 2.5-2.5M3.5 18l1.5 1.5 2.5-2.5"/>',
    prs: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M6 8.5v9.5M18 15.5V9a3 3 0 0 0-3-3h-4"/>',
    agents: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M7 9l3 3-3 3M12 15h5"/>',
    you: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    bubble: '<path d="M4 5h16v11H9l-5 4z"/>',
  };
  const svg = (k, n = 22) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${ICON[k]}</svg>`;

  // One copy per page: a second mount (phone.js and m.js both try) gets the first one,
  // with its hub state updated.
  let mounted = null;
  function theme() {
    try { return localStorage.getItem("sbm.theme") || "system"; } catch (_) { return "system"; }
  }
  function saveTheme(v) {
    try { localStorage.setItem("sbm.theme", v); } catch (_) {}
  }
  function mount(root, api) {
    if (mounted) {
      if (api?.hub) mounted.setHub(api.hub);
      // The caller shows its own root: the screens move into it, so its CSS shows them.
      if (root && root !== mounted.root && root.isConnected && !root.contains(mounted.root)) root.appendChild(mounted.root);
      return mounted;
    }
    mounted = mountOne(root, api);
    return mounted;
  }
  function mountOne(root, api) {
    const S = { tab: "agents", chat: new Map(), drafts: {}, pend: {}, prs: null, find: "", repo: "", theme: theme(), reviews: [], panes: [], view: null, diff: new Map(), sel: null, sheet: null, undo: null, hub: api.hub || { name: "hub", linked: true }, open: new Set() };
    root.classList.add("m");
    const call = (cmd, args) => api.call(cmd, args || {});
    const toast = (text, undo) => {
      S.undo = { text, undo };
      draw();
      clearTimeout(S.undoTimer);
      S.undoTimer = setTimeout(() => { S.undo = null; draw(); }, 5000);
    };
    // The link's own words are for the log: on the phone, say what it means.
    const fail = (e) => {
      const m = String(e?.message || e);
      toast(/link to the server is down|not linked|broken pipe|connection (reset|refused)/i.test(m) ? "Offline. Try again when the link is back." : m);
    };

    // ---------- data ----------
    async function loadPrs() {
      try { S.prs = await call("open_prs"); } catch (e) { S.prs = { error: String(e?.message || e) }; }
      draw();
    }
    async function loadReviews() {
      try { S.reviews = (await call("reviews")).filter((r) => r.kind !== "local"); } catch (e) { fail(e); }
      draw();
    }
    async function loadPanes() {
      try { S.panes = await call("panes"); pump(); } catch (e) { fail(e); }
      draw();
    }
    const review = (id) => S.reviews.find((r) => r.id === id);
    const steps = (r) => r?.guide?.steps || [];
    const checked = (r, sid) => !!(r.steps || []).find((s) => s.id === sid)?.checked;
    const notesOf = (r, sid, take) => {
      const gone = new Set(r.dismissed || []);
      return (take?.notes || []).map((n) => ({ ...n, side: n.side || "new", key: noteKey(sid, n), dismissed: gone.has(noteKey(sid, n)) }));
    };
    // Lenses (SPEC 44): the title of a lens that ran on this guide, by its id.
    const lensTitle = (r, id) => (r.guide?.lens_run || []).find((l) => l.id === id)?.title || (r.lenses?.lenses || []).find((l) => l.id === id)?.title || id;
    const VERDICT = { good: "looks good", change: "needs a change", question: "has a question" };
    function lensBlock(r, take) {
      const picks = r.lenses?.lenses || [];
      const answers = take?.lenses || [];
      if (!picks.length && !answers.length) return "";
      const chips = picks.map((l) => `<button type="button" class="m-chip" data-lens="${esc(l.id)}" aria-pressed="${l.picked ? "true" : "false"}" aria-selected="${l.picked ? "true" : "false"}" title="${l.on === null ? "The repo's default" : "You picked this"}">${esc(l.title)}</button>`).join("");
      const said = answers.map((a) => `<div class="m-lens"><div class="t2"><b>${esc(lensTitle(r, a.id))}</b>${VERDICT[a.verdict] ? ` · ${VERDICT[a.verdict]}` : ""}</div>${a.checked ? `<div>${mdi(a.checked)}</div>` : ""}</div>`).join("");
      return `<section class="m-lenses" aria-label="Lenses"><div class="lbl">Lenses</div>${said}${chips ? `<div class="chips">${chips}</div>` : ""}${r.lenses?.stale ? `<div class="t2 m-why">These picks differ from the lenses the guide ran with. A restart of the review uses them.</div>` : ""}</section>`;
    }
    async function loadDiff(r, sid) {
      const k = `${r.id}|${sid}|${r.head}`;
      if (!S.diff.has(k)) {
        S.diff.set(k, null);
        try { S.diff.set(k, await call("review_diff", { id: r.id, step: sid })); } catch (e) { S.diff.set(k, { error: String(e), sections: [] }); }
        draw();
      }
      return S.diff.get(k);
    }

    // ---------- the frame ----------
    // The hub's name, short: an address loses its port.
    const hubName = (h) => String(h.name || "hub").replace(/:\d+$/, "");
    function hubBar(title, back) {
      const h = S.hub;
      // On a screen with Back, the dot alone: the title needs the room.
      const label = !h.linked ? "Offline" : back ? "" : hubName(h);
      return `<div class="top">${back ? `<button type="button" class="back" data-go="${esc(back)}" aria-label="Back">${svg("back")}</button>` : ""}${title}
        <span class="hub" aria-label="${esc(h.linked ? `Linked to ${hubName(h)}` : `Not linked to ${hubName(h)}`)}"><span class="dot${h.linked ? " on" : ""}"></span>${label ? `<span class="m-hubname">${esc(label)}</span>` : ""}</span></div>${offline()}`;
    }
    // A strip under the top bar while the link is down. What shows is from before.
    function offline() {
      const h = S.hub;
      if (h.linked) return "";
      return `<div class="m-offline" role="status"><span>Can't reach ${esc(hubName(h))}${h.seen ? `. Last seen ${esc(h.seen)}` : ""}. Trying again…</span>${api.reconnect ? `<button type="button" class="m-btn sm" data-reconnect>Try now</button>` : ""}</div>`;
    }
    const STATE = { turn: "Your turn", idle: "Idle", working: "Working", ended: "Ended", needs: "Needs you", error: "Error", limit: "Usage limit" };
    const stateOf = (p) => (p.permit ? "Needs you" : STATE[p.lamp] || p.lamp || "");
    function tabs() {
      const needs = S.panes.filter((p) => p.permit || p.lamp === "needs").length;
      const t = (k, label, badge) => `<button type="button" data-tab="${k}"${S.tab === k ? ' aria-current="page"' : ""}>${svg(k)}${label}${badge ? `<span class="m-badge">${badge}</span>` : ""}</button>`;
      return `<nav class="tabs" aria-label="Tabs">${t("agents", "Agents", needs)}${t("reviews", "Reviews")}${t("prs", "PRs")}${t("you", "You")}</nav>`;
    }

    // ---------- PRs: the open PRs of the repos you follow ----------
    const ago = (s) => {
      const m = Math.max(0, Math.round((Date.now() / 1000 - s) / 60));
      return !s ? "" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
    };
    const DECISION = { APPROVED: ["Approved", "m-st-ok"], CHANGES_REQUESTED: ["Needs changes", "m-st-chg"], REVIEW_REQUIRED: ["Needs review", ""] };
    // A repo's short name, or owner/name when another repo of the list has the same name.
    function repoLabel(repo, all) {
      const name = repo.split("/").pop();
      return all.filter((r) => r.split("/").pop().toLowerCase() === name.toLowerCase()).length > 1 ? repo : name;
    }
    const chipLabel = (repo, all) => (repoLabel(repo, all) === repo ? repo.split("/")[0] : repo.split("/").pop());
    function prsShown() {
      const q = S.find.trim().toLowerCase();
      return (S.prs?.prs || []).filter((x) => (!S.repo || x.repo === S.repo) && (!q || `#${x.number} ${x.title} ${x.author}`.toLowerCase().includes(q)));
    }
    function prsScreen() {
      const v = S.prs;
      if (!v) return hubBar("<h1>PRs</h1>") + `<div class="body"><div class="m-empty">Loading…</div></div>`;
      if (v.error) return hubBar("<h1>PRs</h1>") + `<div class="body"><div class="m-empty"><div class="t1">Couldn't load the PRs</div><div class="t2 m-why">${esc(v.error)}</div><button type="button" class="m-btn sm" data-reloadprs>Try again</button></div></div>`;
      const repos = v.repos || [];
      const chips = repos.length > 1 ? `<div class="chips" role="tablist" aria-label="Repos" style="padding:0 6px 8px"><button type="button" class="m-chip" role="tab" data-repo="" aria-selected="${!S.repo}">All</button>${repos.map((r) => `<button type="button" class="m-chip" role="tab" data-repo="${esc(r)}" aria-selected="${S.repo === r}">${esc(chipLabel(r, repos))}</button>`).join("")}</div>` : "";
      const all = [...new Set([...(v.repos || []), ...(v.prs || []).map((y) => y.repo)])];
      const list = prsShown().map((x) => {
        const st = x.review ? ["In review", "m-st-rev"] : DECISION[x.decision] || ["", ""];
        return `<button type="button" class="card" data-pr="${esc(x.repo)}#${x.number}"><span class="k"><span class="m-ell">${esc(repoLabel(x.repo, all))}#${x.number}${x.draft ? " · draft" : ""}</span><span class="m-dec ${st[1]}">${esc(st[0])}</span></span><span class="t1">${esc(x.title)}</span><span class="t2 m-ell"><span class="m-plusn">+${x.additions}</span> <span class="m-minusn">−${x.deletions}</span>${x.updated ? ` · ${esc(ago(x.updated))}` : ""} · ${esc(x.author)}</span></button>`;
      }).join("");
      const none = S.find.trim() ? `No PR matches “${esc(S.find.trim())}”.` : S.repo ? "No open PRs in this repo." : "No open PRs in the repos you follow.";
      return hubBar("<h1>PRs</h1>") + `<div class="body"><div class="m-find"><input type="search" data-find value="${esc(S.find)}" aria-label="Find a PR" placeholder="Search number, title or author"><button type="button" class="m-btn sm m-icon" data-reloadprs aria-label="Load the list again">↻</button></div>${chips}${list || `<div class="m-empty">${none}</div>`}</div>`;
    }
    function prSheet(key) {
      const x = (S.prs?.prs || []).find((y) => `${y.repo}#${y.number}` === key);
      if (!x) return;
      if (x.review && review(x.review)) { S.view = { kind: "ov", id: x.review }; S.tab = "reviews"; draw(); return; }
      S.sheet = { kind: "pr", html: `<h3>${a(esc(x.url), `${esc(x.repo)}#${x.number}`)}</h3><div class="t1">${esc(x.title)}</div><div class="t2">${esc(x.author)}${x.draft ? " · draft" : ""} · +${x.additions} −${x.deletions}${x.updated ? ` · updated ${esc(ago(x.updated))}` : ""}</div>
        <div class="t2">Claude reads the PR on your computer and writes a step-by-step guide to it. This takes a few minutes.</div>
        <div class="row2"><button type="button" class="m-btn" data-close>Cancel</button><button type="button" class="m-btn gold" data-startrev="${esc(x.url)}">Start review</button></div>` };
      draw();
    }

    // ---------- Reviews (42.4) ----------
    function reviewsScreen() {
      const list = S.reviews.map((r) => {
        const n = steps(r).length;
        const ok = steps(r).filter((s) => checked(r, s.id)).length;
        const st = r.status === "ready" ? (ok === n ? `All ${n} steps reviewed` : `${ok} of ${n} steps reviewed`) : r.status === "error" ? "The guide failed. Open it to see why." : "Claude is writing the guide…";
        const drafts = (r.drafts || []).length;
        return `<button type="button" class="card" data-openrev="${esc(r.id)}"><span class="k"><span class="m-ell">${esc(r.repo.split("/").pop())}#${r.number}</span><span>${drafts ? `${drafts} draft${drafts > 1 ? "s" : ""}` : ""}</span></span><span class="t1">${esc(r.title)}</span><span class="t2${r.status === "error" ? " m-err" : ""}">${esc(st)}</span>${r.status === "ready" && n ? progress(r, -1) : ""}</button>`;
      }).join("");
      return hubBar("<h1>Reviews</h1>") + `<div class="body">${list || `<div class="m-empty">No reviews yet. Pick a PR in the PRs tab to start one.</div>`}</div>`;
    }
    function progress(r, cur) {
      const ss = steps(r);
      return `<div class="prog" aria-hidden="true" style="grid-template-columns:repeat(${Math.max(ss.length, 1)},minmax(0,1fr))">${ss.map((s, i) => `<span class="${i === cur ? "cur" : checked(r, s.id) ? "ok" : ""}"></span>`).join("")}</div>`;
    }
    function overview(r) {
      linkRepo = r.repo;
      const ss = steps(r);
      const ok = ss.filter((s) => checked(r, s.id)).length;
      const at = Math.max(0, ss.findIndex((s) => !checked(r, s.id)));
      const take = r.guide?.take;
      const all = [...ss.flatMap((s) => notesOf(r, s.id, s.take)), ...notesOf(r, "pr", take)].filter((n) => !n.dismissed);
      const counts = SEVS.map((v) => [v, all.filter((n) => n.severity === v).length]).filter(([, c]) => c).map(([v, c]) => `<span class="sev sev-${v}">${c} ${v}</span>`).join("");
      const verdict = { good: "looks good", change: "needs a change", question: "has a question" }[take?.verdict] || "";
      const body = r.status !== "ready"
        ? (r.status === "error" ? `<div class="m-empty"><div class="t1">The guide failed</div>${r.error ? `<div class="t2 m-why">${esc(r.error)}</div>` : ""}</div>` : `<div class="m-empty">Claude is writing the guide. This takes a few minutes.</div>`)
        : `<div class="t1" style="font-size:13px;display:flex;justify-content:space-between;margin-top:6px"><span>${ok === ss.length ? `All ${ss.length} steps reviewed` : `${ok} of ${ss.length} steps reviewed`}</span><span class="t2">${r.drafts.length ? `${r.drafts.length} draft${r.drafts.length === 1 ? "" : "s"}` : ""}</span></div>${progress(r, ok === ss.length ? -1 : at)}
          ${take ? `<section class="m-take" aria-label="Claude on the PR"><div class="lbl">Claude on the PR${verdict ? ` · ${verdict}` : ""}</div><div class="m-what">${mdi(take.summary || "")}</div><div class="chips">${counts}</div></section>` : ""}
          ${lensBlock(r, take)}
          <div class="m-steps">${ss.map((s, i) => `<button type="button" data-step="${i}" class="${checked(r, s.id) ? "done" : ""}${i === at && ok < ss.length ? " cur" : ""}"><span class="m-n">${checked(r, s.id) ? "✓" : i + 1}</span><span>${mdi(s.title)}</span></button>`).join("")}</div>`;
      const go = r.status !== "ready" ? "" : ok === ss.length ? `<button type="button" class="m-btn gold" data-finish>Finish review</button>` : `<button type="button" class="m-btn" data-finish>Finish</button><button type="button" class="m-btn gold" data-step="${at}" style="flex:2">${at ? `Continue at step ${at + 1}` : "Start at step 1"}</button>`;
      return hubBar(`<span class="m-mono t2 m-ell">${a(esc(r.url || prUrl(r.repo, r.number)), `${esc(r.repo.split("/").pop())}#${r.number}`)}${(r.round || 1) > 1 ? ` · round ${r.round}` : ""}</span>`, "reviews")
        + `<div class="body" style="padding:0 18px 16px"><h1>${esc(r.title)}</h1>${body}</div>${go ? `<div class="bar">${go}</div>` : ""}`;
    }
    function stepScreen(r, i) {
      linkRepo = r.repo;
      const ss = steps(r);
      const s = ss[i];
      if (!s) return overview(r);
      const d = S.diff.get(`${r.id}|${s.id}|${r.head}`);
      if (d === undefined) loadDiff(r, s.id);
      // The story of s1 always shows whole; a long step text gets More.
      const long = i > 0 && (s.what || "").length > 900 && !S.open.has(`${r.id}|${s.id}`);
      const qs = (s.check || []).map((q, n) => {
        const a = s.check_answers?.[n];
        return `<div class="m-q">${a ? "•" : "?"} ${mdi(q)}${a ? `<div class="t2">${mdi(a)}</div>` : ""}</div>`;
      }).join("");
      const qlabel = (s.check || []).length ? `<h2 style="margin:10px 0 2px">${(s.check_answers || []).length ? "What Claude looked into" : "For you to decide"}</h2>` : "";
      const notes = notesOf(r, s.id, s.take);
      const cards = notes.map((n) => noteCard(r, n)).join("");
      const drafts = r.drafts.filter((x) => (d?.sections || []).some((sec) => sec.path === x.path));
      return hubBar(`<span class="t2" style="font-weight:600">Step ${i + 1} of ${ss.length}</span>`, `ov:${r.id}`)
        + `<div class="body" style="padding:0 16px 16px" data-swipe="step">${progress(r, i)}<h1 style="font-size:21px;margin-top:8px">${mdi(s.title)}</h1>
          <div class="m-what${long ? " short" : ""}">${md(window.sbDiagram ? window.sbDiagram.place(s.what, s.mermaid, s.mermaid_play) : s.what || "")}${s.why ? `<p><b>${mdi(s.why)}</b></p>` : ""}</div>${long ? `<button type="button" class="more" data-more="${esc(s.id)}">More</button>` : ""}
          ${window.sbDiagram ? window.sbDiagram.drawn(r.drawn, s.id) : ""}
          ${qlabel}${qs}${codeBox(r, s, d)}${drafts.map((x) => `<div class="m-draft"><div class="t2">Your draft · <span class="m-mono">${esc(x.path.split("/").pop())}:${x.line}</span></div>${esc(x.text)}</div>`).join("")}
          ${cards ? `<h2 id="notes" style="margin:14px 0 6px">Claude's notes</h2>${cards}` : ""}</div>
          <div class="bar"><button type="button" class="m-btn" style="flex:0 0 52px" data-prev aria-label="Previous step">${svg("back", 20)}</button><button type="button" class="m-btn" data-ask>Ask</button><button type="button" class="m-btn gold nowrap" style="flex:1.6" data-reviewed>${checked(r, s.id) ? "Next ›" : "Reviewed ›"}</button></div>`;
    }
    // The narrow diff (42.4): one column, wrapped lines, a + on each line, folded context.
    function codeBox(r, s, d) {
      if (d === undefined || d === null) return `<div class="code"><div class="fh">Loading the code…</div></div>`;
      if (d.error) return `<div class="code"><div class="fh">${esc(d.error)}</div></div>`;
      return (d.sections || []).map((sec, si) => {
        if (sec.note) return `<div class="code"><div class="fh">${esc(sec.path)} · ${esc(sec.note)}</div></div>`;
        const add = sec.rows.filter((x) => x.kind === "+").length;
        const del = sec.rows.filter((x) => x.kind === "-").length;
        const keep = sec.rows.map((x, n) => x.kind === "+" || x.kind === "-" || sec.rows.slice(Math.max(0, n - 3), n + 4).some((y) => y.kind === "+" || y.kind === "-"));
        const unfold = S.open.has(`${r.id}|${s.id}|${si}`);
        let out = "";
        let hidden = 0;
        const flush = () => { if (hidden) out += `<button type="button" class="fold" data-unfold="${si}">Show ${hidden} more line${hidden > 1 ? "s" : ""}</button>`; hidden = 0; };
        sec.rows.forEach((x, n) => {
          if (x.kind === "@") return;
          if (!keep[n] && !unfold) { hidden++; return; }
          flush();
          const side = x.kind === "-" ? "old" : "new";
          const ln = side === "old" ? x.old : x.new;
          const sel = S.sel && S.sel.path === sec.path && S.sel.side === side && ln >= S.sel.start && ln <= S.sel.line;
          const dim = S.sel && S.sel.path === sec.path && S.sel.side !== side && x.kind !== " ";
          const cls = { "+": "add", "-": "del", " ": "" }[x.kind] || "";
          out += `<div class="row ${cls}${sel ? " sel" : ""}${dim ? " dim" : ""}"><button type="button" class="m-plus" data-line="${si}|${side}|${ln}" aria-label="Select line ${ln} to comment or ask">${svg("bubble", 13)}</button><span class="ln">${x.kind === "+" || x.kind === "-" ? `<span class="m-mark" aria-label="${x.kind === "+" ? "added" : "removed"}">${x.kind === "+" ? "+" : "−"}</span>` : ""}<span class="m-num">${ln ?? ""}</span></span>${indented(x.text)}</div>`;
          if (S.sel && S.sel.path === sec.path && S.sel.side === side && ln === S.sel.line) {
            out += `<div class="selbar"><span>${S.sel.start === S.sel.line ? `Line ${ln}` : `Lines ${S.sel.start}–${S.sel.line}`}</span><button type="button" class="m-btn sm" data-ask>Ask</button><button type="button" class="m-btn sm gold" data-comment>Comment</button><button type="button" class="m-btn sm" data-unsel aria-label="Clear the selection">✕</button></div>`;
          }
        });
        flush();
        return `<div class="code"><div class="fh"><span class="path">${esc(sec.path).replaceAll("/", "/<wbr>")}</span><span style="margin-left:auto;white-space:nowrap">+${add} −${del}</span><button type="button" class="m-wide${S.wide ? " x" : ""}" data-wide aria-label="${S.wide ? "Close the full-width code" : "Show the code at full width"}">${S.wide ? "✕" : "Expand"}</button></div><div class="m-lines">${out}</div></div>`;
      }).join("");
    }
    // Leading spaces and tabs become a left padding of at most 8 columns: a deep indent
    // on a narrow screen would push the code onto the next row.
    function indented(text) {
      const m = /^[ \t]*/.exec(text)[0];
      const cols = [...m].reduce((c, ch) => c + (ch === "\t" ? 4 : 1), 0);
      return `<span class="tx" style="padding-left:${Math.min(cols, 8)}ch">${esc(text.slice(m.length))}</span>`;
    }
    function noteCard(r, n) {
      if (n.dismissed) return `<div class="m-note" data-note="${esc(n.key)}"><span class="t2">Dismissed${n.line ? ` · line ${n.line}` : ""}: ${esc(n.text.length > 70 ? n.text.slice(0, 67) + "…" : n.text)}</span><div class="acts"><button type="button" class="m-btn sm" data-undismiss>Undo</button></div></div>`;
      const added = S.open.has(`added|${n.key}`);
      return `<div class="swipe" data-swipe="note" data-key="${esc(n.key)}"><div class="under"><span class="r">Add as comment</span><span class="l">Dismiss</span></div>
        <div class="m-note card"><div style="display:flex;gap:8px;align-items:center"><span class="sev sev-${esc(n.severity)}">${esc(n.severity)}</span>${n.file ? `<span class="m-mono t2">${esc(n.file.split("/").pop())}${n.line ? `:${n.line}` : ""}</span>` : ""}${n.lens ? `<span class="m-lenstag">${esc(lensTitle(r, n.lens))}</span>` : ""}${added ? `<span class="tag">✓ added</span>` : ""}</div>
        <div>${mdi(n.text)}</div><div class="acts">${n.line && !added ? `<button type="button" class="m-btn sm" data-addnote>Add as comment</button>` : ""}<button type="button" class="m-btn sm" data-asknote>Ask</button><button type="button" class="m-btn sm" data-fixnote>Fix it</button><button type="button" class="m-btn sm" data-dismiss>Dismiss</button></div></div></div>`;
    }
    const lineText = (d, sel) => {
      const sec = (d?.sections || []).find((x) => x.path === sel.path);
      const row = sec?.rows.find((x) => (sel.side === "old" ? x.old : x.new) === sel.line && (sel.side === "old" ? x.kind === "-" || x.kind === " " : x.kind !== "-"));
      return row?.text || "";
    };
    async function addNote(r, s, key) {
      const n = notesOf(r, s.id, s.take).find((x) => x.key === key);
      if (!n?.line || !n.file) return fail("This note has no line.");
      const d = S.diff.get(`${r.id}|${s.id}|${r.head}`);
      // Claude writes the comment from the note, in your voice. When that fails, the
      // draft gets the note's own text.
      toast("Writing the comment…");
      let text = n.text;
      try {
        const t = await call("review_note_comment", { id: r.id, note: n.text, file: n.file, line: n.line });
        if (typeof t === "string" && t.trim()) text = t.trim();
      } catch { /* the note's text */ }
      try {
        await call("review_comment", { id: r.id, comment: { path: n.file, side: n.side, line: n.line, start_line: null, text, head: d?.head || r.head, line_text: lineText(d, { path: n.file, side: n.side, line: n.line }), agent: true } });
        S.open.add(`added|${key}`);
        haptic();
        await loadReviews();
        toast("Added as a draft comment.");
      } catch (e) { fail(e); }
    }
    async function dismiss(r, key, on) {
      try {
        await call("review_dismiss", { id: r.id, note: key, on });
        await loadReviews();
        if (on) toast("Dismissed.", () => call("review_dismiss", { id: r.id, note: key, on: false }).then(loadReviews));
      } catch (e) { fail(e); }
    }
    function commentSheet(r, s) {
      const sel = S.sel;
      if (!sel) return;
      S.sheet = { kind: "comment", html: `<h3>Comment on ${sel.start === sel.line ? `line ${sel.line}` : `lines ${sel.start}–${sel.line}`}</h3><div class="t2 m-mono">${esc(sel.path)}</div>
        <textarea data-ctext aria-label="Your comment" placeholder="Write a comment. It stays a draft until you finish the review."></textarea>
        <div class="row2"><button type="button" class="m-btn" data-close>Cancel</button><button type="button" class="m-btn gold" data-savecomment>Save draft</button></div>` };
      draw();
      root.querySelector("[data-ctext]")?.focus();
      S.sheet.save = async () => {
        const text = root.querySelector("[data-ctext]")?.value.trim();
        if (!text) return;
        const d = S.diff.get(`${r.id}|${s.id}|${r.head}`);
        try {
          await call("review_comment", { id: r.id, comment: { path: sel.path, side: sel.side, line: sel.line, start_line: sel.start < sel.line ? sel.start : null, text, head: d?.head || r.head, line_text: lineText(d, sel), agent: false } });
          S.sheet = null;
          S.sel = null;
          await loadReviews();
          toast("Saved as a draft.");
        } catch (e) { fail(e); }
      };
    }
    function askSheet(r, s, about) {
      const sel = S.sel;
      const d = S.diff.get(`${r.id}|${s.id}|${r.head}`);
      const anchor = sel ? { path: sel.path, side: sel.side, line: sel.line, text: lineText(d, sel), head: d?.head || r.head } : null;
      S.sheet = { kind: "ask", rid: r.id, thread: null, html: "" };
      const paint = () => {
        const rr = review(r.id);
        const t = S.sheet?.thread && rr?.threads.find((x) => x.id === S.sheet.thread);
        const last = t?.messages.filter((m) => !m.me).at(-1);
        S.sheet.html = `<h3>Ask about ${sel ? `line ${sel.line}` : "this step"}</h3>${t ? `<div class="answer">${last ? mdi(last.text) : "Claude is thinking…"}</div>` : ""}
          <textarea data-qtext aria-label="Your question" placeholder="Ask Claude about ${sel ? "this line" : "this step"}">${esc(about || "")}</textarea>
          <div class="row2"><button type="button" class="m-btn" data-close>Close</button><button type="button" class="m-btn gold" data-sendask ${t?.busy ? "disabled" : ""}>Ask</button></div>`;
      };
      S.sheet.paint = paint;
      S.sheet.send = async () => {
        const text = root.querySelector("[data-qtext]")?.value.trim();
        if (!text) return;
        try {
          S.sheet.thread = await call("review_ask", { id: r.id, step: s.id, anchor: S.sheet.thread ? null : anchor, thread: S.sheet.thread, text });
          S.sheet.paint();
          draw();
        } catch (e) { fail(e); }
      };
      paint();
      draw();
    }
    // Fix it (42.4): Work on this PR with the task from the note. The agent gets the task
    // in its prompt; Start agent here only starts it, and Send on its screen sends it.
    function fixSheet(r, s, key) {
      const n = notesOf(r, s.id, s.take).find((x) => x.key === key);
      if (!n) return;
      const task = `Fix this review note on PR #${r.number}${n.file ? `, ${n.file}${n.line ? `:${n.line}` : ""}` : ""}: ${n.text} Then run the tests for that code.`;
      S.sheet = { kind: "fix", html: `<h3>Fix it with an agent</h3><div class="t2">A new agent opens on the PR's branch with this task. It starts when you tap Send.</div>
        <textarea data-fixtask aria-label="The agent's task">${esc(task)}</textarea>
        <div class="row2"><button type="button" class="m-btn" data-close>Cancel</button><button type="button" class="m-btn gold" data-startfix>Start agent</button></div>` };
      S.sheet.start = async () => {
        const text = root.querySelector("[data-fixtask]")?.value.trim();
        if (!text) return;
        const btn = root.querySelector("[data-startfix]");
        if (btn) { btn.disabled = true; btn.textContent = "Starting…"; }
        try {
          const w = await call("review_work", { id: r.id, task: text });
          S.sheet = null;
          await loadPanes();
          S.view = { kind: "agent", id: w.pane };
          S.tab = "agents";
          draw();
          toast(`Agent ready on ${w.branch}${w.push ? "" : " (it can't push)"}. Check the task, then tap Send.`);
        } catch (e) { if (btn) { btn.disabled = false; btn.textContent = "Start agent"; } fail(e); }
      };
      draw();
    }
    async function reviewed(r, i) {
      const s = steps(r)[i];
      try {
        if (!checked(r, s.id)) {
          await call("review_mark", { id: r.id, step: s.id, checked: true });
          haptic();
        }
        await loadReviews();
        S.sel = null;
        const next = i + 1 < steps(r).length ? i + 1 : null;
        S.view = next === null ? { kind: "ov", id: r.id } : { kind: "step", id: r.id, i: next };
        seen(review(r.id), S.view.i);
        draw();
        root.querySelector(".body")?.scrollTo(0, 0);
      } catch (e) { fail(e); }
    }
    // Your place follows you: the desktop opens at the step you were on.
    const seen = (r, i) => { const s = r && steps(r)[i]; if (s) call("review_step_seen", { id: r.id, step: s.id }).catch(() => {}); };
    async function finishSheet(r) {
      S.sheet = { kind: "finish", html: `<h3>Finish review</h3><div class="t2">Loading what goes to GitHub…</div>` };
      draw();
      let p;
      try { p = await call("review_post_preview", { id: r.id }); } catch (e) { S.sheet = null; return fail(e); }
      S.sheet.preview = p;
      S.sheet.event = "COMMENT";
      const paint = () => {
        const drafts = review(r.id)?.drafts || [];
        S.sheet.html = `<h3>Finish review</h3>${p.newer ? `<div class="t2 m-warn">The PR has new commits since this review started.</div>` : ""}
          <div class="t2">${drafts.length ? `${drafts.length} comment${drafts.length === 1 ? "" : "s"}, posted as ${esc(p.login)}` : `No comments. Posted as ${esc(p.login)}.`}</div>${drafts.map((x) => `<div class="m-draft"><div class="t2 m-mono">${esc((x.path || "").split("/").pop())}${x.line ? `:${x.line}` : ""}</div>${esc(x.text)}</div>`).join("")}
          <div class="verdicts">${[["COMMENT", "Comment"], ["APPROVE", "Approve"], ["REQUEST_CHANGES", "Request changes"]].map(([k, l]) => `<button type="button" class="m-btn" data-event="${k}" aria-pressed="${S.sheet.event === k}">${l}</button>`).join("")}</div>
          <textarea data-summary aria-label="Summary" placeholder="Add a summary (optional)">${esc(review(r.id)?.summary || "")}</textarea>
          <div class="row2"><button type="button" class="m-btn" data-close>Cancel</button><button type="button" class="m-btn gold" data-send>Send to GitHub</button></div>`;
      };
      S.sheet.paint = paint;
      S.sheet.send = async () => {
        const btn = root.querySelector("[data-send]");
        if (btn) { btn.disabled = true; btn.textContent = "Sending…"; }
        try {
          await call("review_post", { id: r.id, event: S.sheet.event, summary: root.querySelector("[data-summary]")?.value || "", token: p.token });
          S.sheet = null;
          await loadReviews();
          toast("Review sent to GitHub.");
        } catch (e) { if (btn) { btn.disabled = false; btn.textContent = "Send to GitHub"; } fail(e); }
      };
      paint();
      draw();
    }

    // ---------- Agents (42.5) ----------
    function agentsScreen() {
      const claude = S.panes.filter((p) => p.kind === "claude");
      const name = (p) => p.title || p.repo;
      const needs = claude.filter((p) => p.permit || p.lamp === "needs");
      const rest = claude.filter((p) => !needs.includes(p));
      // Where it works: the repo and the branch, and its pane id last, as the desktop names it.
      const meta = (p) => [p.title && p.title !== p.repo ? p.repo : "", p.branch, p.id].filter(Boolean).map(esc).join(" · ");
      const group = (title, list) => list.length ? `<h2>${title} · ${list.length}</h2>${list.map((p) => `<button type="button" class="card m-agent" data-agent="${esc(p.id)}"><span class="m-line1"><span class="t1 m-ell">${esc(name(p))}</span><span class="m-state st-${esc(p.lamp)}">${esc(stateOf(p))}</span></span>${p.summary ? `<span class="t2 m-sum">${mdi(p.summary)}</span>` : ""}<span class="m-meta m-ell">${meta(p)}</span></button>`).join("")}` : "";
      const head = (p) => `<button type="button" class="m-plain" data-agent="${esc(p.id)}"><span class="t1 m-ell">${esc(name(p))}</span><span class="m-meta m-ell">${meta(p)}</span></button>`;
      const permits = needs.map((p) => p.permit ? permitCard(p, head(p)) : `<article class="permit">${head(p)}<div class="t2 m-sum">${p.summary ? mdi(p.summary) : "It needs you. Open it on the computer."}</div></article>`).join("");
      const working = rest.filter((p) => p.lamp === "working");
      const turn = rest.filter((p) => p.lamp === "turn");
      const other = rest.filter((p) => p.lamp !== "working" && p.lamp !== "turn");
      return hubBar("<h1>Agents</h1>") + `<div class="body">${needs.length ? `<h2 class="m-needs">Needs you · ${needs.length}</h2>${permits}` : ""}${group("Your turn", turn)}${group("Working", working)}${group("Other", other)}${claude.length ? "" : `<div class="m-empty"><div class="t1">No agents yet</div><div class="t2">Start a Claude agent on the computer and it shows up here.</div></div>`}</div>`;
    }
    // The agent's screen (42.5): its last lines, read only, and a box for your message.
    // Lines of Claude Code's own frame: rules and boxes, the prompt, the status footer.
    const CHROME = /^[\s─━│┃┌┐└┘├┤┬┴┼╭╮╯╰═║╔╗╚╝▔▁▏▕\-_]*$|^[\s│]*[❯>][\s│]*$|^\s*(⏵⏵|\? for shortcuts|esc to interrupt)|auto mode|bypass permissions|accept edits on/i;
    const screenLines = (tail) => (tail || []).map(plain).map((l) => l.replace(/^[│┃]\s?|\s?[│┃]$/g, "").trimEnd()).filter((l) => l.trim() && !CHROME.test(l)).slice(-30);
    // AskUserQuestion is a question for you, not a command: it has no Allow that means anything.
    const isQuestion = (permit) => /^AskUserQuestion\b/.test(permit?.summary || "");
    const permitCard = (p, head) => isQuestion(p.permit)
      ? `<article class="permit">${head}<div class="t1">It asks you a question</div><div class="t2">Answer it on the computer. The phone can't answer questions yet.</div></article>`
      : `<article class="permit">${head}<div class="t1">It wants to run</div><pre>${esc(p.permit.summary)}</pre><div class="row2"><button type="button" class="m-btn" data-permit="${esc(p.permit.id)}" data-allow="0">Deny</button><button type="button" class="m-btn gold" data-permit="${esc(p.permit.id)}" data-allow="1">Allow</button></div></article>`;
    const plain = (s) => String(s).replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "").replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
    // Markdown for Claude's messages: code blocks, headings, lists, paragraphs, and
    // inline code and bold. Everything is escaped first; only these tags come back.
    // A list goes on over blank lines and indented lines: a code block or a second
    // paragraph under "1." stays in that item, and "2." after it is still 2.
    function mdx(src) {
      const out = [];
      let list = null;
      let para = [];
      let code = null;
      let gap = false;
      const listHtml = (l) => `<${l.tag}${l.tag === "ol" && l.start !== 1 ? ` start="${l.start}"` : ""}>${l.items.map((x) => `<li>${x.html}${x.sub ? listHtml(x.sub) : ""}</li>`).join("")}</${l.tag}>`;
      const flush = () => { if (list) { out.push(listHtml(list)); list = null; } };
      const endPara = () => { if (para.length) { out.push(`<p>${para.map(mdi).join("<br>")}</p>`); para = []; } };
      const last = () => list.items[list.items.length - 1];
      const block = (c) => {
        const lines = c.lines;
        while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
        const cut = Math.min(...lines.filter((l) => l.trim()).map((l) => /^[ \t]*/.exec(l)[0].length), 1e9);
        const html = `<pre class="m-block"><code>${esc(lines.map((l) => l.slice(cut === 1e9 ? 0 : cut)).join("\n"))}</code></pre>`;
        if (c.inList && list) last().html += html;
        else out.push(html);
      };
      for (const line of String(src ?? "").split("\n")) {
        if (code) {
          if (/^\s*```/.test(line)) { block(code); code = null; } else code.lines.push(line);
          continue;
        }
        const ind = /^\s*/.exec(line)[0].length;
        const fence = /^\s*```/.test(line);
        const item = /^(\s*)(?:([-*•])|(\d+)[.)])\s+(.*)$/.exec(line);
        const h = /^\s*#{1,6}\s+(.*)$/.exec(line);
        if (!line.trim()) { endPara(); gap = true; continue; }
        // Under a list item: indented, or a fence. Anything else at the margin ends the list.
        const under = list && ind >= 2 && !(item && item[1].length <= list.ind);
        if (fence) {
          endPara();
          if (!under) flush();
          code = { lines: [], inList: !!under };
          gap = false;
          continue;
        }
        if (item && under && item[1].length > list.ind) {
          const tag = item[2] ? "ul" : "ol";
          const it = last();
          if (!it.sub || it.sub.tag !== tag) it.sub = { tag, start: +item[3] || 1, ind: item[1].length, items: [] };
          it.sub.items.push({ html: mdi(item[4]) });
        } else if (item) {
          endPara();
          const tag = item[2] ? "ul" : "ol";
          if (list && list.tag !== tag) flush();
          (list ||= { tag, start: +item[3] || 1, ind: item[1].length, items: [] }).items.push({ html: mdi(item[4]) });
        } else if (h) { endPara(); flush(); out.push(`<p class="m-h">${mdi(h[1])}</p>`); }
        else if (under) { const it = last(); it.html += `${gap ? "<br><br>" : "<br>"}${mdi(line.trim())}`; }
        else { flush(); para.push(line); }
        gap = false;
      }
      if (code) block(code);
      endPara();
      flush();
      return out.join("");
    }
    // The conversation: your messages in bubbles, Claude's as text, each tool as one
    // small row that opens on a tap. A permit or a question sits at the end, in the stream.
    const waitingBubbles = (c) => (c.waiting || []).map((x) => `<div class="m-msg you queued"><div class="m-bub">${esc(x).replace(/\n/g, "<br>")}</div><div class="t2 m-q">Sends when it stops</div></div>`).join("");
    const toolState = (x) => (x.output === null || x.output === undefined ? "run" : x.error ? "err" : "ok");
    const toolRow = (x) => {
      const st = toolState(x);
      return `<details class="m-tool ${st}" data-k="${esc(x.id)}"${S.open.has(`tool|${x.id}`) ? " open" : ""}><summary><span class="m-ti" aria-hidden="true">${st === "err" ? "✕" : st === "run" ? "•" : "✓"}</span><span class="m-tl">${esc(x.label)}</span></summary>${x.input ? `<pre class="m-block"><code>${esc(x.input)}</code></pre>` : ""}${x.output ? `<pre class="m-block out"><code>${esc(x.output)}</code></pre>` : ""}</details>`;
    };
    // Three or more tools in a row fold into one "Used 5 tools" row. One that still
    // runs stays out of the fold, so you see what it does now.
    function toolRun(run) {
      const live = run.filter((x) => toolState(x) === "run");
      const done = run.filter((x) => toolState(x) !== "run");
      if (done.length < 3) return run.map(toolRow).join("");
      const errs = done.filter((x) => x.error).length;
      return `<details class="m-tool m-tools ${errs ? "err" : "ok"}" data-k="run-${esc(done[0].id)}"${S.open.has(`tool|run-${done[0].id}`) ? " open" : ""}><summary><span class="m-ti" aria-hidden="true">${errs ? "✕" : "✓"}</span><span class="m-tl">Used ${done.length} tools${errs ? ` · ${errs} failed` : ""}</span></summary><div class="m-toolrun">${done.map(toolRow).join("")}</div></details>` + live.map(toolRow).join("");
    }
    function stream(p) {
      const c = S.chat.get(p.id);
      if (!c) return `<div class="m-empty">Loading…</div>`;
      if (!c.session) {
        const lines = screenLines(p.tail);
        if (!lines.length) return `<div class="m-empty">No chat to show yet.</div>` + waitingBubbles(c);
        return `<div class="t2" style="padding:4px 2px 8px">No chat yet. The last lines from its terminal:</div><pre class="m-screen">${esc(lines.join("\n"))}</pre>` + waitingBubbles(c);
      }
      let rows = "";
      let run = [];
      for (const x of c.items) {
        if (x.kind === "tool") { run.push(x); continue; }
        if (run.length) { rows += toolRun(run); run = []; }
        if (x.kind === "you") rows += `<div class="m-msg you"><div class="m-bub">${mdi(x.text).replace(/\n/g, "<br>")}</div></div>`;
        else if (x.kind === "claude") rows += `<div class="m-msg claude">${mdx(x.text)}</div>`;
      }
      if (run.length) rows += toolRun(run);
      const queued = waitingBubbles(c);
      const more = c.more ? `<div class="t2 m-older">${c.more} earlier message${c.more > 1 ? "s are" : " is"} only on the computer</div>` : "";
      const waiting = ["idle", "turn"].includes(p.lamp) && !p.permit ? promptText(p.tail) : "";
      const busy = workingFor(p.tail);
      const tail = p.permit ? permitCard(p, "")
        : p.lamp === "working" ? `<div class="m-working" aria-live="polite"><span></span><span></span><span></span> Working${busy ? ` · ${esc(busy)}` : ""}</div>`
        : waiting ? `<div class="m-wait"><div class="t2">Typed in its prompt, not sent yet</div><div class="m-bub">${esc(waiting).replace(/\n/g, "<br>")}</div><button type="button" class="m-btn sm gold" data-sayenter>Send</button></div>` : "";
      return more + (rows || `<div class="m-empty">No messages yet.</div>`) + queued + tail;
    }
    // The text in the agent's prompt line (❯), with the lines that follow it up to the
    // rule under the box. The grey "Try …" hint is dim (SGR 2): that is no text.
    function promptText(tail) {
      const raw = tail || [];
      let at = -1;
      for (let k = raw.length - 1; k >= 0; k--) if (plain(raw[k]).trimStart().replace(/^│\s*/, "").startsWith("❯")) { at = k; break; }
      if (at < 0 || /❯[\s\xa0]*(\x1b\[[0-9;]*m)*\x1b\[2m/.test(raw[at])) return "";
      const lines = [plain(raw[at]).replace(/^[\s│]*❯[\s\xa0]*/, "").replace(/\s*│\s*$/, "")];
      for (let k = at + 1; k < raw.length && !CHROME.test(plain(raw[k])); k++) lines.push(plain(raw[k]).replace(/^[\s│]*/, "").replace(/\s*│\s*$/, ""));
      return lines.join("\n").trim();
    }
    // "Working · 10m 1s", from the spinner line "✢ Pontificating… (10m 1s · ↓ 29.0k tokens)".
    function workingFor(tail) {
      for (const l of [...(tail || [])].reverse().map(plain)) {
        const m = /…\s*\((\d+[hms](?:\s+\d+[ms])?)/.exec(l);
        if (m) return m[1];
      }
      return "";
    }
    // A name for the field's hint: one line, so the field stays one line high.
    const short = (t) => (t.length > 24 ? `${t.slice(0, 23).trimEnd()}…` : t);
    function agentScreen(p) {
      // The chat's #123 means the PR of the agent's repo, when one repo has that name.
      const full = [...new Set([...(S.prs?.repos || []), ...S.reviews.map((r) => r.repo)])].filter((r) => r.split("/").pop() === p.repo);
      linkRepo = S.chat.get(p.id)?.repo || (full.length === 1 ? full[0] : null);
      const open = p.lamp !== "ended";
      if (!S.chat.has(p.id)) loadChat(p.id);
      const name = p.title || p.repo;
      const draft = S.drafts[p.id] || "";
      const pend = S.pend[p.id] && draft.trim();
      return `<div class="top m-chathead"><button type="button" class="back" data-go="agents" aria-label="Back">${svg("back")}</button><div class="m-who"><span class="t1">${esc(name)}</span><span class="t2"><span class="dot st-${esc(p.permit ? "needs" : p.lamp)}"></span>${esc(stateOf(p))}${p.branch ? ` · ${esc(p.branch)}` : ""}</span></div></div>${offline()}
        <div class="body m-stream" data-stream>${stream(p)}</div>
        <div class="m-composer">${pend ? `<div class="m-pend" role="status"><span>Sends when it stops</span><button type="button" class="m-link" data-unpend>Cancel</button></div>` : ""}
          <div class="m-field"><textarea data-say rows="1" ${open ? "" : "disabled"} aria-label="Your message to the agent" placeholder="${open ? `Message ${esc(short(name))}` : "This agent has ended"}">${esc(draft)}</textarea>
          <button type="button" class="m-send" data-saysend aria-label="Send" ${open && draft.trim() && !pend ? "" : "disabled"}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button></div></div>`;
    }
    // The conversation comes from the agent's session file, every 3 s while it shows.
    async function loadChat(id) {
      if (S.chatBusy) return;
      S.chatBusy = true;
      let c;
      try { c = await call("pane_chat", { id }); } catch (e) { c = { session: false, items: [], more: 0, error: String(e) }; }
      S.chatBusy = false;
      const old = S.chat.get(id);
      S.chat.set(id, c);
      if (S.view?.kind !== "agent" || S.view.id !== id) return;
      if (old && JSON.stringify(old) === JSON.stringify(c)) return;
      paintStream(!old);
    }
    // Only the stream changes: the field keeps its text, its focus and the keyboard.
    function paintStream(first) {
      const el = root.querySelector("[data-stream]");
      const p = S.panes.find((x) => x.id === S.view?.id);
      linkRepo = S.chat.get(p?.id)?.repo || linkRepo;
      if (!el || !p) return draw();
      const bottom = first || el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      const open = new Set([...el.querySelectorAll("details[open]")].map((x) => x.dataset.k));
      el.innerHTML = stream(p);
      el.querySelectorAll("details").forEach((x) => { if (open.has(x.dataset.k)) x.open = true; });
      if (S.chatTop) { el.scrollTop = 0; S.chatTop = false; }
      else if (bottom) el.scrollTop = el.scrollHeight;
    }
    setInterval(() => { if (S.view?.kind === "agent" && !document.hidden) loadChat(S.view.id); }, 3000);
    async function say(p, text) {
      if (S.sending) return;
      S.sending = true;
      let r;
      try { r = await call("pane_say", { id: p.id, text }); } catch (e) {
        S.sending = false;
        // A hub from before the wait (SPEC 42.5) says no while the agent works. The
        // text stays in the field and goes in by itself when the agent waits.
        if (text && /working|permit|waits for/i.test(String(e?.message || e))) { S.pend[p.id] = true; draw(); return; }
        delete S.pend[p.id];
        return fail(e);
      }
      S.sending = false;
      haptic();
      delete S.pend[p.id];
      // Clear the field only if it still holds what went: you may have typed on.
      if (S.drafts[p.id]?.trim() === text) S.drafts[p.id] = "";
      if (S.view?.kind === "agent" && S.view.id === p.id) {
        const ta = root.querySelector("[data-say]");
        if (ta && ta.value.trim() === text) { ta.value = ""; grow(ta); }
        const b = root.querySelector("[data-saysend]");
        if (b) b.disabled = !ta?.value.trim();
        root.querySelector(".m-pend")?.remove();
      }
      // Your message shows at once; the file catches up.
      const c = S.chat.get(p.id);
      if (text && r?.queued && c) { (c.waiting ||= []).push(text); paintStream(true); }
      else if (text && c?.session) { c.items.push({ kind: "you", text, at: Math.floor(Date.now() / 1000) }); paintStream(true); }
      setTimeout(() => { loadPanes(); if (S.view?.kind === "agent" && S.view.id === p.id) loadChat(p.id); }, 900);
    }
    // A message that waits on the phone goes in once its agent waits for you.
    function pump() {
      for (const id of Object.keys(S.pend)) {
        const p = S.panes.find((x) => x.id === id);
        const text = (S.drafts[id] || "").trim();
        if (!p || !text || p.lamp === "ended") { delete S.pend[id]; continue; }
        if (["idle", "turn"].includes(p.lamp) && !p.permit) say(p, text);
      }
    }
    // The field grows with its text, up to about five lines.
    const grow = (ta) => { ta.style.height = "auto"; if (ta.value) ta.style.height = `${Math.min(ta.scrollHeight, 132)}px`; };

    // ---------- You (42.6) ----------
    function youScreen() {
      const h = S.hub;
      return hubBar("<h1>You</h1>") + `<div class="body"><h2>Linked to</h2><div class="card"><span class="t1">${esc(hubName(h))}</span><span class="t2 m-ell"><span class="dot${h.linked ? " on" : ""} m-inl"></span>${h.linked ? "Linked" : "Offline"}${h.name !== hubName(h) ? ` · ${esc(h.name)}` : ""}${h.version ? ` · ${esc(h.version)}` : ""}</span></div>
        <h2>Appearance</h2><div class="card"><div class="chips" role="radiogroup" aria-label="Light or dark">${[["system", "Same as phone"], ["light", "Light"], ["dark", "Dark"]].map(([k, l]) => `<button type="button" class="m-chip" role="radio" data-theme="${k}" aria-checked="${S.theme === k}" aria-selected="${S.theme === k}">${l}</button>`).join("")}</div></div>
        ${api.unpair ? `<h2>This phone</h2><button type="button" class="card m-danger" data-unpair>Remove this phone</button><div class="t2 m-foot">It stops getting your agents and reviews. You can pair it again from the computer.</div>` : ""}</div>`;
    }
    function unpairSheet() {
      const h = hubName(S.hub);
      S.sheet = { kind: "unpair", html: `<h3>Remove this phone?</h3><div class="t2">It unpairs from ${esc(h)}. To use it again, run <span class="m-mono">sb pair</span> on the computer.</div>
        <div class="row2"><button type="button" class="m-btn" data-close>Cancel</button><button type="button" class="m-btn m-red" data-unpairok>Remove</button></div>` };
      draw();
    }

    // ---------- drawing and input ----------
    function screen() {
      linkRepo = null;
      if (S.view?.kind === "ov") { const r = review(S.view.id); if (r) return overview(r); }
      if (S.view?.kind === "step") { const r = review(S.view.id); if (r) return stepScreen(r, S.view.i); }
      if (S.view?.kind === "agent") { const p = S.panes.find((x) => x.id === S.view.id); if (p) return agentScreen(p); }
      S.view = null;
      return { agents: agentsScreen, reviews: reviewsScreen, prs: prsScreen, you: youScreen }[S.tab]() + tabs();
    }
    function draw() {
      if (S.sheet?.paint) S.sheet.paint();
      const y = root.querySelector(".body")?.scrollTop || 0;
      const typed = root.querySelector(".sheet textarea")?.value;
      // Read before the swap: removing the focused field fires focusout.
      const refocus = sayFocus;
      root.dataset.view = S.view?.kind || S.tab;
      root.dataset.theme = S.theme;
      root.classList.toggle("wide", !!S.wide && S.view?.kind === "step");
      root.innerHTML = screen()
        + (S.sheet ? `<div class="scrim" data-scrim><div class="sheet" role="dialog" aria-modal="true">${S.sheet.html}</div></div>` : "")
        + (S.undo ? `<div class="undo" role="status"><span>${esc(S.undo.text)}</span>${S.undo.undo ? `<button type="button" class="m-btn sm" data-undo>Undo</button>` : ""}</div>` : "");
      const b = root.querySelector(".body");
      if (b) b.scrollTop = y;
      const ta = root.querySelector(".sheet textarea");
      if (ta && typed !== undefined) ta.value = typed;
      const say = root.querySelector("[data-say]");
      if (say) {
        grow(say);
        if (refocus) { say.focus(); say.setSelectionRange(say.value.length, say.value.length); }
      }
      if (S.view?.kind === "agent" && !y) root.querySelector("[data-stream]")?.scrollTo(0, 1e9);
    }
    let sayFocus = false;
    root.addEventListener("focusin", (e) => { if (e.target.matches?.("[data-say]")) sayFocus = true; });
    root.addEventListener("focusout", (e) => { if (e.target.matches?.("[data-say]")) sayFocus = false; });
    const haptic = () => { try { navigator.vibrate?.(10); } catch (_) {} };
    const cur = () => {
      const r = S.view && review(S.view.id);
      return { r, s: r && S.view.kind === "step" ? steps(r)[S.view.i] : null };
    };

    root.addEventListener("click", (e) => {
      const link = e.target.closest?.('a[href^="https://"]');
      if (link) {
        e.preventDefault();
        e.stopPropagation();
        const url = link.getAttribute("href");
        Promise.resolve(call("open_url", { url })).catch(() => { try { window.open(url, "_blank", "noopener"); } catch (_) {} });
        return;
      }
      const t = e.target.closest("button, [data-go]");
      if (!t || t.disabled) {
        if (e.target.matches("[data-scrim]")) { S.sheet = null; draw(); }
        return;
      }
      const d = t.dataset;
      const { r, s } = cur();
      if (d.tab) { S.tab = d.tab; S.view = null; S.sel = null; if (d.tab === "prs" && !S.prs) loadPrs(); if (d.tab === "reviews") loadReviews(); if (d.tab === "agents") loadPanes(); draw(); return; }
      if (d.go) { S.sel = null; if (d.go.startsWith("ov:")) S.view = { kind: "ov", id: d.go.slice(3) }; else { S.view = null; S.tab = d.go; } draw(); return; }
      if (d.repo !== undefined) { S.repo = d.repo; draw(); return; }
      if (d.pr) return prSheet(d.pr);
      if (d.reloadprs !== undefined) { S.prs = null; draw(); loadPrs(); return; }
      if (d.theme) { S.theme = d.theme; saveTheme(d.theme); draw(); return; }
      if (d.close !== undefined) { S.sheet = null; draw(); return; }
      if (d.undo !== undefined) { const u = S.undo?.undo; S.undo = null; draw(); u?.(); return; }
      if (d.openrev) { S.sheet = null; S.view = { kind: "ov", id: d.openrev }; S.tab = "reviews"; draw(); return; }
      if (d.startrev) { S.sheet = null; call("review_open", { url: d.startrev, round_of: null }).then((id) => loadReviews().then(() => { S.view = { kind: "ov", id }; S.tab = "reviews"; draw(); })).catch(fail); return; }
      if (d.step !== undefined && r) { S.view = { kind: "step", id: r.id, i: +d.step }; S.sel = null; seen(r, +d.step); draw(); root.querySelector(".body")?.scrollTo(0, 0); return; }
      if (d.finish !== undefined && r) return finishSheet(r);
      if (d.lens && r) {
        // A pick only records the choice; the take shows it is behind until a restart.
        const l = (r.lenses?.lenses || []).find((x) => x.id === d.lens);
        call("lens_pick", { repo: r.repo, number: r.number, id: d.lens, on: !l?.picked }).then(() => loadReviews()).then(draw).catch(fail);
        return;
      }
      if (d.event && S.sheet?.kind === "finish") { S.sheet.event = d.event; draw(); return; }
      if (d.send !== undefined && S.sheet?.send) return S.sheet.send();
      if (d.agent) { S.view = { kind: "agent", id: d.agent }; S.tab = "agents"; S.chat.delete(d.agent); draw(); return; }
      if (d.saysend !== undefined || d.sayenter !== undefined) {
        const p = S.panes.find((x) => x.id === S.view?.id);
        const text = d.saysend !== undefined ? root.querySelector("[data-say]")?.value.trim() || "" : "";
        if (p && (text || d.sayenter !== undefined)) say(p, text);
        return;
      }
      if (d.permit) { call("permit_answer", { permit: d.permit, allow: d.allow === "1" }).then(() => { haptic(); loadPanes(); }).catch(fail); return; }
      if (d.unpair !== undefined) return unpairSheet();
      if (d.unpairok !== undefined) { S.sheet = null; draw(); api.unpair?.(); return; }
      if (d.reconnect !== undefined) { t.disabled = true; t.textContent = "Trying…"; Promise.resolve(api.reconnect?.()).catch(() => {}).finally(() => setTimeout(draw, 1500)); return; }
      if (d.unpend !== undefined) { if (S.view) delete S.pend[S.view.id]; draw(); return; }
      if (!r || !s) return;
      const i = S.view.i;
      if (d.more) { S.open.add(`${r.id}|${s.id}`); draw(); return; }
      if (d.unfold) { S.open.add(`${r.id}|${s.id}|${d.unfold}`); draw(); return; }
      if (d.line) {
        const [si, side, ln] = d.line.split("|");
        const dd = S.diff.get(`${r.id}|${s.id}|${r.head}`);
        const path = dd.sections[+si].path;
        const n = +ln;
        // A second tap on the same side grows the selection to that line.
        if (S.sel && S.sel.path === path && S.sel.side === side && n !== S.sel.start) S.sel = { path, side, start: Math.min(S.sel.start, n), line: Math.max(S.sel.start, n) };
        else S.sel = S.sel && S.sel.path === path && S.sel.start === n && S.sel.line === n ? null : { path, side, start: n, line: n };
        draw();
        return;
      }
      if (d.unsel !== undefined) { S.sel = null; draw(); return; }
      if (d.comment !== undefined) return commentSheet(r, s);
      if (d.savecomment !== undefined) return S.sheet?.save?.();
      if (d.ask !== undefined) return askSheet(r, s);
      if (d.sendask !== undefined) return S.sheet?.send?.();
      if (d.prev !== undefined) { S.sel = null; S.view = i ? { kind: "step", id: r.id, i: i - 1 } : { kind: "ov", id: r.id }; draw(); return; }
      if (d.reviewed !== undefined) return reviewed(r, i);
      const key = t.closest("[data-key], [data-note]")?.dataset;
      const nk = key?.key || key?.note;
      if (d.addnote !== undefined) return addNote(r, s, nk);
      if (d.dismiss !== undefined) return dismiss(r, nk, true);
      if (d.undismiss !== undefined) return dismiss(r, nk, false);
      if (d.fixnote !== undefined) return fixSheet(r, s, nk);
      if (d.startfix !== undefined) return S.sheet?.start?.();
      if (d.wide !== undefined) { S.wide = !S.wide; draw(); return; }
      if (d.asknote !== undefined) { const n = notesOf(r, s.id, s.take).find((x) => x.key === nk); S.sel = n?.line && n.file ? { path: n.file, side: n.side, start: n.line, line: n.line } : S.sel; return askSheet(r, s, n ? `About this note: “${n.text}” ` : ""); }
    });

    root.addEventListener("toggle", (e) => {
      // An open tool row or fold stays open across every redraw of the chat.
      const t = e.target;
      if (t.matches?.("details.m-tool[data-k]")) S.open[t.open ? "add" : "delete"](`tool|${t.dataset.k}`);
    }, true);
    root.addEventListener("input", (e) => {
      if (e.target.matches("[data-find]")) {
        S.find = e.target.value;
        const at = e.target.selectionStart;
        draw();
        const f = root.querySelector("[data-find]");
        f?.focus();
        f?.setSelectionRange(at, at);
      }
      if (e.target.matches("[data-say]")) {
        if (S.view?.kind === "agent") S.drafts[S.view.id] = e.target.value;
        const b = root.querySelector("[data-saysend]");
        if (b) b.disabled = !e.target.value.trim() || !!root.querySelector(".m-pend");
        // An empty field has nothing to send later.
        if (!e.target.value.trim() && S.view && S.pend[S.view.id]) { delete S.pend[S.view.id]; root.querySelector(".m-pend")?.remove(); }
        grow(e.target);
      }
    });

    // Swipes: a row follows the finger; past 80 px it acts. Every swipe also has a button.
    let drag = null;
    root.addEventListener("pointerdown", (e) => {
      const row = e.target.closest("[data-swipe]");
      if (!row || e.target.closest("textarea")) return;
      drag = { row, x: e.clientX, y: e.clientY, dx: 0, live: false };
    });
    root.addEventListener("pointermove", (e) => {
      if (!drag) return;
      drag.dx = e.clientX - drag.x;
      if (!drag.live && Math.abs(drag.dx) > 12 && Math.abs(drag.dx) > Math.abs(e.clientY - drag.y)) { drag.live = true; drag.row.classList.add("drag"); }
      const card = drag.row.querySelector(":scope > .card");
      if (drag.live && card) card.style.transform = `translateX(${drag.dx}px)`;
    });
    const end = () => {
      if (!drag) return;
      const { row, dx, live } = drag;
      drag = null;
      row.classList.remove("drag");
      const card = row.querySelector(":scope > .card");
      if (card) card.style.transform = "";
      if (!live || Math.abs(dx) < 80) return;
      const kind = row.dataset.swipe;
      const { r, s } = cur();
      if (kind === "note" && r && s) return dx > 0 ? addNote(r, s, row.dataset.key) : dismiss(r, row.dataset.key, true);
      if (kind === "step" && r && dx < 0) return reviewed(r, S.view.i);
    };
    root.addEventListener("pointerup", end);
    root.addEventListener("pointercancel", () => { if (drag) { drag.row.classList.remove("drag"); const c = drag.row.querySelector(":scope > .card"); if (c) c.style.transform = ""; } drag = null; });
    // A tap on a swiped row is no tap.
    root.addEventListener("click", (e) => { if (e.target.closest(".drag")) e.stopPropagation(); }, true);

    // ---------- the hub's events ----------
    api.listen?.("review", (e) => {
      const v = e.payload ?? e;
      if (!v?.id) return;
      const at = S.reviews.findIndex((r) => r.id === v.id);
      if (v.kind === "local") return;
      if (at < 0) S.reviews.push(v); else S.reviews[at] = v;
      draw();
    });
    api.listen?.("review_closed", (e) => { const id = e.payload ?? e; S.reviews = S.reviews.filter((r) => r.id !== (id.id || id)); draw(); });
    api.listen?.("panes", (e) => {
      const v = e.payload ?? e;
      if (!Array.isArray(v)) return loadPanes();
      S.panes = v;
      pump();
      // A full draw keeps the field: its text is in S.drafts, and draw gives the focus back.
      const el = root.querySelector("[data-stream]");
      const bottom = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      draw();
      if (S.view?.kind === "agent" && bottom) root.querySelector("[data-stream]")?.scrollTo(0, 1e9);
    });

    // A link opens a screen: #agents, #reviews, #prs, #you, #agent/<id>[/top],
    // #review/<id or PR number> (the overview) or #review/<id>/<step number from 1>.
    // Notices and tests use it.
    function route() {
      const [what, id, n, part] = decodeURIComponent(location.hash.slice(1)).split("/");
      if (["agents", "reviews", "prs", "you"].includes(what)) { S.tab = what; S.view = null; if (what === "prs" && !S.prs) loadPrs(); }
      else if (what === "agent" && id) {
        S.tab = "agents";
        S.view = { kind: "agent", id };
        S.chat.delete(id);
        S.chatTop = n === "top";
      }
      else if (what === "review" && id) {
        // By its id, or by the PR's number: #review/10566/2.
        const rid = (review(id) || S.reviews.find((r) => String(r.number) === id))?.id || id;
        S.tab = "reviews";
        S.view = n ? { kind: "step", id: rid, i: Math.max(0, +n - 1) } : { kind: "ov", id: rid };
      }
      else return;
      S.sel = null;
      draw();
      // #review/<id>/<n>/notes: the note cards, once the lines are in.
      if (part === "notes") setTimeout(() => root.querySelector("#notes")?.scrollIntoView(), 300);
    }
    window.addEventListener("hashchange", route);

    // The link: down shows the strip; back up loads what may have changed meanwhile.
    function setHub(h) {
      const was = S.hub.linked;
      S.hub = { ...S.hub, ...h };
      if (S.hub.linked && !was) { S.hub.seen = null; loadPanes(); loadReviews(); if (S.prs) loadPrs(); }
      draw();
    }
    api.listen?.("link", (e) => {
      const v = e.payload ?? e;
      if (typeof v?.up !== "boolean" || v.up === S.hub.linked) return;
      setHub({ linked: v.up, seen: v.up ? null : "just now" });
    });

    loadPanes();
    loadReviews().then(route);
    draw();
    return { root, setHub, state: S };
  }
  window.SBM = { mount };

  // On a phone the screens come up with the link, over the desktop page. The mount is
  // here (web/phone.js does pairing and the link only). A page that has them already
  // gets no second copy.
  let ui = null;
  const linkOf = (l) => ({ name: l?.host || l?.hub || "hub", linked: l?.up !== false, version: l?.version });
  function onPhone(link) {
    if (ui) return ui.setHub(linkOf(link));
    const T = window.__TAURI__;
    if (!T) return;
    const el = document.createElement("div");
    el.id = "sbm";
    document.body.appendChild(el);
    document.body.classList.add("sbm-on");
    ui = mount(el, {
      call: (cmd, args) => (window.SBPhone?.call || T.core.invoke)(cmd, args),
      listen: (ev, fn) => T.event.listen(ev, fn),
      hub: linkOf(link),
      unpair: () => T.core.invoke("phone_unpair").then(() => location.reload()),
      reconnect: () => T.core.invoke("link_reconnect"),
    });
  }
  // A paired phone whose link is down at the start still gets its screens, with the
  // strip that says so, not the desktop page. It waits a moment: the link may be
  // on its way up.
  if (window.__TAURI__?.core) setTimeout(() => {
    if (ui) return;
    window.__TAURI__.core.invoke("link_state").then((st) => {
      if (!ui && st?.phone && st.paired && !st.up) onPhone(st);
    }).catch(() => {});
  }, 4000);
  if (window.SBPhone?.ready) window.SBPhone.ready(onPhone);
  else document.addEventListener("sb:phone-ready", (e) => onPhone(e.detail));
})();
