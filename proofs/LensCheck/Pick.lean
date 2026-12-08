import LensCheck.Glob

/-! # Which lenses run, folders, sites and answers -/

open Aeneas Aeneas.Std Result lens_check LensCheck.Spec LensCheck.Small LensCheck.Glob

namespace LensCheck.Pick

/-- Some item of `L` has `Q`, said with indexes. -/
theorem exists_mem_iff {γ : Type} (L : List γ) (Q : γ → Prop) :
    (∃ x ∈ L, Q x) ↔ ∃ (j : Nat) (x : γ), L[j]? = some x ∧ Q x := by
  constructor
  · rintro ⟨x, hx, hq⟩
    obtain ⟨j, hj⟩ := List.mem_iff_getElem?.mp hx
    exact ⟨j, x, hj, hq⟩
  · rintro ⟨j, x, hj, hq⟩
    exact ⟨x, List.mem_iff_getElem?.mpr ⟨j, hj⟩, hq⟩

/-- The loop invariant of a search: no item before `k` has `Q`. -/
theorem search_done {γ : Type} (L : List γ) (Q : γ → Prop) (k : Nat) (hk : L.length ≤ k)
    (h : ∀ j < k, ∀ x, L[j]? = some x → ¬ Q x) : ¬ ∃ x ∈ L, Q x := by
  rw [exists_mem_iff]
  rintro ⟨j, x, hj, hq⟩
  have : j < L.length := by
    by_contra hc
    rw [List.getElem?_eq_none (by omega)] at hj
    simp at hj
  exact h j (by omega) x hj hq

theorem search_step {γ : Type} (L : List γ) (Q : γ → Prop) (k : Nat) (hk : k < L.length)
    (h : ∀ j < k, ∀ x, L[j]? = some x → ¬ Q x) (hq : ¬ Q L[k]) :
    ∀ j < k + 1, ∀ x, L[j]? = some x → ¬ Q x := by
  intro j hj x hx
  by_cases hjk : j < k
  · exact h j hjk x hx
  · have : j = k := by omega
    subst this
    rw [List.getElem?_eq_getElem hk] at hx
    simp only [Option.some.injEq] at hx
    rw [← hx]; exact hq

@[step]
theorem has_repo_spec (repos : Slice (alloc.vec.Vec U8)) (repo : Slice U8) :
    has_repo repos repo ⦃ r => (r = true ↔ ∃ x ∈ repos.val, SameCi x.val repo.val) ⦄ := by
  unfold has_repo has_repo_loop
  apply loop.spec_decr_nat (fun k => repos.val.length - k.val)
    (fun k => k.val ≤ repos.val.length ∧
      ∀ j < k.val, ∀ x, repos.val[j]? = some x → ¬ SameCi x.val repo.val) _ _ _ _
    ⟨by simp, fun j hj => absurd hj (by simp)⟩
  rintro k ⟨hk, hall⟩
  unfold has_repo_loop.body
  step*
  · simp only [true_iff]
    have hkl : k.val < repos.val.length := by scalar_tac
    refine ⟨_, List.getElem_mem hkl, ?_⟩
    rw [← v_post]
    simpa using b_post.mp (by assumption)
  · refine ⟨by scalar_tac, ?_, by scalar_tac⟩
    have := search_step repos.val (fun x => SameCi x.val repo.val) k.val (by scalar_tac) hall (by
      rw [← v_post]; intro h; apply (by assumption : ¬ b = true); rw [b_post]; simpa using h)
    intro j hj
    exact this j (by scalar_tac)
  · simp only [Bool.false_eq_true, false_iff]
    exact search_done _ _ k.val (by scalar_tac) hall

@[step]
theorem any_file_spec (pat : Slice U8) (files : Slice (alloc.vec.Vec U8))
    (hpat : pat.val.length + 2 ≤ Usize.max) (hf : ∀ f ∈ files.val, f.val.length + 1 ≤ Usize.max) :
    any_file pat files ⦃ r => (r = true ↔ ∃ f ∈ files.val, globMatch pat.val f.val = true) ⦄ := by
  unfold any_file any_file_loop
  apply loop.spec_decr_nat (fun k => files.val.length - k.val)
    (fun k => k.val ≤ files.val.length ∧
      ∀ j < k.val, ∀ x, files.val[j]? = some x → ¬ globMatch pat.val x.val = true) _ _ _ _
    ⟨by simp, fun j hj => absurd hj (by simp)⟩
  rintro k ⟨hk, hall⟩
  unfold any_file_loop.body
  by_cases hlt : k.val < files.val.length
  · have hfk : files.val[k.val].val.length + 1 ≤ Usize.max := hf _ (List.getElem_mem hlt)
    have hlt' : k < files.len := by scalar_tac
    simp only [hlt', ↓reduceIte]
    step as ⟨v, v_post⟩
    have hv : (alloc.vec.Vec.deref v).val.length + 1 ≤ Usize.max := by rw [v_post]; simpa using hfk
    step*
    · refine iff_of_true trivial ⟨_, List.getElem_mem hlt, ?_⟩
      rw [← v_post, ← (by assumption : b1 = true), b1_post]
      rfl
    · refine ⟨by scalar_tac, ?_, by scalar_tac⟩
      have := search_step files.val (fun x => globMatch pat.val x.val = true) k.val hlt hall (by
        rw [← v_post]; intro h; apply (by assumption : ¬ b1 = true); rw [b1_post]; simpa using h)
      intro j hj
      exact this j (by scalar_tac)
  · step*
    simp only [Bool.false_eq_true, false_iff]
    exact search_done _ _ k.val (by scalar_tac) hall

@[step]
theorem wakes_spec (when files : Slice (alloc.vec.Vec U8))
    (hw : ∀ w ∈ when.val, w.val.length + 2 ≤ Usize.max)
    (hf : ∀ f ∈ files.val, f.val.length + 1 ≤ Usize.max) :
    wakes when files ⦃ r => (r = true ↔
      when.val = [] ∨ ∃ w ∈ when.val, ∃ f ∈ files.val, globMatch w.val f.val = true) ⦄ := by
  unfold wakes wakes_loop
  step*
  · simp_all
  · have hne : when.val ≠ [] := by
      intro h; apply (by assumption : ¬ b = true); simp_all
    simp only [hne, false_or]
    apply loop.spec_decr_nat (fun k => when.val.length - k.val)
      (fun k => k.val ≤ when.val.length ∧
        ∀ j < k.val, ∀ x, when.val[j]? = some x →
          ¬ ∃ f ∈ files.val, globMatch x.val f.val = true) _ _ _ _
      ⟨by simp, fun j hj => absurd hj (by simp)⟩
    rintro k ⟨hk, hall⟩
    unfold wakes_loop.body
    by_cases hlt : k.val < when.val.length
    · have hwk : when.val[k.val].val.length + 2 ≤ Usize.max := hw _ (List.getElem_mem hlt)
      have hlt' : k < when.len := by scalar_tac
      simp only [hlt', ↓reduceIte]
      step as ⟨v, v_post⟩
      have hv : (alloc.vec.Vec.deref v).val.length + 2 ≤ Usize.max := by rw [v_post]; simpa using hwk
      step*
      · refine iff_of_true trivial ⟨_, List.getElem_mem hlt, ?_⟩
        rw [← v_post]
        exact b_post.mp (by assumption)
      · refine ⟨by scalar_tac, ?_, by scalar_tac⟩
        have := search_step when.val (fun x => ∃ f ∈ files.val, globMatch x.val f.val = true) k.val hlt
          hall (by
            rw [← v_post]; intro h; apply (by assumption : ¬ b = true); rw [b_post]; exact h)
        intro j hj
        exact this j (by scalar_tac)
    · step*
      simp only [Bool.false_eq_true, false_iff]
      exact search_done _ _ k.val (by scalar_tac) hall

/-- The side condition of L1 and L2: a pattern has at most `Usize.max - 2` bytes and a
path at most `Usize.max - 1`. A `Vec<u8>` takes at least one byte for each, so this
always holds in practice. -/
def Small (when files : List (List U8)) : Prop :=
  (∀ w ∈ when, w.length + 2 ≤ Usize.max) ∧ (∀ f ∈ files, f.length + 1 ≤ Usize.max)

@[step]
theorem runs_spec (l : LensIn) (repo : Slice U8) (files : Slice (alloc.vec.Vec U8))
    (hs : Small (l.when.val.map (·.val)) (files.val.map (·.val))) :
    runs l repo files ⦃ r => (r = true ↔ RunsL l repo.val (files.val.map (·.val))) ⦄ := by
  obtain ⟨hw, hf⟩ := hs
  have hw' : ∀ w ∈ (alloc.vec.Vec.deref l.when).val, w.val.length + 2 ≤ Usize.max := by
    intro w hm; exact hw _ (List.mem_map_of_mem (f := fun (x : alloc.vec.Vec U8) => x.val) (by simpa using hm))
  have hf' : ∀ f ∈ files.val, f.val.length + 1 ≤ Usize.max := by
    intro f hm; exact hf _ (List.mem_map_of_mem (f := fun (x : alloc.vec.Vec U8) => x.val) hm)
  unfold runs RunsL Runs
  step*
  · have hon : ¬ l.pr_on = true := by assumption
    have hoff : ¬ l.pr_off = true := by assumption
    have hb : b = true := by assumption
    simp only [deref_val] at b_post r_post
    simp only [false_or, r_post, List.map_eq_nil_iff, List.mem_map,
      exists_exists_and_eq_and]
    constructor
    · intro h; exact ⟨b_post.mp hb, h⟩
    · intro h; exact h.2
  · have hon : ¬ l.pr_on = true := by assumption
    have hb : ¬ b = true := by assumption
    simp only [deref_val] at b_post
    simp only [false_or, Bool.false_eq_true, false_iff, not_and, List.mem_map,
      exists_exists_and_eq_and]
    intro h
    exact absurd (b_post.mpr h) hb

/-- **L2.** -/
@[step]
theorem picks_spec (lenses : Slice LensIn) (repo : Slice U8) (files : Slice (alloc.vec.Vec U8))
    (hs : ∀ l ∈ lenses.val, Small (l.when.val.map (·.val)) (files.val.map (·.val))) :
    picks lenses repo files ⦃ out => out.val.length = lenses.val.length ∧
      ∀ (k : Nat) (l : LensIn), lenses.val[k]? = some l →
        ∃ b, out.val[k]? = some b ∧ (b = true ↔ RunsL l repo.val (files.val.map (·.val))) ⦄ := by
  unfold picks picks_loop
  apply loop.spec_decr_nat (fun (x : alloc.vec.Vec Bool × Usize) => lenses.val.length - x.2.val)
    (fun (x : alloc.vec.Vec Bool × Usize) => x.1.val.length = x.2.val ∧ x.2.val ≤ lenses.val.length ∧
      ∀ (k : Nat) (l : LensIn), k < x.2.val → lenses.val[k]? = some l →
        ∃ b, x.1.val[k]? = some b ∧ (b = true ↔ RunsL l repo.val (files.val.map (·.val)))) _ _ _ _
    ⟨by simp, by simp, fun k l hk => absurd hk (by simp)⟩
  rintro ⟨out, k⟩ ⟨hlen, hk, hall⟩
  simp only at hlen hk hall
  unfold picks_loop.body
  by_cases hlt : k.val < lenses.val.length
  · have hlt' : k < lenses.len := by scalar_tac
    have hsk := hs _ (List.getElem_mem hlt)
    have hol : out.val.length < Usize.max := by scalar_tac
    simp only [hlt', ↓reduceIte]
    step as ⟨li, li_post⟩
    have hsk' : Small (li.when.val.map (·.val)) (files.val.map (·.val)) := by rw [li_post]; exact hsk
    step as ⟨b, b_post⟩
    step as ⟨out1, out1_post⟩
    step as ⟨k1, k1_post⟩
    refine ⟨by rw [out1_post]; simp; scalar_tac, by scalar_tac, fun k' l hk' hl => ?_, by scalar_tac⟩
    by_cases hkk : k' < k.val
    · obtain ⟨b', hb', hr⟩ := hall k' l hkk hl
      refine ⟨b', ?_, hr⟩
      rw [out1_post, List.getElem?_append_left (by omega)]; exact hb'
    · have : k' = k.val := by scalar_tac
      subst this
      rw [List.getElem?_eq_getElem hlt] at hl
      simp only [Option.some.injEq] at hl
      rw [← li_post] at hl
      subst hl
      refine ⟨b, ?_, b_post⟩
      rw [out1_post, List.getElem?_append_right (by omega), hlen]
      simp
  · have hlt' : ¬ k < lenses.len := by scalar_tac
    simp only [hlt', ↓reduceIte]
    step*
    refine ⟨by scalar_tac, fun k' l hl => hall k' l ?_ hl⟩
    by_contra hc
    rw [List.getElem?_eq_none (by scalar_tac)] at hl
    simp at hl

theorem count_take_succ (L : List (List U8)) (x : List U8) (k : Nat) (hk : k < L.length) :
    (L.take (k + 1)).count x = (L.take k).count x + (if L[k] = x then 1 else 0) := by
  rw [List.take_add_one, List.getElem?_eq_getElem hk, Option.toList_some, List.count_append,
    List.count_singleton]
  simp [beq_iff_eq]

@[step]
theorem count_spec (list : Slice (alloc.vec.Vec U8)) (id : Slice U8) :
    count list id ⦃ n => n.val = (list.val.map (·.val)).count id.val ⦄ := by
  unfold count count_loop
  apply loop.spec_decr_nat (fun (x : Usize × Usize) => list.val.length - x.2.val)
    (fun (x : Usize × Usize) => x.2.val ≤ list.val.length ∧
      x.1.val = ((list.val.map (·.val)).take x.2.val).count id.val) _ _ _ _
    ⟨by simp, by simp⟩
  rintro ⟨n, k⟩ ⟨hk, hn⟩
  simp only at hk hn
  have hnk : n.val ≤ k.val := by
    rw [hn]
    exact le_trans (List.count_le_length) (by simp)
  unfold count_loop.body
  by_cases hlt : k.val < list.val.length
  · have hlt' : k < list.len := by scalar_tac
    simp only [hlt', ↓reduceIte]
    step as ⟨v, v_post⟩
    have hvl : (alloc.vec.Vec.len v).val ≤ (alloc.vec.Vec.deref v).val.length := by simp
    have hil : (Slice.len id).val ≤ id.val.length := by simp
    step as ⟨b, b_post⟩
    have hm : (list.val.map (·.val))[k.val]'(by simp; exact hlt) = v.val := by simp [v_post]
    have hb : b = true ↔ v.val = id.val := by
      rw [b_post]; simp [sl]
    by_cases hbt : b = true
    · simp only [hbt, ↓reduceIte]
      step as ⟨n1, n1_post⟩
      step as ⟨k1, k1_post⟩
      refine ⟨by scalar_tac, ?_, by scalar_tac⟩
      rw [n1_post, k1_post, count_take_succ _ _ _ (by simp; exact hlt), hm, if_pos (hb.mp hbt), hn]
    · simp only [hbt, Bool.false_eq_true, ↓reduceIte]
      step as ⟨k1, k1_post⟩
      refine ⟨by scalar_tac, ?_, by scalar_tac⟩
      rw [k1_post, count_take_succ _ _ _ (by simp; exact hlt), hm,
        if_neg (fun h => hbt (hb.mpr h)), hn, Nat.add_zero]
  · have hlt' : ¬ k < list.len := by scalar_tac
    simp only [hlt', ↓reduceIte]
    step*
    rw [hn, List.take_of_length_le (by simp; scalar_tac)]

@[step]
theorem each_once_spec (ran entries : Slice (alloc.vec.Vec U8)) :
    each_once ran entries ⦃ r => (r = true ↔
      ∀ x ∈ ran.val.map (·.val), (entries.val.map (·.val)).count x = 1) ⦄ := by
  unfold each_once each_once_loop
  apply loop.spec_decr_nat (fun k => ran.val.length - k.val)
    (fun k => k.val ≤ ran.val.length ∧
      ∀ j < k.val, ∀ x, ran.val[j]? = some x → (entries.val.map (·.val)).count x.val = 1) _ _ _ _
    ⟨by simp, fun j hj => absurd hj (by simp)⟩
  rintro k ⟨hk, hall⟩
  unfold each_once_loop.body
  by_cases hlt : k.val < ran.val.length
  · have hlt' : k < ran.len := by scalar_tac
    simp only [hlt', ↓reduceIte]
    step*
    · simp only [Bool.false_eq_true, false_iff, not_forall]
      refine ⟨_, List.mem_map_of_mem (List.getElem_mem hlt), ?_⟩
      rw [← v_post]
      intro h
      have hne : i1 ≠ 1#usize := by simpa using (by assumption : (i1 != 1#usize) = true)
      apply hne; apply UScalar.eq_of_val_eq
      rw [i1_post]; simpa using h
    · refine ⟨by scalar_tac, fun j hj x hx => ?_, by scalar_tac⟩
      by_cases hjk : j < k.val
      · exact hall j hjk x hx
      · have : j = k.val := by scalar_tac
        subst this
        rw [List.getElem?_eq_getElem hlt] at hx
        simp only [Option.some.injEq] at hx
        rw [← hx, ← v_post]
        have hne : i1.val = 1 := by simpa using (by assumption : ¬ (i1 != 1#usize) = true)
        rw [i1_post] at hne; simpa using hne
  · have hlt' : ¬ k < ran.len := by scalar_tac
    simp only [hlt', ↓reduceIte]
    step*
    simp only [true_iff, List.mem_map]
    rintro _ ⟨x, hx, rfl⟩
    obtain ⟨j, hj⟩ := List.mem_iff_getElem?.mp hx
    have : j < ran.val.length := by
      by_contra hc; rw [List.getElem?_eq_none (by omega)] at hj; simp at hj
    exact hall j (by scalar_tac) x hj

@[step]
theorem all_ran_spec (xs ran : Slice (alloc.vec.Vec U8)) :
    all_ran xs ran ⦃ r => (r = true ↔ ∀ x ∈ xs.val.map (·.val), x ∈ ran.val.map (·.val)) ⦄ := by
  unfold all_ran all_ran_loop
  apply loop.spec_decr_nat (fun k => xs.val.length - k.val)
    (fun k => k.val ≤ xs.val.length ∧
      ∀ j < k.val, ∀ x, xs.val[j]? = some x → x.val ∈ ran.val.map (·.val)) _ _ _ _
    ⟨by simp, fun j hj => absurd hj (by simp)⟩
  rintro k ⟨hk, hall⟩
  unfold all_ran_loop.body
  by_cases hlt : k.val < xs.val.length
  · have hlt' : k < xs.len := by scalar_tac
    simp only [hlt', ↓reduceIte]
    step*
    · simp only [Bool.false_eq_true, false_iff, not_forall]
      refine ⟨_, List.mem_map_of_mem (List.getElem_mem hlt), ?_⟩
      rw [← v_post, ← List.count_pos_iff]
      have := (by assumption : i1 = 0#usize)
      have h0 : i1.val = 0 := by rw [this]; rfl
      rw [i1_post] at h0
      simp only [deref_val] at h0
      omega
    · refine ⟨by scalar_tac, fun j hj x hx => ?_, by scalar_tac⟩
      by_cases hjk : j < k.val
      · exact hall j hjk x hx
      · have : j = k.val := by scalar_tac
        subst this
        rw [List.getElem?_eq_getElem hlt] at hx
        simp only [Option.some.injEq] at hx
        rw [← hx, ← v_post, ← List.count_pos_iff]
        have := (by assumption : ¬ i1 = 0#usize)
        have h0 : i1.val ≠ 0 := by intro h; apply this; apply UScalar.eq_of_val_eq; rw [h]; rfl
        rw [i1_post] at h0
        simp only [deref_val] at h0
        omega
  · have hlt' : ¬ k < xs.len := by scalar_tac
    simp only [hlt', ↓reduceIte]
    step*
    simp only [true_iff, List.mem_map]
    rintro _ ⟨x, hx, rfl⟩
    obtain ⟨j, hj⟩ := List.mem_iff_getElem?.mp hx
    have : j < xs.val.length := by
      by_contra hc; rw [List.getElem?_eq_none (by omega)] at hj; simp at hj
    have := hall j (by scalar_tac) x hj
    simpa using this

/-- **L4.** -/
@[step]
theorem answers_ok_spec (ran entries notes : Slice (alloc.vec.Vec U8)) :
    answers_ok ran entries notes ⦃ r => (r = true ↔
      AnswersOk (ran.val.map (·.val)) (entries.val.map (·.val)) (notes.val.map (·.val))) ⦄ := by
  unfold answers_ok AnswersOk
  step*

@[step]
theorem plain_path_spec (p : Slice U8) (hp : p.val.length < Usize.max) :
    plain_path p ⦃ r => (r = true ↔ [dot, dot] ∉ p.val.splitOn slash ∧ 0#u8 ∉ p.val) ⦄ := by
  unfold plain_path
  step*

theorem folder_ok_loop_spec (folder : Slice U8) (roots : Slice (alloc.vec.Vec U8)) :
    folder_ok_loop folder roots 0#usize ⦃ r => (r = true ↔ ∃ x ∈ roots.val, Under folder.val x.val) ⦄ := by
  unfold folder_ok_loop
  apply loop.spec_decr_nat (fun k => roots.val.length - k.val)
    (fun k => k.val ≤ roots.val.length ∧
      ∀ j < k.val, ∀ x, roots.val[j]? = some x → ¬ Under folder.val x.val) _ _ _ _
    ⟨by simp, fun j hj => absurd hj (by simp)⟩
  rintro k ⟨hk, hall⟩
  unfold folder_ok_loop.body
  step*
  · simp only [true_iff]
    have hkl : k.val < roots.val.length := by scalar_tac
    refine ⟨_, List.getElem_mem hkl, ?_⟩
    rw [← v_post]
    simpa using b_post.mp (by assumption)
  · refine ⟨by scalar_tac, ?_, by scalar_tac⟩
    have := search_step roots.val (fun x => Under folder.val x.val) k.val (by scalar_tac) hall (by
      rw [← v_post]; intro h; apply (by assumption : ¬ b = true); rw [b_post]; simpa using h)
    intro j hj
    exact this j (by scalar_tac)
  · simp only [Bool.false_eq_true, false_iff]
    exact search_done _ _ k.val (by scalar_tac) hall

/-- **L3**, folders. -/
@[step]
theorem folder_ok_spec (folder : Slice U8) (roots : Slice (alloc.vec.Vec U8))
    (hf : folder.val.length < Usize.max) :
    folder_ok folder roots ⦃ r => (r = true ↔ FolderOk folder.val (roots.val.map (·.val))) ⦄ := by
  unfold folder_ok FolderOk
  step*
  · have hb : b = true := by assumption
    rw [b_post] at hb
    have : folder.val = [] := List.eq_nil_of_length_eq_zero hb
    simp [this]
  · have hb : ¬ b = true := by assumption
    rw [b_post] at hb
    have hne : 0 < folder.val.length := Nat.pos_of_ne_zero hb
    have hi : (i != 47#u8) = true := by assumption
    simp only [Bool.false_eq_true, false_iff, not_and]
    intro h
    exfalso
    rw [List.head?_eq_getElem?, List.getElem?_eq_getElem hne] at h
    simp only [Option.some.injEq] at h
    rw [i_post, h] at hi
    simp [slash] at hi
  · have hb : ¬ b = true := by assumption
    rw [b_post] at hb
    have hne : 0 < folder.val.length := Nat.pos_of_ne_zero hb
    have hi : ¬ (i != 47#u8) = true := by assumption
    have hhead : folder.val.head? = some slash := by
      have : i = slash := by apply UScalar.eq_of_val_eq; simpa [slash] using hi
      rw [List.head?_eq_getElem?, List.getElem?_eq_getElem hne, ← i_post, this]
    have hp := b1_post.mp (by assumption)
    apply WP.spec_mono (folder_ok_loop_spec folder roots)
    intro r hr
    rw [hr]
    simp only [hhead, hp, true_and, List.mem_map, not_false_eq_true]
    constructor
    · rintro ⟨x, hx, hu⟩; exact ⟨_, ⟨x, hx, rfl⟩, hu⟩
    · rintro ⟨_, ⟨x, hx, rfl⟩, hu⟩; exact ⟨x, hx, hu⟩

/-- **L3**, sites. -/
@[step]
theorem domain_ok_spec (d : Slice U8) (domains : Slice (alloc.vec.Vec U8)) :
    domain_ok d domains ⦃ r => (r = true ↔ DomainOk d.val (domains.val.map (·.val))) ⦄ := by
  unfold domain_ok DomainOk
  step*
  · have hb : b = true := by assumption
    rw [b_post] at hb
    have : d.val = [] := List.eq_nil_of_length_eq_zero hb
    simp [this]
  · have hb : ¬ b = true := by assumption
    rw [b_post] at hb
    have hne : d.val ≠ [] := fun h => hb (by simp [Slice.length, h])
    rw [r_post]
    simp only [hne, ne_eq, not_false_eq_true, true_and, List.mem_map]
    constructor
    · rintro ⟨x, hx, hu⟩; exact ⟨_, ⟨x, hx, rfl⟩, hu⟩
    · rintro ⟨_, ⟨x, hx, rfl⟩, hu⟩; exact ⟨x, hx, hu⟩

end LensCheck.Pick
