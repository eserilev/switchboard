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

  window.sbDiagram = { html, draw, place, drawn, expand, close };
})();
