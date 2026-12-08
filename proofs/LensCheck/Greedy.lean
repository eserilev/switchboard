import LensCheck.Spec

/-! # The greedy wildcard scan, on plain lists

`part_scan` and `parts_scan` run the same scan: a pattern of items, some of them
stars, against a list. A star matches any run of the list; any other item matches
one element when `m` says so. On a miss the scan goes back to the last star and
lets it take one more element. This file proves, once for both, that the scan
decides `gmatch`, the plain recursive match. -/

namespace LensCheck.Greedy

variable {α β : Type} (isStar : α → Bool) (m : α → β → Bool)

/-- The plain match: a star takes zero or more elements, another item one. -/
def gmatch : List α → List β → Bool
  | [], s => s.isEmpty
  | c :: p, [] => isStar c && gmatch p []
  | c :: p, d :: s =>
    if isStar c then gmatch p (d :: s) || gmatch (c :: p) s
    else m c d && gmatch p s
termination_by p s => p.length + s.length

theorem g_nil (s : List β) : gmatch isStar m [] s = s.isEmpty := by
  rw [gmatch]

theorem g_cons_nil (c : α) (p : List α) :
    gmatch isStar m (c :: p) [] = (isStar c && gmatch isStar m p []) := by
  rw [gmatch]

theorem g_cons_cons (c : α) (p : List α) (d : β) (s : List β) :
    gmatch isStar m (c :: p) (d :: s) =
      if isStar c then gmatch isStar m p (d :: s) || gmatch isStar m (c :: p) s
      else m c d && gmatch isStar m p s := by
  rw [gmatch]

/-- Against nothing, a pattern matches when it is all stars. -/
theorem g_nil_right (p : List α) : gmatch isStar m p [] = p.all isStar := by
  induction p with
  | nil => simp [g_nil]
  | cons c p ih => rw [g_cons_nil, ih]; simp

/-- A star takes some number of elements. -/
theorem g_star (c : α) (hc : isStar c = true) (R : List α) (T : List β) :
    gmatch isStar m (c :: R) T = true ↔ ∃ k, gmatch isStar m R (T.drop k) = true := by
  induction T with
  | nil =>
    rw [g_cons_nil, hc]
    simp
  | cons d T ih =>
    rw [g_cons_cons, if_pos hc, Bool.or_eq_true, ih]
    constructor
    · rintro (h | ⟨k, hk⟩)
      · exact ⟨0, h⟩
      · exact ⟨k + 1, by simpa using hk⟩
    · rintro ⟨k, hk⟩
      cases k with
      | zero => left; simpa using hk
      | succ k => right; exact ⟨k, by simpa using hk⟩

theorem drop_cons_of {γ : Type} (L : List γ) (a : Nat) (x : γ) (h : L[a]? = some x) :
    L.drop a = x :: L.drop (a + 1) := by
  rw [List.getElem?_eq_some_iff] at h
  obtain ⟨ha, rfl⟩ := h
  exact List.drop_eq_getElem_cons ha

theorem drop_nil_of {γ : Type} (L : List γ) (a : Nat) (h : L[a]? = none) : L.drop a = [] := by
  rw [List.getElem?_eq_none_iff] at h
  exact List.drop_eq_nil_of_le h

variable (P : List α) (S : List β)

/-- The items `P[a..a+n)` are not stars and match `S[b..b+n)` one by one. -/
def Lit (a b n : Nat) : Prop :=
  ∀ k < n, ∃ x y, P[a + k]? = some x ∧ S[b + k]? = some y ∧ isStar x = false ∧ m x y = true

/-- The items `P[a..a+n)` are not stars. -/
def NoStar (a n : Nat) : Prop := ∀ k < n, ∃ x, P[a + k]? = some x ∧ isStar x = false

theorem peel (n : Nat) : ∀ a b, Lit isStar m P S a b n →
    gmatch isStar m (P.drop a) (S.drop b) = gmatch isStar m (P.drop (a + n)) (S.drop (b + n)) := by
  induction n with
  | zero => intro a b _; rfl
  | succ n ih =>
    intro a b h
    obtain ⟨x, y, hx, hy, hs, hm⟩ := h 0 (by omega)
    simp only [Nat.add_zero] at hx hy
    rw [drop_cons_of P a x hx, drop_cons_of S b y hy, g_cons_cons, if_neg (by simp [hs]), hm,
      Bool.true_and]
    have := ih (a + 1) (b + 1) (fun k hk => by
      have := h (k + 1) (by omega)
      simpa [Nat.add_assoc, Nat.add_comm 1 k] using this)
    rw [this]
    congr 2 <;> omega

theorem need (n : Nat) : ∀ a b, NoStar isStar P a n →
    gmatch isStar m (P.drop a) (S.drop b) = true →
    (n = 0 ∨ b + n ≤ S.length) ∧ Lit isStar m P S a b n ∧
      gmatch isStar m (P.drop (a + n)) (S.drop (b + n)) = true := by
  induction n with
  | zero => intro a b _ h; exact ⟨Or.inl rfl, fun k hk => absurd hk (by omega), h⟩
  | succ n ih =>
    intro a b hns h
    obtain ⟨x, hx, hs⟩ := hns 0 (by omega)
    simp only [Nat.add_zero] at hx
    rw [drop_cons_of P a x hx] at h
    cases hy : S[b]? with
    | none =>
      rw [drop_nil_of S b hy, g_cons_nil, hs, Bool.false_and] at h
      exact absurd h (by simp)
    | some y =>
      rw [drop_cons_of S b y hy, g_cons_cons, if_neg (by simp [hs]), Bool.and_eq_true] at h
      obtain ⟨hm, h⟩ := h
      have hb : b < S.length := by
        rw [List.getElem?_eq_some_iff] at hy; exact hy.1
      obtain ⟨h1, h2, h3⟩ := ih (a + 1) (b + 1) (fun k hk => by
        have := hns (k + 1) (by omega)
        simpa [Nat.add_assoc, Nat.add_comm 1 k] using this) h
      refine ⟨Or.inr (by omega), fun k hk => ?_, ?_⟩
      · cases k with
        | zero => exact ⟨x, y, by simpa using hx, by simpa using hy, hs, hm⟩
        | succ k =>
          have := h2 k (by omega)
          simpa [Nat.add_assoc, Nat.add_comm 1 k] using this
      · have e1 : a + (n + 1) = a + 1 + n := by omega
        have e2 : b + (n + 1) = b + 1 + n := by omega
        rw [e1, e2]; exact h3

/-- At a miss the rest cannot match. -/
theorem miss (i j : Nat) (hj : j < S.length)
    (h : P.length ≤ i ∨ ∃ x y, P[i]? = some x ∧ S[j]? = some y ∧ isStar x = false ∧ m x y = false) :
    gmatch isStar m (P.drop i) (S.drop j) = false := by
  have hy : S[j]? = some S[j] := List.getElem?_eq_getElem hj
  rw [drop_cons_of S j _ hy]
  rcases h with h | ⟨x, y, hx, hy', hs, hm⟩
  · rw [List.drop_eq_nil_of_le h, g_nil]; rfl
  · rw [hy] at hy'
    simp only [Option.some.injEq] at hy'
    subst hy'
    rw [drop_cons_of P i x hx, g_cons_cons, if_neg (by simp [hs]), hm, Bool.false_and]

/-- Where the scan stands. `star` is the last star it passed, and `mark` is where
that star's run ends now. -/
structure St where
  i : Nat
  j : Nat
  mark : Nat
  star : Option Nat

/-- What the scan knows: `G`, the answer for the whole lists, equals the match from
where it stands (no star yet), or from the last star at `mark`; and the items after
that star match the list from `mark` up to `j`. -/
def Inv (G : Bool) (st : St) : Prop :=
  st.i ≤ P.length ∧ st.j ≤ S.length ∧ st.mark ≤ st.j ∧
  match st.star with
  | none => G = gmatch isStar m (P.drop st.i) (S.drop st.j)
  | some s => s < st.i ∧ (∃ x, P[s]? = some x ∧ isStar x = true) ∧
      st.i - (s + 1) = st.j - st.mark ∧ Lit isStar m P S (s + 1) st.mark (st.i - (s + 1)) ∧
      G = gmatch isStar m (P.drop s) (S.drop st.mark)

theorem inv_start : Inv isStar m P S (gmatch isStar m P S) ⟨0, 0, 0, none⟩ := by
  simp [Inv]

/-- A star: it becomes the last star, with an empty run. -/
theorem inv_star (G : Bool) (st : St) (hI : Inv isStar m P S G st) (x : α)
    (hx : P[st.i]? = some x) (hs : isStar x = true) :
    Inv isStar m P S G ⟨st.i + 1, st.j, st.j, some st.i⟩ := by
  obtain ⟨hi, hj, hmk, hrest⟩ := hI
  have hil : st.i < P.length := by rw [List.getElem?_eq_some_iff] at hx; exact hx.1
  simp only [Inv]
  refine ⟨by omega, hj, le_refl _, by omega, ⟨x, hx, hs⟩, by omega,
    fun k hk => absurd hk (by omega), ?_⟩
  cases hst : st.star with
  | none => rw [hst] at hrest; exact hrest
  | some s =>
    rw [hst] at hrest
    obtain ⟨hsi, ⟨z, hz, hzs⟩, hlen, hlit, hG⟩ := hrest
    rw [hG]
    -- Greedy: the run of the old star can end at `j`.
    have e1 := drop_cons_of P s z hz
    have e2 := drop_cons_of P st.i x hx
    apply Bool.eq_iff_iff.mpr
    rw [e1, e2, g_star isStar m z hzs, g_star isStar m x hs]
    constructor
    · rintro ⟨k, hk⟩
      rw [List.drop_drop] at hk
      have hns : NoStar isStar P (s + 1) (st.i - (s + 1)) := fun k hk => by
        obtain ⟨x, y, h1, _, h3, _⟩ := hlit k hk; exact ⟨x, h1, h3⟩
      obtain ⟨_, _, h3⟩ := need isStar m P S _ _ _ hns hk
      have e3 : s + 1 + (st.i - (s + 1)) = st.i := by omega
      rw [e3, e2, g_star isStar m x hs] at h3
      obtain ⟨k', hk'⟩ := h3
      refine ⟨k + k', ?_⟩
      rw [List.drop_drop] at hk' ⊢
      have e4 : st.mark + k + (st.i - (s + 1)) + k' = st.j + (k + k') := by omega
      rw [e4] at hk'
      exact hk'
    · rintro ⟨k, hk⟩
      refine ⟨0, ?_⟩
      rw [List.drop_zero, peel isStar m P S _ _ _ hlit]
      have e3 : s + 1 + (st.i - (s + 1)) = st.i := by omega
      have e4 : st.mark + (st.i - (s + 1)) = st.j := by omega
      rw [e3, e4, e2, g_star isStar m x hs]
      exact ⟨k, hk⟩

/-- A match of one item: both move on. -/
theorem inv_lit (G : Bool) (st : St) (hI : Inv isStar m P S G st) (x : α) (y : β)
    (hx : P[st.i]? = some x) (hy : S[st.j]? = some y) (hs : isStar x = false)
    (hm : m x y = true) :
    Inv isStar m P S G ⟨st.i + 1, st.j + 1, st.mark, st.star⟩ := by
  obtain ⟨hi, hj, hmk, hrest⟩ := hI
  have hil : st.i < P.length := by rw [List.getElem?_eq_some_iff] at hx; exact hx.1
  simp only [Inv]
  have hjl : st.j < S.length := by rw [List.getElem?_eq_some_iff] at hy; exact hy.1
  refine ⟨by omega, by omega, by omega, ?_⟩
  cases hst : st.star with
  | none =>
    rw [hst] at hrest
    simp only
    rw [hrest, drop_cons_of P st.i x hx, drop_cons_of S st.j y hy, g_cons_cons,
      if_neg (by simp [hs]), hm, Bool.true_and]
  | some s =>
    rw [hst] at hrest
    obtain ⟨hsi, hz, hlen, hlit, hG⟩ := hrest
    simp only
    refine ⟨by omega, hz, by omega, fun k hk => ?_, hG⟩
    by_cases hk' : k < st.i - (s + 1)
    · exact hlit k hk'
    · have e1 : s + 1 + k = st.i := by omega
      have e2 : st.mark + k = st.j := by omega
      rw [e1, e2]; exact ⟨x, y, hx, hy, hs, hm⟩

/-- A miss with no star yet: no match. -/
theorem inv_fail (G : Bool) (st : St) (hI : Inv isStar m P S G st) (hst : st.star = none)
    (hj : st.j < S.length)
    (h : P.length ≤ st.i ∨
      ∃ x y, P[st.i]? = some x ∧ S[st.j]? = some y ∧ isStar x = false ∧ m x y = false) :
    G = false := by
  obtain ⟨_, _, _, hrest⟩ := hI
  rw [hst] at hrest
  rw [hrest]; exact miss isStar m P S _ _ hj h

/-- A miss after a star: the star takes one more element. -/
theorem inv_back (G : Bool) (st : St) (hI : Inv isStar m P S G st) (s : Nat)
    (hst : st.star = some s) (hj : st.j < S.length)
    (h : P.length ≤ st.i ∨
      ∃ x y, P[st.i]? = some x ∧ S[st.j]? = some y ∧ isStar x = false ∧ m x y = false) :
    Inv isStar m P S G ⟨s + 1, st.mark + 1, st.mark + 1, some s⟩ := by
  obtain ⟨hi, hjl, hmk, hrest⟩ := hI
  rw [hst] at hrest
  obtain ⟨hsi, ⟨z, hz, hzs⟩, hlen, hlit, hG⟩ := hrest
  simp only [Inv]
  refine ⟨by omega, by omega, le_refl _, by omega, ⟨z, hz, hzs⟩, by omega,
    fun k hk => absurd hk (by omega), ?_⟩
  rw [hG]
  have hy : S[st.mark]? = some S[st.mark] := List.getElem?_eq_getElem (by omega)
  rw [drop_cons_of P s z hz, drop_cons_of S st.mark _ hy, g_cons_cons, if_pos hzs]
  have h0 : gmatch isStar m (P.drop (s + 1)) (S[st.mark] :: S.drop (st.mark + 1)) = false := by
    rw [← drop_cons_of S st.mark _ hy, peel isStar m P S _ _ _ hlit]
    have e1 : s + 1 + (st.i - (s + 1)) = st.i := by omega
    have e2 : st.mark + (st.i - (s + 1)) = st.j := by omega
    rw [e1, e2]
    exact miss isStar m P S _ _ hj h
  rw [h0, Bool.false_or, ← drop_cons_of P s z hz]

/-- At the end of the list, the answer is whether the rest of the pattern is all stars. -/
theorem inv_end (G : Bool) (st : St) (hI : Inv isStar m P S G st) (hj : st.j = S.length) :
    G = (P.drop st.i).all isStar := by
  obtain ⟨hi, _, hmk, hrest⟩ := hI
  cases hst : st.star with
  | none =>
    rw [hst] at hrest
    rw [hrest, hj, List.drop_length, g_nil_right]
  | some s =>
    rw [hst] at hrest
    obtain ⟨hsi, ⟨z, hz, hzs⟩, hlen, hlit, hG⟩ := hrest
    rw [hG, ← g_nil_right isStar m]
    apply Bool.eq_iff_iff.mpr
    rw [drop_cons_of P s z hz, g_star isStar m z hzs]
    have e1 : s + 1 + (st.i - (s + 1)) = st.i := by omega
    have e2 : st.mark + (st.i - (s + 1)) = S.length := by omega
    constructor
    · rintro ⟨k, hk⟩
      rw [List.drop_drop] at hk
      have hns : NoStar isStar P (s + 1) (st.i - (s + 1)) := fun k hk => by
        obtain ⟨x, y, h1, _, h3, _⟩ := hlit k hk; exact ⟨x, h1, h3⟩
      obtain ⟨hb, _, h3⟩ := need isStar m P S _ _ _ hns hk
      rw [e1, List.drop_eq_nil_of_le (show S.length ≤ st.mark + k + (st.i - (s + 1)) by omega)] at h3
      exact h3
    · intro h
      refine ⟨0, ?_⟩
      rw [List.drop_zero, peel isStar m P S _ _ _ hlit, e1, e2, List.drop_length]
      exact h

/-! ## The measure: it drops at every step -/

/-- `x * W + a`, with `a < W`, orders as the pair `(x, a)`. -/
theorem lex_lt (W x x' a b : Nat) (ha : a < W) (hx : x' < x) : x' * W + a < x * W + b := by
  have : (x' + 1) * W ≤ x * W := Nat.mul_le_mul_right W hx
  rw [Nat.add_mul, Nat.one_mul] at this
  omega

theorem small_lt (LP LS j i : Nat) (hj : j ≤ LS) (hi : i ≤ LP) :
    (LS - j) * (LP + 1) + (LP - i) < (LS + 1) * (LP + 1) := by
  have : (LS - j) * (LP + 1) ≤ LS * (LP + 1) := Nat.mul_le_mul_right _ (by omega)
  rw [Nat.add_mul, Nat.one_mul]
  omega

/-- The measure of a state: first the end of the star's run, then `j`, then `i`. -/
def meas (st : St) : Nat :=
  (S.length - st.mark) * ((S.length + 1) * (P.length + 1)) +
    ((S.length - st.j) * (P.length + 1) + (P.length - st.i))

theorem meas_star (G : Bool) (st : St) (hI : Inv isStar m P S G st) (hi : st.i < P.length) :
    meas P S ⟨st.i + 1, st.j, st.j, some st.i⟩ < meas P S st := by
  obtain ⟨_, hj, hmk, _⟩ := hI
  unfold meas
  simp only
  by_cases h : st.mark = st.j
  · rw [h]; omega
  · exact lex_lt _ _ _ _ _ (small_lt _ _ _ _ hj (by omega)) (by omega)

theorem meas_lit (st : St) (hi : st.i < P.length) (hj : st.j < S.length) :
    meas P S ⟨st.i + 1, st.j + 1, st.mark, st.star⟩ < meas P S st := by
  unfold meas
  simp only
  have : (S.length - (st.j + 1)) * (P.length + 1) + (P.length + 1) =
      (S.length - st.j) * (P.length + 1) := by
    rw [← Nat.succ_mul]; congr 1; omega
  omega

theorem meas_back (G : Bool) (st : St) (hI : Inv isStar m P S G st) (s : Nat)
    (hst : st.star = some s) (hj : st.j < S.length) :
    meas P S ⟨s + 1, st.mark + 1, st.mark + 1, some s⟩ < meas P S st := by
  obtain ⟨hi, _, hmk, hrest⟩ := hI
  rw [hst] at hrest
  unfold meas
  simp only
  exact lex_lt _ _ _ _ _ (small_lt _ _ _ _ (by omega) (by omega)) (by omega)

end LensCheck.Greedy
