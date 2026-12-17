// Kurtosis (SPEC 43.3): the enclaves of the machine shown, the pane that started
// each, its nodes, its last slots and the logs of each service. Remove is here only:
// agents start enclaves, you remove them. plugins.js puts this page on screen.

(() => {
  const { invoke, esc, toast } = window.SB;
  const $ = (s) => document.querySelector(s);

  // `v`: kurtosis_state. `sel`: the uuid shown. `nodes`, `slots`, `logs`: the last
  // answers for the tabs, each with its uuid. `picked`: the keys of the log lines
  // picked for Send. `confirm`: the uuid whose Remove waits for a second click.
  const K = {
    v: null, error: null, sel: null, tab: "nodes", nodes: null, slots: null, logs: null, logError: null,
    svc: null, level: "all", find: "", follow: true, n: 500, picked: new Set(), anchor: null, note: "",
    confirm: null, removing: null, timer: null, tick: 0, inflight: new Set(), on: false,
  };
  const LEVELS = [["all", "All"], ["warn", "Warn +"], ["error", "Errors"]];
  const RANK = { "": 1, debug: 0, info: 1, warn: 2, error: 3 };
  // A message to an agent holds at most 8000 characters (mail::TEXT_MAX).
  const SEND_MAX = 7400;

  const ago = (s) => (s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : s < 172800 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.round(s / 86400)} days`);
  const short = (r) => (r && r.length > 14 ? `${r.slice(0, 6)}…${r.slice(-4)}` : r || "—");
  const cur = () => (K.v?.enclaves || []).find((e) => e.uuid === K.sel) || null;
  const mine = (x) => x && x.uuid === K.sel;
  const leftOver = (e) => !!e.pane && !e.pane_alive;
  const paneWord = (e) => (e.pane ? (e.pane_label ? `${e.pane} · ${e.pane_label}` : e.pane) : "outside Switchboard");
  const dora = (e) => (e.tools || []).find((t) => t.name === "dora" && t.ports.length);
  const lampOf = (e) => (e.state === "running" ? "on" : "off");

  function redraw() {
    window.SBPlugins?.redraw?.();
  }

  // The enclave shown: the one picked, else the newest that a live pane started.
  function pick() {
    const list = K.v?.enclaves || [];
    if (list.some((e) => e.uuid === K.sel)) return;
    const next = list.find((e) => !leftOver(e)) || list[0] || null;
    choose(next?.uuid || null);
  }

  function choose(uuid) {
    if (uuid === K.sel) return;
    K.sel = uuid;
    K.picked.clear();
    K.anchor = null;
    K.confirm = null;
    K.svc = null;
    K.logs = null;
    K.logError = null;
  }

  async function once(kind, fn) {
    if (K.inflight.has(kind)) return;
    K.inflight.add(kind);
    try {
      await fn();
    } finally {
      K.inflight.delete(kind);
    }
  }

  async function loadState() {
    try {
      K.v = await invoke("kurtosis_state");
      K.error = null;
    } catch (e) {
      K.error = String(e);
    }
    pick();
    redraw();
  }
  const refreshState = () => once("state", loadState);

  const refreshTab = (force) => once(`tab-${K.tab}`, async () => {
    const uuid = K.sel;
    if (!uuid) return;
    try {
      if (K.tab === "nodes") K.nodes = { uuid, ...(await invoke("kurtosis_nodes", { uuid })) };
      else if (K.tab === "slots") K.slots = { uuid, ...(await invoke("kurtosis_slots", { uuid })) };
      else if (K.tab === "logs" && K.svc && (K.follow || force)) {
        K.logs = { uuid, ...(await invoke("kurtosis_logs", { uuid, service: K.svc, lines: K.n })) };
        K.logError = null;
      }
    } catch (e) {
      if (K.tab === "logs") K.logError = String(e);
      else if (K.tab === "slots") K.slots = { uuid, error: String(e) };
      else K.nodes = { uuid, error: String(e) };
    }
    if (uuid === K.sel) redraw();
  });

  // The stats need the nodes on every tab; the Nodes tab reads them itself.
  function tick() {
    K.tick += 1;
    if (K.tick % 2 === 0) refreshState();
    if (K.tab !== "nodes" && K.tick % 3 === 0) once("tab-nodes", async () => {
      const uuid = K.sel;
      if (uuid) K.nodes = { uuid, ...(await invoke("kurtosis_nodes", { uuid }).catch((e) => ({ error: String(e) }))) };
    });
    if (K.tab === "slots" && K.tick % 3 !== 0) return;
    refreshTab();
  }

  function enter() {
    K.on = true;
    refreshState().then(() => refreshTab(true));
    clearInterval(K.timer);
    K.timer = setInterval(tick, 2000);
  }

  function leave() {
    K.on = false;
    clearInterval(K.timer);
    K.timer = null;
  }

  // ---- The side column: the enclaves, then those whose pane ended.

  function itemRow(e) {
    const sub = `${esc(e.pane || "no pane")} · ${ago(e.age)} · ${e.services.length} services`;
    return `<button type="button" class="ktenc" data-enc="${esc(e.uuid)}" ${e.uuid === K.sel ? 'aria-current="true"' : ""}>
      <span class="ktencname"><i class="pllamp ${lampOf(e)}"></i>${esc(e.name)}</span><span class="ktencsub">${sub}</span></button>`;
  }

  function item(active) {
    const v = K.v;
    const n = (v?.enclaves || []).length;
    const lamp = !v ? "off" : !v.installed || v.error ? "down" : v.engine || n ? "on" : "off";
    const word = !v ? "" : !v.installed ? "No Docker" : v.error ? "Error" : n ? `${n} enclave${n === 1 ? "" : "s"}` : v.engine ? "No enclaves" : "Engine off";
    let html = `<button type="button" class="plitem" data-plugin="kurtosis" aria-current="${active}"><i class="pllamp ${lamp}"></i><span class="plname">Kurtosis</span><span class="plword ${lamp}">${word}</span></button>`;
    if (!active || !v?.enclaves?.length) return html;
    const live = v.enclaves.filter((e) => !leftOver(e));
    const old = v.enclaves.filter(leftOver);
    if (live.length) html += `<div class="kthead">Enclaves</div><div class="ktlist">${live.map(itemRow).join("")}</div>`;
    if (old.length) html += `<div class="kthead bad">Left over · pane ended</div><div class="ktlist">${old.map(itemRow).join("")}</div>`;
    return html + '<p class="ktnote">Agents start enclaves. Only you remove them, from this page.</p>';
  }

  // ---- The main part.

  function stats(e) {
    const st = mine(K.nodes) && !K.nodes.error ? K.nodes.nodes : null;
    const bs = (st || []).map((x) => x.beacon).filter((b) => b && !b.error);
    const max = (f) => bs.reduce((m, b) => (b[f] != null && b[f] > m ? b[f] : m), -1);
    const head = max("head");
    const fin = max("finalized");
    const synced = (st || []).filter((x) => x.beacon && !x.beacon.error && !x.beacon.syncing && head - (x.beacon.head || 0) <= 2).length;
    const peers = bs.length ? Math.min(...bs.map((b) => b.peers ?? 0)) : null;
    const sl = mine(K.slots) && !K.slots.error ? K.slots : null;
    const missed = sl ? sl.slots.filter((s) => !s.proposed).length : null;
    const perEpoch = sl?.per_epoch;
    const wait = st ? "—" : "…";
    const tile = (k, v, sub, cls = "") => `<div class="ktstat ${cls}"><div class="ktk">${k}</div><div class="ktv">${v}</div><div class="kts">${sub}</div></div>`;
    const total = e.nodes.length;
    return `<div class="ktstats">
      ${tile("Head slot", head >= 0 ? head : wait, perEpoch && head >= 0 ? `epoch ${Math.floor(head / perEpoch)}` : "highest of the nodes")}
      ${tile("Finalized", fin >= 0 ? `epoch ${fin}` : wait, fin >= 0 && perEpoch && head >= 0 ? `${Math.floor(head / perEpoch) - fin} behind head` : "highest of the nodes")}
      ${tile("Missed slots", missed ?? "…", missed == null ? "open Slots" : `of the last ${sl.slots.length}`, missed ? "warn" : "")}
      ${tile("Nodes synced", st ? `${synced} / ${total}` : wait, st && synced < total ? `${total - synced} not in sync` : "within 2 slots of the head", st && synced < total ? "warn" : st ? "ok" : "")}
      ${tile("Peers", peers ?? wait, "fewest of a node", peers === 0 ? "bad" : "")}
    </div>`;
  }

  function nodeState(b, head) {
    if (!b) return ["wait", "…"];
    if (b.error) return ["bad", "No answer"];
    if (b.el_offline) return ["bad", "EL offline"];
    if (b.syncing) return ["warn", `Syncing, ${b.distance ?? "?"} behind`];
    const behind = head - (b.head || 0);
    if (behind > 2) return ["bad", `Behind ${behind}`];
    return ["ok", "Synced"];
  }

  function nodesTab(e) {
    if (!e.nodes.length) return '<p class="plnone">This enclave has no nodes of the ethereum-package (no cl-, el- or vc- services). Its services are in Logs.</p>';
    const st = mine(K.nodes) ? K.nodes : null;
    const by = new Map((st?.nodes || []).map((x) => [x.n, x.beacon]));
    const head = Math.max(-1, ...[...by.values()].filter((b) => b && !b.error).map((b) => b.head || 0));
    const logBtn = (svc, label) => (svc ? `<button type="button" class="btn sm" data-log="${esc(svc)}">${label}</button>` : "");
    const rows = e.nodes.map((n) => {
      const b = st ? by.get(n.n) || (n.beacon ? null : { error: "no beacon API" }) : null;
      const [cls, word] = nodeState(b, head);
      const num = (x) => (b && !b.error && x != null ? x : "—");
      return `<tr><th scope="row">node ${n.n}</th>
        <td><div class="ktcl">${esc(n.cl_client || "—")}</div><div class="ktel">${esc(n.el_client || "")}${n.vc ? " · vc" : ""}</div></td>
        <td class="ktnum${cls === "bad" && b && !b.error ? " bad" : ""}">${num(b?.head)}</td><td class="ktnum">${num(b?.finalized)}</td><td class="ktnum">${num(b?.peers)}</td>
        <td><span class="ktchip ${cls}">${esc(word)}</span></td>
        <td><div class="ktbtns">${logBtn(n.cl, "CL")}${logBtn(n.el, "EL")}${logBtn(n.vc, "VC")}</div></td></tr>`;
    }).join("");
    const err = st?.error ? `<p class="rerror">${esc(st.error)}</p>` : "";
    const tools = (e.tools || []).filter((t) => t.ports.length);
    const toolRow = tools.length ? `<div class="kttools"><span class="ktk">Services</span>${tools.map((t) => t.ports.map((p) =>
      `<button type="button" class="btn sm" data-open="${p.host}" data-title="${esc(t.name)}">${esc(t.name)}${t.ports.length > 1 ? ` · ${esc(p.name)}` : ""} ↗</button>`).join("")).join("")}</div>` : "";
    return `${err}<div class="ktscroll"><table class="kttable"><thead><tr><th scope="col">Node</th><th scope="col">Clients</th><th scope="col">Head</th><th scope="col">Finalized</th><th scope="col">Peers</th><th scope="col">State</th><th scope="col">Logs</th></tr></thead><tbody>${rows}</tbody></table></div>${toolRow}`;
  }

  // The services in the order of the nodes, then the others.
  function serviceOrder(e) {
    const out = [];
    for (const n of e.nodes) for (const s of [n.cl, n.el, n.vc]) if (s) out.push(s);
    for (const s of e.services) if (!out.includes(s.name)) out.push(s.name);
    return out;
  }

  const lineKey = (l) => `${l.at}|${l.time}|${l.text}`;

  function shownLines() {
    if (!mine(K.logs) || K.logs.service !== K.svc) return [];
    const min = { all: 0, warn: 2, error: 3 }[K.level];
    const f = K.find.trim().toLowerCase();
    return K.logs.lines.filter((l) => RANK[l.level] >= min && (!f || l.text.toLowerCase().includes(f)));
  }

  function pickedLines() {
    if (!mine(K.logs)) return [];
    return K.logs.lines.filter((l) => K.picked.has(lineKey(l)));
  }

  function logsTab(e) {
    const order = serviceOrder(e);
    if (!K.svc || !order.includes(K.svc)) K.svc = order[0] || null;
    const svcs = order.map((s) => `<button type="button" class="ktsvc" data-svc="${esc(s)}" ${s === K.svc ? 'aria-current="true"' : ""}>${esc(s)}</button>`).join("");
    const levels = LEVELS.map(([k, l]) => `<button type="button" data-level="${k}" aria-pressed="${K.level === k}">${l}</button>`).join("");
    const lines = shownLines();
    const picked = pickedLines();
    const pane = e.pane_alive ? e.pane : null;
    const bar = picked.length ? `<div class="ktpicked"><b>${picked.length} line${picked.length === 1 ? "" : "s"} picked</b>
        <input id="kt-note" class="ktinput" placeholder="What to look at (optional)" value="${esc(K.note)}" autocomplete="off" spellcheck="false">
        <button type="button" class="btn sm ktgo" data-send ${pane ? "" : 'disabled title="No live pane started this enclave. Use Copy."'}>Send to ${esc(pane || "pane")}</button>
        <button type="button" class="btn sm" data-copy>Copy</button><button type="button" class="btn sm ghost" data-clear>Clear</button></div>`
      : `<div class="kthint">Click a line to pick it, Shift-click for a range. Then send the lines to ${esc(pane || "an agent")}, or copy them.</div>`;
    const ran = mine(K.logs) && K.logs.service === K.svc;
    const body = K.logError ? `<p class="rerror">${esc(K.logError)}</p>`
      : !ran ? '<p class="plnone">Loading…</p>'
      : !lines.length ? `<p class="plnone">${K.logs.lines.length ? "No line matches." : "No lines yet."}</p>`
      : lines.map((l) => `<button type="button" class="ktline ${l.level || "plain"}${K.picked.has(lineKey(l)) ? " on" : ""}" data-k="${esc(lineKey(l))}" title="${esc(l.time)} UTC">${esc(l.text)}</button>`).join("");
    const head = ran ? `${esc(K.svc)} · ${K.logs.running ? "running" : "stopped"} · ${K.follow ? "following" : "paused"}` : esc(K.svc || "");
    return `<div class="ktlogs"><nav class="ktsvcs" aria-label="Services">${svcs}</nav><div class="ktlogmain">
      <div class="kttools"><div class="seg" role="group" aria-label="Level">${levels}</div>
        <label class="ktfind"><span>Find</span><input id="kt-find" class="ktinput" placeholder="slot, peer id, block root…" value="${esc(K.find)}" autocomplete="off" spellcheck="false"></label>
        <label class="ktfind"><span>Lines</span><select id="kt-n" class="ktinput">${[200, 500, 2000].map((n) => `<option value="${n}" ${K.n === n ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <button type="button" class="btn sm${K.follow ? " ktlive" : ""}" data-follow aria-pressed="${K.follow}">${K.follow ? "Following" : "Paused"}</button></div>
      ${bar}<div class="ktlog" role="log" aria-label="Log of ${esc(K.svc || "")}"><div class="ktloghead">${head}</div>${body}</div></div></div>`;
  }

  function slotsTab() {
    const sl = mine(K.slots) ? K.slots : null;
    if (!sl) return '<p class="plnone">Loading…</p>';
    if (sl.error) return `<p class="rerror">${esc(sl.error)}</p>`;
    const per = sl.per_epoch || 32;
    const old = [...sl.slots].reverse();
    const strip = old.map((s) => `<i class="ktsq ${s.slot === sl.head ? "head" : s.proposed ? "ok" : "miss"}" title="slot ${s.slot}${s.proposed ? "" : ": missed"}"></i>`).join("");
    const missed = sl.slots.filter((s) => !s.proposed).length;
    const rows = sl.slots.map((s) => `<tr><th scope="row">${s.slot}</th><td class="ktnum">${Math.floor(s.slot / per)}</td>
      <td><span class="ktchip ${s.proposed ? "ok" : "bad"}">${s.proposed ? "Proposed" : "Missed"}</span></td>
      <td class="ktnum">${s.proposer ?? "—"}</td><td class="ktroot" title="${esc(s.root || "")}">${esc(short(s.root))}</td></tr>`).join("");
    return `<div class="ktstrip" role="img" aria-label="The last ${old.length} slots: ${missed} missed">${strip}</div>
      <div class="ktstripx"><span>slot ${old[0]?.slot ?? ""}</span><span>as node ${sl.node} has them · ${per} slots an epoch</span><span>slot ${sl.head}</span></div>
      <div class="ktscroll"><table class="kttable"><thead><tr><th scope="col">Slot</th><th scope="col">Epoch</th><th scope="col">Status</th><th scope="col">Proposer</th><th scope="col">Root</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function header(e) {
    const list = K.v.enclaves;
    const opts = list.map((x) => `<option value="${esc(x.uuid)}" ${x.uuid === K.sel ? "selected" : ""}>${esc(x.name)}${leftOver(x) ? " (left over)" : ""}</option>`).join("");
    const d = dora(e);
    const remove = K.v.remove
      ? `<button type="button" class="btn small ktdanger" data-remove="${esc(e.uuid)}" ${K.removing ? "disabled" : ""}>${K.removing === e.uuid ? "Removing…" : "Remove enclave…"}</button>`
      : '<button type="button" class="btn small" disabled title="The hub can\'t find the kurtosis program. Set kurtosis = &quot;&lt;path&gt;&quot; in the config.">Remove enclave…</button>';
    return `<header class="head plbar ktbar"><i class="pllamp ${lampOf(e)}"></i><h1 class="kttitle">${esc(e.name)}</h1>
      <select class="ktpick ktinput" id="kt-pick" aria-label="Enclave">${opts}</select><span class="sp"></span>
      ${e.pane_alive ? `<button type="button" class="btn small" data-pane="${esc(e.pane)}">Go to ${esc(e.pane)}</button>` : ""}
      ${d ? `<button type="button" class="btn small" data-dora="${d.ports[0].host}">Dora</button><button type="button" class="btn small" data-open="${d.ports[0].host}" data-title="Dora">Dora in browser ↗</button>` : ""}
      ${remove}</header>`;
  }

  function confirmBox(e) {
    if (K.confirm !== e.uuid) return "";
    return `<div class="ktconfirm" role="alertdialog" aria-labelledby="kt-cq"><span id="kt-cq">Remove <b>${esc(e.name)}</b>? This stops and deletes its ${e.services.length} services and all their data.</span>
      <button type="button" class="btn sm" data-cancel>Cancel</button><button type="button" class="btn sm ktdanger solid" data-really="${esc(e.uuid)}">Remove enclave</button></div>`;
  }

  function main() {
    const v = K.v;
    const wrap = (h1, body) => `<div class="plmain"><header class="head plbar"><h1>${h1}</h1></header><div class="plbody">${body}</div></div>`;
    if (K.error) return wrap("Kurtosis", `<p class="rerror">${esc(K.error)}</p>`);
    if (!v) return wrap("Kurtosis", '<p class="plnone">Loading…</p>');
    if (!v.installed) return wrap("Kurtosis", `<p class="plnone">${esc(v.why || "Docker isn't installed on this computer.")} Kurtosis runs its enclaves in Docker.</p>`);
    if (v.error) return wrap("Kurtosis", `<p class="rerror">Docker didn't answer: ${esc(v.error)}</p>`);
    const e = cur();
    if (!e) return wrap("Kurtosis", `<p class="plnone">${v.engine ? "No enclaves on this computer." : "No enclaves, and the Kurtosis engine isn't running."} When an agent runs <code>kurtosis run</code>, its enclave shows here with the pane that started it.</p>`);
    const meta = `<div class="ktmeta">Started by <b>${esc(paneWord(e))}</b>${leftOver(e) ? ' <span class="ktchip bad">pane ended</span>' : ""} · ${ago(e.age)} ago · ${e.running} of ${e.services.length} services running${e.image ? ` · <code>${esc(e.image)}</code>` : ""}</div>`;
    const tabs = [["nodes", "Nodes"], ["logs", "Logs"], ["slots", "Slots"]].map(([k, l]) =>
      `<button type="button" role="tab" class="kttab" data-tab="${k}" aria-selected="${K.tab === k}">${l}</button>`).join("");
    const body = K.tab === "logs" ? logsTab(e) : K.tab === "slots" ? slotsTab() : nodesTab(e);
    return `<div class="plmain">${header(e)}<div class="plbody ktbody">${meta}${confirmBox(e)}${stats(e)}
      <div class="kttabs" role="tablist">${tabs}</div><div class="ktpanel" role="tabpanel">${body}</div></div></div>`;
  }

  // ---- What the buttons do.

  async function openPort(port, title, inApp) {
    try {
      const url = await invoke("port_url", { port: Number(port) });
      if (inApp) await invoke("web_window", { url, title });
      else await invoke("open_url", { url });
    } catch (e) {
      toast(e);
    }
  }

  // The message for the agent: where the lines come from, the lines, and your note.
  function compose(e, svc, lines, note) {
    let kept = lines.map((l) => l.text);
    let cut = 0;
    const text = () => {
      const from = lines[cut]?.time;
      const to = lines[lines.length - 1]?.time;
      const span = from && to ? ` (${from} to ${to} UTC)` : "";
      const more = cut ? `\n(${cut} earlier picked line${cut === 1 ? "" : "s"} left out: too long for one message)` : "";
      return `Log lines of ${svc} in the Kurtosis enclave ${e.name}${span}:\n\`\`\`\n${kept.join("\n")}\n\`\`\`${more}${note ? `\n\n${note}` : ""}`;
    };
    while (text().length > SEND_MAX && kept.length > 1) {
      kept = kept.slice(1);
      cut += 1;
    }
    return text().slice(0, SEND_MAX);
  }

  async function send(e) {
    const lines = pickedLines();
    if (!lines.length || !e.pane_alive) return;
    const msg = compose(e, K.svc, lines, K.note.trim());
    try {
      const r = await invoke("pane_say", { id: e.pane, text: msg });
      toast(r?.queued ? `${e.pane} is working: the lines go in when its turn ends.` : `Sent ${lines.length} line${lines.length === 1 ? "" : "s"} to ${e.pane}.`);
      K.picked.clear();
      K.note = "";
      redraw();
    } catch (err) {
      toast(err);
    }
  }

  async function remove(uuid) {
    const e = (K.v?.enclaves || []).find((x) => x.uuid === uuid);
    if (!e) return;
    K.confirm = null;
    K.removing = uuid;
    redraw();
    try {
      const r = await invoke("kurtosis_remove", { uuid });
      toast(r?.said || `Removed ${e.name}.`);
    } catch (err) {
      toast(err);
    }
    K.removing = null;
    await refreshState();
  }

  function pickLine(key, shift) {
    const shown = shownLines().map(lineKey);
    if (shift && K.anchor && shown.includes(K.anchor)) {
      const [a, b] = [shown.indexOf(K.anchor), shown.indexOf(key)].sort((x, y) => x - y);
      for (const k of shown.slice(a, b + 1)) K.picked.add(k);
    } else if (K.picked.has(key)) K.picked.delete(key);
    else K.picked.add(key);
    K.anchor = key;
    // Picking stops the follow, so the lines stay where they are.
    if (K.picked.size) K.follow = false;
    redraw();
  }

  // True when the click was this page's.
  function onClick(ev, b) {
    const e = cur();
    const d = b.dataset;
    if (d.enc) { choose(d.enc); redraw(); refreshTab(true); return true; }
    if (d.tab) { K.tab = d.tab; redraw(); refreshTab(true); return true; }
    if (!e) return false;
    if (d.log) { K.tab = "logs"; K.svc = d.log; K.picked.clear(); K.follow = true; K.logs = null; redraw(); refreshTab(true); return true; }
    if (d.svc) { K.svc = d.svc; K.picked.clear(); K.anchor = null; K.logs = null; K.follow = true; redraw(); refreshTab(true); return true; }
    if (d.level) { K.level = d.level; redraw(); return true; }
    if ("follow" in d) { K.follow = !K.follow; redraw(); if (K.follow) refreshTab(true); return true; }
    if (d.k) { pickLine(d.k, ev.shiftKey); return true; }
    if ("send" in d) { send(e); return true; }
    if ("copy" in d) { window.SB.copyText(pickedLines().map((l) => l.text).join("\n")); toast("Copied."); return true; }
    if ("clear" in d) { K.picked.clear(); K.anchor = null; redraw(); return true; }
    if (d.pane) { window.SB.expand(d.pane); return true; }
    if (d.dora) { openPort(d.dora, `Dora · ${e.name}`, true); return true; }
    if (d.open) { openPort(d.open, d.title, false); return true; }
    if (d.remove) { K.confirm = d.remove; redraw(); return true; }
    if ("cancel" in d) { K.confirm = null; redraw(); return true; }
    if (d.really) { remove(d.really); return true; }
    return false;
  }

  function onInput(ev) {
    const t = ev.target;
    if (t.id === "kt-find") { K.find = t.value; redraw(); return true; }
    if (t.id === "kt-note") { K.note = t.value; return true; }
    if (t.id === "kt-n" && ev.type === "change") { K.n = Number(t.value) || 500; refreshTab(true); return true; }
    if (t.id === "kt-pick" && ev.type === "change") { choose(t.value); redraw(); refreshTab(true); return true; }
    return false;
  }

  // After a draw: a following log shows its end.
  function after() {
    const log = $("#view-plugins .ktlog");
    if (log && K.follow) log.scrollTop = log.scrollHeight;
  }

  window.SBKurtosis = { D: K, item, main, enter, leave, onClick, onInput, after, refresh: loadState, compose };
})();
