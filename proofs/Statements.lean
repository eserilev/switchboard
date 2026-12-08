import GuideCheck
import OutQ
import GitArgCheck
import DiffParse
import DraftMove
import LensCheck

/-!
# The theorems, stated

Each `def` below is a statement that a person approved. The proofs live in other
files. A `check_` theorem at the end checks each proof against its statement, so a
proof cannot quietly prove something weaker: if a theorem changes, this file fails.

`f x ⦃ r => P r ⦄` means: `f x` returns without a panic, and its result `r` has
property `P`. So the first statement also says "`check` never panics".

The definitions it uses are in `GuideCheck/Spec.lean`:
- `Accept`: every file rebuilds and is covered, and every span is real and tight.
- `FileGood`: the masks have the right lengths; the old lines that the diff does
  not remove are exactly the new lines that it does not add; every removed and
  added line is in a span of the same file and side.
- `SpanGood`: the span names a file, has `1 ≤ from ≤ to ≤` the line count, holds a
  changed line, and every line of it is at most `pad` lines from a changed line.

G5 to G10 are about the diff rows that the review window draws. `number_rows` gives
every row of a file with its line numbers and no text; the window gets the text
with the number. `cut_rows` keeps the rows near a change. They use:
- `Rebuilds`: the first three parts of `FileGood`. `Accept` gives it for every file.
- `RowGood`: the numbers of a row name real lines of the right kind (see `RowNames`).
- `showsOld`, `showsNew`: the row shows an old (new) line: removed (added) or on both sides.
- `CutGood`: what a correct cut is.
S1 to S5 are about `step_cut`: the rows that one guide step shows of a file, and the
change rows that it does not show. They use `Shows` (a row shows a line of a step range)
and `HeadersGood` (the headers of a cut are right).
The bound on the line counts is always true in practice: a `Vec<u8>` takes 24 bytes,
so a line list has fewer than `Usize.max / 24` lines.

A1 to A8 are about `git-argcheck`, the check of the `git` tool of the guide agent. The
definitions are in `GitArgCheck/Spec.lean`, written from the option lists, not from the
Rust tables:
- `subs`, the option lists (`diffFlags`, …), `flags sub` and `values sub`.
- `pre sub`: `--no-ext-diff --no-textconv` for `diff`, `log` and `show`, `--no-textconv`
  for `blame`, nothing else.
- `Allowed sub a`: `--`, an option from the lists, `--name=value` for a name from the
  lists, `-<count>` for `log`, a glued short option (`Glued`), or not an option at all.
- `PathSafe a`: no leading `/` or `~`, and no piece between two `/` is `..`.
- `Good sub a`: not empty, no NUL or newline byte, `Allowed`, and `PathSafe` when it is
  not an option. `CallOk`: the subcommand is in `subs` and every arg is `Good`.
- `denied`: option names that read or write files or run programs.
- `norm`: the lexical normal form of a path (split at `/`, drop empty and `.` pieces,
  `..` drops the piece before it).
The bound `args + 2 ≤ Usize.max` is always true in practice for the same reason as above.
-/

open Aeneas Aeneas.Std guide_check GuideCheck.Spec

namespace Statements

/-- **G1.** `check` never panics, and it returns `true` exactly when the guide is accepted. -/
def G1_check_decides_accept : Prop :=
  ∀ (files : Slice FileDiff) (spans : Slice Span) (pad : Usize),
    check files spans pad ⦃ r => (r = true ↔ Accept files.val spans.val pad.val) ⦄

/-- **G2.** In an accepted guide, every added and every removed line is in a span. -/
def G2_every_change_is_covered : Prop :=
  ∀ (files : List FileDiff) (spans : List Span) (pad f : Nat) (d : FileDiff),
    Accept files spans pad → files[f]? = some d →
    (∀ k, d.removed.val[k]? = some true → Covered spans f true (k + 1)) ∧
    (∀ k, d.added.val[k]? = some true → Covered spans f false (k + 1))

/-- **G3.** In an accepted guide, the diff hides nothing: the lines it does not mark are
the same in the old and the new file, in the same order. -/
def G3_unmarked_lines_are_unchanged : Prop :=
  ∀ (files : List FileDiff) (spans : List Span) (pad f : Nat) (d : FileDiff),
    Accept files spans pad → files[f]? = some d →
    keep (lines d.old) d.removed.val = keep (lines d.new) d.added.val

/-- **G4.** In an accepted guide, a file where the diff marks no line did not change. -/
def G4_unmarked_file_is_unchanged : Prop :=
  ∀ (files : List FileDiff) (spans : List Span) (pad f : Nat) (d : FileDiff),
    Accept files spans pad → files[f]? = some d →
    (∀ k : Nat, d.removed.val[k]? ≠ some true) → (∀ k : Nat, d.added.val[k]? ≠ some true) →
    lines d.old = lines d.new

/-- **G5.** On a file that rebuilds, every row names the right lines: an old number `n`
is a line `1 ≤ n ≤` the old line count, removed for a removed row and not removed for a
row on both sides; the same for new numbers. A row on both sides pairs two equal lines. -/
def G5_rows_name_their_lines : Prop :=
  ∀ (d : FileDiff), Rebuilds d → d.removed.val.length + d.added.val.length ≤ Usize.max →
    number_rows (alloc.vec.Vec.deref d.removed) (alloc.vec.Vec.deref d.added) ⦃ rows =>
      ∀ r ∈ rows.val, RowGood d r ⦄

/-- **G6.** On a file that rebuilds, the text of the removed and both-sides rows, in order,
is exactly the old file, and the text of the added and both-sides rows is exactly the new file. -/
def G6_rows_rebuild_both_files : Prop :=
  ∀ (d : FileDiff), Rebuilds d → d.removed.val.length + d.added.val.length ≤ Usize.max →
    number_rows (alloc.vec.Vec.deref d.removed) (alloc.vec.Vec.deref d.added) ⦃ rows =>
      (rows.val.filter showsOld).map (oldText d) = lines d.old ∧
      (rows.val.filter showsNew).map (newText d) = lines d.new ⦄

/-- **G7.** On a file that rebuilds, each line comes once: on each side the numbers of the
rows go 1, 2, …, line count, with no gap and no repeat. -/
def G7_each_line_once : Prop :=
  ∀ (d : FileDiff), Rebuilds d → d.removed.val.length + d.added.val.length ≤ Usize.max →
    number_rows (alloc.vec.Vec.deref d.removed) (alloc.vec.Vec.deref d.added) ⦃ rows =>
      (rows.val.filter showsOld).map (·.old.val) = List.range' 1 d.old.val.length ∧
      (rows.val.filter showsNew).map (·.new.val) = List.range' 1 d.new.val.length ⦄

/-- **G8.** The cut of the rows of a file that rebuilds is correct (`CutGood`): it keeps every
removed and added row, keeps only rows near one, changes no row, keeps the order, and marks
every gap with a header. A header carries the numbers of the next kept row; on a side where
that row has no line, it carries the number of the next line of that side. -/
def G8_the_cut : Prop :=
  ∀ (d : FileDiff) (ctx : Usize), Rebuilds d →
    2 * (d.removed.val.length + d.added.val.length) ≤ Usize.max →
    number_rows (alloc.vec.Vec.deref d.removed) (alloc.vec.Vec.deref d.added) ⦃ rows =>
      cut_rows (alloc.vec.Vec.deref rows) ctx ⦃ out =>
        CutGood rows.val ctx.val out.val ∧
        (∀ h q, (h, q) ∈ out.val.zip out.val.tail → isHeader h = true →
          (showsOld q = true → h.old = q.old) ∧ (showsNew q = true → h.new = q.new)) ⦄ ⦄

/-- **G9.** The row functions never panic, on any input within the size bound. Even on a
file that does not rebuild, the rows are at most one per line. The cut is correct on any
rows with no header. -/
def G9_rows_never_panic : Prop :=
  (∀ (removed added : Slice Bool), removed.val.length + added.val.length ≤ Usize.max →
    number_rows removed added ⦃ rows => rows.val.length ≤ removed.val.length + added.val.length ⦄) ∧
  (∀ (rows : Slice Row) (ctx : Usize), 2 * rows.val.length ≤ Usize.max →
    (∀ r ∈ rows.val, isHeader r = false) →
    cut_rows rows ctx ⦃ out => CutGood rows.val ctx.val out.val ⦄)

/-- **G10.** On a file that rebuilds, the kind of every row, and so its color in the window,
follows from the masks. A row is removed exactly when it shows an old line that the diff
removes. It is added exactly when it shows a new line that the diff adds. It is a context
row exactly when it shows an old line that the diff does not remove and a new line that
the diff does not add. -/
def G10_kind_follows_the_masks : Prop :=
  ∀ (d : FileDiff), Rebuilds d → d.removed.val.length + d.added.val.length ≤ Usize.max →
    number_rows (alloc.vec.Vec.deref d.removed) (alloc.vec.Vec.deref d.added) ⦃ rows =>
      ∀ r ∈ rows.val,
        (r.kind = .Removed ↔ (r.old.val ≠ 0 ∧ d.removed.val[r.old.val - 1]? = some true)) ∧
        (r.kind = .Added ↔ (r.new.val ≠ 0 ∧ d.added.val[r.new.val - 1]? = some true)) ∧
        (r.kind = .Same ↔ (r.old.val ≠ 0 ∧ d.removed.val[r.old.val - 1]? = some false ∧
          r.new.val ≠ 0 ∧ d.added.val[r.new.val - 1]? = some false)) ⦄

/-- **S1.** A step shows all of its own changes: every removed or added row that shows a
line of one of the step's ranges is in the step's rows. -/
def S1_step_shows_its_changes : Prop :=
  ∀ (d : FileDiff) (ranges : Slice StepRange) (ctx : Usize), Rebuilds d →
    2 * (d.removed.val.length + d.added.val.length) ≤ Usize.max →
    number_rows (alloc.vec.Vec.deref d.removed) (alloc.vec.Vec.deref d.added) ⦃ rows =>
      step_cut (alloc.vec.Vec.deref rows) ranges ctx ⦃ res =>
        ∀ r ∈ rows.val, isChange r = true → (∃ g ∈ ranges.val, Shows g r) → r ∈ res.1.val ⦄ ⦄

/-- **S2.** Without its headers, a step's rows are the full rows of the file with some rows
left out: the same rows, with the same numbers and kinds, in the same order. So G5, G7 and
G10 hold for them. Every row is at most `ctx` rows from a removed or added row. -/
def S2_step_rows_are_file_rows : Prop :=
  ∀ (d : FileDiff) (ranges : Slice StepRange) (ctx : Usize), Rebuilds d →
    2 * (d.removed.val.length + d.added.val.length) ≤ Usize.max →
    number_rows (alloc.vec.Vec.deref d.removed) (alloc.vec.Vec.deref d.added) ⦃ rows =>
      step_cut (alloc.vec.Vec.deref rows) ranges ctx ⦃ res =>
        (res.1.val.filter (fun r => !isHeader r)).Sublist rows.val ∧
        (∀ r ∈ res.1.val, isHeader r = false → ∃ k, rows.val[k]? = some r ∧ NearChange rows.val ctx.val k) ⦄ ⦄

/-- **S3.** The headers of a step's rows are right (`HeadersGood`): a header marks every gap,
and it carries the numbers of the next row, counted from the start of the file. When that
row shows an old (new) line, the header carries exactly its number. -/
def S3_step_headers : Prop :=
  ∀ (d : FileDiff) (ranges : Slice StepRange) (ctx : Usize), Rebuilds d →
    2 * (d.removed.val.length + d.added.val.length) ≤ Usize.max →
    number_rows (alloc.vec.Vec.deref d.removed) (alloc.vec.Vec.deref d.added) ⦃ rows =>
      step_cut (alloc.vec.Vec.deref rows) ranges ctx ⦃ res =>
        HeadersGood rows.val res.1.val ∧
        (∀ h q, (h, q) ∈ res.1.val.zip res.1.val.tail → isHeader h = true →
          (showsOld q = true → h.old = q.old) ∧ (showsNew q = true → h.new = q.new)) ⦄ ⦄

/-- **S4.** The hidden list is exactly the change rows of the file that the step does not
show, in file order. So the shown and the hidden change rows together are every change. -/
def S4_hidden_changes : Prop :=
  ∀ (d : FileDiff) (ranges : Slice StepRange) (ctx : Usize), Rebuilds d →
    2 * (d.removed.val.length + d.added.val.length) ≤ Usize.max →
    number_rows (alloc.vec.Vec.deref d.removed) (alloc.vec.Vec.deref d.added) ⦃ rows =>
      step_cut (alloc.vec.Vec.deref rows) ranges ctx ⦃ res =>
        res.2.val.Sublist rows.val ∧
        (∀ r, r ∈ res.2.val ↔ (r ∈ rows.val ∧ isChange r = true ∧ r ∉ res.1.val)) ∧
        (∀ r ∈ rows.val, isChange r = true → r ∈ res.1.val ∨ r ∈ res.2.val) ⦄ ⦄

/-- **S5.** `step_cut` never panics, on any rows with no header within the size bound and
any ranges. Its rows are rows of the input, with right headers, and its hidden rows are
rows of the input. -/
def S5_step_cut_never_panics : Prop :=
  ∀ (rows : Slice Row) (ranges : Slice StepRange) (ctx : Usize),
    2 * rows.val.length ≤ Usize.max → (∀ r ∈ rows.val, isHeader r = false) →
    step_cut rows ranges ctx ⦃ res =>
      (res.1.val.filter (fun r => !isHeader r)).Sublist rows.val ∧
      HeadersGood rows.val res.1.val ∧ res.2.val.Sublist rows.val ⦄

/-! ## The output queue of a remote window (SPEC 29)

`push q key data` adds the bytes of pane `key`. `idx q key` is the place of that pane in
the list, and `cur q key` is the pane before the push (a new pane is live and empty).
The bound on the pane count is always true in practice: a pane takes 32 bytes, so a list
has fewer than `Usize.max` panes.
-/

/-- **Q1.** A push never panics, and it never makes a live pane hold more than `budget` bytes. -/
def Q1_push_keeps_the_budget : Prop :=
  ∀ (q : outq.Queue) (key : U32) (data : Slice U8), q.panes.val.length < Usize.max →
    outq.push q key data ⦃ q' => ∀ p', q'.panes.val[OutQ.Queue.idx q key]? = some p' →
      p'.state = outq.LIVE → p'.bytes.val.length ≤ q.budget.val ⦄

/-- **Q2.** A live pane holds its bytes in the order of the pushes: after a push, its bytes
are the old bytes and then the new ones. -/
def Q2_push_keeps_the_order : Prop :=
  ∀ (q : outq.Queue) (key : U32) (data : Slice U8), q.panes.val.length < Usize.max →
    outq.push q key data ⦃ q' => ∀ p', q'.panes.val[OutQ.Queue.idx q key]? = some p' →
      p'.state = outq.LIVE → p'.bytes.val = (OutQ.Queue.cur q key).bytes.val ++ data.val ⦄

/-- **Q3.** A push drops only when the bytes do not fit: when they fit, the pane stays live. -/
def Q3_drop_only_when_full : Prop :=
  ∀ (q : outq.Queue) (key : U32) (data : Slice U8), q.panes.val.length < Usize.max →
    (OutQ.Queue.cur q key).state = outq.LIVE →
    (OutQ.Queue.cur q key).bytes.val.length + data.val.length ≤ q.budget.val →
    outq.push q key data ⦃ q' => ∃ p', q'.panes.val[OutQ.Queue.idx q key]? = some p' ∧ p'.state = outq.LIVE ⦄

/-- **Q4.** No gap: a pane that waits for a fresh screen takes no bytes. A push changes nothing. -/
def Q4_no_bytes_before_the_screen : Prop :=
  ∀ (q : outq.Queue) (key : U32) (data : Slice U8), q.panes.val.length < Usize.max →
    (OutQ.Queue.cur q key).state ≠ outq.LIVE →
    outq.push q key data ⦃ q' => q'.panes.val = q.panes.val ⦄

/-- **Q5.** A push changes no other pane, and not the budget. -/
def Q5_push_touches_one_pane : Prop :=
  ∀ (q : outq.Queue) (key : U32) (data : Slice U8), q.panes.val.length < Usize.max →
    outq.push q key data ⦃ q' => q'.budget = q.budget ∧
      ∀ j, j ≠ OutQ.Queue.idx q key → q'.panes.val[j]? = q.panes.val[j]? ⦄

/-- **Q6.** The fresh screen goes first: a pane that waits gets exactly the screen as its
bytes, and is live again. A pane that does not wait does not change. -/
def Q6_the_screen_goes_first : Prop :=
  ∀ (q : outq.Queue) (key : U32) (screen : alloc.vec.Vec U8),
    outq.fill q key screen ⦃ q' => q'.budget = q.budget ∧
      q'.panes.val = (if OutQ.Queue.idx q key < q.panes.val.length ∧ (OutQ.Queue.cur q key).state = outq.RESYNC
        then q.panes.val.set (OutQ.Queue.idx q key) { key, state := outq.LIVE, bytes := screen }
        else q.panes.val) ⦄

/-- **Q7.** `take` gives the writer the waiting bytes of a pane and leaves it empty, with
its state. -/
def Q7_take_gives_all_bytes : Prop :=
  ∀ (q : outq.Queue) (i : Usize) (h : i.val < q.panes.val.length),
    outq.take q i ⦃ r => r.1.val = (q.panes.val[i.val]'h).bytes.val ∧ r.2.budget = q.budget ∧
      r.2.panes.val = q.panes.val.set i.val { q.panes.val[i.val]'h with bytes := alloc.vec.Vec.new U8 } ⦄

/-- **Q8.** `want_screen` says yes exactly for a pane that dropped, and the pane then waits
for its screen. So the writer asks once for each drop. -/
def Q8_want_screen_once : Prop :=
  ∀ (q : outq.Queue) (i : Usize) (h : i.val < q.panes.val.length),
    outq.want_screen q i ⦃ r =>
      (r.1 = true ↔ (q.panes.val[i.val]'h).state = outq.DROPPING) ∧ r.2.budget = q.budget ∧
      r.2.panes.val = q.panes.val.set i.val
        (if (q.panes.val[i.val]'h).state = outq.DROPPING then { q.panes.val[i.val]'h with state := outq.RESYNC }
         else q.panes.val[i.val]'h) ⦄

section GitArgs

open GitArgCheck.Spec

/-- **A1.** `check` never panics, and it accepts only a subcommand from the list. -/
def A1_only_listed_subcommands : Prop :=
  ∀ (sub : Slice U8) (args : Slice (alloc.vec.Vec U8)), args.val.length + 2 ≤ Usize.max →
    git_argcheck.check sub args ⦃ r => match r with
      | .Ok _ => sub.val ∈ subs.map bytes
      | .Err _ => True ⦄

/-- **A2.** An accepted call runs the prefix options, then the args unchanged and in order. -/
def A2_prefix_then_args : Prop :=
  ∀ (sub : Slice U8) (args : Slice (alloc.vec.Vec U8)), args.val.length + 2 ≤ Usize.max →
    git_argcheck.check sub args ⦃ r => match r with
      | .Ok out => out.val.map (·.val) = pre sub.val ++ args.val.map (·.val)
      | .Err _ => True ⦄

/-- **A3.** In an accepted call, every arg is not empty, has no NUL or newline byte, and
is allowed for the subcommand. -/
def A3_every_arg_allowed : Prop :=
  ∀ (sub : Slice U8) (args : Slice (alloc.vec.Vec U8)), args.val.length + 2 ≤ Usize.max →
    git_argcheck.check sub args ⦃ r => match r with
      | .Ok _ => ∀ a ∈ args.val, a.val ≠ [] ∧ byte '\x00' ∉ a.val ∧ byte '\n' ∉ a.val ∧
          Allowed sub.val a.val
      | .Err _ => True ⦄

/-- **A4.** In an accepted call, every arg that is not an option is a path that stays in
the tree: no leading `/` or `~`, and no `..` piece. -/
def A4_paths_stay_in_the_tree : Prop :=
  ∀ (sub : Slice U8) (args : Slice (alloc.vec.Vec U8)), args.val.length + 2 ≤ Usize.max →
    git_argcheck.check sub args ⦃ r => match r with
      | .Ok _ => ∀ a ∈ args.val, a.val.head? ≠ some (byte '-') → PathSafe a.val
      | .Err _ => True ⦄

/-- **A5.** In an accepted call, no denied option name is a prefix of any arg. -/
def A5_no_denied_option : Prop :=
  ∀ (sub : Slice U8) (args : Slice (alloc.vec.Vec U8)), args.val.length + 2 ≤ Usize.max →
    git_argcheck.check sub args ⦃ r => match r with
      | .Ok _ => ∀ a ∈ args.val, ∀ d ∈ denied, ¬ bytes d <+: a.val
      | .Err _ => True ⦄

/-- **A6.** `check` refuses only a call that breaks a rule. -/
def A6_refuses_only_bad_calls : Prop :=
  ∀ (sub : Slice U8) (args : Slice (alloc.vec.Vec U8)), args.val.length + 2 ≤ Usize.max →
    git_argcheck.check sub args ⦃ r => match r with
      | .Ok _ => True
      | .Err _ => ¬ CallOk sub.val (args.val.map (·.val)) ⦄

/-- **A7.** `rel_ok` never panics, and it says yes exactly for a path that is not empty,
does not start with `/` or `~`, has no `..` piece and has no NUL byte. -/
def A7_rel_ok_decides : Prop :=
  ∀ (p : Slice U8),
    git_argcheck.rel_ok p ⦃ r => (r = true ↔ p.val ≠ [] ∧ p.val.head? ≠ some (byte '/') ∧
      p.val.head? ≠ some (byte '~') ∧ bytes ".." ∉ p.val.splitOn (byte '/') ∧ byte '\x00' ∉ p.val) ⦄

/-- **A8.** A path that `rel_ok` accepts, read from a folder `tree`, stays under `tree`:
the normal form of `tree/p` starts with the normal form of `tree`. -/
def A8_rel_ok_stays_under : Prop :=
  ∀ (tree : List U8) (p : Slice U8),
    git_argcheck.rel_ok p ⦃ r => (r = true → norm tree <+: norm (tree ++ byte '/' :: p.val)) ⦄

end GitArgs

/-! ## The diff parse kernels (SPEC 24.2)

`diffparse` reads GitHub's diff of a PR on bytes. The definitions are in
`DiffParse/Spec.lean`:
- `quote`: git's C quoting of the bytes of a path, without the outer quotes: `\"`, `\\`,
  `\a \b \t \n \v \f \r`, a three-digit octal escape for any other byte below 0x20 and
  for every byte from 0x7f up, and every other byte as itself.
- `headerText a b c d`: the hunk header text `-a[,b] +c[,d]` after `@@ `, with the
  digits `a`, `c` and the optional digits `b`, `d`. `dval` is the value of digits, and
  `count` is the value of an optional count (1 when it is not there).
- `run c rows`: one `step` per row, in order. A row says if it shows an old line and if it
  shows a new line.
-/

section DiffParseStatements

open DiffParse.Spec

/-- **D1.** `unquote` never panics, on any bytes, and its result is never longer than its input. -/
def D1_unquote_never_panics : Prop :=
  ∀ (b : Slice U8), diffparse.unquote b ⦃ r => r.val.length ≤ b.val.length ⦄

/-- **D2.** `unquote` undoes git's quoting: for every byte string `s`, `unquote (quote s) = s`. -/
def D2_unquote_undoes_quote : Prop :=
  ∀ (s : List U8) (q : Slice U8), q.val = quote s → diffparse.unquote q ⦃ r => r.val = s ⦄

/-- **D3.** A path with no backslash comes out unchanged. -/
def D3_plain_path_unchanged : Prop :=
  ∀ (b : Slice U8), 92#u8 ∉ b.val → diffparse.unquote b ⦃ r => r.val = b.val ⦄

/-- **D4.** `header` never panics, on any bytes, and no counter it gives starts after its end. -/
def D4_header_never_panics : Prop :=
  ∀ (h : Slice U8), diffparse.header h ⦃ r => ∀ c, r = some c →
    c.old.val ≤ c.old_end.val ∧ c.new.val ≤ c.new_end.val ⦄

/-- **D5.** On a header `-a[,b] +c[,d]`, then the end or a space, `header` gives the counters
`a`, `a + b`, `c` and `c + d`, exactly. It refuses only when `a + b` or `c + d` is over
`u32::MAX`: a header too big to count from is refused, and nothing wraps. -/
def D5_header_reads_or_refuses : Prop :=
  ∀ (h : Slice U8) (a : List U8) (b : Option (List U8)) (c : List U8) (d : Option (List U8))
    (tail : List U8),
    h.val = headerText a b c d ++ tail → Digits a → (∀ x, b = some x → Digits x) → Digits c →
    (∀ x, d = some x → Digits x) → (tail = [] ∨ tail.head? = some 32#u8) →
    diffparse.header h ⦃ r => match r with
      | none => U32.max < dval a + count b ∨ U32.max < dval c + count d
      | some ctr => ctr.old.val = dval a ∧ ctr.old_end.val = dval a + count b ∧
          ctr.new.val = dval c ∧ ctr.new_end.val = dval c + count d ⦄

/-- **D6.** `step` never panics or overflows, on any counters. A row that shows an old (new)
line moves that counter by exactly one, and only when a line is left on that side; else the
row is refused. The ends do not change. -/
def D6_step_never_overflows : Prop :=
  ∀ (c : diffparse.Counter) (o n : Bool), diffparse.step c o n ⦃ r => match r with
    | some c' => c'.old.val = c.old.val + (if o then 1 else 0) ∧
        c'.new.val = c.new.val + (if n then 1 else 0) ∧
        c'.old_end = c.old_end ∧ c'.new_end = c.new_end
    | none => (o = true ∧ c.old_end.val ≤ c.old.val) ∨ (n = true ∧ c.new_end.val ≤ c.new.val) ⦄

/-- **D7.** The counters of a well-formed hunk end at `a + b` and `c + d`: after a header
`-a[,b] +c[,d]` that `header` reads, rows of which `b` show an old line and `d` show a new
line all fit, and the counters end at `a + b` and `c + d`. -/
def D7_well_formed_hunk_ends_at_the_ends : Prop :=
  ∀ (h : Slice U8) (a : List U8) (b : Option (List U8)) (c : List U8) (d : Option (List U8))
    (tail : List U8) (rows : List (Bool × Bool)),
    h.val = headerText a b c d ++ tail → Digits a → (∀ x, b = some x → Digits x) → Digits c →
    (∀ x, d = some x → Digits x) → (tail = [] ∨ tail.head? = some 32#u8) →
    (rows.filter (·.1)).length = count b → (rows.filter (·.2)).length = count d →
    diffparse.header h ⦃ r => ∀ ctr, r = some ctr → run ctr rows ⦃ r' =>
      ∃ c', r' = some c' ∧ c'.old.val = dval a + count b ∧ c'.new.val = dval c + count d ⦄ ⦄

end DiffParseStatements

/-! ## The move of a review draft (SPEC 24.4)

`draftmove.find lines block before hb after ha` says where the draft's lines `block`
are now in one side of a file (`lines`), as the index of the first line from 0, or
`none`: the draft is lost. `before` and `after` are the stored code above and below,
split at `\n`; `hb` and `ha` say that they are stored. The definitions are in
`DraftMove/Spec.lean`:
- `L x`: the lines of a slice of lines, as byte lists.
- `seg ls a b`: the lines `a` to `b - 1` of `ls`.
- `Hit ls bl s`: the lines `bl` are at `s`: `s + |bl| ≤ |ls|` and `seg ls s (s + |bl|) = bl`.
- `Around ls t a b`: the stored code `t` is the lines `a` to `b - 1`; no lines is the
  empty text (`[[]]`), as with the joined text.
- `score ... s`: one point when the code above `s` (up to 2 lines) is `before`, and one
  when the code below the block (up to 2 lines) is `after`; no point for code that is
  not stored.
- `Wins ... s`: the lines are at `s`; with no code around stored, no other place has
  them; else `s` scores at least 1, and every other place with the lines scores less.
-/

section DraftMoveStatements

open DraftMove.Spec

/-- **M1.** `find` never panics, on any lines, and a place that it gives has exactly the
draft's lines: the same lines, in order, with the same bytes. So a moved draft never
lands on other code. -/
def M1_find_lands_on_the_same_lines : Prop :=
  ∀ (lines block before after : Slice (alloc.vec.Vec U8)) (hb ha : Bool),
    draftmove.find lines block before hb after ha ⦃ r =>
      ∀ s, r = some s → Hit (L lines) (L block) s.val ⦄

/-- **M2.** `find` gives a place exactly when that place wins, and else `none` (the
draft is stale): no other place has the lines (no code around stored), or every other
place with the lines matches the code around less. A tie gives `none`. -/
def M2_find_gives_the_winner : Prop :=
  ∀ (lines block before after : Slice (alloc.vec.Vec U8)) (hb ha : Bool),
    draftmove.find lines block before hb after ha ⦃ r => ∀ s : Nat,
      r.map (fun x => x.val) = some s ↔
        (L block ≠ [] ∧ Wins (L lines) (L block) (L before) hb (L after) ha s) ⦄

end DraftMoveStatements

/-! ## Refs, remote branches and GitHub URLs (SPEC 24.3)

R1, R2, B1, H1 and H2 are about `git_argcheck::refs`. The definitions are in
`GitArgCheck/RefSpec.lean`:
- `RefusedByte x`: a control byte (0 to 31, 127) or a space. `RefOk r`: not empty, no
  leading `-`, at most 256 bytes, and no refused byte.
- `Fits nm rm`: `nm` is `rm`, then `/`, then a branch that is not empty.
- `Host h`: `github.com` with each letter in either case. `Pre p`: `https://`, `http://`
  or `git://` then the host and `/`; `git@` then the host and `:`; `ssh://git@` then
  the host, then `/` or `:<digits>/`. `Part x`: not empty and no `/`.
- `GitHubUrl u o n`: `u` is a `Pre`, the owner `o`, `/`, the name `n`, an optional
  `.git` and an optional `/`; `o` and `n` are `Part`s and `n` does not end with `.git`.
- `part u a b`: the bytes `u[a..b]`.
-/

section RefArgs

open GitArgCheck.Spec GitArgCheck.RefSpec

/-- **R1.** `ref_ok` never panics, and it says yes exactly for a `RefOk` ref. -/
def R1_ref_ok_decides : Prop :=
  ∀ (r : Slice U8), git_argcheck.refs.ref_ok r ⦃ b => (b = true ↔ RefOk r.val) ⦄

/-- **R2.** An accepted ref is one git arg that git does not read as an option: with any
bytes after it (such as `^{commit}`) it is not empty and does not start with `-`, and it
has no NUL, newline or space byte. -/
def R2_ref_is_one_arg : Prop :=
  ∀ (r : Slice U8), git_argcheck.refs.ref_ok r ⦃ b => b = true →
    (∀ s : List U8, r.val ++ s ≠ [] ∧ (r.val ++ s).head? ≠ some (byte '-')) ∧
    byte '\x00' ∉ r.val ∧ byte '\n' ∉ r.val ∧ byte ' ' ∉ r.val ⦄

/-- **B1.** `split_remote` never panics. When it gives a length `n`, a listed remote `rm`
of that length fits: `nm = rm ++ "/" ++ b` with `b` not empty, and no listed remote
that fits is longer. When it gives none, no listed remote fits. -/
def B1_split_remote_longest : Prop :=
  ∀ (nm : Slice U8) (rs : Slice (alloc.vec.Vec U8)),
    git_argcheck.refs.split_remote nm rs ⦃ r => match r with
      | some n => ∃ rm ∈ rs.val, rm.val.length = n.val ∧
          nm.val = rm.val ++ byte '/' :: nm.val.drop (n.val + 1) ∧ nm.val.drop (n.val + 1) ≠ [] ∧
          ∀ rm' ∈ rs.val, Fits nm.val rm'.val → rm'.val.length ≤ n.val
      | none => ∀ rm ∈ rs.val, ¬ Fits nm.val rm.val ⦄

/-- **H1.** `github_repo` never panics, and it gives parts only for a GitHub URL: the
owner and the name it gives are those of a `GitHubUrl`, in bounds and in order. -/
def H1_github_repo_only_github : Prop :=
  ∀ (u : Slice U8), git_argcheck.refs.github_repo u ⦃ r => ∀ p, r = some p →
    p.owner_start.val < p.owner_end.val ∧ p.owner_end.val + 1 = p.name_start.val ∧
    p.name_start.val < p.name_end.val ∧ p.name_end.val ≤ u.val.length ∧
    GitHubUrl u.val (part u.val p.owner_start p.owner_end) (part u.val p.name_start p.name_end) ⦄

/-- **H2.** For a GitHub URL of the repo `o/n`, `github_repo` gives exactly `o` and `n`. -/
def H2_github_repo_finds_the_parts : Prop :=
  ∀ (u : Slice U8) (o n : List U8), GitHubUrl u.val o n →
    git_argcheck.refs.github_repo u ⦃ r => ∃ p, r = some p ∧
      part u.val p.owner_start p.owner_end = o ∧ part u.val p.name_start p.name_end = n ⦄

end RefArgs

/-! ## The lens check (SPEC 44.7)

L1 to L4 are about `lens-check`. The definitions are in `LensCheck/Spec.lean`, written
from SPEC 44.2 and 44.7, not from the Rust:
- `partMatch`: one part of a pattern against one part of a path; `*` matches any bytes
  (none too), any other byte only itself.
- `partsMatch`: a part `**` matches any number of whole parts (none too); any other part
  matches one part by `partMatch`. `globMatch pat path`: both split at `/`.
- `SameCi a b`: the same bytes with ASCII case ignored.
- `Runs repos when on off repo files` (`RunsL` for one lens): `on`, or not `off`, the
  repo is in `repos` (case ignored), and `when` is empty or some pattern matches some
  file.
- `Under f r`: `r` is not empty and `f` is `r`, or `r` then `/` and more (a root that
  ends in `/` already has it). `FolderOk`: `f` starts with `/`, has no `..` part and no
  NUL byte, and is under one of the roots. `DomainOk`: not empty, and in the list with
  case ignored.
- `AnswersOk ran entries notes`: each lens that ran has exactly one entry, each entry
  is a lens that ran, and each note's lens is one that ran.
The bounds on the lengths (a pattern below `Usize.max - 2` bytes, a path or a folder
below `Usize.max`) always hold in practice: the bytes are in memory.
-/

section Lens

open LensCheck.Spec

/-- **L1.** `matches` never panics, and it says yes exactly when the glob model says the
pattern matches the path. -/
def L1_matches_is_the_glob : Prop :=
  ∀ (pat path : Slice U8), pat.val.length + 2 ≤ Usize.max → path.val.length + 1 ≤ Usize.max →
    lens_check.«matches» pat path ⦃ r => r = globMatch pat.val path.val ⦄

/-- **L2.** `picks` never panics, and it gives one answer for each lens, in order: lens
`k` runs exactly when SPEC 44.2 says it does. -/
def L2_picks_are_the_rule : Prop :=
  ∀ (lenses : Slice lens_check.LensIn) (repo : Slice U8) (files : Slice (alloc.vec.Vec U8)),
    (∀ l ∈ lenses.val, ∀ w ∈ l.when.val, w.val.length + 2 ≤ Usize.max) →
    (∀ f ∈ files.val, f.val.length + 1 ≤ Usize.max) →
    lens_check.picks lenses repo files ⦃ out => out.val.length = lenses.val.length ∧
      ∀ (k : Nat) (l : lens_check.LensIn), lenses.val[k]? = some l →
        ∃ b, out.val[k]? = some b ∧ (b = true ↔ RunsL l repo.val (files.val.map (·.val))) ⦄

/-- **L3.** `folder_ok` never panics, and it passes a folder exactly when it is absolute,
has no `..` part and no NUL byte, and is under one of the roots. -/
def L3_folder_ok_decides : Prop :=
  ∀ (folder : Slice U8) (roots : Slice (alloc.vec.Vec U8)), folder.val.length + 1 ≤ Usize.max →
    lens_check.folder_ok folder roots ⦃ r => (r = true ↔ FolderOk folder.val (roots.val.map (·.val))) ⦄

/-- **L3.** `domain_ok` never panics, and it passes a site exactly when it is not empty
and is in the list, case ignored. -/
def L3_domain_ok_decides : Prop :=
  ∀ (d : Slice U8) (domains : Slice (alloc.vec.Vec U8)),
    lens_check.domain_ok d domains ⦃ r => (r = true ↔ DomainOk d.val (domains.val.map (·.val))) ⦄

/-- **L4.** `answers_ok` never panics, and it accepts exactly when each lens that ran has
one entry, each entry is a lens that ran, and each note names a lens that ran. -/
def L4_answers_ok_decides : Prop :=
  ∀ (ran entries notes : Slice (alloc.vec.Vec U8)),
    lens_check.answers_ok ran entries notes ⦃ r => (r = true ↔
      AnswersOk (ran.val.map (·.val)) (entries.val.map (·.val)) (notes.val.map (·.val))) ⦄

end Lens

theorem check_G1 : G1_check_decides_accept := GuideCheck.Check.check_spec

theorem check_G2 : G2_every_change_is_covered :=
  fun files spans pad f d h hd => GuideCheck.Meaning.every_change_is_covered files spans pad h f d hd

theorem check_G3 : G3_unmarked_lines_are_unchanged :=
  fun _ _ _ f d h hd => (h.1 f d hd).2.2.1

theorem check_G4 : G4_unmarked_file_is_unchanged :=
  fun files spans pad f d h hd => GuideCheck.Meaning.unmarked_file_is_unchanged files spans pad h f d hd

theorem check_G5 : G5_rows_name_their_lines := GuideCheck.Rows.G5_proof

theorem check_G6 : G6_rows_rebuild_both_files := GuideCheck.Rows.G6_proof

theorem check_G7 : G7_each_line_once := GuideCheck.Rows.G7_proof

theorem check_G8 : G8_the_cut := GuideCheck.Cut.G8_proof

theorem check_G9 : G9_rows_never_panic :=
  ⟨GuideCheck.Rows.number_rows_safe, GuideCheck.Cut.cut_rows_spec⟩

theorem check_G10 : G10_kind_follows_the_masks := GuideCheck.Rows.G10_proof

theorem check_S1 : S1_step_shows_its_changes := GuideCheck.Step.S1_proof

theorem check_S2 : S2_step_rows_are_file_rows := GuideCheck.Step.S2_proof

theorem check_S3 : S3_step_headers := GuideCheck.Step.S3_proof

theorem check_S4 : S4_hidden_changes := GuideCheck.Step.S4_proof

theorem check_S5 : S5_step_cut_never_panics := GuideCheck.Step.S5_proof

theorem check_Q1 : Q1_push_keeps_the_budget := OutQ.Queue.Q1_proof

theorem check_Q2 : Q2_push_keeps_the_order := OutQ.Queue.Q2_proof

theorem check_Q3 : Q3_drop_only_when_full := OutQ.Queue.Q3_proof

theorem check_Q4 : Q4_no_bytes_before_the_screen := OutQ.Queue.Q4_proof

theorem check_Q5 : Q5_push_touches_one_pane := OutQ.Queue.Q5_proof

theorem check_Q6 : Q6_the_screen_goes_first := OutQ.Queue.fill_spec

theorem check_Q7 : Q7_take_gives_all_bytes := OutQ.Queue.take_spec

theorem check_Q8 : Q8_want_screen_once := OutQ.Queue.want_screen_spec

section GitArgsProofs

open GitArgCheck.Spec

theorem check_A1 : A1_only_listed_subcommands := fun sub args h =>
  WP.spec_mono (GitArgCheck.Check.check_spec sub args h) (fun r hr => by
    cases r with
    | Ok out => exact hr.1.1
    | Err _ => trivial)

theorem check_A2 : A2_prefix_then_args := fun sub args h =>
  WP.spec_mono (GitArgCheck.Check.check_spec sub args h) (fun r hr => by
    cases r with
    | Ok out => exact hr.2
    | Err _ => trivial)

theorem check_A3 : A3_every_arg_allowed := fun sub args h =>
  WP.spec_mono (GitArgCheck.Check.check_spec sub args h) (fun r hr => by
    cases r with
    | Ok out =>
      intro a ha
      obtain ⟨h1, h2, h3, h4, -⟩ := hr.1.2 a.val (List.mem_map_of_mem ha)
      exact ⟨h1, h2, h3, h4⟩
    | Err _ => trivial)

theorem check_A4 : A4_paths_stay_in_the_tree := fun sub args h =>
  WP.spec_mono (GitArgCheck.Check.check_spec sub args h) (fun r hr => by
    cases r with
    | Ok out => exact fun a ha => (hr.1.2 a.val (List.mem_map_of_mem ha)).2.2.2.2
    | Err _ => trivial)

theorem check_A5 : A5_no_denied_option := fun sub args h =>
  WP.spec_mono (GitArgCheck.Check.check_spec sub args h) (fun r hr => by
    cases r with
    | Ok out => exact fun a ha =>
        GitArgCheck.Meaning.good_not_denied sub.val a.val (hr.1.2 a.val (List.mem_map_of_mem ha))
    | Err _ => trivial)

theorem check_A6 : A6_refuses_only_bad_calls := fun sub args h =>
  WP.spec_mono (GitArgCheck.Check.check_spec sub args h) (fun r hr => by
    cases r with
    | Ok out => trivial
    | Err _ => exact hr)

theorem check_A7 : A7_rel_ok_decides := GitArgCheck.Small.rel_ok_spec

theorem check_A8 : A8_rel_ok_stays_under := fun tree p =>
  WP.spec_mono (GitArgCheck.Small.rel_ok_spec p) (fun _ hr hr1 =>
    GitArgCheck.Meaning.norm_under tree p.val (hr.mp hr1).2.2.2.1)

end GitArgsProofs

section DiffParseProofs

open DiffParse.Spec

theorem check_D1 : D1_unquote_never_panics := fun b =>
  WP.spec_mono (DiffParse.Unquote.unquote_spec b) (fun _ hr => by rw [hr]; exact DiffParse.Unquote.dec_length b.val)

theorem check_D2 : D2_unquote_undoes_quote := fun s q hq =>
  WP.spec_mono (DiffParse.Unquote.unquote_spec q) (fun r hr => by rw [hr, hq, DiffParse.Unquote.dec_quote])

theorem check_D3 : D3_plain_path_unchanged := fun b hb =>
  WP.spec_mono (DiffParse.Unquote.unquote_spec b) (fun r hr => by rw [hr, DiffParse.Unquote.dec_plain _ hb])

theorem check_D4 : D4_header_never_panics := fun h =>
  WP.spec_mono (DiffParse.Header.header_spec h) (fun _ hr => hr.1)

theorem check_D5 : D5_header_reads_or_refuses := fun h a b c d tail h1 h2 h3 h4 h5 h6 =>
  WP.spec_mono (DiffParse.Header.header_spec h) (fun _ hr => hr.2 a b c d tail ⟨h1, h2, h3, h4, h5, h6⟩)

theorem check_D6 : D6_step_never_overflows := fun c o n =>
  WP.spec_mono (DiffParse.Count.step_spec c o n) (fun r hr => by
    cases r with
    | some c' => exact ⟨hr.1, hr.2.1, hr.2.2.1, hr.2.2.2.1⟩
    | none => exact hr)

theorem check_D7 : D7_well_formed_hunk_ends_at_the_ends :=
  fun h a b c d tail rows h1 h2 h3 h4 h5 h6 hr1 hr2 =>
  WP.spec_mono (DiffParse.Header.header_spec h) (fun _ hr ctr hc => by
    have hv := hr.2 a b c d tail ⟨h1, h2, h3, h4, h5, h6⟩
    rw [hc] at hv
    obtain ⟨e1, e2, e3, e4⟩ := hv
    apply WP.spec_mono (DiffParse.Count.run_spec rows ctr (by omega) (by omega) (by omega) (by omega))
    rintro r' ⟨c', h7, h8, h9, -, -⟩
    exact ⟨c', h7, by rw [h8, e2], by rw [h9, e4]⟩)

end DiffParseProofs

section DraftMoveProofs

open DraftMove.Spec

theorem check_M2 : M2_find_gives_the_winner := DraftMove.Find.find_spec

theorem check_M1 : M1_find_lands_on_the_same_lines := fun lines block before after hb ha =>
  WP.spec_mono (DraftMove.Find.find_spec lines block before after hb ha) (fun r hr s hs => by
    have := (hr s.val).mp (by rw [hs]; rfl)
    exact this.2.1)

end DraftMoveProofs

section RefArgsProofs

theorem check_R1 : R1_ref_ok_decides := GitArgCheck.Refs.ref_ok_spec

theorem check_R2 : R2_ref_is_one_arg := fun r =>
  WP.spec_mono (GitArgCheck.Refs.ref_ok_spec r) (fun _ hb h => GitArgCheck.Refs.ref_ok_one_arg r.val (hb.mp h))

theorem check_B1 : B1_split_remote_longest := GitArgCheck.Refs.split_remote_spec

theorem check_H1 : H1_github_repo_only_github := fun u =>
  WP.spec_mono (GitArgCheck.GitHub.github_repo_spec u) (fun _ hr => hr.1)

theorem check_H2 : H2_github_repo_finds_the_parts := fun u o n h =>
  WP.spec_mono (GitArgCheck.GitHub.github_repo_spec u) (fun _ hr => hr.2 o n h)

end RefArgsProofs

section LensProofs

theorem check_L1 : L1_matches_is_the_glob := fun pat path h1 h2 =>
  LensCheck.Glob.matches_spec pat path h1 h2

theorem check_L2 : L2_picks_are_the_rule := fun lenses repo files hw hf =>
  LensCheck.Pick.picks_spec lenses repo files (fun l hl => ⟨by
    intro w hm
    simp only [List.mem_map] at hm
    obtain ⟨x, hx, rfl⟩ := hm
    exact hw l hl x hx, by
    intro f hm
    simp only [List.mem_map] at hm
    obtain ⟨x, hx, rfl⟩ := hm
    exact hf x hx⟩)

theorem check_L3_folder : L3_folder_ok_decides := fun folder roots h =>
  LensCheck.Pick.folder_ok_spec folder roots (by omega)

theorem check_L3_domain : L3_domain_ok_decides := LensCheck.Pick.domain_ok_spec

theorem check_L4 : L4_answers_ok_decides := LensCheck.Pick.answers_ok_spec

end LensProofs

end Statements
