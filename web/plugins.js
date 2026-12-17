// Plugins (SPEC 43): programs that Switchboard shows and steers. Gnomish Relay brings
// agents into World of Warcraft: the hub runs `gnomish-relay` and gives its state as
// JSON; this file draws it and sends answers. Kurtosis (kurtosis.js) shows the
// enclaves of the machine. The side column lists both; the main part is the one picked.

(() => {
  const { invoke, esc, toast, $ } = window.SB;

  // `page`: overview or permissions. `v`: the last state. `adding`: the Add folder box is open.
  // `plugin`: relay or kurtosis, kept for the next start.
  const D = { page: "overview", v: null, error: null, timer: null, busy: false, adding: false, plugin: localStorage.getItem("sb.plugin") === "kurtosis" ? "kurtosis" : "relay" };
  const K = () => window.SBKurtosis;
  const view = () => $("#view-plugins");
  const LEVELS = [["chat", "Chat picks"], ["ask", "Ask"], ["auto-edit", "Auto-edit"], ["full-auto", "Full-auto"]];
  const STATE = { working: "Working", "your-turn": "Your turn", error: "Error" };
  const home = (p) => p.replace(/^\/(Users|home)\/[^/]+/, "~");
  const base = (p) => p.split("/").filter(Boolean).pop() || p;
  const ago = (s) => (s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`);

  async function refresh() {
    try {
      D.v = await invoke("relay_state");
      D.error = null;
    } catch (e) {
      D.error = String(e);
    }
    if (!view().hidden && D.plugin === "relay") draw();
  }

  // The folders of the table: each with a level, then each that a chat uses.
  function folders() {
    const v = D.v;
    const rows = new Map();
    for (const f of v.folders || []) rows.set(f.folder, f.level);
    for (const c of v.chats || []) if (c.folder && !rows.has(c.folder)) rows.set(c.folder, "chat");
    return [...rows.entries()].map(([folder, level]) => ({ folder, level, ruled: (v.folders || []).some((f) => folder.startsWith(f.folder) && f.folder !== folder) }));
  }

  function side() {
    const v = D.v;
    const up = v?.installed && (v.status || []).some((l) => /running/i.test(l) && !/not running/i.test(l));
    const lamp = !v?.installed ? "off" : up ? "on" : "down";
    const word = !v?.installed ? "Not installed" : up ? "Connected" : "Stopped";
    const sub = (page, label) => `<button type="button" class="plsub" data-page="${page}" ${D.page === page ? 'aria-current="page"' : ""}>${label}</button>`;
    const relay = D.plugin === "relay";
    return `<aside class="plside"><div class="plhead">Plugins</div>
      <button type="button" class="plitem" data-plugin="relay" aria-current="${relay}"><i class="pllamp ${lamp}"></i><span class="plname">Gnomish Relay</span><span class="plword ${lamp}">${word}</span></button>
      ${relay ? `<div class="plsubs">${sub("overview", "Overview")}${sub("permissions", "Permissions")}</div>` : ""}
      ${K() ? K().item(!relay) : ""}</aside>`;
  }

  function chatRows(chats) {
    if (!chats.length) return '<p class="plnone">No chats yet. Start one in WoW.</p>';
    return chats.map((c) => `<div class="plchat"><i class="pldot ${esc(c.state)}"></i>
      <span class="plcmain"><b>${esc(c.name || base(c.folder))}</b><span class="plclast">${esc(c.last || home(c.folder))}</span></span>
      <span class="plcstate ${esc(c.state)}">${STATE[c.state] || esc(c.state)}</span>
      <span class="plclevel${c.full_auto ? " full" : ""}">${c.full_auto ? "full-auto" : esc(c.agent)}</span></div>`).join("");
  }

  function requestCards(requests) {
    if (!requests.length) return "";
    return `<section class="plcard plwait" aria-labelledby="pl-req"><div class="plctitle"><h2 id="pl-req">Waiting for you</h2><span>${requests.length}</span></div>` +
      requests.map((r) => `<div class="plreq"><div class="plrwho">${esc(r.agent)} in ${esc(base(r.folder))} · ${ago(r.age_seconds)} ago</div>
        <pre class="plrtext">${esc(r.text)}</pre>
        <div class="plracts"><button type="button" class="btn" data-deny="${esc(r.id)}">Deny</button><button type="button" class="btn plgo" data-approve="${esc(r.id)}">Approve</button></div></div>`).join("") +
      "</section>";
  }

  function overview(v) {
    const waiting = (v.chats || []).filter((c) => c.state === "working").length;
    return `<div class="plgrid"><section class="plcard" aria-labelledby="pl-chats"><div class="plctitle"><h2 id="pl-chats">Chats in the game</h2><span>${(v.chats || []).length} chats${waiting ? ` · ${waiting} working` : ""}</span></div>${chatRows(v.chats || [])}</section>
      <div class="plcol">${requestCards(v.requests || [])}
      <section class="plcard" aria-labelledby="pl-status"><div class="plctitle"><h2 id="pl-status">Desktop app</h2><span>${esc(v.version || "")}</span></div>
      <ul class="plstatus">${(v.status || []).map((l) => `<li>${esc(l)}</li>`).join("")}</ul></section></div></div>`;
  }

  function levelSeg(row) {
    return `<div class="seg plseg" role="group" aria-label="Level for ${esc(base(row.folder))}">` +
      LEVELS.map(([lv, label]) => `<button type="button" data-folder="${esc(row.folder)}" data-level="${lv}" aria-pressed="${row.level === lv}" class="${lv === "full-auto" ? "full" : ""}">${label}</button>`).join("") + "</div>";
  }

  function permissions(v) {
    const rows = folders();
    const warn = (r) => r.level === "full-auto" ? `<div class="plwarn">Every chat in ${esc(base(r.folder))} runs any command in the sandbox with no question, and asks for no Approve. gh and git push still ask as they do at auto-edit.</div>` : "";
    const table = rows.length ? rows.map((r) => `<div class="plfrow"><span class="plcmain"><b>${esc(base(r.folder))}</b><span class="plpath">${esc(home(r.folder))}</span></span>${levelSeg(r)}</div>${warn(r)}`).join("") : '<p class="plnone">No folders yet. Add one, or start a chat in WoW.</p>';
    const add = D.adding ? `<form class="pladd" id="pl-add"><label for="pl-folder">Folder</label><input id="pl-folder" placeholder="~/Documents/Code/imagine" autocomplete="off" spellcheck="false"><button class="btn" type="submit">Add at full-auto</button><button class="btn ghost" type="button" data-cancel>Cancel</button></form>` : "";
    const rules = (v.rules || []).length ? v.rules.map((r) => `<div class="plrule"><code>${esc(r.pattern)}</code><span>${esc(base(r.folder))}</span><button type="button" class="btn sm" data-rule="${esc(r.id)}">Delete</button></div>`).join("") : '<p class="plnone">No Always allow rules yet. Make one with Always allow in WoW.</p>';
    return `<section class="plcard" aria-labelledby="pl-folders"><div class="plctitle"><h2 id="pl-folders">Folders</h2><span>The level of every chat in a folder</span><button type="button" class="btn small" data-add ${D.adding ? "hidden" : ""}>Add folder</button></div>${add}${table}</section>
      <div class="plgrid2"><section class="plcard" aria-labelledby="pl-rules"><div class="plctitle"><h2 id="pl-rules">Always allow rules</h2></div>${rules}</section>
      <section class="plcard" aria-labelledby="pl-trusted"><div class="plctitle"><h2 id="pl-trusted">GitHub and push, run on your computer</h2></div><p class="plnote">gh and git push follow the <code>[trusted]</code> table of Gnomish Relay's config.toml. A push to the default branch or a tag always asks.</p></section></div>`;
  }

  function body() {
    const v = D.v;
    if (D.error) return `<p class="rerror">${esc(D.error)}</p>`;
    if (!v) return '<p class="plnone">Loading…</p>';
    if (!v.installed) return '<p class="plnone">Gnomish Relay isn\'t installed on this computer. Install it from github.com/eserilev/gnomish-relay, then come back.</p>';
    return D.page === "permissions" ? permissions(v) : overview(v);
  }

  // A draw keeps the field you type in, its cursor, and where each part was scrolled.
  function paint(html) {
    const v = view();
    const a = document.activeElement;
    const focus = a && v.contains(a) && a.id ? { id: a.id, s: a.selectionStart, e: a.selectionEnd } : null;
    const scrolls = [".plbody", ".ktlog", ".plside", ".ktsvcs"].map((s) => [s, v.querySelector(s)?.scrollTop || 0]);
    v.innerHTML = html;
    for (const [s, top] of scrolls) { const el = v.querySelector(s); if (el) el.scrollTop = top; }
    if (focus) {
      const el = document.getElementById(focus.id);
      if (el) {
        el.focus();
        try { if (focus.s != null) el.setSelectionRange(focus.s, focus.e); } catch { /* a select has no cursor */ }
      }
    }
  }

  function draw() {
    if (D.plugin === "kurtosis" && K()) {
      paint(`${side()}${K().main()}`);
      return K().after();
    }
    const title = D.page === "permissions" ? "Permissions" : "Gnomish Relay";
    paint(`${side()}<div class="plmain"><header class="head plbar"><h1>${title}</h1><span class="sp"></span><button type="button" class="btn small" data-refresh>Refresh</button></header><div class="plbody">${body()}</div></div>`);
  }

  function redraw() {
    if (!view().hidden) draw();
  }

  async function act(cmd, args) {
    if (D.busy) return;
    D.busy = true;
    try {
      const out = await invoke(cmd, args);
      if (out?.said) toast(out.said);
    } catch (e) {
      toast(e);
    }
    D.busy = false;
    await refresh();
  }

  function onClick(e) {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.plugin) {
      D.plugin = b.dataset.plugin;
      localStorage.setItem("sb.plugin", D.plugin);
      if (D.plugin === "kurtosis") K()?.enter();
      else K()?.leave();
      return draw();
    }
    if (D.plugin === "kurtosis" && K()?.onClick(e, b)) return;
    if (b.dataset.page) { D.page = b.dataset.page; return draw(); }
    if ("refresh" in b.dataset) return refresh();
    if (b.dataset.approve) return act("relay_answer", { id: b.dataset.approve, approve: true });
    if (b.dataset.deny) return act("relay_answer", { id: b.dataset.deny, approve: false });
    if (b.dataset.level) return act("relay_folder", { folder: b.dataset.folder, level: b.dataset.level });
    if (b.dataset.rule) return act("relay_rule_remove", { id: b.dataset.rule });
    if ("add" in b.dataset) { D.adding = true; draw(); return $("#pl-folder")?.focus(); }
    if ("cancel" in b.dataset) { D.adding = false; return draw(); }
  }

  function onSubmit(e) {
    if (e.target.id !== "pl-add") return;
    e.preventDefault();
    const folder = $("#pl-folder").value.trim();
    if (!folder) return;
    D.adding = false;
    act("relay_folder", { folder, level: "full-auto" });
  }

  function enter() {
    draw();
    refresh();
    if (D.plugin === "kurtosis") K()?.enter();
    clearInterval(D.timer);
    D.timer = setInterval(refresh, 3000);
  }

  function leave() {
    K()?.leave();
    clearInterval(D.timer);
    D.timer = null;
  }

  const count = () => (D.v?.requests || []).length;

  const attach = () => {
    view().addEventListener("click", onClick);
    view().addEventListener("submit", onSubmit);
    for (const t of ["input", "change"]) view().addEventListener(t, (e) => { if (D.plugin === "kurtosis") K()?.onInput(e); });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", attach);
  else attach();
  window.SBPlugins = { D, draw: enter, leave, refresh, count, redraw };
})();
