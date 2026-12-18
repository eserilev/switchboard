// Today (SPEC 39): what needs you on GitHub, ranked. The hub fetches and ranks;
// this file draws the list and sends Done, Later and Undo.

(() => {
  const { S, call, invoke, listen, esc, toast, setTab, $ } = window.SB;
  // A PR or issue name as a link to GitHub, and `#123` in a line as links too.
  const ghA = (url, text) => (url ? `<a class="ghpr" href="${esc(url)}" title="Open on GitHub">${esc(text)}</a>` : esc(text));
  const lineLinks = (text, repo) => (window.SB.prLinks ? window.SB.prLinks(text, repo) : esc(text));
  const load = (k) => { try { return localStorage.getItem(`sb.today.${k}`); } catch (_) { return null; } };
  const save = (k, v) => { try { localStorage.setItem(`sb.today.${k}`, v); } catch (_) {} };

  // `sel`: the key of the selected row. `later`: the row whose Later menu is open.
  // `undo`: the last Done or Later, to take back. `g`: Leader-free `g` waits for a number.
  const D = { job: load("job") || "Everything", v: null, sel: null, later: null, undo: null, g: false, busy: false, fresh: 0, menu: null, form: null,
    // `mode`: the list ("list") or the board of your open PRs ("board"). `b`: the board.
    mode: ["board", "watch"].includes(load("mode")) ? load("mode") : "list", b: null, w: null, bbusy: {}, wadd: "" };
  const view = () => $("#view-today");
  const keyOf = (i) => `${i.repo.toLowerCase()}#${i.number}#${i.section === "changed" ? "c" : ""}`;
  // Now (39.16) first: the items that move your goals most. They are not in their sections.
  const rows = () => (D.v ? [...(D.v.now || []), ...D.v.sections.flatMap((s) => s.items)] : []);
  const byKey = (k) => rows().find((i) => keyOf(i) === k) || (D.v ? [...D.v.done, ...D.v.later, ...(D.v.hidden || [])].find((i) => keyOf(i) === k) : null);
  // What Claude made of your notes for one item, in words (39.12).
  const claudeSays = (c) => c ? `${c.act === "hide" ? "Hidden" : c.act === "up" ? "Moved up" : "Moved down"} by Claude, from your notes: ${c.why}` : "";
  // `name#N`, or `owner/name#N` when two repos on the list share a name.
  const short = (r) => r.split("/").pop().toLowerCase();
  const name = (i) => {
    if (!D.v?.many_repos) return `#${i.number}`;
    const all = new Set([...rows(), ...D.v.done, ...D.v.later, ...(D.v.hidden || [])].map((x) => x.repo));
    const shared = [...all].some((r) => r !== i.repo && short(r) === short(i.repo));
    return `${shared ? i.repo : i.repo.split("/").pop()}#${i.number}`;
  };
  const ago = (t) => {
    const s = Math.max(0, Date.now() / 1000 - t);
    return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
  };
  const when = (t) => new Date(t * 1000).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
  const startOfDay = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime() / 1000; };

  // The Later times: 9:00 tomorrow, 9:00 next Monday, and a week from now at 9:00.
  function laterTimes() {
    const at9 = (d) => { d.setHours(9, 0, 0, 0); return Math.floor(d.getTime() / 1000); };
    const t = new Date(); t.setDate(t.getDate() + 1);
    const m = new Date(); m.setDate(m.getDate() + (((8 - m.getDay()) % 7) || 7));
    const w = new Date(); w.setDate(w.getDate() + 7);
    return [["Tomorrow morning", at9(t)], ["Monday morning", at9(m)], ["In a week", at9(w)]];
  }

  async function refresh() {
    const remote = window.SB.LINK?.remote;
    const same = () => remote === window.SB.LINK?.remote;
    try {
      const v = await invoke("today", { job: D.job });
      if (!same()) return;
      D.v = v;
      D.job = D.v.job;
    } catch (e) {
      if (!same()) return;
      D.v = D.v || null;
      toast(e);
    }
    if (D.v && !byKey(D.sel)) D.sel = rows()[0] ? keyOf(rows()[0]) : null;
    if (D.mode === "board") {
      try { D.b = await call("today_board"); } catch (e) { toast(e); }
    }
    if (D.mode === "watch") {
      try { D.w = await call("today_watching"); } catch (e) { toast(e); }
    }
    if (S.tab === "today") draw();
    window.SB.drawTabs();
  }
  let queued = null;
  const soon = () => { clearTimeout(queued); queued = setTimeout(refresh, 150); };
  listen("today", () => { if (S.tab === "today" || D.v) soon(); });

  // ---------- drawing ----------

  const SECTION = { fresh: "New reports", mine: "Your PRs", ci: "CI failing", reviews: "Reviews", pool: "Open to review", area: "In your area", assigned: "For you", triage: "Needs triage", waiting: "Waiting on the team", poc: "Proofs of concept", changed: "What changed" };

  // A report's severity as a chip (SPEC 39.13): its color comes from its name.
  const SEV_CLASS = { critical: "crit", high: "high", medium: "med", low: "low", informational: "info", info: "info" };
  const sevChip = (i) => i.severity ? `<span class="tdsev sev-${SEV_CLASS[i.severity.toLowerCase()] || "other"}">${esc(i.severity)}</span>` : "";

  // An item's goal (39.16): the goal's place in a dot, and the effect.
  const EFFECT = { blocks: "Blocks", moves: "Moves", related: "Related" };
  const goalDot = (place) => `<span class="gldot g${Math.min(place, 4)}" aria-hidden="true">${place}</span>`;
  const goalChip = (i) => i.goal ? `<span class="tdgoal" title="${esc(`${EFFECT[i.goal.effect]} goal ${i.goal.place}: ${i.goal.name}`)}">${goalDot(i.goal.place)}<span class="gleff e-${esc(i.goal.effect)}">${EFFECT[i.goal.effect]}</span><span class="sr">goal ${i.goal.place}</span></span>`
    : i.not_now ? `<span class="tdtag" title="Not now: ${esc(i.not_now)}">not now</span>` : "";
  function rowHTML(i, from) {
    const k = keyOf(i);
    const tags = goalChip(i) + sevChip(i) + i.tags.map((t) => `<span class="tdtag${t === "came back" ? " back" : ""}">${esc(t)}</span>`).join("") + (from ? `<span class="tdtag">${esc(from)}</span>` : "");
    return `<div class="tdrow${D.sel === k ? " sel" : ""}" data-k="${esc(k)}" role="option" aria-selected="${D.sel === k}">
      <button class="tdcheck" type="button" data-act="done" title="Done (x)" aria-label="Mark ${esc(name(i))} done"></button>
      <span class="tdname">${ghA(i.url, name(i))}</span>
      <span class="tdline">${lineLinks(i.line, i.repo)}<small>${esc(i.title)}</small></span>
      <span class="tdtags">${tags}</span>
    </div>`;
  }

  // Don't do is a Later that never ends (SPEC 39.2): the hub keeps it as `later_until`
  // at the end of year 9999, so Undo and Bring back work as for Later.
  const NEVER = 253402300799;
  const never = (i) => (i.later_until || 0) >= NEVER;

  function panelHTML(i) {
    if (!i) return `<div class="tdempty">Pick a row to see why it is here.</div>`;
    const hidden = i.done_at || i.later_until;
    const back = i.came_back ? `<div class="tdback">${esc(i.came_back)}</div>` : "";
    const detail = i.detail.length ? `<h3>What it found</h3><ul>${i.detail.map((d) => `<li>${lineLinks(d, i.repo)}</li>`).join("")}</ul>` : "";
    const reasons = i.reasons.length > 1 ? `<ul class="tdreasons">${i.reasons.map((r) => `<li>${lineLinks(r.line, i.repo)}</li>`).join("")}</ul>` : "";
    const later = D.later === keyOf(i)
      ? `<div class="tdlater" role="menu">${laterTimes().map(([l, t], n) => `<button class="btn" type="button" data-later="${t}"><kbd>${n + 1}</kbd> ${esc(l)}<small>${esc(when(t))}</small></button>`).join("")}</div>` : "";
    const acts = hidden
      ? `<button class="btn" type="button" data-act="back">Bring back now</button>`
      : `<div class="tdacts"><button class="btn" type="button" data-act="done">Done <kbd>x</kbd></button><button class="btn" type="button" data-act="later" aria-expanded="${D.later === keyOf(i)}">Later <kbd>l</kbd></button><button class="btn" type="button" data-act="skip">Don't do <kbd>n</kbd></button></div>
         <p class="tdnote">Done hides it until someone else acts on the PR. Later hides it until a time you pick. Don't do hides it for good, until you bring it back.</p>${later}`;
    return `${back}
      <div class="tdph"><span class="tdname">${ghA(i.url, `${i.repo}#${i.number}`)}</span>${sevChip(i)}${i.issue ? `<span class="tdtag">issue</span>` : ""}</div>
      <h2 class="tdtitle">${esc(i.title)}</h2>
      <p class="tdtodo">${lineLinks(i.line, i.repo)}</p>
      ${detail}
      ${i.claude ? `<p class="tdclaude">${esc(claudeSays(i.claude))}</p>` : ""}
      ${goalPanel(i)}
      <h3>Why it is here</h3><p class="tdwhy">${esc(i.why || "")}</p>${reasons}
      ${i.claude?.act === "hide" ? `<p class="tdnote">To show it again, forget the note that hid it, or tell Claude it matters.</p>` : acts}
      <div class="tdlinks">
        <button class="linkish" type="button" data-act="open">Open on GitHub <kbd>o</kbd></button>
        <button class="linkish" type="button" data-act="task">Make a task <kbd>t</kbd></button>
        ${i.issue ? "" : `<button class="linkish" type="button" data-act="review">Start review <kbd>r</kbd></button>`}
        ${i.issue ? "" : `<button class="linkish" type="button" data-act="watch">${(D.v?.watched || []).includes(`${i.repo.toLowerCase()}#${i.number}`) ? "Stop watching" : "Watch this PR"}</button>`}
        <button class="linkish" type="button" data-act="about">Tell Claude about this one</button>
      </div>`;
  }

  // The goal of the selected item, and the fix: another goal, no goal, or back to
  // what the hints and Claude say (39.16).
  function goalPanel(i) {
    const goals = D.v?.goals || [];
    if (!goals.length || i.section === "changed") return "";
    const m = i.goal;
    const by = m ? { hint: "a hint", claude: "Claude", you: "you" }[m.by] : "";
    const head = m ? `<p class="tdgoalp">${goalDot(m.place)}<span><b class="gleff e-${esc(m.effect)}">${EFFECT[m.effect]}</b> goal ${m.place}: ${esc(m.name)}${m.why ? `<small>${esc(m.why)}</small>` : ""}<small>By ${by}. +${m.boost} to the rank.</small></span></p>`
      : `<p class="tdgoalp none">${i.not_now ? `Not now: it is about ${esc(i.not_now)}.` : "No goal. It ranks by its rule alone."}</p>`;
    const opts = `<option value="">No goal</option>${goals.map((g) => `<option value="${g.id}"${m?.id === g.id ? " selected" : ""}>${g.place}. ${esc(g.name)}</option>`).join("")}`;
    const effs = Object.entries(EFFECT).map(([k, t]) => `<option value="${k}"${(m?.effect || "moves") === k ? " selected" : ""}>${t}</option>`).join("");
    const fix = `<div class="tdgfix"><label>Goal <select data-gfix="goal" aria-label="The goal of ${esc(name(i))}">${opts}</select></label><label>Effect <select data-gfix="effect" aria-label="What it does for the goal"${m ? "" : " disabled"}>${effs}</select></label>${m?.by === "you" ? `<button class="linkish" type="button" data-gfix-clear>Let Claude decide</button>` : ""}</div>`;
    return `<h3>Goal</h3>${head}<details class="tdgwrong"${m?.by === "you" ? " open" : ""}><summary>Wrong goal?</summary>${fix}<p class="tdnote">Your fix wins over the hints and Claude, for this item.</p></details>`;
  }
  async function goalFix(i, change) {
    if (!i) return;
    const panel = view()?.querySelector(".tdgfix");
    const goal = change === "clear" ? null : Number(panel?.querySelector('[data-gfix="goal"]')?.value) || null;
    const effect = panel?.querySelector('[data-gfix="effect"]')?.value || "moves";
    try { await call("today_goal_fix", { repo: i.repo, number: i.number, goal, effect, clear: change === "clear" }); } catch (e) { return toast(e); }
    await refresh();
  }

  // The goal strip (39.16): a view for each goal, across repos and jobs.
  function goalsHTML(v) {
    const goals = v.goals || [];
    const chips = goals.map((g) => `<button class="tdgview" type="button" data-job="goal:${g.id}" aria-current="${v.job === `goal:${g.id}` ? "page" : "false"}" title="${esc(`Goal ${g.place}: ${g.name}. ${g.count} open across ${g.repos} ${g.repos === 1 ? "repo" : "repos"}.`)}">${goalDot(g.place)}${esc(g.name)}<small>${g.deadline ? `by ${esc(g.deadline)} · ` : ""}${g.count}</small></button>`).join("");
    const nn = (v.not_now || []).length ? `<span class="tdgnn">Not now: ${esc(v.not_now.map((n) => n.name).join(" · "))}</span>` : "";
    const status = v.goal_judging ? `<span class="tdbusy">Claude is matching items to your goals…</span>` : v.goal_error ? `<span class="tdbad" role="alert">${esc(v.goal_error)}</span>` : "";
    const inGoal = String(v.job).startsWith("goal:");
    const back = inGoal ? `<button class="linkish" type="button" data-job="${esc(D.lastJob || "Everything")}">Back to ${esc(D.lastJob || "Everything")}</button>` : "";
    return `<div class="tdgoals" role="group" aria-label="Goals"><span class="tdglab">Goals</span>${chips || `<span class="tdgnn">No goals yet. Today ranks by its rules alone.</span>`}
      <button class="btn" type="button" data-goalnew>+ New goal with Claude</button><button class="linkish" type="button" data-goaledit>Edit goals</button>${back}${nn}${status}</div>`;
  }

  // ---------- the board of your open PRs ----------

  const GROUPS = [["fix", "Needs you", "Something waits on you: fix it, answer, or rebase."], ["ready", "Ready to merge", "Approved, and CI passes."],
    ["waiting", "Waiting on reviewers", "Nothing to do but wait, or ask someone."], ["draft", "Drafts", "Not ready for review yet."],
    ["done", "Finished", "Merged or closed. Stop watching when you are done with it."]];
  // The cards of the view that shows: the board of your PRs, or the watch list.
  const cardsOf = (src) => (src === "w" ? D.w : D.b)?.cards || [];
  const keyOfCard = (c) => `${c.repo.toLowerCase()}#${c.number}`;
  const prName = (c) => `${c.repo.split("/").pop()}#${c.number}`;
  const isWatched = (c) => (D.b?.watched || D.w?.cards?.map(keyOfCard) || []).includes(keyOfCard(c));
  const days = (n) => (n === 0 ? "today" : n === 1 ? "1 day" : `${n} days`);
  function ciChip(c) {
    if (c.ci === "failing") return `<span class="bdchip bad" title="${esc(c.failing.join(", "))}">CI fails${c.failing.length > 1 ? ` (${c.failing.length})` : ""}</span>`;
    if (c.ci === "running") return `<span class="bdchip run">CI running</span>`;
    if (c.ci === "passing") return `<span class="bdchip ok">CI passes</span>`;
    return "";
  }
  function reviewChip(c) {
    if (c.changes_by.length) return `<span class="bdchip bad">Changes asked by ${esc(c.changes_by.join(", "))}</span>`;
    if (c.approved_by.length) return `<span class="bdchip ok">Approved by ${esc(c.approved_by.join(", "))}</span>`;
    if (c.requested.length) return `<span class="bdchip">Waiting on ${esc(c.requested.join(", "))}</span>`;
    return c.draft ? "" : `<span class="bdchip">No reviewer yet</span>`;
  }
  // Claude's summary of the PR: the take of its Switchboard review (SPEC 11).
  function takeHTML(c, n, src) {
    const r = c.review;
    if (D.bbusy[`sum${src}${n}`]) return `<div class="bdtake wait">Starting a review…</div>`;
    if (!r) return `<div class="bdtake none"><span>No summary yet.</span><button class="btn" type="button" data-bact="summary" data-src="${src}" data-n="${n}">Summarize with Claude</button></div>`;
    if (["fetching", "writing", "updating"].includes(r.status)) return `<div class="bdtake wait">Claude is reading the PR… <button class="linkish" type="button" data-bact="review" data-src="${src}" data-n="${n}">Open review</button></div>`;
    if (r.status === "error") return `<div class="bdtake none"><span>The review stopped with an error.</span><button class="linkish" type="button" data-bact="review" data-src="${src}" data-n="${n}">Open review</button></div>`;
    const verdict = { good: "no problems found", change: "needs a change", question: "has a question" }[r.verdict] || r.verdict || "";
    return `<div class="bdtake"><div class="bdtakeh">Claude${verdict ? ` · ${esc(verdict)}` : ""}<span>${r.notes ? `${r.notes} ${r.notes === 1 ? "note" : "notes"} · ` : ""}${r.steps} steps · round ${r.round}</span></div>
      <p>${r.summary ? lineLinks(r.summary, c.repo) : "The review has no summary yet."}</p>
      <button class="linkish" type="button" data-bact="review" data-src="${src}" data-n="${n}">Open review</button></div>`;
  }
  function cardHTML(c, n, src = "b") {
    const state = c.state === "MERGED" ? `<span class="bdchip ok">Merged</span>` : c.state === "CLOSED" ? `<span class="bdchip">Closed</span>` : "";
    const by = c.mine ? "" : `<span class="bdchip">by ${esc(c.author)}</span>`;
    const chips = [state, by, c.state === "OPEN" ? ciChip(c) : "", c.conflict ? `<span class="bdchip bad">Conflicts</span>` : "", reviewChip(c),
      c.open_threads ? `<span class="bdchip warn">${c.open_threads} open ${c.open_threads === 1 ? "thread" : "threads"}</span>` : "", c.in_queue ? `<span class="bdchip ok">In the merge queue</span>` : ""].join("");
    const todo = c.state !== "OPEN" ? "" : c.todo.length ? `<ul class="bdtodo">${c.todo.map((t) => `<li>${lineLinks(t, c.repo)}</li>`).join("")}</ul>` : `<p class="bdnone">Nothing waits on you.</p>`;
    const busy = D.bbusy[`fix${src}${n}`];
    const fix = c.mine && c.state === "OPEN" && c.todo.length && c.group !== "ready" ? `<button class="btn primary" type="button" data-bact="fix" data-src="${src}" data-n="${n}"${busy ? " disabled" : ""}>${busy ? "Starting…" : "Fix with an agent"}</button>` : "";
    const watch = src === "w" ? `<button class="btn" type="button" data-bact="unwatch" data-src="${src}" data-n="${n}">Stop watching</button>`
      : `<button class="btn" type="button" data-bact="${isWatched(c) ? "unwatch" : "watch"}" data-src="${src}" data-n="${n}">${isWatched(c) ? "Watching" : "Watch"}</button>`;

    return `<article class="bdcard g-${esc(c.group)}">
      <div class="bdhead"><span class="tdname">${ghA(c.url, prName(c))}</span><span class="bdmeta">${c.size} ${c.size === 1 ? "line" : "lines"} · open ${esc(days(c.age_days))} · quiet ${esc(days(c.quiet_days))}</span></div>
      <h3 class="bdtitle">${ghA(c.url, c.title)}</h3>
      <div class="bdchips">${chips}</div>
      ${todo}
      ${c.state === "OPEN" ? takeHTML(c, n, src) : ""}
      <div class="bdacts">${fix}<button class="btn" type="button" data-bact="open" data-src="${src}" data-n="${n}">Open on GitHub</button>${watch}</div>
    </article>`;
  }
  function boardHTML() {
    const b = D.b;
    if (!b) return `<div class="tdwait">Loading your open PRs…</div>`;
    if (!b.cards.length) return `<div class="tdall">${b.loaded ? "You have no open PRs." : "Loading your open PRs…"}</div>`;
    const counts = GROUPS.map(([g, t]) => [g, t, b.cards.filter((c) => c.group === g).length]).filter(([, , k]) => k)
      .map(([g, t, k]) => `${k} ${g === "draft" ? (k === 1 ? "draft" : "drafts") : t.toLowerCase()}`).join(" · ");
    return `<p class="bdsum">${b.cards.length} open ${b.cards.length === 1 ? "PR" : "PRs"}: ${esc(counts)}.</p>` + GROUPS.map(([g, title, hint]) => {
      const list = b.cards.map((c, n) => [c, n]).filter(([c]) => c.group === g);
      return list.length ? `<section class="bdgroup"><h2>${esc(title)} <span>${list.length}</span></h2><p class="bdhint">${esc(hint)}</p><div class="bdgrid">${list.map(([c, n]) => cardHTML(c, n)).join("")}</div></section>` : "";
    }).join("");
  }
  function watchHTML() {
    const w = D.w;
    const add = `<form class="bdadd" id="bdadd"><input id="bdaddin" type="text" autocomplete="off" aria-label="A PR to watch" placeholder="Paste a PR link, or owner/repo#123" value="${esc(D.wadd)}"><button class="btn primary" type="submit">Watch</button></form>`;
    if (!w) return add + `<div class="tdwait">Loading your watch list…</div>`;
    const missing = w.missing?.length ? `<p class="bdhint">Loading: ${esc(w.missing.join(", "))}.</p>` : "";
    if (!w.cards.length) return add + missing + (w.missing?.length ? "" : `<div class="tdall">You watch no PRs yet. Add one above, or press Watch on a card or a row.</div>`);
    const waits = w.cards.filter((c) => c.group === "fix").length;
    return add + `<p class="bdsum">${w.cards.length} watched ${w.cards.length === 1 ? "PR" : "PRs"}${waits ? `, ${waits} ${waits === 1 ? "waits" : "wait"} on you` : ""}.</p>${missing}` + GROUPS.map(([g, title, hint]) => {
      const list = w.cards.map((c, n) => [c, n]).filter(([c]) => c.group === g);
      const t = g === "waiting" ? "Waiting on others" : g === "fix" ? "Waits on you" : title;
      return list.length ? `<section class="bdgroup"><h2>${esc(t)} <span>${list.length}</span></h2><div class="bdgrid">${list.map(([c, n]) => cardHTML(c, n, "w")).join("")}</div></section>` : "";
    }).join("");
  }
  async function watch(pr, on) {
    try { await call("today_watch", { pr, on }); } catch (e) { toast(e); return false; }
    toast(on ? `Watching ${pr}.` : `Stopped watching ${pr}.`);
    await refresh();
    return true;
  }
  async function boardAct(act, c, n, src = "b") {
    if (!c) return;
    if (act === "open") return invoke("open_url", { url: c.url }).catch(toast);
    if (act === "watch" || act === "unwatch") return watch(`${c.repo}#${c.number}`, act === "watch");
    if (act === "review" && c.review) { await window.SB.refreshReviews?.(); return setTab(c.review.id); }
    if (act === "summary") {
      D.bbusy[`sum${src}${n}`] = true; draw();
      try {
        const id = await call("review_open", { url: c.url, roundOf: null });
        await window.SB.refreshReviews?.();
        toast(`Claude is reading ${prName(c)}. Its summary shows here when it is done.`);
        void id;
      } catch (e) { toast(e); }
      delete D.bbusy[`sum${src}${n}`];
      return refresh();
    }
    if (act === "fix") {
      const task = [`Fix PR #${c.number} (${c.title}).`, ...c.todo, ...c.detail].join("\n");
      D.bbusy[`fix${src}${n}`] = true; draw();
      try {
        const w = await call("pr_work", { repo: c.repo, number: c.number, title: c.title, task });
        await window.SB.refreshPanes();
        window.SB.expand(w.pane);
        toast(w.note || `${w.reused ? "The agent works in the worktree that has" : "New worktree on"} ${w.branch}${w.push ? `, pushes to ${w.push}` : ", cannot push"}. Send the task in its prompt.`);
      } catch (e) { toast(e); }
      delete D.bbusy[`fix${src}${n}`];
      draw();
    }
  }

  function draw() {
    const el = view();
    if (!el) return;
    const v = D.v;
    if (!v) {
      el.innerHTML = `<header class="head"><h1 class="htitle">Today</h1></header><div class="tdwait">Loading what needs you on GitHub…</div>`;
      return;
    }
    // A job of your own has a ⋯ menu; + adds a job (SPEC 39.13.4).
    const tabs = v.jobs.map((j, n) => {
      const tab = `<button class="tdjob" type="button" data-job="${esc(j.name)}" aria-current="${j.name === v.job ? "page" : "false"}" title="${esc(j.name)} (g ${n + 1})">${esc(j.name)}<span class="nc">${j.count || ""}</span></button>`;
      if (n === 0) return tab;
      return `<span class="tdjobw">${tab}<button type="button" class="tdjmore" data-jmenu="${esc(j.name)}" aria-label="${esc(j.name)}: more" aria-haspopup="menu" aria-expanded="${D.menu === j.name}">⋯</button></span>`;
    }).join("") + `<button type="button" class="tdjadd" data-addjob aria-label="Add a job" title="Add a job">+</button>`;
    // The job menu floats over the page, under its ⋯: inside the strip of tabs,
    // which scrolls, it was cut off and gave the strip scroll bars.
    const jobMenu = D.menu && v.jobs.some((j) => j.name === D.menu) ? `<div class="tdjmenu" role="menu" aria-label="${esc(D.menu)}"><button type="button" role="menuitem" data-jact="edit">Edit job…</button><button type="button" role="menuitem" data-jact="refresh">Refresh this job</button><button type="button" role="menuitem" class="danger" data-jact="remove">Remove job</button><span class="tk-info">Remove takes the job out of the config. The repo's rules stay.</span></div>` : "";
    const shown = rows();
    const doneToday = v.done.filter((i) => (i.done_at || 0) >= startOfDay()).length;
    const total = shown.length + doneToday;
    const pct = total ? Math.round((doneToday / total) * 100) : 100;
    const meta = [v.login ? `as ${esc(v.login)}` : "", v.refreshing ? "refreshing…" : v.updated ? `updated ${ago(v.updated)}` : ""].filter(Boolean).join(" · ");
    const inGoal = String(v.job).startsWith("goal:");
    const goalName = inGoal ? (v.goals || []).find((g) => `goal:${g.id}` === v.job)?.name : "";
    const nowSec = (v.now || []).length ? `<section class="tdsec tdnow"><h2>Now <span>${v.now.length}</span><small>${inGoal ? `What moves ${esc(goalName || "this goal")} most` : "What moves your goals most, from every section"}</small></h2><div role="listbox" aria-label="Now">${v.now.map((i) => rowHTML(i, SECTION[i.section])).join("")}</div></section>` : "";
    const sections = nowSec + v.sections.filter((s) => s.items.length).map((s) => `<section class="tdsec"><h2>${esc(s.title)} <span>${s.items.length}</span></h2><div role="listbox" aria-label="${esc(s.title)}">${s.items.map((i) => rowHTML(i)).join("")}</div></section>`).join("");
    const none = Array.isArray(v.picked) && !v.picked.length;
    const unread = v.unread || [];
    const empty = none ? `<div class="tdall">Today reads only the repos you pick, and you have picked none. <button class="btn" type="button" data-addjob>Pick a repo</button></div>`
      : !v.loaded ? `<div class="tdwait">${v.error ? "" : "Loading what needs you on GitHub…"}</div>`
      : unread.length && !shown.length ? `<div class="tdwait">${v.refreshing ? `Fetching ${esc(unread.join(", "))} from GitHub…` : `${esc(unread.join(", "))} is not fetched yet. <button class="btn" type="button" data-unread>Refresh</button>`}</div>`
      : shown.length ? "" : v.refreshing ? `<div class="tdwait">Fetching from GitHub…</div>` : `<div class="tdall">All done for today.</div>`;
    // Rows of other repos show, but this job also waits for a repo it never read.
    // The list of hours ago can name a PR that merged since: say so on top of it.
    const old = v.loaded && v.updated && Date.now() / 1000 - v.updated > 3600;
    const oldNote = old ? `<p class="tdold" role="status"><b>This list is from ${ago(v.updated)}.</b> ${v.refreshing ? "Getting the new one from GitHub…" : "Press Refresh for a new one."}</p>` : "";
    const unreadNote = unread.length && shown.length ? `<div class="tdnote">${v.refreshing ? `Fetching ${esc(unread.join(", "))}…` : `${esc(unread.join(", "))} is not fetched yet.`}</div>` : "";
    const fold = (title, list, hint, back = true) => list.length ? `<details class="tdfold"${load(`open.${title}`) === "1" ? " open" : ""} data-fold="${title}"><summary>${title} (${list.length})</summary>${list.map((i) => `<div class="tdrow small${D.sel === keyOf(i) ? " sel" : ""}" data-k="${esc(keyOf(i))}"><span class="tdname">${ghA(i.url, name(i))}</span><span class="tdline">${lineLinks(i.line, i.repo)}<small>${lineLinks(hint(i), i.repo)}</small></span>${back ? `<button class="linkish" type="button" data-act="back">Bring back</button>` : "<span></span>"}</div>`).join("")}</details>` : "";
    const notes = v.notes || [];
    const status = v.judging ? `<span class="tdbusy">Claude is reading your notes…</span>`
      : v.judge_error ? `<span class="tdbad" role="alert">${esc(v.judge_error)}</span>`
      : v.reply && notes.length ? `<span>Claude: ${esc(v.reply)}</span>` : "";
    const tell = `<form class="tdtell" id="tdtell">
        <input id="tdtellin" type="text" maxlength="1000" autocomplete="off" aria-label="Tell Claude what is wrong with this list" placeholder="Tell Claude what is wrong with this list. For example: FOCIL work does not matter now.">
        <button class="btn" type="submit">Tell Claude</button>
      </form>${status ? `<p class="tdreply" aria-live="polite">${status}</p>` : ""}`;
    const notesFold = notes.length ? `<details class="tdfold"${load("open.Notes") === "1" ? " open" : ""} data-fold="Notes"><summary>What you told Claude (${notes.length})</summary>${notes.map((n) => `<div class="tdnoterow"><span>${esc(n.text)}</span><small>${esc(ago(n.at))}</small><button class="linkish" type="button" data-forget="${n.id}">Forget</button></div>`).join("")}</details>` : "";
    // Keep what you typed and the focus across a redraw.
    const was = el.querySelector("#tdtellin");
    const typed = was ? { value: was.value, focus: document.activeElement === was, at: was.selectionStart } : null;
    const modes = `<div class="tdmodes" role="tablist" aria-label="View"><button type="button" role="tab" data-mode="list" aria-selected="${D.mode === "list"}">To do</button><button type="button" role="tab" data-mode="board" aria-selected="${D.mode === "board"}">My open PRs${D.b ? ` <span class="nc">${D.b.cards.length}</span>` : ""}</button><button type="button" role="tab" data-mode="watch" aria-selected="${D.mode === "watch"}">Watching${D.w ? ` <span class="nc">${D.w.cards.length}</span>` : ""}</button></div>`;
    if (D.mode === "board" || D.mode === "watch") {
      const was = el.querySelector("#bdaddin");
      const typing = was && document.activeElement === was;
      el.innerHTML = `<header class="head tdbar"><h1 class="htitle">Today</h1>${modes}<span class="sp"></span>
        <span class="tdmeta">${meta}</span><button class="btn" type="button" id="tdrefresh" title="Refresh from GitHub"${v.refreshing ? " disabled" : ""}>Refresh</button></header>
        <div class="bdbody" tabindex="-1">${oldNote}${v.error ? `<div class="tderr" role="alert">${esc(v.error)}</div>` : ""}${D.mode === "watch" ? watchHTML() : boardHTML()}</div>`;
      if (typing) { const inp = el.querySelector("#bdaddin"); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      return;
    }
    el.innerHTML = `<header class="head tdbar"><h1 class="htitle">Today</h1>${modes}<div class="tdjobs" role="tablist" aria-label="Jobs">${tabs}</div><span class="sp"></span>
        <span class="tdmeta">${meta}</span><button class="btn" type="button" id="tdsweep" title="Look on GitHub for rows and tasks that are already done, and mark them Done"${v.sweeping ? " disabled" : ""}>${v.sweeping ? "Checking…" : "Check what's done"}</button><button class="btn" type="button" id="tdrefresh" title="Refresh from GitHub"${v.refreshing ? " disabled" : ""}>Refresh</button></header>
      <div class="tdbody">
        <div class="tdmain" tabindex="-1">
          ${oldNote}
          ${goalsHTML(v)}
          <div class="tdprog"><span>${doneToday} of ${total} done today</span><i style="--p:${pct}%"></i></div>
          ${v.since ? `<p class="tdsince"><b>Since you last looked:</b> ${esc(v.since)}</p>` : ""}
          ${v.sweeping ? `<p class="tdsweep tdbusy">Claude is checking which rows and tasks are already done…</p>` : v.sweep_note ? `<p class="tdsweep">${esc(v.sweep_note)}</p>` : ""}
          ${v.error ? `<div class="tderr" role="alert">${esc(v.error)}</div>` : ""}
          ${tell}
          ${unreadNote}${sections}${empty}
          ${fold("Done", v.done, (i) => { const why = v.done_why?.[`${i.repo.toLowerCase()}#${i.number}`]; return why ? `${why} · ${ago(i.done_at)}` : `done ${ago(i.done_at)}`; })}${fold("Later", v.later.filter((i) => !never(i)), (i) => `back ${when(i.later_until)}`)}${fold("Not doing", v.later.filter(never), () => "you marked it Don't do")}${fold("Hidden by your notes", v.hidden || [], (i) => i.claude?.why || "", false)}${notesFold}
        </div>
        <aside class="tdpanel" aria-label="The selected item">${panelHTML(byKey(D.sel))}</aside>
      </div>
      <footer class="tdkeys">j/k move · x done · l later · n don't do · u undo · o open on GitHub · r review · t task · c tell Claude · g 1–9 job · + add a job</footer>${jobMenu}`;
    if (jobMenu) placeMenu(el);
    if (typed) {
      const inp = el.querySelector("#tdtellin");
      inp.value = typed.value;
      if (typed.focus) { inp.focus(); inp.setSelectionRange(typed.at, typed.at); }
    }
    el.querySelector(".tdrow.sel")?.scrollIntoView({ block: "nearest" });
  }

  /** Puts the open job menu under its ⋯ button, inside the window. */
  function placeMenu(el) {
    const m = el.querySelector(".tdjmenu");
    const b = [...el.querySelectorAll("[data-jmenu]")].find((x) => x.dataset.jmenu === D.menu);
    if (!m || !b) return;
    b.scrollIntoView({ block: "nearest", inline: "nearest" });
    const r = b.getBoundingClientRect();
    const w = m.offsetWidth;
    m.style.top = `${Math.round(r.bottom + 4)}px`;
    m.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8)))}px`;
  }

  // ---------- actions ----------

  function changedOf(i) { return i.section === "changed"; }

  async function done(i, on = true) {
    if (!i) return;
    D.undo = { kind: "done", repo: i.repo, number: i.number, changed: changedOf(i) };
    await call("today_done", { repo: i.repo, number: i.number, changed: changedOf(i), on });
    if (on) { toast(`Done: ${name(i)}. Press u to undo.`); step(1, true); }
    await refresh();
  }
  async function later(i, until) {
    if (!i) return;
    D.later = null;
    D.undo = { kind: "later", repo: i.repo, number: i.number, changed: changedOf(i) };
    await call("today_later", { repo: i.repo, number: i.number, changed: changedOf(i), until });
    toast(until >= NEVER ? `Not doing: ${name(i)}. Press u to undo.` : `Later: ${name(i)}, back ${when(until)}. Press u to undo.`);
    step(1, true);
    await refresh();
  }
  async function bringBack(i) {
    if (!i) return;
    if (i.later_until) await call("today_later", { repo: i.repo, number: i.number, changed: changedOf(i), until: null });
    else await call("today_done", { repo: i.repo, number: i.number, changed: changedOf(i), on: false });
    await refresh();
  }
  async function undo() {
    const u = D.undo;
    if (!u) return toast("Nothing to undo.");
    D.undo = null;
    if (u.kind === "later") await call("today_later", { repo: u.repo, number: u.number, changed: u.changed, until: null });
    else await call("today_done", { repo: u.repo, number: u.number, changed: u.changed, on: false });
    D.sel = `${u.repo.toLowerCase()}#${u.number}#${u.changed ? "c" : ""}`;
    await refresh();
  }
  async function makeTask(i) {
    if (!i) return;
    await call("task_add", { task: { title: `${name(i)} ${i.title}`, notes: `${i.line}\n\n${i.url}`, links: [i.url] } });
    toast(`Task added for ${name(i)}.`);
  }
  async function review(i) {
    if (!i) return;
    const id = await call("review_open", { url: i.url, roundOf: null });
    await window.SB.refreshReviews?.();
    setTab(id);
  }
  const open = (i) => i && invoke("open_url", { url: i.url }).catch(toast);

  // ---------- Add a job (SPEC 39.13.4) ----------
  // The form lives in its own element, so a refresh of the list never redraws it.

  const formEl = () => {
    let f = document.getElementById("tdform");
    if (!f) { f = Object.assign(document.createElement("div"), { id: "tdform", className: "modal tdformwrap" }); f.hidden = true; document.body.appendChild(f); }
    return f;
  };
  const blankForm = () => ({ name: "", old_name: null, repos: [], repoIn: "", check: null, read: ["prs"], scope: "mine", kind: "code", severity: [], tag_labels: [], hide_labels: [], reply_days: 2, labels: [], error: "", saving: false });

  async function openForm(job) {
    D.menu = null;
    D.form = blankForm();
    if (job) {
      try { Object.assign(D.form, await call("today_job", { name: job })); } catch (e) { return toast(e); }
      D.form.repoIn = "";
      if (D.form.repos[0]) checkRepo(D.form.repos[0], false);
    }
    drawForm();
    formEl().querySelector(job ? "#tdfname" : "#tdfrepo")?.focus();
  }
  function closeForm() { D.form = null; formEl().hidden = true; formEl().innerHTML = ""; view()?.querySelector(".tdmain")?.focus(); }

  // Checks a repo with gh. `guess`: fill in kind, severity and hide from it.
  async function checkRepo(repo, guess = true) {
    const f = D.form;
    if (!f || !repo) return;
    f.check = { busy: true, repo };
    drawForm();
    try {
      const g = await call("today_repo_check", { repo });
      if (D.form !== f) return;
      f.check = { ok: true, repo, text: `You can read it${g.private ? " (private)" : ""} · ${g.issues} open issues · ${g.prs} open PRs · ${g.labels.length} labels` };
      f.labels = g.labels;
      if (guess) {
        f.kind = g.kind;
        if (g.kind === "reports") {
          f.read = ["issues", "prs"];
          f.scope = "all";
          if (!f.severity.length) f.severity = g.severity;
          if (!f.hide_labels.length) f.hide_labels = g.hide_labels;
        }
        if (!f.name) f.name = repo.split("/").pop();
      }
    } catch (e) {
      if (D.form !== f) return;
      f.check = { ok: false, repo, text: String(e) };
    }
    drawForm();
  }

  function chips(key, list) {
    const left = (D.form.labels || []).filter((l) => !list.some((x) => x.toLowerCase() === l.toLowerCase()));
    return `<div class="tdchips">${list.map((l, n) => `<span class="tdchip">${esc(l)}<button type="button" data-chipx="${key}" data-n="${n}" aria-label="Remove ${esc(l)}">×</button></span>`).join("")}
      <select data-chipadd="${key}" aria-label="Add a label"><option value="">+ label</option>${left.map((l) => `<option>${esc(l)}</option>`).join("")}</select></div>`;
  }

  function drawForm() {
    const f = D.form;
    const el = formEl();
    if (!f) return closeForm();
    const active = document.activeElement?.id;
    const reports = f.kind === "reports";
    const check = f.check ? `<p class="tdfcheck ${f.check.busy ? "" : f.check.ok ? "ok" : "bad"}" role="status">${f.check.busy ? `Checking ${esc(f.check.repo)}…` : `${f.check.ok ? "✓ " : ""}${esc(f.check.repo)}: ${esc(f.check.text)}`}</p>` : "";
    el.hidden = false;
    el.innerHTML = `<div class="tdform" role="dialog" aria-modal="true" aria-labelledby="tdft">
      <div class="tdfhead"><h2 id="tdft">${f.old_name ? "Edit job" : "Add a job"}</h2><button type="button" class="icon" data-fclose aria-label="Close">×</button></div>
      <div class="tdfgrid">
        <label for="tdfname">Name</label><input id="tdfname" type="text" value="${esc(f.name)}" autocomplete="off">
        <label for="tdfrepo">Repos</label>
        <div>
          <div class="tdchips">${f.repos.map((r, n) => `<span class="tdchip mono">${esc(r)}<button type="button" data-repox="${n}" aria-label="Remove ${esc(r)}">×</button></span>`).join("")}</div>
          <div class="tdfrow"><input id="tdfrepo" class="mono" type="text" placeholder="owner/name" value="${esc(f.repoIn)}" autocomplete="off"><button type="button" class="btn" data-repoadd>Add repo</button></div>
          ${check}
        </div>
        <span>Read</span>
        <div class="tdfrow"><label><input type="checkbox" data-read="issues"${f.read.includes("issues") ? " checked" : ""}> Issues</label><label><input type="checkbox" data-read="prs"${f.read.includes("prs") ? " checked" : ""}> PRs</label></div>
        <span>Whose</span>
        <div class="tdfcol"><label><input type="radio" name="tdfscope" value="mine"${f.scope !== "all" ? " checked" : ""}> Items that involve me <small>yours, assigned to you, asked of you, mentions</small></label>
          <label><input type="radio" name="tdfscope" value="all"${f.scope === "all" ? " checked" : ""}> Every open item <small>for a repo you triage</small></label></div>
        <span>Kind</span>
        <div class="tdfcol"><div class="tdfrow"><label><input type="radio" name="tdfkind" value="code"${!reports ? " checked" : ""}> Code repo</label><label><input type="radio" name="tdfkind" value="reports"${reports ? " checked" : ""}> Bug reports</label></div>
          <small>A guess from the repo: more open issues than PRs, and labels that look like severity.</small></div>
        ${reports ? `<span>Severity</span><div>${chips("severity", f.severity)}<small>The worst first. A worse label ranks a report higher.</small></div>
        <span>Tags</span><div>${chips("tag_labels", f.tag_labels)}<small>Shown on the row, for example where a report came from.</small></div>
        <span>Hide</span><div>${chips("hide_labels", f.hide_labels)}<small>An item with one of these never shows.</small></div>
        <label for="tdfreply">Reply in</label><div class="tdfrow"><input id="tdfreply" type="number" min="1" max="60" value="${esc(f.reply_days)}"> days <small>A report with no team reply after this is late.</small></div>` : ""}
      </div>
      ${f.error ? `<p class="tdfcheck bad" role="alert">${esc(f.error)}</p>` : ""}
      <div class="tdffoot"><small>Saved to your Switchboard config. Your comments there stay.</small><button type="button" class="btn" data-fclose>Cancel</button><button type="button" class="btn primary" data-fsave${f.saving ? " disabled" : ""}>${f.old_name ? "Save job" : "Add job"}</button></div>
    </div>`;
    if (active) el.querySelector(`#${active}`)?.focus();
  }

  function addRepo() {
    const f = D.form;
    const r = f.repoIn.trim().replace(/^https:\/\/github\.com\//, "").replace(/\/$/, "");
    if (!r) return;
    if (!f.repos.some((x) => x.toLowerCase() === r.toLowerCase())) f.repos.push(r);
    f.repoIn = "";
    checkRepo(r, f.repos.length === 1);
  }

  async function saveForm() {
    const f = D.form;
    if (f.repoIn.trim()) addRepo();
    f.error = "";
    f.saving = true;
    drawForm();
    const form = { name: f.name, old_name: f.old_name, repos: f.repos, read: f.read, scope: f.scope, kind: f.kind, severity: f.severity, tag_labels: f.tag_labels, hide_labels: f.hide_labels, reply_days: Number(f.reply_days) || 2 };
    try {
      await call("today_job_save", { form });
    } catch (e) {
      if (D.form === f) { f.error = String(e); f.saving = false; drawForm(); }
      return;
    }
    closeForm();
    toast(`${form.old_name ? "Saved" : "Added"} ${form.name.trim()}. Today refreshes.`);
    await pickJob(form.name.trim());
  }

  document.addEventListener("click", (e) => {
    const el = document.getElementById("tdform");
    if (!el || el.hidden || !el.contains(e.target)) return;
    const f = D.form;
    if (e.target === el || e.target.closest("[data-fclose]")) return closeForm();
    if (e.target.closest("[data-fsave]")) return saveForm();
    if (e.target.closest("[data-repoadd]")) return addRepo();
    const rx = e.target.closest("[data-repox]");
    if (rx) { f.repos.splice(Number(rx.dataset.repox), 1); return drawForm(); }
    const cx = e.target.closest("[data-chipx]");
    if (cx) { f[cx.dataset.chipx].splice(Number(cx.dataset.n), 1); return drawForm(); }
  });
  document.addEventListener("input", (e) => {
    const f = D.form;
    if (!f || !e.target.closest?.("#tdform")) return;
    const t = e.target;
    if (t.id === "tdfname") f.name = t.value;
    if (t.id === "tdfrepo") f.repoIn = t.value;
    if (t.id === "tdfreply") f.reply_days = t.value;
  });
  document.addEventListener("change", (e) => {
    const f = D.form;
    if (!f || !e.target.closest?.("#tdform")) return;
    const t = e.target;
    if (t.dataset.read) { f.read = [...new Set(t.checked ? [...f.read, t.dataset.read] : f.read.filter((x) => x !== t.dataset.read))]; return drawForm(); }
    if (t.name === "tdfscope") f.scope = t.value;
    if (t.name === "tdfkind") { f.kind = t.value; return drawForm(); }
    if (t.dataset.chipadd && t.value) { f[t.dataset.chipadd].push(t.value); return drawForm(); }
  });
  document.addEventListener("keydown", (e) => {
    if (!D.form || !e.target.closest?.("#tdform")) return;
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); return closeForm(); }
    if (e.key === "Enter" && e.target.id === "tdfrepo") { e.preventDefault(); return addRepo(); }
    if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.type !== "checkbox" && e.target.type !== "radio") { e.preventDefault(); return saveForm(); }
  }, true);

  // The ⋯ menu of a job.
  async function jobAct(act, job) {
    D.menu = null;
    if (act === "edit") return openForm(job);
    if (act === "refresh") { call("today_refresh").catch(() => {}); return draw(); }
    if (act === "remove") {
      if (!confirm(`Remove the job "${job}"? The repo's rules stay in the config.`)) return draw();
      try { await call("today_job_remove", { name: job }); } catch (e) { return toast(e); }
      toast(`Removed ${job}.`);
      return pickJob("Everything");
    }
  }

  // Tell Claude (39.12): a note on what is wrong with the list.
  function focusTell(prefix) {
    const inp = view()?.querySelector("#tdtellin");
    if (!inp) return;
    if (prefix && !inp.value.startsWith(prefix)) inp.value = prefix + inp.value;
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }
  async function tell() {
    const inp = view()?.querySelector("#tdtellin");
    const text = inp?.value.trim();
    if (!text) return focusTell();
    try {
      await call("today_tell", { text, job: D.v?.job || "Everything" });
      inp.value = "";
      if (D.v) D.v.judging = true;
      draw();
    } catch (e) { toast(e); }
  }
  async function forget(id) {
    try { await call("today_forget", { id }); } catch (e) { toast(e); }
    await refresh();
  }

  // Moves the selection. `after`: the row goes away, so keep the place.
  function step(d, after) {
    const list = rows();
    if (!list.length) return;
    const at = list.findIndex((i) => keyOf(i) === D.sel);
    const n = after ? Math.min(list.length - 1, Math.max(0, at + (at === list.length - 1 ? -1 : d))) : Math.min(list.length - 1, Math.max(0, at + d));
    D.sel = keyOf(list[at < 0 ? 0 : n]);
    D.later = null;
    draw();
  }

  async function pickJob(job) {
    if (D.v && job !== D.v.job) invoke("today_looked", { job: D.v.job }).catch(() => {});
    // A goal view goes back to the job you came from.
    if (D.v && !String(D.v.job).startsWith("goal:")) D.lastJob = D.v.job;
    D.job = job;
    save("job", job);
    D.sel = null;
    await refresh();
  }

  document.addEventListener("click", (e) => {
    const el = view();
    if (!el || !el.contains(e.target)) return;
    if (e.target.closest("[data-addjob]")) return openForm(null);
    if (e.target.closest("[data-goalnew]")) return window.SBGoals?.openChat(null);
    if (e.target.closest("[data-goaledit]")) return window.SBGoals?.openEdit();
    if (e.target.closest("[data-gfix-clear]")) return goalFix(byKey(D.sel), "clear");
    const jm = e.target.closest("[data-jmenu]");
    if (jm) { D.menu = D.menu === jm.dataset.jmenu ? null : jm.dataset.jmenu; return draw(); }
    const ja = e.target.closest("[data-jact]");
    if (ja) return jobAct(ja.dataset.jact, D.menu);
    if (D.menu) { D.menu = null; draw(); }
    if (e.target.closest("[data-unread]")) { call("today_refresh").catch(() => {}); D.v.refreshing = true; draw(); return; }
    if (e.target.closest("#tdrefresh")) { call("today_refresh").catch(() => {}); D.v.refreshing = true; draw(); return; }
    if (e.target.closest("#tdsweep")) { call("today_sweep").catch(toast); D.v.sweeping = true; draw(); return; }
    const md = e.target.closest("[data-mode]");
    if (md) { D.mode = md.dataset.mode; save("mode", D.mode); draw(); return refresh(); }
    const ba = e.target.closest("[data-bact]");
    if (ba) { const n = Number(ba.dataset.n); const src = ba.dataset.src || "b"; return boardAct(ba.dataset.bact, cardsOf(src)[n], n, src); }
    const j = e.target.closest("[data-job]");
    if (j) return pickJob(j.dataset.job);
    const fg = e.target.closest("[data-forget]");
    if (fg) return forget(Number(fg.dataset.forget));
    const lt = e.target.closest("[data-later]");
    if (lt) return later(byKey(D.sel), Number(lt.dataset.later));
    const row = e.target.closest("[data-k]");
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (row && row.dataset.k !== D.sel) { D.sel = row.dataset.k; D.later = null; if (!act) return draw(); }
    const it = byKey(D.sel);
    if (act === "done") return done(it);
    if (act === "later") { D.later = D.later ? null : D.sel; return draw(); }
    if (act === "skip") return later(it, NEVER);
    if (act === "back") return bringBack(it);
    if (act === "open") return open(it);
    if (act === "task") return makeTask(it).catch(() => {});
    if (act === "review") return review(it).catch(() => {});
    if (act === "watch" && it) return watch(`${it.repo}#${it.number}`, !(D.v?.watched || []).includes(`${it.repo.toLowerCase()}#${it.number}`));
    if (act === "about" && it) return focusTell(`About ${it.repo}#${it.number} (${it.title}): `);
  });
  document.addEventListener("input", (e) => { if (e.target.id === "bdaddin") D.wadd = e.target.value; });
  document.addEventListener("change", (e) => {
    if (!e.target.closest?.("#view-today") || !e.target.dataset?.gfix) return;
    goalFix(byKey(D.sel), e.target.dataset.gfix);
  });
  document.addEventListener("submit", async (e) => {
    if (e.target.id === "bdadd") {
      e.preventDefault();
      const pr = D.wadd.trim();
      if (pr && await watch(pr, true)) { D.wadd = ""; draw(); }
      return;
    }
    if (e.target.id !== "tdtell") return;
    e.preventDefault();
    tell();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && e.target.id === "tdtellin") { e.target.blur(); view()?.querySelector(".tdmain")?.focus(); }
  });
  document.addEventListener("toggle", (e) => {
    const f = e.target.closest?.("[data-fold]");
    if (f) save(`open.${f.dataset.fold}`, f.open ? "1" : "0");
  }, true);

  window.addEventListener("keydown", (e) => {
    if (S.tab !== "today" || e.metaKey || e.ctrlKey || e.altKey || D.mode === "board") return;
    if (e.target.matches?.("input, textarea, select") || e.target.closest?.(".xterm, .modal, #launcher")) return;
    if (window.SB.isLeader?.(e)) return;
    const it = byKey(D.sel);
    if (D.g) {
      D.g = false;
      const n = Number(e.key);
      if (n >= 1 && n <= 9 && D.v?.jobs[n - 1]) { e.preventDefault(); pickJob(D.v.jobs[n - 1].name); }
      return;
    }
    if (D.later && ["1", "2", "3"].includes(e.key)) { e.preventDefault(); return later(it, laterTimes()[Number(e.key) - 1][1]); }
    const k = { j: () => step(1), ArrowDown: () => step(1), k: () => step(-1), ArrowUp: () => step(-1), x: () => done(it), n: () => later(it, NEVER), l: () => { D.later = D.later ? null : D.sel; draw(); },
      u: () => undo(), o: () => open(it), r: () => review(it).catch(() => {}), t: () => makeTask(it).catch(() => {}), g: () => { D.g = true; }, c: () => focusTell(), "+": () => openForm(null),
      Escape: () => { if (D.later) { D.later = null; draw(); } } }[e.key];
    if (!k) return;
    e.preventDefault();
    k();
  });

  window.SBToday = {
    D,
    draw: () => { draw(); refresh(); view()?.querySelector(".tdmain")?.focus(); },
    leave: () => { if (D.v) invoke("today_looked", { job: D.v.job }).catch(() => {}); },
    // Your PRs and Reviews of the job, for the rail.
    count: () => (D.v ? rows().filter((i) => ["fresh", "mine", "ci", "reviews", "assigned", "triage"].includes(i.section)).length : 0),
    pick: (job) => pickJob(job),
    openForm,
    refresh,
    // The other machine's list takes the place of this one (SPEC 29.13).
    kept: () => ({ v: D.v, b: D.b, w: D.w, job: D.job }),
    machine: (k) => {
      Object.assign(D, k || { v: null, b: null, w: null });
      if (S.tab === "today") draw();
    },
  };
})();
