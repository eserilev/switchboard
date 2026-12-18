// Today (web/today.js, SPEC 39) on its own: the CI failing and Open to review
// sections, and the board of your open PRs (My open PRs) with Claude's take.
(async () => {
  const results = [];
  const check = (name, ok, info) => results.push({ name, ok: !!ok, info: ok ? undefined : info });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const all = (s) => [...document.querySelectorAll(s)];
  const upto = async (ok) => { for (let i = 0; i < 60 && !ok(); i++) await wait(50); };
  const called = (c) => T.calls.filter((x) => x[0] === c);
  // Start on the list, whatever an earlier run left in the browser.
  window.SBToday.D.mode = "list";

  const it = (n, section, line, extra = {}) => ({ repo: "sigp/lighthouse", number: n, title: `PR ${n}`, url: `https://github.com/sigp/lighthouse/pull/${n}`, section, line, tags: [], reasons: [{ rule: "x", line, weight: 50, at: 0 }], detail: [], size: 3, release: false, last_event: 0, came_back: null, done_at: null, later_until: null, why: `Ranked 1st: ${line}`, ...extra });
  const sec = (key, title, items) => ({ key, title, items });
  const pool = Array.from({ length: 40 }, (_, k) => it(9000 + k, "pool", `Open ${k + 2} days, no review yet. 12 lines by bob.`));
  T.answers.today = {
    job: "Everything", jobs: [{ name: "Everything", count: 3 }], repos: [], many_repos: false,
    sections: [sec("mine", "Your PRs", [it(1, "mine", "Rebase: it conflicts.")]), sec("ci", "CI failing", [it(2, "ci", "Fix CI: `lint` fails.")]),
      sec("reviews", "Reviews", [it(3, "reviews", "Review asked of you 2 days ago.")]), sec("pool", "Open to review", pool), sec("changed", "What changed", [])],
    done: [it(77, "assigned", "jimmy asked you 391 days ago.", { done_at: Math.floor(Date.now() / 1000) - 60 })], later: [], hidden: [], notes: [], login: "me",
    done_why: { "sigp/lighthouse#77": "Claude: #9811 merged and adds this." }, sweeping: false, sweep_note: "Found 1 row was done. See Done.", updated: Math.floor(Date.now() / 1000), refreshing: false, error: null, loaded: true,
  };
  const card = (n, group, extra = {}) => ({ repo: "sigp/lighthouse", number: n, title: `PR ${n}`, url: `https://github.com/sigp/lighthouse/pull/${n}`, author: "me", mine: true, state: "OPEN", group, draft: group === "draft", size: 40, age_days: 3, quiet_days: 1,
    ci: "passing", failing: [], conflict: false, decision: "", approved_by: [], changes_by: [], requested: [], open_threads: 0, in_queue: false, todo: [], detail: [], review: null, ...extra });
  T.answers.today_board = { loaded: true, cards: [
    card(1, "fix", { ci: "failing", failing: ["lint", "test"], todo: ["Fix CI: `lint` fails and 1 more."], detail: ["Check `lint`: failure."], review: { id: "r9", status: "ready", round: 2, verdict: "change", summary: "The cache is not cleared on reorg.", notes: 2, steps: 5 } }),
    card(2, "ready", { approved_by: ["michael"], todo: ["Approved. Add it to the merge queue."] }),
    card(3, "waiting", { requested: ["jimmy"] }),
    card(4, "draft", { review: { id: "r10", status: "writing", round: 1, verdict: null, summary: null, notes: 0, steps: 0 } }),
  ] };
  T.answers.review_open = "r11";
  T.answers.pr_work = { pane: "p7", branch: "fix-ci", push: "origin", reused: false, tree: "/t" };

  try {
    window.SBToday.draw();
    await upto(() => $("#view-today .tdsec"));
    const heads = all("#view-today .tdsec h2").map((h) => h.textContent).join("|");
    check("a row's name is a link to its PR", $("#view-today .tdrow .tdname a.ghpr")?.getAttribute("href") === "https://github.com/sigp/lighthouse/pull/1");
    check("CI failing has its own section, after Your PRs", heads.startsWith("Your PRs 1|CI failing 1|Reviews 1"), heads);
    check("Open to review lists every PR, with no cap", heads.includes("Open to review 40") && all('#view-today [aria-label="Open to review"] .tdrow').length === 40, heads);
    check("the rail count takes CI failing but not Open to review", window.SBToday.count() === 3, window.SBToday.count());
    check("the last check says what it found", $(".tdsweep")?.textContent === "Found 1 row was done. See Done.");
    check("a row Claude marked done says why in Done", $('[data-fold="Done"]')?.textContent.includes("Claude: #9811 merged and adds this."), $('[data-fold="Done"]')?.textContent);
    $("#tdsweep").click();
    await upto(() => called("today_sweep").length);
    check("Check what's done asks the hub, and says it is checking", called("today_sweep").length === 1 && $("#tdsweep").disabled && $("#tdsweep").textContent === "Checking…" && $(".tdsweep").textContent.includes("Claude is checking"));
    T.answers.today = { ...T.answers.today, sweeping: false };
    window.SBToday.draw();
    await upto(() => !$("#tdsweep").disabled);
        check("the view tabs are To do, My open PRs and Watching", all("#view-today .tdmodes button").map((b) => b.textContent.trim()).join("|") === "To do|My open PRs|Watching" && $('#view-today [data-mode="list"]').getAttribute("aria-selected") === "true");

    $('#view-today [data-mode="board"]').click();
    await upto(() => $("#view-today .bdcard"));
    const groups = all("#view-today .bdgroup h2").map((h) => h.textContent).join("|");
    check("My open PRs shows every PR by group, Needs you first", groups === "Needs you 1|Ready to merge 1|Waiting on reviewers 1|Drafts 1", groups);
    check("the view tab counts the PRs, and a line counts the groups", $('#view-today [data-mode="board"] .nc')?.textContent === "4" && $(".bdsum")?.textContent === "4 open PRs: 1 needs you · 1 ready to merge · 1 waiting on reviewers · 1 draft.", $(".bdsum")?.textContent);
    let cards = all(".bdcard");
    check("a card's name and title are links to the PR", cards[0].querySelector(".bdhead a.ghpr")?.getAttribute("href") === "https://github.com/sigp/lighthouse/pull/1" && cards[0].querySelector(".bdtitle a.ghpr")?.getAttribute("href") === "https://github.com/sigp/lighthouse/pull/1");
    check("a card shows CI, what to do and Claude's take from its review", cards[0].textContent.includes("CI fails (2)") && cards[0].querySelector(".bdtodo").textContent.includes("Fix CI") && cards[0].querySelector(".bdtake p")?.textContent === "The cache is not cleared on reorg." && cards[0].querySelector(".bdtakeh").textContent.includes("needs a change"), cards[0].textContent);
    check("an approved PR says who approved it", cards[1].textContent.includes("Approved by michael"));
    check("a card with nothing to do says so and has no Fix button", cards[2].textContent.includes("Nothing waits on you.") && !cards[2].querySelector('[data-bact="fix"]') && cards[2].textContent.includes("Waiting on jimmy"));
    check("a review still writing says Claude is reading", cards[3].querySelector(".bdtake.wait")?.textContent.includes("Claude is reading the PR"));
    check("a PR with no review offers Summarize with Claude", !!cards[1].querySelector('[data-bact="summary"]'));
    check("the board keeps to the page width", document.documentElement.scrollWidth <= window.innerWidth + 1, [document.documentElement.scrollWidth, window.innerWidth]);
    let mode = null;
    try { mode = localStorage.getItem("sb.today.mode"); } catch (_) {}
    check("the view is remembered", mode === "board" || mode === null, mode);

    cards[1].querySelector('[data-bact="summary"]').click();
    await upto(() => called("review_open").length);
    check("Summarize starts the Switchboard review of that PR", called("review_open").at(-1)?.[1].url === "https://github.com/sigp/lighthouse/pull/2");
    await upto(() => T.toasts.some((t) => t.includes("Claude is reading")));
    check("Summarize says the summary comes here when it is done", T.toasts.some((t) => t.includes("Claude is reading #2") || t.includes("Claude is reading lighthouse#2")), T.toasts);

    cards = all(".bdcard");
    cards[0].querySelector('[data-bact="review"]').click();
    await upto(() => T.tab === "r9");
    check("Open review goes to the PR's review", T.tab === "r9");
    T.tab = "today";

    window.SBToday.draw();
    await upto(() => $(".bdcard"));
    all(".bdcard")[0].querySelector('[data-bact="fix"]').click();
    await upto(() => called("pr_work").length && T.expanded);
    const pw = called("pr_work").at(-1)?.[1];
    check("Fix with an agent starts an agent on the PR with the task from the card", pw?.repo === "sigp/lighthouse" && pw.number === 1 && pw.title === "PR 1" && pw.task.startsWith("Fix PR #1 (PR 1).") && pw.task.includes("Check `lint`: failure."), JSON.stringify(pw));
    check("then it shows the new agent and says to send the task", T.expanded === "p7" && T.toasts.some((t) => t.includes("Send the task in its prompt")), T.toasts);

    // A long title and many chips still fit the card.
    T.answers.today_board = { loaded: true, cards: [card(5, "fix", { title: "x".repeat(300), ci: "failing", failing: ["a"], conflict: true, changes_by: ["someone-with-a-long-name"], open_threads: 12, todo: ["Address someone-with-a-long-name's requested changes."] })] };
    window.SBToday.draw();
    await upto(() => $(".bdcard") && all(".bdcard").length === 1);
    const c = $(".bdcard");
    check("a long title wraps inside its card", c.scrollWidth <= c.clientWidth + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1, [c.scrollWidth, c.clientWidth]);
    check("open threads read as a count", c.textContent.includes("12 open threads"));

    T.answers.today_board = { loaded: true, cards: [] };
    window.SBToday.draw();
    await upto(() => $(".tdall"));
    check("no open PRs says so", $(".tdall")?.textContent === "You have no open PRs.");

    // Watching (39.15): your watch list, yours and others' PRs, add and stop.
    T.answers.today_watching = { loaded: true, missing: ["sigp/lighthouse#99"], cards: [
      card(20, "fix", { mine: false, author: "bob", state: "OPEN", todo: ["Review asked of you 2 days ago."] }),
      card(21, "waiting", { mine: true, author: "me", state: "OPEN" }),
      card(22, "done", { mine: false, author: "ann", state: "MERGED" }),
    ] };
    T.answers.today_watch = (a) => (a.pr === "bad" ? (() => { throw "Paste a PR link, or owner/repo#123."; })() : []);
    $('#view-today [data-mode="watch"]').click();
    await upto(() => $("#view-today #bdadd") && $(".bdcard"));
    const wg = all("#view-today .bdgroup h2").map((h) => h.textContent).join("|");
    check("Watching groups the watched PRs: what waits on you, others, finished", wg === "Waits on you 1|Waiting on others 1|Finished 1", wg);
    check("Watching says how many wait on you, and which still load", $(".bdsum")?.textContent === "3 watched PRs, 1 waits on you." && $(".bdhint")?.textContent.includes("sigp/lighthouse#99"), $(".bdsum")?.textContent);
    const wc = all(".bdcard");
    check("another's PR says who wrote it and has no Fix button", wc[0].textContent.includes("by bob") && !wc[0].querySelector('[data-bact="fix"]'));
    check("a merged PR says Merged, and shows no CI or to-do", wc[2].textContent.includes("Merged") && !wc[2].querySelector(".bdtodo") && !wc[2].querySelector(".bdtake"));
    check("every watched card has Stop watching", wc.every((c) => c.querySelector('[data-bact="unwatch"]')?.textContent === "Stop watching"));
    wc[2].querySelector('[data-bact="unwatch"]').click();
    await upto(() => called("today_watch").length);
    check("Stop watching takes it off the list", JSON.stringify(called("today_watch").at(-1)?.[1]) === JSON.stringify({ pr: "sigp/lighthouse#22", on: false }));
    $("#bdaddin").value = "https://github.com/sigp/lighthouse/pull/30";
    $("#bdaddin").dispatchEvent(new Event("input", { bubbles: true }));
    $("#bdadd").requestSubmit();
    await upto(() => called("today_watch").length === 2);
    check("the box adds a PR by its link", JSON.stringify(called("today_watch").at(-1)?.[1]) === JSON.stringify({ pr: "https://github.com/sigp/lighthouse/pull/30", on: true }));
    await upto(() => $("#bdaddin")?.value === "");
    check("then the box is empty", $("#bdaddin").value === "");
    $("#bdaddin").value = "bad";
    $("#bdaddin").dispatchEvent(new Event("input", { bubbles: true }));
    $("#bdadd").requestSubmit();
    await upto(() => T.toasts.some((t) => t.includes("owner/repo#123")));
    check("a bad text says what to paste, and keeps it", T.toasts.some((t) => t.includes("owner/repo#123")) && $("#bdaddin").value === "bad");

    $('#view-today [data-mode="list"]').click();
    await upto(() => $("#view-today .tdsec"));
    check("To do goes back to the list", !$("#view-today .bdcard") && !!$("#view-today .tdjobs"));

    // Don't do: a Later that never ends, in a Not doing fold of its own.
    $('#view-today .tdrow[data-k^="sigp/lighthouse#3#"]').click();
    await upto(() => $('#view-today .tdpanel [data-act="skip"]'));
    $('#view-today .tdpanel [data-act="skip"]').click();
    await upto(() => called("today_later").length);
    const skip = called("today_later").at(-1)?.[1];
    check("Don't do hides the row for good: a Later until year 9999", skip?.number === 3 && skip.until === 253402300799 && T.toasts.some((x) => x.startsWith("Not doing: ")), JSON.stringify(skip));
    const now = Math.floor(Date.now() / 1000);
    T.answers.today = { ...T.answers.today, later: [it(5, "reviews", "Review asked of you.", { later_until: 253402300799 }), it(6, "reviews", "Review asked of you.", { later_until: now + 3600 })] };
    window.SBToday.draw();
    await upto(() => $('[data-fold="Not doing"]'));
    check("Not doing and Later are two folds", $('[data-fold="Not doing"] summary')?.textContent === "Not doing (1)" && $('[data-fold="Later"] summary')?.textContent === "Later (1)" && !!$('[data-fold="Not doing"] [data-act="back"]'), $('[data-fold="Not doing"]')?.textContent);

    // A list of days ago says so, until the new one is here.
    const fresh = T.answers.today;
    T.answers.today = { ...fresh, updated: now - 2 * 86400, refreshing: true };
    window.SBToday.draw();
    await upto(() => $("#view-today .tdold"));
    check("an old list says how old it is and that a new one comes", $("#view-today .tdold")?.textContent === "This list is from 2 d ago. Getting the new one from GitHub…", $("#view-today .tdold")?.textContent);
    T.answers.today = { ...fresh, updated: now - 300 };
    window.SBToday.draw();
    await upto(() => !$("#view-today .tdold"));
    check("a list of some minutes ago says nothing", !$("#view-today .tdold"));

    // Goals (39.16): the goal strip, Now, the goal of a row, the fix, Edit goals and the goal chat.
    {
      const g1 = { id: 1, place: 1, name: "Gloas ready", effect: "blocks", why: "junk fills the queue", by: "claude", boost: 120 };
      const base = T.answers.today;
      T.answers.today = { ...base, picked: undefined, goals: [{ id: 1, place: 1, name: "Gloas ready", deadline: "2027-01-15", count: 2, repos: 2 }, { id: 2, place: 2, name: "Reviews", deadline: null, count: 1, repos: 1 }],
        not_now: [{ id: 1, name: "FOCIL", words: ["focil"], hide: true }],
        now: [it(10, "ci", "Fix CI: `sim` fails.", { goal: g1, score: 190 }), it(11, "reviews", "Review asked of you 3 days ago.", { goal: { ...g1, id: 2, place: 2, name: "Reviews", effect: "moves", by: "hint", boost: 40 } })] };
      window.SBToday.D.sel = null;
      window.SBToday.draw();
      await upto(() => $("#view-today .tdnow"));
      const heads = all("#view-today .tdsec h2").map((h) => h.textContent).join("|");
      check("Now comes first, with the items that move the goals", heads.startsWith("Now 2") && all("#view-today .tdnow .tdrow").length === 2, heads);
      check("a Now row names the section it comes from and its goal", $("#view-today .tdnow .tdrow").textContent.includes("CI failing") && $("#view-today .tdnow .tdgoal .gldot.g1")?.textContent === "1" && $("#view-today .tdnow .gleff.e-blocks")?.textContent === "Blocks", $("#view-today .tdnow .tdrow")?.textContent);
      check("the goal strip lists each goal with its count and deadline, and Not now", all("#view-today .tdgview").length === 2 && $("#view-today .tdgview").textContent.includes("by 2027-01-15 · 2") && $("#view-today .tdgnn")?.textContent.includes("FOCIL"), $("#view-today .tdgoals")?.textContent);
      check("the rail count takes Now items of the counted sections", window.SBToday.count() === 5, window.SBToday.count());
      $("#view-today .tdnow .tdrow").click();
      await upto(() => $("#view-today .tdgoalp"));
      check("the panel says the goal, the effect, Claude's why and the boost", $("#view-today .tdgoalp")?.textContent.includes("Blocks goal 1: Gloas ready") && $("#view-today .tdgoalp").textContent.includes("junk fills the queue") && $("#view-today .tdgoalp").textContent.includes("By Claude. +120"), $("#view-today .tdgoalp")?.textContent);
      T.calls.length = 0;
      const sel = $('#view-today [data-gfix="goal"]');
      sel.value = "2";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      await upto(() => called("today_goal_fix").length);
      const fx = called("today_goal_fix")[0]?.[1];
      check("Wrong goal sends your fix: the goal and the effect", fx && fx.repo === "sigp/lighthouse" && fx.number === 10 && fx.goal === 2 && fx.effect === "blocks" && fx.clear === false, JSON.stringify(fx));
      T.calls.length = 0;
      $('#view-today .tdgview[data-job="goal:1"]').click();
      await upto(() => called("today").length);
      check("a goal chip opens the view of that goal", called("today").at(-1)?.[1].job === "goal:1", JSON.stringify(called("today")));

      T.answers.today_goals = { goals: [{ id: 1, name: "Gloas ready", done: "All merged.", deadline: "2027-01-15", repos: ["sigp/lighthouse", "eb/lh"], hints: [{ kind: "word", value: "gloas" }] }], not_now: [{ id: 1, name: "FOCIL", words: ["focil"], hide: true }] };
      $("#view-today [data-goaledit]").click();
      await upto(() => $("#tdgoals:not([hidden]) .glcard"));
      check("Edit goals shows each goal with its repos, hints and Not now", $("#gln0")?.value === "Gloas ready" && $("#glr0")?.value === "sigp/lighthouse, eb/lh" && $("#tdgoals .tdchip")?.textContent.includes("gloas") && $("#glnn0")?.value === "FOCIL", $("#tdgoals")?.textContent);
      const hin = $("#glh0");
      hin.value = "envelope";
      hin.dispatchEvent(new Event("input", { bubbles: true }));
      $('#tdgoals [data-ghadd="0"]').click();
      $("#tdgoals [data-gadd]").click();
      const nm = $("#gln1");
      nm.value = "Reviews";
      nm.dispatchEvent(new Event("input", { bubbles: true }));
      $("#tdgoals [data-gmove='1'][data-d='-1']").click();
      T.calls.length = 0;
      $("#tdgoals [data-gsave]").click();
      await upto(() => called("today_goals_save").length);
      const sv = called("today_goals_save")[0]?.[1].goals;
      check("Save goals sends the list in its new order, with the new hint and a new goal", sv && sv.goals[0].name === "Reviews" && sv.goals[0].id === 0 && sv.goals[1].hints.map((h) => h.value).join() === "gloas,envelope" && sv.goals[1].repos.join() === "sigp/lighthouse,eb/lh" && sv.not_now[0].hide === true, JSON.stringify(sv));
      await upto(() => $("#tdgoals")?.hidden);
      check("Save closes Edit goals", $("#tdgoals").hidden);

      let draft = null;
      T.answers.goal_draft = () => draft;
      $("#view-today [data-goalnew]").click();
      await upto(() => $("#tdgchat:not([hidden]) #glcin"));
      check("New goal with Claude opens the chat, with nothing to save yet", !!$("#glcin") && $("#tdgchat [data-csave]").disabled && $("#tdgchat .glnone")?.textContent.includes("Say the goal in your words"), $("#tdgchat")?.textContent);
      $("#glcin").value = "Get Gloas ready for the fork";
      $("#glcin").dispatchEvent(new Event("input", { bubbles: true }));
      T.calls.length = 0;
      $("#glcform").requestSubmit();
      await upto(() => called("goal_draft_send").length);
      check("Send gives Claude your words, for a new goal", called("goal_draft_send")[0]?.[1].text === "Get Gloas ready for the fork" && called("goal_draft_send")[0][1].refine === null, JSON.stringify(called("goal_draft_send")));
      draft = { refine: null, busy: false, turns: [{ me: true, text: "Get Gloas ready for the fork", at: 1 }, { me: false, text: "I found 2 Gloas PRs.", questions: ["What date is the devnet?"], read: "your items", secs: 40, at: 2 }],
        goal: { id: 0, name: "Gloas ready", done: "All merged.", deadline: null, repos: ["sigp/lighthouse"], hints: [{ kind: "word", value: "gloas" }] },
        matches: [{ item: "sigp/lighthouse#10", title: "PR 10", effect: "blocks", why: "fills the queue", change: null }, { item: "eb/lh#200", title: "Report", effect: "moves", why: "", change: "new" }], changed: ["deadline"] };
      (T.handlers.today || []).forEach((f) => f({}));
      await upto(() => $("#tdgchat .glmatches li"));
      check("Claude's round shows its answer, its questions and the goal so far", $("#tdgchat .glclaude")?.textContent.includes("I found 2 Gloas PRs.") && $("#tdgchat .glqs li")?.textContent === "What date is the devnet?" && $("#tdgchat .glgname")?.textContent === "Gloas ready", $("#tdgchat")?.textContent);
      check("the matches show their effect, and what the round changed is marked", all("#tdgchat .glmatches li").length === 2 && $("#tdgchat .glmatches .e-blocks") && $("#tdgchat .glmatches li.glnew em")?.textContent === "new" && !$("#tdgchat [data-csave]").disabled);
      T.answers.goal_draft_save = 3;
      T.calls.length = 0;
      $("#tdgchat [data-csave]").click();
      await upto(() => called("today").length);
      check("Save goal saves the draft and opens the new goal's view", called("goal_draft_save").length === 1 && called("today").at(-1)?.[1].job === "goal:3" && $("#tdgchat").hidden, JSON.stringify(T.calls.map((c) => c[0])));
      T.answers.today = base;
      window.SBToday.D.job = "Everything";
    }

    // No repo picked: Today says so, and offers to pick one, not an empty list.
    T.answers.today = { ...T.answers.today, picked: [], sections: [], done: [], later: [] };
    window.SBToday.draw();
    await upto(() => $("#view-today [data-addjob].btn"));
    check("with no repo picked, Today says so and offers Pick a repo", $("#view-today .tdall")?.textContent.includes("you have picked none") && !!$("#view-today .tdall [data-addjob]") && !$("#view-today .tdsec"), $("#view-today .tdall")?.textContent);
  } catch (e) {
    check("the checks ran to the end", false, String(e && e.stack ? e.stack : e));
  }

  const pre = document.createElement("pre");
  pre.id = "__results";
  pre.textContent = JSON.stringify(results);
  document.body.append(pre);
  if (location.search.includes("post")) fetch("/results", { method: "POST", body: pre.textContent }).catch(() => {});
})();
