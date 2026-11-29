// A fake window.SB and hub for web/today.js. A check sets `T.answers[cmd]` (a value or
// a function of the args); every call goes in `T.calls`.
window.T = { calls: [], answers: {}, handlers: {}, toasts: [], tab: "today", expanded: null };
(() => {
  const answer = (cmd, args) => {
    T.calls.push([cmd, args || {}]);
    const a = T.answers[cmd];
    try {
      return Promise.resolve(typeof a === "function" ? a(args || {}) : a === undefined ? null : structuredClone(a));
    } catch (e) {
      return Promise.reject(e);
    }
  };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  window.SB = {
    S: { get tab() { return T.tab; } },
    call: answer,
    invoke: answer,
    listen: (ev, fn) => (T.handlers[ev] = T.handlers[ev] || []).push(fn),
    esc,
    toast: (m) => T.toasts.push(String(m)),
    setTab: (t) => { T.tab = t; },
    $: (s) => document.querySelector(s),
    drawTabs: () => {},
    refreshReviews: async () => {},
    refreshPanes: async () => {},
    expand: (id) => { T.expanded = id; },
  };
})();
