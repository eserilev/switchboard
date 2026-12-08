// -*- mode: Bluespec; -*-
// The life cycle of lenses (SPEC 44.8): saves, deletes, source fetches, review
// runs that write lens notes, and the take that shows them. A run reads the lens
// versions and the source commit once, when it starts (`lens::picked` and the
// prompt, 44.3), and every note it writes names those. The store keeps each run's
// notes; the take shows the notes of the last run that ended.
//
// The flags of `stepWith` turn one rule off at a time; each such step must fail.
module lens {
  pure val LENSES = Set("prysm", "spec")
  pure val RUNS = Set(1, 2, 3)

  type Note = { by: int, lens: str, version: int, src: int }
  type Run = { state: str, vers: str -> int, src: int }

  var s: {
    version: str -> int,     // the version of each lens file; 0: never saved
    deleted: Set[str],
    src: int,                // the commit of the source clone, as a count
    runs: int -> Run,
    notes: Set[Note],        // every note in the store
    ever: Set[Note],         // every note ever written, to see one go
    shown: int,              // the run whose take shows; 0: none
    stale: bool,             // the take says "stale"
  }

  pure val IDLE = { state: "idle", vers: LENSES.mapBy(_ => 0), src: 0 }

  action init = s' = {
    version: LENSES.mapBy(_ => 0), deleted: Set(), src: 0,
    runs: RUNS.mapBy(_ => IDLE), notes: Set(), ever: Set(), shown: 0, stale: false,
  }

  def live(l: str): bool = s.version.get(l) > 0 and not(s.deleted.contains(l))

  // lens::save: one more version. `mark`: the take of a run that read this lens is stale.
  action Save(l: str, mark: bool): bool = all {
    s.version.get(l) < 3,
    val shownRead = s.shown > 0 and s.runs.get(s.shown).vers.get(l) > 0
    s' = { ...s, version: s.version.set(l, s.version.get(l) + 1), deleted: s.deleted.exclude(Set(l)),
      stale: s.stale or (mark and (shownRead or s.shown > 0)) },
  }
  // lens::remove: the file goes. `keep`: its notes stay in the store. `mark`: a
  // take that counted this lens is stale, since its verdict still counts it.
  action Delete(l: str, keep: bool, mark: bool): bool = all {
    live(l),
    val shownRead = s.shown > 0 and s.runs.get(s.shown).vers.get(l) > 0
    s' = { ...s, deleted: s.deleted.union(Set(l)), stale: s.stale or (mark and shownRead),
      notes: if (keep) s.notes else s.notes.filter(n => n.lens != l) },
  }
  // The fetch of a source clone before a run. `mark`: a shown take is stale.
  action Fetch(mark: bool): bool = all {
    s.src < 3,
    s' = { ...s, src: s.src + 1, stale: s.stale or (mark and s.shown > 0) },
  }
  // A review run starts: it reads the versions and the commit once.
  action Start(r: int): bool = all {
    s.runs.get(r).state == "idle",
    s' = { ...s, runs: s.runs.set(r, { state: "running",
      vers: LENSES.mapBy(l => if (live(l)) s.version.get(l) else 0), src: s.src }) },
  }
  // The run writes a note of lens `l`. `snap`: it names the versions it started
  // with; off, it reads the file and the clone again at the write.
  action Write(r: int, l: str, snap: bool): bool = all {
    val x = s.runs.get(r)
    all {
      x.state == "running", x.vers.get(l) > 0,
      val n = { by: r, lens: l,
        version: if (snap) x.vers.get(l) else s.version.get(l),
        src: if (snap) x.src else s.src }
      s' = { ...s, notes: s.notes.union(Set(n)), ever: s.ever.union(Set(n)) },
    }
  }
  // The run ends; its take shows. `fresh`: stale only when a lens or the
  // source changed since the run started.
  action Finish(r: int, fresh: bool): bool = all {
    s.runs.get(r).state == "running",
    val x = s.runs.get(r)
    val changed = LENSES.exists(l => x.vers.get(l) != (if (live(l)) s.version.get(l) else 0)) or x.src != s.src
    s' = { ...s, runs: s.runs.set(r, { ...x, state: "done" }), shown: r,
      stale: if (fresh) changed else false },
  }

  action stepWith(mark: bool, keep: bool, snap: bool, fresh: bool): bool = {
    nondet l = LENSES.oneOf()
    nondet r = RUNS.oneOf()
    any { Save(l, mark), Delete(l, keep, mark), Fetch(mark), Start(r), Write(r, l, snap), Finish(r, fresh) }
  }
  action step = stepWith(true, true, true, true)
  action stepNoMark = stepWith(false, true, true, true)
  action stepDropNotes = stepWith(true, false, true, true)
  action stepNoSnap = stepWith(true, true, false, true)
  action stepFinishClears = stepWith(true, true, true, false)

  // M1. Every note names the lens version and the source commit its run started with.
  val NoteMatchesRun = s.notes.forall(n => n.version == s.runs.get(n.by).vers.get(n.lens) and n.src == s.runs.get(n.by).src)
  // M2. A note is never changed or lost: an edit or a delete only hides it.
  val NotesStay = s.notes == s.ever
  // M3. One run never mixes two versions of one lens.
  val OneVersion = s.notes.forall(a => s.notes.forall(b => (a.by == b.by and a.lens == b.lens) implies (a.version == b.version and a.src == b.src)))
  // M4. A shown take whose lenses or source changed since its run says "stale".
  val StaleTrue = s.shown == 0 or {
    val x = s.runs.get(s.shown)
    val changed = LENSES.exists(l => x.vers.get(l) != (if (live(l)) s.version.get(l) else 0)) or x.src != s.src
    changed implies s.stale
  }
  val Always = and { NoteMatchesRun, NotesStay, OneVersion, StaleTrue }

  // Witnesses: each must fail, or the runs miss that path.
  val NoNote = s.notes.size() == 0
  val NoStaleTake = not(s.stale)
  val NoDeletedNote = s.notes.forall(n => not(s.deleted.contains(n.lens)))
}
