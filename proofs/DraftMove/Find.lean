import DraftMove.Spec

/-! # `find`: no panic, and it gives exactly the place that wins -/

open Aeneas Aeneas.Std Result draftmove DraftMove.Spec

namespace DraftMove.Find

@[simp] theorem deref_val {α : Type} (v : alloc.vec.Vec α) : (alloc.vec.Vec.deref v).val = v.val := rfl

theorem bytes_equal_loop_spec (a b : Slice U8) (i : Usize) (hlen : a.val.length = b.val.length)
    (hi : i.val ≤ a.val.length) (hpre : a.val.take i.val = b.val.take i.val) :
    bytes_equal_loop a b i ⦃ r => (r = true ↔ a.val = b.val) ⦄ := by
  unfold bytes_equal_loop
  apply loop.spec_decr_nat (fun i => a.val.length - i.val)
    (fun i => i.val ≤ a.val.length ∧ a.val.take i.val = b.val.take i.val) _ _ _ _ ⟨hi, hpre⟩
  rintro i ⟨hi, hpre⟩
  unfold bytes_equal_loop.body
  step*
  · -- Same byte: the equal prefix grows by one.
    have hlt : i.val < a.val.length := by scalar_tac
    refine ⟨by scalar_tac, ?_, by scalar_tac⟩
    have heq : ¬(i2 != i3) = true := by assumption
    simp only [bne_iff_ne, ne_eq, not_not] at heq
    rw [i4_post, List.take_add_one, List.take_add_one, hpre, List.getElem?_eq_getElem hlt,
      List.getElem?_eq_getElem (by omega), ← i2_post, ← i3_post, heq]
  · -- Every byte matched.
    simp only [true_iff]
    have : i.val = a.val.length := by scalar_tac
    rw [this, List.take_length, hlen, List.take_length] at hpre
    exact hpre

@[step]
theorem bytes_equal_spec (a b : Slice U8) :
    bytes_equal a b ⦃ r => (r = true ↔ a.val = b.val) ⦄ := by
  unfold bytes_equal
  step*
  apply bytes_equal_loop_spec a b 0#usize (by scalar_tac) (by simp) (by simp)


@[simp] theorem L_length (x : Slice (alloc.vec.Vec U8)) : (L x).length = x.val.length := by simp [L]

theorem L_get (x : Slice (alloc.vec.Vec U8)) (i : Nat) (h : i < x.val.length) :
    (L x)[i]'(by simp; exact h) = (x.val[i]).val := by simp [L]

theorem take_succ_of_eq {α : Type} (l1 l2 : List α) (n : Nat) (h1 : n < l1.length) (h2 : n < l2.length)
    (ht : l1.take n = l2.take n) (he : l1[n] = l2[n]) : l1.take (n + 1) = l2.take (n + 1) := by
  rw [List.take_add_one, List.take_add_one, ht, List.getElem?_eq_getElem h1, List.getElem?_eq_getElem h2, he]

theorem lines_at_loop_spec (lines block : Slice (alloc.vec.Vec U8)) (fr i : Usize)
    (hfit : fr.val + block.val.length ≤ lines.val.length)
    (hi : i.val ≤ block.val.length) (hpre : ((L lines).drop fr.val).take i.val = (L block).take i.val) :
    lines_at_loop lines fr block i ⦃ r => (r = true ↔ seg (L lines) fr.val (fr.val + block.val.length) = L block) ⦄ := by
  unfold lines_at_loop
  apply loop.spec_decr_nat (fun i => block.val.length - i.val)
    (fun i => i.val ≤ block.val.length ∧ ((L lines).drop fr.val).take i.val = (L block).take i.val) _ _ _ _ ⟨hi, hpre⟩
  rintro i ⟨hi, hpre⟩
  unfold lines_at_loop.body
  step*
  · -- The line matches: the equal prefix grows by one.
    have hlt : i.val < block.val.length := by scalar_tac
    refine ⟨by scalar_tac, ?_, by scalar_tac⟩
    have hv : v.val = v1.val := by have := b_post.mp (by assumption); simpa using this
    rw [i3_post]
    apply take_succ_of_eq _ _ _ (by simp; omega) (by simp; omega) hpre
    simp only [List.getElem_drop, L, List.getElem_map]
    rw [← v1_post, ← hv, v_post]
    simp [i2_post]
  · -- A line differs: the block is not there.
    simp only [Bool.false_eq_true, false_iff]
    intro heq
    have hlt : i.val < block.val.length := by scalar_tac
    have hv : ¬ v.val = v1.val := fun e => (by assumption : ¬b = true) (b_post.mpr (by simpa using e))
    apply hv
    have h1 := congrArg (fun l => l[i.val]?) heq
    simp only [seg, Nat.add_sub_cancel_left] at h1
    rw [List.getElem?_take_of_lt hlt, List.getElem?_drop] at h1
    rw [List.getElem?_eq_getElem (by simp; omega), List.getElem?_eq_getElem (by simp; omega)] at h1
    simp only [Option.some.injEq] at h1
    rw [L_get _ _ (by omega), L_get _ _ hlt] at h1
    rw [v_post, v1_post, ← h1]
    simp [i2_post]
  · -- Every line matched.
    simp only [true_iff]
    have : i.val = block.val.length := by scalar_tac
    rw [this] at hpre
    simp only [seg, Nat.add_sub_cancel_left]
    rw [hpre]
    simp

@[step]
theorem lines_at_spec (lines block : Slice (alloc.vec.Vec U8)) (fr : Usize)
    (hfit : fr.val + block.val.length ≤ lines.val.length) :
    lines_at lines fr block ⦃ r => (r = true ↔ seg (L lines) fr.val (fr.val + block.val.length) = L block) ⦄ := by
  unfold lines_at
  exact lines_at_loop_spec lines block fr 0#usize hfit (by simp) (by simp)

theorem seg_length (ls : List (List U8)) (a b : Nat) (h : b ≤ ls.length) : (seg ls a b).length = b - a := by
  simp [seg]; omega

@[step]
theorem around_is_spec (lines text : Slice (alloc.vec.Vec U8)) (a b : Usize)
    (hab : a.val ≤ b.val) (hb : b.val ≤ lines.val.length) :
    around_is lines a b text ⦃ r => (r = true ↔ Around (L lines) (L text) a.val b.val) ⦄ := by
  unfold around_is
  step*
  · simp only [Bool.false_eq_true, false_iff, Around]
    intro h
    have : (L text).length = 1 := by rw [h]; rfl
    simp at this
    have hne : text.len != 1#usize := by assumption
    simp only [bne_iff_ne, ne_eq] at hne
    apply hne
    scalar_tac
  · have hlen : text.val.length = 1 := by
      have hne : ¬(text.len != 1#usize) = true := by assumption
      simp only [bne_iff_ne, ne_eq, not_not] at hne
      scalar_tac
    have hL : L text = [v.val] := by
      apply List.ext_getElem (by simp [hlen])
      intro n h1 h2
      simp at h2
      subst h2
      simp [L, v_post]
    simp only [Around, hL, decide_eq_true_eq, List.cons.injEq, and_true]
    constructor
    · intro h; have : v.val.length = 0 := by scalar_tac
      exact List.eq_nil_of_length_eq_zero this
    · intro h; have : v.val.length = 0 := by rw [h]; rfl
      scalar_tac
  · have hne : a.val ≠ b.val := fun e => (by assumption : ¬a = b) (by scalar_tac)
    simp only [Bool.false_eq_true, false_iff, Around, if_neg hne]
    intro h
    have := seg_length (L lines) a.val b.val (by simp; omega)
    rw [h] at this
    simp at this
    have hd : i != text.len := by assumption
    simp only [bne_iff_ne, ne_eq] at hd
    apply hd
    scalar_tac
  · have hne : a.val ≠ b.val := fun e => (by assumption : ¬a = b) (by scalar_tac)
    have hd : ¬(i != text.len) = true := by assumption
    simp only [bne_iff_ne, ne_eq, not_not] at hd
    have hab2 : a.val + text.val.length = b.val := by scalar_tac
    simp only [Around, if_neg hne]
    rw [r_post, hab2]

@[step]
theorem above_from_spec (s : Usize) : above_from s ⦃ r => r.val = s.val - 2 ⦄ := by
  unfold above_from
  step*
  all_goals (have ha : (AROUND : Usize).val = 2 := by unfold AROUND; rfl)
  all_goals scalar_tac

@[step]
theorem below_to_spec (e n : Usize) (h : e.val ≤ n.val) : below_to e n ⦃ r => r.val = min (e.val + 2) n.val ⦄ := by
  unfold below_to
  step*
  all_goals (have ha : (AROUND : Usize).val = 2 := by unfold AROUND; rfl)
  all_goals scalar_tac

@[step]
theorem above_point_spec (lines before : Slice (alloc.vec.Vec U8)) (s : Usize) (hb : Bool)
    (hs : s.val ≤ lines.val.length) :
    above_point lines s before hb ⦃ r =>
      r.val = (if hb = true ∧ Around (L lines) (L before) (s.val - 2) s.val then 1 else 0) ⦄ := by
  unfold above_point
  step*
  scalar_tac

@[step]
theorem below_point_spec (lines after : Slice (alloc.vec.Vec U8)) (e : Usize) (ha : Bool)
    (he : e.val ≤ lines.val.length) :
    below_point lines e after ha ⦃ r =>
      r.val = (if ha = true ∧ Around (L lines) (L after) e.val (min (e.val + 2) lines.val.length) then 1 else 0) ⦄ := by
  unfold below_point
  step*

@[step]
theorem score_spec (lines block before after : Slice (alloc.vec.Vec U8)) (s m : Usize) (hb ha : Bool)
    (hm : m.val = block.val.length) (hfit : s.val + m.val ≤ lines.val.length) :
    draftmove.score lines s m before hb after ha ⦃ r =>
      r.val = Spec.score (L lines) (L block) (L before) hb (L after) ha s.val ⦄ := by
  unfold draftmove.score
  step*
  · have : i.val ≤ 1 := by rw [i_post]; split <;> simp
    have : i2.val ≤ 1 := by rw [i2_post]; split <;> simp
    scalar_tac
  · rw [r_post, i_post, i2_post, i1_post, hm]
    simp [Spec.score]

@[step]
theorem count_hit_spec (t : Tally) (s sc : Usize) (hh : t.hits.val ≤ 2) (ht : t.ties.val ≤ 2) :
    count_hit t s sc ⦃ r =>
      r.hits.val = (if t.hits.val < 2 then t.hits.val + 1 else t.hits.val) ∧
      r.first.val = (if t.hits.val = 0 then s.val else t.first.val) ∧
      (t.best.val < sc.val → r.best.val = sc.val ∧ r.at.val = s.val ∧ r.ties.val = 1) ∧
      (sc.val ≤ t.best.val → r.best.val = t.best.val ∧ r.at.val = t.at.val ∧
        r.ties.val = (if sc.val = t.best.val ∧ t.ties.val < 2 then t.ties.val + 1 else t.ties.val)) ⦄ := by
  unfold count_hit
  repeat' split
  all_goals step*

@[step]
theorem result_spec (t : Tally) (hb ha : Bool) :
    result t hb ha ⦃ r => r = (if hb = false ∧ ha = false then (if t.hits.val = 1 then some t.first else none)
      else if 0 < t.best.val ∧ t.ties.val = 1 then some t.at else none) ⦄ := by
  unfold result
  step*

/-! ## The tally of the places -/

section Tally
variable (ls bl bf : List (List U8)) (hb : Bool) (af : List (List U8)) (ha : Bool)

theorem score_le (u : Nat) : Spec.score ls bl bf hb af ha u ≤ 2 := by
  unfold Spec.score; split_ifs <;> omega

/-- What the tally knows after the places below `k`: how many have the lines (up to
2), the first of them, the best score, the first place with it, and how many have it
(up to 2). -/
def TallyInv (hits first best pl ties k : Nat) : Prop :=
  hits ≤ 2 ∧ ties ≤ 2 ∧ best ≤ 2 ∧
  (hits = 0 → ∀ u < k, ¬ Hit ls bl u) ∧
  (hits = 1 → ∀ u v, u < k → v < k → Hit ls bl u → Hit ls bl v → u = v) ∧
  (hits = 2 → ∃ u v, u < k ∧ v < k ∧ u ≠ v ∧ Hit ls bl u ∧ Hit ls bl v) ∧
  (1 ≤ hits → first < k ∧ Hit ls bl first) ∧
  (∀ u < k, Hit ls bl u → Spec.score ls bl bf hb af ha u ≤ best) ∧
  (0 < best → pl < k ∧ Hit ls bl pl ∧ Spec.score ls bl bf hb af ha pl = best ∧ 1 ≤ ties) ∧
  (0 < best → ties = 1 → ∀ u < k, Hit ls bl u → Spec.score ls bl bf hb af ha u = best → u = pl) ∧
  (0 < best → ties = 2 → ∃ u < k, Hit ls bl u ∧ Spec.score ls bl bf hb af ha u = best ∧ u ≠ pl)

theorem inv_init : TallyInv ls bl bf hb af ha 0 0 0 0 0 0 := by
  unfold TallyInv; refine ⟨by omega, by omega, by omega, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_⟩ <;> (intros; omega)

theorem inv_miss (h f b a t k : Nat) (hi : TallyInv ls bl bf hb af ha h f b a t k) (hk : ¬ Hit ls bl k) :
    TallyInv ls bl bf hb af ha h f b a t (k + 1) := by
  obtain ⟨i1, i2, i3, i4, i5, i6, i7, i8, i9, i10, i11⟩ := hi
  refine ⟨i1, i2, i3, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_⟩
  · intro h0 u hu; by_cases e : u = k
    · subst e; exact hk
    · exact i4 h0 u (by omega)
  · intro h0 u v hu hv hhu hhv
    have : u ≠ k := fun e => hk (e ▸ hhu)
    have : v ≠ k := fun e => hk (e ▸ hhv)
    exact i5 h0 u v (by omega) (by omega) hhu hhv
  · intro h0; obtain ⟨u, v, hu, hv, huv, hhu, hhv⟩ := i6 h0; exact ⟨u, v, by omega, by omega, huv, hhu, hhv⟩
  · intro h0; obtain ⟨x, y⟩ := i7 h0; exact ⟨by omega, y⟩
  · intro u hu hhu
    have : u ≠ k := fun e => hk (e ▸ hhu)
    exact i8 u (by omega) hhu
  · intro h0; obtain ⟨x, y, z, w⟩ := i9 h0; exact ⟨by omega, y, z, w⟩
  · intro h0 h1 u hu hhu hs
    have : u ≠ k := fun e => hk (e ▸ hhu)
    exact i10 h0 h1 u (by omega) hhu hs
  · intro h0 h1; obtain ⟨u, hu, x, y, z⟩ := i11 h0 h1; exact ⟨u, by omega, x, y, z⟩

theorem inv_hit (h f b a t k : Nat) (hi : TallyInv ls bl bf hb af ha h f b a t k) (hk : Hit ls bl k) :
    TallyInv ls bl bf hb af ha (if h < 2 then h + 1 else h) (if h = 0 then k else f)
      (if b < Spec.score ls bl bf hb af ha k then Spec.score ls bl bf hb af ha k else b)
      (if b < Spec.score ls bl bf hb af ha k then k else a)
      (if b < Spec.score ls bl bf hb af ha k then 1
        else if Spec.score ls bl bf hb af ha k = b ∧ t < 2 then t + 1 else t) (k + 1) := by
  obtain ⟨i1, i2, i3, i4, i5, i6, i7, i8, i9, i10, i11⟩ := hi
  have hsl := score_le ls bl bf hb af ha k
  generalize hsc : Spec.score ls bl bf hb af ha k = sc at *
  refine ⟨by split_ifs <;> omega, by split_ifs <;> omega, by split_ifs <;> omega, ?_, ?_, ?_, ?_, ?_, ?_, ?_, ?_⟩
  · intro h0; split_ifs at h0 <;> omega
  · intro h0 u v hu hv hhu hhv
    have hz : h = 0 := by split_ifs at h0 <;> omega
    have eu : u = k := by
      by_contra e; exact i4 hz u (by omega) hhu
    have ev : v = k := by
      by_contra e; exact i4 hz v (by omega) hhv
    omega
  · intro h0
    by_cases h1 : h = 1
    · obtain ⟨x, y⟩ := i7 (by omega)
      exact ⟨f, k, by omega, by omega, by omega, y, hk⟩
    · have h2 : h = 2 := by split_ifs at h0 <;> omega
      obtain ⟨u, v, hu, hv, huv, hhu, hhv⟩ := i6 h2
      exact ⟨u, v, by omega, by omega, huv, hhu, hhv⟩
  · intro h0
    by_cases hz : h = 0
    · simp only [hz, if_true]; exact ⟨by omega, hk⟩
    · simp only [hz, if_false]; obtain ⟨x, y⟩ := i7 (by omega); exact ⟨by omega, y⟩
  · intro u hu hhu
    by_cases e : u = k
    · subst e; rw [hsc]; split_ifs <;> omega
    · have := i8 u (by omega) hhu; split_ifs <;> omega
  · intro h0
    by_cases hlt : b < sc
    · simp only [hlt, if_true]; exact ⟨by omega, hk, hsc, by omega⟩
    · simp only [hlt, if_false] at h0 ⊢
      obtain ⟨x, y, z, w⟩ := i9 h0
      exact ⟨by omega, y, z, by split_ifs <;> omega⟩
  · intro h0 h1 u hu hhu hs
    by_cases hlt : b < sc
    · simp only [hlt, if_true] at hs ⊢
      by_contra e
      have := i8 u (by omega) hhu
      have : u ≠ k := fun e' => e e'
      omega
    · simp only [hlt, if_false] at h0 h1 hs ⊢
      obtain ⟨x, y, z, w⟩ := i9 h0
      have ht1 : t = 1 ∧ sc ≠ b := by split_ifs at h1 with hc <;> omega
      by_cases e : u = k
      · rw [e, hsc] at hs; exact absurd hs ht1.2
      · exact i10 h0 ht1.1 u (by omega) hhu hs
  · intro h0 h1
    by_cases hlt : b < sc
    · simp only [hlt, if_true] at h1; omega
    · simp only [hlt, if_false] at h0 h1 ⊢
      obtain ⟨x, y, z, w⟩ := i9 h0
      by_cases hc : sc = b ∧ t < 2
      · exact ⟨k, by omega, hk, by rw [hsc]; exact hc.1, by omega⟩
      · simp only [hc, if_false] at h1
        obtain ⟨u, hu, p, q, r⟩ := i11 h0 h1
        exact ⟨u, by omega, p, q, r⟩

end Tally

/-! ## The loop and `find` -/

abbrev TI (lines block before after : Slice (alloc.vec.Vec U8)) (hb ha : Bool) (t : Tally) (k : Nat) : Prop :=
  TallyInv (L lines) (L block) (L before) hb (L after) ha t.hits.val t.first.val t.best.val t.at.val t.ties.val k

theorem hit_iff (lines block : Slice (alloc.vec.Vec U8)) (s : Nat) (h : s + block.val.length ≤ lines.val.length) :
    Hit (L lines) (L block) s ↔ seg (L lines) s (s + block.val.length) = L block := by
  simp [Hit, h]

theorem find_loop_spec (lines block before after : Slice (alloc.vec.Vec U8)) (hb ha : Bool)
    (m count : Usize) (t : Tally) (s : Usize)
    (hm : m.val = block.val.length) (hmn : m.val ≤ lines.val.length)
    (hc : count.val = lines.val.length - m.val + 1) (hs : s.val ≤ count.val)
    (hi : TI lines block before after hb ha t s.val) :
    find_loop lines block before hb after ha m count t s ⦃ r => TI lines block before after hb ha r count.val ⦄ := by
  unfold find_loop
  apply loop.spec_decr_nat (fun (st : Tally × Usize) => count.val - st.2.val)
    (fun (st : Tally × Usize) => st.2.val ≤ count.val ∧ TI lines block before after hb ha st.1 st.2.val) _ _ _ _ ⟨hs, hi⟩
  rintro ⟨t, s⟩ ⟨hs, hi⟩
  simp only at hs hi
  unfold find_loop.body
  step*
  split
  all_goals step*
  · -- The lines are at `s`: count the place.
    have hfit : s.val + block.val.length ≤ lines.val.length := by scalar_tac
    have hhit : Hit (L lines) (L block) s.val := (hit_iff lines block s.val hfit).mpr (b_post.mp (by assumption))
    have hinv := inv_hit (L lines) (L block) (L before) hb (L after) ha _ _ _ _ _ _ hi hhit
    rw [← x_post] at hinv
    refine ⟨by scalar_tac, ?_, by scalar_tac⟩
    unfold TI
    rw [s1_post, t1_post1, t1_post2]
    by_cases hlt : t.best.val < x.val
    · obtain ⟨a1, a2, a3⟩ := t1_post3 hlt
      simp only [hlt, if_true] at hinv
      rw [a1, a2, a3]; exact hinv
    · obtain ⟨a1, a2, a3⟩ := t1_post4 (by omega)
      simp only [hlt, if_false] at hinv
      rw [a1, a2, a3]; exact hinv
  · -- No lines at `s`.
    have hfit : s.val + block.val.length ≤ lines.val.length := by scalar_tac
    have hno : ¬ Hit (L lines) (L block) s.val := fun h =>
      (by assumption : ¬b = true) (b_post.mpr ((hit_iff lines block s.val hfit).mp h))
    refine ⟨by scalar_tac, ?_, by scalar_tac⟩
    rw [s1_post]
    exact inv_miss (L lines) (L block) (L before) hb (L after) ha _ _ _ _ _ _ hi hno

/-- After every place: the answer of `result` is some `s` exactly when `s` wins. -/
theorem final_iff (ls bl bf : List (List U8)) (hb : Bool) (af : List (List U8)) (ha : Bool)
    (h f b a t k : Nat) (hi : TallyInv ls bl bf hb af ha h f b a t k)
    (hall : ∀ u, Hit ls bl u → u < k) (s : Nat) :
    (if hb = false ∧ ha = false then (if h = 1 then some f else none)
      else if 0 < b ∧ t = 1 then some a else none) = some s ↔ Wins ls bl bf hb af ha s := by
  obtain ⟨i1, i2, i3, i4, i5, i6, i7, i8, i9, i10, i11⟩ := hi
  by_cases hn : hb = false ∧ ha = false
  · obtain ⟨n1, n2⟩ := hn
    subst n1; subst n2
    simp only [and_self, if_true, Wins, Bool.false_eq_true, or_self, false_implies, and_true,
      forall_const]
    constructor
    · intro e
      split_ifs at e with h1
      simp only [Option.some.injEq] at e
      subst e
      obtain ⟨x, y⟩ := i7 (by omega)
      exact ⟨y, fun u hu => i5 h1 u f (hall u hu) x hu y⟩
    · rintro ⟨hs, huniq⟩
      have hsk := hall s hs
      have h1 : h = 1 := by
        rcases Nat.lt_or_ge h 1 with h0 | h0
        · exact absurd hs (i4 (by omega) s hsk)
        · by_contra hne
          obtain ⟨u, v, -, -, huv, hu, hv⟩ := i6 (by omega)
          exact huv ((huniq u hu).trans (huniq v hv).symm)
      obtain ⟨x, y⟩ := i7 (by omega)
      simp only [h1, if_true, Option.some.injEq]
      exact huniq f y
  · have hor : hb = true ∨ ha = true := by
      cases hb <;> cases ha <;> simp_all
    simp only [hn, if_false]
    constructor
    · intro e
      split_ifs at e with h1
      simp only [Option.some.injEq] at e
      subst e
      obtain ⟨x, y, z, -⟩ := i9 h1.1
      refine ⟨y, fun p q => absurd ⟨p, q⟩ hn, fun _ => ⟨by omega, ?_⟩⟩
      intro u hu hne
      have := i8 u (hall u hu) hu
      have : Spec.score ls bl bf hb af ha u ≠ b := fun e => hne (i10 h1.1 h1.2 u (hall u hu) hu e)
      omega
    · rintro ⟨hs, -, hw⟩
      obtain ⟨hpos, hmax⟩ := hw hor
      have hle := i8 s (hall s hs) hs
      have hb0 : 0 < b := by omega
      obtain ⟨x, y, z, w⟩ := i9 hb0
      have has : a = s := by
        by_contra hne
        have := hmax a y hne
        omega
      have ht : t = 1 := by
        by_contra hne
        obtain ⟨u, hu, p, q, r⟩ := i11 hb0 (by omega)
        have := hmax u p (by rw [← has]; exact r)
        omega
      simp only [hb0, ht, and_self, if_true, has]

@[step]
theorem find_spec (lines block before after : Slice (alloc.vec.Vec U8)) (hb ha : Bool) :
    find lines block before hb after ha ⦃ r => ∀ s : Nat,
      r.map (fun x => x.val) = some s ↔ (L block ≠ [] ∧ Wins (L lines) (L block) (L before) hb (L after) ha s) ⦄ := by
  unfold find
  step*
  · intro s
    simp only [Option.map_none, reduceCtorEq, false_iff, not_and]
    intro hne
    exfalso
    apply hne
    apply List.eq_nil_of_length_eq_zero
    rw [L_length]
    scalar_tac
  · intro s
    simp only [Option.map_none, reduceCtorEq, false_iff, not_and]
    rintro - ⟨⟨hfit, -⟩, -⟩
    simp only [L_length] at hfit
    scalar_tac
  · have hlen : block.val.length ≤ lines.val.length := by scalar_tac
    have h0 : 0 < block.val.length := by scalar_tac
    apply WP.spec_bind (find_loop_spec lines block before after hb ha block.len count _ 0#usize
      (by simp) (by scalar_tac) (by scalar_tac) (by simp)
      (by simpa [TI] using inv_init (L lines) (L block) (L before) hb (L after) ha))
    intro tl htl
    apply WP.spec_mono (result_spec tl hb ha)
    intro r hr s
    have hne : L block ≠ [] := by
      intro e; have := congrArg List.length e; rw [L_length, List.length_nil] at this; omega
    have hall : ∀ u, Hit (L lines) (L block) u → u < count.val := by
      rintro u ⟨hfit, -⟩; simp only [L_length] at hfit; scalar_tac
    have := final_iff (L lines) (L block) (L before) hb (L after) ha _ _ _ _ _ _ htl hall s
    rw [← this, hr]
    simp only [hne, ne_eq, not_false_eq_true, true_and]
    split_ifs <;> simp

end DraftMove.Find
