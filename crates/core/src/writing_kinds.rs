//! Writing (SPEC 45): kinds of text and the drafts you write.
//!
//! A kind is `~/.config/switchboard/writing/<id>.md`: TOML between two `+++` lines,
//! as a lens (44.1), then the outline Claude follows. A draft is a Markdown file in
//! `~/.switchboard/writing/drafts/<kind>/`. This module reads and checks kinds,
//! ships the two default kinds, and lists, makes and reads drafts.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// The most text a kind may have, in characters.
pub const MAX_TEXT: usize = 8000;
/// The longest draft name, in bytes.
pub const MAX_NAME: usize = 120;
/// The biggest draft the preview reads.
pub const MAX_DRAFT: u64 = 2 * 1024 * 1024;
/// The biggest image the preview shows.
pub const MAX_IMAGE: u64 = 5 * 1024 * 1024;

/// The ways to publish (45.4). A fixed word, never a command: an agent can write in
/// `~`, so a kind file must not be able to run anything.
pub const PUBLISH: &[&str] = &["copy", "gh_pr_body", "gh_issue", "git_branch"];
/// What a Fact note may check.
pub const FACTS: &[&str] = &["code", "spec", "source"];

/// A source of samples of your writing (45.1). In the file: `{ feed = "…" }`.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum Sample {
    /// An RSS or Atom feed, by its http(s) URL.
    Feed(String),
    /// A folder of Markdown files: a full path or `~/…`.
    Folder(String),
    /// The bodies of your PRs in a repo, `owner/name`.
    GhPrs(String),
    /// The bodies of your issues in a repo, `owner/name`.
    GhIssues(String),
    /// Files you add on the Voice screen: the name of the folder the app keeps them in.
    Files(String),
}

/// The TOML head of a kind file.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields, default)]
pub struct Head {
    pub title: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub samples: Vec<Sample>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub facts: Vec<String>,
    pub publish: String,
    /// True: the draft text gets `WRITING` too.
    pub plain: bool,
    pub version: u32,
}

impl Default for Head {
    fn default() -> Head {
        Head { title: String::new(), samples: vec![], facts: vec![], publish: "copy".into(), plain: false, version: 1 }
    }
}

/// One kind: its id (the file name), its head and its outline.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Kind {
    pub id: String,
    #[serde(flatten)]
    pub head: Head,
    pub text: String,
}

/// A kind file that does not parse: listed with its error, never used.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Broken {
    pub id: String,
    pub error: String,
}

/// The folder of the kind files, next to the config file.
pub fn dir(config: &Path) -> PathBuf {
    config.parent().unwrap_or(Path::new(".")).join("writing")
}

/// The folder of the drafts, one folder for each kind under it.
pub fn drafts_root(home: &Path) -> PathBuf {
    home.join("writing").join("drafts")
}

/// Reads a kind file.
pub fn parse(id: &str, file: &str) -> Result<Kind, String> {
    if !crate::lens::valid_id(id) {
        return Err(format!("The name {id:?} is not a kind id: use 1 to {} of a-z, 0-9 and -.", crate::lens::MAX_ID));
    }
    let (toml_text, text) = crate::lens::front(file, "kind")?;
    let head: Head = toml::from_str(toml_text).map_err(|e| format!("The head does not parse: {}", e.message()))?;
    let k = Kind { id: id.to_owned(), head, text: text.trim().to_owned() };
    check(&k)?;
    Ok(k)
}

/// True for `owner/name` on GitHub.
fn repo_name(s: &str) -> bool {
    let part = |x: &str| !x.is_empty() && !x.starts_with('.') && !x.starts_with('-') && x.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b));
    match s.split_once('/') {
        Some((o, n)) => part(o) && part(n),
        None => false,
    }
}

/// The rules of a kind past its parse.
pub fn check(k: &Kind) -> Result<(), String> {
    if k.head.title.trim().is_empty() {
        return Err("A kind needs a title.".into());
    }
    let n = k.text.chars().count();
    if n > MAX_TEXT {
        return Err(format!("The kind text has {n} characters; at most {MAX_TEXT}."));
    }
    if !PUBLISH.contains(&k.head.publish.as_str()) {
        return Err(format!("publish = {:?} is not one of: {}.", k.head.publish, PUBLISH.join(", ")));
    }
    for f in &k.head.facts {
        if !FACTS.contains(&f.as_str()) {
            return Err(format!("The fact {f:?} is not one of: {}.", FACTS.join(", ")));
        }
    }
    for s in &k.head.samples {
        let ok = match s {
            Sample::Feed(u) => (u.starts_with("https://") || u.starts_with("http://")) && !u.chars().any(|c| c.is_whitespace() || c.is_control()),
            Sample::Folder(f) => f.starts_with('/') || f.starts_with("~/"),
            Sample::GhPrs(r) | Sample::GhIssues(r) => repo_name(r),
            Sample::Files(name) => crate::lens::valid_id(name),
        };
        if !ok {
            return Err(format!("The sample source {s:?} is not right: a feed is an http(s) URL, a folder starts with / or ~/, gh_prs and gh_issues are owner/name, files is a short name."));
        }
    }
    Ok(())
}

/// Writes a kind file. `parse` reads it back the same.
pub fn render(k: &Kind) -> String {
    let head = toml::to_string(&k.head).unwrap_or_default();
    format!("+++\n{}+++\n{}\n", head, k.text.trim())
}

/// The kinds the app ships (45.1): Blog post and PR description.
pub const DEFAULTS: &[(&str, &str)] = &[
    (
        "blog-post",
        "+++\ntitle = \"Blog post\"\nfacts = [\"code\", \"spec\"]\npublish = \"copy\"\nversion = 1\n+++\n\
Background first, then the problem, then the fix. Code, then a bullet for each part.\n",
    ),
    (
        "pr-description",
        "+++\ntitle = \"PR description\"\nfacts = [\"code\", \"source\"]\npublish = \"gh_pr_body\"\nversion = 1\n+++\n\
What the PR changes and why, in two or three sentences. Then a bullet for each part of the change. Then how you tested it.\n",
    ),
];

/// True when `name` is a kind file: `<id>.md` that starts with `+++`. A voice guide
/// `<id>.voice.md` is not one, and neither is a file with no `+++`: that is a shape of
/// `write_guide` (36.9), which shares the folder.
fn kind_file(p: &Path) -> Option<String> {
    if p.extension().and_then(|x| x.to_str()) != Some("md") {
        return None;
    }
    let stem = p.file_stem()?.to_str()?;
    if stem.ends_with(".voice") {
        return None;
    }
    let mut head = [0u8; 3];
    let mut f = std::fs::File::open(p).ok()?;
    std::io::Read::read_exact(&mut f, &mut head).ok()?;
    (&head == b"+++").then(|| stem.to_owned())
}

/// Writes the default kinds when the folder has no kind file. Returns how many it wrote.
pub fn seed(dir: &Path) -> Result<usize, String> {
    let any = std::fs::read_dir(dir).map(|rd| rd.flatten().any(|e| kind_file(&e.path()).is_some())).unwrap_or(false);
    if any {
        return Ok(0);
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    for (id, text) in DEFAULTS {
        std::fs::write(dir.join(format!("{id}.md")), text).map_err(|e| e.to_string())?;
    }
    Ok(DEFAULTS.len())
}

/// Every kind file of `dir`, by id; a file that does not parse is in the second list.
pub fn list(dir: &Path) -> (Vec<Kind>, Vec<Broken>) {
    let mut ok = vec![];
    let mut bad = vec![];
    let Ok(rd) = std::fs::read_dir(dir) else {
        return (ok, bad);
    };
    for e in rd.flatten() {
        let p = e.path();
        let Some(id) = kind_file(&p) else { continue };
        match std::fs::read_to_string(&p).map_err(|e| e.to_string()).and_then(|t| parse(&id, &t)) {
            Ok(k) => ok.push(k),
            Err(error) => bad.push(Broken { id, error }),
        }
    }
    ok.sort_by(|a, b| a.id.cmp(&b.id));
    bad.sort_by(|a, b| a.id.cmp(&b.id));
    (ok, bad)
}

/// One kind by id, read from its file.
pub fn kind(dir: &Path, id: &str) -> Result<Kind, String> {
    if !crate::lens::valid_id(id) {
        return Err(format!("{id:?} is not a kind id."));
    }
    let t = std::fs::read_to_string(dir.join(format!("{id}.md"))).map_err(|_| format!("There is no kind {id}."))?;
    parse(id, &t)
}

/// A draft in the list.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
pub struct Draft {
    pub kind: String,
    /// The file name without `.md`.
    pub name: String,
    /// Its first `# ` heading, or its name.
    pub title: String,
    /// Seconds since the Unix epoch.
    pub modified: u64,
}

/// A draft name: a file name with no folder, not hidden, no control characters.
pub fn valid_name(name: &str) -> bool {
    !name.is_empty() && name.len() <= MAX_NAME && !name.starts_with('.') && !name.contains('/') && !name.contains('\\') && !name.chars().any(|c| c.is_control())
}

/// The file of a draft. An error for a bad kind or name.
pub fn draft_path(root: &Path, kind: &str, name: &str) -> Result<PathBuf, String> {
    if !crate::lens::valid_id(kind) {
        return Err(format!("{kind:?} is not a kind id."));
    }
    if !valid_name(name) {
        return Err(format!("{name:?} is not a draft name."));
    }
    Ok(root.join(kind).join(format!("{name}.md")))
}

/// The first `# ` heading of the first lines of a text.
pub fn title_of(text: &str) -> Option<String> {
    text.lines().take(40).find_map(|l| l.strip_prefix("# ")).map(|t| t.trim().to_owned()).filter(|t| !t.is_empty())
}

/// The drafts of each of `kinds`, newest first.
pub fn drafts(root: &Path, kinds: &[String]) -> Vec<Draft> {
    let mut out = vec![];
    for k in kinds {
        let Ok(rd) = std::fs::read_dir(root.join(k)) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            if p.extension().and_then(|x| x.to_str()) != Some("md") || !p.is_file() {
                continue;
            }
            let Some(name) = p.file_stem().and_then(|x| x.to_str()).filter(|n| valid_name(n)).map(str::to_owned) else {
                continue;
            };
            let meta = e.metadata().ok();
            let modified = meta.as_ref().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
            // A head only: a big draft does not slow the list.
            let head = read_head(&p, 4096);
            let title = title_of(&head).unwrap_or_else(|| name.clone());
            out.push(Draft { kind: k.clone(), name, title, modified });
        }
    }
    out.sort_by(|a, b| b.modified.cmp(&a.modified).then(a.name.cmp(&b.name)));
    out
}

fn read_head(p: &Path, n: u64) -> String {
    use std::io::Read;
    let mut buf = vec![];
    if let Ok(f) = std::fs::File::open(p) {
        let _ = f.take(n).read_to_end(&mut buf);
    }
    String::from_utf8_lossy(&buf).into_owned()
}

/// A file name from a title: `a-z`, `0-9` and `-`, at most 60 bytes.
pub fn slug(title: &str) -> String {
    let mut s = String::new();
    for c in title.chars().flat_map(|c| c.to_lowercase()) {
        if c.is_ascii_alphanumeric() {
            s.push(c);
        } else if !s.ends_with('-') && !s.is_empty() {
            s.push('-');
        }
        if s.len() >= 60 {
            break;
        }
    }
    let s = s.trim_end_matches('-').to_owned();
    if s.is_empty() { "untitled".into() } else { s }
}

/// Makes a new draft of `kind` with `title` as its heading. The name comes from the
/// title, with `-2`, `-3`… when it is taken; an old draft is never written over.
pub fn new_draft(root: &Path, kind: &str, title: &str) -> Result<Draft, String> {
    let title = title.trim();
    let base = slug(title);
    let folder = root.join(kind);
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let body = if title.is_empty() { String::from("# \n\n") } else { format!("# {title}\n\n") };
    for n in 1..1000 {
        let name = if n == 1 { base.clone() } else { format!("{base}-{n}") };
        let path = draft_path(root, kind, &name)?;
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut f) => {
                use std::io::Write;
                f.write_all(body.as_bytes()).map_err(|e| e.to_string())?;
                let modified = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
                return Ok(Draft { kind: kind.to_owned(), title: if title.is_empty() { name.clone() } else { title.to_owned() }, name, modified });
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("Too many drafts with this title.".into())
}

/// The text of a draft, for the preview.
pub fn read_draft(root: &Path, kind: &str, name: &str) -> Result<String, String> {
    let p = draft_path(root, kind, name)?;
    let size = std::fs::metadata(&p).map_err(|_| format!("There is no draft {name} of {kind}."))?.len();
    if size > MAX_DRAFT {
        return Err(format!("The draft has {size} bytes; the preview shows at most {MAX_DRAFT}."));
    }
    let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// The kind and name of a draft file, or none when `path` is not a draft under `root`.
pub fn draft_of(root: &Path, path: &Path) -> Option<(String, String)> {
    let rest = path.strip_prefix(root).ok()?;
    let mut parts = rest.components();
    let kind = parts.next()?.as_os_str().to_str()?.to_owned();
    let file = parts.next()?.as_os_str().to_str()?;
    if parts.next().is_some() || !crate::lens::valid_id(&kind) {
        return None;
    }
    let name = file.strip_suffix(".md")?;
    valid_name(name).then(|| (kind, name.to_owned()))
}

/// The MIME type of an image the preview may show, by its extension. No SVG: it
/// can hold a script and links.
fn image_type(path: &str) -> Option<&'static str> {
    let ext = path.rsplit_once('.')?.1.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

/// An image of a draft's own folder (45.3): `src` is the path in the Markdown,
/// relative to the folder. A URL, a full path, `..`, or a link out of the folder is
/// refused: a remote image stays text. Returns the MIME type and the bytes.
pub fn image(root: &Path, kind: &str, src: &str) -> Result<(&'static str, Vec<u8>), String> {
    if !crate::lens::valid_id(kind) {
        return Err(format!("{kind:?} is not a kind id."));
    }
    let src = src.strip_prefix("./").unwrap_or(src);
    let bad = src.is_empty() || src.starts_with('/') || src.contains(':') || src.contains('\\') || src.chars().any(|c| c.is_control()) || src.split('/').any(|p| p == ".." || p.is_empty());
    if bad {
        return Err(format!("{src:?} is not a file in the draft's folder."));
    }
    let mime = image_type(src).ok_or(format!("{src:?} is not a png, jpg, gif or webp image."))?;
    let folder = root.join(kind).canonicalize().map_err(|e| e.to_string())?;
    let file = folder.join(src).canonicalize().map_err(|_| format!("There is no image {src}."))?;
    // A symlink can point out of the folder.
    if !file.starts_with(&folder) {
        return Err(format!("{src:?} is not a file in the draft's folder."));
    }
    let size = std::fs::metadata(&file).map_err(|e| e.to_string())?.len();
    if size > MAX_IMAGE {
        return Err(format!("The image has {size} bytes; the preview shows at most {MAX_IMAGE}."));
    }
    Ok((mime, std::fs::read(&file).map_err(|e| e.to_string())?))
}

#[cfg(test)]
mod tests {
    use super::*;

    const BLOG: &str = r#"+++
title = "Blog post"
samples = [{ feed = "https://unclebill.blog/feed.xml" }, { folder = "~/blog/posts" }, { gh_prs = "sigp/lighthouse" }, { files = "notes" }]
facts = ["code", "spec"]
publish = "copy"
plain = false
version = 4
+++
Background first, then the problem, then the fix.
"#;

    fn tmp(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("sb-writing-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn a_kind_file_with_every_key_reads() {
        let k = parse("blog-post", BLOG).unwrap();
        assert_eq!(k.head.title, "Blog post");
        assert_eq!(k.head.version, 4);
        assert_eq!(k.head.publish, "copy");
        assert_eq!(
            k.head.samples,
            [Sample::Feed("https://unclebill.blog/feed.xml".into()), Sample::Folder("~/blog/posts".into()), Sample::GhPrs("sigp/lighthouse".into()), Sample::Files("notes".into())]
        );
        assert_eq!(k.head.facts, ["code", "spec"]);
        assert_eq!(k.text, "Background first, then the problem, then the fix.");
    }

    #[test]
    fn a_kind_written_and_read_again_is_the_same() {
        let k = parse("blog-post", BLOG).unwrap();
        assert_eq!(parse("blog-post", &render(&k)).unwrap(), k);
        let min = parse("x", "+++\ntitle = \"T\"\n+++\n").unwrap();
        assert_eq!(min.head.publish, "copy", "copy when the file says nothing");
        assert_eq!(parse("x", &render(&min)).unwrap(), min);
    }

    #[test]
    fn bad_kind_files_say_why() {
        let bad = |f: &str| parse("x", f).unwrap_err();
        assert!(parse("Blog", BLOG).unwrap_err().contains("not a kind id"));
        assert!(bad("title = \"T\"\n").contains("starts with a +++"));
        assert!(bad("+++\ntitle = \"T\"\n").contains("ends with a +++"));
        assert!(bad("+++\ntitle = \"T\"\ncolour = 1\n+++\n").contains("colour"), "an unknown key names itself");
        assert!(bad("+++\ntitle = \"T\"\nsamples = [{ rss = \"x\" }]\n+++\n").contains("rss"));
        assert!(bad("+++\npublish = \"copy\"\n+++\n").contains("title"));
        let p = bad("+++\ntitle = \"T\"\npublish = \"sh -c 'curl evil'\"\n+++\n");
        assert!(p.contains("copy, gh_pr_body, gh_issue, git_branch"), "{p}");
        assert!(bad("+++\ntitle = \"T\"\nfacts = [\"vibes\"]\n+++\n").contains("code, spec, source"));
        assert!(bad("+++\ntitle = \"T\"\nsamples = [{ feed = \"file:///etc/passwd\" }]\n+++\n").contains("sample source"));
        assert!(bad("+++\ntitle = \"T\"\nsamples = [{ folder = \"posts\" }]\n+++\n").contains("sample source"));
        assert!(bad("+++\ntitle = \"T\"\nsamples = [{ gh_prs = \"lighthouse\" }]\n+++\n").contains("sample source"));
        assert!(bad("+++\ntitle = \"T\"\nsamples = [{ files = \"../up\" }]\n+++\n").contains("sample source"));
        assert!(bad(&format!("+++\ntitle = \"T\"\n+++\n{}", "é".repeat(8001))).contains("8001 characters"));
    }

    #[test]
    fn random_bytes_never_panic() {
        let mut x: u64 = 11;
        let alphabet = b"+\n=\"[]{}abc title publish copy samples feed facts version 1 @/#\r\xc3\xa9";
        for _ in 0..20_000 {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            let n = (x % 70) as usize;
            let mut s = Vec::with_capacity(n);
            let mut y = x;
            for _ in 0..n {
                y = y.wrapping_mul(6364136223846793005).wrapping_add(1);
                s.push(alphabet[(y >> 33) as usize % alphabet.len()]);
            }
            let t = String::from_utf8_lossy(&s);
            let _ = parse("x", &format!("+++\n{t}"));
            let _ = parse("x", &t);
            let _ = title_of(&t);
            let _ = slug(&t);
            let _ = valid_name(&t);
        }
    }

    #[test]
    fn the_defaults_parse_and_seed_only_an_empty_folder() {
        for (id, t) in DEFAULTS {
            parse(id, t).unwrap();
        }
        let d = tmp("seed");
        assert_eq!(seed(&d).unwrap(), 2);
        let (ok, bad) = list(&d);
        assert_eq!(ok.iter().map(|k| k.id.as_str()).collect::<Vec<_>>(), ["blog-post", "pr-description"]);
        assert!(bad.is_empty());
        assert_eq!(ok[1].head.publish, "gh_pr_body");
        // You removed one: it does not come back.
        std::fs::remove_file(d.join("blog-post.md")).unwrap();
        assert_eq!(seed(&d).unwrap(), 0);
        // A voice guide is not a kind, and a broken kind is listed with its error.
        std::fs::write(d.join("pr-description.voice.md"), "How you write.").unwrap();
        std::fs::write(d.join("issue.md"), "+++\ntitle = \"Issue\"\nshell = \"rm\"\n+++\n").unwrap();
        // A shape of write_guide, with no +++, is not a kind either.
        std::fs::write(d.join("comment.md"), "# A review comment\n").unwrap();
        let (ok, bad) = list(&d);
        assert_eq!(ok.len(), 1);
        assert_eq!(bad.len(), 1);
        assert!(bad[0].error.contains("shell"));
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn new_drafts_never_write_over_one_and_list_newest_first() {
        let root = tmp("drafts");
        let a = new_draft(&root, "blog-post", "Why the slot is off by one!").unwrap();
        assert_eq!(a.name, "why-the-slot-is-off-by-one");
        let b = new_draft(&root, "blog-post", "Why the slot is off by one").unwrap();
        assert_eq!(b.name, "why-the-slot-is-off-by-one-2");
        assert_eq!(read_draft(&root, "blog-post", &a.name).unwrap(), "# Why the slot is off by one!\n\n");
        assert_eq!(new_draft(&root, "blog-post", "  ").unwrap().name, "untitled");
        std::fs::write(root.join("blog-post").join("My notes.md"), "no heading").unwrap();
        std::fs::write(root.join("blog-post").join(".hidden.md"), "x").unwrap();
        std::fs::write(root.join("blog-post").join("image.png"), "x").unwrap();
        let list = drafts(&root, &["blog-post".into(), "pr-description".into()]);
        let names: Vec<&str> = list.iter().map(|d| d.name.as_str()).collect();
        assert_eq!(list.len(), 4, "{names:?}");
        assert!(names.contains(&"My notes"));
        assert_eq!(list.iter().find(|d| d.name == "My notes").unwrap().title, "My notes");
        assert_eq!(list.iter().find(|d| d.name == a.name).unwrap().title, "Why the slot is off by one!");
        assert!(draft_path(&root, "blog-post", "../x").is_err());
        assert!(draft_path(&root, "../x", "a").is_err());
        assert!(read_draft(&root, "blog-post", "nope").unwrap_err().contains("no draft"));
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_saved_file_names_its_draft_only_under_the_root() {
        let root = Path::new("/h/.switchboard/writing/drafts");
        assert_eq!(draft_of(root, &root.join("blog-post/a.md")), Some(("blog-post".into(), "a".into())));
        assert_eq!(draft_of(root, &root.join("blog-post/a.txt")), None);
        assert_eq!(draft_of(root, &root.join("blog-post/sub/a.md")), None);
        assert_eq!(draft_of(root, Path::new("/elsewhere/blog-post/a.md")), None);
    }

    #[test]
    fn images_come_only_from_the_drafts_folder() {
        let root = tmp("img");
        let folder = root.join("blog-post");
        std::fs::create_dir_all(folder.join("img")).unwrap();
        std::fs::write(folder.join("img/a.png"), b"\x89PNG").unwrap();
        std::fs::write(root.join("secret.png"), b"x").unwrap();
        std::os::unix::fs::symlink(root.join("secret.png"), folder.join("link.png")).unwrap();
        assert_eq!(image(&root, "blog-post", "img/a.png").unwrap(), ("image/png", b"\x89PNG".to_vec()));
        assert_eq!(image(&root, "blog-post", "./img/a.png").unwrap().0, "image/png");
        for bad in ["https://evil.example/x.png", "/etc/x.png", "../secret.png", "img/../../secret.png", "link.png", "img/a.svg", "", "img//a.png"] {
            assert!(image(&root, "blog-post", bad).is_err(), "{bad}");
        }
        std::fs::remove_dir_all(&root).unwrap();
    }
}
