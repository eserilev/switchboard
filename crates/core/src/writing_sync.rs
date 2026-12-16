//! Writing on two machines (SPEC 45.7): the rules of the sync and its file work. The
//! link between the hubs is `hub_writing_sync`.
//!
//! One side decides: the computer with `remote`. It has three lists of `key → hash`:
//! its own files, the server's, and the base, which is what both had after the last
//! sync. A file that differs from the base changed on that side. The server only
//! answers: it gives a file, or changes one when its hash is still the one the
//! computer saw. So a file that changes in between is never written over.
//!
//! Every file that a sync replaces or deletes goes to the folder `old` first.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// The largest text and the largest image, in bytes: what the Writing screen shows.
const MAX_TEXT: u64 = 2_000_000;
const MAX_IMAGE: u64 = 5 * 1024 * 1024;
/// The most files on one side.
const MAX_FILES: usize = 5_000;
/// A file that changed less than this ago can still be in the middle of a write.
const SETTLE: Duration = Duration::from_millis(700);
/// How long a replaced file stays in `old`.
const KEEP_OLD: Duration = Duration::from_secs(90 * 86400);
/// The id of a folder. A folder that was removed and made again has a new one.
const ID_FILE: &str = ".sync-id";

pub type Files = BTreeMap<String, String>;

/// The folders of this machine.
#[derive(Clone, Debug)]
pub struct Roots {
    /// `~/.switchboard/writing/drafts`, with a folder for each kind.
    pub drafts: PathBuf,
    /// `~/.config/switchboard/writing`: the kinds and the files of `write_guide`.
    pub kinds: PathBuf,
    /// `~/.switchboard/writing/old`: the files that a sync replaced or deleted.
    pub old: PathBuf,
}

/// What one side has.
#[derive(Serialize, Deserialize, Debug, Clone, Default, PartialEq)]
pub struct Listing {
    pub files: Files,
    /// Files that are there but do not sync now: too large, not readable, a symlink,
    /// or in the middle of a write. They are not deleted files.
    #[serde(default)]
    pub skip: BTreeSet<String>,
    /// The id of each root.
    #[serde(default)]
    pub ids: BTreeMap<String, String>,
}

/// What both sides had after the last sync, and the ids of the folders then.
#[derive(Serialize, Deserialize, Debug, Clone, Default, PartialEq)]
pub struct Base {
    pub files: Files,
    pub mine: BTreeMap<String, String>,
    pub theirs: BTreeMap<String, String>,
}

impl Base {
    /// A folder that was made again did not have its files deleted by you: its base
    /// goes, so the files of both sides come together and none is deleted.
    pub fn check_ids(&mut self, mine: &Listing, theirs: &Listing) {
        for root in ["drafts", "kinds"] {
            if self.mine.get(root) != mine.ids.get(root) || self.theirs.get(root) != theirs.ids.get(root) {
                self.files.retain(|k, _| !k.starts_with(&format!("{root}/")));
            }
        }
        self.mine = mine.ids.clone();
        self.theirs = theirs.ids.clone();
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Act {
    /// Both have the same: only the base changes.
    Same(String),
    /// The server's version comes here. A file that is gone there goes here too.
    Pull(String),
    /// This machine's version goes to the server.
    Push(String),
    /// Both changed it: keep both.
    Both(String),
}

/// What to do for each file that is not the same on both sides and in the base.
pub fn plan(mine: &Listing, theirs: &Listing, base: &Files) -> Vec<Act> {
    let keys: BTreeSet<&String> = mine.files.keys().chain(theirs.files.keys()).chain(base.keys()).collect();
    let mut out = vec![];
    for k in keys {
        if mine.skip.contains(k) || theirs.skip.contains(k) {
            continue;
        }
        let (m, t, b) = (mine.files.get(k), theirs.files.get(k), base.get(k));
        let k = k.clone();
        if m == t {
            if m != b {
                out.push(Act::Same(k));
            }
        } else if t == b {
            out.push(Act::Push(k));
        } else if m == b {
            out.push(Act::Pull(k));
        // Deleted on one side and edited on the other: the edit stays.
        } else if t.is_none() {
            out.push(Act::Push(k));
        } else if m.is_none() {
            out.push(Act::Pull(k));
        } else {
            out.push(Act::Both(k));
        }
    }
    out
}

/// The key for the other machine's version of `key`: `post.md` → `post-from-box.md`.
/// A key that already holds that version is used again, so a sync that stopped half
/// way makes no second copy.
pub fn copy_key(key: &str, machine: &str, hash: &str, mine: &Listing, theirs: &Listing) -> Option<String> {
    let (stem, ext) = key.rsplit_once('.')?;
    let machine: String = machine.to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).take(30).collect();
    (1..1000)
        .map(|n| if n == 1 { format!("{stem}-from-{machine}.{ext}") } else { format!("{stem}-from-{machine}-{n}.{ext}") })
        .find(|k| {
            let free = |l: &Listing| !l.skip.contains(k) && l.files.get(k).is_none_or(|h| h == hash);
            free(mine) && free(theirs)
        })
        .filter(|k| valid_key(k))
}

pub fn hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// The largest size of a file with this name, or none for a type that does not sync.
fn max_size(name: &str) -> Option<u64> {
    match name.rsplit_once('.')?.1 {
        "md" => Some(MAX_TEXT),
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "PNG" | "JPG" | "JPEG" => Some(MAX_IMAGE),
        _ => None,
    }
}

/// `kinds/<name>.md`, or `drafts/<kind>/<file>` with at most three folders more.
/// No hidden part, no `..`, no control character: a key never leaves its folder.
pub fn valid_key(key: &str) -> bool {
    let parts: Vec<&str> = key.split('/').collect();
    let part = |p: &&str| !p.is_empty() && p.len() <= 200 && !p.starts_with('.') && !p.contains('\\') && !p.chars().any(|c| c.is_control());
    if !parts.iter().all(part) || key.len() > 600 || parts.last().is_none_or(|f| max_size(f).is_none()) {
        return false;
    }
    match parts[0] {
        "kinds" => parts.len() == 2 && key.ends_with(".md"),
        "drafts" => (3..=6).contains(&parts.len()) && crate::lens::valid_id(parts[1]),
        _ => false,
    }
}

/// Hashes of files that did not change since the last look.
#[derive(Default)]
pub struct Cache(HashMap<PathBuf, (SystemTime, u64, u64, String)>);

impl Roots {
    fn root(&self, name: &str) -> &Path {
        if name == "kinds" { &self.kinds } else { &self.drafts }
    }

    /// The file of a key. The folder it is in must be a real folder under the root:
    /// a symlink can point anywhere.
    fn path(&self, key: &str, make: bool) -> Result<PathBuf, String> {
        if !valid_key(key) {
            return Err(format!("{key:?} does not sync."));
        }
        let (root, rest) = key.split_once('/').ok_or("no folder")?;
        let root = self.root(root);
        let path = root.join(rest);
        let dir = path.parent().ok_or("no folder")?;
        if make {
            std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        }
        if let Ok(real) = dir.canonicalize() {
            if !real.starts_with(root.canonicalize().map_err(|e| e.to_string())?) {
                return Err(format!("{} is outside of the Writing folder.", dir.display()));
            }
        }
        Ok(path)
    }

    /// What this machine has. An error when a folder can not be read: then nothing
    /// syncs, because a file that can not be seen is not a deleted file.
    pub fn scan(&self, cache: &mut Cache) -> Result<Listing, String> {
        let mut l = Listing::default();
        let mut seen = HashMap::new();
        for name in ["drafts", "kinds"] {
            let root = self.root(name);
            std::fs::create_dir_all(root).map_err(|e| format!("{}: {e}", root.display()))?;
            l.ids.insert(name.into(), folder_id(root)?);
            walk(root, name, &mut l, cache, &mut seen)?;
        }
        cache.0 = seen;
        Ok(l)
    }

    /// The bytes of a file with this hash, and its time.
    pub fn read(&self, key: &str, want: &str) -> Result<(Vec<u8>, u64), String> {
        let path = self.path(key, false)?;
        let bytes = self.current(&path)?.ok_or(format!("{key} is gone."))?;
        if hash(&bytes) != want {
            return Err(format!("{key} changed."));
        }
        let at = std::fs::metadata(&path).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
        Ok((bytes, at))
    }

    /// The bytes at `path`, or none when there is no file.
    fn current(&self, path: &Path) -> Result<Option<Vec<u8>>, String> {
        match std::fs::symlink_metadata(path) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(format!("{}: {e}", path.display())),
            Ok(m) if !m.is_file() => Err(format!("{} is not a file.", path.display())),
            Ok(_) => std::fs::read(path).map(Some).map_err(|e| format!("{}: {e}", path.display())),
        }
    }

    /// Writes (`new`) or deletes (none) a file, when it still has the hash `expect`
    /// (none: there is no file). `at` is the time of the file on the other machine.
    pub fn apply(&self, cache: &mut Cache, key: &str, expect: Option<&str>, new: Option<&[u8]>, at: u64) -> Result<(), String> {
        let path = self.path(key, new.is_some())?;
        if let Some(b) = new {
            let max = max_size(key).unwrap_or(0);
            if b.len() as u64 > max {
                return Err(format!("{key} is larger than {max} bytes."));
            }
        }
        // The new file can look like the old one: the same size, time and place on disk.
        cache.0.remove(&path);
        let now = self.current(&path)?;
        let same = |b: &Option<Vec<u8>>| b.as_ref().map(|b| hash(b)).as_deref() == expect;
        if now.as_deref() == new {
            return Ok(());
        }
        if !same(&now) {
            return Err(format!("{key} changed."));
        }
        if let Some(b) = &now {
            self.keep_old(key, b)?;
        }
        let Some(bytes) = new else {
            // Once more, just before: an editor can write at any time.
            if !same(&self.current(&path)?) {
                return Err(format!("{key} changed."));
            }
            return std::fs::remove_file(&path).map_err(|e| format!("{}: {e}", path.display()));
        };
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("file");
        let tmp = path.with_file_name(format!(".{name}.{}.sync", std::process::id()));
        let done = (|| {
            let mut f = std::fs::File::create(&tmp)?;
            f.write_all(bytes)?;
            if at > 0 {
                let _ = f.set_modified(UNIX_EPOCH + Duration::from_secs(at));
            }
            f.sync_all()?;
            if let Ok(m) = std::fs::metadata(&path) {
                let _ = std::fs::set_permissions(&tmp, m.permissions());
            }
            if now.is_none() {
                // A link never replaces a file that came in the meantime.
                std::fs::hard_link(&tmp, &path)
            } else if same(&self.current(&path).map_err(std::io::Error::other)?) {
                std::fs::rename(&tmp, &path)
            } else {
                Err(std::io::Error::other("it changed"))
            }
        })();
        let _ = std::fs::remove_file(&tmp);
        done.map_err(|e| format!("{key}: {e}"))
    }

    /// Puts a version in `old/<date>/`, with a part of its hash in the name.
    fn keep_old(&self, key: &str, bytes: &[u8]) -> Result<(), String> {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
        let (stem, ext) = key.rsplit_once('.').unwrap_or((key, "md"));
        let path = self.old.join(crate::hub_today::ymd(now)).join(format!("{stem}.{}.{ext}", &hash(bytes)[..8]));
        let fail = |e: std::io::Error| format!("{}: {e}", path.display());
        std::fs::create_dir_all(path.parent().ok_or("no folder")?).map_err(fail)?;
        std::fs::write(&path, bytes).map_err(fail)
    }

    /// Removes the days of `old` that are past their time.
    pub fn prune_old(&self) {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
        let first = crate::hub_today::ymd(now.saturating_sub(KEEP_OLD.as_secs()));
        for e in std::fs::read_dir(&self.old).into_iter().flatten().flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let day = name.len() == 10 && name.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() });
            if day && name < first && e.file_type().is_ok_and(|t| t.is_dir()) {
                let _ = std::fs::remove_dir_all(e.path());
            }
        }
    }
}

/// The id of a folder, made at the first look.
fn folder_id(root: &Path) -> Result<String, String> {
    let file = root.join(ID_FILE);
    if let Ok(t) = std::fs::read_to_string(&file) {
        let t = t.trim().to_owned();
        if !t.is_empty() && t.len() <= 64 {
            return Ok(t);
        }
    }
    let mut b = [0u8; 16];
    std::fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(&mut b)).map_err(|e| e.to_string())?;
    let id: String = b.iter().map(|b| format!("{b:02x}")).collect();
    std::fs::write(&file, &id).map_err(|e| format!("{}: {e}", file.display()))?;
    Ok(id)
}

fn walk(dir: &Path, key: &str, l: &mut Listing, cache: &Cache, seen: &mut HashMap<PathBuf, (SystemTime, u64, u64, String)>) -> Result<(), String> {
    use std::os::unix::fs::MetadataExt;
    let fail = |e: std::io::Error| format!("{}: {e}", dir.display());
    for e in std::fs::read_dir(dir).map_err(fail)? {
        let e = e.map_err(fail)?;
        let file = e.file_name();
        let Some(name) = file.to_str() else { continue };
        let key = format!("{key}/{name}");
        let path = e.path();
        // A file that went away since the folder was read is not there.
        let Ok(m) = std::fs::symlink_metadata(&path) else { continue };
        if m.is_dir() {
            if !name.starts_with('.') && key.starts_with("drafts/") && key.split('/').count() <= 5 {
                walk(&path, &key, l, cache, seen)?;
            }
            continue;
        }
        if !valid_key(&key) {
            continue;
        }
        if l.files.len() + l.skip.len() >= MAX_FILES {
            return Err(format!("There are more than {MAX_FILES} files in Writing."));
        }
        let at = m.modified().unwrap_or(UNIX_EPOCH);
        let busy = at.elapsed().is_ok_and(|d| d < SETTLE);
        if !m.is_file() || busy || m.len() > max_size(name).unwrap_or(0) {
            l.skip.insert(key);
            continue;
        }
        let known = cache.0.get(&path).filter(|c| c.0 == at && c.1 == m.len() && c.2 == m.ino()).map(|c| c.3.clone());
        match known.map(Ok).unwrap_or_else(|| std::fs::read(&path).map(|b| hash(&b))) {
            Ok(h) => {
                seen.insert(path, (at, m.len(), m.ino(), h.clone()));
                l.files.insert(key, h);
            }
            Err(_) => {
                l.skip.insert(key);
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn roots(name: &str) -> Roots {
        let d = std::env::temp_dir().join(format!("sb-wsync-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        Roots { drafts: d.join("drafts"), kinds: d.join("kinds"), old: d.join("old") }
    }

    fn put(r: &Roots, key: &str, text: &str) {
        let p = r.path(key, true).unwrap();
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, text).unwrap();
        age(&p);
    }

    /// Makes a file old enough to sync.
    fn age(p: &Path) {
        std::fs::File::options().write(true).open(p).unwrap().set_modified(SystemTime::now() - Duration::from_secs(5)).unwrap();
    }

    fn get(r: &Roots, key: &str) -> Option<String> {
        std::fs::read_to_string(r.path(key, false).unwrap()).ok()
    }

    /// One sync of two folders on this disk, as the hubs do it over the link. It
    /// stops after `steps` changes, as when the link goes down.
    fn sync(a: &Roots, b: &Roots, base: &mut Base, mut steps: usize) -> Vec<String> {
        let mut copies = vec![];
        let (mut la, mut lb) = (a.scan(&mut Cache::default()).unwrap(), b.scan(&mut Cache::default()).unwrap());
        base.check_ids(&la, &lb);
        let mut step = || {
            let go = steps > 0;
            steps = steps.saturating_sub(1);
            go
        };
        for act in plan(&la, &lb, &base.files) {
            let copy = |from: &Roots, to: &Roots, lf: &Listing, lt: &mut Listing, k: &str| {
                let (h, e) = (lf.files.get(k).cloned(), lt.files.get(k).cloned());
                let data = h.as_ref().map(|h| from.read(k, h).unwrap().0);
                to.apply(&mut Cache::default(), k, e.as_deref(), data.as_deref(), 1).unwrap();
                match h {
                    Some(h) => lt.files.insert(k.into(), h),
                    None => lt.files.remove(k),
                };
            };
            match act {
                Act::Same(_) => {}
                Act::Pull(ref k) => {
                    if !step() {
                        return copies;
                    }
                    copy(b, a, &lb, &mut la, k);
                }
                Act::Push(ref k) => {
                    if !step() {
                        return copies;
                    }
                    copy(a, b, &la, &mut lb, k);
                }
                Act::Both(ref k) => {
                    let h = lb.files[k].clone();
                    let c = copy_key(k, "box", &h, &la, &lb).unwrap();
                    let data = b.read(k, &h).unwrap().0;
                    for (r, l) in [(a, &mut la), (b, &mut lb)] {
                        if !step() {
                            return copies;
                        }
                        r.apply(&mut Cache::default(), &c, l.files.get(&c).map(|s| s.as_str()), Some(&data), 1).unwrap();
                        l.files.insert(c.clone(), h.clone());
                    }
                    base.files.insert(c.clone(), h);
                    copies.push(c);
                    if !step() {
                        return copies;
                    }
                    copy(a, b, &la, &mut lb, k);
                }
            }
            let (Act::Same(k) | Act::Pull(k) | Act::Push(k) | Act::Both(k)) = act;
            assert_eq!(la.files.get(&k), lb.files.get(&k));
            match la.files.get(&k) {
                Some(h) => base.files.insert(k, h.clone()),
                None => base.files.remove(&k),
            };
        }
        copies
    }

    #[test]
    fn a_change_goes_to_the_other_side_and_both_changes_stay() {
        let (a, b, mut base) = (roots("a1"), roots("b1"), Base::default());
        put(&a, "drafts/blog-post/one.md", "# One");
        put(&a, "drafts/blog-post/img/chart.png", "png");
        put(&b, "kinds/blog-post.md", "+++");
        assert!(sync(&a, &b, &mut base, 99).is_empty());
        assert_eq!(get(&b, "drafts/blog-post/one.md").unwrap(), "# One");
        assert_eq!(get(&b, "drafts/blog-post/img/chart.png").unwrap(), "png");
        assert_eq!(get(&a, "kinds/blog-post.md").unwrap(), "+++");

        put(&b, "drafts/blog-post/one.md", "# One, on the box");
        sync(&a, &b, &mut base, 99);
        assert_eq!(get(&a, "drafts/blog-post/one.md").unwrap(), "# One, on the box");

        put(&a, "drafts/blog-post/one.md", "# Mac");
        put(&b, "drafts/blog-post/one.md", "# Box");
        assert_eq!(sync(&a, &b, &mut base, 99), ["drafts/blog-post/one-from-box.md"]);
        for r in [&a, &b] {
            assert_eq!(get(r, "drafts/blog-post/one.md").unwrap(), "# Mac");
            assert_eq!(get(r, "drafts/blog-post/one-from-box.md").unwrap(), "# Box");
        }
        // Again: nothing to do.
        assert!(plan(&a.scan(&mut Cache::default()).unwrap(), &b.scan(&mut Cache::default()).unwrap(), &base.files).is_empty());
    }

    #[test]
    fn a_delete_goes_over_but_an_edit_wins_and_the_old_text_stays() {
        let (a, b, mut base) = (roots("a2"), roots("b2"), Base::default());
        for n in ["x", "y"] {
            put(&a, &format!("drafts/blog-post/{n}.md"), n);
        }
        sync(&a, &b, &mut base, 99);
        for n in ["x", "y"] {
            std::fs::remove_file(a.path(&format!("drafts/blog-post/{n}.md"), false).unwrap()).unwrap();
        }
        put(&b, "drafts/blog-post/y.md", "y edited");
        sync(&a, &b, &mut base, 99);
        assert_eq!(get(&b, "drafts/blog-post/x.md"), None);
        assert_eq!(get(&a, "drafts/blog-post/y.md").unwrap(), "y edited");
        let day = std::fs::read_dir(&b.old).unwrap().next().unwrap().unwrap().path();
        assert_eq!(std::fs::read_to_string(day.join(format!("drafts/blog-post/x.{}.md", &hash(b"x")[..8]))).unwrap(), "x");
    }

    #[test]
    fn a_folder_that_was_lost_gets_its_files_back() {
        let (a, b, mut base) = (roots("a3"), roots("b3"), Base::default());
        put(&a, "drafts/blog-post/x.md", "x");
        put(&a, "kinds/mine.md", "k");
        sync(&a, &b, &mut base, 99);
        // The server lost its folders, and a new draft made one of them again.
        std::fs::remove_dir_all(&b.drafts).unwrap();
        std::fs::remove_dir_all(&b.kinds).unwrap();
        put(&b, "drafts/blog-post/new.md", "new");
        sync(&a, &b, &mut base, 99);
        for r in [&a, &b] {
            assert_eq!(get(r, "drafts/blog-post/x.md").unwrap(), "x");
            assert_eq!(get(r, "drafts/blog-post/new.md").unwrap(), "new");
            assert_eq!(get(r, "kinds/mine.md").unwrap(), "k");
        }
    }

    #[test]
    fn a_file_that_changed_since_the_list_is_not_written_over() {
        let r = roots("cas");
        put(&r, "drafts/blog-post/x.md", "typed just now");
        let old = hash(b"old");
        for new in [Some(&b"other"[..]), None] {
            assert!(r.apply(&mut Cache::default(), "drafts/blog-post/x.md", Some(&old), new, 1).unwrap_err().contains("changed"));
            assert!(r.apply(&mut Cache::default(), "drafts/blog-post/x.md", None, Some(b"other"), 1).is_err());
        }
        assert!(r.read("drafts/blog-post/x.md", &old).is_err());
        assert_eq!(get(&r, "drafts/blog-post/x.md").unwrap(), "typed just now");
    }

    #[test]
    fn keys_stay_in_their_folder() {
        for k in ["kinds/a.md", "kinds/blog-post.voice.md", "drafts/blog-post/My notes.md", "drafts/blog-post/img/a.png"] {
            assert!(valid_key(k), "{k}");
        }
        for k in [
            "", "a.md", "kinds/../config.md", "kinds/x/a.md", "kinds/a.png", "kinds/.sync-id", "drafts/a.md", "drafts/Bad Kind/a.md", "drafts/blog-post/../../a.md",
            "drafts/blog-post/a.sh", "drafts/blog-post//a.md", "/etc/a.md", "drafts/blog-post/.a.md", "drafts/blog-post/a\n.md", "old/blog-post/a.md", "drafts/b/1/2/3/4/a.md",
        ] {
            assert!(!valid_key(k), "{k}");
        }
        // A symlink is skipped, not deleted, and a folder that points out is refused.
        let r = roots("link");
        put(&r, "drafts/blog-post/real.md", "x");
        let out = r.old.parent().unwrap().join("outside");
        std::fs::create_dir_all(&out).unwrap();
        std::os::unix::fs::symlink(r.drafts.join("blog-post/real.md"), r.drafts.join("blog-post/link.md")).unwrap();
        std::os::unix::fs::symlink(&out, r.drafts.join("issue")).unwrap();
        let l = r.scan(&mut Cache::default()).unwrap();
        assert!(l.skip.contains("drafts/blog-post/link.md") && l.files.len() == 1, "{l:?}");
        assert!(r.apply(&mut Cache::default(), "drafts/issue/a.md", None, Some(b"x"), 1).is_err());
        assert!(!out.join("a.md").exists());
    }

    #[test]
    fn a_file_in_the_middle_of_a_write_waits() {
        let r = roots("busy");
        std::fs::create_dir_all(r.drafts.join("blog-post")).unwrap();
        std::fs::write(r.drafts.join("blog-post/x.md"), "half").unwrap();
        let l = r.scan(&mut Cache::default()).unwrap();
        assert!(l.files.is_empty() && l.skip.contains("drafts/blog-post/x.md"));
        let base = Files::from([("drafts/blog-post/x.md".to_owned(), hash(b"whole"))]);
        assert!(plan(&l, &Listing { files: base.clone(), ..Default::default() }, &base).is_empty());
    }

    /// Random edits, deletes and cuts of the link. No text that you wrote last on a
    /// side is ever lost: it is in a file or in `old` of one side. At the end both
    /// sides are the same.
    #[test]
    fn random_edits_on_both_sides_lose_nothing() {
        let mut seed = 0x9e37_79b9_7f4a_7c15u64;
        let mut rnd = |n: u64| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed % n
        };
        fn texts(dir: &Path, out: &mut BTreeSet<String>) {
            for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
                if e.path().is_dir() { texts(&e.path(), out) } else { out.extend(std::fs::read_to_string(e.path())) }
            }
        }
        for round in 0..60 {
            let (a, b, mut base) = (roots("ra"), roots("rb"), Base::default());
            let mut written: BTreeSet<String> = BTreeSet::new();
            for n in 0..25 {
                let side = if rnd(2) == 0 { &a } else { &b };
                let key = format!("drafts/blog-post/d{}.md", rnd(3));
                match rnd(6) {
                    0..=2 => {
                        // Your own edit replaces your own text: only the last one counts.
                        if let Some(t) = get(side, &key) {
                            written.remove(&t);
                        }
                        let t = format!("{round}-{n}");
                        put(side, &key, &t);
                        written.insert(t);
                    }
                    3 => {
                        if let Some(t) = get(side, &key) {
                            written.remove(&t);
                            std::fs::remove_file(side.path(&key, false).unwrap()).unwrap();
                        }
                    }
                    _ => {
                        sync(&a, &b, &mut base, rnd(5) as usize);
                        for r in [&a, &b] {
                            for k in r.scan(&mut Cache::default()).unwrap().skip {
                                age(&r.path(&k, false).unwrap());
                            }
                        }
                    }
                }
            }
            sync(&a, &b, &mut base, 99);
            let (la, lb) = (a.scan(&mut Cache::default()).unwrap(), b.scan(&mut Cache::default()).unwrap());
            assert_eq!(la.files, lb.files, "round {round}");
            assert!(plan(&la, &lb, &base.files).is_empty(), "round {round}");
            let mut have = BTreeSet::new();
            for r in [&a, &b] {
                for d in [&r.drafts, &r.old] {
                    texts(d, &mut have);
                }
            }
            let lost: Vec<_> = written.difference(&have).collect();
            assert!(lost.is_empty(), "round {round}: {lost:?}");
        }
    }
}
