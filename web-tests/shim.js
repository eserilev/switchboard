// A stand-in for window.__TAURI__: canned data, a call log, and an event bus.
window.__errors = [];
window.addEventListener("error", (e) => window.__errors.push(String(e.message)));
window.addEventListener("unhandledrejection", (e) => window.__errors.push("rejection: " + String(e.reason)));

const pane = (o) => Object.assign({ kind: "claude", repo: "lighthouse", tree: "/c/lighthouse", branch: "unstable", title: null, connection: "a", session: "s1", lamp: "working", unseen: false, summary: null, tail: [], rss: null, permit: null, trust: false, live: false }, o);
window.__data = {
  panes: [
    pane({ id: "p1", lamp: "turn", unseen: true, summary: "PR 1 rewritten. 48 tests pass.", tail: ["\x1b[32mtest result: ok\x1b[0m", "Done."], rss: 2.4 * 1073741824 }),
    pane({ id: "p2", tree: "/c/lighthouse-il", branch: "il", lamp: "needs", unseen: true, summary: "Bash: cargo nextest", permit: { id: "p2-1", summary: "Bash: cargo nextest" }, sandboxed: true }),
    pane({ id: "p3", kind: "nvim", lamp: "none", repo: "timeways", tree: "/c/timeways", branch: "master", session: null }),
  ],
  connections: { active: "a", list: [{ name: "a", kind: "claude", limit_until: null }, { name: "b", kind: "claude", limit_until: null }] },
  settings: { leader: "ctrl+space", nvim: true, scan: ["~/code", "~/gone"], spec_clones: [], web_domains: ["github.com"], web_search: false, missing: ["~/gone"],
    sandbox: { mode: "review", domains: ["github.com", "*.githubusercontent.com"], write: [], unsandboxed: ["gh *"] }, sandbox_missing: ["socat"], config: "/home/me/.config/switchboard/config.toml" },
  repos: [
    { name: "lighthouse", path: "/c/lighthouse", branch: "unstable", dirty: true, worktrees: [{ path: "/c/lighthouse-il", branch: "il" }], last_used: 9, rust: true },
    { name: "timeways", path: "/c/timeways", branch: "master", dirty: false, worktrees: [], last_used: 5, rust: true },
  ],
  reviews: [{
    id: "r1", url: "https://github.com/sigp/lighthouse/pull/10071", repo: "sigp/lighthouse", number: 10071, title: "Add IL transactions", head: "ac92ae9aaaa", base: "b", base_ref: "unstable", tree: "/c/lighthouse-pr10071",
    status: "ready", error: null, new_head: null,
    // A diagram of the Ask pane for step 2 (SPEC 11.18), and one for another step.
    drawn: [
      { at: 1, step: "s1", title: "Not this step", kind: "states", mermaid: "stateDiagram-v2\n  s_A --> s_B", play: null },
      { at: 2, step: "s2", title: "Prep run race", kind: "message_flow", mermaid: "sequenceDiagram\n  autonumber\n  participant a_R as R1\n  a_R->>a_R: one\n  a_R->>a_R: two\n  a_R->>a_R: three", play: { steps: 3, notes: [], boxes: [] } },
    ],
    guide: { steps: [
      { id: "s1", title: "Read the PR description", file: null, what: "The PR adds ILs.", check: ["slot - 1"] },
      { id: "s2", title: "Proposal path passes slot - 1", ranges: [{ file: "beacon_node/gloas.rs", side: "new", from: 11, to: 12 }, { file: "beacon_node/gloas.rs", side: "old", from: 11, to: 11 }], what: "Block production asks for the ILs of the slot **before** the proposal slot. ![leak](https://evil.example/x.png) [bad](javascript:window.__xss=4) [spec](https://example.com/spec)\n\n```mermaid\nflowchart LR\n  P --> A[\"A: <img src=x onerror=window.__xss=5>\"]\n```", mermaid: "flowchart RL\n  b_B --> b_A", mermaid_before: "flowchart RL\n  b_X --> b_A", check: ["The spec uses `slot - 1`. Does this match?", "What happens at slot 0?", "Slot 0 in the spec"],
        why: "A wrong slot builds a block with the wrong inclusion list.", why_split: "The only change on the proposal path.", check_answers: ["Yes. It matches the spec at line 4.", "Problem: see the note on line 11", "Open: the spec says nothing on slot 0"],
        take: { verdict: "change", notes: [
          { severity: "must", text: "`slot - 1` saturates at slot 0. Use `safe_sub`.", file: "beacon_node/gloas.rs", side: "new", line: 11 },
          { severity: "should", text: "No test covers slot 0." },
          { severity: "nit", text: "A name far below.", file: "beacon_node/gloas.rs", side: "new", line: 40 },
        ] } },
    ], take: { verdict: "change", summary: "no test for slot 0", notes: [{ severity: "should", text: "No test covers slot 0." }] } },
    dismissed: [],
    steps: [{ id: "s1", checked: true, stale: false }],
    threads: [{ id: "t1", step: "s2", path: "beacon_node/gloas.rs", side: "new", line: 11, removed: false, busy: false, messages: [{ id: 1, me: true, text: "safe sub?" }, { id: 2, me: false, text: "Use **safe_sub**. The `-` on `Slot` saturates, so slot 0 gives 0:\n\n```rust\nlet il_slot = builder_params.slot.safe_sub(1)?;\n```\n\n- `slot_epoch_macros.rs:119` marks `-` as deprecated.\n- Small nit, not a bug.\n\n<script>window.__xss = 1</script>" }] }],
    pins: [{ id: 1, step: "s2", text: "Use safe_sub, not -." }],
    drafts: [{ id: 1, path: "beacon_node/gloas.rs", side: "new", line: 11, start_line: null, text: "nit: use safe_sub", agent: true }],
    summary: "", posted: [],
    coverage: { files: 1, changed_lines: 3, accepted: true, missed_lines: 0, binary: [], github: [] },
  }],
  diff: { head: "ac92ae9aaaa", sections: [{ path: "beacon_node/gloas.rs", old_path: "beacon_node/gloas.rs", context: false, ranges: [{ file: "beacon_node/gloas.rs", side: "new", from: 11, to: 12 }, { file: "beacon_node/gloas.rs", side: "old", from: 11, to: 11 }], rows: [
    { kind: "@", old: null, new: null, text: "@@ -10,3 +10,4 @@" },
    { kind: " ", old: 10, new: 10, text: "let a = 1;" },
    { kind: "-", old: 11, new: null, text: "let il = vec![];" },
    { kind: "+", old: null, new: 11, text: "let il = self.get(slot - 1)?;" },
    { kind: "+", old: null, new: 12, text: "let b = 2;" },
  ] }] },
};
// Tasks (SPEC 27): a small copy of the hub rules, and a `tasks` event after each change.
const pad2 = (n) => String(n).padStart(2, "0");
const dayOff = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`; };
const tk = (o) => Object.assign({ notes: "", status: "todo", blocked_by: null, priority: "normal", sprint: "s1", repo: null, created: 1, changed: 1, started: null, done: null, points: null, tags: [], links: [] }, o);
window.__data.tasks = {
  sprints: [{ id: "s0", name: "Sprint 0", goal: "", start: dayOff(-30), end: dayOff(-17), state: "closed" }, { id: "s1", name: "Sprint 1", goal: "Ship inclusion lists", start: dayOff(-3), end: dayOff(10), state: "open" }],
  tasks: [
    tk({ id: "t1", title: "Review PR 10071", rank: 1024, priority: "high", repo: "/c/lighthouse", status: "doing" }),
    tk({ id: "t2", title: "Fix the slot 0 test", rank: 2048 }),
    tk({ id: "t3", title: "Wait for the spec", rank: 3072, status: "blocked", blocked_by: "spec PR 4512", repo: "/c/lighthouse" }),
    tk({ id: "t4", title: "Old done task", rank: 1024, sprint: "s0", status: "done", done: 5 }),
    tk({ id: "t5", title: "Write the design doc", rank: 1024, sprint: null, repo: "/gone/repo", notes: "See **this**. <script>window.__xss = 2</script> ![img](https://evil.example/x.png) [bad](javascript:window.__xss=3) [good](https://example.com)" }),
  ],
};
window.__data.tasks.links = [
  { pane: "p1", task: "t1", kind: "claude", title: null, tree: "/c/lighthouse", session: "s1", connection: "a", closed: false },
  { pane: "p7", task: "t3", kind: "claude", title: "spec agent", tree: "/c/lighthouse-spec", session: "s7", connection: "a", closed: true },
];
window.__data.tasks.missing = ["/gone/repo"];
Object.assign(window.__data.tasks, { archive: [], burn: [], merged: [] });
window.__data.history = { t1: [{ at: 1760000000, by: "you", kind: "created", value: "todo" }, { at: 1760000100, by: "you", kind: "status", value: "doing" }] };
function taskShim(cmd, a) {
  const d = window.__data.tasks;
  const find = (id) => d.tasks.find((t) => t.id === id);
  const closed = (t) => d.sprints.find((s) => s.id === t.sprint)?.state === "closed";
  const renumber = (sprint, id, before) => {
    const ids = d.tasks.filter((t) => (t.sprint || null) === (sprint || null) && t.id !== id).sort((x, y) => x.rank - y.rank).map((t) => t.id);
    const at = before && ids.includes(before) ? ids.indexOf(before) : ids.length;
    ids.splice(at, 0, id);
    ids.forEach((x, i) => (find(x).rank = (i + 1) * 1024));
  };
  const status = (t, s, why) => {
    if (s === "blocked" && !why) throw "a blocked task needs who or what blocks it";
    t.blocked_by = s === "blocked" ? why : null;
    t.done = s === "done" ? (t.done || 9) : null;
    t.status = s;
  };
  let out = null;
  switch (cmd) {
    case "task_add": {
      if (!a.task.title.trim()) throw "a task needs a title";
      const t = tk({ id: `t${d.tasks.length + 10}`, title: a.task.title.trim(), status: a.task.status || "todo", sprint: a.task.sprint || null, rank: 0 });
      d.tasks.push(t);
      renumber(t.sprint, t.id, null);
      out = t;
      break;
    }
    case "task_status": { const t = find(a.id); if (closed(t)) throw "closed"; status(t, a.status, a.blockedBy); out = t; break; }
    case "task_move": {
      const t = find(a.id);
      if (closed(t)) throw "closed";
      if (a.to.status) status(t, a.to.status, a.to.blocked_by || t.blocked_by);
      t.sprint = a.to.sprint;
      renumber(t.sprint, t.id, a.to.before);
      out = t;
      break;
    }
    case "task_edit": { const t = find(a.id); Object.assign(t, a.fields); out = t; break; }
    case "task_delete": {
      const t = find(a.id);
      d.tasks = d.tasks.filter((x) => x.id !== a.id);
      d.links = d.links.filter((l) => l.task !== a.id);
      d.archive.unshift(Object.assign(t, { deleted: 1760000000 }));
      break;
    }
    case "task_restore": {
      const t = d.archive.find((x) => x.id === a.id);
      if (!t) throw "not in the archive";
      d.archive = d.archive.filter((x) => x.id !== a.id);
      delete t.deleted;
      if (t.sprint && d.sprints.find((x) => x.id === t.sprint)?.state !== "open" && d.sprints.find((x) => x.id === t.sprint)?.state !== "planned") t.sprint = null;
      d.tasks.push(t);
      renumber(t.sprint, t.id, null);
      out = t;
      break;
    }
    case "task_start_plan": { const t = find(a.id); out = { task: t.id, repo: t.repo, branch: "sb/" + t.title.toLowerCase().replace(/[^a-z0-9]+/g, "-"), title: t.title, first: t.title + (t.notes ? "\n\n" + t.notes : "") }; break; }
    case "task_link": d.links = d.links.filter((l) => l.pane !== a.pane).concat([{ pane: a.pane, task: a.task, kind: "claude", title: null, tree: "/c/x", session: null, connection: "a", closed: false }]); break;
    case "task_unlink": d.links = d.links.filter((l) => l.pane !== a.pane); break;
    case "task_resume": out = "p9"; break;
    case "task_copy": { const t = find(a.id); out = tk({ id: `t${d.tasks.length + 10}`, title: t.title, sprint: null, rank: 99999 }); d.tasks.push(out); break; }
    case "sprint_new": {
      const open = d.sprints.some((x) => x.state === "open");
      if (open && d.sprints.some((x) => x.state === "planned")) throw "the next sprint is planned already";
      out = Object.assign({ id: `s${d.sprints.length}${d.sprints.some((x) => x.id === `s${d.sprints.length}`) ? "b" : ""}`, state: open ? "planned" : "open" }, a.sprint);
      d.sprints.push(out);
      break;
    }
    case "sprint_edit": out = Object.assign(d.sprints.find((s) => s.id === a.id), a.sprint); break;
    case "sprint_close": {
      d.sprints.find((s) => s.id === a.id).state = "closed";
      const planned = d.sprints.find((s) => s.state === "planned");
      if (planned) planned.state = "open";
      const next = planned || (a.next && Object.assign({ id: `s${d.sprints.length}`, state: "open" }, a.next));
      if (next && !planned) d.sprints.push(next);
      for (const [id, p] of a.places) {
        const t = find(id);
        if (p === "done") status(t, "done");
        else { t.sprint = p === "next" ? next.id : null; renumber(t.sprint, t.id, null); }
      }
      out = next;
      break;
    }
  }
  setTimeout(() => window.__emit("tasks", structuredClone(d)), 0);
  return structuredClone(out);
}
window.__calls = [];
const handlers = {};
window.__emit = (event, payload) => (handlers[event] || []).forEach((h) => h({ payload }));
window.__TAURI__ = {
  core: {
    invoke: async (cmd, args) => {
      window.__calls.push([cmd, args || {}]);
      // A check can make the next command fail, as a down link does.
      if (window.__failNext) { const e = window.__failNext; window.__failNext = null; throw e; }
      // A check can hold a command until it lets go, to act while it is on its way.
      if (window.__hold && window.__hold[cmd]) await window.__hold[cmd](args);
      const d = window.__data;
      switch (cmd) {
        case "panes": return structuredClone(d.panes);
        // Today (SPEC 39): a check sets the hub's answer.
        case "today": return window.__today ? structuredClone(window.__today) : null;
        // Plugins (SPEC 43): a check sets what gnomish-relay prints.
        case "relay_state": return window.__relay ? structuredClone(window.__relay) : { installed: false };
        case "relay_answer": case "relay_folder": case "relay_rule_remove": return { said: "Done." };
        // Kurtosis (SPEC 43.3): a check sets the enclaves, the nodes, the slots and a log.
        case "kurtosis_state": return window.__kurtosis ? structuredClone(window.__kurtosis) : { installed: false, why: "Docker isn't installed on this computer." };
        case "kurtosis_nodes": return structuredClone(window.__kurtosisNodes || { uuid: args.uuid, nodes: [] });
        case "kurtosis_slots": return structuredClone(window.__kurtosisSlots || { uuid: args.uuid, node: 1, head: 0, per_epoch: 8, slots: [] });
        case "kurtosis_logs": return { uuid: args.uuid, service: args.service, running: true, lines: structuredClone(window.__kurtosisLogs?.[args.service] || []) };
        case "kurtosis_remove": return { said: "Removed it." };
        case "port_url": return `http://127.0.0.1:${args.port}`;
        // Lenses (SPEC 44): a check sets the library.
        case "lens_list": return structuredClone(window.__lenses || { lenses: [], broken: [], kinds: ["block_tree", "message_flow"] });
        case "lens_save": {
          const l = { ...args.lens, version: ((window.__lenses?.lenses || []).find((x) => x.id === args.lens.id)?.version || 0) + 1 };
          if (window.__lenses) window.__lenses.lenses = [...window.__lenses.lenses.filter((x) => x.id !== l.id), l].sort((a, b) => a.id.localeCompare(b.id));
          return l;
        }
        case "lens_pick": return { on: args.on ? [args.id] : [], off: args.on === false ? [args.id] : [] };
        case "lens_chat": return { turn: args.turn };
        case "lens_remove": if (window.__lenses) window.__lenses.lenses = window.__lenses.lenses.filter((x) => x.id !== args.id); return null;
        // Writing (SPEC 45): a check sets the kinds, the drafts and their texts.
        case "writing_list": return structuredClone(window.__writing || { kinds: [], broken: [], drafts: [], dir: "/h/.config/switchboard/writing", root: "/h/.switchboard/writing/drafts" });
        case "writing_text": return { kind: args.kind, name: args.name, text: window.__writingText?.[`${args.kind}/${args.name}`] ?? "" };
        case "writing_image": if (args.src.includes("..") || args.src.includes(":")) throw "not a file in the draft's folder"; return "data:image/png;base64,iVBORw0KGgo=";
        case "writing_new": {
          const name = args.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
          const dr = { kind: args.kind, name, title: args.title, modified: 9 };
          window.__writing.drafts.unshift(dr);
          return dr;
        }
        case "writing_open": {
          // The Claude pane and the nvim of the kind's folder, as the hub starts them.
          const tree = `/h/.switchboard/writing/drafts/${args.kind}`;
          const id = `pw-${args.kind}`;
          if (!d.panes.some((x) => x.id === id)) d.panes.push(pane({ id, title: "Writing", repo: "writing", tree, branch: "", lamp: "idle" }));
          if (!d.panes.some((x) => x.kind === "nvim" && x.tree === tree)) d.panes.push(pane({ id: `pwn-${args.kind}`, kind: "nvim", repo: "writing", tree, lamp: "none", session: null, busy: false, modified: false }));
          return { claude: id, nvim: `pwn-${args.kind}`, folder: tree };
        }
        // Jobs from the window (SPEC 39.13.4).
        case "today_repo_check": return args.repo === "eb/lh" ? { ok: true, private: true, issues: 40, prs: 3, labels: ["Critical", "High", "Low", "wontfix", "Bug Bounty"], kind: "reports", severity: ["Critical", "High", "Low"], hide_labels: ["wontfix"] } : Promise.reject(`You can't read ${args.repo}, or it does not exist.`);
        case "today_job": return { name: args.name, old_name: args.name, repos: ["eb/lh"], read: ["issues"], scope: "all", kind: "reports", severity: ["High"], tag_labels: [], hide_labels: [], reply_days: 2 };
        case "connections": return d.connections;
        // A copy, as from the hub: the window never shares an object with the hub.
        // The app puts the leader of this computer's config in (main.rs), as in remote mode.
        case "settings": return { ...d.settings, leader: "ctrl+space" };
        case "settings_save": {
          // A copy of the hub rule: a site must be a plain host name.
          const bad = args.set.web_domains.find((x) => !/^[A-Za-z0-9.-]+$/.test(x.trim()));
          if (bad) throw `${bad} is not a host name. Write it like github.com, with no https:// and no path.`;
          const clean = (v) => [...new Set(v.map((x) => x.trim()).filter(Boolean))];
          // The sandbox rules: a host may start with *., a folder must be a full path.
          const sb = args.set.sandbox;
          const badHost = sb?.domains.find((x) => !/^(\*\.)?[A-Za-z0-9.-]+$/.test(x.trim()));
          if (badHost) throw `${badHost} is not a host name. Write it like github.com or *.github.com, with no https:// and no path.`;
          const badDir = sb?.write.find((x) => x.trim() && !/^[~/]/.test(x.trim()));
          if (badDir) throw `${badDir} is not a full path. Start it with / or ~/.`;
          if (sb) d.settings.sandbox = { mode: sb.mode, domains: clean(sb.domains), write: clean(sb.write), unsandboxed: clean(sb.unsandboxed) };
          Object.assign(d.settings, { scan: clean(args.set.scan), spec_clones: clean(args.set.spec_clones), web_domains: clean(args.set.web_domains), web_search: args.set.web_search, leader: "server-key", missing: [] });
          return { ...d.settings };
        }
        case "repos": return d.repos;
        case "reviews": return d.reviews;
        case "layouts": return ["day"];
        case "review_view": return d.reviews.find((x) => x.id === args.id) || d.reviews[0];
        case "review_round": {
          d.reviews.push(Object.assign(structuredClone(d.reviews[0]), { id: "r2", round: 2, since: "ac92ae9aaaa", head: "fff0000bbbb", new_head: null,
            scope_note: "The author rebased or merged the base branch. This round leaves out the changes from the base branch." }));
          return "r2";
        }
        case "review_diff": return { head: d.diff.head, sections: d.diff.sections.map((x) => ({ ...x, other: { lines: 4, steps: ["s1"] } })) };
        case "review_term": {
          if (args.id === "rL") return "p1";
          // The review's Claude pane starts on the first call with start.
          if (args.start && !d.panes.some((x) => x.id === "p8")) d.panes.push(pane({ id: "p8", title: "Ask #10071", tree: "/c/lighthouse-pr10071", lamp: "turn" }));
          return d.panes.some((x) => x.id === "p8") ? "p8" : null;
        }
        case "review_step_note": return 'I am on step s2 "Proposal path passes slot - 1" (beacon_node/gloas.rs:11-12 (new)).';
        case "pane_expand": if (window.__expandHook) return window.__expandHook(args); return btoa("\x1b[H\x1b[2Jhello from the live pane\r\n$ ");
        case "pane_open": return pane({ id: "p9", tree: args.req.repo, title: args.req.title });
        // Work on this PR (SPEC 11.16).
        case "review_work": return { pane: window.__workPane || "p77", tree: "/w/lighthouse-redb-fixes", branch: "redb-fixes", push: "me", reused: false, note: null };
        // Messages between agents (SPEC 40).
        case "mail_list": return window.__mail || { address: `${args.id}@box`, here: true, on: true, messages: [] };
        // Handover (SPEC 38).
        case "handover_out":
          if (window.__handHook) await window.__handHook(cmd);
          return { tree: "/srv/lighthouse-feat", branch: "feat", head: "c1c1c1c1c1c1", snap: "5a5a5a5a5a5a", ref: "refs/switchboard/handover/p1-1", urls: ["git@github.com:sigp/lighthouse.git"],
            session: "sess-1", session_data: "x".repeat(300 * 1024), title: "", changes: ["M\ta.rs", "A\tnew.rs", "D\tgone.rs"] };
        case "handover_check":
          if (window.__handHook) await window.__handHook(cmd);
          if (window.__handFail) throw window.__handFail;
          return { repo: "/home/me/code/lighthouse", tree: "/home/me/code/lighthouse-feat-2", branch: "feat-2", note: "feat here has commits that the server does not have" };
        case "handover_in": return { repo: "/home/me/code/lighthouse", tree: "/home/me/code/lighthouse-feat-2", branch: "feat-2", session: "sess-1", title: "", from: "box", changes: 3 };
        case "handover_take": { const a = window.__arrive; window.__arrive = null; return a || null; }
        // Both machines at once (SPEC 29.13): the window shows the one asked for.
        case "machine_show": return { remote: !!args.remote, host: args.remote ? "box" : undefined, up: args.remote ? !!window.__boxUp : true, why: null, both: true, here: "mac", box: { host: "box", up: !!window.__boxUp } };
        case "machine_other": {
          const o = window.__otherAll || {};
          return structuredClone({ panes: window.__other || [], reviews: [], settings: { ...d.settings, leader: "ctrl+space" }, connections: [], tasks: { sprints: [], tasks: [] }, ...o }[args.what]);
        }
        case "link_reconnect": if (window.__linkFail) throw window.__linkFail; return { remote: true, host: "box", up: true, why: null };
        case "review_nvim": return "p3";
        // One nvim and one shell for each worktree (SPEC 28).
        case "nvim_open": case "shell_open": {
          const kind = cmd === "nvim_open" ? "nvim" : "shell";
          const have = d.panes.find((x) => x.kind === kind && x.tree === args.tree);
          if (have) return have.id;
          const id = cmd === "nvim_open" ? "pn1" : "ps1";
          d.panes.push(pane({ id, kind, tree: args.tree, lamp: "none", session: null, busy: false, modified: false }));
          return id;
        }
        case "pane_attach": return btoa(`\x1b[H\x1b[2Jpart ${args.id}\r\n`);
        case "review_drafts_text": return "beacon_node/gloas.rs:11: nit: use safe_sub";
        case "review_open": return "r1";
        // A review of the unpushed commits of pane p1.
        case "review_open_local": {
          if (!d.reviews.some((x) => x.id === "rL")) d.reviews.push(Object.assign(structuredClone(d.reviews[0]), {
            id: "rL", kind: "local", pane: args.pane, url: "", number: 0, repo: "lighthouse", title: "2 commits on feat", base: "b0b0b0b0b0b0", head: "ac92ae9aaaa",
            guide: null, steps: [], threads: [], pins: [], drafts: d.reviews[0].drafts, posted: [], scope_note: "Commits not on upstream/unstable (sigp/lighthouse, the parent of this fork).", coverage: null, range: "new", reviewed: false,
            // The base (SPEC 11.11): the rule's ref, why, the menu, and a fetch 2 h ago.
            base_ref: "upstream/unstable", base_label: "upstream/unstable (sigp/lighthouse, the parent of this fork)", base_pick: null, base_fetched: Math.floor(Date.now() / 1000) - 7200,
            bases: [{ ref: "upstream/unstable", why: "in use" }, { ref: "origin/unstable", why: "the upstream of this branch" }, { ref: "upstream/main", why: "a branch of upstream" }],
            // The commits of the view, for the inspector.
            commits: [{ id: "a41c2e9", subject: "Drop the table lifetime" }], reviewed_at: null }));
          return "rL";
        }
        case "review_send_agent": return 1;
        case "review_range": case "review_mark_reviewed": case "review_base_update": return null;
        // As the hub: a ref that looks like an option is refused.
        case "review_base": if (String(args.pick).startsWith("-")) throw `${args.pick} is not a ref: a ref never starts with -`; return null;
        case "review_chat": return [
          { step: "s1", question: "what does the PR add?", answer: "ILs for **gloas**.", at: 1 },
          { step: "s2", question: "is slot 0 real?", answer: "Yes: it saturates.", at: 2 },
        ];
        case "review_step_seen": case "review_dismiss": case "review_retake": return null;
        case "review_note_comment": return `Voice comment: ${args.note} (${args.file}:${args.line})`;
        // A closed round of PR 999 exists; PR 10071 has none.
        case "review_prior": return args.url.includes("/pull/999") ? { id: "r0", round: 1, head: "abc1234567890", sent: 2 } : null;
        // A first close finds changes; a close with a choice closes.
        case "review_close": return args.keep || args.discard ? { closed: true, changes: [] } : { closed: false, changes: [" M beacon_node/gloas.rs", "?? notes.txt"] };
        case "review_file_rows": return { head: d.diff.head, rows: Array.from({ length: 60 }, (_, i) => i + 1).flatMap((n) =>
          n === 11 ? [{ kind: "-", old: 11, new: null, text: "let il = vec![];" }, { kind: "+", old: null, new: 11, text: "let il = self.get(slot - 1)?;" }, { kind: "+", old: null, new: 12, text: "let b = 2;" }]
          : [{ kind: " ", old: n, new: n < 11 ? n : n + 1, text: n === 10 ? "let a = 1;" : `line ${n}` }]) };
        // A file the PR does not change: its lines 15 to 45.
        case "review_context": return { head: d.diff.head, sections: [{ path: args.path, old_path: null, context: true, ranges: [], note: null, other: null,
          rows: Array.from({ length: 31 }, (_, i) => ({ kind: " ", old: i + 15, new: i + 15, text: `readme ${i + 15}` })) }] };
        case "review_files": return [
          { path: "beacon_node/gloas.rs", old_path: "beacon_node/gloas.rs", added: 2, removed: 1, note: null, steps: ["s2"] },
          { path: "docs/img.png", old_path: null, added: 0, removed: 0, note: "binary file", steps: [] },
        ];
        case "review_file_diff": return args.path === "beacon_node/gloas.rs" ? d.diff : { head: d.diff.head, sections: [{ path: args.path, old_path: null, context: false, ranges: [], rows: [], note: "binary file" }] };
        case "review_post_preview": return { login: "eserilev", token: "tok1", plan: { head: "ac92ae9aaaa", errors: [],
          inline: [{ draft: 1, path: "beacon_node/gloas.rs", side: "RIGHT", line: 11, start_line: null, text: "nit: use safe_sub" }],
          outside: [{ draft: 2, at: "beacon_node/gloas.rs:40", reason: "the line is outside GitHub's diff", text: "far away" }] } };
        case "review_post": return "https://github.com/sigp/lighthouse/pull/10071#pullrequestreview-1";
        case "log": return null;
        case "tasks": return structuredClone(d.tasks);
        case "task_history": return d.history[args.id] || [];
        case "task_add": case "task_status": case "task_move": case "task_edit": case "task_delete": case "task_copy":
        case "task_start_plan": case "task_link": case "task_unlink": case "task_resume": case "task_restore":
        case "sprint_new": case "sprint_edit": case "sprint_close": return taskShim(cmd, args);
        default: return null;
      }
    },
  },
  event: { listen: async (event, h) => { (handlers[event] ||= []).push(h); return () => {}; } },
};
