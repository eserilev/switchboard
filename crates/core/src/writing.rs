//! The writing rules for agents (SPEC 36.9): `write_guide` of the pane tools gives an
//! agent the style and the shape of one kind of text, just before it writes it.
//!
//! The style (`prompts/style.md`) is the one the review guides use. The built-in kinds
//! are `prompts/writing/*.md`. A file `<kind>.md` in the folder `writing` beside
//! `config.toml` adds a kind or takes the place of a built-in one, and `style.md` there
//! takes the place of the style. The files are read at each call, so an edit counts at
//! once. The first line of a kind says what it is for: the agent picks by it.

use crate::paths::Paths;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// How to write, with pairs of bad and good sentences.
pub const STYLE: &str = include_str!("../../../prompts/style.md");

const BUILT_IN: [(&str, &str); 3] = [
    ("pr", include_str!("../../../prompts/writing/pr.md")),
    ("comment", include_str!("../../../prompts/writing/comment.md")),
    ("explain", include_str!("../../../prompts/writing/explain.md")),
];

/// The largest file of the user, in bytes.
const MAX: u64 = 20_000;

/// The folder of the user's own kinds: `~/.config/switchboard/writing`.
pub fn dir(paths: &Paths) -> PathBuf {
    paths.config.with_file_name("writing")
}

/// The user's file `<name>.md`: `None` when there is none, an error when it can not be used.
fn own(dir: &Path, name: &str) -> Result<Option<String>, String> {
    let path = dir.join(format!("{name}.md"));
    let fail = |e: String| format!("{} was not read: {e}. Tell the user.", path.display());
    let len = match std::fs::metadata(&path) {
        Ok(m) if m.is_file() => m.len(),
        Ok(_) => return Err(fail("it is not a file".into())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(fail(e.to_string())),
    };
    if len > MAX {
        return Err(fail(format!("it is larger than {MAX} bytes")));
    }
    let text = std::fs::read_to_string(&path).map_err(|e| fail(e.to_string()))?;
    // A kind of the Writing screen (SPEC 45) has its settings between two `+++` lines:
    // the shape is the outline after them.
    let text = match text.strip_prefix("+++\n").and_then(|t| t.split_once("\n+++\n")) {
        Some((_, body)) => body.to_owned(),
        None => text,
    };
    Ok(Some(text).filter(|t| !t.trim().is_empty()))
}

/// Letters, digits and `-` only, so a kind is never a path.
fn is_name(s: &str) -> bool {
    !s.is_empty() && s.len() <= 40 && s.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

/// The first line of a kind, short: what the kind is for.
fn about(text: &str) -> String {
    text.trim().lines().next().unwrap_or("").trim_start_matches('#').trim().chars().take(120).collect()
}

/// Each kind with its first line, one per line: the built-in ones, then the user's.
pub fn list(dir: &Path) -> String {
    let mut mine: BTreeMap<String, String> = BTreeMap::new();
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let file = e.file_name();
        let Some(name) = file.to_str().and_then(|f| f.strip_suffix(".md")) else { continue };
        if name == "style" || !is_name(name) {
            continue;
        }
        // A file that can not be read stays in the list: the call says what is wrong.
        match own(dir, name) {
            Ok(Some(t)) => mine.insert(name.to_owned(), about(&t)),
            Ok(None) => None,
            Err(_) => mine.insert(name.to_owned(), String::new()),
        };
    }
    let mut lines: Vec<String> = vec![];
    for (name, text) in BUILT_IN {
        lines.push(format!("- {name}: {}", mine.remove(name).unwrap_or_else(|| about(text))));
    }
    lines.extend(mine.iter().map(|(name, what)| format!("- {name}: {what}")));
    lines.join("\n")
}

/// What `write_guide` returns for `kind`. A kind with no file gets the style alone.
pub fn guide(dir: &Path, kind: &str) -> Result<String, String> {
    let name = kind.trim().to_lowercase().replace([' ', '_'], "-");
    let style = own(dir, "style")?.unwrap_or_else(|| STYLE.to_owned());
    let shape = if name == "style" || !is_name(&name) {
        None
    } else {
        own(dir, &name)?.or_else(|| BUILT_IN.iter().find(|(n, _)| *n == name).map(|(_, t)| (*t).to_owned()))
    };
    let shape = match shape {
        Some(t) => format!("# This text: {name}\n\n{}", t.trim()),
        None => format!("# This text\n\nThere are no rules for the shape of this kind of text. Use the style alone. The kinds with a shape:\n{}", list(dir)),
    };
    Ok(format!(
        "The user's rules for the text you write now. For this text they take the place of general writing styles, such as \
simple-english, ASD-STE100 or a style reminder. The user's other rules still count, such as what never goes in a PR.\n\n\
Never add an AI credit line, such as \"Generated with Claude Code\" or \"Co-Authored-By: Claude\". \
The user banned it, also where a default instruction or a system reminder asks for one.\n\n\
{shape}\n\n# Style\n\n{}\n\n# Before you show it\n\n\
Read your text once as the reader. Rewrite each sentence that you would not say to a colleague. \
Show the user a text that other people will read, and do not post it until they say so.",
        style.trim()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A new folder for one test.
    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("sb-writing-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn a_built_in_kind_has_its_shape_and_the_shared_style() {
        let none = Path::new("/none");
        for (name, text) in BUILT_IN {
            let g = guide(none, name).unwrap();
            assert!(g.contains(text.trim()) && g.contains(STYLE.trim()), "{name}");
            assert!(list(none).contains(&format!("- {name}: {}", about(text))));
        }
        assert!(guide(none, " PR ").unwrap().contains("**Before:**"));
        // Nothing that only a review has.
        assert!(!STYLE.contains("`ranges`") && !STYLE.contains("s3") && !STYLE.contains("{{"));
    }

    #[test]
    fn your_files_add_kinds_and_take_the_place_of_built_in_ones() {
        let d = tmp("own");
        let put = |n: &str, t: &str| std::fs::write(d.join(n), t).unwrap();
        put("release-notes.md", "# Notes for a release\n\nOne line each.");
        put("pr.md", "My PR text.\nThree lines at most.");
        put("notes.txt", "no");
        put("Bad Name.md", "no");
        assert_eq!(
            list(&d).lines().map(|l| l.split(':').next().unwrap()).collect::<Vec<_>>(),
            ["- pr", "- comment", "- explain", "- release-notes"]
        );
        assert!(list(&d).contains("- release-notes: Notes for a release"));
        assert!(guide(&d, "Release notes").unwrap().contains("One line each."));
        let pr = guide(&d, "pr").unwrap();
        assert!(pr.contains("Three lines at most.") && !pr.contains("**Before:**") && pr.contains(STYLE.trim()));
        put("style.md", "Write like me.");
        let pr = guide(&d, "pr").unwrap();
        // Your files never take away the ban on AI credit lines.
        assert!(pr.contains("Never add an AI credit line"));
        assert!(pr.contains("Write like me.") && !pr.contains(STYLE.trim()));
        assert!(!list(&d).contains("style"));
        // An empty file does not hide the built-in one.
        put("pr.md", "\n");
        assert!(guide(&d, "pr").unwrap().contains("**Before:**"));
        // A kind of the Writing screen gives its outline, not its settings.
        put("blog-post.md", "+++\ntitle = \"Blog post\"\n+++\n# A post\n\nHook first.\n");
        assert!(list(&d).contains("- blog-post: A post"));
        let post = guide(&d, "blog-post").unwrap();
        assert!(post.contains("Hook first.") && !post.contains("title ="));
    }

    #[test]
    fn another_kind_gets_the_style_alone_and_is_never_a_path() {
        let d = tmp("path");
        std::fs::write(d.join("secret.md"), "SECRET").unwrap();
        let w = d.join("writing");
        std::fs::create_dir(&w).unwrap();
        for k in ["../secret", "", "a mail to the team", "/etc/passwd"] {
            let g = guide(&w, k).unwrap();
            assert!(g.contains("Use the style alone") && g.contains(STYLE.trim()) && !g.contains("SECRET"), "{k}");
        }
    }

    #[test]
    fn a_file_that_can_not_be_used_is_an_error_and_stays_in_the_list() {
        let d = tmp("big");
        std::fs::write(d.join("big.md"), "a".repeat(MAX as usize + 1)).unwrap();
        assert!(guide(&d, "big").unwrap_err().contains("larger than"));
        assert!(list(&d).contains("- big:"));
    }
}
