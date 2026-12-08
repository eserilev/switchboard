import LensCheck.Spec
import GitArgCheck.Small

/-! # The small functions: byte compares, case, parts, stars and NUL -/

open Aeneas Aeneas.Std Result lens_check LensCheck.Spec

namespace LensCheck.Small

/-- The bytes `L[a..b)`. -/
def sl {γ : Type} (L : List γ) (a b : Nat) : List γ := (L.drop a).take (b - a)

theorem sl_eq_iff {γ : Type} (a : List γ) (a0 a1 : Nat) (b : List γ) (b0 b1 : Nat)
    (ha : a1 ≤ a.length) (hb : b1 ≤ b.length) :
    sl a a0 a1 = sl b b0 b1 ↔
      a1 - a0 = b1 - b0 ∧ ∀ j < a1 - a0, a[a0 + j]? = b[b0 + j]? := by
  unfold sl
  constructor
  · intro h
    have hl := congrArg List.length h
    simp only [List.length_take, List.length_drop] at hl
    refine ⟨by omega, fun j hj => ?_⟩
    have := congrArg (·[j]?) h
    simp only [List.getElem?_take, List.getElem?_drop] at this
    have hj' : j < b1 - b0 := by omega
    simpa [hj, hj'] using this
  · rintro ⟨hl, h⟩
    apply List.ext_getElem?
    intro j
    simp only [List.getElem?_take, List.getElem?_drop]
    by_cases hj : j < a1 - a0
    · have hj' : j < b1 - b0 := by omega
      simp [hj, hj', h j hj]
    · have hj' : ¬ j < b1 - b0 := by omega
      simp [hj, hj']

theorem same_loop_spec (a : Slice U8) (a0 a1 : Usize) (b : Slice U8) (b0 k : Usize)
    (h1 : a0.val ≤ a1.val) (h2 : a1.val ≤ a.val.length) (hb : b0.val + (a1.val - a0.val) ≤ b.val.length)
    (hk : k.val ≤ a1.val - a0.val) (hpre : ∀ j < k.val, a.val[a0.val + j]? = b.val[b0.val + j]?) :
    same_loop a a0 a1 b b0 k ⦃ r => (r = true ↔ ∀ j < a1.val - a0.val, a.val[a0.val + j]? = b.val[b0.val + j]?) ⦄ := by
  unfold same_loop
  apply loop.spec_decr_nat (fun k => a1.val - a0.val - k.val)
    (fun k => k.val ≤ a1.val - a0.val ∧ ∀ j < k.val, a.val[a0.val + j]? = b.val[b0.val + j]?) _ _ _ _
    ⟨hk, hpre⟩
  rintro k ⟨hk, hpre⟩
  unfold same_loop.body
  step*
  · simp only [Bool.false_eq_true, false_iff]
    intro hall
    have hkl : k.val < a1.val - a0.val := by scalar_tac
    have h := hall _ hkl
    have ha : a0.val + k.val < a.val.length := by scalar_tac
    have hb' : b0.val + k.val < b.val.length := by scalar_tac
    rw [List.getElem?_eq_getElem ha, List.getElem?_eq_getElem hb'] at h
    simp only [Option.some.injEq] at h
    have e : i2 = i4 := by
      rw [i2_post, i4_post]
      simp only [i1_post, i3_post]
      exact h
    simp_all
  · refine ⟨by scalar_tac, fun j hj => ?_, by scalar_tac⟩
    by_cases hjk : j < k.val
    · exact hpre j hjk
    · have : j = k.val := by scalar_tac
      subst this
      rw [List.getElem?_eq_getElem (by scalar_tac), List.getElem?_eq_getElem (by scalar_tac)]
      simp only [Option.some.injEq]
      apply UScalar.eq_of_val_eq
      simp_all

@[step]
theorem same_spec (a : Slice U8) (a0 a1 : Usize) (b : Slice U8) (b0 b1 : Usize)
    (h1 : a0.val ≤ a1.val) (h2 : a1.val ≤ a.val.length)
    (h3 : b0.val ≤ b1.val) (h4 : b1.val ≤ b.val.length) :
    same a a0 a1 b b0 b1 ⦃ r => (r = true ↔ sl a.val a0.val a1.val = sl b.val b0.val b1.val) ⦄ := by
  unfold same
  step*
  · rw [sl_eq_iff _ _ _ _ _ _ h2 h4]
    simp only [Bool.false_eq_true, false_iff, not_and]
    intro h; scalar_tac
  · apply WP.spec_mono (same_loop_spec a a0 a1 b b0 0#usize h1 h2 (by scalar_tac) (by simp)
      (fun j hj => absurd hj (by simp)))
    intro r hr
    rw [hr, sl_eq_iff _ _ _ _ _ _ h2 h4]
    constructor
    · intro h; exact ⟨by scalar_tac, h⟩
    · intro h; exact h.2

@[step]
theorem lower_spec (c : U8) : lower c ⦃ r => r.val = lowerN c.val ⦄ := by
  unfold lower lowerN
  step*

theorem same_ci_loop_spec (a b : Slice U8) (k : Usize) (hl : a.val.length = b.val.length)
    (hk : k.val ≤ a.val.length)
    (hpre : ∀ j < k.val, (a.val[j]?).map (fun c => lowerN c.val) = (b.val[j]?).map (fun c => lowerN c.val)) :
    same_ci_loop a b k ⦃ r => (r = true ↔ SameCi a.val b.val) ⦄ := by
  unfold same_ci_loop
  apply loop.spec_decr_nat (fun k => a.val.length - k.val)
    (fun k => k.val ≤ a.val.length ∧
      ∀ j < k.val, (a.val[j]?).map (fun c => lowerN c.val) = (b.val[j]?).map (fun c => lowerN c.val)) _ _ _ _
    ⟨hk, hpre⟩
  rintro k ⟨hk, hpre⟩
  unfold same_ci_loop.body
  step*
  · simp only [Bool.false_eq_true, false_iff, SameCi]
    intro h
    have := congrArg (·[k.val]?) h
    simp only [List.getElem?_map] at this
    rw [List.getElem?_eq_getElem (by scalar_tac), List.getElem?_eq_getElem (by scalar_tac)] at this
    simp only [Option.map_some, Option.some.injEq] at this
    have e : i2 = i4 := by
      apply UScalar.eq_of_val_eq; rw [i2_post, i4_post, i1_post, i3_post]; exact this
    simp_all
  · refine ⟨by scalar_tac, fun j hj => ?_, by scalar_tac⟩
    by_cases hjk : j < k.val
    · exact hpre j hjk
    · have : j = k.val := by scalar_tac
      subst this
      rw [List.getElem?_eq_getElem (by scalar_tac), List.getElem?_eq_getElem (by scalar_tac)]
      simp only [Option.map_some, Option.some.injEq]
      have : i2.val = i4.val := by simp_all
      simp_all
  · simp only [true_iff, SameCi]
    apply List.ext_getElem?
    intro j
    simp only [List.getElem?_map]
    by_cases hj : j < a.val.length
    · exact hpre j (by scalar_tac)
    · rw [List.getElem?_eq_none (by omega), List.getElem?_eq_none (by omega)]

@[step]
theorem same_ci_spec (a b : Slice U8) : same_ci a b ⦃ r => (r = true ↔ SameCi a.val b.val) ⦄ := by
  unfold same_ci
  step*
  · simp only [Bool.false_eq_true, false_iff, SameCi]
    intro h
    have := congrArg List.length h
    simp only [List.length_map] at this
    scalar_tac
  · exact same_ci_loop_spec a b 0#usize (by scalar_tac) (by simp) (fun j hj => absurd hj (by simp))


open GitArgCheck.Small (NoSep splitOn_drop_step splitOn_drop_end forall_mem_take_drop)

/-- `st` and `en` give the start and the end of each `/`-part of `s`. -/
def PartsOf (s : List U8) (st en : List Usize) : Prop :=
  st.length = (s.splitOn slash).length ∧ en.length = st.length ∧
  ∀ (k : Nat) (a b : Usize), st[k]? = some a → en[k]? = some b →
    a.val ≤ b.val ∧ b.val ≤ s.length ∧ (s.splitOn slash)[k]? = some (sl s a.val b.val)

/-- What `parts_loop` knows: the parts before `start` are in `st` and `en`. -/
def PartsInv (s : List U8) (st en : List Usize) (start k : Nat) : Prop :=
  start ≤ k ∧ k ≤ s.length ∧ NoSep s slash start k ∧ en.length = st.length ∧ st.length ≤ start ∧
  ∃ W : List (List U8), s.splitOn slash = W ++ (s.drop start).splitOn slash ∧
    W.length = st.length ∧
    ∀ (i : Nat) (a b : Usize), st[i]? = some a → en[i]? = some b →
      a.val ≤ b.val ∧ b.val ≤ start ∧ W[i]? = some (sl s a.val b.val)

theorem getElem?_concat {γ : Type} (L : List γ) (x : γ) (i : Nat) :
    (L ++ [x])[i]? = if i < L.length then L[i]? else if i = L.length then some x else none := by
  by_cases h : i < L.length
  · simp [h, List.getElem?_append_left h]
  · rw [List.getElem?_append_right (by omega)]
    by_cases h2 : i = L.length
    · subst h2; simp
    · rw [if_neg h, if_neg h2]
      rw [List.getElem?_eq_none (by simp; omega)]

theorem parts_loop_spec (s : Slice U8) (st en : alloc.vec.Vec Usize) (start k : Usize)
    (hI : PartsInv s.val st.val en.val start.val k.val) :
    parts_loop s st en start k ⦃ r => PartsInv s.val r.1.val r.2.1.val r.2.2.val s.val.length ⦄ := by
  unfold parts_loop
  apply loop.spec_decr_nat (fun (x : alloc.vec.Vec Usize × alloc.vec.Vec Usize × Usize × Usize) => s.val.length - x.2.2.2.val)
    (fun (x : alloc.vec.Vec Usize × alloc.vec.Vec Usize × Usize × Usize) =>
      PartsInv s.val x.1.val x.2.1.val x.2.2.1.val x.2.2.2.val) _ _ _ _ hI
  rintro ⟨st, en, start, k⟩ ⟨hsk, hk, hno, hlen, hst, W, hW, hWl, hWi⟩
  simp only at hsk hk hno hlen hst hW hWl hWi
  unfold parts_loop.body
  step*
  · split
    · -- A `/`: the part before it is done.
      rename_i hslash
      have hkl : k.val < s.val.length := by scalar_tac
      have hsl : st.val.length < Usize.max := by scalar_tac
      have hel : en.val.length < Usize.max := by scalar_tac
      have hsep : s.val[k.val]? = some slash := by
        rw [List.getElem?_eq_getElem hkl, ← i1_post, hslash]; rfl
      step as ⟨starts2, starts2_post⟩
      step as ⟨ends2, ends2_post⟩
      step as ⟨start2, start2_post⟩
      step as ⟨k1, k1_post⟩
      refine ⟨⟨by scalar_tac, by scalar_tac, fun j h1 h2 => absurd h2 (by scalar_tac),
        by simp_all, by simp_all; scalar_tac, ?_⟩, by scalar_tac⟩
      refine ⟨W ++ [sl s.val start.val k.val], ?_, by simp_all, ?_⟩
      · rw [hW, splitOn_drop_step s.val slash start.val k.val hsk hkl hsep hno]
        simp [sl, start2_post]
      · intro i a b ha hb
        simp only [starts2_post, ends2_post, getElem?_concat] at ha hb
        rw [getElem?_concat]
        by_cases hi : i < st.val.length
        · rw [if_pos hi] at ha
          rw [if_pos (by omega)] at hb
          rw [if_pos (by omega)]
          obtain ⟨h1, h2, h3⟩ := hWi i a b ha hb
          exact ⟨h1, by scalar_tac, h3⟩
        · rw [if_neg hi] at ha
          rw [if_neg (by omega)] at hb
          rw [if_neg (by omega)]
          by_cases hi2 : i = st.val.length
          · rw [if_pos hi2] at ha
            rw [if_pos (by omega)] at hb
            rw [if_pos (by omega)]
            simp only [Option.some.injEq] at ha hb
            subst ha hb
            exact ⟨hsk, by scalar_tac, rfl⟩
          · rw [if_neg hi2] at ha; simp at ha
    · -- Another byte of the part.
      rename_i hslash
      have hkl : k.val < s.val.length := by scalar_tac
      step as ⟨k1, k1_post⟩
      refine ⟨⟨by scalar_tac, by scalar_tac, fun j h1 h2 => ?_, hlen, hst, W, hW, hWl, hWi⟩, by scalar_tac⟩
      by_cases hj : j < k.val
      · exact hno j h1 hj
      · have : j = k.val := by scalar_tac
        subst this
        rw [List.getElem?_eq_getElem hkl, ← i1_post]
        intro h
        simp only [Option.some.injEq] at h
        exact hslash h
  · exact ⟨by scalar_tac, by scalar_tac, by
      have : k.val = s.val.length := by scalar_tac
      rw [← this]; exact hno, hlen, hst, W, hW, hWl, hWi⟩

@[step]
theorem parts_spec (s : Slice U8) (hs : s.val.length < Usize.max) :
    parts s ⦃ r => PartsOf s.val r.1.val r.2.val ∧ r.1.val.length ≤ s.val.length + 1 ⦄ := by
  unfold parts
  have h0 : PartsInv s.val (alloc.vec.Vec.new Usize).val (alloc.vec.Vec.new Usize).val (0#usize).val (0#usize).val := by
    refine ⟨by simp, by simp, fun j h1 h2 => absurd h2 (by simp), by simp, by simp, [], by simp, by simp, ?_⟩
    intro i a b ha; simp at ha
  step with parts_loop_spec s _ _ _ _ h0
  obtain ⟨hsk, hk, hno, hlen, hst, W, hW, hWl, hWi⟩ := starts_post
  have hsl : starts.val.length < Usize.max := by scalar_tac
  have hel : ends.val.length < Usize.max := by scalar_tac
  step*
  have hsp : s.val.splitOn slash = W ++ [s.val.drop start.val] := by
    rw [hW, splitOn_drop_end s.val slash _ hno]
  refine ⟨⟨by rw [starts1_post, hsp]; simp [hWl], by simp [starts1_post, ends1_post, hlen], ?_⟩,
    by rw [starts1_post]; simp; omega⟩
  intro i a b ha hb
  simp only [starts1_post, ends1_post, getElem?_concat] at ha hb
  rw [hsp, getElem?_concat]
  by_cases hi : i < starts.val.length
  · rw [if_pos hi] at ha
    rw [if_pos (by omega)] at hb
    rw [if_pos (by omega)]
    obtain ⟨h1, h2, h3⟩ := hWi i a b ha hb
    exact ⟨h1, by omega, h3⟩
  · rw [if_neg hi] at ha
    rw [if_neg (by omega)] at hb
    rw [if_neg (by omega)]
    by_cases hi2 : i = starts.val.length
    · rw [if_pos hi2] at ha
      rw [if_pos (by omega)] at hb
      rw [if_pos (by omega)]
      simp only [Option.some.injEq] at ha hb
      subst ha hb
      refine ⟨by scalar_tac, by scalar_tac, ?_⟩
      simp only [Option.some.injEq, sl]
      rw [List.take_of_length_le (by simp)]
    · rw [if_neg hi2] at ha; simp at ha

/-- Every byte of `L[a..b)` is `x`. -/
theorem all_sl_iff (L : List U8) (a b : Nat) (x : U8) (hab : a ≤ b) (hb : b ≤ L.length) :
    (sl L a b).all (· == x) = true ↔ ∀ j, a ≤ j → j < b → L[j]? = some x := by
  rw [List.all_eq_true, sl]
  have := forall_mem_take_drop L (fun y => (y == x) = true) a (b - a) (by omega)
  rw [this]
  have e : a + (b - a) = b := by omega
  rw [e]
  constructor
  · intro h j h1 h2
    obtain ⟨y, hy, hyx⟩ := h j h1 h2
    simp only [beq_iff_eq] at hyx
    rw [hy, hyx]
  · intro h j h1 h2
    exact ⟨x, h j h1 h2, by simp⟩

/-- Every item of `L` from `a` on is `x`. -/
theorem all_drop_iff {γ : Type} [BEq γ] [LawfulBEq γ] (L : List γ) (a : Nat) (x : γ) :
    (L.drop a).all (· == x) = true ↔ ∀ j, a ≤ j → j < L.length → L[j]? = some x := by
  rw [List.all_eq_true]
  constructor
  · intro h j h1 h2
    have hm : L[j] ∈ L.drop a := by
      rw [List.mem_iff_getElem]
      exact ⟨j - a, by simp; omega, by simp; congr 1; omega⟩
    have := h _ hm
    simp only [beq_iff_eq] at this
    rw [List.getElem?_eq_getElem h2, this]
  · intro h y hy
    rw [List.mem_iff_getElem] at hy
    obtain ⟨k, hk, rfl⟩ := hy
    simp only [List.length_drop] at hk
    have := h (a + k) (by omega) (by omega)
    rw [List.getElem?_eq_getElem (by omega)] at this
    simp only [Option.some.injEq] at this
    simp [this]

@[step]
theorem only_stars_spec (pat : Slice U8) (i0 p1 : Usize) (h1 : i0.val ≤ p1.val)
    (h2 : p1.val ≤ pat.val.length) :
    only_stars pat i0 p1 ⦃ r => r = (sl pat.val i0.val p1.val).all (· == star) ⦄ := by
  unfold only_stars only_stars_loop
  apply loop.spec_decr_nat (fun i => p1.val - i.val)
    (fun i => i0.val ≤ i.val ∧ i.val ≤ p1.val ∧ ∀ j, i0.val ≤ j → j < i.val → pat.val[j]? = some star) _ _ _ _
    ⟨le_refl _, h1, fun j h1 h2 => absurd h2 (by omega)⟩
  rintro i ⟨hi0, hi, hall⟩
  unfold only_stars_loop.body
  step*
  · apply Eq.symm
    rw [Bool.eq_false_iff]
    intro h
    rw [all_sl_iff _ _ _ _ h1 h2] at h
    have := h i.val hi0 (by scalar_tac)
    rw [List.getElem?_eq_getElem (by scalar_tac)] at this
    simp only [Option.some.injEq] at this
    have e : i1 = Spec.star := by rw [i1_post, this]
    simp_all [Spec.star]
  · refine ⟨by scalar_tac, by scalar_tac, fun j hj1 hj2 => ?_, by scalar_tac⟩
    by_cases hj : j < i.val
    · exact hall j hj1 hj
    · have : j = i.val := by scalar_tac
      subst this
      rw [List.getElem?_eq_getElem (by scalar_tac)]
      simp only [Option.some.injEq]
      apply UScalar.eq_of_val_eq
      rename_i h
      rw [← i1_post]
      simpa [Spec.star] using h
  · apply Eq.symm
    rw [all_sl_iff _ _ _ _ h1 h2]
    intro j hj1 hj2
    exact hall j hj1 (by scalar_tac)

theorem sl_two (s : Slice U8) (hs : s.val = [42#u8, 42#u8]) : sl s.val 0 2 = globstar := by
  rw [hs]; rfl

@[step]
theorem is_globstar_spec (pat : Slice U8) (p0 p1 : Usize) (h1 : p0.val ≤ p1.val)
    (h2 : p1.val ≤ pat.val.length) :
    is_globstar pat p0 p1 ⦃ r => (r = true ↔ sl pat.val p0.val p1.val = globstar) ⦄ := by
  unfold is_globstar
  step*
  rw [r_post, s_post]
  have : sl (Array.repeat 2#usize 42#u8).to_slice.val 0 2 = globstar := by
    simp [sl, Array.to_slice, Array.repeat, globstar, Spec.star]
  rw [this]

theorem parts_at (s : List U8) (st en : List Usize) (hP : PartsOf s st en) (i : Nat)
    (hi : i < st.length) :
    ∃ a b, st[i]? = some a ∧ en[i]? = some b ∧ a.val ≤ b.val ∧ b.val ≤ s.length ∧
      (s.splitOn slash)[i]? = some (sl s a.val b.val) := by
  obtain ⟨hl1, hl2, h⟩ := hP
  have ha : st[i]? = some st[i] := List.getElem?_eq_getElem hi
  have hb : en[i]? = some (en[i]'(by omega)) := List.getElem?_eq_getElem (by omega)
  exact ⟨_, _, ha, hb, h i _ _ ha hb⟩

@[step]
theorem only_globstars_spec (pat : Slice U8) (ps pe : Slice Usize) (i0 : Usize)
    (hP : PartsOf pat.val ps.val pe.val) (hi : i0.val ≤ ps.val.length) :
    only_globstars pat ps pe i0 ⦃ r => r = ((pat.val.splitOn slash).drop i0.val).all (· == globstar) ⦄ := by
  have hl : ps.val.length = (pat.val.splitOn slash).length := hP.1
  have hl2 : pe.val.length = ps.val.length := hP.2.1
  unfold only_globstars only_globstars_loop
  apply loop.spec_decr_nat (fun i => ps.val.length - i.val)
    (fun i => i0.val ≤ i.val ∧ i.val ≤ ps.val.length ∧
      ∀ j, i0.val ≤ j → j < i.val → (pat.val.splitOn slash)[j]? = some globstar) _ _ _ _
    ⟨le_refl _, hi, fun j h1 h2 => absurd h2 (by omega)⟩
  rintro i ⟨hi0, hi, hall⟩
  unfold only_globstars_loop.body
  by_cases hlt : i.val < ps.val.length
  · obtain ⟨a, b, ha, hb, hab, hbl, hsp⟩ := parts_at _ _ _ hP i.val hlt
    have ea : ps.val[i.val] = a := by rw [List.getElem?_eq_getElem hlt] at ha; simpa using ha
    have eb : pe.val[i.val]'(by omega) = b := by
      rw [List.getElem?_eq_getElem (by omega)] at hb; simpa using hb
    step*
    · refine ⟨by scalar_tac, by scalar_tac, fun j hj1 hj2 => ?_, by scalar_tac⟩
      by_cases hj : j < i.val
      · exact hall j hj1 hj
      · have : j = i.val := by scalar_tac
        subst this
        rw [hsp, ← b_post.mp (by assumption), i2_post, i3_post, ea, eb]
    · apply Eq.symm
      rw [Bool.eq_false_iff]
      intro h
      rw [all_drop_iff] at h
      have := h i.val hi0 (by omega)
      rw [hsp] at this
      simp only [Option.some.injEq] at this
      apply_assumption
      rw [b_post, i2_post, i3_post, ea, eb, this]
  · step*
    apply Eq.symm
    rw [all_drop_iff]
    intro j hj1 hj2
    exact hall j hj1 (by omega)

@[step]
theorem no_nul_spec (p : Slice U8) : no_nul p ⦃ r => (r = true ↔ 0#u8 ∉ p.val) ⦄ := by
  unfold no_nul no_nul_loop
  apply loop.spec_decr_nat (fun i => p.val.length - i.val)
    (fun i => i.val ≤ p.val.length ∧ ∀ j < i.val, p.val[j]? ≠ some 0#u8) _ _ _ _
    ⟨by simp, fun j hj => absurd hj (by simp)⟩
  rintro i ⟨hi, hall⟩
  unfold no_nul_loop.body
  step*
  · simp only [Bool.false_eq_true, false_iff, not_not]
    rw [List.mem_iff_getElem]
    exact ⟨i.val, by scalar_tac, by simp_all⟩
  · refine ⟨by scalar_tac, fun j hj => ?_, by scalar_tac⟩
    by_cases hji : j < i.val
    · exact hall j hji
    · have : j = i.val := by scalar_tac
      subst this
      rw [List.getElem?_eq_getElem (by scalar_tac)]
      simp_all
  · simp only [true_iff]
    intro hx
    rw [List.mem_iff_getElem?] at hx
    obtain ⟨j, hj⟩ := hx
    have : j < p.val.length := by
      by_contra hc
      rw [List.getElem?_eq_none (by omega)] at hj
      simp at hj
    exact hall j (by scalar_tac) hj

theorem dotdot_val : sl (Array.repeat 2#usize 46#u8).to_slice.val 0 2 = [dot, dot] := by
  simp [sl, Array.to_slice, Array.repeat, dot]

theorem mem_iff_parts (s : List U8) (st en : List Usize) (hP : PartsOf s st en) (w : List U8) :
    w ∈ s.splitOn slash ↔ ∃ (i : Nat) (a b : Usize), st[i]? = some a ∧ en[i]? = some b ∧ sl s a.val b.val = w := by
  obtain ⟨hl1, hl2, h⟩ := hP
  rw [List.mem_iff_getElem?]
  constructor
  · rintro ⟨i, hi⟩
    have hil : i < st.length := by
      by_contra hc
      rw [List.getElem?_eq_none (by omega)] at hi
      simp at hi
    have ha : st[i]? = some st[i] := List.getElem?_eq_getElem hil
    have hb : en[i]? = some (en[i]'(by omega)) := List.getElem?_eq_getElem (by omega)
    obtain ⟨_, _, h3⟩ := h i _ _ ha hb
    rw [h3] at hi
    simp only [Option.some.injEq] at hi
    exact ⟨i, _, _, ha, hb, hi⟩
  · rintro ⟨i, a, b, ha, hb, rfl⟩
    exact ⟨i, (h i a b ha hb).2.2⟩

@[step]
theorem no_dotdot_spec (p : Slice U8) (hp : p.val.length < Usize.max) :
    no_dotdot p ⦃ r => (r = true ↔ [dot, dot] ∉ p.val.splitOn slash) ⦄ := by
  unfold no_dotdot
  step as ⟨st, en, hP, _⟩
  rw [mem_iff_parts _ _ _ hP]
  have hl1 := hP.1
  have hl2 := hP.2.1
  unfold no_dotdot_loop
  apply loop.spec_decr_nat (fun k => st.val.length - k.val)
    (fun k => k.val ≤ st.val.length ∧ ∀ i < k.val, ∀ (a b : Usize), st.val[i]? = some a → en.val[i]? = some b →
      sl p.val a.val b.val ≠ [dot, dot]) _ _ _ _
    ⟨by simp, fun i hi => absurd hi (by simp)⟩
  rintro k ⟨hk, hall⟩
  unfold no_dotdot_loop.body
  by_cases hlt : k.val < st.val.length
  · obtain ⟨pa, pb, ha, hb, hab, hbl, hsp⟩ := parts_at _ _ _ hP k.val hlt
    have ea : st.val[k.val] = pa := by rw [List.getElem?_eq_getElem hlt] at ha; simpa using ha
    have eb : en.val[k.val]'(by omega) = pb := by
      rw [List.getElem?_eq_getElem (by omega)] at hb; simpa using hb
    step*
    · simp only [Bool.false_eq_true, false_iff, not_not]
      refine ⟨k.val, pa, pb, ha, hb, ?_⟩
      rw [← dotdot_val]
      rw [← ea, ← eb]
      simp_all
    · refine ⟨by scalar_tac, fun i hi a' b' ha' hb' => ?_, by scalar_tac⟩
      by_cases hik : i < k.val
      · exact hall i hik a' b' ha' hb'
      · have : i = k.val := by scalar_tac
        subst this
        rw [ha] at ha'; rw [hb] at hb'
        simp only [Option.some.injEq] at ha' hb'
        subst ha' hb'
        rw [← dotdot_val, ← ea, ← eb]
        simp_all
  · step*
    simp only [true_iff, not_exists, not_and]
    intro i a b ha hb
    have hil : i < st.val.length := by
      by_contra hc
      rw [List.getElem?_eq_none (by omega)] at ha
      simp at ha
    exact hall i (by scalar_tac) a b ha hb

theorem under_iff (f r : List U8) :
    Under f r ↔ r ≠ [] ∧ r.length ≤ f.length ∧ f.take r.length = r ∧
      (f.length = r.length ∨ r.getLast? = some slash ∨ f[r.length]? = some slash) := by
  unfold Under
  constructor
  · rintro ⟨hne, rest, rfl, h⟩
    refine ⟨hne, by simp, by simp, ?_⟩
    rcases h with h | h | h
    · left; simp [h]
    · right; right
      rw [List.getElem?_append_right (le_refl _)]
      simpa [List.head?_eq_getElem?] using h
    · right; left; exact h
  · rintro ⟨hne, hl, ht, h⟩
    refine ⟨hne, f.drop r.length, ?_, ?_⟩
    · conv_lhs => rw [← List.take_append_drop r.length f]
      rw [ht]
    rcases h with h | h | h
    · left; apply List.drop_eq_nil_of_le; omega
    · right; right; exact h
    · right; left
      rw [List.head?_drop]; exact h

@[step]
theorem under_spec (folder root : Slice U8) :
    under folder root ⦃ r => (r = true ↔ Under folder.val root.val) ⦄ := by
  unfold under
  rw [under_iff]
  step*
  · have hb : b = true := by assumption
    rw [b_post] at hb
    have : root.val = [] := List.eq_nil_of_length_eq_zero hb
    simp [this]
  · have hb : ¬ b = true := by assumption
    have hs : b1 = true := by assumption
    have h1 : folder.val.take root.val.length = root.val := by
      have := b1_post.mp hs
      simpa [sl] using this
    simp only [true_iff]
    rw [b_post] at hb
    refine ⟨fun h => hb (by simp [Slice.length, h]), by scalar_tac, h1, Or.inl (by scalar_tac)⟩
  · have hb : ¬ b = true := by assumption
    have hs : b1 = true := by assumption
    have hl : i8 = 47#u8 := by assumption
    have h1 : folder.val.take root.val.length = root.val := by
      have := b1_post.mp hs
      simpa [sl] using this
    rw [b_post] at hb
    simp only [true_iff]
    refine ⟨fun h => hb (by simp [Slice.length, h]), by scalar_tac, h1, Or.inr (Or.inl ?_)⟩
    rw [List.getLast?_eq_getElem?]
    have : root.val.length - 1 = i7.val := by scalar_tac
    rw [this, List.getElem?_eq_getElem (by scalar_tac), ← i8_post, hl]
    rfl
  · have hb : ¬ b = true := by assumption
    have hs : b1 = true := by assumption
    have hl : ¬ i8 = 47#u8 := by assumption
    have heq : ¬ folder.len = root.len := by assumption
    have h1 : folder.val.take root.val.length = root.val := by
      have := b1_post.mp hs
      simpa [sl] using this
    rw [b_post] at hb
    have hne : root.val ≠ [] := fun h => hb (by simp [Slice.length, h])
    have hlast : root.val.getLast? ≠ some slash := by
      rw [List.getLast?_eq_getElem?]
      have : root.val.length - 1 = i7.val := by scalar_tac
      rw [this, List.getElem?_eq_getElem (by scalar_tac)]
      intro h
      simp only [Option.some.injEq] at h
      apply hl
      rw [i8_post, h]; rfl
    have hfl : folder.val[root.val.length]? = some i10 := by
      rw [i10_post, List.getElem?_eq_getElem (by scalar_tac)]
      rfl
    simp only [decide_eq_true_eq, hne, ne_eq, not_false_eq_true, h1, true_and, hfl, Option.some.injEq]
    constructor
    · intro h; exact ⟨by scalar_tac, Or.inr (Or.inr (by rw [h]; rfl))⟩
    · rintro ⟨_, h | h | h⟩
      · exfalso; apply heq; scalar_tac
      · exact absurd h hlast
      · rw [h]; rfl
  · have hs : ¬ b1 = true := by assumption
    simp only [Bool.false_eq_true, false_iff, not_and]
    intro _ _ h1
    exfalso
    apply hs
    rw [b1_post]
    simp only [sl, List.drop_zero, Nat.sub_zero]
    have e : root.len.val = root.val.length := by scalar_tac
    rw [e, h1, List.take_length]

end LensCheck.Small
