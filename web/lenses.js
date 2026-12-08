// Lenses (SPEC 44): angles of a review that you add in words. The library lists
// each lens as a card; a form adds or edits one. The hub keeps them as files in
// ~/.config/switchboard/lenses and runs the picked ones with the review guide.

(() => {
  const { invoke, esc, toast, $ } = window.SB;

  // `v`: the last lens_list. `sel`: the shown lens id. `edit`: the form, or null.
  const D = { v: null, error: null, sel: null, edit: null, busy: false };
  const view = () => $("#view-lenses");
  const lines = (t) => t.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
  const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "lens";

  async function refresh() {
    try {
      D.v = await invoke("lens_list");
      D.error = null;
    } catch (e) {
      D.error = String(e);
    }
    const ids = (D.v?.lenses || []).map((l) => l.id);
    if (!ids.includes(D.sel)) D.sel = ids[0] || null;
    if (!view().hidden) draw();
  }

  const lens = (id) => (D.v?.lenses || []).find((l) => l.id === id);

  function side() {
    const ls = D.v?.lenses || [];
    const item = (l) => `<button type="button" class="plsub lnitem" data-sel="${esc(l.id)}" ${D.sel === l.id && !D.edit ? 'aria-current="page"' : ""}><b>${esc(l.title)}</b><span>${esc((l.repos || []).join(", ") || "Any repo you turn it on for")}</span></button>`;
    const broken = (D.v?.broken || []).map((b) => `<div class="lnbroken" title="${esc(b.error)}">${esc(b.id)}.md: ${esc(b.error)}</div>`).join("");
    return `<aside class="plside"><div class="plhead">Lenses</div>${ls.map(item).join("")}${broken}
      <button type="button" class="btn small lnadd" data-new>Add lens</button></aside>`;
  }

  const chips = (xs, cls = "") => (xs || []).map((x) => `<span class="lnchip ${cls}">${esc(x)}</span>`).join("") || '<span class="plnone">None</span>';

  function card(l) {
    const diag = (l.diagrams || []).map((d) => `${d.kind}${d.when ? ` when ${d.when}` : ""}`);
    return `<section class="plcard lncard" aria-labelledby="ln-title"><div class="plctitle"><h2 id="ln-title">${esc(l.title)}</h2><span>version ${l.version}</span><span class="sp"></span>
        <button type="button" class="btn small" data-edit="${esc(l.id)}">Edit</button><button type="button" class="btn small danger" data-remove="${esc(l.id)}">Remove</button></div>
      ${l.description ? `<p class="lndesc">${esc(l.description)}</p>` : ""}
      <dl class="lnfacts">
        <dt>On for</dt><dd>${chips(l.repos)}</dd>
        <dt>Wakes on</dt><dd>${(l.when || []).length ? chips(l.when, "mono") : '<span class="plnone">Any changed file</span>'}</dd>
        <dt>Reads</dt><dd>${chips(l.sources, "mono")}</dd>
        ${(l.web || []).length ? `<dt>Fetches</dt><dd>${chips(l.web, "mono")}</dd>` : ""}
        ${diag.length ? `<dt>Diagrams</dt><dd>${chips(diag)}</dd>` : ""}
      </dl>
      <div class="lntext">${esc(l.text || "")}</div></section>`;
  }

  function form() {
    const f = D.edit;
    const kinds = D.v?.kinds || [];
    const dia = kinds.map((k) => {
      const d = (f.diagrams || []).find((x) => x.kind === k);
      return `<label class="lnkind"><input type="checkbox" data-kind="${esc(k)}" ${d ? "checked" : ""}> ${esc(k.replace(/_/g, " "))}</label><input class="lnwhen" data-when="${esc(k)}" placeholder="when, for example a change to fork choice" value="${esc(d?.when || "")}" ${d ? "" : "disabled"}>`;
    }).join("");
    return `<form class="plcard lnform" id="ln-form"><div class="plctitle"><h2>${f.isNew ? "Add lens" : `Edit ${esc(f.title)}`}</h2></div>
      <label for="ln-t">Title</label><input id="ln-t" value="${esc(f.title)}" placeholder="Compare with Prysm" required>
      <label for="ln-d">What it does, in one line</label><input id="ln-d" value="${esc(f.description)}" placeholder="Flags where the PR's logic differs from Prysm's for the same rule.">
      <label for="ln-x">What to look for</label><textarea id="ln-x" rows="7" placeholder="For each changed rule, find Prysm's code for the same rule and say where the two differ.">${esc(f.text)}</textarea>
      <label for="ln-r">On for these repos</label><input id="ln-r" value="${esc((f.repos || []).join(", "))}" placeholder="sigp/lighthouse">
      <label for="ln-w">Only when these files change</label><input id="ln-w" value="${esc((f.when || []).join(", "))}" placeholder="beacon_node/**, consensus/** (empty: any file)">
      <label for="ln-s">Code it may read</label><input id="ln-s" value="${esc((f.sources || []).join(", "))}" placeholder="OffchainLabs/prysm@develop, or a spec clone folder">
      <label for="ln-web">Pages it may fetch</label><input id="ln-web" value="${esc((f.web || []).join(", "))}" placeholder="eips.ethereum.org (must be a site in Settings)">
      <fieldset class="lnkinds"><legend>Diagrams to draw</legend>${dia}</fieldset>
      <div class="lnacts"><button class="btn" type="submit">${f.isNew ? "Create lens" : "Save lens"}</button><button class="btn ghost" type="button" data-cancel>Cancel</button></div></form>`;
  }

  function body() {
    if (D.error) return `<p class="rerror">${esc(D.error)}</p>`;
    if (!D.v) return '<p class="plnone">Loading…</p>';
    if (D.edit) return form();
    const l = lens(D.sel);
    if (!l) return '<p class="plnone lnempty">No lenses yet. A lens is one more angle for every review of a repo, such as "compare with Prysm" or "check it against the consensus spec". <button type="button" class="btn small" data-new>Add lens</button></p>';
    return card(l);
  }

  function draw() {
    view().innerHTML = `${side()}<div class="plmain"><header class="head plbar"><h1>Lenses</h1><span class="sp"></span></header><div class="plbody">${body()}</div></div>`;
  }

  function startEdit(l) {
    D.edit = l ? { ...l, isNew: false } : { isNew: true, id: "", title: "", description: "", repos: [], when: [], sources: [], web: [], diagrams: [], text: "" };
    draw();
    $("#ln-t")?.focus();
  }

  async function save() {
    const f = D.edit;
    const title = $("#ln-t").value.trim();
    const diagrams = [...view().querySelectorAll("[data-kind]")].filter((c) => c.checked).map((c) => ({ kind: c.dataset.kind, when: view().querySelector(`[data-when="${c.dataset.kind}"]`).value.trim() }));
    const out = {
      id: f.isNew ? slug(title) : f.id, title, description: $("#ln-d").value.trim(), text: $("#ln-x").value.trim(),
      repos: lines($("#ln-r").value), when: lines($("#ln-w").value), sources: lines($("#ln-s").value), web: lines($("#ln-web").value), diagrams,
    };
    if (f.isNew && (D.v?.lenses || []).some((l) => l.id === out.id)) return toast(`A lens named ${out.id} is there already. Pick another title.`);
    if (D.busy) return;
    D.busy = true;
    try {
      const l = await invoke("lens_save", { lens: out });
      toast(`${l.title}: version ${l.version} saved.`);
      D.edit = null;
      D.sel = l.id;
    } catch (e) {
      toast(e);
    }
    D.busy = false;
    await refresh();
  }

  async function remove(id) {
    const l = lens(id);
    if (!l || D.busy) return;
    D.busy = true;
    try {
      await invoke("lens_remove", { id });
      toast(`${l.title} removed. Its notes in reviews stay.`);
    } catch (e) {
      toast(e);
    }
    D.busy = false;
    await refresh();
  }

  function onClick(e) {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.sel) { D.sel = b.dataset.sel; D.edit = null; return draw(); }
    if ("new" in b.dataset) return startEdit(null);
    if (b.dataset.edit) return startEdit(lens(b.dataset.edit));
    if (b.dataset.remove) return remove(b.dataset.remove);
    if ("cancel" in b.dataset) { D.edit = null; return draw(); }
  }

  function onChange(e) {
    const k = e.target.dataset?.kind;
    if (k) view().querySelector(`[data-when="${k}"]`).disabled = !e.target.checked;
  }

  function onSubmit(e) {
    if (e.target.id !== "ln-form") return;
    e.preventDefault();
    save();
  }

  function enter() {
    draw();
    refresh();
  }

  const attach = () => {
    view().addEventListener("click", onClick);
    view().addEventListener("change", onChange);
    view().addEventListener("submit", onSubmit);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", attach);
  else attach();
  window.SBLenses = { D, draw: enter, refresh };
})();
