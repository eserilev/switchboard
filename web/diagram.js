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
          },
          // "classic": the newer looks draw a light shadow that glows on a dark page.
          look: "classic",
          // Natural size: a wide tree scrolls sideways in its box, and its text stays readable.
          flowchart: { curve: "basis", padding: 6, nodeSpacing: 24, rankSpacing: 32, htmlLabels: false, wrappingWidth: 260, useMaxWidth: false },
          state: { useMaxWidth: false },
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

  // The HTML for one diagram. A drawn one comes back at once; a new one is a
  // placeholder that shows its source until draw() runs.
  function html(src) {
    const key = String(src ?? "").trim();
    const svg = done.get(key);
    if (svg) return `<figure class="diagram" data-fit="1">${svg}</figure>`;
    return `<figure class="diagram wait" data-src="${esc(key)}"><pre><code>${esc(key)}</code></pre></figure>`;
  }

  // A wide diagram shrinks to fit its box, but never below 80%: smaller text is hard
  // to read, so past that the box scrolls sideways.
  function fit(f) {
    const svg = f.querySelector("svg");
    const room = f.clientWidth - 24;
    const w = svg?.viewBox?.baseVal?.width || svg?.getBoundingClientRect().width || 0;
    if (!svg || !w || room <= 0 || w <= room) return;
    svg.style.width = `${Math.max(room, Math.round(w * 0.8))}px`;
  }

  let queued = false;
  function draw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(async () => {
      queued = false;
      for (const f of document.querySelectorAll("figure.diagram[data-fit]")) { f.removeAttribute("data-fit"); fit(f); }
      const figs = [...document.querySelectorAll("figure.diagram.wait:not([data-busy])")];
      if (!figs.length) return;
      let mm;
      try { mm = await load(); } catch (_) { return; }
      for (const f of figs) {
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
        // All figures with the same source get the SVG, also ones painted since.
        for (const g of document.querySelectorAll("figure.diagram.wait")) {
          if (g.dataset.src === key) { g.innerHTML = svg; g.classList.remove("wait"); g.removeAttribute("data-src"); g.removeAttribute("data-busy"); fit(g); }
        }
      }
    });
  }

  // Each paint of the page sets innerHTML, so a watch on the DOM finds new placeholders.
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) {
      if (n.nodeType === 1 && (n.matches?.("figure.diagram.wait, figure.diagram[data-fit]") || n.querySelector?.("figure.diagram.wait, figure.diagram[data-fit]"))) return draw();
    }
  }).observe(document.documentElement, { childList: true, subtree: true });

  // The text of a step with its diagram: the hub builds `mermaid` from the step's
  // `diagram` (SPEC 11.18). It goes after the first paragraph, the opening sentence.
  function place(what, mermaid) {
    const w = String(what ?? "");
    if (!mermaid) return w;
    const fence = "```mermaid\n" + String(mermaid).trim() + "\n```";
    const at = w.indexOf("\n\n");
    return at < 0 ? (w ? `${w}\n\n${fence}` : fence) : `${w.slice(0, at)}\n\n${fence}${w.slice(at)}`;
  }

  window.sbDiagram = { html, draw, place };
})();
