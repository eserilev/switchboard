// Goals of Today (SPEC 39.16): Edit goals, and the goal chat, where Claude helps you
// write a goal in rounds. Each is a dialog of its own element, so a refresh of the
// list never redraws it. today.js draws the goals on the list.

(() => {
  const { call, listen, esc, toast } = window.SB;
  const KINDS = ["word", "path", "label", "repo", "author"];
  const EFFECT = { blocks: "Blocks", moves: "Moves", related: "Related" };
  // `edit`: the Edit goals form. `chat`: the draft of the goal chat, `refine` the goal
  // it refines, `text` what you type to Claude.
  const G = { edit: null, chat: null, chatOpen: false, refine: null, text: "", sending: false };

  const box = (id) => {
    let f = document.getElementById(id);
    if (!f) { f = Object.assign(document.createElement("div"), { id, className: "modal tdformwrap" }); f.hidden = true; document.body.appendChild(f); }
    return f;
  };
  const after = () => { window.SBToday?.refresh?.(); };
  const dot = (place) => `<span class="gldot g${Math.min(place, 4)}" aria-hidden="true">${place}</span>`;

  // ---------- Edit goals ----------

  async function openEdit() {
    let g;
    try { g = await call("today_goals"); } catch (e) { return toast(e); }
    g = g || { goals: [], not_now: [] };
    G.edit = {
      goals: (g.goals || []).map((x) => ({ ...x, repos: (x.repos || []).join(", "), deadline: x.deadline || "", hints: x.hints || [], hintKind: "word", hintIn: "" })),
      not_now: (g.not_now || []).map((n) => ({ ...n, words: (n.words || []).join(", ") })),
      error: "", saving: false,
    };
    drawEdit();
    box("tdgoals").querySelector("input, textarea, button")?.focus();
  }
  function closeEdit() { G.edit = null; const b = box("tdgoals"); b.hidden = true; b.innerHTML = ""; }

  function drawEdit() {
    const f = G.edit;
    const el = box("tdgoals");
    if (!f) return closeEdit();
    const active = document.activeElement?.id;
    const card = (x, n) => `<section class="glcard" aria-label="Goal ${n + 1}">
        <div class="glrow">${dot(n + 1)}<input id="gln${n}" class="glname" data-gf="name" data-n="${n}" type="text" maxlength="80" value="${esc(x.name)}" aria-label="Goal ${n + 1}: name" placeholder="A short name">
          <button type="button" class="btn" data-grefine="${n}"${x.id ? "" : " disabled"} title="${x.id ? "Talk this goal through with Claude" : "Save the goal first"}">Refine with Claude</button>
          <button type="button" class="icon" data-gmove="${n}" data-d="-1" aria-label="Move goal ${n + 1} up"${n === 0 ? " disabled" : ""}>↑</button>
          <button type="button" class="icon" data-gmove="${n}" data-d="1" aria-label="Move goal ${n + 1} down"${n === f.goals.length - 1 ? " disabled" : ""}>↓</button>
          <button type="button" class="icon" data-gdel="${n}" aria-label="Remove goal ${n + 1}">×</button></div>
        <div class="glgrid">
          <label for="gld${n}">Done means</label><textarea id="gld${n}" rows="2" data-gf="done" data-n="${n}" maxlength="600">${esc(x.done)}</textarea>
          <label for="glt${n}">Deadline</label><input id="glt${n}" type="date" data-gf="deadline" data-n="${n}" value="${esc(x.deadline)}">
          <label for="glr${n}">Repos</label><div><input id="glr${n}" class="mono" type="text" data-gf="repos" data-n="${n}" value="${esc(x.repos)}" placeholder="owner/name, owner/name"><small>Empty: every repo Today reads.</small></div>
          <span>Hints</span><div>
            <div class="tdchips">${x.hints.map((h, k) => `<span class="tdchip mono"><small>${esc(h.kind)}</small> ${esc(h.value)}<button type="button" data-ghx="${n}" data-k="${k}" aria-label="Remove the hint ${esc(h.kind)} ${esc(h.value)}">×</button></span>`).join("")}</div>
            <div class="tdfrow"><select data-gf="hintKind" data-n="${n}" aria-label="Hint kind">${KINDS.map((k) => `<option${k === x.hintKind ? " selected" : ""}>${k}</option>`).join("")}</select>
              <input id="glh${n}" class="mono" type="text" data-gf="hintIn" data-n="${n}" value="${esc(x.hintIn)}" placeholder="gloas" aria-label="Hint"><button type="button" class="btn" data-ghadd="${n}">Add hint</button></div>
            <small>A hint marks an item of this goal with no Claude: a word in the title or a label, a label, a path of a changed file, a repo, or an author.</small></div>
        </div></section>`;
    const nn = (x, n) => `<div class="glnn"><input id="glnn${n}" type="text" data-nf="name" data-n="${n}" value="${esc(x.name)}" aria-label="Not now ${n + 1}: topic" placeholder="Topic">
        <input id="glnw${n}" type="text" data-nf="words" data-n="${n}" value="${esc(x.words)}" aria-label="Not now ${n + 1}: words" placeholder="words, in a title or a label">
        <span class="glseg" role="group" aria-label="What to do"><button type="button" data-nhide="${n}" data-v="1" aria-pressed="${!!x.hide}">Hide</button><button type="button" data-nhide="${n}" data-v="0" aria-pressed="${!x.hide}">Push down</button></span>
        <button type="button" class="icon" data-ndel="${n}" aria-label="Remove ${esc(x.name || "this topic")}">×</button></div>`;
    el.hidden = false;
    el.innerHTML = `<div class="tdform glform" role="dialog" aria-modal="true" aria-labelledby="glt">
      <div class="tdfhead"><h2 id="glt">Goals</h2><button type="button" class="icon" data-gclose aria-label="Close">×</button></div>
      <p class="glintro">Today ranks by your goals, the top one first. A goal can span repos and jobs, and each goal is a view of Today too.</p>
      ${f.goals.map(card).join("") || `<p class="glnone">No goals yet.</p>`}
      <div class="tdfrow"><button type="button" class="btn primary" data-gchat>New goal with Claude</button><button type="button" class="btn" data-gadd${f.goals.length >= 9 ? " disabled" : ""}>Add a goal by hand</button></div>
      <section class="glnot"><h3>Not now</h3><p class="glintro">Items about a topic here hide, or go last in their section. A goal wins over Not now.</p>
        ${f.not_now.map(nn).join("")}<button type="button" class="btn" data-nadd>Add a topic</button></section>
      <details class="glhow"><summary>How the rank adds up</summary><p>The rank is the rule's weight, plus what the goal adds: Blocks 120, Moves 80, Related 20, divided by the goal's place (goal 2 adds half). A deadline 7 days away or less adds half again. Now shows the top 5 items with a goal, from every section.</p></details>
      ${f.error ? `<p class="tdfcheck bad" role="alert">${esc(f.error)}</p>` : ""}
      <div class="tdffoot"><small>Claude reads the list again after you save.</small><button type="button" class="btn" data-gclose>Cancel</button><button type="button" class="btn primary" data-gsave${f.saving ? " disabled" : ""}>Save goals</button></div>
    </div>`;
    if (active) el.querySelector(`#${CSS.escape(active)}`)?.focus();
  }

  function addHint(n) {
    const x = G.edit.goals[n];
    const v = x.hintIn.trim();
    if (!v) return;
    if (!x.hints.some((h) => h.kind === x.hintKind && h.value.toLowerCase() === v.toLowerCase())) x.hints.push({ kind: x.hintKind, value: v });
    x.hintIn = "";
    drawEdit();
    document.getElementById(`glh${n}`)?.focus();
  }

  async function saveEdit() {
    const f = G.edit;
    f.goals.forEach((x, n) => { if (x.hintIn.trim()) addHint(n); });
    f.error = "";
    f.saving = true;
    drawEdit();
    const goals = {
      goals: f.goals.map((x) => ({ id: x.id || 0, name: x.name, done: x.done || "", deadline: x.deadline || null, repos: x.repos.split(/[\s,]+/).filter(Boolean), hints: x.hints })),
      not_now: f.not_now.map((x) => ({ id: x.id || 0, name: x.name, words: x.words.split(",").map((w) => w.trim()).filter(Boolean), hide: !!x.hide })),
    };
    try { await call("today_goals_save", { goals }); } catch (e) { if (G.edit === f) { f.error = String(e); f.saving = false; drawEdit(); } return; }
    closeEdit();
    toast("Saved your goals. Claude reads the list again.");
    after();
  }

  // ---------- the goal chat ----------

  async function loadDraft() {
    try { G.chat = await call("goal_draft"); } catch (e) { toast(e); }
    if (G.chatOpen) drawChat();
  }
  async function openChat(refine = null) {
    closeEdit();
    G.refine = refine;
    G.chatOpen = true;
    G.text = "";
    await loadDraft();
    box("tdgchat").querySelector("#glcin")?.focus();
  }
  function closeChat() { G.chatOpen = false; const b = box("tdgchat"); b.hidden = true; b.innerHTML = ""; }

  function turnHTML(t) {
    if (t.me) return `<div class="glme">${esc(t.text)}</div>`;
    const qs = t.questions?.length ? `<ol class="glqs">${t.questions.map((q) => `<li>${esc(q)}</li>`).join("")}</ol>` : "";
    const read = t.read ? `<details class="glread"><summary>What it read</summary>${esc(t.read)}</details>` : "";
    return `<div class="glclaude"><small>Claude${t.secs ? ` · read for ${t.secs} s` : ""}</small>${read}<p>${esc(t.text)}</p>${qs}</div>`;
  }

  function drawChat() {
    const el = box("tdgchat");
    if (!G.chatOpen) return closeChat();
    const d = G.chat;
    // A draft of another goal: Send starts a new one.
    const other = d && G.refine != null && d.refine !== G.refine;
    const busy = !!d?.busy;
    const typed = el.querySelector("#glcin");
    const keep = typed ? { value: typed.value, focus: document.activeElement === typed } : null;
    const goal = d?.goal || {};
    const ch = (f) => (d?.changed || []).includes(f) ? " glnew" : "";
    const rounds = (d?.turns || []).filter((t) => !t.me).length;
    const draft = !d || other || !rounds ? `<p class="glnone">${busy ? "Claude is reading your items…" : "The goal shows here after Claude's first round."}</p>`
      : `<div class="glrow">${dot(1)}<b class="glgname${ch("name")}">${esc(goal.name || "")}</b><small>round ${rounds}</small></div>
        <div class="glgrid"><span>Done means</span><p class="${ch("done").trim()}">${esc(goal.done || "")}</p>
          <span>Deadline</span><p class="${ch("deadline").trim()}">${esc(goal.deadline || "none yet")}</p>
          <span>Repos</span><p class="mono${ch("repos")}">${esc((goal.repos || []).join(", ") || "every repo")}</p>
          <span>Hints</span><div class="tdchips${ch("hints")}">${(goal.hints || []).map((h) => `<span class="tdchip mono"><small>${esc(h.kind)}</small> ${esc(h.value)}</span>`).join("") || "<small>none</small>"}</div></div>
        <h3>Matches · ${d.matches.length}</h3>
        <ul class="glmatches">${d.matches.map((m) => `<li class="${m.change ? "glnew" : ""}"><span class="gleff e-${esc(m.effect)}">${esc(EFFECT[m.effect] || m.effect)}</span><span class="mono">${esc(m.item)}</span><span>${esc(m.title)}${m.why ? `<small>${esc(m.why)}</small>` : ""}${m.change ? `<em>${esc(m.change)}</em>` : ""}</span></li>`).join("")}</ul>
        <p class="glintro">Blue: changed in the last round.</p>`;
    const head = G.refine != null ? "Refine a goal with Claude" : "New goal with Claude";
    el.hidden = false;
    el.innerHTML = `<div class="tdform glchat" role="dialog" aria-modal="true" aria-labelledby="glct">
      <div class="tdfhead"><h2 id="glct">${head}</h2><button type="button" class="icon" data-cclose aria-label="Close">×</button></div>
      <div class="glcols">
        <section class="gltalk" aria-label="Talk with Claude">
          <div class="glturns" aria-live="polite">${other ? `<p class="glnone">You have a draft of another goal. Send starts this one in its place.</p>` : (d?.turns || []).map(turnHTML).join("") || `<p class="glnone">Say the goal in your words. For example: Get Gloas ready for the fork. Claude reads your Today items, then asks what it could not find.</p>`}
            ${busy ? `<p class="tdbusy">Claude is reading…</p>` : ""}${d?.error ? `<p class="tdbad" role="alert">${esc(d.error)}</p>` : ""}</div>
          <form id="glcform" class="glsend"><label for="glcin">${rounds && !other ? "Answer Claude, or ask it to look at something" : "Your goal, in your words"}</label>
            <textarea id="glcin" rows="3" maxlength="2000">${esc(G.text)}</textarea>
            <div class="tdfrow"><button type="submit" class="btn primary"${busy || G.sending ? " disabled" : ""}>Send</button><small>Each round goes on from the last.</small></div></form>
        </section>
        <aside class="gldraft" aria-label="The goal so far">${draft}
          <div class="tdffoot"><button type="button" class="btn" data-cdiscard${!d || busy ? " disabled" : ""}>Discard</button><button type="button" class="btn primary" data-csave${!rounds || other || busy ? " disabled" : ""}>Save goal</button></div>
        </aside>
      </div>
    </div>`;
    if (keep) {
      const t = el.querySelector("#glcin");
      t.value = keep.value;
      if (keep.focus) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
    }
    el.querySelector(".glturns")?.scrollTo(0, 1e9);
  }

  async function send() {
    const text = (document.getElementById("glcin")?.value || G.text).trim();
    if (!text) return;
    G.sending = true;
    try {
      await call("goal_draft_send", { text, refine: G.refine });
      G.text = "";
      const t = document.getElementById("glcin");
      if (t) t.value = "";
    } catch (e) { toast(e); }
    G.sending = false;
    await loadDraft();
  }
  async function saveChat() {
    let id;
    try { id = await call("goal_draft_save"); } catch (e) { return toast(e); }
    closeChat();
    toast("Saved the goal. Today ranks by it now.");
    window.SBToday?.pick?.(`goal:${id}`);
  }
  async function discard() {
    if (!confirm("Discard this goal draft? Your goals do not change.")) return;
    try { await call("goal_draft_discard"); } catch (e) { return toast(e); }
    G.chat = null;
    drawChat();
  }

  listen("today", () => { if (G.chatOpen) loadDraft(); });

  document.addEventListener("click", (e) => {
    const ed = document.getElementById("tdgoals");
    if (ed && !ed.hidden && ed.contains(e.target)) {
      const f = G.edit;
      const t = e.target;
      if (t === ed || t.closest("[data-gclose]")) return closeEdit();
      if (t.closest("[data-gsave]")) return saveEdit();
      if (t.closest("[data-gchat]")) return openChat(null);
      const rf = t.closest("[data-grefine]");
      if (rf) return openChat(f.goals[Number(rf.dataset.grefine)].id);
      if (t.closest("[data-gadd]")) { f.goals.push({ id: 0, name: "", done: "", deadline: "", repos: "", hints: [], hintKind: "word", hintIn: "" }); drawEdit(); return document.getElementById(`gln${f.goals.length - 1}`)?.focus(); }
      const mv = t.closest("[data-gmove]");
      if (mv) { const n = Number(mv.dataset.gmove); const m = n + Number(mv.dataset.d); [f.goals[n], f.goals[m]] = [f.goals[m], f.goals[n]]; return drawEdit(); }
      const dl = t.closest("[data-gdel]");
      if (dl) { f.goals.splice(Number(dl.dataset.gdel), 1); return drawEdit(); }
      const ha = t.closest("[data-ghadd]");
      if (ha) return addHint(Number(ha.dataset.ghadd));
      const hx = t.closest("[data-ghx]");
      if (hx) { f.goals[Number(hx.dataset.ghx)].hints.splice(Number(hx.dataset.k), 1); return drawEdit(); }
      if (t.closest("[data-nadd]")) { f.not_now.push({ id: 0, name: "", words: "", hide: false }); drawEdit(); return document.getElementById(`glnn${f.not_now.length - 1}`)?.focus(); }
      const nh = t.closest("[data-nhide]");
      if (nh) { f.not_now[Number(nh.dataset.nhide)].hide = nh.dataset.v === "1"; return drawEdit(); }
      const nd = t.closest("[data-ndel]");
      if (nd) { f.not_now.splice(Number(nd.dataset.ndel), 1); return drawEdit(); }
      return;
    }
    const ch = document.getElementById("tdgchat");
    if (ch && !ch.hidden && ch.contains(e.target)) {
      if (e.target === ch || e.target.closest("[data-cclose]")) return closeChat();
      if (e.target.closest("[data-csave]")) return saveChat();
      if (e.target.closest("[data-cdiscard]")) return discard();
    }
  });
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "glcin") { G.text = t.value; return; }
    if (!G.edit || !t.closest?.("#tdgoals")) return;
    if (t.dataset.gf) G.edit.goals[Number(t.dataset.n)][t.dataset.gf] = t.value;
    if (t.dataset.nf) G.edit.not_now[Number(t.dataset.n)][t.dataset.nf] = t.value;
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (G.edit && t.closest?.("#tdgoals") && t.dataset.gf) G.edit.goals[Number(t.dataset.n)][t.dataset.gf] = t.value;
  });
  document.addEventListener("submit", (e) => {
    if (e.target.id !== "glcform") return;
    e.preventDefault();
    send();
  });
  document.addEventListener("keydown", (e) => {
    const inEdit = G.edit && e.target.closest?.("#tdgoals");
    const inChat = G.chatOpen && e.target.closest?.("#tdgchat");
    if (!inEdit && !inChat) return;
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); return inEdit ? closeEdit() : closeChat(); }
    if (inChat && e.key === "Enter" && e.target.id === "glcin" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); return send(); }
    if (inEdit && e.key === "Enter" && e.target.dataset.gf === "hintIn") { e.preventDefault(); return addHint(Number(e.target.dataset.n)); }
  }, true);

  window.SBGoals = { G, openEdit, openChat, closeEdit, closeChat };
})();
