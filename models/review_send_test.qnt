// -*- mode: Bluespec; -*-
// Fixed traces of the send model (SPEC 26.2). The good traces end in a good
// state. The traces of the open findings (S1 to S5) end in a bad state: when
// one is fixed, its test fails. Then change the model, the test and SPEC 26.2.
// `scripts/check-models.sh` runs them.
module review_send_test {
  import review_send.* from "./review_send"

  // The sync of a send that makes the pending review and puts drafts 1 and 2 on it.
  action syncTwoUp = SyncRead
    .then(SyncCreate("ok"))
    .then(SyncCreateRec)
    .then(SyncPlanOps)
    .then(syncOp(CALM, "ok"))
    .then(addRec(CALM, true))
    .then(syncOp(CALM, "ok"))
    .then(addRec(CALM, true))
    .then(SyncEnd)

  // Up to the submit: preview, click, no such review on GitHub, the sync, the checks.
  action toSubmit = Preview
    .then(Click)
    .then(Found)
    .then(Claim)
    .then(syncTwoUp)
    .then(AfterSync)

  // The plain send: one review on GitHub, with the preview, recorded once.
  run sendTest =
    init.then(toSubmit)
      .expect(s.send.phase == "submit")
      .then(Submit("ok"))
      .then(Record)
      .then(Clear)
      .expect(and { Always, OneRecord, not(NoAppSend), s.subs.size() == 1, s.records == [10], s.ghPend == 0,
        items(s.drafts) == Set(), not(s.sending) })

  // A crash after GitHub took the review and before the store write. At the start
  // the sync finds the review sent (`settle`): it records it, and the drafts go.
  run crashAfterSubmitTest =
    init.then(toSubmit)
      .then(Submit("ok"))
      .then(crash(CALM))
      .expect(items(s.drafts).size() == 2)
      .then(tick(CALM))
      .then(SyncRead)
      .then(SyncSettle)
      .then(SyncSettleClear)
      .expect(and { Always, OneRecord, s.records == [10], items(s.drafts) == Set(), s.pend == 0 })

  // The same crash, and you click Submit again before the sync: `already_sent`
  // finds the review and records it. Nothing goes twice.
  run crashThenSendAgainTest =
    init.then(toSubmit)
      .then(Submit("lost"))
      .expect(not(s.sending))
      .then(Click)
      .then(Found)
      .expect(and { s.send.via == "found", not(NoFound) })
      .then(Record)
      .then(Clear)
      .expect(and { Always, OneRecord, s.subs.size() == 1, items(s.drafts) == Set() })

  // You send the pending review on the website. The next sync finds it sent
  // (`settle`), records it once, and the drafts in it go.
  run webSendTest =
    init.then(syncToFirstAdd)
      .then(syncOp(CALM, "ok"))
      .then(addRec(CALM, true))
      .then(syncOp(CALM, "ok"))
      .then(addRec(CALM, true))
      .then(SyncEnd)
      .then(WebSubmit)
      .expect(not(NoWebSend))
      .then(tick(CALM))
      .then(SyncRead)
      .then(SyncSettle)
      .then(SyncSettleClear)
      .expect(and { Always, OneRecord, s.records == [10], items(s.drafts) == Set(), s.pend == 0 })

  // A draft that changed after the preview: the send stops before GitHub.
  run changedAfterPreviewTest =
    init.then(Preview)
      .then(Click)
      .then(Found)
      .then(Claim)
      .then(userEdit(ALL, 1))
      .then(syncTwoUp)
      .then(AfterSync)
      .expect(and { Always, s.send.phase == "idle", s.subs == Set() })

  // A draft deleted during the send's sync: its comment goes from GitHub, and the
  // send stops.
  run deletedDuringSyncTest =
    init.then(Preview)
      .then(Click)
      .then(Found)
      .then(Claim)
      .then(SyncRead)
      .then(SyncCreate("ok"))
      .then(SyncCreateRec)
      .then(userDelete(ALL, 1))
      .then(SyncPlanOps)
      .then(syncOp(CALM, "ok"))
      .then(addRec(CALM, true))
      .then(SyncEnd)
      .then(AfterSync)
      .expect(and { Always, s.send.phase == "idle", s.subs == Set(),
        s.ghComments.forall(c => c.key == 2) })

  // S1. A delete after the send's last check: GitHub gets the comment anyway,
  // and the app shows it as deleted.
  run s1DeleteAfterCheckTest =
    init.then(toSubmit)
      .then(userDelete(ALL, 1))
      .then(Submit("ok"))
      .expect(and { SentIsPreview, not(NoDeletedSent) })

  // S1. An edit there: GitHub gets the old text, and the record then drops the
  // draft with your new text.
  run s1EditAfterCheckTest =
    init.then(toSubmit)
      .then(userEdit(ALL, 1))
      .then(Submit("ok"))
      .expect(and { SentIsPreview, not(NoOldText) })
      .then(Record)
      .expect(items(s.drafts) == Set())

  // The sync up to the Add of draft 1, outside a send.
  action syncToFirstAdd = tick(CALM)
    .then(SyncRead)
    .then(SyncCreate("ok"))
    .then(SyncCreateRec)
    .then(SyncPlanOps)

  // S2. `add_comment` adds the comment, but its answer is lost. The next sync
  // takes the comment for one from the website: it becomes a new draft, and draft
  // 1 goes up again. The send then has the comment twice.
  run s2LostAddTest =
    init.then(syncToFirstAdd)
      .then(syncOp(ALL, "lost"))
      .then(syncOp(CALM, "ok"))
      .then(addRec(CALM, true))
      .then(SyncEnd)
      .then(tick(CALM))
      .then(SyncRead)
      .then(SyncPlanOps)
      .then(syncOp(CALM, "ok"))
      .then(addRec(CALM, true))
      .then(syncOp(CALM, "ok"))
      .then(SyncEnd)
      .expect(and { Always, items(s.drafts).size() == 3 })
      .then(Preview)
      .then(Click)
      .then(Found)
      .then(Claim)
      .then(SyncRead)
      .then(SyncPlanOps)
      .then(SyncEnd)
      .then(AfterSync)
      .then(Submit("ok"))
      .expect(and { SentIsPreview, not(OnceOnGitHub) })

  // S2. You delete a draft while its comment goes up, and the delete of that
  // comment fails. The next sync makes the comment a draft again.
  run s2DeleteDuringAddTest =
    init.then(syncToFirstAdd)
      .then(syncOp(CALM, "ok"))
      .then(userDelete(ALL, 1))
      .then(addRec(ALL, false))
      .then(syncOp(CALM, "ok"))
      .then(addRec(CALM, true))
      .then(SyncEnd)
      .then(SyncRead)
      .then(SyncPlanOps)
      .then(syncOp(CALM, "ok"))
      .then(SyncEnd)
      .expect(not(NoComeBack))

  // S3. The sync of the send fails before the app has a pending review, so the
  // send goes in one REST call. Its answer is lost. The drafts stay, and the next
  // sync puts them on a new pending review. A send of the same drafts then finds
  // the REST review and records it, but the pending review stays on GitHub. The
  // next sync takes it over, its comments become drafts, and they go out again.
  run s3LostRestTest =
    init.then(Preview)
      .then(Click)
      .then(Found)
      .then(Claim)
      .then(SyncRead)
      .then(SyncCreate("fail"))
      .then(AfterSync)
      .expect(s.send.phase == "rest")
      .then(rest(ALL, "lost"))
      .then(tick(CALM))
      .then(SyncRead)
      .then(SyncCreate("ok"))
      .then(SyncCreateRec)
      .then(SyncPlanOps)
      .then(syncOp(CALM, "ok"))
      .then(addRec(CALM, true))
      .then(syncOp(CALM, "ok"))
      .then(addRec(CALM, true))
      .then(SyncEnd)
      .expect(and { OnceOnGitHub, not(NoSentInPending) })
      .then(Preview)
      .then(Click)
      .then(Found)
      .expect(s.send.via == "found")
      .then(Record)
      .then(Clear)
      .expect(and { s.ghPend != 0, s.pend == 0, items(s.drafts) == Set() })
      .then(userAdd(CALM))
      .then(SyncRead)
      .then(SyncPlanOps)
      .then(syncOp(CALM, "ok"))
      .then(addRec(CALM, true))
      .then(syncOp(CALM, "ok"))
      .then(syncOp(CALM, "ok"))
      .then(SyncEnd)
      .expect(items(s.drafts).size() == 3)
      .then(Preview)
      .then(Click)
      .then(Found)
      .then(Claim)
      .then(SyncRead)
      .then(SyncPlanOps)
      .then(SyncEnd)
      .then(AfterSync)
      .then(Submit("ok"))
      .expect(and { SentIsPreview, NoDeletedSent, not(OnceOnGitHub) })

  // S5. Draft 1 is on the pending review, and the Add of draft 2 failed. You send
  // that pending review on the website. Then Submit review in the app: the plan
  // has drafts 1 and 2, and no sent review has both. The sync of the send finds
  // the pending review sent and records draft 1 (`settle`); then `create_pending`
  // fails. With no pending review, the send goes in one REST call with the plan
  // from before the sync: draft 1 goes to GitHub a second time.
  run s5FallbackAfterSettleTest =
    init.then(syncToFirstAdd)
      .then(syncOp(CALM, "ok"))
      .then(addRec(CALM, true))
      .then(syncOp(CALM, "fail"))
      .then(SyncEnd)
      .then(WebSubmit)
      .then(Preview)
      .then(Click)
      .then(Found)
      .expect(s.send.phase == "claim")
      .then(Claim)
      .then(SyncRead)
      .then(SyncSettle)
      .then(SyncSettleClear)
      .then(SyncCreate("fail"))
      .then(AfterSync)
      .expect(and { s.send.phase == "rest", not(s.drafts.get(1).alive) })
      .then(rest(ALL, "ok"))
      .expect(and { SentIsPreview, not(OnceOnGitHub) })

  // S4. A crash between `record_posted` and `set_gh_pending(None)`: the sync at
  // the start finds the review sent and records it once more.
  run s4CrashInRecordTest =
    init.then(toSubmit)
      .then(Submit("ok"))
      .then(Record)
      .then(crash(CALM))
      .then(tick(CALM))
      .expect(s.sync.phase == "start")
      .then(userAdd(CALM))
      .then(SyncRead)
      .then(SyncSettle)
      .expect(and { Always, not(OneRecord) })

  // S4. `already_sent` does not hold the sync. A sync that started before it
  // records the same review.
  run s4FoundRacesSyncTest =
    init.then(toSubmit)
      .then(Submit("lost"))
      .then(tick(CALM))
      .then(SyncRead)
      .then(Click)
      .then(Found)
      .then(Record)
      .then(SyncSettle)
      .expect(and { Always, not(OneRecord) })

  // S4. `send_now` gives the sync back before `review_post` records the review.
  // A change during the send makes a sync start then, and it records it too.
  run s4ReleaseBeforeRecordTest =
    init.then(Preview)
      .then(Click)
      .then(Found)
      .then(Claim)
      .then(userEdit(ALL, 1))
      .then(userEdit(ALL, 1))
      .expect(s.sync.again)
      .then(syncTwoUp)
      .then(AfterSync)
      .then(Submit("ok"))
      .expect(s.sync.owner == "bg")
      .then(SyncRead)
      .then(Record)
      .then(Clear)
      .then(SyncSettle)
      .expect(and { Always, not(OneRecord) })
}
