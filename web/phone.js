// The phone app's pairing screen (SPEC 41.4, 42). On a computer it does nothing.
// app.js calls SBPhone.pair() when the phone is not paired yet.
//
// Pairing is a small state machine (models/phone.qnt): idle → scanning → starting →
// waiting → paired, and any failure goes back to idle with its reason shown. One
// attempt runs at a time; a new attempt starts from a clean screen, so a failure
// never needs a restart of the app. After pairing the page loads again, and the
// phone screens (web/m) start on a fresh link.
(function () {
  const { invoke } = window.__TAURI__.core;
  const log = (level, message) => invoke("log", { level, message }).catch(() => {});

  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    Object.assign(e, attrs || {});
    for (const k of kids) e.append(k);
    return e;
  }

  async function scan() {
    // The camera plugin, on a phone only. It gives the text of the QR code. A scan
    // left open by an earlier attempt is closed first.
    await invoke("plugin:barcode-scanner|cancel").catch(() => {});
    await invoke("plugin:barcode-scanner|request_permissions").catch(() => {});
    const r = await invoke("plugin:barcode-scanner|scan", { formats: ["QR_CODE"], windowed: false });
    return r && r.content;
  }

  // The state, for tests and the log: idle, scanning, starting, waiting or paired.
  let state = "idle";
  const setState = (s) => {
    state = s;
    const b = document.getElementById("phpair");
    if (b) b.dataset.state = s;
  };

  function pair(given) {
    document.body.classList.add("phone");
    document.getElementById("phpair")?.remove();
    const err = el("p", { className: "pherr", role: "alert" });
    const text = el("textarea", { className: "phtext", rows: 3, placeholder: "SWITCHBOARD1 …", ariaLabel: "The pairing code's text" });
    const scanBtn = el("button", { className: "btn primary phbig", type: "button", textContent: "Scan the code" });
    const pasteBtn = el("button", { className: "btn", type: "button", textContent: "Use this text" });
    const step1 = el(
      "div",
      { className: "phstep" },
      el("h1", { textContent: "Pair with your computer" }),
      el("p", { textContent: "On the computer that runs your agents, run sb pair. Scan the code it shows." }),
      scanBtn,
      el("details", {}, el("summary", { textContent: "No camera? Paste the code's text" }), text, pasteBtn),
    );
    // The error line stays below whichever step shows.
    const box = el("div", { className: "phpair", id: "phpair" }, step1, err);
    // Light or dark as the phone screens: the Look of the You tab, else the phone's.
    try {
      const t = localStorage.getItem("sbm.theme");
      if (t === "light" || t === "dark") box.dataset.theme = t;
    } catch (_) {}
    document.body.append(box);
    setState("idle");

    let step2 = null;
    const busy = () => state !== "idle";
    const fail = (e) => {
      if (step2) step2.replaceWith(step1);
      step2 = null;
      err.textContent = String(e && e.message ? e.message : e);
      log("warn", `pairing: ${err.textContent}`);
      scanBtn.disabled = pasteBtn.disabled = false;
      setState("idle");
    };

    async function start(qr) {
      if (state === "starting" || state === "waiting" || state === "paired") return;
      err.textContent = "";
      if (!qr || !qr.trim()) {
        setState("idle");
        return;
      }
      scanBtn.disabled = pasteBtn.disabled = true;
      setState("starting");
      log("info", "pairing: start");
      try {
        const { code } = await invoke("phone_pair_start", { qr: qr.trim() });
        step2 = el(
          "div",
          { className: "phstep" },
          el("h1", { textContent: "Check the code" }),
          el("p", { textContent: "The computer shows a code too. If they match, type yes there." }),
          el("p", { className: "phcode", textContent: String(code).replace(/(\d{3})(\d{3})/, "$1 $2") }),
          el("p", { className: "phwait", textContent: "Waiting for the computer…" }),
        );
        step1.replaceWith(step2);
        setState("waiting");
        await invoke("phone_pair_wait");
        setState("paired");
        log("info", "pairing: paired");
        box.remove();
        SBPhone.reload();
      } catch (e) {
        fail(e);
      }
    }

    if (given) {
      text.value = given;
      start(given);
    }
    scanBtn.onclick = async () => {
      if (busy()) return;
      setState("scanning");
      let qr;
      try {
        qr = await scan();
      } catch (e) {
        fail("The camera did not work: " + e + ". Paste the code's text instead.");
        return;
      }
      setState("idle");
      await start(qr);
    };
    pasteBtn.onclick = () => {
      if (!busy()) start(text.value);
    };
  }

  // The hand-over to the phone screens (SPEC 42, web/m/). `ready(fn)` calls fn each
  // time the link to the hub comes up on a phone: after pairing, at start when the
  // phone is paired, and after each reconnect. The same moment fires the DOM event
  // `sb:phone-ready` on document. `call(cmd, args)` runs a hub command: the window
  // protocol of the desktop (SPEC 29.2), limited to the phone's classes (41.7).
  const readyFns = [];
  function ready(fn) {
    readyFns.push(fn);
  }
  function fire(link) {
    for (const fn of readyFns) {
      try {
        fn(link);
      } catch (e) {
        console.error(e);
      }
    }
    document.dispatchEvent(new CustomEvent("sb:phone-ready", { detail: link }));
  }
  const call = (cmd, args) => invoke(cmd, args || {});
  let isPhone = false;
  window.__TAURI__.event.listen("link", (e) => {
    if ((isPhone || document.body.classList.contains("phone")) && e.payload && e.payload.up) fire(e.payload);
  });
  // A phone that is paired and already linked when the page loads.
  invoke("link_state")
    .then((st) => {
      isPhone = !!(st && st.phone);
      if (isPhone && st.paired && st.up) fire(st);
      // A debug build can open one screen first (SB_OPEN, in the simulator).
      if (isPhone && st.open) location.hash = st.open;
      // And tap one element once it shows (SB_TAP, a CSS selector), for at most 8 s.
      if (isPhone && st.tap) {
        let left = 40;
        const t = setInterval(() => {
          const e = document.querySelector(st.tap);
          if (e || --left <= 0) clearInterval(t);
          if (e) e.click();
        }, 200);
      }
    })
    .catch(() => {});

  window.SBPhone = { pair, ready, call, state: () => state, reload: () => location.reload() };
})();
