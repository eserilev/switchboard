//! The sync of Writing over the link between two hubs (SPEC 45.7). The rules and the
//! file work are in `writing_sync`; the link is the one of the messages (40.5).
//!
//! The lines on the link have the key `writing`. The computer says `hello`. Then the
//! server sends its list, now and when it changes. The computer compares, and asks
//! the server to `get` or `put` one file at a time. Each ask has a number `n`, and its
//! reply has `re`. A list has `seen`, the last `put` the server did before it: the
//! computer drops a list that is older than its own last `put`.

use crate::hub::Hub;
use crate::writing_kinds;
use crate::writing_sync::{self, copy_key, plan, Act, Base, Cache, Listing, Roots};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use serde_json::{json, Value};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// How often each side looks at its files: an editor, a shell or Claude can change them.
const LOOK: Duration = Duration::from_secs(2);
/// After a save, the next look: by then the file is whole.
const SOON: Duration = Duration::from_millis(800);
const REPLY: Duration = Duration::from_secs(60);

pub(crate) enum Ev {
    Line(Value),
    Wake,
    End,
}

#[derive(Default)]
struct Status {
    /// The other machine's name, once it has synced with this one.
    machine: Option<String>,
    /// The link that syncs now. A newer link takes its place, so the end of an old one
    /// does not count.
    up: Option<u64>,
    /// When both were the same the last time.
    at: u64,
    error: Option<String>,
}

#[derive(Default)]
pub struct SyncState {
    /// The hashes of this machine's files. It is locked while a file is looked at or
    /// changed for the server's side, so a list and its `seen` belong together.
    cache: Mutex<Cache>,
    wakes: Mutex<Vec<(u64, Sender<Ev>)>>,
    next: std::sync::atomic::AtomicU64,
    status: Mutex<Status>,
}

/// One end of the sync on a link. Its thread ends with `Ev::End`.
pub(crate) struct Link {
    id: u64,
    tx: Sender<Ev>,
    hub: std::sync::Weak<Hub>,
    /// On the server: the last `put`.
    seen: Arc<std::sync::atomic::AtomicU64>,
}

impl Link {
    pub(crate) fn line(&self, v: &Value) {
        let _ = self.tx.send(Ev::Line(v.clone()));
    }
}

impl Drop for Link {
    fn drop(&mut self) {
        let _ = self.tx.send(Ev::End);
        if let Some(hub) = self.hub.upgrade() {
            hub.writing_sync.wakes.lock().unwrap().retain(|w| w.0 != self.id);
            hub.writing_down(self.id);
        }
    }
}

fn say(v: Value) -> String {
    json!({ "writing": v }).to_string()
}

/// A file that changed in the meantime is not a fault: the next look takes it.
fn passing(err: &str) -> bool {
    err.ends_with("changed.") || err.ends_with("is gone.") || err.ends_with("it changed")
}

impl Hub {
    pub(crate) fn writing_roots(&self) -> Roots {
        let drafts = writing_kinds::drafts_root(&self.paths.home);
        Roots { old: drafts.with_file_name("old"), drafts, kinds: writing_kinds::dir(&self.paths.config) }
    }

    fn sync_file(&self) -> std::path::PathBuf {
        self.paths.home.join("writing").join("sync.json")
    }

    /// The machine and the base of the last sync.
    fn sync_load(&self) -> (Option<String>, Base) {
        let v: Value = std::fs::read_to_string(self.sync_file()).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
        (v["machine"].as_str().map(str::to_owned), serde_json::from_value(v["base"].clone()).unwrap_or_default())
    }

    fn sync_save(&self, machine: &str, base: &Base) -> Result<(), String> {
        let file = self.sync_file();
        let tmp = file.with_extension("json.tmp");
        std::fs::write(&tmp, json!({ "machine": machine, "base": base }).to_string())
            .and_then(|_| std::fs::rename(&tmp, &file))
            .map_err(|e| format!("{}: {e}", file.display()))
    }

    /// A draft was saved or made here: the sync looks now, and once more soon.
    pub(crate) fn writing_wake(&self) {
        for (_, tx) in self.writing_sync.wakes.lock().unwrap().iter() {
            let _ = tx.send(Ev::Wake);
        }
    }

    /// For the Writing screen: the other machine, if the link is up, and a problem.
    /// Null when this machine never synced with another one.
    pub(crate) fn writing_sync_view(&self) -> Value {
        let known = if self.config().mail_host().is_some() { self.sync_load().0 } else { None };
        let st = self.writing_sync.status.lock().unwrap();
        match st.machine.clone().or(known) {
            Some(machine) => json!({ "machine": machine, "up": st.up.is_some(), "at": st.at, "error": st.error }),
            None => Value::Null,
        }
    }

    fn writing_up(&self, machine: &str, link: u64) {
        let news = {
            let mut st = self.writing_sync.status.lock().unwrap();
            let news = st.up.is_none() || st.machine.as_deref() != Some(machine);
            st.machine = Some(machine.to_owned());
            st.up = Some(link);
            news
        };
        if news {
            self.writing_news(&[], &[]);
        }
    }

    fn writing_down(&self, link: u64) {
        let news = {
            let mut st = self.writing_sync.status.lock().unwrap();
            let news = st.up == Some(link);
            if news {
                st.up = None;
            }
            news
        };
        if news {
            self.writing_news(&[], &[]);
        }
    }

    /// Tells the window what the sync changed here. An nvim that shows a changed
    /// draft reads it again, unless you have unsaved text in it.
    fn writing_news(&self, changed: &[String], copies: &[String]) {
        let mut kinds: Vec<&str> = changed.iter().filter_map(|k| k.strip_prefix("drafts/")?.split('/').next()).collect();
        kinds.dedup();
        for kind in kinds {
            let (hub, dir) = (self.arc(), self.writing_roots().drafts.join(kind));
            // An nvim at a prompt takes 3 s to fail.
            std::thread::spawn(move || hub.nvim_checktime(&dir));
        }
        self.sink.emit("writing_synced", json!({ "id": "sync", "changed": changed, "copies": copies }));
    }

    fn writing_link(&self) -> (Link, Receiver<Ev>) {
        use std::sync::atomic::Ordering::SeqCst;
        let (tx, rx) = std::sync::mpsc::channel();
        let id = self.writing_sync.next.fetch_add(1, SeqCst);
        self.writing_sync.wakes.lock().unwrap().push((id, tx.clone()));
        self.writing_roots().prune_old();
        (Link { id, tx, hub: Arc::downgrade(&self.arc()), seen: Arc::default() }, rx)
    }

    // ---------- the server's side ----------

    /// The other machine said hello: it gets this machine's list, now and as it changes.
    pub(crate) fn writing_serve(&self, machine: &str, out: Sender<String>) -> Link {
        let (link, rx) = self.writing_link();
        let (hub, seen) = (self.arc(), link.seen.clone());
        tracing::info!(target: "sb::writing", machine, "sync: serves");
        self.writing_up(machine, link.id);
        std::thread::spawn(move || {
            let mut last = String::new();
            let mut wait = Duration::ZERO;
            loop {
                match rx.recv_timeout(wait) {
                    Ok(Ev::End) | Err(RecvTimeoutError::Disconnected) => break,
                    Ok(Ev::Line(v)) => {
                        if out.send(say(hub.writing_answer(&v, &seen))).is_err() {
                            break;
                        }
                        wait = SOON;
                        continue;
                    }
                    Ok(Ev::Wake) => wait = SOON,
                    Err(RecvTimeoutError::Timeout) => wait = LOOK,
                }
                let list = {
                    let mut cache = hub.writing_sync.cache.lock().unwrap();
                    hub.writing_roots().scan(&mut cache).map(|l| json!({ "machine": hub.machine(), "seen": seen.load(std::sync::atomic::Ordering::SeqCst), "list": l }))
                };
                let line = match list {
                    Ok(l) => say(l),
                    Err(err) => {
                        tracing::warn!(target: "sb::writing", %err, "sync: list");
                        say(json!({ "error": err }))
                    }
                };
                if line != last {
                    if out.send(line.clone()).is_err() {
                        break;
                    }
                    last = line;
                }
            }
        });
        link
    }

    /// One `get` or `put` of the other machine.
    fn writing_answer(&self, v: &Value, seen: &std::sync::atomic::AtomicU64) -> Value {
        let n = v["n"].as_u64().unwrap_or(0);
        let roots = self.writing_roots();
        let done: Result<Value, String> = if let Some(key) = v["get"].as_str() {
            roots.read(key, v["hash"].as_str().unwrap_or("")).map(|(b, at)| json!({ "data": B64.encode(b), "at": at }))
        } else if let Some(key) = v["put"].as_str() {
            let data = match v["data"].as_str().map(|d| B64.decode(d)) {
                None => Ok(None),
                Some(Ok(b)) => Ok(Some(b)),
                Some(Err(_)) => Err("bad data".to_owned()),
            };
            let done = {
                let mut one = self.writing_sync.cache.lock().unwrap();
                let done = data.and_then(|d| roots.apply(&mut one, key, v["expect"].as_str(), d.as_deref(), v["at"].as_u64().unwrap_or(0)));
                seen.store(n, std::sync::atomic::Ordering::SeqCst);
                done
            };
            if done.is_ok() {
                tracing::info!(target: "sb::writing", key, "sync: changed here");
                let copies: Vec<String> = v["copy_of"].as_str().map(str::to_owned).into_iter().collect();
                self.writing_news(&[key.to_owned()], &copies);
            }
            done.map(|_| json!({}))
        } else {
            Err("unknown ask".into())
        };
        match done {
            Ok(mut r) => {
                r["re"] = json!(n);
                r
            }
            Err(error) => json!({ "re": n, "error": error }),
        }
    }

    // ---------- the computer's side ----------

    /// On a new link to the server: says hello, and syncs for as long as the link is up.
    pub(crate) fn writing_follow(&self, out: Sender<String>) -> Link {
        let (link, rx) = self.writing_link();
        let (hub, id) = (self.arc(), link.id);
        std::thread::spawn(move || {
            let _ = out.send(say(json!({ "hello": 1 })));
            let mut f = Follow { id, hub, out, rx, n: 0, put: 0, machine: String::new(), theirs: None, seen: 0, fresh: false };
            f.run();
        });
        link
    }
}

/// The link ended: the sync stops where it is, and the next link goes on.
struct Ended;

struct Follow {
    id: u64,
    hub: Arc<Hub>,
    out: Sender<String>,
    rx: Receiver<Ev>,
    n: u64,
    /// The last `put`.
    put: u64,
    machine: String,
    theirs: Option<Listing>,
    /// The `seen` of `theirs`, and if it came since the round started.
    seen: u64,
    fresh: bool,
}

impl Follow {
    fn run(&mut self) {
        let mut wait = LOOK;
        loop {
            match self.rx.recv_timeout(wait) {
                Ok(Ev::End) | Err(RecvTimeoutError::Disconnected) => return,
                Ok(Ev::Line(v)) => {
                    self.take(v);
                    wait = LOOK;
                }
                Ok(Ev::Wake) => wait = SOON,
                Err(RecvTimeoutError::Timeout) => wait = LOOK,
            }
            if self.theirs.is_some() && self.round().is_err() {
                return;
            }
        }
    }

    /// A list or a problem of the server.
    fn take(&mut self, v: Value) {
        if let Some(err) = v["error"].as_str() {
            self.set(Some(format!("{}: {err}", self.name())));
            // Its files are not known now, so nothing syncs until its next list.
            self.theirs = None;
            self.fresh = true;
            return;
        }
        let Ok(l) = serde_json::from_value::<Listing>(v["list"].clone()) else { return };
        let seen = v["seen"].as_u64().unwrap_or(0);
        if seen < self.put {
            return;
        }
        self.seen = seen;
        self.fresh = true;
        if let Some(m) = v["machine"].as_str() {
            self.machine = m.to_owned();
            self.hub.writing_up(m, self.id);
        }
        self.theirs = Some(l);
    }

    fn name(&self) -> &str {
        if self.machine.is_empty() { "The server" } else { &self.machine }
    }

    fn set(&self, error: Option<String>) {
        let news = {
            let mut st = self.hub.writing_sync.status.lock().unwrap();
            if error.is_none() {
                st.at = crate::now();
            }
            let news = st.error != error;
            st.error = error.clone();
            news
        };
        if news {
            if let Some(err) = &error {
                tracing::warn!(target: "sb::writing", %err, "sync");
            }
            self.hub.writing_news(&[], &[]);
        }
    }

    /// Asks the server, and waits for its reply. Lists that come first are kept.
    fn ask(&mut self, mut v: Value) -> Result<Result<Value, String>, Ended> {
        self.n += 1;
        v["n"] = json!(self.n);
        if v.get("put").is_some() {
            self.put = self.n;
        }
        self.out.send(say(v)).map_err(|_| Ended)?;
        let end = std::time::Instant::now() + REPLY;
        loop {
            match self.rx.recv_timeout(end.saturating_duration_since(std::time::Instant::now())) {
                Ok(Ev::End) | Err(RecvTimeoutError::Disconnected) => return Err(Ended),
                Err(RecvTimeoutError::Timeout) => {
                    // It is not known what the server did: wait for its next list.
                    self.theirs = None;
                    self.fresh = true;
                    self.seen = self.put;
                    return Ok(Err(format!("{} gave no answer for 60 s", self.name())));
                }
                Ok(Ev::Wake) => {}
                Ok(Ev::Line(r)) if r["re"].as_u64() == Some(self.n) => {
                    return Ok(match r["error"].as_str() {
                        Some(e) => Err(e.to_owned()),
                        None => Ok(r),
                    })
                }
                Ok(Ev::Line(r)) => self.take(r),
            }
        }
    }

    /// Compares both sides and does what differs, one file at a time. The base is
    /// saved after each, so a link that ends in between costs nothing.
    fn round(&mut self) -> Result<(), Ended> {
        let roots = self.hub.writing_roots();
        let mine = {
            let mut cache = self.hub.writing_sync.cache.lock().unwrap();
            roots.scan(&mut cache)
        };
        let mut mine = match mine {
            Ok(m) => m,
            Err(err) => {
                self.set(Some(err));
                return Ok(());
            }
        };
        let Some(mut theirs) = self.theirs.clone() else { return Ok(()) };
        self.fresh = false;
        let (_, mut base) = self.hub.sync_load();
        let was = base.clone();
        base.check_ids(&mine, &theirs);
        let acts = plan(&mine, &theirs, &base.files);
        let mut fault = if base != was { self.hub.sync_save(&self.machine, &base).err() } else { None };
        let (mut changed, mut copies) = (vec![], vec![]);
        let mut end = Ok(());
        for act in acts {
            let (Act::Same(key) | Act::Pull(key) | Act::Push(key) | Act::Both(key)) = act.clone();
            let done = match act {
                Act::Same(_) => Ok(Ok(())),
                Act::Pull(_) => self.pull(&roots, &key, &mut mine, &theirs, &mut changed),
                Act::Push(_) => self.push(&roots, &key, &mine, &mut theirs),
                Act::Both(_) => self.both(&roots, &key, &mut mine, &mut theirs, &mut base, &mut changed, &mut copies),
            };
            match done {
                Err(e) => {
                    end = Err(e);
                    break;
                }
                Ok(Err(err)) if passing(&err) => tracing::info!(target: "sb::writing", key, %err, "sync: later"),
                Ok(Err(err)) => fault = Some(err),
                Ok(Ok(())) => {
                    match mine.files.get(&key) {
                        Some(h) => base.files.insert(key, h.clone()),
                        None => base.files.remove(&key),
                    };
                    if let Err(err) = self.hub.sync_save(&self.machine, &base) {
                        fault = Some(err);
                    }
                }
            }
        }
        if !changed.is_empty() {
            self.hub.writing_news(&changed, &copies);
        }
        if end.is_ok() {
            self.set(fault);
            // What the server has after this round. A list that came since the last `put`
            // is better; an older one is not, and the server sends it again.
            if !self.fresh || self.seen < self.put {
                self.theirs = Some(theirs);
            }
        }
        end
    }

    fn pull(&mut self, roots: &Roots, key: &str, mine: &mut Listing, theirs: &Listing, changed: &mut Vec<String>) -> Result<Result<(), String>, Ended> {
        let new = match theirs.files.get(key) {
            None => None,
            Some(h) => match self.fetch(key, h)? {
                Ok(b) => Some((h.clone(), b)),
                Err(e) => return Ok(Err(e)),
            },
        };
        let expect = mine.files.get(key).cloned();
        let (data, at) = new.as_ref().map_or((None, 0), |(_, (b, at))| (Some(b.as_slice()), *at));
        if let Err(e) = self.apply(roots, key, expect.as_deref(), data, at) {
            return Ok(Err(e));
        }
        tracing::info!(target: "sb::writing", key, "sync: changed here");
        match new {
            Some((h, _)) => mine.files.insert(key.to_owned(), h),
            None => mine.files.remove(key),
        };
        changed.push(key.to_owned());
        Ok(Ok(()))
    }

    fn apply(&self, roots: &Roots, key: &str, expect: Option<&str>, new: Option<&[u8]>, at: u64) -> Result<(), String> {
        roots.apply(&mut self.hub.writing_sync.cache.lock().unwrap(), key, expect, new, at)
    }

    /// The server's file with this hash, and its time.
    #[allow(clippy::type_complexity)]
    fn fetch(&mut self, key: &str, h: &str) -> Result<Result<(Vec<u8>, u64), String>, Ended> {
        let r = match self.ask(json!({ "get": key, "hash": h }))? {
            Ok(r) => r,
            Err(e) => return Ok(Err(e)),
        };
        let bytes = B64.decode(r["data"].as_str().unwrap_or("")).unwrap_or_default();
        if writing_sync::hash(&bytes) != h {
            return Ok(Err(format!("{key} came broken from {}", self.name())));
        }
        Ok(Ok((bytes, r["at"].as_u64().unwrap_or(0))))
    }

    fn push(&mut self, roots: &Roots, key: &str, mine: &Listing, theirs: &mut Listing) -> Result<Result<(), String>, Ended> {
        let (data, at) = match mine.files.get(key) {
            None => (None, 0),
            Some(h) => match roots.read(key, h) {
                Ok((b, at)) => (Some(B64.encode(b)), at),
                Err(e) => return Ok(Err(e)),
            },
        };
        if let Err(e) = self.ask(json!({ "put": key, "expect": theirs.files.get(key), "data": data, "at": at }))? {
            return Ok(Err(e));
        }
        match mine.files.get(key) {
            Some(h) => theirs.files.insert(key.to_owned(), h.clone()),
            None => theirs.files.remove(key),
        };
        Ok(Ok(()))
    }

    /// Both sides changed the file. The server's version goes to a name of its own on
    /// both sides, and then this machine's version keeps the name.
    #[allow(clippy::too_many_arguments)]
    fn both(&mut self, roots: &Roots, key: &str, mine: &mut Listing, theirs: &mut Listing, base: &mut Base, changed: &mut Vec<String>, copies: &mut Vec<String>) -> Result<Result<(), String>, Ended> {
        let Some(h) = theirs.files.get(key).cloned() else { return Ok(Ok(())) };
        let Some(copy) = copy_key(key, &self.machine, &h, mine, theirs) else {
            return Ok(Err(format!("{key} changed on both machines, and its name is too long for a second file.")));
        };
        let (bytes, at) = match self.fetch(key, &h)? {
            Ok(b) => b,
            Err(e) => return Ok(Err(e)),
        };
        if let Err(e) = self.apply(roots, &copy, mine.files.get(&copy).map(String::as_str), Some(&bytes), at) {
            return Ok(Err(e));
        }
        mine.files.insert(copy.clone(), h.clone());
        changed.push(copy.clone());
        if let Err(e) = self.ask(json!({ "put": copy, "expect": theirs.files.get(&copy), "data": B64.encode(&bytes), "at": at, "copy_of": key }))? {
            return Ok(Err(e));
        }
        theirs.files.insert(copy.clone(), h.clone());
        base.files.insert(copy, h);
        copies.push(key.to_owned());
        tracing::info!(target: "sb::writing", key, "sync: changed on both, kept both");
        self.push(roots, key, mine, theirs)
    }
}
