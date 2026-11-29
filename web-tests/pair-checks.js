// The pairing screen of the phone app (web/phone.js, SPEC 41.4): a failed attempt
// never needs a restart, one attempt runs at a time, and the page loads again after
// pairing. The last check drives the screen with random events and checks the same
// rules after each one (the states of models/phone.qnt).
(async () => {
  const results = [];
  const check = (name, ok, info) => results.push({ name, ok: !!ok, info: ok ? undefined : info });
  // The fake answers at once, so the screen settles in microtasks: no timers, so
  // headless Chromium's virtual time budget is never spent.
  const settle = async () => {
    for (let k = 0; k < 40; k++) await null;
  };
  const $ = (s) => document.querySelector(s);
  const count = (cmd) => PAIR.calls.filter((c) => c[0] === cmd).length;
  const GOOD = "SWITCHBOARD1 " + "ab".repeat(32) + " " + "cd".repeat(32) + " 192.168.1.135:41000 192.168.1.135:7800";
  let reloads = 0;
  SBPhone.reload = () => reloads++;

  // A promise the test settles by hand.
  const later = () => {
    let ok, no;
    const p = new Promise((a, b) => ((ok = a), (no = b)));
    return { p, ok, no };
  };
  const reset = () => {
    PAIR.calls = [];
    PAIR.on = {};
    reloads = 0;
  };
  const paste = async (t) => {
    $("#phpair .phtext").value = t;
    $("#phpair details .btn").click();
    await settle();
  };
  const scanBtn = () => $("#phpair .phbig");
  const errText = () => $("#phpair .pherr")?.textContent || "";

  try {
    // 1. A failed start shows why, and the same screen can try again.
    reset();
    SBPhone.pair();
    PAIR.on.phone_pair_start = () => {
      throw "can not reach 192.168.1.135:41000: refused. Is this phone on the same network as the computer?";
    };
    await paste(GOOD);
    check("a failed start shows its reason", errText().includes("can not reach"), errText());
    check("a failed start goes back to idle", SBPhone.state() === "idle", SBPhone.state());
    check("a failed start enables the buttons again", !scanBtn().disabled);
    PAIR.on.phone_pair_start = () => ({ code: "123456", hub: "192.168.1.135:7800" });
    PAIR.on.phone_pair_wait = () => ({ phone: true, paired: true, up: true });
    await paste(GOOD);
    check("the retry after a failure pairs, with no restart", SBPhone.state() === "paired", SBPhone.state());
    check("pairing loads the page again once", reloads === 1, reloads);
    check("the pairing box goes after pairing", !$("#phpair"));

    // 2. A refusal on the computer comes back to step 1 with the reason.
    reset();
    SBPhone.pair();
    PAIR.on.phone_pair_start = () => ({ code: "654321", hub: "x" });
    PAIR.on.phone_pair_wait = () => {
      throw "The computer refused this phone. Run sb pair again and scan its new code.";
    };
    await paste(GOOD);
    check("a refusal shows step 1 again", !!$("#phpair .phbig") && !$("#phpair .phcode"));
    check("a refusal says to run sb pair again", errText().includes("sb pair again"), errText());
    check("a refusal loads nothing", reloads === 0, reloads);

    // 3. The check code shows while the computer decides, spaced in two.
    reset();
    SBPhone.pair();
    const w = later();
    PAIR.on.phone_pair_start = () => ({ code: "987654", hub: "x" });
    PAIR.on.phone_pair_wait = () => w.p;
    await paste(GOOD);
    check("the code shows as 987 654", $("#phpair .phcode")?.textContent === "987 654", $("#phpair .phcode")?.textContent);
    check("the state is waiting", SBPhone.state() === "waiting", SBPhone.state());
    check("no button to start again while waiting", !$("#phpair .phbig") && !$("#phpair .phtext"));
    w.ok({});
    await settle();
    check("the answer while waiting pairs", SBPhone.state() === "paired");

    // 4. Two quick taps start one attempt.
    reset();
    SBPhone.pair();
    const s = later();
    PAIR.on.phone_pair_start = () => s.p;
    $("#phpair .phtext").value = GOOD;
    $("#phpair details .btn").click();
    $("#phpair details .btn").click();
    await settle();
    check("two quick taps start one attempt", count("phone_pair_start") === 1, count("phone_pair_start"));
    s.no("gone");
    await settle();

    // 5. The camera: a scan left open is closed first; a failed scan says to paste.
    reset();
    SBPhone.pair();
    PAIR.on["plugin:barcode-scanner|scan"] = () => {
      throw "denied by the user";
    };
    scanBtn().click();
    await settle();
    const order = PAIR.calls.map((c) => c[0]);
    check("a scan closes an open scan first", order.indexOf("plugin:barcode-scanner|cancel") < order.indexOf("plugin:barcode-scanner|scan"), order);
    check("a failed scan says to paste", errText().includes("Paste"), errText());
    check("a failed scan goes back to idle", SBPhone.state() === "idle");
    // A scan that gives the code pairs.
    PAIR.on["plugin:barcode-scanner|scan"] = () => ({ content: GOOD });
    PAIR.on.phone_pair_start = (a) => (a.qr === GOOD ? { code: "111222", hub: "x" } : (() => { throw "bad"; })());
    PAIR.on.phone_pair_wait = () => ({});
    scanBtn().click();
    await settle();
    check("a scan after a failed scan pairs", SBPhone.state() === "paired", [SBPhone.state(), errText()]);

    // 6. A cancelled scan (no text) starts nothing.
    reset();
    SBPhone.pair();
    PAIR.on["plugin:barcode-scanner|scan"] = () => ({});
    scanBtn().click();
    await settle();
    check("an empty scan starts nothing", count("phone_pair_start") === 0 && SBPhone.state() === "idle");

    // 7. One pairing box at a time; a given text starts at once.
    reset();
    PAIR.on.phone_pair_start = () => later().p;
    SBPhone.pair();
    SBPhone.pair(GOOD);
    await settle();
    check("one pairing box at a time", document.querySelectorAll("#phpair").length === 1);
    check("a given text starts at once", count("phone_pair_start") === 1);

    // 8. Random events. After each: one box at most, never two attempts at once, the
    // buttons are enabled exactly when idle, and paired means one reload.
    let seed = 20261129;
    const rnd = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
    let bad = null;
    for (let run = 0; run < 40 && !bad; run++) {
      reset();
      SBPhone.pair();
      let open = 0;
      let most = 0;
      const pend = [];
      const track = (d) => {
        open++;
        most = Math.max(most, open);
        const done = () => open--;
        d.p.then(done, done);
        pend.push(d);
        return d.p;
      };
      PAIR.on.phone_pair_start = () => track(later());
      PAIR.on.phone_pair_wait = () => track(later());
      PAIR.on["plugin:barcode-scanner|scan"] = () => (rnd(3) === 0 ? (() => { throw "no camera"; })() : { content: rnd(4) ? GOOD : "" });
      for (let step = 0; step < 30 && !bad; step++) {
        const e = rnd(5);
        const box = $("#phpair");
        if (e === 0 && box && scanBtn()) scanBtn().click();
        else if (e === 1 && box && $("#phpair .phtext")) await paste(rnd(4) ? GOOD : "junk");
        else if (pend.length) {
          const d = pend.splice(rnd(pend.length), 1)[0];
          if (rnd(2)) d.ok({ code: "123456", hub: "x" });
          else d.no("failed");
        }
        await settle();
        const st = SBPhone.state();
        const boxes = document.querySelectorAll("#phpair").length;
        if (boxes > 1) bad = ["two boxes", run, step];
        else if (most > 1) bad = ["two attempts at once", run, step];
        else if (st === "paired" && (boxes || reloads !== 1)) bad = ["paired with a box or not one reload", run, step, reloads];
        else if (st !== "paired" && reloads) bad = ["a reload while not paired", run, step, st];
        else if (st === "idle" && boxes && (!scanBtn() || scanBtn().disabled)) bad = ["idle with the buttons off", run, step];
        else if ((st === "starting" || st === "waiting") && boxes && scanBtn() && !scanBtn().disabled) bad = ["busy with the buttons on", run, step, st];
        if (st === "paired") break;
      }
    }
    check("40 random runs keep the pairing rules", !bad, bad);
  } catch (e) {
    check("the checks ran to the end", false, String(e && e.stack ? e.stack : e));
  }

  const pre = document.createElement("pre");
  pre.id = "__results";
  pre.textContent = JSON.stringify(results);
  document.body.append(pre);
  // In a browser with no --dump-dom (Safari in the iOS simulator), ?post sends them.
  if (location.search.includes("post")) fetch("/results", { method: "POST", body: pre.textContent }).catch(() => {});
})();
