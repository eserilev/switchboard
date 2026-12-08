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
          flowchart: { curve: "basis", padding: 14, nodeSpacing: 36, rankSpacing: 48, htmlLabels: false, wrappingWidth: 260 },
          sequence: { mirrorActors: false, useMaxWidth: true },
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
    if (svg) return `<figure class="diagram">${svg}</figure>`;
    return `<figure class="diagram wait" data-src="${esc(key)}"><pre><code>${esc(key)}</code></pre></figure>`;
  }

  let queued = false;
  function draw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(async () => {
      queued = false;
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
          if (g.dataset.src === key) { g.innerHTML = svg; g.classList.remove("wait"); g.removeAttribute("data-src"); g.removeAttribute("data-busy"); }
        }
      }
    });
  }

  // Each paint of the page sets innerHTML, so a watch on the DOM finds new placeholders.
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) {
      if (n.nodeType === 1 && (n.matches?.("figure.diagram.wait") || n.querySelector?.("figure.diagram.wait"))) return draw();
    }
  }).observe(document.documentElement, { childList: true, subtree: true });

  window.sbDiagram = { html, draw };
})();
