import LensCheck.Small
import LensCheck.Greedy

/-! # The glob: `part_scan`, `parts_scan` and `matches` -/

open Aeneas Aeneas.Std Result lens_check LensCheck.Spec LensCheck.Small LensCheck.Greedy

namespace LensCheck.Glob

/-- `partMatch` is the plain match with `*` as the star and equal bytes. -/
theorem partMatch_eq : ∀ p s, partMatch p s = gmatch (· == star) (· == ·) p s
  | [], s => by rw [partMatch, g_nil]
  | c :: p, [] => by rw [partMatch, g_cons_nil, partMatch_eq p []]
  | c :: p, d :: s => by
    rw [partMatch, g_cons_cons, partMatch_eq p (d :: s), partMatch_eq (c :: p) s, partMatch_eq p s]
termination_by p s => p.length + s.length

/-- `partsMatch` is the plain match with `**` as the star and `partMatch`. -/
theorem partsMatch_eq : ∀ p s, partsMatch p s = gmatch (· == globstar) partMatch p s
  | [], s => by rw [partsMatch, g_nil]
  | c :: p, [] => by rw [partsMatch, g_cons_nil, partsMatch_eq p []]
  | c :: p, d :: s => by
    rw [partsMatch, g_cons_cons, partsMatch_eq p (d :: s), partsMatch_eq (c :: p) s,
      partsMatch_eq p s]
termination_by p s => p.length + s.length

theorem none_val : NONE.val = Usize.max := by
  unfold NONE; simp [core.num.Usize.MAX]

theorem sl_getElem? {γ : Type} (L : List γ) (a b k : Nat) (_hb : b ≤ L.length) :
    (sl L a b)[k]? = if k < b - a then L[a + k]? else none := by
  unfold sl
  rw [List.getElem?_take]
  split
  · rw [List.getElem?_drop]
  · rfl

theorem sl_length {γ : Type} (L : List γ) (a b : Nat) (hb : b ≤ L.length) :
    (sl L a b).length = b - a := by
  unfold sl; simp; omega

/-! ## `part_scan` -/

section PartScan

variable (pat : Slice U8) (p0 p1 : Usize) (path : Slice U8) (q0 q1 : Usize)

/-- The concrete state stands for the plain state `st`. -/
def Rel (x : Usize × Usize × Usize × Usize) (st : St) (a b : Nat) : Prop :=
  x.1.val = a + st.i ∧ x.2.1.val = b + st.j ∧ x.2.2.2.val = b + st.mark ∧
  match st.star with
  | none => x.2.2.1.val = Usize.max
  | some s => x.2.2.1.val = a + s

theorem part_scan_loop_spec (h1 : p0.val ≤ p1.val) (h2 : p1.val ≤ pat.val.length)
    (h3 : q0.val ≤ q1.val) (h4 : q1.val ≤ path.val.length) (hmax : p1.val < Usize.max)
    (x : Usize × Usize × Usize × Usize) (st : St)
    (hI : Inv (· == star) (· == ·) (sl pat.val p0.val p1.val) (sl path.val q0.val q1.val)
      (gmatch (· == star) (· == ·) (sl pat.val p0.val p1.val) (sl path.val q0.val q1.val)) st)
    (hR : Rel x st p0.val q0.val) :
    part_scan_loop pat p1 path q1 x.1 x.2.1 x.2.2.1 x.2.2.2 ⦃ r =>
      let G := gmatch (· == star) (· == ·) (sl pat.val p0.val p1.val) (sl path.val q0.val q1.val)
      (r.val = Usize.max ∧ G = false) ∨
      (p0.val ≤ r.val ∧ r.val ≤ p1.val ∧ r.val < Usize.max ∧
        G = ((sl pat.val p0.val p1.val).drop (r.val - p0.val)).all (· == star)) ⦄ := by
  unfold part_scan_loop
  apply loop.spec_decr_nat
    (fun (x : Usize × Usize × Usize × Usize) => meas (sl pat.val p0.val p1.val) (sl path.val q0.val q1.val)
      ⟨x.1.val - p0.val, x.2.1.val - q0.val, x.2.2.2.val - q0.val, none⟩)
    (fun (x : Usize × Usize × Usize × Usize) => ∃ st, Inv (· == star) (· == ·) (sl pat.val p0.val p1.val)
      (sl path.val q0.val q1.val)
      (gmatch (· == star) (· == ·) (sl pat.val p0.val p1.val) (sl path.val q0.val q1.val)) st ∧
      Rel x st p0.val q0.val) _ _ _ _ ⟨st, hI, hR⟩
  rintro ⟨i, j, star', mark⟩ ⟨st, hI, hR⟩
  -- What the state means, on the plain lists.
  have hPl : (sl pat.val p0.val p1.val).length = p1.val - p0.val := sl_length _ _ _ h2
  have hSl : (sl path.val q0.val q1.val).length = q1.val - q0.val := sl_length _ _ _ h4
  obtain ⟨hri, hrj, hrm, hrs⟩ := hR
  simp only at hri hrj hrm hrs
  have hIi := hI.1
  have hIj := hI.2.1
  have hIm := hI.2.2.1
  have hPget : i.val < p1.val → (sl pat.val p0.val p1.val)[st.i]? = pat.val[i.val]? := by
    intro hlt
    rw [sl_getElem? _ _ _ _ h2, if_pos (by scalar_tac), hri]
  have hSget : j.val < q1.val → (sl path.val q0.val q1.val)[st.j]? = path.val[j.val]? := by
    intro hlt
    rw [sl_getElem? _ _ _ _ h4, if_pos (by scalar_tac), hrj]
  have e0 : (⟨i.val - p0.val, j.val - q0.val, mark.val - q0.val, none⟩ : St) =
      ⟨st.i, st.j, st.mark, none⟩ := by simp only [St.mk.injEq]; scalar_tac
  -- The star of the state, if any.
  have hsome : star' ≠ NONE → ∃ s, st.star = some s := by
    intro hn
    cases hs : st.star with
    | none =>
      rw [hs] at hrs
      exfalso; apply hn; apply UScalar.eq_of_val_eq; rw [none_val]; exact hrs
    | some s => exact ⟨s, rfl⟩
  have hnone : star' = NONE → st.star = none := by
    intro hn
    cases hs : st.star with
    | none => rfl
    | some s =>
      rw [hs] at hrs
      have := hI.2.2.2
      rw [hs] at this
      have h' : star'.val = Usize.max := by rw [hn, none_val]
      scalar_tac
  unfold part_scan_loop.body
  step*
  · have hjq : j.val < q1.val := by scalar_tac
    have hjS : st.j < (sl path.val q0.val q1.val).length := by scalar_tac
    by_cases hip : i < p1
    · have hip' : i.val < p1.val := by scalar_tac
      simp only [hip, ↓reduceIte]
      step as ⟨c, hc⟩
      have hcP : (sl pat.val p0.val p1.val)[st.i]? = some c := by
        rw [hPget hip', hc]; exact List.getElem?_eq_getElem _
      by_cases hstar : c = 42#u8
      · -- A star.
        simp only [hstar, ↓reduceIte]
        step as ⟨i3, hi3⟩
        have hs : (c == Spec.star) = true := by simp [hstar, Spec.star]
        refine ⟨⟨_, inv_star _ _ _ _ _ st hI c hcP hs, ?_⟩, ?_⟩
        · simp only [Rel]; scalar_tac
        · rw [e0]
          have e1 : (⟨i3.val - p0.val, j.val - q0.val, j.val - q0.val, none⟩ : St) =
              ⟨st.i + 1, st.j, st.j, none⟩ := by simp only [St.mk.injEq]; scalar_tac
          rw [e1]
          exact meas_star _ _ _ _ _ st hI (by scalar_tac)
      · simp only [hstar, ↓reduceIte]
        step as ⟨d, hd⟩
        have hdS : (sl path.val q0.val q1.val)[st.j]? = some d := by
          rw [hSget hjq, hd]; exact List.getElem?_eq_getElem _
        have hs : (c == Spec.star) = false := by
          unfold Spec.star; rw [beq_eq_false_iff_ne]; exact hstar
        by_cases heq : c = d
        · -- The same byte.
          simp only [heq, ↓reduceIte]
          step as ⟨i3, hi3⟩
          step as ⟨j3, hj3⟩
          have hm : (c == d) = true := by simp [heq]
          refine ⟨⟨_, inv_lit _ _ _ _ _ st hI c d hcP hdS hs hm, ?_⟩, ?_⟩
          · simp only [Rel]
            cases hss : st.star with
            | none => simp only [hss] at hrs ⊢; scalar_tac
            | some s => simp only [hss] at hrs ⊢; scalar_tac
          · rw [e0]
            have e1 : (⟨i3.val - p0.val, j3.val - q0.val, mark.val - q0.val, none⟩ : St) =
                ⟨st.i + 1, st.j + 1, st.mark, none⟩ := by simp only [St.mk.injEq]; scalar_tac
            rw [e1]
            exact meas_lit _ _ st (by scalar_tac) hjS
        · -- A miss.
          have hm : (c == d) = false := by simp [heq]
          have hmiss : (sl pat.val p0.val p1.val).length ≤ st.i ∨
              ∃ x y, (sl pat.val p0.val p1.val)[st.i]? = some x ∧
                (sl path.val q0.val q1.val)[st.j]? = some y ∧
                (x == Spec.star) = false ∧ (x == y) = false :=
            Or.inr ⟨c, d, hcP, hdS, hs, hm⟩
          simp only [heq, ↓reduceIte]
          by_cases hn : star' = NONE
          · simp only [hn]
            step*
            left
            exact ⟨none_val, inv_fail _ _ _ _ _ st hI (hnone hn) hjS hmiss⟩
          · obtain ⟨s, hss⟩ := hsome hn
            step*
            have hrs' : star'.val = p0.val + s := by simp only [hss] at hrs; exact hrs
            refine ⟨⟨_, inv_back _ _ _ _ _ st hI s hss hjS hmiss, ?_⟩, ?_⟩
            · simp only [Rel]; scalar_tac
            · rw [e0]
              have e1 : (⟨i2.val - p0.val, mark2.val - q0.val, mark2.val - q0.val, none⟩ : St) =
                  ⟨s + 1, st.mark + 1, st.mark + 1, none⟩ := by simp only [St.mk.injEq]; scalar_tac
              rw [e1]
              exact meas_back _ _ _ _ _ st hI s hss hjS
    · -- The pattern is used up.
      have hip' : p1.val ≤ i.val := by scalar_tac
      have hmiss : (sl pat.val p0.val p1.val).length ≤ st.i ∨
          ∃ x y, (sl pat.val p0.val p1.val)[st.i]? = some x ∧
            (sl path.val q0.val q1.val)[st.j]? = some y ∧
            (x == Spec.star) = false ∧ (x == y) = false := Or.inl (by scalar_tac)
      simp only [hip, ↓reduceIte]
      by_cases hn : star' = NONE
      · simp only [hn]
        step*
        left
        exact ⟨none_val, inv_fail _ _ _ _ _ st hI (hnone hn) hjS hmiss⟩
      · obtain ⟨s, hss⟩ := hsome hn
        step*
        have hrs' : star'.val = p0.val + s := by simp only [hss] at hrs; exact hrs
        refine ⟨⟨_, inv_back _ _ _ _ _ st hI s hss hjS hmiss, ?_⟩, ?_⟩
        · simp only [Rel]; scalar_tac
        · rw [e0]
          have e1 : (⟨i2.val - p0.val, mark2.val - q0.val, mark2.val - q0.val, none⟩ : St) =
              ⟨s + 1, st.mark + 1, st.mark + 1, none⟩ := by simp only [St.mk.injEq]; scalar_tac
          rw [e1]
          exact meas_back _ _ _ _ _ st hI s hss hjS
  · -- The path is used up.
    have hjS : st.j = (sl path.val q0.val q1.val).length := by scalar_tac
    right
    refine ⟨by scalar_tac, by scalar_tac, by scalar_tac, ?_⟩
    have e : i.val - p0.val = st.i := by scalar_tac
    rw [e]
    exact inv_end _ _ _ _ _ st hI hjS

theorem sl_drop {γ : Type} (L : List γ) (a b k : Nat) : (sl L a b).drop k = sl L (a + k) b := by
  unfold sl
  rw [List.drop_take, List.drop_drop]
  congr 1; omega

@[step]
theorem part_matches_spec (h1 : p0.val ≤ p1.val) (h2 : p1.val ≤ pat.val.length)
    (h3 : q0.val ≤ q1.val) (h4 : q1.val ≤ path.val.length) (hmax : p1.val < Usize.max) :
    part_matches pat p0 p1 path q0 q1 ⦃ r =>
      r = partMatch (sl pat.val p0.val p1.val) (sl path.val q0.val q1.val) ⦄ := by
  unfold part_matches part_scan
  have hR : Rel (p0, q0, NONE, q0) ⟨0, 0, 0, none⟩ p0.val q0.val := by
    simp only [Rel, Nat.add_zero, none_val, and_self]
  step with part_scan_loop_spec pat p0 p1 path q0 q1 h1 h2 h3 h4 hmax _ _ (inv_start _ _ _ _) hR as ⟨rs, rs_post⟩
  rw [partMatch_eq]
  rcases rs_post with ⟨hr, hG⟩ | ⟨hr0, hr1, hrm, hG⟩
  · have : rs = NONE := by apply UScalar.eq_of_val_eq; rw [none_val]; exact hr
    simp only [this, ↓reduceIte]
    exact hG.symm
  · have : rs ≠ NONE := by intro h; rw [h, none_val] at hrm; omega
    simp only [this, ↓reduceIte]
    step*
    rw [hG, sl_drop, r_post]
    have e : p0.val + (rs.val - p0.val) = rs.val := by omega
    rw [e]

end PartScan

/-! ## `parts_scan` and `matches` -/

section PartsScan

variable (pat : Slice U8) (ps pe : Slice Usize) (path : Slice U8) (qs qe : Slice Usize)

theorem parts_scan_loop_spec (hP : PartsOf pat.val ps.val pe.val) (hQ : PartsOf path.val qs.val qe.val)
    (hpat : pat.val.length < Usize.max) (hps : ps.val.length < Usize.max)
    (x : Usize × Usize × Usize × Usize) (st : St)
    (hI : Inv (· == globstar) partMatch (pat.val.splitOn slash) (path.val.splitOn slash)
      (gmatch (· == globstar) partMatch (pat.val.splitOn slash) (path.val.splitOn slash)) st)
    (hR : Rel x st 0 0) :
    parts_scan_loop pat ps pe path qs qe x.1 x.2.1 x.2.2.1 x.2.2.2 ⦃ r =>
      let G := gmatch (· == globstar) partMatch (pat.val.splitOn slash) (path.val.splitOn slash)
      (r.val = Usize.max ∧ G = false) ∨
      (r.val ≤ ps.val.length ∧ r.val < Usize.max ∧
        G = ((pat.val.splitOn slash).drop r.val).all (· == globstar)) ⦄ := by
  have hPl : (pat.val.splitOn slash).length = ps.val.length := hP.1.symm
  have hSl : (path.val.splitOn slash).length = qs.val.length := hQ.1.symm
  have hpe := hP.2.1
  have hqe := hQ.2.1
  unfold parts_scan_loop
  apply loop.spec_decr_nat
    (fun (x : Usize × Usize × Usize × Usize) => meas (pat.val.splitOn slash) (path.val.splitOn slash)
      ⟨x.1.val, x.2.1.val, x.2.2.2.val, none⟩)
    (fun (x : Usize × Usize × Usize × Usize) => ∃ st, Inv (· == globstar) partMatch
      (pat.val.splitOn slash) (path.val.splitOn slash)
      (gmatch (· == globstar) partMatch (pat.val.splitOn slash) (path.val.splitOn slash)) st ∧
      Rel x st 0 0) _ _ _ _ ⟨st, hI, hR⟩
  rintro ⟨i, j, star', mark⟩ ⟨st, hI, hR⟩
  obtain ⟨hri, hrj, hrm, hrs⟩ := hR
  simp only [Nat.zero_add] at hri hrj hrm hrs
  have hIi := hI.1
  have hIj := hI.2.1
  have hIm := hI.2.2.1
  have e0 : (⟨i.val, j.val, mark.val, none⟩ : St) = ⟨st.i, st.j, st.mark, none⟩ := by
    simp only [St.mk.injEq]; scalar_tac
  have hsome : star' ≠ NONE → ∃ s, st.star = some s := by
    intro hn
    cases hs : st.star with
    | none =>
      rw [hs] at hrs
      exfalso; apply hn; apply UScalar.eq_of_val_eq; rw [none_val]; exact hrs
    | some s => exact ⟨s, rfl⟩
  have hnone : star' = NONE → st.star = none := by
    intro hn
    cases hs : st.star with
    | none => rfl
    | some s =>
      rw [hs] at hrs
      have := hI.2.2.2
      rw [hs] at this
      have h' : star'.val = Usize.max := by rw [hn, none_val]
      scalar_tac
  unfold parts_scan_loop.body
  step*
  · have hjS : st.j < (path.val.splitOn slash).length := by scalar_tac
    obtain ⟨qa, qb, hqa, hqb, hqab, hqbl, hqsp⟩ := parts_at _ _ _ hQ j.val (by scalar_tac)
    by_cases hip : i < ps.len
    · simp only [hip, ↓reduceIte]
      obtain ⟨pa, pb, hpa, hpb, hpab, hpbl, hpsp⟩ := parts_at _ _ _ hP i.val (by scalar_tac)
      step as ⟨i4, hi4⟩
      step as ⟨i5, hi5⟩
      have e4 : i4 = pa := by rw [hi4]; rw [List.getElem?_eq_getElem (by scalar_tac)] at hpa; simpa using hpa
      have e5 : i5 = pb := by rw [hi5]; rw [List.getElem?_eq_getElem (by scalar_tac)] at hpb; simpa using hpb
      subst e4 e5
      have hcP : (pat.val.splitOn slash)[st.i]? = some (sl pat.val i4.val i5.val) := by
        rw [← hri]; exact hpsp
      step as ⟨b, hb⟩
      by_cases hstar : b = true
      · -- A `**` part.
        simp only [hstar, ↓reduceIte]
        step as ⟨i6, hi6⟩
        have hs : (sl pat.val i4.val i5.val == globstar) = true := by simpa using hb.mp hstar
        refine ⟨⟨_, inv_star _ _ _ _ _ st hI _ hcP hs, ?_⟩, ?_⟩
        · simp only [Rel]; scalar_tac
        · rw [e0]
          have e1 : (⟨i6.val, j.val, j.val, none⟩ : St) = ⟨st.i + 1, st.j, st.j, none⟩ := by
            simp only [St.mk.injEq]; scalar_tac
          rw [e1]
          exact meas_star _ _ _ _ _ st hI (by scalar_tac)
      · have hs : (sl pat.val i4.val i5.val == globstar) = false := by
          rw [beq_eq_false_iff_ne]; intro h; exact hstar (hb.mpr h)
        simp only [hstar, Bool.false_eq_true, ↓reduceIte]
        step as ⟨i6, hi6⟩
        step as ⟨i7, hi7⟩
        have e6 : i6 = qa := by rw [hi6]; rw [List.getElem?_eq_getElem (by scalar_tac)] at hqa; simpa using hqa
        have e7 : i7 = qb := by rw [hi7]; rw [List.getElem?_eq_getElem (by scalar_tac)] at hqb; simpa using hqb
        subst e6 e7
        have hdS : (path.val.splitOn slash)[st.j]? = some (sl path.val i6.val i7.val) := by
          rw [← hrj]; exact hqsp
        step as ⟨b1, hb1⟩
        by_cases hm : b1 = true
        · -- The part matches.
          simp only [hm, ↓reduceIte]
          step as ⟨i10, hi10⟩
          step as ⟨j2, hj2⟩
          have hm' : partMatch (sl pat.val i4.val i5.val) (sl path.val i6.val i7.val) = true := by
            rw [← hb1]; exact hm
          refine ⟨⟨_, inv_lit _ _ _ _ _ st hI _ _ hcP hdS hs hm', ?_⟩, ?_⟩
          · simp only [Rel]
            cases hss : st.star with
            | none => simp only [hss] at hrs ⊢; scalar_tac
            | some s => simp only [hss] at hrs ⊢; scalar_tac
          · rw [e0]
            have e1 : (⟨i10.val, j2.val, mark.val, none⟩ : St) = ⟨st.i + 1, st.j + 1, st.mark, none⟩ := by
              simp only [St.mk.injEq]; scalar_tac
            rw [e1]
            exact meas_lit _ _ st (by scalar_tac) hjS
        · -- A miss.
          have hm' : partMatch (sl pat.val i4.val i5.val) (sl path.val i6.val i7.val) = false := by
            rw [← hb1]; simpa using hm
          have hmiss : (pat.val.splitOn slash).length ≤ st.i ∨
              ∃ x y, (pat.val.splitOn slash)[st.i]? = some x ∧
                (path.val.splitOn slash)[st.j]? = some y ∧
                (x == globstar) = false ∧ partMatch x y = false :=
            Or.inr ⟨_, _, hcP, hdS, hs, hm'⟩
          simp only [hm, Bool.false_eq_true, ↓reduceIte]
          by_cases hn : star' = NONE
          · simp only [hn]
            step*
            left
            exact ⟨none_val, inv_fail _ _ _ _ _ st hI (hnone hn) hjS hmiss⟩
          · obtain ⟨s, hss⟩ := hsome hn
            step*
            have hrs' : star'.val = s := by simp only [hss] at hrs; exact hrs
            refine ⟨⟨_, inv_back _ _ _ _ _ st hI s hss hjS hmiss, ?_⟩, ?_⟩
            · simp only [Rel]; scalar_tac
            · rw [e0]
              have e1 : (⟨i4.val, mark2.val, mark2.val, none⟩ : St) =
                  ⟨s + 1, st.mark + 1, st.mark + 1, none⟩ := by simp only [St.mk.injEq]; scalar_tac
              rw [e1]
              exact meas_back _ _ _ _ _ st hI s hss hjS
    · -- The pattern is used up.
      have hmiss : (pat.val.splitOn slash).length ≤ st.i ∨
          ∃ x y, (pat.val.splitOn slash)[st.i]? = some x ∧
            (path.val.splitOn slash)[st.j]? = some y ∧
            (x == globstar) = false ∧ partMatch x y = false := Or.inl (by scalar_tac)
      simp only [hip, ↓reduceIte]
      by_cases hn : star' = NONE
      · simp only [hn]
        step*
        left
        exact ⟨none_val, inv_fail _ _ _ _ _ st hI (hnone hn) hjS hmiss⟩
      · obtain ⟨s, hss⟩ := hsome hn
        step*
        have hrs' : star'.val = s := by simp only [hss] at hrs; exact hrs
        refine ⟨⟨_, inv_back _ _ _ _ _ st hI s hss hjS hmiss, ?_⟩, ?_⟩
        · simp only [Rel]; scalar_tac
        · rw [e0]
          have e1 : (⟨i4.val, mark2.val, mark2.val, none⟩ : St) =
              ⟨s + 1, st.mark + 1, st.mark + 1, none⟩ := by simp only [St.mk.injEq]; scalar_tac
          rw [e1]
          exact meas_back _ _ _ _ _ st hI s hss hjS
  · -- The path is used up.
    have hjS : st.j = (path.val.splitOn slash).length := by scalar_tac
    right
    refine ⟨by scalar_tac, by scalar_tac, ?_⟩
    rw [hri]
    exact inv_end _ _ _ _ _ st hI hjS

end PartsScan

@[simp] theorem deref_val {T : Type} (v : alloc.vec.Vec T) : (alloc.vec.Vec.deref v).val = v.val := rfl

/-- **L1.** `matches` decides the glob. -/
@[step]
theorem matches_spec (pat path : Slice U8) (hpat : pat.val.length + 2 ≤ Usize.max)
    (hpath : path.val.length + 1 ≤ Usize.max) :
    «matches» pat path ⦃ r => r = globMatch pat.val path.val ⦄ := by
  unfold «matches» parts_scan
  step as ⟨ps, pe, hP, hPl⟩
  step as ⟨qs, qe, hQ, _⟩
  have hR : Rel (0#usize, 0#usize, NONE, 0#usize) ⟨0, 0, 0, none⟩ 0 0 := by
    simp only [Rel, Nat.add_zero, none_val]; simp
  have hP' : PartsOf pat.val (alloc.vec.Vec.deref ps).val (alloc.vec.Vec.deref pe).val := by
    simpa using hP
  have hQ' : PartsOf path.val (alloc.vec.Vec.deref qs).val (alloc.vec.Vec.deref qe).val := by
    simpa using hQ
  have hps : (alloc.vec.Vec.deref ps).val.length < Usize.max := by simp; omega
  step with parts_scan_loop_spec pat _ _ path _ _ hP' hQ' (by omega) hps _ _ (inv_start _ _ _ _) hR
    as ⟨rs, rs_post⟩
  unfold globMatch
  rw [partsMatch_eq]
  rcases rs_post with ⟨hr, hG⟩ | ⟨hr1, hrm, hG⟩
  · have : rs = NONE := by apply UScalar.eq_of_val_eq; rw [none_val]; exact hr
    simp only [this, ↓reduceIte]
    exact hG.symm
  · have : rs ≠ NONE := by intro h; rw [h, none_val] at hrm; omega
    simp only [this, ↓reduceIte]
    step*


end LensCheck.Glob
