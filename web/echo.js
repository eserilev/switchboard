// The keys of one terminal: their order, and their echo before the server answers
// (SPEC 29.15). The live pane and its parts each have one line of keys.
//
// On a server far away, a key takes a round trip to show. So the window guesses what
// the key does to the row of the cursor, and draws that at once on a layer over the
// terminal. The terminal itself never changes: its screen is always the server's. Each
// screen that comes back confirms the guess or removes it.
(() => {
  const FAST = 20; // ms: with a faster link, nothing to hide
  const LATE = 600; // ms after the server has a key: no echo came, so the guess is wrong
  const CALM = 150; // ms after the server has a key we cannot guess: its effect shows
  const GAP = 3; // blanks in a row that end the text after the cursor
  const EDGE = 3; // columns at the right edge where a program can wrap

  const ONE = /^[\x20-\x7e¡-ɏ]$/;
  // Reports that the terminal sends on its own: focus, cursor place, answers to queries.
  const REPORT = /^\x1b(\[[IO]$|\[[?>]?[\d;]*[cnuRy]$|\[\?[\d;]*\$y$|\]|P)/;
  const KIND = { "\x7f": "back", "\x1b[D": "left", "\x1bOD": "left", "\x1b[C": "right", "\x1bOC": "right" };
  const kindOf = (d) => KIND[d] || (ONE.test(d) ? "char" : "wall");
  // The first key on an empty prompt that Claude Code takes as a command, not as text.
  const COMMAND = /[!?#0-9]/;

  // ---------- one row of cells ----------

  const blank = (c) => !c || (c.w === 1 && c.c === " ");
  // Your text and the program's, with no suggestion.
  const solid = (row) => row.cells.map((c) => (ghost(c) ? " " : c.c)).join("").trimEnd();
  const after = (row) => solid({ cells: row.cells.slice(row.x) });
  const before = (row) => row.cells.slice(0, row.x).map((c) => c.c).join("");
  // Text that a program suggests and did not get from you: dim, or a gray of the palette.
  const ghost = (c) => {
    if (blank(c) || c.typed || !c.raw) return false;
    const n = c.raw.isFgPalette() ? c.raw.getFgColor() : -1;
    return !!c.raw.isDim() || n === 8 || (n >= 236 && n <= 248);
  };
  // Where the text from column x ends: at GAP blanks in a row, or at the edge.
  function endOf(cells, x) {
    let run = 0;
    for (let i = x; i < cells.length; i++) {
      run = blank(cells[i]) ? run + 1 : 0;
      if (run === GAP) return i - GAP + 1;
    }
    return cells.length - run;
  }
  // The row after one key, or null when we cannot know it. `floor`: the first column
  // of your text. The cursor does not go left of it.
  function apply(row, kind, d, floor) {
    const { x } = row;
    const cells = row.cells.slice();
    const end = endOf(cells, x);
    const empty = (like) => ({ c: " ", w: 1, raw: like?.raw, typed: true });
    if (kind === "char") {
      if (x >= cells.length - EDGE) return null;
      const put = { c: d, w: 1, raw: cells[x].raw, typed: true };
      if (ghost(cells[x])) {
        // The suggestion stays when you type its next letter, else it goes.
        if (cells[x].c !== d) for (let i = x; i < end; i++) cells[i] = empty();
      } else if (end > x) {
        if (end >= cells.length - 1) return null;
        cells.copyWithin(x + 1, x, end);
        put.raw = undefined;
      }
      cells[x] = put;
      return { ...row, cells, x: x + 1 };
    }
    if (kind === "right") return x < end && !ghost(cells[x]) && cells[x].w === 1 ? { ...row, x: x + 1 } : null;
    const prev = cells[x - 1];
    if (x <= floor || !prev || prev.w !== 1) return null;
    if (kind === "left") return { ...row, x: x - 1 };
    // Claude Code deletes "[Image #1]" as one piece.
    if (prev.c === "]") return null;
    if (ghost(cells[x])) for (let i = x; i < end; i++) cells[i] = empty();
    const stop = Math.max(x, Math.min(end, cells.length - 1));
    cells.copyWithin(x - 1, x, stop);
    cells[stop - 1] = empty();
    return { ...row, cells, x: x - 1 };
  }

  // ---------- the layer ----------

  function layer(term) {
    const el = document.createElement("div");
    el.className = "echo";
    el.hidden = true;
    el.setAttribute("aria-hidden", "true");
    const css = (cell, cursor) => {
      const { ansi, foreground, background } = term._core._themeService.colors;
      const raw = cell.raw;
      const color = (palette, rgb, n, or) => (palette ? ansi[n]?.css : rgb ? `#${n.toString(16).padStart(6, "0")}` : or);
      let bg = raw ? color(raw.isBgPalette(), raw.isBgRGB(), raw.getBgColor(), background.css) : background.css;
      let fg = raw && !cell.typed ? color(raw.isFgPalette(), raw.isFgRGB(), raw.getFgColor(), foreground.css) : foreground.css;
      if (raw && !cell.typed && raw.isInverse()) [fg, bg] = [bg, fg];
      if (cursor) [fg, bg] = [background.css, term.options.theme.cursor || foreground.css];
      const more = raw && !cell.typed ? `${raw.isBold() ? "font-weight:bold;" : ""}${raw.isItalic() ? "font-style:italic;" : ""}${raw.isDim() && !cursor ? "opacity:.6;" : ""}${raw.isUnderline() ? "text-decoration:underline;" : ""}` : "";
      return { bg, text: `color:${fg};${more}` };
    };
    return {
      // Draws the whole of `row` and its cursor, not only the new cells: when the
      // terminal draws a screen that is only half here, your text stays whole.
      draw(real, row) {
        const b = term.buffer.active;
        const y = real.y - b.viewportY;
        const size = term._core._renderService?.dimensions.css.cell;
        const screen = term.element?.querySelector(".xterm-screen");
        if (!screen || !size?.width || y < 0 || y >= term.rows) return this.hide();
        if (el.parentElement !== screen) screen.appendChild(el);
        let to = Math.max(real.x, row.x);
        row.cells.forEach((c, i) => { if (!blank(c) || !blank(real.cells[i])) to = Math.max(to, i); });
        to = Math.min(to, row.cells.length - 1);
        el.replaceChildren();
        for (let i = 0; i <= to; i++) {
          const c = row.cells[i];
          if (!c.w) continue;
          const box = document.createElement("span");
          const s = css(c, i === row.x);
          box.style.cssText = `left:${i * size.width}px;width:${c.w * size.width}px;background:${s.bg}`;
          const text = document.createElement("span");
          text.style.cssText = s.text;
          text.textContent = c.c;
          box.appendChild(text);
          el.appendChild(box);
        }
        el.style.cssText = `top:${y * size.height}px;width:${(to + 1) * size.width}px;height:${size.height}px;line-height:${size.height}px;font-family:${term.options.fontFamily};font-size:${term.options.fontSize}px`;
        el.hidden = false;
      },
      hide() { if (!el.hidden) { el.hidden = true; el.replaceChildren(); } },
    };
  }

  // ---------- the guesses ----------

  // `unsure()`: true while the pane asks something, so a key is an answer, not text.
  function guesser(term, unsure) {
    const top = layer(term);
    // Keys on their way, oldest first: { kind, d, n, got, seen, row, was }. `got` is when
    // the server had it, `seen` when a screen came after that. `row` is the row after
    // it, or null when we cannot know it yet. `was` is the text of the row before it.
    let keys = [];
    let real = null; // the cursor's row on the last whole screen
    let older = null; // the same on the screen before it
    let base = ""; // the text left of the cursor when the oldest key went out
    // Where your text starts, on a row that echoed your keys: { text, x }. `here` holds
    // until a key that we cannot guess. `prompts` are the starts seen before: a new
    // line with the same start echoes too. A password prompt never gets in.
    let here = null;
    let prompts = [];
    let strict = false; // after Escape or a wrong guess: only `here` counts
    let timer = null, paintTimer = null;

    const whole = () => !term._core.coreService.isCursorHidden;
    function read() {
      const b = term.buffer.active;
      const y = b.baseY + b.cursorY;
      const line = b.getLine(y);
      if (!line) return null;
      const cells = [];
      for (let i = 0; i < term.cols; i++) {
        const raw = line.getCell(i);
        const w = raw ? raw.getWidth() : 1;
        cells.push({ c: w ? raw?.getChars() || " " : "", w, raw });
      }
      return { cells, x: b.cursorX, y };
    }
    function see() {
      older = real;
      real = read();
      if (!keys.length) base = real ? before(real) : "";
    }
    function start(text) {
      if (here && text.startsWith(here.text)) return here;
      if (strict) return null;
      return prompts.find((p) => text.startsWith(p.text)) || null;
    }
    // The row echoed a key: your text starts at column x.
    function learn(text, x) {
      strict = false;
      if (here && text.startsWith(here.text)) return;
      here = prompts.find((p) => text.startsWith(p.text)) || { text, x };
      if (term.buffer.active.type !== "normal" || !text.trim() || prompts.includes(here)) return;
      prompts = [here, ...prompts.filter((p) => !p.text.startsWith(text))].slice(0, 20);
    }
    const guess = (row, k) => apply(row, k.kind, k.d, here?.x ?? start(before(row))?.x ?? row.x);
    // The rows of the keys again, from the real row.
    function redo() {
      let row = real;
      for (const k of keys) k.row = row = row && k.kind !== "wall" ? guess(row, k) : null;
    }

    function typed(d, n) {
      if (REPORT.test(d)) return;
      if (!real && whole()) see();
      const k = { kind: kindOf(d), d, n, got: null, seen: false, row: null, was: real && solid(real) };
      const from = keys.length ? keys.at(-1).row : real;
      const s = from && !unsure() ? start(before(from)) : null;
      const command = k.kind === "char" && s && !here && before(from) === s.text && COMMAND.test(d);
      if (s && k.kind !== "wall" && !command) {
        here = s;
        k.row = guess(from, k);
      }
      if (command || (!k.row && k.kind !== "char")) {
        k.kind = "wall";
        here = null;
        if (d === "\x1b") strict = true;
      }
      keys.push(k);
      // A screen that is read but not drawn yet: the layer changes with it.
      if (paintTimer === null) paint();
      wake();
    }

    // Looks at the last whole screen: which keys does it show?
    function look(now = performance.now()) {
      if (!keys.length || !real) return;
      const text = before(real);
      const known = keys.findIndex((k) => !k.row);
      const rows = known < 0 ? keys.length : known;
      if (rows) {
        if (text !== base) {
          const i = keys.slice(0, rows).findIndex((k) => before(k.row) === text);
          if (i >= 0) {
            strict = false;
            keys.splice(0, i + 1);
          } else {
            // Another screen than we thought: a wrap, a completion, or a key we could
            // not guess. Find the place again from the text.
            keys.forEach((k) => { k.row = null; });
            here = null;
          }
        }
      }
      if (keys.length && !keys[0].row) search(text, now);
      const old = keys.filter((k) => k.got !== null && now - k.got > LATE).length;
      if (old) {
        const last = keys[old - 1].row;
        // Keys that undo each other leave the same screen: nothing was wrong.
        if (last && before(last) !== before(real)) {
          const s = start(before(real));
          prompts = prompts.filter((p) => p !== s);
          here = null;
          strict = true;
          keys.forEach((k) => { k.row = null; });
        }
        keys.splice(0, old);
      }
      if (keys.length && keys[0].row) redo();
      base = before(real);
    }
    // No place is known: the row shows your last keys left of the cursor, or not yet.
    function search(text, now) {
      let wall = -1;
      keys.forEach((k, i) => { if (k.kind === "wall") wall = i; });
      if (wall >= 0) {
        const k = keys[wall];
        if (k.got === null || (!k.seen && now - k.got < CALM)) return;
        keys.splice(0, wall + 1);
      }
      // An arrow or a Backspace from an unknown place is a key we cannot guess too.
      const odd = keys.filter((k) => k.kind !== "char");
      if (odd.length) { odd.forEach((k) => { k.kind = "wall"; }); return; }
      // The same text with the cursor at another place is a move, as with "l" in nvim.
      if (!keys.length || solid(real) === keys[0].was) return;
      // nvim has commands that look like text, and so has a prompt after Escape. There
      // the new screen must be the one before it, with text put in at the cursor.
      if ((strict || term.buffer.active.type !== "normal") && !(older && real.x > older.x && text.startsWith(before(older)) && after(real) === after(older))) return;
      let n = keys.findIndex((k) => k.got === null);
      if (n < 0) n = keys.length;
      for (; n > 0; n--) {
        const tail = keys.slice(0, n).map((k) => k.d).join("");
        if (!text.endsWith(tail)) continue;
        learn(text.slice(0, text.length - tail.length), real.x - tail.length);
        keys.splice(0, n);
        if (!unsure()) redo();
        return;
      }
    }

    function paint() {
      const row = keys.filter((k) => k.row).at(-1)?.row;
      if (row && real) top.draw(real, row);
      else top.hide();
    }
    // The terminal draws a screen a moment after it reads it. The layer changes then
    // too, so nothing flickers.
    function paintSoon() {
      if (paintTimer !== null) return;
      const y = term.buffer.active.cursorY;
      term.refresh(y, y); // so a draw comes, also when the screen did not change
      paintTimer = setTimeout(painted, 250); // a window that does not show draws nothing
    }
    function painted() {
      clearTimeout(paintTimer);
      paintTimer = null;
      paint();
    }
    term.onRender(() => { if (paintTimer !== null) painted(); });
    term.onScroll(() => paintSoon());
    term.element?.querySelector(".xterm-viewport")?.addEventListener("scroll", () => { if (keys.length) paint(); });

    function wake() {
      if (timer === null && keys.length) timer = setTimeout(() => { timer = null; look(); if (paintTimer === null) paint(); wake(); }, CALM / 2);
    }
    // Part of a screen has a hidden cursor: wait for the rest.
    term.onWriteParsed(() => {
      if (!whole()) return;
      see();
      if (!keys.length) return;
      keys.forEach((k) => { if (k.got !== null) k.seen = true; });
      look();
      paintSoon();
    });

    return {
      typed,
      // The server has the keys up to send `n`.
      got(n) {
        const now = performance.now();
        keys.forEach((k) => { if (k.n <= n && k.got === null) k.got = now; });
        look(now);
        if (paintTimer === null) paint();
      },
      reset() {
        keys = [];
        here = null;
        real = older = null;
        base = "";
        top.hide();
      },
      forget() { prompts = []; strict = false; },
      state: () => ({ keys, here, prompts, strict }),
    };
  }

  // ---------- the line of keys ----------

  const lines = new Set();
  let last = 0;
  // One send at a time, so the keys go in order. The app takes the keys of a remote
  // pane at once and sends `key_ack` when the server has them, so a send never waits
  // for the round trip.
  function line({ term, invoke, remote, unsure = () => false }) {
    const echo = guesser(term, unsure);
    const wait = []; // { id, data, binary, n }
    const sent = new Map(); // the sends with no answer from the server: n -> when
    let busy = false, rtt = Infinity;
    async function flush() {
      if (busy) return;
      busy = true;
      while (wait.length) {
        const { id, data, binary, n } = wait.shift();
        if (remote()) sent.set(n, performance.now());
        try {
          await invoke("pane_input", { id, data, binary, ack: n });
        } catch (e) {
          invoke("log", { level: "warn", message: `pane_input failed: ${e}` }).catch(() => {});
          l.got(n, false);
        }
      }
      busy = false;
    }
    const l = {
      send(id, data, binary = false) {
        const tail = wait.at(-1);
        if (tail && !binary && !tail.binary && tail.id === id) tail.data += data;
        else wait.push({ id, data, binary, n: ++last });
        if (remote() && !binary && rtt > FAST) echo.typed(data, wait.at(-1).n);
        flush();
      },
      got(n, ok) {
        const at = sent.get(n);
        if (at === undefined) return;
        sent.delete(n);
        if (!ok) return echo.reset();
        const ms = performance.now() - at;
        rtt = rtt === Infinity ? ms : rtt * 0.8 + ms * 0.2;
        echo.got(n);
      },
      // Another pane shows, or its screen comes again.
      reset() { echo.reset(); echo.forget(); },
      echo,
    };
    lines.add(l);
    return l;
  }

  window.SBEcho = {
    line,
    ack: ({ n, ok }) => lines.forEach((l) => l.got(n, ok !== false)),
    // The link went down: no guess gets an answer.
    down: () => lines.forEach((l) => l.echo.reset()),
    apply,
  };
})();
