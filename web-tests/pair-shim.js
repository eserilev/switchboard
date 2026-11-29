// A fake Tauri for the pairing screen. Each test sets `PAIR.on[cmd]` to a function
// that gives the answer (or throws); every call goes in `PAIR.calls`.
window.PAIR = { calls: [], on: {}, handlers: {} };
window.__TAURI__ = {
  core: {
    invoke: (cmd, args) => {
      PAIR.calls.push([cmd, args]);
      const f = PAIR.on[cmd];
      if (cmd === "link_state" && !f) return Promise.resolve({ phone: true, paired: false, up: false });
      if (!f) return Promise.resolve(null);
      try {
        return Promise.resolve(f(args));
      } catch (e) {
        return Promise.reject(e);
      }
    },
  },
  event: {
    listen: (ev, fn) => {
      (PAIR.handlers[ev] = PAIR.handlers[ev] || []).push(fn);
      return Promise.resolve(() => {});
    },
  },
};
