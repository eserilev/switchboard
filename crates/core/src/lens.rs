//! Lenses (SPEC 44): one angle of a review, as a Markdown file you add in words.
//!
//! A lens is `~/.config/switchboard/lenses/<id>.md`: TOML between two `+++` lines,
//! then the lens text. This module reads, writes and lists them, and turns them
//! into the input of `lens_check::picks`. Which lenses run, and what they may add
//! to a run, is decided by the verified crate `lens-check` (44.7).

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// The most text a lens may have, in characters.
pub const MAX_TEXT: usize = 4000;
/// The longest id.
pub const MAX_ID: usize = 40;

/// The diagram kinds of the app (SPEC 11.18). A lens picks from these; the app
/// keeps the templates. When `diagram.rs` lands this is `diagram::KINDS`.
pub const KINDS: &[&str] = &["block_tree", "message_flow", "states", "checkpoints", "slot_timeline"];

/// A diagram kind a lens adds, and when to draw it (SPEC 11.18).
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq, Default)]
#[serde(deny_unknown_fields)]
pub struct DiagramUse {
    pub kind: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub when: String,
}

/// The TOML head of a lens file.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq, Default)]
#[serde(deny_unknown_fields, default)]
pub struct Head {
    pub title: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub description: String,
    /// On by default for these repos, `owner/name`.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub repos: Vec<String>,
    /// The changed files that wake it. Empty: any file.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub when: Vec<String>,
    /// `owner/name@branch` on GitHub, or a folder of `review.spec_clones`.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub sources: Vec<String>,
    /// Sites to fetch: each must be in `review.web_domains`.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub web: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub diagrams: Vec<DiagramUse>,
    /// One more at each save.
    pub version: u32,
}

/// One lens: its id (the file name), its head and its text.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Lens {
    pub id: String,
    #[serde(flatten)]
    pub head: Head,
    pub text: String,
}

/// A lens file that does not parse: listed with its error, never run.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Broken {
    pub id: String,
    pub error: String,
}

/// 1 to 40 of `a-z`, `0-9` and `-`, not starting with `-`.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= MAX_ID && !id.starts_with('-') && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// The folder of the lens files, next to the config file.
pub fn dir(config: &Path) -> PathBuf {
    config.parent().unwrap_or(Path::new(".")).join("lenses")
}

/// Reads a lens file. `kinds` are the diagram kinds of the app (`diagram::KINDS`).
pub fn parse(id: &str, file: &str, kinds: &[&str]) -> Result<Lens, String> {
    if !valid_id(id) {
        return Err(format!("The name {id:?} is not a lens id: use 1 to {MAX_ID} of a-z, 0-9 and -."));
    }
    let rest = file.strip_prefix("+++\n").or_else(|| file.strip_prefix("+++\r\n")).ok_or("A lens file starts with a +++ line.")?;
    let end = rest.find("\n+++").ok_or("The head of a lens file ends with a +++ line.")?;
    let (toml_text, after) = rest.split_at(end);
    let after = &after[4..];
    // The closing line is `+++` alone.
    let text = match after.strip_prefix('\n').or_else(|| after.strip_prefix("\r\n")) {
        Some(t) => t,
        None if after.is_empty() => "",
        None => return Err("The +++ line that ends the head must be alone on its line.".into()),
    };
    let head: Head = toml::from_str(toml_text).map_err(|e| format!("The head does not parse: {}", e.message()))?;
    let lens = Lens { id: id.to_owned(), head, text: text.trim().to_owned() };
    check(&lens, kinds)?;
    Ok(lens)
}

/// The rules of a lens past its parse: a title, the length of the text, the
/// shape of the sources and the diagram kinds.
pub fn check(l: &Lens, kinds: &[&str]) -> Result<(), String> {
    if l.head.title.trim().is_empty() {
        return Err("A lens needs a title.".into());
    }
    let n = l.text.chars().count();
    if n > MAX_TEXT {
        return Err(format!("The lens text has {n} characters; at most {MAX_TEXT}."));
    }
    for s in &l.head.sources {
        if Source::parse(s).is_none() {
            return Err(format!("The source {s:?} is not owner/name@branch or a folder."));
        }
    }
    for d in &l.head.diagrams {
        if !kinds.contains(&d.kind.as_str()) {
            return Err(format!("The diagram kind {:?} is not one of: {}.", d.kind, kinds.join(", ")));
        }
    }
    Ok(())
}

/// Writes a lens file. `parse` reads it back the same.
pub fn render(l: &Lens) -> String {
    let head = toml::to_string(&l.head).unwrap_or_default();
    format!("+++\n{}+++\n{}\n", head, l.text.trim())
}

/// Every lens file of `dir`, by id; a file that does not parse is in the second list.
pub fn list(dir: &Path, kinds: &[&str]) -> (Vec<Lens>, Vec<Broken>) {
    let mut ok = vec![];
    let mut bad = vec![];
    let Ok(rd) = std::fs::read_dir(dir) else {
        return (ok, bad);
    };
    for e in rd.flatten() {
        let p = e.path();
        if p.extension().and_then(|x| x.to_str()) != Some("md") {
            continue;
        }
        let Some(id) = p.file_stem().and_then(|x| x.to_str()).map(str::to_owned) else {
            continue;
        };
        match std::fs::read_to_string(&p).map_err(|e| e.to_string()).and_then(|t| parse(&id, &t, kinds)) {
            Ok(l) => ok.push(l),
            Err(error) => bad.push(Broken { id, error }),
        }
    }
    ok.sort_by(|a, b| a.id.cmp(&b.id));
    bad.sort_by(|a, b| a.id.cmp(&b.id));
    (ok, bad)
}

/// Saves a lens as the next version: one more than the file on disk, or 1. The
/// write is a new file and a rename, so a crash never leaves half a lens.
pub fn save(dir: &Path, mut l: Lens, kinds: &[&str]) -> Result<Lens, String> {
    if !valid_id(&l.id) {
        return Err(format!("The name {:?} is not a lens id: use 1 to {MAX_ID} of a-z, 0-9 and -.", l.id));
    }
    check(&l, kinds)?;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("{}.md", l.id));
    let old = std::fs::read_to_string(&path).ok().and_then(|t| parse(&l.id, &t, kinds).ok()).map(|o| o.head.version).unwrap_or(0);
    l.head.version = old + 1;
    let tmp = dir.join(format!(".{}.md.tmp", l.id));
    std::fs::write(&tmp, render(&l)).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(l)
}

/// Removes a lens file. Its notes in reviews stay (44.8).
pub fn remove(dir: &Path, id: &str) -> Result<(), String> {
    if !valid_id(id) {
        return Err(format!("{id:?} is not a lens id."));
    }
    std::fs::remove_file(dir.join(format!("{id}.md"))).map_err(|e| e.to_string())
}

/// A source of a lens.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Source {
    /// `owner/name@branch` on GitHub; the app keeps a clone.
    GitHub { owner: String, name: String, branch: String },
    /// A folder, which must be one of `review.spec_clones`.
    Folder(String),
}

impl Source {
    pub fn parse(s: &str) -> Option<Source> {
        let s = s.trim();
        if s.starts_with('/') || s.starts_with("~/") {
            return Some(Source::Folder(s.to_owned()));
        }
        let (repo, branch) = s.split_once('@')?;
        let (owner, name) = repo.split_once('/')?;
        let part = |x: &str| !x.is_empty() && !x.starts_with('.') && !x.starts_with('-') && x.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b));
        let branch_ok = !branch.is_empty() && !branch.starts_with('-') && !branch.contains("..") && branch.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_./".contains(&b));
        (part(owner) && part(name) && branch_ok).then(|| Source::GitHub { owner: owner.to_owned(), name: name.to_owned(), branch: branch.to_owned() })
    }

    /// The folder the run reads. A GitHub source is under `sources`.
    pub fn folder(&self, sources: &Path, home: &Path) -> PathBuf {
        match self {
            Source::GitHub { owner, name, .. } => sources.join(owner).join(name),
            Source::Folder(f) => match f.strip_prefix("~/") {
                Some(rest) => home.join(rest),
                None => PathBuf::from(f),
            },
        }
    }
}

/// What you turned on and off for one PR (kept in its review).
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq, Default)]
#[serde(default)]
pub struct PrPicks {
    pub on: Vec<String>,
    pub off: Vec<String>,
}

/// The lenses that run on a PR of `repo` that changes `files`, in id order (44.2).
pub fn picked<'a>(lenses: &'a [Lens], picks: &PrPicks, repo: &str, files: &[String]) -> Vec<&'a Lens> {
    let b = |xs: &[String]| xs.iter().map(|x| x.as_bytes().to_vec()).collect::<Vec<_>>();
    let ins: Vec<lens_check::LensIn> = lenses
        .iter()
        .map(|l| lens_check::LensIn { repos: b(&l.head.repos), when: b(&l.head.when), pr_on: picks.on.contains(&l.id), pr_off: picks.off.contains(&l.id) })
        .collect();
    let yes = lens_check::picks(&ins, repo.as_bytes(), &b(files));
    lenses.iter().zip(yes).filter(|(_, y)| *y).map(|(l, _)| l).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const KINDS: &[&str] = &["block_tree", "message_flow"];

    const PRYSM: &str = r#"+++
title = "Compare with Prysm"
description = "Where the PR differs from Prysm."
repos = ["sigp/lighthouse"]
when = ["beacon_node/**", "consensus/**"]
sources = ["OffchainLabs/prysm@develop"]
diagrams = [{ kind = "block_tree", when = "a change to fork choice" }]
version = 3
+++
For each changed rule, find Prysm's code for the same rule.
"#;

    #[test]
    fn a_lens_file_with_every_key_reads() {
        let l = parse("prysm", PRYSM, KINDS).unwrap();
        assert_eq!(l.head.title, "Compare with Prysm");
        assert_eq!(l.head.version, 3);
        assert_eq!(l.head.sources, ["OffchainLabs/prysm@develop"]);
        assert_eq!(l.head.diagrams, [DiagramUse { kind: "block_tree".into(), when: "a change to fork choice".into() }]);
        assert_eq!(l.text, "For each changed rule, find Prysm's code for the same rule.");
    }

    #[test]
    fn a_lens_written_and_read_again_is_the_same() {
        let l = parse("prysm", PRYSM, KINDS).unwrap();
        assert_eq!(parse("prysm", &render(&l), KINDS).unwrap(), l);
        let min = Lens { id: "x".into(), head: Head { title: "T".into(), ..Default::default() }, text: String::new() };
        assert_eq!(parse("x", &render(&min), KINDS).unwrap(), min);
    }

    #[test]
    fn bad_lens_files_say_why() {
        let bad = |id: &str, f: &str| parse(id, f, KINDS).unwrap_err();
        assert!(bad("Prysm", PRYSM).contains("not a lens id"));
        assert!(bad("-x", PRYSM).contains("not a lens id"));
        assert!(bad(&"a".repeat(41), PRYSM).contains("not a lens id"));
        assert!(bad("x", "title = \"T\"\n").contains("starts with a +++"));
        assert!(bad("x", "+++\ntitle = \"T\"\n").contains("ends with a +++"));
        assert!(bad("x", "+++\ntitle = \"T\"\ncolour = 1\n+++\n").contains("colour"));
        assert!(bad("x", "+++\ndescription = \"d\"\n+++\n").contains("title"));
        assert!(bad("x", &format!("+++\ntitle = \"T\"\n+++\n{}", "é".repeat(4001))).contains("4001 characters"));
        assert!(bad("x", "+++\ntitle = \"T\"\nsources = [\"prysm\"]\n+++\n").contains("owner/name@branch"));
        assert!(bad("x", "+++\ntitle = \"T\"\nsources = [\"a/b@--upload-pack=x\"]\n+++\n").contains("owner/name@branch"));
        assert!(bad("x", "+++\ntitle = \"T\"\ndiagrams = [{ kind = \"pie\" }]\n+++\n").contains("block_tree, message_flow"));
        assert!(bad("x", "+++\ntitle = \"T\"\n+++text\n").contains("alone on its line"));
    }

    #[test]
    fn random_bytes_never_panic() {
        let mut x: u64 = 7;
        let alphabet = b"+\n=\"[]{}abc title version 1 @/#\r\xc3\xa9";
        for _ in 0..20_000 {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            let n = (x % 60) as usize;
            let mut s = Vec::with_capacity(n);
            let mut y = x;
            for _ in 0..n {
                y = y.wrapping_mul(6364136223846793005).wrapping_add(1);
                s.push(alphabet[(y >> 33) as usize % alphabet.len()]);
            }
            let t = String::from_utf8_lossy(&s);
            let _ = parse("x", &format!("+++\n{t}"), KINDS);
            let _ = parse("x", &t, KINDS);
        }
    }

    #[test]
    fn save_counts_versions_and_list_sorts_and_keeps_broken_files() {
        let d = std::env::temp_dir().join(format!("sb-lens-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        let mut l = parse("prysm", PRYSM, KINDS).unwrap();
        l.head.version = 99;
        assert_eq!(save(&d, l.clone(), KINDS).unwrap().head.version, 1, "a new lens is version 1, whatever it says");
        assert_eq!(save(&d, l.clone(), KINDS).unwrap().head.version, 2);
        let mut a = l.clone();
        a.id = "a-first".into();
        save(&d, a, KINDS).unwrap();
        std::fs::write(d.join("broken.md"), "nope").unwrap();
        std::fs::write(d.join("notes.txt"), "not a lens").unwrap();
        let (ok, bad) = list(&d, KINDS);
        assert_eq!(ok.iter().map(|l| l.id.as_str()).collect::<Vec<_>>(), ["a-first", "prysm"]);
        assert_eq!(ok[1].head.version, 2);
        assert_eq!(bad.len(), 1);
        assert_eq!(bad[0].id, "broken");
        remove(&d, "prysm").unwrap();
        assert_eq!(list(&d, KINDS).0.len(), 1);
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn sources_name_a_clone_or_a_folder() {
        let s = Source::parse("OffchainLabs/prysm@develop").unwrap();
        assert_eq!(s.folder(Path::new("/d/sources"), Path::new("/h")), PathBuf::from("/d/sources/OffchainLabs/prysm"));
        assert_eq!(Source::parse("~/specs").unwrap().folder(Path::new("/d"), Path::new("/h")), PathBuf::from("/h/specs"));
        for bad in ["prysm", "a/b", "a/b@", "../b@main", "a/b@x..y", "a/b@-x", "a b/c@d"] {
            assert_eq!(Source::parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn picked_lenses_follow_the_repo_the_files_and_the_pr() {
        let mk = |id: &str, repos: &[&str], when: &[&str]| Lens {
            id: id.into(),
            head: Head { title: id.into(), repos: repos.iter().map(|s| s.to_string()).collect(), when: when.iter().map(|s| s.to_string()).collect(), ..Default::default() },
            text: String::new(),
        };
        let all = [mk("a", &["sigp/lighthouse"], &[]), mk("b", &["sigp/lighthouse"], &["consensus/**"]), mk("c", &["o/r"], &[])];
        let files = vec!["beacon_node/src/lib.rs".to_string()];
        let ids = |p: &PrPicks| picked(&all, p, "sigp/lighthouse", &files).iter().map(|l| l.id.clone()).collect::<Vec<_>>();
        assert_eq!(ids(&PrPicks::default()), ["a"]);
        assert_eq!(ids(&PrPicks { on: vec!["c".into()], off: vec!["a".into()] }), ["c"]);
    }
}
