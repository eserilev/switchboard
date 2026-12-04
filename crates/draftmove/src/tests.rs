//! Tests: the old `post::move_anchor`, on text, as a plain model.

use super::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
}

/// Lines `from..=to` (from 1) joined with "\n", as `post::block_text`.
fn block_text(f: &[String], from: usize, to: usize) -> Option<String> {
    if from == 0 || to > f.len() || from > to {
        return None;
    }
    Some(f[from - 1..to].join("\n"))
}

/// The old `post::anchor_at`: the line, the text, and the code around.
fn anchor_at(f: &[String], from: usize, to: usize) -> Option<(usize, String, String, String)> {
    let text = block_text(f, from, to)?;
    let lo = from.saturating_sub(2).max(1);
    let hi = (to + 2).min(f.len());
    let before = if lo < from { block_text(f, lo, from - 1)? } else { String::new() };
    let after = if to < hi { block_text(f, to + 1, hi)? } else { String::new() };
    Some((from, text, before, after))
}

/// The old `post::move_anchor`: the first line of the place, from 1.
fn old_move(f: &[String], text: &str, before: Option<&str>, after: Option<&str>) -> Option<usize> {
    let size = text.split('\n').count();
    let count = f.len();
    if size == 0 || size > count {
        return None;
    }
    let hits: Vec<_> = (1..=count - size + 1)
        .filter_map(|s| anchor_at(f, s, s + size - 1))
        .filter(|a| a.1 == text)
        .collect();
    if before.is_none() && after.is_none() {
        return (hits.len() == 1).then(|| hits[0].0);
    }
    let score = |a: &(usize, String, String, String)| {
        u32::from(before.is_some_and(|b| a.2 == b)) + u32::from(after.is_some_and(|x| a.3 == x))
    };
    let best = hits.iter().map(score).max().unwrap_or(0);
    let top: Vec<_> = hits.iter().filter(|a| score(a) == best).collect();
    (best > 0 && top.len() == 1).then(|| top[0].0)
}

fn pieces(s: &str) -> Vec<Vec<u8>> {
    s.split('\n').map(|l| l.as_bytes().to_vec()).collect()
}

/// The kernel on text, as the core calls it.
fn new_move(f: &[String], text: &str, before: Option<&str>, after: Option<&str>) -> Option<usize> {
    let lines: Vec<Vec<u8>> = f.iter().map(|l| l.as_bytes().to_vec()).collect();
    let b = pieces(before.unwrap_or(""));
    let a = pieces(after.unwrap_or(""));
    find(&lines, &pieces(text), &b, before.is_some(), &a, after.is_some()).map(|s| s + 1)
}

#[test]
fn same_as_the_old_move_on_random_files() {
    let mut rng = Rng(0x9e37_79b9_7f4a_7c15);
    let words = ["}", "", "x();", "y();", "fn a() {", "  z", "x();"];
    for _ in 0..40_000 {
        let n = rng.below(9) as usize;
        let mk = |rng: &mut Rng, n: usize| -> Vec<String> {
            (0..n).map(|_| words[rng.below(words.len() as u64) as usize].to_owned()).collect()
        };
        let old = mk(&mut rng, n.max(1));
        let new = if rng.below(3) == 0 { old.clone() } else { mk(&mut rng, n) };
        let from = 1 + rng.below(old.len() as u64) as usize;
        let to = (from + rng.below(3) as usize).min(old.len());
        let (_, text, before, after) = anchor_at(&old, from, to).unwrap();
        let ctx = rng.below(4);
        let (b, a) = match ctx {
            0 => (None, None),
            1 => (Some(before.as_str()), Some(after.as_str())),
            2 => (Some(before.as_str()), None),
            _ => (None, Some(after.as_str())),
        };
        let want = old_move(&new, &text, b, a);
        let got = new_move(&new, &text, b, a);
        assert_eq!(got, want, "new {new:?} text {text:?} before {b:?} after {a:?}");
        if let Some(s) = got {
            let size = text.split('\n').count();
            assert_eq!(block_text(&new, s, s + size - 1).as_deref(), Some(text.as_str()));
        }
    }
}

#[test]
fn a_brace_does_not_jump() {
    let f: Vec<String> = ["fn a() {", "  x();", "}", "fn b() {", "  y();", "}"].iter().map(|s| s.to_string()).collect();
    assert_eq!(new_move(&f, "}", None, None), None);
    assert_eq!(new_move(&f, "}", Some("fn a() {\n  x();"), Some("fn b() {\n  y();")), Some(3));
    assert_eq!(new_move(&f, "  y();", None, None), Some(5));
    assert_eq!(new_move(&f, "", None, None), None);
    assert_eq!(find(&[], &pieces("x"), &[], false, &[], false), None);
    assert_eq!(find(&[b"x".to_vec()], &[], &[], false, &[], false), None);
}
