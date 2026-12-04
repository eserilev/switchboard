import DraftMove.Code.Funs

/-! # What a draft move means

These definitions say, on plain lists of lines, where a draft's lines are and which
place wins. `Statements.lean` states the theorems with them. A line is a list of
bytes; the caller splits the stored texts at `\n`. -/

open Aeneas Aeneas.Std Result

namespace DraftMove.Spec

/-- The lines of a slice of lines, as plain lists. -/
def L (x : Slice (alloc.vec.Vec U8)) : List (List U8) := x.val.map (·.val)

/-- The lines `a` to `b - 1` (from 0) of `ls`. -/
def seg (ls : List (List U8)) (a b : Nat) : List (List U8) := (ls.drop a).take (b - a)

/-- The draft's lines `bl` are in `ls` at place `s` (from 0): the same lines, in order,
with the same bytes. -/
def Hit (ls bl : List (List U8)) (s : Nat) : Prop :=
  s + bl.length ≤ ls.length ∧ seg ls s (s + bl.length) = bl

instance (ls bl : List (List U8)) (s : Nat) : Decidable (Hit ls bl s) := by
  unfold Hit; infer_instance

/-- The stored code `t` (split at `\n`) is the lines `a` to `b - 1`. No lines is the
empty text: one piece with no bytes. So this is the compare of the joined texts. -/
def Around (ls t : List (List U8)) (a b : Nat) : Prop :=
  if a = b then t = [[]] else seg ls a b = t

instance (ls t : List (List U8)) (a b : Nat) : Decidable (Around ls t a b) := by
  unfold Around; split <;> infer_instance

/-- How well the code around the place `s` matches: one point for the code above (up
to 2 lines, `bf`), one for the code below (up to 2 lines, `af`). Text that is not
stored (`hb`, `ha` false) gives no point. -/
def score (ls bl bf : List (List U8)) (hb : Bool) (af : List (List U8)) (ha : Bool) (s : Nat) : Nat :=
  (if hb = true ∧ Around ls bf (s - 2) s then 1 else 0) +
  (if ha = true ∧ Around ls af (s + bl.length) (min (s + bl.length + 2) ls.length) then 1 else 0)

/-- The place `s` wins:
- the draft's lines are there;
- with no code around stored, no other place has the lines;
- else the code around matches there at least once, and every other place with the
  lines matches less. -/
def Wins (ls bl bf : List (List U8)) (hb : Bool) (af : List (List U8)) (ha : Bool) (s : Nat) : Prop :=
  Hit ls bl s ∧
  (hb = false → ha = false → ∀ t, Hit ls bl t → t = s) ∧
  ((hb = true ∨ ha = true) →
    0 < score ls bl bf hb af ha s ∧
    ∀ t, Hit ls bl t → t ≠ s → score ls bl bf hb af ha t < score ls bl bf hb af ha s)

end DraftMove.Spec
