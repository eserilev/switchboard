// Writing (SPEC 45): drafts in nvim, with a preview and Claude. The side column
// lists the drafts by kind, then Voice. A draft shows in the layout of the Work
// tab, with the preview where the terminal goes: nvim on the left, the preview on
// the top right, and Claude under it. The live pane moves into this screen, as in
// the Work tab. app.js calls in here through `SBWriting`.
(() => {
  const { S, invoke, esc, setHTML, paneById, toast, listen, writingOf } = window.SB;
  const $ = (s) => document.querySelector(s);

  // `v`: the last writing_list. `kind` and `name`: the draft that shows. `mode`:
  // the draft, the New draft form, or a kind under Voice. `pane`: the Claude pane.
  const W = { v: null, error: null, kind: null, name: null, mode: "draft", voice: null, pane: null, opening: false, seq: 0, text: null, textError: null };
  try {
    const last = JSON.parse(localStorage.getItem("sb.writing.draft") || "null");
    if (last) { W.kind = last.kind; W.name = last.name; }
  } catch (_) { /* no storage: start empty */ }
  const remember = () => { try { localStorage.setItem("sb.writing.draft", JSON.stringify({ kind: W.kind, name: W.name })); } catch (_) { /* a convenience only */ } };

  const kinds = () => W.v?.kinds || [];
  const kindOf = (id) => kinds().find((k) => k.id === id);
  const drafts = () => W.v?.drafts || [];
  const draft = () => drafts().find((d) => d.kind === W.kind && d.name === W.name);
  const shows = () => S.tab === "writing" && S.termHost === "writing" && !!S.live && S.live === W.pane;

  // `machineNo` counts the switches: an answer of the machine before is dropped.
  let machineNo = 0;
  async function refresh() {
    const no = machineNo;
    try {
      const v = await invoke("writing_list");
      if (no !== machineNo) return;
      W.v = v;
      W.error = null;
    } catch (e) {
      if (no !== machineNo) return;
      W.error = String(e);
    }
    window.SB.drawTabs();
    if (S.tab === "writing") { drawSide(); drawBar(); }
  }

  // A draft that both machines changed is there twice, with the same title (45.7):
  // the second one says where it is from.
  function copyOf(d) {
    const m = /^(.+)-from-([a-z0-9-]+?)(?:-\d+)?$/.exec(d.name);
    return m && drafts().some((x) => x.kind === d.kind && x.name === m[1]) ? m[2] : "";
  }
  const titleOf = (d) => (copyOf(d) ? `${d.title} (from ${copyOf(d)})` : d.title);

  // The state of the sync with the other machine, or nothing when there is none.
  function syncLine() {
    const s = W.v?.sync;
    if (!s) return "";
    if (s.error) return `<p class="wrsync bad" role="status">Sync problem: ${esc(s.error)}</p>`;
    const text = s.up ? `${s.at ? "Synced with" : "Connected to"} ${s.machine}` : `No link to ${s.machine}. Your changes sync when it is back.`;
    return `<p class="wrsync" role="status">${esc(text)}</p>`;
  }

  // The side column: the drafts of each kind, New draft, then Voice with a row per kind.
  function drawSide() {
    const cur = (on) => (on ? ' aria-current="page"' : "");
    const groups = kinds().map((k) => {
      const ds = drafts().filter((d) => d.kind === k.id);
      const rows = ds.map((d) => `<button type="button" class="plsub wrdraft" data-kind="${esc(d.kind)}" data-name="${esc(d.name)}"${cur(W.mode === "draft" && W.kind === d.kind && W.name === d.name)} title="${esc(d.name)}.md">${esc(titleOf(d))}</button>`).join("");
      return `<div class="wrgroup"><div class="wrkind">${esc(k.title)}</div>${rows || '<div class="plnone wrnone">No drafts yet</div>'}</div>`;
    }).join("");
    const voice = kinds().map((k) => `<button type="button" class="plsub wrvoice" data-voice="${esc(k.id)}"${cur(W.mode === "voice" && W.voice === k.id)}>${esc(k.title)}</button>`).join("");
    const broken = (W.v?.broken || []).map((b) => `<div class="lnbroken" title="${esc(b.error)}">${esc(b.id)}.md: ${esc(b.error)}</div>`).join("");
    const err = W.error ? `<p class="rerror">${esc(W.error)}</p>` : "";
    setHTML($("#wrside"), `<div class="plhead">Drafts</div>${err}${groups}<button type="button" class="btn small wrnew" data-new${cur(W.mode === "new")}>New draft</button>${syncLine()}
      <div class="plhead wrvhead">Voice</div>${voice}${broken}`);
  }

  // The header: the draft's title, then its kind and file in mono.
  function drawBar() {
    const d = draft();
    let title = "Writing";
    let meta = "";
    if (W.mode === "new") title = "New draft";
    else if (W.mode === "voice") { title = "Voice"; meta = kindOf(W.voice)?.title || ""; }
    else if (d) { title = titleOf(d); meta = `${kindOf(d.kind)?.title || d.kind} · ${d.name}.md`; }
    setHTML($("#wrbar"), `<h1 class="wrtitle">${esc(title)}</h1>${meta ? `<span class="hmeta wrmeta">${esc(meta)}</span>` : ""}<span class="sp"></span>`);
  }

  // Empties the host, but never the live pane: after a collapse it stays here,
  // hidden, until another screen takes it.
  function clearHost() {
    for (const c of [...$("#wrhost").children]) if (c.id !== "live") c.remove();
  }

  // A box in the host in place of the draft: a message, the New draft form, or a kind.
  function box(html) {
    if (S.termHost === "writing" && S.live) window.SB.collapse(true);
    let el = $("#wrhost > .wrbox");
    if (!el) {
      clearHost();
      el = document.createElement("div");
      el.className = "wrbox";
      $("#wrhost").appendChild(el);
    }
    setHTML(el, html);
    return el;
  }

  function drawEmpty() {
    if (shows() || W.mode !== "draft") return;
    const d = draft();
    box(`<div class="wempty">${W.opening ? "Opening…" : d ? `<button class="btn primary" type="button" data-open>Open ${esc(d.title)}</button>` : "Pick a draft on the left, or press New draft."}</div>`);
  }

  function drawNew() {
    const opts = kinds().map((k) => `<option value="${esc(k.id)}"${k.id === (W.kind || kinds()[0]?.id) ? " selected" : ""}>${esc(k.title)}</option>`).join("");
    box(`<form class="plcard wrform" id="wr-form"><div class="plctitle"><h2>New draft</h2></div>
      <label for="wr-kind">Kind</label><select id="wr-kind">${opts}</select>
      <label for="wr-title">Title</label><input id="wr-title" placeholder="Why the slot was off by one" autocomplete="off" required>
      <div class="lnacts"><button class="btn primary" type="submit">Create</button></div></form>`);
    $("#wr-title")?.focus();
  }

  // A kind as its file says: what Voice will read and where a draft goes.
  function drawVoice() {
    const k = kindOf(W.voice);
    if (!k) return box('<div class="wempty">This kind is gone.</div>');
    const chips = (xs) => (xs.length ? xs.map((x) => `<span class="lnchip mono">${esc(x)}</span>`).join("") : '<span class="plnone">None</span>');
    const samples = (k.samples || []).map((s) => Object.entries(s).map(([a, b]) => `${a}: ${b}`).join(""));
    box(`<section class="plcard lncard"><div class="plctitle"><h2>${esc(k.title)}</h2><span>version ${k.version}</span></div>
      <dl class="lnfacts">
        <dt>Samples</dt><dd>${chips(samples)}</dd>
        <dt>Facts</dt><dd>${chips(k.facts || [])}</dd>
        <dt>Publish</dt><dd><span class="lnchip mono">${esc(k.publish)}</span></dd>
        <dt>File</dt><dd><span class="lnchip mono">${esc(window.SB.home(`${W.v?.dir || ""}/${k.id}.md`))}</span></dd>
      </dl>
      <div class="lntext">${esc(k.text || "")}</div></section>`);
  }

  // The preview (45.3): the review's renderer, so raw HTML and remote images show as
  // text. An image of the draft's own folder shows; the hub reads it.
  const imgCache = new Map();
  const localSrc = (href) => !!href && !/^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith("/") && !href.split("/").includes("..");
  function render(text) {
    return window.SBReview.markdown(text, (href, title, alt) => (localSrc(href) ? `<img data-wimg="${esc(href)}" alt="${esc(alt || "")}">` : esc(alt || href || "")));
  }
  function drawPreview() {
    const el = $("#wprev");
    const head = $("#pprev .parthead");
    const d = draft();
    setHTML(head, `<span class="pn">preview</span>${d ? `<span class="prel mono">${esc(d.name)}.md</span>` : ""}<span class="sp"></span>`);
    const top = el.scrollTop;
    setHTML(el, W.textError ? `<p class="rerror">${esc(W.textError)}</p>` : W.text == null ? '<p class="plnone">Loading…</p>' : render(W.text));
    el.scrollTop = top;
    const kind = W.kind;
    for (const img of el.querySelectorAll("img[data-wimg]")) {
      const src = img.dataset.wimg;
      const key = `${kind}/${src}`;
      const got = imgCache.get(key) || invoke("writing_image", { kind, src });
      imgCache.set(key, got);
      got.then((url) => { if (img.isConnected) img.src = url; }).catch((e) => { imgCache.delete(key); if (img.isConnected) img.replaceWith(document.createTextNode(`${img.alt || src} (${e})`)); });
    }
  }
  async function loadText() {
    const { kind, name } = W;
    const no = machineNo;
    if (!kind || !name) return;
    try {
      const r = await invoke("writing_text", { kind, name });
      if (W.kind !== kind || W.name !== name || no !== machineNo) return;
      W.text = r.text;
      W.textError = null;
    } catch (e) {
      W.textError = String(e);
    }
    drawPreview();
  }

  // Shows a draft: the hub opens it in the nvim of its kind's folder and starts the
  // Claude pane there; the pane moves into this screen with nvim and the preview.
  // Each await can end with you on another screen or draft: then the open stops.
  async function open(kind, name) {
    if (W.kind !== kind || W.name !== name) { W.text = null; W.textError = null; }
    W.kind = kind; W.name = name; W.mode = "draft";
    remember();
    const seq = ++W.seq;
    const still = () => S.tab === "writing" && W.seq === seq;
    W.opening = true;
    drawSide(); drawBar();
    if (!shows()) drawEmpty();
    try {
      const r = await invoke("writing_open", { kind, name });
      await window.SB.refreshPanes();
      if (!still()) return;
      if (!(shows() && S.live === r.claude)) {
        W.pane = r.claude;
        clearHost();
        await window.SB.expand(r.claude, $("#wrhost"));
        if (!still() || !shows()) return;
      }
      if (S.settings?.nvim) await window.SBParts.show("nvim", r.claude);
      if (!still()) return;
      drawPreview();
      await loadText();
    } catch (e) {
      toast(e);
    } finally {
      if (W.seq === seq) {
        W.opening = false;
        if (S.tab === "writing") { drawBar(); drawEmpty(); }
      }
    }
  }

  function draw() {
    drawSide();
    drawBar();
    if (!W.v) refresh();
    if (W.mode === "new") return drawNew();
    if (W.mode === "voice") return drawVoice();
    if (shows()) { drawPreview(); return; }
    // The draft of the last time opens again when its Claude pane still runs.
    const d = draft();
    const running = d && S.panes.some((p) => writingOf(p) && p.lamp !== "ended" && p.tree.endsWith(`/${d.kind}`));
    if (running && !W.opening) return open(d.kind, d.name);
    drawEmpty();
  }

  $("#wrside").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.name) return open(b.dataset.kind, b.dataset.name);
    if (b.dataset.new != null) { W.mode = "new"; drawSide(); drawBar(); return drawNew(); }
    if (b.dataset.voice) { W.mode = "voice"; W.voice = b.dataset.voice; drawSide(); drawBar(); return drawVoice(); }
  });
  $("#wrhost").addEventListener("click", (e) => {
    if (e.target.closest("[data-open]") && draft()) open(W.kind, W.name);
  });
  $("#wrhost").addEventListener("submit", async (e) => {
    if (e.target.id !== "wr-form") return;
    e.preventDefault();
    const kind = $("#wr-kind").value;
    const title = $("#wr-title").value.trim();
    if (!kind || !title) return;
    try {
      const d = await invoke("writing_new", { kind, title });
      await refresh();
      if (S.tab === "writing") open(d.kind, d.name);
    } catch (err) {
      toast(err);
    }
  });

  // nvim wrote a draft, or Claude edited one (45.3): the preview draws it again.
  listen("writing_saved", (e) => {
    const p = e.payload || {};
    imgCache.clear();
    if (p.kind === W.kind && (p.name == null || p.name === W.name) && W.mode === "draft") loadText();
    // A new heading is a new title in the list.
    refresh();
  });

  // The sync changed files here, or its state changed (45.7). nvim reads a changed
  // draft again on its own. A draft that is gone leaves the preview as it was.
  listen("writing_synced", async (e) => {
    const { copies = [] } = e.payload || {};
    imgCache.clear();
    await refresh();
    if (W.mode === "draft" && draft()) loadText();
    const names = copies.filter((k) => k.endsWith(".md")).map((k) => {
      const [root, a, b] = k.slice(0, -3).split("/");
      return root === "drafts" ? drafts().find((d) => d.kind === a && d.name === b)?.title || b : `the kind ${a}`;
    });
    if (names.length) toast(`Both machines changed ${names.join(", ")}. Both versions are in Writing.`);
  });

  // The window shows the other machine (29.13): its drafts, not the last one's.
  function machine() {
    machineNo++;
    W.seq++;
    Object.assign(W, { v: null, error: null, mode: "draft", voice: null, pane: null, opening: false, text: null, textError: null });
    imgCache.clear();
    refresh();
  }

  // Shows a Writing pane from elsewhere (a notice, the next pane that waits).
  function go(p) {
    W.mode = "draft";
    W.pane = p.id;
    const kind = p.tree.split("/").filter(Boolean).pop();
    if (kind !== W.kind) { W.kind = kind; W.name = drafts().find((d) => d.kind === kind)?.name || null; }
    if (S.tab !== "writing") return window.SB.setTab("writing");
    if (W.name) open(W.kind, W.name);
    else draw();
  }

  window.SBWriting = {
    W,
    draw,
    go,
    refresh,
    machine,
    count: () => drafts().length,
    // The live pane left this screen (a collapse, or its pane ended).
    collapsed: () => { if (S.tab === "writing" && W.mode === "draft") { drawBar(); drawEmpty(); } },
  };
  refresh();
})();
