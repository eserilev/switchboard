//! Which lenses run on a PR, what they may add to the run, and whether the guide
//! answered each one (SPEC 44.7).
//!
//! The statements to prove in Lean with Aeneas:
//!
//! - **L1.** `matches` never panics and agrees with the plain model of the glob.
//! - **L2.** `picks` says yes for a lens exactly when SPEC 44.2 says it runs.
//! - **L3.** `folder_ok` and `domain_ok` pass only a folder under a root with no
//!   `..` piece, and only a domain of the list. The run adds no tool.
//! - **L4.** `answers_ok` accepts only when every lens that ran has exactly one
//!   entry, every entry is a lens that ran, and every note names a lens that ran.
//!
//! The code stays in the Rust subset that Aeneas translates, as `git-argcheck`
//! does: `while` loops with an index, no `?`, no closures, no `&&` or `||`.

#![forbid(unsafe_code)]
#![allow(clippy::collapsible_if)]
#![allow(clippy::collapsible_else_if)]
#![allow(clippy::needless_bool)]
#![allow(clippy::needless_range_loop)]

#[cfg(test)]
mod tests;

/// No index: `**` was not seen yet.
const NONE: usize = usize::MAX;

/// One lens, as `picks` needs it.
pub struct LensIn {
    /// The repos it is on for by default, `owner/name`.
    pub repos: Vec<Vec<u8>>,
    /// The patterns of the changed files that wake it. Empty: any file.
    pub when: Vec<Vec<u8>>,
    /// You turned it on for this PR.
    pub pr_on: bool,
    /// You turned it off for this PR.
    pub pr_off: bool,
}

/// The bytes `a[a0..a1]` and `b[b0..b1]` are the same.
pub fn same(a: &[u8], a0: usize, a1: usize, b: &[u8], b0: usize, b1: usize) -> bool {
    if a1 - a0 != b1 - b0 {
        return false;
    }
    let mut k = 0;
    while k < a1 - a0 {
        if a[a0 + k] != b[b0 + k] {
            return false;
        }
        k += 1;
    }
    true
}

/// ASCII lower case.
pub fn lower(c: u8) -> u8 {
    if c >= b'A' {
        if c <= b'Z' {
            return c + 32;
        }
    }
    c
}

/// The same bytes, ASCII case ignored.
pub fn same_ci(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut k = 0;
    while k < a.len() {
        if lower(a[k]) != lower(b[k]) {
            return false;
        }
        k += 1;
    }
    true
}

/// The start and the end of each `/`-separated part of `s`.
pub fn parts(s: &[u8]) -> (Vec<usize>, Vec<usize>) {
    let mut starts = Vec::new();
    let mut ends = Vec::new();
    let mut start = 0;
    let mut k = 0;
    while k < s.len() {
        if s[k] == b'/' {
            starts.push(start);
            ends.push(k);
            start = k + 1;
        }
        k += 1;
    }
    starts.push(start);
    ends.push(s.len());
    (starts, ends)
}

/// Only `*` in `pat[i..p1]`.
pub fn only_stars(pat: &[u8], i0: usize, p1: usize) -> bool {
    let mut i = i0;
    while i < p1 {
        if pat[i] != b'*' {
            return false;
        }
        i += 1;
    }
    true
}

/// The scan of `part_matches`: where the pattern stands when the whole part of
/// the path is read, or `NONE` when it cannot match.
pub fn part_scan(pat: &[u8], p0: usize, p1: usize, path: &[u8], q0: usize, q1: usize) -> usize {
    let mut i = p0;
    let mut j = q0;
    let mut star = NONE;
    let mut mark = q0;
    while j < q1 {
        let mut step = false;
        if i < p1 {
            if pat[i] == b'*' {
                star = i;
                mark = j;
                i += 1;
                step = true;
            } else if pat[i] == path[j] {
                i += 1;
                j += 1;
                step = true;
            }
        }
        if !step {
            if star == NONE {
                return NONE;
            }
            i = star + 1;
            mark += 1;
            j = mark;
        }
    }
    i
}

/// One part of a pattern against one part of a path: `*` matches any bytes.
pub fn part_matches(pat: &[u8], p0: usize, p1: usize, path: &[u8], q0: usize, q1: usize) -> bool {
    let i = part_scan(pat, p0, p1, path, q0, q1);
    if i == NONE {
        return false;
    }
    only_stars(pat, i, p1)
}

/// The part `pat[p0..p1]` is `**`.
fn is_globstar(pat: &[u8], p0: usize, p1: usize) -> bool {
    same(pat, p0, p1, b"**", 0, 2)
}

/// Only `**` parts from part `i0` on.
pub fn only_globstars(pat: &[u8], ps: &[usize], pe: &[usize], i0: usize) -> bool {
    let mut i = i0;
    while i < ps.len() {
        if !is_globstar(pat, ps[i], pe[i]) {
            return false;
        }
        i += 1;
    }
    true
}

/// The scan of `matches`, part by part: where the pattern stands when every part
/// of the path is read, or `NONE` when it cannot match.
pub fn parts_scan(pat: &[u8], ps: &[usize], pe: &[usize], path: &[u8], qs: &[usize], qe: &[usize]) -> usize {
    let mut i = 0;
    let mut j = 0;
    let mut star = NONE;
    let mut mark = 0;
    while j < qs.len() {
        let mut step = false;
        if i < ps.len() {
            if is_globstar(pat, ps[i], pe[i]) {
                star = i;
                mark = j;
                i += 1;
                step = true;
            } else if part_matches(pat, ps[i], pe[i], path, qs[j], qe[j]) {
                i += 1;
                j += 1;
                step = true;
            }
        }
        if !step {
            if star == NONE {
                return NONE;
            }
            i = star + 1;
            mark += 1;
            j = mark;
        }
    }
    i
}

/// A pattern against a path. Parts split at `/`; `*` matches within one part and
/// a part `**` matches any number of whole parts, none too.
pub fn matches(pat: &[u8], path: &[u8]) -> bool {
    let (ps, pe) = parts(pat);
    let (qs, qe) = parts(path);
    let i = parts_scan(pat, &ps, &pe, path, &qs, &qe);
    if i == NONE {
        return false;
    }
    only_globstars(pat, &ps, &pe, i)
}

/// Some file matches `pat`.
pub fn any_file(pat: &[u8], files: &[Vec<u8>]) -> bool {
    let mut b = 0;
    while b < files.len() {
        if matches(pat, &files[b]) {
            return true;
        }
        b += 1;
    }
    false
}

/// Some file matches some pattern; no pattern means any file.
pub fn wakes(when: &[Vec<u8>], files: &[Vec<u8>]) -> bool {
    if when.is_empty() {
        return true;
    }
    let mut a = 0;
    while a < when.len() {
        if any_file(&when[a], files) {
            return true;
        }
        a += 1;
    }
    false
}

/// `repo` is in the list, case ignored.
pub fn has_repo(repos: &[Vec<u8>], repo: &[u8]) -> bool {
    let mut k = 0;
    while k < repos.len() {
        if same_ci(&repos[k], repo) {
            return true;
        }
        k += 1;
    }
    false
}

/// Whether one lens runs (SPEC 44.2).
pub fn runs(l: &LensIn, repo: &[u8], files: &[Vec<u8>]) -> bool {
    if l.pr_on {
        return true;
    }
    if l.pr_off {
        return false;
    }
    if !has_repo(&l.repos, repo) {
        return false;
    }
    wakes(&l.when, files)
}

/// For each lens, in order, whether it runs on a PR of `repo` that changes `files`.
pub fn picks(lenses: &[LensIn], repo: &[u8], files: &[Vec<u8>]) -> Vec<bool> {
    let mut out = Vec::new();
    let mut k = 0;
    while k < lenses.len() {
        out.push(runs(&lenses[k], repo, files));
        k += 1;
    }
    out
}

/// No part between two `/` is `..`.
pub fn no_dotdot(p: &[u8]) -> bool {
    let (s, e) = parts(p);
    let mut k = 0;
    while k < s.len() {
        if same(p, s[k], e[k], b"..", 0, 2) {
            return false;
        }
        k += 1;
    }
    true
}

/// No NUL byte.
pub fn no_nul(p: &[u8]) -> bool {
    let mut i = 0;
    while i < p.len() {
        if p[i] == 0 {
            return false;
        }
        i += 1;
    }
    true
}

/// No part between two `/` is `..`, and no NUL.
pub fn plain_path(p: &[u8]) -> bool {
    if !no_dotdot(p) {
        return false;
    }
    no_nul(p)
}

/// `folder` is `root` or under it: `root`, then `/`, then more.
pub fn under(folder: &[u8], root: &[u8]) -> bool {
    if root.is_empty() {
        return false;
    }
    if folder.len() < root.len() {
        return false;
    }
    if !same(folder, 0, root.len(), root, 0, root.len()) {
        return false;
    }
    if folder.len() == root.len() {
        return true;
    }
    if root[root.len() - 1] == b'/' {
        return true;
    }
    folder[root.len()] == b'/'
}

/// A folder a lens may add to a run: absolute, plain, and under one of `roots`.
pub fn folder_ok(folder: &[u8], roots: &[Vec<u8>]) -> bool {
    if folder.is_empty() {
        return false;
    }
    if folder[0] != b'/' {
        return false;
    }
    if !plain_path(folder) {
        return false;
    }
    let mut k = 0;
    while k < roots.len() {
        if under(folder, &roots[k]) {
            return true;
        }
        k += 1;
    }
    false
}

/// A site a lens may fetch: one of `domains`, case ignored.
pub fn domain_ok(d: &[u8], domains: &[Vec<u8>]) -> bool {
    if d.is_empty() {
        return false;
    }
    has_repo(domains, d)
}

/// How many times `id` is in `list`.
pub fn count(list: &[Vec<u8>], id: &[u8]) -> usize {
    let mut n = 0;
    let mut k = 0;
    while k < list.len() {
        if same(&list[k], 0, list[k].len(), id, 0, id.len()) {
            n += 1;
        }
        k += 1;
    }
    n
}

/// Each of `ran` is in `entries` exactly once.
pub fn each_once(ran: &[Vec<u8>], entries: &[Vec<u8>]) -> bool {
    let mut k = 0;
    while k < ran.len() {
        if count(entries, &ran[k]) != 1 {
            return false;
        }
        k += 1;
    }
    true
}

/// Each of `xs` is in `ran`.
pub fn all_ran(xs: &[Vec<u8>], ran: &[Vec<u8>]) -> bool {
    let mut k = 0;
    while k < xs.len() {
        if count(ran, &xs[k]) == 0 {
            return false;
        }
        k += 1;
    }
    true
}

/// The guide answered the lenses that ran: each has one entry in `entries`, each
/// entry is one that ran, and each note's lens is one that ran.
pub fn answers_ok(ran: &[Vec<u8>], entries: &[Vec<u8>], notes: &[Vec<u8>]) -> bool {
    if !each_once(ran, entries) {
        return false;
    }
    if !all_ran(entries, ran) {
        return false;
    }
    all_ran(notes, ran)
}
