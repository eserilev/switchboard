// Mermaid diagrams in text from the agent: the story of a guide, a step, an answer.
// A ```mermaid block becomes a placeholder; draw() turns each placeholder into an SVG.
// Mermaid is large (vendor/mermaid), so it loads only when the first diagram shows.
// It runs in "strict" mode: Mermaid cleans the SVG and allows no click handlers or
// HTML in labels, because the diagram text comes from the agent.
(() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // The same source draws the same SVG, so a repaint of the page puts it back at once.
  const done = new Map();
  let loading = null;
  let seq = 0;

  const css = (name, dflt) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || dflt;

  function load() {
    if (loading) return loading;
    loading = new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = "vendor/mermaid/mermaid.min.js";
      s.onload = () => {
        const fg = css("--fg", "#dfe4ec"), line = css("--line", "#2c3442"), panel = css("--panel", "#1a1f28");
        const accent = css("--accent", "#d9b56c"), muted = css("--muted", "#8b95a6");
        window.mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: "base",
          fontFamily: css("--body", "system-ui, sans-serif"),
          themeVariables: {
            darkMode: true,
            background: "transparent",
            fontSize: "13px",
            primaryColor: css("--panel-2", "#222936"),
            primaryTextColor: fg,
            primaryBorderColor: muted,
            secondaryColor: panel,
            tertiaryColor: panel,
            lineColor: muted,
            textColor: fg,
            mainBkg: css("--panel-2", "#222936"),
            nodeBorder: muted,
            clusterBkg: "transparent",
            clusterBorder: line,
            edgeLabelBackground: css("--bg", "#12161d"),
            actorBkg: css("--panel-2", "#222936"),
            actorBorder: muted,
            actorTextColor: fg,
            signalColor: fg,
            signalTextColor: fg,
            noteBkgColor: css("--hl-bg", "#2a2518"),
            noteBorderColor: accent,
            noteTextColor: fg,
            git0: accent,
            // The lanes and bars of a slot timeline.
            sectionBkgColor: "rgba(255,255,255,0.03)",
            altSectionBkgColor: "transparent",
            sectionBkgColor2: "rgba(255,255,255,0.03)",
            taskBkgColor: "#4a5a75",
            taskBorderColor: muted,
            taskTextColor: fg,
            taskTextOutsideColor: fg,
            taskTextLightColor: fg,
            taskTextDarkColor: fg,
            doneTaskBkgColor: "#2a3240",
            doneTaskBorderColor: line,
            critBkgColor: "#e5928a",
            critBorderColor: "#e5928a",
            gridColor: line,
            vertLineColor: accent,
            activeTaskBkgColor: accent,
            activeTaskBorderColor: accent,
            todayLineColor: accent,
          },
          // "classic": the newer looks draw a light shadow that glows on a dark page.
          look: "classic",
          // Natural size: a wide tree scrolls sideways in its box, and its text stays readable.
          flowchart: { curve: "basis", padding: 10, nodeSpacing: 24, rankSpacing: 32, htmlLabels: false, wrappingWidth: 260, useMaxWidth: false },
          state: { useMaxWidth: false },
          // A slot timeline (SPEC 11.18): a time axis, a lane per actor, deadlines as lines.
          gantt: { useMaxWidth: false, useWidth: 960, barHeight: 20, barGap: 6, topPadding: 36, leftPadding: 110, rightPadding: 20, gridLineStartPadding: 30, fontSize: 12, sectionFontSize: 12, numberSectionStyles: 2, displayMode: "compact" },
          sequence: {
            mirrorActors: false, useMaxWidth: false, showSequenceNumbers: true,
            width: 110, height: 36, actorMargin: 36, boxMargin: 6, messageMargin: 30,
            actorFontSize: 13, messageFontSize: 13, noteFontSize: 12,
          },
        });
        ok(window.mermaid);
      };
      s.onerror = () => { loading = null; fail(new Error("Mermaid did not load")); };
      document.head.appendChild(s);
    });
    return loading;
  }

  // A diagram that plays step by step (SPEC 11.18). The hub sends `play` for a
  // message_flow: the number of steps, and the step that owns each note and red box.
  // The window draws the whole diagram once, so nothing moves; step k shows steps 1
  // to k, fades the rest, and marks step k in gold. Step 0 is the whole diagram. The
  // step is kept in `pos`, so a repaint of the page keeps it.
  const figs = new Map(); // key → { src, play }, for each diagram on the page
  const byFull = new Map(); // full source → play, for a ```mermaid block of a step
  const pos = new Map(); // key → step
  const timers = new Map(); // key → interval of Play
  const PLAY_MS = 1400;
  const hash = (t) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h.toString(36); };
  const wait = (tag, cls, src) => `<${tag} class="${cls} wait" data-src="${esc(src)}"><pre><code>${esc(src)}</code></pre></${tag}>`;

  function player(key, n, k) {
    const btn = (act, label, title, off) => `<button type="button" class="dbtn" data-dact="${act}" title="${title}"${off ? " disabled" : ""}>${label}</button>`;
    return `<div class="dplay" data-dkey="${key}">${btn("play", timers.has(key) ? "❚❚ Pause" : "▶ Play", "Play the steps one by one")}${btn("prev", "‹", "The step before", k === 0)}${btn("next", "›", "The next step", k === n)}<span class="dpos">${k ? `Step ${k} of ${n}` : `All ${n} steps`}</span></div>`;
  }

  // The HTML for one diagram. A drawn one comes back at once; a new one is a
  // placeholder that shows its source until draw() runs. With `play`, a player.
  // Each has an Expand button for the full view, as the code on the phone has.
  function html(src, play, title) {
    const full = String(src ?? "").trim();
    if (full.startsWith(TL)) return tlHtml(full, title);
    let p = play?.steps ? play : byFull.get(full);
    if (!(p?.steps > 1)) p = null;
    const key = hash(full);
    figs.set(key, { src: full, play: p, title: title || figs.get(key)?.title || "" });
    const svg = done.get(full);
    const stage = svg ? `<div class="dstage" data-fit="1">${svg}</div>` : wait("div", "dstage", full);
    const exp = `<button type="button" class="dexp" data-dexp aria-label="Show the diagram full screen">Expand</button>`;
    const bar = p ? player(key, p.steps, Math.min(pos.get(key) || 0, p.steps)) : "";
    return `<figure class="diagram${p ? " anim" : ""}" data-dkey="${key}">${exp}${stage}${bar}</figure>`;
  }

  // A slot timeline (SPEC 11.18). The hub sends checked data after the line
  // `%%sb-timeline`; this draws it with fixed rules, at the real width of its box,
  // so text stays 12 px on any screen. Events are numbered circles (a bar for a
  // span) on their actor's lane; their text is in a numbered list under the chart.
  // Points that would touch go to a new row of their lane, and deadline names that
  // would touch go to a new row above the axis. Nothing overlaps.
  const TL = "%%sb-timeline";
  const tlData = (full) => { try { return JSON.parse(full.slice(TL.length)); } catch (_) { return null; } };
  const secs = (t) => (t % 1000 === 0 ? `${t / 1000}s` : `${(t / 1000).toFixed(2).replace(/0$/, "")}s`);
  const when = (e) => (e.end != null ? `${secs(e.at)}–${secs(e.end)}` : secs(e.at));
  let canvas = null;
  function textW(t, px = 12, weight = 400) {
    canvas = canvas || document.createElement("canvas");
    const c = canvas.getContext("2d");
    c.font = `${weight} ${px}px ${css("--body", "system-ui, sans-serif")}`;
    return Math.ceil(c.measureText(String(t)).width);
  }

  function tlHtml(full, title) {
    const d = tlData(full);
    if (!d) return `<figure class="diagram bad"><pre><code>${esc(full)}</code></pre><figcaption>The timeline has an error.</figcaption></figure>`;
    const key = hash(full);
    figs.set(key, { src: full, play: null, title: title || figs.get(key)?.title || "" });
    const rows = [];
    for (const l of d.lanes || []) for (const e of l.events || []) rows.push({ ...e, actor: l.actor });
    rows.sort((a, b) => a.n - b.n);
    const list = rows.map((e) => `<li data-n="${e.n}"${e.late ? ' class="late"' : ""}><span class="tlnum">${e.n}</span><span class="tltime">${esc(when(e))}</span><span class="tlwho">${esc(e.actor)}</span><span class="tltext">${esc(e.label)}</span></li>`).join("");
    const exp = `<button type="button" class="dexp" data-dexp aria-label="Show the diagram full screen">Expand</button>`;
    return `<figure class="diagram tl" data-dkey="${key}">${exp}<div class="dstage tlstage"></div><ol class="tllegend">${list}</ol></figure>`;
  }

  // Lays out one timeline at width W. The same data and width give the same SVG.
  function tlSvg(d, W) {
    const slot = d.slot_ms || 12000;
    const lanes = d.lanes || [];
    const narrow = W < 560;
    const R = 16;
    const L = narrow ? 12 : Math.min(160, Math.max(60, ...lanes.map((l) => textW(l.actor, 12, 600))) + 20);
    const X = (t) => L + ((W - L - R) * t) / slot;
    const o = [];
    // Deadline names above the axis, in rows: a name that would touch the one
    // before it in a row goes to the next row.
    const ends = [];
    const marks = (d.marks || []).map((m) => {
      const text = `${m.label} · ${secs(m.at)}`;
      const w = textW(text, 12, 600);
      const x = Math.max(L + w / 2, Math.min(W - R - w / 2, X(m.at)));
      let r = 0;
      while (ends[r] != null && ends[r] + 10 > x - w / 2) r++;
      ends[r] = x + w / 2;
      return { ...m, text, x, r };
    });
    const top = 6 + ends.length * 18;
    const axis = top + 16;
    for (const m of marks) o.push(`<text class="tlmark" x="${m.x}" y="${6 + m.r * 18 + 12}" text-anchor="middle">${esc(m.text)}</text>`);
    // The axis: a tick each 0.5, 1, 2, 3 or 6 s, as many as fit at 40 px apart.
    const step = [500, 1000, 2000, 3000, 6000, 12000].find((s) => ((W - L - R) * s) / slot >= 40) || slot;
    o.push(`<line class="tlaxis" x1="${X(0)}" x2="${X(slot)}" y1="${axis}" y2="${axis}"/>`);
    for (let t = 0; t <= slot; t += step) {
      o.push(`<line class="tltick" x1="${X(t)}" x2="${X(t)}" y1="${axis - 4}" y2="${axis}"/><text class="tltickt" x="${X(t)}" y="${axis - 7}" text-anchor="middle">${secs(t)}</text>`);
    }
    // The lanes. In a lane, a point that would touch one before it goes to a new row.
    let y = axis + 8;
    const body = [];
    lanes.forEach((l, li) => {
      const rowEnd = [];
      const items = (l.events || []).map((e) => {
        const x0 = X(e.at), x1 = e.end != null ? Math.max(X(e.end), x0) : x0;
        const a = x0 - 12, b = Math.max(x1, x0) + 12;
        let r = 0;
        while (rowEnd[r] != null && rowEnd[r] + 2 > a) r++;
        rowEnd[r] = b;
        return { e, x0, x1, r };
      });
      const name = narrow ? 18 : 0;
      const h = name + Math.max(1, rowEnd.length) * 28 + 6;
      body.push(`<rect class="tllane${li % 2 ? " alt" : ""}" x="0" y="${y}" width="${W}" height="${h}"/>`);
      if (narrow) body.push(`<text class="tlactor" x="${L}" y="${y + 13}">${esc(l.actor)}</text>`);
      else body.push(`<text class="tlactor" x="${L - 12}" y="${y + h / 2 + 4}" text-anchor="end">${esc(l.actor)}</text>`);
      for (const { e, x0, x1, r } of items) {
        const cy = y + name + 17 + r * 28;
        const tip = `${e.n}. ${when(e)} · ${l.actor} · ${e.label}`;
        const bar = e.end != null ? `<rect class="tlspan" x="${x0}" y="${cy - 5}" width="${Math.max(4, x1 - x0)}" height="10" rx="5"/>` : "";
        body.push(`<g class="tlev${e.late ? " late" : ""}" data-n="${e.n}"><title>${esc(tip)}</title>${bar}<circle cx="${x0}" cy="${cy}" r="11"/><text x="${x0}" y="${cy + 4}" text-anchor="middle">${e.n}</text></g>`);
      }
      y += h;
    });
    // Deadline lines, from the name to the last lane, under the points.
    const lines = marks.map((m) => `<line class="tldead" x1="${X(m.at)}" x2="${X(m.at)}" y1="${6 + m.r * 18 + 16}" y2="${y}"/>`);
    const H = y + 4;
    return `<svg class="tlsvg" xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Slot timeline">${body.filter((x) => x.startsWith("<rect")).join("")}${lines.join("")}${o.join("")}${body.filter((x) => !x.startsWith("<rect")).join("")}</svg>`;
  }

  const tlWidth = new WeakMap();
  const tlResize = typeof ResizeObserver === "function" ? new ResizeObserver((list) => { for (const x of list) tlLay(x.target); }) : null;
  function tlLay(stage) {
    const fig = stage.closest("figure.diagram");
    const a = figs.get(fig?.dataset.dkey);
    const d = a && tlData(a.src);
    const W = Math.floor(stage.clientWidth);
    if (!d || W < 120 || tlWidth.get(stage) === W) return;
    tlWidth.set(stage, W);
    stage.innerHTML = tlSvg(d, W);
  }
  function tlFind(n) {
    for (const st of n.matches?.(".tlstage") ? [n] : n.querySelectorAll?.(".tlstage") || []) {
      tlLay(st);
      tlResize?.observe(st);
    }
  }
  window.addEventListener("resize", () => draw());
  // Hover or tap a point or a row of the list: both light up.
  const tlHot = (fig, n) => { for (const el of fig.querySelectorAll("[data-n]")) el.classList.toggle("hot", el.dataset.n === n); };
  document.addEventListener("mouseover", (e) => {
    const t = e.target.closest?.("figure.diagram.tl [data-n]");
    if (t) tlHot(t.closest("figure.diagram"), t.dataset.n);
  });
  document.addEventListener("mouseout", (e) => {
    const t = e.target.closest?.("figure.diagram.tl [data-n]");
    if (t && !t.contains(e.relatedTarget)) tlHot(t.closest("figure.diagram"), null);
  });
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("figure.diagram.tl [data-n]");
    if (t) tlHot(t.closest("figure.diagram"), t.dataset.n);
  });

  // The full view: the diagram alone over the whole screen, and on a phone turned
  // sideways, the whole width. It goes on <body>, so a repaint of the page keeps it.
  // Its player is the same player: both copies show the same step.
  function expand(key) {
    const a = figs.get(key);
    if (!a) return;
    close();
    const v = document.createElement("div");
    v.className = "dfull";
    v.setAttribute("role", "dialog");
    v.setAttribute("aria-label", "Diagram, full screen");
    v.innerHTML = `<div class="dfull-bar"><span class="dfull-title">${esc(a.title || "Diagram")}</span><span class="dfull-turn">Turn the phone for more room</span><button type="button" class="dclose" data-dclose aria-label="Close the full screen diagram">✕</button></div><div class="dfull-body">${html(a.src, a.play, a.title)}</div>`;
    document.body.appendChild(v);
  }
  function close() {
    for (const v of document.querySelectorAll(".dfull")) v.remove();
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.querySelector(".dfull")) { e.preventDefault(); e.stopPropagation(); close(); }
  }, true);

  // The parts of message i (from 0) in Mermaid's sequence SVG: its text, its arrow
  // and its number, in that order for each message. Notes and boxes come in the
  // order of the statements. If the counts do not match, the diagram does not play.
  function parts(svg, p) {
    const q = (sel) => [...svg.querySelectorAll(sel)];
    const texts = q("text.messageText"), lines = q(".messageLine0, .messageLine1"), nums = q("text.sequenceNumber");
    const noteRects = q("rect.note"), noteTexts = q("text.noteText"), boxes = q("rect.rect");
    const ok = texts.length === p.steps && lines.length === p.steps && nums.length === p.steps
      && noteRects.length === (p.notes || []).length && boxes.length === (p.boxes || []).length;
    return ok ? { texts, lines, nums, noteRects, noteTexts, boxes } : null;
  }
  function show(fig) {
    const a = figs.get(fig.dataset.dkey);
    const svg = fig.querySelector(".dstage svg");
    if (!a?.play || !svg) return;
    const x = parts(svg, a.play);
    if (!x) { fig.querySelector(".dplay")?.remove(); return; }
    const k = pos.get(fig.dataset.dkey) || 0;
    const seen = (step) => k === 0 || step <= k;
    const mark = (el, step) => {
      if (!el) return;
      el.classList.toggle("dlater", !seen(step));
      el.classList.toggle("dnow", k > 0 && step === k);
    };
    // The number's circle is a line of length 0 with a marker, right after the arrow.
    const circle = (line) => { const n = line?.nextElementSibling; return n?.matches("line[marker-start]") ? n : null; };
    for (let i = 0; i < a.play.steps; i++) for (const el of [x.texts[i], x.lines[i], circle(x.lines[i]), x.nums[i]]) mark(el, i + 1);
    (a.play.notes || []).forEach((step, j) => { mark(x.noteRects[j], step); mark(x.noteTexts[j], step); });
    (a.play.boxes || []).forEach((step, j) => mark(x.boxes[j], step));
  }

  // Shows step k of a player, in every copy of it on the page.
  function go(key, k) {
    const a = figs.get(key);
    if (!a?.play) return;
    pos.set(key, Math.max(0, Math.min(k, a.play.steps)));
    for (const f of document.querySelectorAll(`figure.diagram.anim[data-dkey="${key}"]`)) {
      const bar = f.querySelector(".dplay");
      if (bar) bar.outerHTML = player(key, a.play.steps, pos.get(key));
      show(f);
    }
  }
  function stop(key) {
    clearInterval(timers.get(key));
    timers.delete(key);
  }
  function play(key) {
    const a = figs.get(key);
    if (!a?.play) return;
    if (timers.has(key)) { stop(key); go(key, pos.get(key) || 0); return; }
    const k = pos.get(key) || 0;
    timers.set(key, setInterval(() => {
      const next = (pos.get(key) || 0) + 1;
      if (next >= a.play.steps) stop(key);
      go(key, next);
    }, PLAY_MS));
    // From the whole diagram or the end, Play starts at step 1.
    go(key, k === 0 || k === a.play.steps ? 1 : k + 1);
  }
  document.addEventListener("click", (e) => {
    const x = e.target.closest?.("[data-dexp], [data-dclose]");
    if (x) {
      e.preventDefault();
      e.stopPropagation();
      if (x.matches("[data-dclose]")) close();
      else expand(x.closest("figure.diagram")?.dataset.dkey);
      return;
    }
    const b = e.target.closest?.(".dplay [data-dact]");
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const key = b.closest(".dplay").dataset.dkey;
    const k = pos.get(key) || 0;
    const n = figs.get(key)?.play?.steps || 0;
    if (b.dataset.dact === "play") return play(key);
    stop(key);
    if (b.dataset.dact === "next") go(key, Math.min(n, k + 1));
    if (b.dataset.dact === "prev") go(key, Math.max(0, k - 1));
  }, true);

  // A wide diagram shrinks to fit its box, so a card never scrolls sideways; Expand
  // shows it bigger. The full view shrinks it to at most 80% (50% on a phone, which
  // has sharp pixels), and past that it scrolls: there the text must stay readable.
  function fit(f) {
    const svg = f.querySelector("svg");
    const w = svg?.viewBox?.baseVal?.width || svg?.getBoundingClientRect().width || 0;
    if (!svg || !w) return;
    // A card: CSS keeps it at most the width of its box (style.css), so it follows
    // the window and the panes when they change size.
    if (!f.closest(".dfull")) return;
    const room = (f.closest("figure.diagram") || f).clientWidth - 24;
    if (room <= 0 || w <= room) return;
    const least = room < 600 ? 0.5 : 0.8;
    svg.style.width = `${Math.max(room, Math.round(w * least))}px`;
  }

  const WAITING = ".dstage.wait";
  const FITTING = ".dstage[data-fit]";
  let queued = false;
  function draw() {
    if (queued) return;
    queued = true;
    // A timer, not requestAnimationFrame: a window in the background gets no frames,
    // and its diagrams must still be drawn.
    setTimeout(async () => {
      queued = false;
      // A timeline follows its box (ResizeObserver); each draw checks again, too.
      for (const st of document.querySelectorAll(".tlstage")) tlLay(st);
      for (const f of document.querySelectorAll(FITTING)) { f.removeAttribute("data-fit"); fit(f); const a = f.closest("figure.diagram.anim"); if (a) show(a); }
      const list = [...document.querySelectorAll(".dstage.wait:not([data-busy])")];
      if (!list.length) return;
      let mm;
      try { mm = await load(); } catch (_) { return; }
      for (const f of list) {
        const key = f.dataset.src || "";
        f.dataset.busy = "1";
        let svg = done.get(key);
        if (!svg) {
          try {
            svg = (await mm.render(`sbd${++seq}`, key)).svg;
            done.set(key, svg);
          } catch (e) {
            // A diagram with an error keeps its source, with the error under it.
            f.classList.remove("wait");
            f.classList.add("bad");
            f.insertAdjacentHTML("beforeend", `<figcaption>The diagram has an error: ${esc(String(e?.message || e).split("\n")[0])}</figcaption>`);
            continue;
          }
        }
        // All placeholders with the same source get the SVG, also ones painted since.
        for (const g of document.querySelectorAll(WAITING)) {
          if (g.dataset.src === key) { g.innerHTML = svg; g.classList.remove("wait"); g.removeAttribute("data-src"); g.removeAttribute("data-busy"); fit(g); const a = g.closest("figure.diagram.anim"); if (a) show(a); }
        }
      }
    }, 16);
  }

  // Each paint of the page sets innerHTML, so a watch on the DOM finds new placeholders.
  // A playing diagram gets its step at once, before the next frame: a repaint puts
  // back a clean SVG, and a window in the background has no frames.
  new MutationObserver((list) => {
    let more = false;
    for (const m of list) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      tlFind(n);
      for (const f of n.matches?.("figure.diagram.anim") ? [n] : n.querySelectorAll?.("figure.diagram.anim") || []) show(f);
      if (n.matches?.(`${WAITING}, ${FITTING}`) || n.querySelector?.(`${WAITING}, ${FITTING}`)) more = true;
    }
    if (more) draw();
  }).observe(document.documentElement, { childList: true, subtree: true });

  // The text of a step with its diagram: the hub builds `mermaid` from the step's
  // `diagram` (SPEC 11.18), and `mermaid_play` for one that plays. It goes after the
  // first paragraph, the opening sentence.
  function place(what, mermaid, play) {
    const w = String(what ?? "");
    if (!mermaid) return w;
    if (play?.steps) byFull.set(String(mermaid).trim(), play);
    const fence = "```mermaid\n" + String(mermaid).trim() + "\n```";
    const at = w.indexOf("\n\n");
    return at < 0 ? (w ? `${w}\n\n${fence}` : fence) : `${w.slice(0, at)}\n\n${fence}${w.slice(at)}`;
  }

  // The diagrams the Ask pane drew (`diagram_show`) for a step: those for this step
  // and those for the whole PR, newest first.
  function drawn(list, step) {
    const mine = (list || []).filter((d) => !d.step || d.step === step).slice().reverse();
    return mine.map((d) => `<section class="drawn"><div class="dlabel">Claude drew${d.title ? ` · ${esc(d.title)}` : ""}</div>${html(d.mermaid, d.play, d.title)}</section>`).join("");
  }

  window.sbDiagram = { html, draw, place, drawn, expand, close, tlSvg };
})();
