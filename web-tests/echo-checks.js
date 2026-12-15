// Your keys on a slow link (SPEC 29.15): a real xterm, the real echo, and small
// programs behind a link that takes 220 ms for a round trip.
(async () => {
  const results = [];
  const check = (name, ok, info) => results.push({ name, ok: !!ok, info: ok ? undefined : String(info ?? "") });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const ESC = "\x1b";
  const COLS = 60;

  // ---------- programs: they get keys, and return the bytes they draw ----------

  // A prompt that draws as Claude Code does: hidden cursor, the row, the cursor back.
  // `work()` is output over the prompt: the prompt moves down.
  function claude({ placeholder = "" } = {}) {
    let text = "", at = 0, rows = 0, dialog = false;
    const draw = (above = "") => {
      const width = COLS - 4;
      const lines = [];
      for (let i = 0; i <= text.length; i += width) lines.push(text.slice(i, i + width));
      const up = rows ? `${ESC}[${rows}A` : "";
      let out = `${ESC}[?25l${up}\r${ESC}[J${above}`;
      if (dialog) out += "Do it?\r\n❯ 1. Yes\r\n  2. No";
      else out += lines.map((l, i) => `${i ? "  " : "❯ "}${l}`).join("\r\n") + (text || !placeholder ? "" : `${ESC}[2m${placeholder}${ESC}[22m`) + `\r\n${ESC}[38;5;244m${"─".repeat(COLS - 1)}${ESC}[39m`;
      if (dialog) { rows = 2; return out; }
      const y = Math.floor(at / width);
      rows = y;
      return `${out}\r${ESC}[${lines.length - y}A${ESC}[${2 + (at % width)}C${ESC}[?25h`;
    };
    return {
      first: () => draw(),
      work: () => draw("some output\r\n"),
      ask: () => { dialog = true; return draw(); },
      text: () => text,
      key(d) {
        if (dialog) { dialog = false; return draw(`answer ${d}\r\n`); }
        if (d === "\r") { const t = text; text = ""; at = 0; return draw(`> ${t}\r\n`); }
        if (d === "\x7f") { if (!at) return ""; text = text.slice(0, at - 1) + text.slice(at); at--; }
        else if (d === `${ESC}[D`) { if (!at) return ""; at--; }
        else if (d === `${ESC}[C`) { if (at === text.length) return ""; at++; }
        else if (d === "\x15") { text = text.slice(at); at = 0; }
        else if (d === "\x01") at = 0;
        else if (d === "?" && !text) return draw("help\r\n");
        else if (d >= " ") { text = text.slice(0, at) + d + text.slice(at); at += d.length; }
        else return "";
        return draw();
      },
    };
  }
  // A shell: plain echo, and `sudo` asks for a password with no echo.
  function shell() {
    let text = "", secret = false;
    const prompt = "me@nuc ~ $ ";
    return {
      first: () => prompt,
      text: () => text,
      key(d) {
        if (secret) { if (d !== "\r") return ""; secret = false; return `\r\n${prompt}`; }
        if (d === "\r") { const t = text; text = ""; if (t === "sudo") { secret = true; return "\r\n[sudo] password for me: "; } return `\r\n${t}: done\r\n${prompt}`; }
        if (d === "\x7f") { if (!text) return "\x07"; text = text.slice(0, -1); return `\b${ESC}[K`; }
        if (d >= " ") { text += d; return d; }
        return "";
      },
    };
  }
  // nvim with one line: normal and insert mode, on the alternate screen.
  function vim() {
    let line = "hello all", at = 0, insert = false;
    const draw = () => `${ESC}[?25l${ESC}[H${line}${ESC}[K${ESC}[1;${at + 1}H${ESC}[?25h`;
    return {
      first: () => `${ESC}[?1049h${ESC}[2J${draw()}`,
      text: () => line,
      key(d) {
        if (d === ESC) { if (insert && at) at--; insert = false; }
        else if (insert && d === "\x7f") { if (at) { line = line.slice(0, at - 1) + line.slice(at); at--; } }
        else if (insert && d >= " ") { line = line.slice(0, at) + d + line.slice(at); at++; }
        else if (d === "i") insert = true;
        else if (d === "l") at = Math.min(at + 1, line.length - 1);
        else if (d === "h") at = Math.max(at - 1, 0);
        else if (d === "x") line = line.slice(0, at) + line.slice(at + 1);
        return draw();
      },
    };
  }

  // ---------- the window and the link ----------

  async function open(prog, { trip = 220, jitter = 0, split = false, unsure = () => false } = {}) {
    $term.replaceChildren();
    const term = new Terminal({ cols: COLS, rows: 14, fontFamily: "monospace", fontSize: 13, allowProposedApi: true, theme: { background: "#101418", foreground: "#e6e6e6", cursor: "#d9b56c" } });
    term.open($term);
    const sent = [];
    let mute = false;
    // One way of the link. It keeps its order: each timer takes the oldest piece.
    const way = () => {
      const q = [];
      let last = 0;
      return (f) => {
        q.push(f);
        last = Math.max(last, performance.now() + trip / 2 + Math.random() * jitter);
        setTimeout(() => q.shift()(), Math.ceil(last - performance.now()));
      };
    };
    const toWindow = way(), toServer = way();
    const out = (b) => {
      if (!b) return;
      const cut = split ? Math.floor(Math.random() * b.length) : 0;
      if (cut) toWindow(() => term.write(b.slice(0, cut)));
      toWindow(() => term.write(b.slice(cut)));
    };
    const invoke = async (cmd, a) => {
      if (cmd !== "pane_input") return;
      sent.push(a);
      toServer(() => {
        if (mute) return;
        toWindow(() => SBEcho.ack({ n: a.ack, ok: true }));
        setTimeout(() => [...a.data.matchAll(/\x1b\[[CD]|[\s\S]/g)].forEach((m) => out(prog.key(m[0]))), 8);
      });
    };
    const line = SBEcho.line({ term, invoke, remote: () => true, unsure });
    term.write(prog.first());
    await wait(60);
    // What the terminal has drawn, not what it has read: the layer follows the drawing.
    const drawn = (y) => [...$term.querySelectorAll(".xterm-rows > div")][y]?.textContent.replace(/\u00a0/g, " ") ?? "";
    const row = () => { const b = term.buffer.active; return b.getLine(b.baseY + b.cursorY).translateToString(true); };
    const layer = () => $term.querySelector(".echo");
    // The row as you see it: the terminal's, with the layer over it.
    const seen = () => {
      const el = layer();
      const w = term._core._renderService.dimensions.css.cell;
      if (!el || el.hidden) return drawn(term.buffer.active.cursorY).trimEnd();
      const cells = [...drawn(Math.round(parseFloat(el.style.top) / w.height)).padEnd(COLS)];
      [...el.children].forEach((c) => { cells[Math.round(parseFloat(c.style.left) / w.width)] = c.textContent; });
      return cells.join("").trimEnd();
    };
    const type = async (text, ms = 0) => { for (const d of Array.isArray(text) ? text : [...text]) { line.send("p1", d); if (ms) await wait(ms); } };
    return { term, line, sent, row, seen, type, out, hidden: () => !layer() || layer().hidden, mute: () => { mute = true; }, quiet: () => wait(trip * 2 + jitter * 3 + 900) };
  }
  const $term = document.getElementById("term");
  const LEFT = `${ESC}[D`, RIGHT = `${ESC}[C`;

  try {
    {
      const p = claude({ placeholder: "Try something" });
      const w = await open(p);
      await w.type("h");
      check("on a new terminal the first key waits for the server: the prompt is not known yet", w.seen() === "❯ Try something", w.seen());
      await w.quiet();
      check("the server's screen shows the first key", w.row() === "❯ h" && w.hidden(), w.row());
      await w.type("ello");
      check("then each key shows at once, before the server answers", w.seen() === "❯ hello" && w.row() === "❯ h", w.seen());
      await w.type(["\x7f", "\x7f"]);
      check("Backspace shows at once", w.seen() === "❯ hel", w.seen());
      await w.type([LEFT, LEFT, "X"]);
      check("a key in the middle of the text moves the rest right", w.seen() === "❯ hXel", w.seen());
      await w.quiet();
      check("the server's screen agrees, and the layer goes", p.text() === "hXel" && w.row() === "❯ hXel" && w.hidden(), w.row());
      await w.type("\r");
      await w.quiet();
      await w.type("n");
      check("a new prompt like one seen before echoes from its first key, over the placeholder", w.seen() === "❯ n", w.seen());
      await w.quiet();
      await w.type(["\x7f"]);
      await w.quiet();
      await w.type(["\x7f"]);
      check("Backspace on an empty prompt does not eat the prompt", w.seen().startsWith("❯"), w.seen());
      await w.quiet();
      await w.type("?");
      check("a key that Claude takes as a command on an empty prompt is not shown as text", !w.seen().includes("?"), w.seen());
      await w.quiet();
      check("and nothing stays on the layer", w.hidden());
    }
    {
      // Claude works: its output moves the prompt down while you type.
      const p = claude();
      const w = await open(p, { jitter: 40, split: true });
      await w.type("a");
      await w.quiet();
      const bad = [];
      let text = "a";
      for (const d of "bc def ghi jkl mno") {
        w.out(p.work());
        text += d;
        await w.type(d);
        await wait(20);
        if (w.seen() !== `❯ ${text}`.trimEnd()) bad.push(w.seen());
        await wait(70);
      }
      check("your text stays while Claude's output moves the prompt", !bad.length, JSON.stringify(bad.slice(0, 3)));
      await w.quiet();
      check("and the end is right", w.row() === `❯ ${text}` && w.hidden(), w.row());
    }
    {
      // No flicker: while you type, the row you see only grows.
      const w = await open(claude(), { jitter: 60, split: true });
      await w.type("a");
      await w.quiet();
      let least = 0, on = true;
      const back = [];
      (async () => { while (on) { const n = w.seen().length; if (n < least) back.push(w.seen()); least = n; await wait(7); } })();
      await w.type("the quick brown fox jumps over the lazy dog", 45);
      await w.quiet();
      on = false;
      check("the text never goes back while you type", !back.length, JSON.stringify(back));
    }
    {
      const p = claude();
      const w = await open(p);
      await w.type("a");
      await w.quiet();
      const long = "bcdefghij".repeat(9);
      await w.type(long, 60);
      const now = w.seen();
      check("after a wrap the echo finds its place again while you type", now.length > 2 && `a${long}`.endsWith(now.trim()), now);
      await w.quiet();
      check("a long text ends right", p.text() === `a${long}` && w.hidden(), w.row());
    }
    {
      // A prompt that asks: "1" is an answer.
      const p = claude();
      let asks = false;
      const w = await open(p, { unsure: () => asks });
      await w.type("a");
      await w.quiet();
      asks = true;
      w.out(p.ask());
      await wait(200);
      await w.type("1");
      check("an answer to a question of Claude is not shown as text", w.hidden(), w.seen());
      await w.quiet();
    }
    {
      const p = shell();
      const w = await open(p);
      await w.type("l");
      await w.quiet();
      await w.type("s");
      check("the shell echoes at once too", w.seen() === "me@nuc ~ $ ls", w.seen());
      await w.type("\r");
      await w.quiet();
      await w.type("sudo");
      check("a new shell prompt echoes from its first key", w.seen() === "me@nuc ~ $ sudo", w.seen());
      // The password right after Enter, before the prompt is here, and more after it.
      const shown = [];
      const look = setInterval(() => shown.push(w.seen()), 10);
      await w.type("\r");
      await w.type("hunter2", 70);
      await w.quiet();
      await w.type("more", 70);
      await w.quiet();
      clearInterval(look);
      check("a password never shows", !shown.some((t) => /\[sudo\].*: ./.test(t) || /hunter|unter|nter2|more/.test(t)), shown.find((t) => /: ./.test(t)));
      await w.type("\r");
      await w.quiet();
      await w.type("pwd");
      check("the prompt after the password echoes at once again", w.seen() === "me@nuc ~ $ pwd", w.seen());
      await w.quiet();
    }
    {
      const p = vim();
      const w = await open(p);
      const shown = [];
      const look = setInterval(() => shown.push(w.hidden()), 10);
      await w.type("lllhx", 90);
      await w.type("ll", 400);
      await w.quiet();
      clearInterval(look);
      check("nvim: a command in normal mode is never shown as text", shown.every(Boolean), JSON.stringify(w.line.echo.state().here));
      await w.type("iabc", 300);
      await w.quiet();
      await w.type("def");
      check("nvim: text in insert mode shows at once, once it echoed", w.seen().includes("abcdef"), w.seen());
      await w.type(ESC);
      await w.type("x", 5);
      check("nvim: after Escape a key is a command again", !w.seen().includes("defx"), w.seen());
      await w.quiet();
      check("nvim: the end is the server's screen", w.row() === p.text() && w.hidden(), w.row());
    }
    {
      // Order: keys typed while a send runs go in one piece, in order.
      const w = await open(claude());
      const t0 = performance.now();
      await w.type("abc");
      await wait(5);
      await w.type("def");
      await wait(5);
      check("the keys go in order, with no wait for the round trip", w.sent.map((a) => a.data).join("") === "abcdef" && performance.now() - t0 < 100, JSON.stringify(w.sent));
      await w.quiet();
      w.mute();
      await w.type("xyz");
      check("keys show while the link is stuck", w.seen().endsWith("abcdefxyz"), w.seen());
      SBEcho.down();
      check("a lost link takes the guesses away", w.hidden() && w.row() === "❯ abcdef", w.seen());
    }
    {
      const w = await open(claude(), { trip: 2 });
      await w.type("ab", 40);
      await w.type("c");
      check("a near server draws its own screen: no layer", w.hidden());
      await wait(60);
      check("and the key is there", w.row() === "❯ abc", w.row());
    }
    {
      // Any keys at any speed: once all is quiet, only the server's screen shows.
      let seed = 7;
      const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
      const pool = [..."abc  ab?1", "\x7f", "\x7f", LEFT, RIGHT, "\r", "\x15", "\x01", ESC];
      const wrong = [];
      let typed = 0, now = 0;
      for (const make of [claude, shell, vim]) {
        for (let run = 0; run < 12; run++) {
          const p = make();
          const w = await open(p, { trip: 60 + rnd(300), jitter: rnd(80), split: true });
          for (let k = 0; k < 60; k++) {
            await w.type([pool[rnd(pool.length)]]);
            await wait(rnd(5) ? rnd(120) : 500);
          }
          await w.quiet();
          if (!w.hidden() || w.line.echo.state().keys.length) wrong.push(`${make.name} ${run}`);
        }
      }
      check("random keys: the layer is always gone at the end", !wrong.length, wrong.join());
      // And real typing: how many keys show at once.
      const w = await open(claude(), { jitter: 50, split: true });
      let text = "";
      for (const d of "fix the test in hub.rs and run it again ") {
        text += d;
        await w.type(d);
        typed++;
        await wait(20);
        if (w.seen() === `❯ ${text}`.trimEnd()) now++;
        await wait(60 + rnd(90));
      }
      check("at least 8 of 10 keys of the very first line show at once", now / typed >= 0.8, `${now}/${typed}`);
    }
  } catch (e) {
    check("the echo checks ran to the end", false, e.stack || e);
  }
  const pre = document.createElement("pre");
  pre.id = "__results";
  pre.textContent = JSON.stringify(results);
  document.body.appendChild(pre);
})();
