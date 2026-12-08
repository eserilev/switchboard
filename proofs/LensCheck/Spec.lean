import LensCheck.Code.Funs

/-! # What the lens check means

These definitions say, on plain byte lists, what SPEC 44.2 and 44.7 ask of the lens
check. They are written from the spec, not from the Rust. `Statements.lean` states
the theorems with them. -/

open Aeneas Aeneas.Std

namespace LensCheck.Spec

/-- `/`, the byte between the parts of a path. -/
def slash : U8 := 47#u8

/-- `*`. -/
def star : U8 := 42#u8

/-- `.`. -/
def dot : U8 := 46#u8

/-- One part of a pattern against one part of a path: `*` matches any bytes (none
too), and any other byte matches only itself. -/
def partMatch : List U8 → List U8 → Bool
  | [], s => s.isEmpty
  | c :: p, [] => c == star && partMatch p []
  | c :: p, d :: s =>
    if c == star then partMatch p (d :: s) || partMatch (c :: p) s
    else c == d && partMatch p s
termination_by p s => p.length + s.length

/-- The part `**`. -/
def globstar : List U8 := [star, star]

/-- The parts of a pattern against the parts of a path: a part `**` matches any
number of whole parts (none too), and any other part matches one part by
`partMatch`. -/
def partsMatch : List (List U8) → List (List U8) → Bool
  | [], s => s.isEmpty
  | c :: p, [] => c == globstar && partsMatch p []
  | c :: p, d :: s =>
    if c == globstar then partsMatch p (d :: s) || partsMatch (c :: p) s
    else partMatch c d && partsMatch p s
termination_by p s => p.length + s.length

/-- A pattern against a path: both split at `/`. -/
def globMatch (pat path : List U8) : Bool :=
  partsMatch (pat.splitOn slash) (path.splitOn slash)

/-- ASCII lower case, on the value of a byte. -/
def lowerN (n : Nat) : Nat := if 65 ≤ n ∧ n ≤ 90 then n + 32 else n

/-- The same bytes, ASCII case ignored. -/
def SameCi (a b : List U8) : Prop :=
  a.map (fun c => lowerN c.val) = b.map (fun c => lowerN c.val)

/-- SPEC 44.2: a lens runs when you turned it on for this PR, or when you did not
turn it off, the repo is one of its repos (case ignored), and its `when` is empty
or some changed file matches some pattern of it. -/
def Runs (repos when : List (List U8)) (prOn prOff : Bool) (repo : List U8)
    (files : List (List U8)) : Prop :=
  prOn = true ∨
    (prOff = false ∧ (∃ r ∈ repos, SameCi r repo) ∧
      (when = [] ∨ ∃ p ∈ when, ∃ f ∈ files, globMatch p f = true))

/-- `Runs` for one lens of the Rust input. -/
def RunsL (l : lens_check.LensIn) (repo : List U8) (files : List (List U8)) : Prop :=
  Runs (l.repos.val.map (·.val)) (l.when.val.map (·.val)) l.pr_on l.pr_off repo files

/-- `f` is the root `r`, or under it: `r`, then `/` and more. A root that ends in
`/` already has the `/`. The root is not empty. -/
def Under (f r : List U8) : Prop :=
  r ≠ [] ∧ ∃ rest, f = r ++ rest ∧
    (rest = [] ∨ rest.head? = some slash ∨ r.getLast? = some slash)

/-- SPEC 44.7 L3: a folder a lens may add is absolute, has no `..` part and no
NUL byte, and is under one of the roots. -/
def FolderOk (f : List U8) (roots : List (List U8)) : Prop :=
  f.head? = some slash ∧ [dot, dot] ∉ f.splitOn slash ∧ 0#u8 ∉ f ∧ ∃ r ∈ roots, Under f r

/-- SPEC 44.7 L3: a site a lens may fetch is not empty and is in the list, case
ignored. -/
def DomainOk (d : List U8) (domains : List (List U8)) : Prop :=
  d ≠ [] ∧ ∃ x ∈ domains, SameCi x d

/-- SPEC 44.7 L4: every lens that ran has exactly one entry, every entry is a lens
that ran, and every note names a lens that ran. -/
def AnswersOk (ran entries notes : List (List U8)) : Prop :=
  (∀ r ∈ ran, entries.count r = 1) ∧ (∀ e ∈ entries, e ∈ ran) ∧ (∀ n ∈ notes, n ∈ ran)

end LensCheck.Spec
