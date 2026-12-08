use super::*;

/// The plain models of SPEC 44.2, on `&str`, written as recursion.
mod model {
    /// `*` matches any bytes within one part.
    pub fn part(p: &[u8], s: &[u8]) -> bool {
        match p.split_first() {
            None => s.is_empty(),
            Some((b'*', rest)) => (0..=s.len()).any(|k| part(rest, &s[k..])),
            Some((c, rest)) => s.first() == Some(c) && part(rest, &s[1..]),
        }
    }

    /// `**` matches any number of whole parts.
    pub fn parts(p: &[&[u8]], s: &[&[u8]]) -> bool {
        match p.split_first() {
            None => s.is_empty(),
            Some((&b"**", rest)) => (0..=s.len()).any(|k| parts(rest, &s[k..])),
            Some((first, rest)) => !s.is_empty() && part(first, s[0]) && parts(rest, &s[1..]),
        }
    }

    pub fn matches(pat: &str, path: &str) -> bool {
        let p: Vec<&[u8]> = pat.split('/').map(str::as_bytes).collect();
        let s: Vec<&[u8]> = path.split('/').map(str::as_bytes).collect();
        parts(&p, &s)
    }

    pub fn runs(repos: &[&str], when: &[&str], on: bool, off: bool, repo: &str, files: &[&str]) -> bool {
        on || (!off && repos.iter().any(|r| r.eq_ignore_ascii_case(repo)) && (when.is_empty() || when.iter().any(|w| files.iter().any(|f| matches(w, f)))))
    }
}

/// A small random source, so the tests need no crate.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    fn pick<'a>(&mut self, xs: &[&'a str]) -> &'a str {
        xs[self.below(xs.len())]
    }
    fn path(&mut self, pieces: &[&str]) -> String {
        let n = 1 + self.below(4);
        (0..n).map(|_| self.pick(pieces)).collect::<Vec<_>>().join("/")
    }
}

fn v(xs: &[&str]) -> Vec<Vec<u8>> {
    xs.iter().map(|x| x.as_bytes().to_vec()).collect()
}

#[test]
fn globs_match_as_the_spec_says() {
    let yes = [
        ("beacon_node/**", "beacon_node/beacon_chain/src/lib.rs"),
        ("beacon_node/**", "beacon_node"),
        ("**/*.rs", "a/b/c.rs"),
        ("**/*.rs", "c.rs"),
        ("consensus/*/src/*.rs", "consensus/types/src/slot.rs"),
        ("*", "Makefile"),
        ("a/**/b", "a/b"),
        ("a/**/b", "a/x/y/b"),
        ("*fork*", "fork_choice.rs"),
    ];
    let no = [
        ("beacon_node/*", "beacon_node/beacon_chain/src/lib.rs"),
        ("*.rs", "src/lib.rs"),
        ("consensus/**", "beacon_node/x.rs"),
        ("a/**/b", "a/x/c"),
        ("", "a"),
    ];
    for (p, s) in yes {
        assert!(matches(p.as_bytes(), s.as_bytes()), "{p} {s}");
        assert!(model::matches(p, s), "model {p} {s}");
    }
    for (p, s) in no {
        assert!(!matches(p.as_bytes(), s.as_bytes()), "{p} {s}");
        assert!(!model::matches(p, s), "model {p} {s}");
    }
}

#[test]
fn random_globs_agree_with_the_model() {
    let mut r = Rng(0x9e3779b97f4a7c15);
    let pat_pieces = ["**", "*", "a", "b", "*.rs", "a*", "*b", "", "ab", "a*b*", "**"];
    let path_pieces = ["a", "b", "ab", "x.rs", "aab", "", "ba", "b.rs"];
    for _ in 0..100_000 {
        let p = r.path(&pat_pieces);
        let s = r.path(&path_pieces);
        assert_eq!(matches(p.as_bytes(), s.as_bytes()), model::matches(&p, &s), "{p:?} {s:?}");
    }
}

#[test]
fn random_lens_sets_pick_as_the_model() {
    let mut r = Rng(0xdead_beef_cafe_f00d);
    let repos = ["sigp/lighthouse", "SIGP/Lighthouse", "o/r", "prysm/prysm"];
    let pat_pieces = ["**", "*", "beacon_node", "consensus", "*.rs", "src"];
    let path_pieces = ["beacon_node", "consensus", "src", "lib.rs", "x.md"];
    for _ in 0..20_000 {
        let n = r.below(5);
        let mut lenses = vec![];
        let mut want = vec![];
        let repo = r.pick(&repos);
        let files: Vec<String> = (0..r.below(4)).map(|_| r.path(&path_pieces)).collect();
        let fs: Vec<&str> = files.iter().map(String::as_str).collect();
        for _ in 0..n {
            let rs: Vec<&str> = (0..r.below(3)).map(|_| r.pick(&repos)).collect();
            let ws: Vec<String> = (0..r.below(3)).map(|_| r.path(&pat_pieces)).collect();
            let wr: Vec<&str> = ws.iter().map(String::as_str).collect();
            let (on, off) = (r.below(4) == 0, r.below(4) == 0);
            want.push(model::runs(&rs, &wr, on, off, repo, &fs));
            lenses.push(LensIn { repos: v(&rs), when: v(&wr), pr_on: on, pr_off: off });
        }
        assert_eq!(picks(&lenses, repo.as_bytes(), &v(&fs)), want);
    }
}

#[test]
fn on_for_the_pr_wins_and_off_beats_the_repo() {
    let l = |on, off| LensIn { repos: v(&["sigp/lighthouse"]), when: v(&["consensus/**"]), pr_on: on, pr_off: off };
    let files = v(&["beacon_node/x.rs"]);
    assert_eq!(picks(&[l(false, false)], b"sigp/lighthouse", &files), [false], "no file wakes it");
    assert_eq!(picks(&[l(true, false)], b"other/repo", &files), [true], "on for the PR runs anyway");
    assert_eq!(picks(&[l(false, true)], b"sigp/lighthouse", &v(&["consensus/a.rs"])), [false], "off for the PR");
    assert_eq!(picks(&[l(false, false)], b"Sigp/Lighthouse", &v(&["consensus/a.rs"])), [true], "case of the repo");
}

#[test]
fn folders_stay_under_a_root() {
    let roots = v(&["/home/me/.local/share/switchboard/sources", "/home/me/specs/"]);
    for ok in ["/home/me/.local/share/switchboard/sources/OffchainLabs/prysm", "/home/me/specs/consensus-specs", "/home/me/specs/"] {
        assert!(folder_ok(ok.as_bytes(), &roots), "{ok}");
    }
    for bad in [
        "",
        "relative/sources",
        "/home/me/.local/share/switchboard/sources/../../../.ssh",
        "/home/me/.local/share/switchboard/sourcesX",
        "/home/me/.local/share/switchboard",
        "/etc",
        "/home/me/specs/a\0b",
        "/home/me/specs/..",
    ] {
        assert!(!folder_ok(bad.as_bytes(), &roots), "{bad:?}");
    }
    assert!(!folder_ok(b"/anything", &v(&[""])), "an empty root holds nothing");
}

#[test]
fn random_folders_that_pass_are_under_a_root_with_no_dotdot() {
    let mut r = Rng(42);
    let pieces = ["", "..", ".", "a", "src", "sources", "x..y"];
    let roots = v(&["/r/sources", "/s"]);
    for _ in 0..50_000 {
        let f = format!("/{}", r.path(&pieces));
        if folder_ok(f.as_bytes(), &roots) {
            assert!(!f.split('/').any(|p| p == ".."), "{f}");
            assert!(f == "/r/sources" || f.starts_with("/r/sources/") || f == "/s" || f.starts_with("/s/"), "{f}");
        }
    }
}

#[test]
fn domains_come_from_the_list() {
    let d = v(&["github.com", "eips.ethereum.org"]);
    assert!(domain_ok(b"GitHub.com", &d));
    assert!(!domain_ok(b"evil.com", &d));
    assert!(!domain_ok(b"github.com.evil.com", &d));
    assert!(!domain_ok(b"", &v(&[""])));
}

#[test]
fn every_lens_that_ran_answers_once() {
    let ran = v(&["prysm", "spec"]);
    assert!(answers_ok(&ran, &v(&["spec", "prysm"]), &v(&["prysm"])));
    assert!(answers_ok(&[], &[], &[]));
    assert!(!answers_ok(&ran, &v(&["prysm"]), &[]), "spec has no entry");
    assert!(!answers_ok(&ran, &v(&["prysm", "spec", "spec"]), &[]), "two entries");
    assert!(!answers_ok(&ran, &v(&["prysm", "spec", "other"]), &[]), "a lens that did not run");
    assert!(!answers_ok(&ran, &v(&["prysm", "spec"]), &v(&["other"])), "a note of a lens that did not run");
}
