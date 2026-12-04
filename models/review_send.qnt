// -*- mode: Bluespec; -*-
// A model of Finish review: the send of a review to GitHub (SPEC 11.8, 11.8.1, 26.2).
//
// It follows the code. Each action names the function that it models:
// `review_post`, `already_sent` and `send_now` in crates/core/src/hub_review.rs,
// and `kick_sync`, `claim_sync`, `release_sync`, `sync_once`, `run_op`, `add_one`
// and `settle` in crates/core/src/hub_sync.rs. `post::sync_ops` is `opsOf`.
// `scripts/check-models.sh` runs the checks.
//
// The parts:
// - The store: the drafts, `gh_gone`, `review.gh_pending` and the `posted` rows.
//   They live through a crash.
// - GitHub: your one pending review with its comments, and the sent reviews.
// - The hub's memory: `Sending`, the sync state of the review (`running`,
//   `again`) and the thread that runs a sync or a send. A crash loses them.
// - You: you add, edit and delete drafts, open the preview and click Submit
//   review. On the website you can submit or delete the pending review.
// - The window keeps the preview that you saw (`saw`).
//
// A draft has a `key`: the draft that you wrote. A comment on GitHub carries the
// key of its draft. A draft made from a comment (an import) gets the key of the
// comment. So a key that is twice on GitHub is one comment of yours sent twice.
// A draft has one place, on a line, and its text is 0 or 1.
//
// One GitHub call is one step. A call can fail with no effect. Some calls can
// also lose their answer: GitHub did the change, but the hub gets an error (`gh`
// timed out, the link broke). A crash can come between any two steps.
//
// `Faults` says which of the risky events a step may have. `step` has all of
// them. `stepCalm` has none: there `Always` holds. Each other step turns one on,
// and the check script shows that it breaks one property: the open findings of
// SPEC 26.2.
module review_send {

  type Draft = { alive: bool, key: int, text: int, gh: int, sig: int }
  type Comment = { cid: int, key: int, text: int }
  type Review = { rid: int, comments: Set[Comment], app: bool }
  // A comment of the plan: the draft, its key and its text.
  type Item = { id: int, key: int, text: int }
  // One change of `post::sync_ops`. Kinds: Add, Edit, Pull, Drop, Forget, Unmark, Import.
  type Op = { kind: str, draft: int, cid: int, key: int, text: int }

  // The sync of the review. `owner` is "bg" (its own thread) or "send" (the sync
  // that `send_now` runs while it holds the sync). Phases: idle, start, settle,
  // settleClear, create, createRec, opsPlan, ops, addRec, held.
  type Sync = {
    running: bool, owner: str, again: bool, phase: str,
    // What `sync_once` read: the plan, GitHub's pending review and its comments,
    // and ours (`gh_pending`).
    plan: Set[Item], seen: int, seenC: Set[Comment], ours: int,
    // The pending review that the ops go to, the ops left, an error so far, and
    // the comment that `add_one` made.
    pend: int, ops: List[Op], err: bool, add: Op,
  }

  // The send. Phases: idle, found, claim, syncing, afterSync, submit, rest,
  // record, clear. `via`: how it went out (pending, rest, found).
  type Send = { phase: str, plan: Set[Item], rid: int, via: str, ok: bool }

  type Faults = {
    // You change drafts while a send runs.
    touch: bool,
    // `add_comment` loses its answer; a crash after it and before the store write;
    // the delete of the comment of a draft deleted meanwhile fails.
    add: bool,
    // The REST send loses its answer, or a crash comes before its store write.
    rest: bool,
    // The REST send of a failed sync goes out after that sync recorded some
    // drafts of the plan as sent (`settle`).
    fallback: bool,
  }
  pure val CALM: Faults = { touch: false, add: false, rest: false, fallback: false }
  pure val ALL: Faults = { touch: true, add: true, rest: true, fallback: true }

  type State = {
    // The store.
    drafts: int -> Draft,
    nextDraft: int,
    gone: Set[int],
    pend: int,
    records: List[int],
    // GitHub.
    ghPend: int,
    ghComments: Set[Comment],
    subs: Set[Review],
    nextId: int,
    // Memory.
    sending: bool,
    send: Send,
    sync: Sync,
    // The window: the plan of the preview.
    saw: Set[Item],
    // Ghosts. Keys of drafts that you deleted. At each send by the app: what went
    // out was not the preview, held a draft you deleted, or held an old text.
    deletedKeys: Set[int],
    badSaw: bool,
    badDeleted: bool,
    badText: bool,
    // An import made a draft of yours that you deleted come back.
    resurrected: bool,
  }

  var s: State

  // The end of a GitHub call: done, done with the answer lost, or failed.
  pure val OUTS = Set("ok", "lost", "fail")

  pure val NOOP: Op = { kind: "", draft: 0, cid: 0, key: 0, text: 0 }
  pure val NOSYNC: Sync = {
    running: false, owner: "", again: false, phase: "idle",
    plan: Set(), seen: 0, seenC: Set(), ours: 0, pend: 0, ops: List(), err: false, add: NOOP,
  }
  pure val NOSEND: Send = { phase: "idle", plan: Set(), rid: 0, via: "", ok: false }

  action init = s' = {
    drafts: Map(1 -> { alive: true, key: 1, text: 0, gh: 0, sig: -1 },
                2 -> { alive: true, key: 2, text: 0, gh: 0, sig: -1 }),
    nextDraft: 3,
    gone: Set(),
    pend: 0,
    records: List(),
    ghPend: 0,
    ghComments: Set(),
    subs: Set(),
    nextId: 10,
    sending: false,
    send: NOSEND,
    sync: NOSYNC,
    saw: Set(),
    deletedKeys: Set(),
    badSaw: false,
    badDeleted: false,
    badText: false,
    resurrected: false,
  }

  // ---------- helpers ----------

  // `post::plan` with every draft on a line: the live drafts.
  pure def items(ds: int -> Draft): Set[Item] =
    ds.keys().filter(i => ds.get(i).alive).map(i => { id: i, key: ds.get(i).key, text: ds.get(i).text })
  pure def pairs(xs: Set[Item]): Set[(int, int)] = xs.map(i => (i.key, i.text))
  pure def cpairs(cs: Set[Comment]): Set[(int, int)] = cs.map(c => (c.key, c.text))
  pure def aliveKeys(ds: int -> Draft): Set[int] = items(ds).map(i => i.key)

  def setDraft(st: State, i: int, d: Draft): State = { ...st, drafts: st.drafts.set(i, d) }

  // `set_gh_pending(None)`: no pending review; every draft loses its comment id,
  // and `gh_gone` empties.
  def clearPending(st: State): State = { ...st,
    pend: 0,
    drafts: st.drafts.keys().mapBy(i => { ...st.drafts.get(i), gh: 0, sig: -1 }),
    gone: Set() }

  // `kick_sync`: a running sync runs once more; else a sync starts.
  def kick(st: State): State =
    if (st.sync.running) { ...st, sync: { ...st.sync, again: true } }
    else { ...st, sync: { ...NOSYNC, running: true, owner: "bg", phase: "start" } }

  // The end of `sync_once`. For a send, the send goes on and keeps the sync. Else
  // `sync_next`: one more run when a change came, or the sync ends.
  def finish(st: State, err: bool): State =
    if (st.sync.owner == "send")
      { ...st, sync: { ...st.sync, phase: "held", err: err }, send: { ...st.send, phase: "afterSync", ok: not(err) } }
    else if (st.sync.again)
      { ...st, sync: { ...NOSYNC, running: true, owner: "bg", phase: "start" } }
    else { ...st, sync: NOSYNC }

  // `release_sync`: the send gives the sync back. A change meanwhile starts one.
  def releaseSync(st: State): State =
    if (st.sync.again) { ...st, sync: { ...NOSYNC, running: true, owner: "bg", phase: "start" } }
    else { ...st, sync: NOSYNC }

  // A send that stops with an error: the sync goes back, `Sending` drops.
  def abort(st: State): State = { ...releaseSync(st), sending: false, send: NOSEND }

  // The part of `sync_once` after the check of ours: take over the pending review
  // that GitHub has, or make one when the plan has comments.
  def others(st: State): State =
    if (st.sync.seen != 0)
      { ...st, pend: st.sync.seen, sync: { ...st.sync, phase: "opsPlan", pend: st.sync.seen } }
    else if (st.sync.plan == Set()) finish(st, false)
    else { ...st, sync: { ...st.sync, phase: "create", seenC: Set() } }

  // `post::sync_ops`: the changes that make the pending review match the plan.
  // `cs` is the pending review as `sync_once` read it, `ds` and `gone` as the
  // store has them now.
  pure def opsOf(plan: Set[Item], ds: int -> Draft, cs: Set[Comment], gone: Set[int], n: int): List[Op] = {
    val r = range(1, n).foldl(
      { claimed: Set(), drops: List(), edits: List(), adds: List(), rest: List() },
      (acc, i) => if (not(ds.get(i).alive)) acc else {
        val d = ds.get(i)
        val g = if (d.gh != 0 and not(acc.claimed.contains(d.gh))) d.gh else 0
        val claimed = if (d.gh != 0) acc.claimed.union(Set(d.gh)) else acc.claimed
        val on = g != 0 and cs.exists(c => c.cid == g)
        val inPlan = plan.exists(x => x.id == i)
        val t = plan.fold(0, (a, x) => if (x.id == i) x.text else a)
        val body = cs.fold(0, (a, c) => if (c.cid == g) c.text else a)
        val acc2 = { ...acc, claimed: claimed }
        if (inPlan and on) {
          if (body == t) {
            if (d.sig != t) { ...acc2, edits: acc2.edits.append({ kind: "Pull", draft: i, cid: g, key: d.key, text: t }) }
            else acc2
          } else if (d.sig == t) { ...acc2, edits: acc2.edits.append({ kind: "Pull", draft: i, cid: g, key: d.key, text: body }) }
          else { ...acc2, edits: acc2.edits.append({ kind: "Edit", draft: i, cid: g, key: d.key, text: t }) }
        } else if (inPlan) { ...acc2, adds: acc2.adds.append({ kind: "Add", draft: i, cid: 0, key: d.key, text: t }) }
        else if (on) { ...acc2, drops: acc2.drops.append({ kind: "Drop", draft: i, cid: g, key: d.key, text: 0 }) }
        else if (d.gh != 0) { ...acc2, rest: acc2.rest.append({ kind: "Forget", draft: i, cid: 0, key: d.key, text: 0 }) }
        else acc2
      })
    // Comments that no draft has: deleted drafts (drop) or comments from the
    // website (import).
    val r2 = cs.fold(r, (acc, c) =>
      if (acc.claimed.contains(c.cid)) acc
      else if (gone.contains(c.cid)) { ...acc, drops: acc.drops.append({ kind: "Drop", draft: 0, cid: c.cid, key: c.key, text: 0 }) }
      else { ...acc, rest: acc.rest.append({ kind: "Import", draft: 0, cid: c.cid, key: c.key, text: c.text }) })
    val r3 = gone.fold(r2, (acc, g) =>
      if (cs.exists(c => c.cid == g)) acc
      else { ...acc, rest: acc.rest.append({ kind: "Unmark", draft: 0, cid: g, key: 0, text: 0 }) })
    r3.drops.concat(r3.edits).concat(r3.adds).concat(r3.rest)
  }

  // The window of a send where the risky touches are: from the click on.
  def inSend(st: State): bool = st.send.phase != "idle"

  // ---------- the sync (hub_sync.rs) ----------

  // `sync_once`, the reads: the plan, GitHub's pending review, ours. Ours on
  // GitHub: go on with it. Ours not on GitHub: `settle`. None: `others`.
  action SyncRead: bool = all {
    s.sync.phase == "start",
    val sy = { ...s.sync, plan: items(s.drafts), seen: s.ghPend, seenC: s.ghComments, ours: s.pend }
    val st = { ...s, sync: sy }
    s' = if (s.ghPend != 0 and s.ghPend == s.pend) { ...st, sync: { ...sy, phase: "opsPlan", pend: s.ghPend } }
      else if (s.pend != 0) { ...st, sync: { ...sy, phase: "settle" } }
      else others(st),
  }

  // `settle`, `gh.fate` and `record_posted`: ours went out on the website (record
  // it; the drafts with a comment go), or it was deleted (the drafts stay).
  action SyncSettle: bool = all {
    s.sync.phase == "settle",
    val old = s.sync.ours
    val sent = s.subs.exists(r => r.rid == old)
    if (s.ghPend == old) s' = finish(s, true)
    else if (sent) s' = { ...s,
      drafts: s.drafts.keys().mapBy(i => if (s.drafts.get(i).gh != 0) { ...s.drafts.get(i), alive: false } else s.drafts.get(i)),
      records: s.records.append(old),
      sync: { ...s.sync, phase: "settleClear" } }
    else s' = { ...s, sync: { ...s.sync, phase: "settleClear" } },
  }

  // `settle`, the end: `set_gh_pending(None)`, then `others`.
  action SyncSettleClear: bool = all {
    s.sync.phase == "settleClear",
    s' = others(clearPending(s)),
  }

  // `gh.create_pending`. GitHub keeps one pending review for each user and PR.
  // Its answer can get lost: then the next sync takes the review over.
  action SyncCreate(out: str): bool = all {
    s.sync.phase == "create",
    if (out == "fail" or s.ghPend != 0) s' = finish(s, true)
    else if (out == "lost") s' = finish({ ...s, ghPend: s.nextId, ghComments: Set(), nextId: s.nextId + 1 }, true)
    else s' = { ...s, ghPend: s.nextId, ghComments: Set(), nextId: s.nextId + 1,
      sync: { ...s.sync, phase: "createRec", pend: s.nextId } },
  }
  // `set_gh_pending(Some)`.
  action SyncCreateRec: bool = all {
    s.sync.phase == "createRec",
    s' = { ...s, pend: s.sync.pend, sync: { ...s.sync, phase: "opsPlan" } },
  }

  // `post::sync_ops` on the fresh `draft_sync` and `gh_gone`.
  action SyncPlanOps: bool = all {
    s.sync.phase == "opsPlan",
    s' = { ...s, sync: { ...s.sync, phase: "ops",
      ops: opsOf(s.sync.plan, s.drafts, s.sync.seenC, s.gone, s.nextDraft) } },
  }

  // The last op ran: `sync_once` returns the first error, or ok.
  action SyncEnd: bool = all {
    s.sync.phase == "ops", s.sync.ops.length() == 0,
    s' = finish(s, s.sync.err),
  }

  def nextOp(st: State, err: bool): State =
    { ...st, sync: { ...st.sync, ops: st.sync.ops.tail(), err: st.sync.err or err } }
  def hasC(st: State, cid: int): bool = st.ghComments.exists(c => c.cid == cid)

  // `run_op`, one op. GitHub calls can fail.
  action syncOp(f: Faults, out: str): bool = all {
    s.sync.phase == "ops", s.sync.ops.length() > 0,
    val op = s.sync.ops.head()
    val live = s.ghPend == s.sync.pend
    if (op.kind == "Add") {
      // `add_one`: `gh.add_comment`, then the store write in `AddRec`.
      val c = { cid: s.nextId, key: op.key, text: op.text }
      val made = { ...s, ghComments: s.ghComments.union(Set(c)), nextId: s.nextId + 1 }
      if (not(live) or out == "fail") s' = nextOp(s, true)
      else if (out == "lost") all { f.add, s' = nextOp(made, true) }
      else s' = { ...made, sync: { ...s.sync, phase: "addRec", add: { ...op, cid: s.nextId }, ops: s.sync.ops.tail() } }
    } else if (op.kind == "Edit") {
      if (not(hasC(s, op.cid)) or out != "ok") s' = nextOp(s, true)
      else s' = nextOp({ ...setDraft(s, op.draft, { ...s.drafts.get(op.draft), gh: op.cid, sig: op.text }),
        ghComments: s.ghComments.map(c => if (c.cid == op.cid) { ...c, text: op.text } else c) }, false)
    } else if (op.kind == "Pull") {
      s' = nextOp(setDraft(s, op.draft, { ...s.drafts.get(op.draft), text: op.text, sig: op.text }), false)
    } else if (op.kind == "Drop") {
      // A deleted node is no error (`graphql` gives `None` for NOT_FOUND).
      if (out != "ok") s' = nextOp(s, true)
      else {
        val st = { ...s, ghComments: s.ghComments.filter(c => c.cid != op.cid) }
        s' = nextOp(if (op.draft != 0) setDraft(st, op.draft, { ...s.drafts.get(op.draft), gh: 0, sig: -1 })
          else { ...st, gone: s.gone.exclude(Set(op.cid)) }, false)
      }
    } else if (op.kind == "Forget") {
      s' = nextOp(setDraft(s, op.draft, { ...s.drafts.get(op.draft), gh: 0, sig: -1 }), false)
    } else if (op.kind == "Unmark") {
      s' = nextOp({ ...s, gone: s.gone.exclude(Set(op.cid)) }, false)
    } else {
      // Import: the comment becomes a draft, with the comment's id.
      val back = s.deletedKeys.contains(op.key) and not(aliveKeys(s.drafts).contains(op.key))
      s' = nextOp({ ...s,
        drafts: s.drafts.put(s.nextDraft, { alive: true, key: op.key, text: op.text, gh: op.cid, sig: op.text }),
        nextDraft: s.nextDraft + 1,
        resurrected: s.resurrected or back }, false)
    },
  }

  // `add_one`, the end: the store takes the comment id. A draft deleted meanwhile
  // takes its comment with it; that delete can fail.
  action addRec(f: Faults, ok: bool): bool = all {
    s.sync.phase == "addRec",
    val a = s.sync.add
    val d = s.drafts.get(a.draft)
    val back = { ...s.sync, phase: "ops" }
    if (d.alive) s' = { ...setDraft(s, a.draft, { ...d, gh: a.cid, sig: a.text }), sync: back }
    else {
      if (ok) s' = { ...s, ghComments: s.ghComments.filter(c => c.cid != a.cid), sync: back }
      else all { f.add, s' = { ...s, sync: { ...back, err: true } } }
    },
  }

  // ---------- the send (hub_review.rs) ----------

  // The preview: `review_post_preview` builds the plan; the window keeps it.
  action Preview: bool = all {
    s.send.phase == "idle",
    s' = { ...s, saw: items(s.drafts) },
  }

  // `review_post`: `Sending::take`, then the plan again. A plan that differs
  // from the preview (the token) sends nothing. A send with no comment on a line
  // is not in the model: `already_sent` can then match an older review with the
  // same summary, as SPEC 11.8 says.
  action Click: bool = all {
    not(s.sending), s.send.phase == "idle",
    items(s.drafts) == s.saw, s.saw != Set(),
    s' = { ...s, sending: true, send: { ...NOSEND, phase: "found", plan: s.saw } },
  }

  // `already_sent`: a review of yours on GitHub with the same comments is this
  // send. Then it is recorded, not sent again.
  action Found: bool = all {
    s.send.phase == "found",
    val p = s.send.plan
    val hits = s.subs.filter(r => cpairs(r.comments) == pairs(p) and r.comments.size() == p.size())
    if (hits == Set()) s' = { ...s, send: { ...s.send, phase: "claim" } }
    else {
      nondet r = hits.oneOf()
      s' = { ...s, send: { ...s.send, phase: "record", rid: r.rid, via: "found" } }
    },
  }

  // `claim_sync`: waits for a running sync, then holds it and runs `sync_held`.
  action Claim: bool = all {
    s.send.phase == "claim", not(s.sync.running),
    s' = { ...s, sync: { ...NOSYNC, running: true, owner: "send", phase: "start" },
      send: { ...s.send, phase: "syncing" } },
  }
  // The wait ends after 120 s with an error.
  action ClaimTimeout: bool = all {
    s.send.phase == "claim", s.sync.running,
    s' = { ...s, sending: false, send: NOSEND },
  }

  // `send_now` after the sync. A failed sync with no pending review of ours sends
  // in one REST call; with one, nothing goes. Else the plan again (it must be the
  // preview), every comment of the plan on GitHub with its text, then the submit.
  action AfterSync: bool = all {
    s.send.phase == "afterSync",
    val p = s.send.plan
    if (not(s.send.ok))
      s' = if (s.pend != 0) abort(s) else { ...s, send: { ...s.send, phase: "rest" } }
    else if (items(s.drafts) != p) s' = abort(s)
    else if (not(p.forall(i => s.drafts.get(i.id).gh != 0 and s.drafts.get(i.id).sig == i.text))) s' = abort(s)
    else if (s.pend != 0) s' = { ...s, send: { ...s.send, phase: "submit" } }
    else s' = abort(s),
  }

  // The checks on what the app sends, at the moment GitHub takes it.
  def judged(st: State, cs: Set[Comment]): State = {
    val ak = aliveKeys(st.drafts)
    val its = items(st.drafts)
    { ...st,
      badSaw: st.badSaw or cpairs(cs) != pairs(st.send.plan) or cs.size() != st.send.plan.size(),
      badDeleted: st.badDeleted or cs.exists(c => st.deletedKeys.contains(c.key) and not(ak.contains(c.key))),
      badText: st.badText or cs.exists(c => ak.contains(c.key) and not(its.exists(i => i.key == c.key and i.text == c.text))) }
  }

  // `gh.submit` of the pending review, then `release_sync`.
  action Submit(out: str): bool = all {
    s.send.phase == "submit",
    if (s.ghPend != s.pend or out == "fail") s' = abort(s)
    else {
      val st = judged({ ...s,
        subs: s.subs.union(Set({ rid: s.pend, comments: s.ghComments, app: true })),
        ghPend: 0, ghComments: Set() }, s.ghComments)
      s' = if (out == "lost") abort(st)
        else { ...releaseSync(st), send: { ...s.send, phase: "record", rid: s.pend, via: "pending" } }
    },
  }

  // `gh.submit_rest`: one call with every comment, then `release_sync`.
  action rest(f: Faults, out: str): bool = all {
    s.send.phase == "rest",
    f.fallback or s.send.plan.forall(i => s.drafts.get(i.id).alive),
    if (out == "fail") s' = abort(s)
    else {
      val cs = s.send.plan.map(i => { cid: 0 - i.id, key: i.key, text: i.text })
      val st = judged({ ...s, subs: s.subs.union(Set({ rid: s.nextId, comments: cs, app: true })), nextId: s.nextId + 1 }, cs)
      if (out == "lost") all { f.rest, s' = abort(st) }
      else s' = { ...releaseSync(st), send: { ...s.send, phase: "record", rid: s.nextId, via: "rest" } }
    },
  }

  // `record_posted`: the posted row, and the drafts of the plan go.
  action Record: bool = all {
    s.send.phase == "record",
    val ids = s.send.plan.map(i => i.id)
    s' = { ...s,
      drafts: s.drafts.keys().mapBy(i => if (ids.contains(i)) { ...s.drafts.get(i), alive: false } else s.drafts.get(i)),
      records: s.records.append(s.send.rid),
      send: { ...s.send, phase: "clear" } },
  }
  // `set_gh_pending(None)`, and `Sending` drops.
  action Clear: bool = all {
    s.send.phase == "clear",
    s' = { ...clearPending(s), sending: false, send: NOSEND },
  }

  // ---------- you, the timer, the website, a crash ----------

  // `review_draft_edit` and the + form: one store write, then `kick_sync`.
  action userAdd(f: Faults): bool = all {
    f.touch or not(inSend(s)), s.nextDraft <= 4,
    s' = kick({ ...s, drafts: s.drafts.put(s.nextDraft, { alive: true, key: s.nextDraft, text: 0, gh: 0, sig: -1 }),
      nextDraft: s.nextDraft + 1 }),
  }
  action userEdit(f: Faults, i: int): bool = all {
    f.touch or not(inSend(s)), s.drafts.keys().contains(i), s.drafts.get(i).alive,
    s' = kick(setDraft(s, i, { ...s.drafts.get(i), text: 1 - s.drafts.get(i).text })),
  }
  // `delete_draft`: a draft with a comment leaves its id in `gh_gone`.
  action userDelete(f: Faults, i: int): bool = all {
    f.touch or not(inSend(s)), s.drafts.keys().contains(i), s.drafts.get(i).alive,
    val d = s.drafts.get(i)
    s' = kick({ ...setDraft(s, i, { ...d, alive: false }),
      gone: if (d.gh != 0) s.gone.union(Set(d.gh)) else s.gone,
      deletedKeys: s.deletedKeys.union(Set(d.key)) }),
  }

  // `sync_tick` and the start (`kick_sync_if_drafts`): a review with drafts or a
  // pending review syncs. The ticker skips a running sync.
  action tick(f: Faults): bool = all {
    f.touch or not(inSend(s)), not(s.sync.running),
    items(s.drafts) != Set() or s.pend != 0,
    s' = kick(s),
  }

  // On the website: you submit or delete the pending review.
  action WebSubmit: bool = all {
    s.ghPend != 0,
    s' = { ...s, subs: s.subs.union(Set({ rid: s.ghPend, comments: s.ghComments, app: false })), ghPend: 0, ghComments: Set() },
  }
  action WebDelete: bool = all { s.ghPend != 0, s' = { ...s, ghPend: 0, ghComments: Set() } }

  // The hub stops: memory goes; the store and GitHub stay.
  action crash(f: Faults): bool = all {
    f.add or s.sync.phase != "addRec",
    f.rest or not(s.send.via == "rest" and Set("record", "clear").contains(s.send.phase)),
    s' = { ...s, sending: false, send: NOSEND, sync: NOSYNC },
  }

  action stepWith(f: Faults): bool = {
    nondet i = s.drafts.keys().oneOf()
    nondet out = OUTS.oneOf()
    nondet ok = Set(true, false).oneOf()
    any {
      SyncRead, SyncSettle, SyncSettleClear, SyncCreate(out), SyncCreateRec, SyncPlanOps, SyncEnd,
      syncOp(f, out), addRec(f, ok),
      Preview, Click, Found, Claim, ClaimTimeout, AfterSync, Submit(out), rest(f, out), Record, Clear,
      userAdd(f), userEdit(f, i), userDelete(f, i), tick(f),
      WebSubmit, WebDelete, crash(f),
    }
  }
  action step = stepWith(ALL)
  action stepCalm = stepWith(CALM)
  action stepTouch = stepWith({ ...CALM, touch: true })
  action stepLostAdd = stepWith({ ...CALM, add: true })
  action stepLostRest = stepWith({ ...CALM, rest: true })
  action stepFallback = stepWith({ ...CALM, fallback: true })

  // ---------- properties ----------

  // A comment of yours is on GitHub at most once: in all sent reviews, each key
  // is in at most one comment. So no review goes out twice.
  val OnceOnGitHub = range(1, s.nextDraft).foldl(true, (ok, k) =>
    ok and s.subs.fold(0, (n, r) => n + r.comments.filter(c => c.key == k).size()) <= 1)

  // A sent comment is never also on your pending review: the pending review
  // would send it again.
  val NoSentInPending = s.ghComments.forall(c => not(s.subs.exists(r => r.comments.exists(x => x.key == c.key))))

  // What the app sends is the plan that you saw in the preview.
  val SentIsPreview = not(s.badSaw)

  // The app never sends a draft that you deleted, nor an old text of a draft.
  val NoDeletedSent = not(s.badDeleted)
  val NoOldText = not(s.badText)

  // A draft that you deleted never comes back by itself.
  val NoComeBack = not(s.resurrected)

  // Each sent review has at most one posted row.
  val OneRecord = s.records.indices().forall(a => s.records.indices().forall(b =>
    a < b implies s.records[a] != s.records[b]))

  val Always = and {
    OnceOnGitHub, NoSentInPending, SentIsPreview, NoDeletedSent, NoOldText, NoComeBack,
  }

  // Witnesses: the runs reach a send by the app, by the website, and a settle.
  val NoAppSend = not(s.subs.exists(r => r.app))
  val NoWebSend = not(s.subs.exists(r => not(r.app)))
  val NoFound = s.send.via != "found"
}
