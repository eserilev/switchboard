//! The verified kernel of draft moves (SPEC 24.4).
//!
//! A review draft keeps the text of its lines and up to 2 lines of code above and
//! below them. At a new head, `find` says where those lines are now in one side
//! of a file, or that the draft is lost (stale). The caller splits the texts at
//! `\n` and gives the lines of the side.
//!
//! `proofs/DraftMove` proves in Lean, with Aeneas, that `find` never panics, that
//! a place it gives has exactly the draft's lines, and that it gives a place
//! exactly when the place wins: the one place with the lines when no code around
//! them is stored, else the one place with the best match of the code around.
//!
//! The code stays in the Rust subset that Aeneas translates: `while` loops,
//! small functions, no `?`, no closures, no `&&` or `||`.

#![forbid(unsafe_code)]
// Nested `if`s on purpose: the kernel avoids `&&` so the Aeneas translation stays plain.
#![allow(clippy::collapsible_if)]
#![allow(clippy::collapsible_else_if)]
#![allow(clippy::needless_bool)]
#![allow(clippy::needless_range_loop)]
// `len() == 0` on purpose: Aeneas has no model of `Vec::is_empty`.
#![allow(clippy::len_zero)]

#[cfg(test)]
mod tests;

/// How many lines around a draft it keeps.
pub const AROUND: usize = 2;

/// True when `a` and `b` are the same bytes.
pub fn bytes_equal(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut i = 0;
    while i < a.len() {
        if a[i] != b[i] {
            return false;
        }
        i += 1;
    }
    true
}

/// True when the lines of `lines` from `from` on are the lines of `block`, in
/// order. Needs `from + block.len() <= lines.len()`.
pub fn lines_at(lines: &[Vec<u8>], from: usize, block: &[Vec<u8>]) -> bool {
    let mut i = 0;
    while i < block.len() {
        if !bytes_equal(&lines[from + i], &block[i]) {
            return false;
        }
        i += 1;
    }
    true
}

/// True when the lines `from..to` of `lines` are the stored text `text`, split at
/// `\n`. No lines is the empty text, one piece with no bytes, as the caller
/// joins and compares text. Needs `from <= to <= lines.len()`.
pub fn around_is(lines: &[Vec<u8>], from: usize, to: usize, text: &[Vec<u8>]) -> bool {
    if from == to {
        if text.len() != 1 {
            return false;
        }
        return text[0].len() == 0;
    }
    if to - from != text.len() {
        return false;
    }
    lines_at(lines, from, text)
}

/// The first line of the code above a place at `s`: up to `AROUND` lines.
pub fn above_from(s: usize) -> usize {
    if s < AROUND {
        return 0;
    }
    s - AROUND
}

/// The end of the code below a block that ends at `e`: up to `AROUND` lines.
/// Needs `e <= n`.
pub fn below_to(e: usize, n: usize) -> usize {
    if n - e < AROUND {
        return n;
    }
    e + AROUND
}

/// How well the code around the block at `s` (of `m` lines) matches the stored
/// code: one point for the code above, one for the code below. A text that is
/// not stored gives no point. Needs `s + m <= lines.len()`.
pub fn score(
    lines: &[Vec<u8>],
    s: usize,
    m: usize,
    before: &[Vec<u8>],
    has_before: bool,
    after: &[Vec<u8>],
    has_after: bool,
) -> usize {
    above_point(lines, s, before, has_before) + below_point(lines, s + m, after, has_after)
}

/// One point when the code above the place `s` is the stored code `before`.
pub fn above_point(lines: &[Vec<u8>], s: usize, before: &[Vec<u8>], has_before: bool) -> usize {
    if !has_before {
        return 0;
    }
    if around_is(lines, above_from(s), s, before) {
        return 1;
    }
    0
}

/// One point when the code below a block that ends at `e` is the stored code
/// `after`. Needs `e <= lines.len()`.
pub fn below_point(lines: &[Vec<u8>], e: usize, after: &[Vec<u8>], has_after: bool) -> usize {
    if !has_after {
        return 0;
    }
    if around_is(lines, e, below_to(e, lines.len()), after) {
        return 1;
    }
    0
}

/// What `find` knows after some places: the places with the lines, up to 2, and
/// the first; the best score, the first place with it, and how many have it, up
/// to 2.
#[derive(Clone, Copy)]
pub struct Tally {
    pub hits: usize,
    pub first: usize,
    pub best: usize,
    pub at: usize,
    pub ties: usize,
}

/// The tally with one more place `s` that has the lines, with score `sc`.
pub fn count_hit(t: Tally, s: usize, sc: usize) -> Tally {
    let mut first = t.first;
    if t.hits == 0 {
        first = s;
    }
    let mut hits = t.hits;
    if hits < 2 {
        hits += 1;
    }
    if sc > t.best {
        return Tally { hits, first, best: sc, at: s, ties: 1 };
    }
    let mut ties = t.ties;
    if sc == t.best {
        if ties < 2 {
            ties += 1;
        }
    }
    Tally { hits, first, best: t.best, at: t.at, ties }
}

/// The answer of `find` from the tally of all places.
pub fn result(t: Tally, has_before: bool, has_after: bool) -> Option<usize> {
    if !has_before {
        if !has_after {
            if t.hits == 1 {
                return Some(t.first);
            }
            return None;
        }
    }
    if t.best > 0 {
        if t.ties == 1 {
            return Some(t.at);
        }
    }
    None
}

/// Where the draft's lines `block` are in `lines`: the index of the first line,
/// from 0, or `None` when the draft is lost.
///
/// - With no code around stored, only the one place with these lines counts.
/// - Else the place where the code above and below match best wins. It must
///   match at least one of them, and no other place may match as well: a tie in
///   repeated code is lost. So a `}` or a blank line never jumps to other code.
pub fn find(
    lines: &[Vec<u8>],
    block: &[Vec<u8>],
    before: &[Vec<u8>],
    has_before: bool,
    after: &[Vec<u8>],
    has_after: bool,
) -> Option<usize> {
    let m = block.len();
    if m == 0 {
        return None;
    }
    if m > lines.len() {
        return None;
    }
    let count = lines.len() - m + 1;
    let mut t = Tally { hits: 0, first: 0, best: 0, at: 0, ties: 0 };
    let mut s = 0;
    while s < count {
        if lines_at(lines, s, block) {
            t = count_hit(t, s, score(lines, s, m, before, has_before, after, has_after));
        }
        s += 1;
    }
    result(t, has_before, has_after)
}
