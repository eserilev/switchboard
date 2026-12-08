//! The lens library and the lenses of one PR (SPEC 44): list, save, remove, and
//! turn a lens on or off for a PR. The review run reads the picks through
//! `picked_for`; which lenses run is decided by `lens-check` (44.7).

use crate::config::Config;
use crate::hub::Hub;
use crate::lens::{self, Lens, PrPicks};
use crate::paths::Paths;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

type Res<T> = Result<T, String>;

/// The lens a window saves. The version comes from the file on disk (`lens::save`).
#[derive(Deserialize, Debug, Clone, Default)]
#[serde(default)]
pub struct LensForm {
    pub id: String,
    pub title: String,
    pub description: String,
    pub repos: Vec<String>,
    pub when: Vec<String>,
    pub sources: Vec<String>,
    pub web: Vec<String>,
    pub diagrams: Vec<lens::DiagramUse>,
    pub text: String,
}

fn clean(xs: &[String]) -> Vec<String> {
    let mut v: Vec<String> = xs.iter().map(|x| x.trim().to_owned()).filter(|x| !x.is_empty()).collect();
    v.dedup();
    v
}

impl LensForm {
    fn into_lens(self) -> Lens {
        Lens {
            id: self.id.trim().to_owned(),
            head: lens::Head {
                title: self.title.trim().to_owned(),
                description: self.description.trim().to_owned(),
                repos: clean(&self.repos),
                when: clean(&self.when),
                sources: clean(&self.sources),
                web: clean(&self.web),
                diagrams: self.diagrams,
                version: 0,
            },
            text: self.text.trim().to_owned(),
        }
    }
}

/// The folder of the lens files.
pub fn lens_dir(paths: &Paths) -> PathBuf {
    lens::dir(&paths.config)
}

/// The folder of the clones of GitHub sources.
pub fn sources_dir(paths: &Paths) -> PathBuf {
    paths.data.join("sources")
}

/// The file of the picks of each PR: `owner/name#n` to its picks.
fn picks_file(paths: &Paths) -> PathBuf {
    paths.data.join("lens-picks.json")
}

/// A PR key: `owner/name#n`, the repo in lower case.
pub fn pr_key(repo: &str, number: u64) -> Res<String> {
    let r = repo.trim();
    let ok = r.split_once('/').is_some_and(|(o, n)| !o.is_empty() && !n.is_empty() && !n.contains('/'));
    if !ok {
        return Err(format!("{repo} is not owner/name."));
    }
    Ok(format!("{}#{number}", r.to_lowercase()))
}

fn read_picks(paths: &Paths) -> BTreeMap<String, PrPicks> {
    std::fs::read_to_string(picks_file(paths)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn write_picks(paths: &Paths, all: &BTreeMap<String, PrPicks>) -> Res<()> {
    let f = picks_file(paths);
    if let Some(d) = f.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let tmp = f.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_string_pretty(all).unwrap_or_default()).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &f).map_err(|e| e.to_string())
}

/// What a save must hold past `lens::check`: each site is one the review may
/// fetch, and each folder source is a spec clone. The run checks again (44.7).
fn check_reach(l: &Lens, cfg: &Config) -> Res<()> {
    for w in &l.head.web {
        if !lens_check::domain_ok(w.as_bytes(), &bytes(&cfg.review.web_domains)) {
            return Err(format!("{w} is not a site the review may fetch. Add it in Settings first, or leave it out."));
        }
    }
    for s in &l.head.sources {
        if let Some(lens::Source::Folder(f)) = lens::Source::parse(s) {
            if !cfg.review.spec_clones.iter().any(|c| c.trim_end_matches('/') == f.trim_end_matches('/')) {
                return Err(format!("{f} is not one of your spec clones. Add it in Settings first, or name a GitHub repo as owner/name@branch."));
            }
        }
    }
    Ok(())
}

fn bytes(xs: &[String]) -> Vec<Vec<u8>> {
    xs.iter().map(|x| x.trim().as_bytes().to_vec()).collect()
}

pub fn list_in(dir: &Path) -> Value {
    let (ok, bad) = lens::list(dir, lens::KINDS);
    json!({ "lenses": ok, "broken": bad, "kinds": lens::KINDS })
}

pub fn save_in(dir: &Path, cfg: &Config, form: LensForm) -> Res<Lens> {
    let l = form.into_lens();
    check_reach(&l, cfg)?;
    lens::save(dir, l, lens::KINDS)
}

/// Turns lens `id` on (`Some(true)`), off (`Some(false)`) or back to the repo's
/// default (`None`) for one PR.
pub fn pick_in(paths: &Paths, repo: &str, number: u64, id: &str, on: Option<bool>) -> Res<PrPicks> {
    if !lens::valid_id(id) {
        return Err(format!("{id:?} is not a lens id."));
    }
    let key = pr_key(repo, number)?;
    let mut all = read_picks(paths);
    let p = all.entry(key.clone()).or_default();
    p.on.retain(|x| x != id);
    p.off.retain(|x| x != id);
    match on {
        Some(true) => p.on.push(id.to_owned()),
        Some(false) => p.off.push(id.to_owned()),
        None => {}
    }
    p.on.sort();
    p.off.sort();
    let out = p.clone();
    if out == PrPicks::default() {
        all.remove(&key);
    }
    write_picks(paths, &all)?;
    Ok(out)
}

pub fn picks_of(paths: &Paths, repo: &str, number: u64) -> PrPicks {
    pr_key(repo, number).ok().and_then(|k| read_picks(paths).remove(&k)).unwrap_or_default()
}

/// The lenses that run on a PR that changes `files`, in id order (44.2).
pub fn picked_for(paths: &Paths, repo: &str, number: u64, files: &[String]) -> Vec<Lens> {
    let (all, _) = lens::list(&lens_dir(paths), lens::KINDS);
    let picks = picks_of(paths, repo, number);
    lens::picked(&all, &picks, repo, files).into_iter().cloned().collect()
}

/// How long a fetched source stays fresh.
const FETCH_EVERY: u64 = 3600;
/// The longest one clone or fetch may take.
const GIT_SECS: u64 = 600;
/// Tests name a folder of local repos in place of GitHub.
const GIT_BASE_VAR: &str = "SB_LENS_GIT_BASE";
/// One clone or fetch at a time: two runs never check out one clone at once.
static SOURCES: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn git(dir: Option<&Path>, args: &[&str]) -> Res<String> {
    let mut cmd = std::process::Command::new("git");
    if let Some(d) = dir {
        cmd.arg("-C").arg(d);
    }
    cmd.args(["-c", "core.fsmonitor=false", "-c", "protocol.file.allow=always"]).args(args);
    cmd.env("GIT_TERMINAL_PROMPT", "0");
    let out = crate::base::output_within(cmd, GIT_SECS)?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(err.lines().last().unwrap_or("git failed").trim().to_owned());
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_owned())
}

/// Clones or fetches a GitHub source, at most once an hour, and checks out its
/// branch. Returns the folder and the commit it is at.
fn github_source(root: &Path, owner: &str, name: &str, branch: &str) -> Res<(PathBuf, String)> {
    let dir = root.join(owner).join(name);
    let base = std::env::var(GIT_BASE_VAR).unwrap_or_else(|_| "https://github.com".into());
    let url = format!("{}/{owner}/{name}.git", base.trim_end_matches('/'));
    if !dir.join(".git").exists() {
        std::fs::create_dir_all(dir.parent().unwrap_or(root)).map_err(|e| e.to_string())?;
        git(None, &["clone", "--quiet", "--filter=blob:none", "--no-checkout", "--", &url, &dir.to_string_lossy()])?;
    }
    let stamp = dir.join(".git").join(format!("sb-fetched-{}", branch.replace('/', "_")));
    let fresh = std::fs::read_to_string(&stamp).ok().and_then(|t| t.trim().parse::<u64>().ok()).is_some_and(|t| now().saturating_sub(t) < FETCH_EVERY);
    let at = format!("refs/sb/lens/{}", branch);
    if !fresh {
        git(Some(&dir), &["fetch", "--quiet", "--no-tags", "origin", &format!("+refs/heads/{branch}:{at}")])?;
        let _ = std::fs::write(&stamp, now().to_string());
    }
    git(Some(&dir), &["checkout", "--quiet", "--force", "--detach", &at])?;
    let commit = git(Some(&dir), &["rev-parse", "--short=12", "HEAD"])?;
    Ok((dir, commit))
}

/// The lenses of a run as it reads them: each source fetched and pinned, and the
/// folders the run may read. A folder that `lens_check::folder_ok` refuses is left
/// out (SPEC 44.7, L3).
pub fn prepare(paths: &Paths, cfg: &Config, lenses: &[Lens]) -> (Vec<lens::LensRun>, Vec<String>) {
    let _one = SOURCES.lock().unwrap_or_else(|p| p.into_inner());
    let root = sources_dir(paths);
    let home = crate::paths::home_dir();
    let mut roots = vec![root.to_string_lossy().into_owned()];
    roots.extend(cfg.review.spec_clones.iter().map(|c| crate::expand(c).to_string_lossy().into_owned()));
    let roots = bytes(&roots);
    let mut dirs: Vec<String> = vec![];
    let mut runs = vec![];
    for l in lenses {
        let mut sources = vec![];
        for src in &l.head.sources {
            let got = match lens::Source::parse(src) {
                Some(lens::Source::GitHub { owner, name, branch }) => github_source(&root, &owner, &name, &branch),
                Some(f @ lens::Source::Folder(_)) => {
                    let d = f.folder(&root, &home);
                    let commit = git(Some(&d), &["rev-parse", "--short=12", "HEAD"]).unwrap_or_default();
                    Ok((d, commit))
                }
                None => Err("not owner/name@branch or a folder".into()),
            };
            let run = match got {
                Ok((d, commit)) => {
                    let ds = d.to_string_lossy().into_owned();
                    if lens_check::folder_ok(ds.as_bytes(), &roots) {
                        if !dirs.contains(&ds) {
                            dirs.push(ds.clone());
                        }
                        lens::SourceRun { source: src.clone(), folder: Some(ds), commit, error: None }
                    } else {
                        lens::SourceRun { source: src.clone(), folder: None, commit: String::new(), error: Some("it is not under the sources folder or a spec clone".into()) }
                    }
                }
                Err(e) => {
                    tracing::warn!(target: "sb::lens", lens = %l.id, source = %src, error = %e, "lens source not read");
                    lens::SourceRun { source: src.clone(), folder: None, commit: String::new(), error: Some(e) }
                }
            };
            sources.push(run);
        }
        let web = l.head.web.iter().filter(|w| lens_check::domain_ok(w.as_bytes(), &bytes(&cfg.review.web_domains))).cloned().collect();
        runs.push(lens::LensRun { id: l.id.clone(), title: l.head.title.clone(), version: l.head.version, sources, text: l.text.clone(), diagrams: l.head.diagrams.clone(), web });
    }
    (runs, dirs)
}

/// One lens as the review header shows it.
#[derive(serde::Serialize, Debug, Clone, PartialEq)]
pub struct LensChip {
    pub id: String,
    pub title: String,
    pub version: u32,
    /// It runs on this PR now.
    pub picked: bool,
    /// You turned it on (true) or off (false) for this PR; null: the repo's default.
    pub on: Option<bool>,
}

/// The lenses part of a review view (SPEC 44.4).
#[derive(serde::Serialize, Debug, Clone, PartialEq, Default)]
pub struct LensView {
    /// Every lens of the library, in id order.
    pub lenses: Vec<LensChip>,
    /// The guide's take was written with other lenses, or other versions, than
    /// would run now: a lens was edited, deleted or picked since.
    pub stale: bool,
}

/// The lenses of a review: what runs now, and whether the guide is behind them.
pub fn view_of(paths: &Paths, repo: &str, number: u64, files: &[String], guide: Option<&Value>) -> LensView {
    if number == 0 {
        return LensView::default();
    }
    let (all, _) = lens::list(&lens_dir(paths), lens::KINDS);
    let picks = picks_of(paths, repo, number);
    let now: Vec<(String, u32)> = lens::picked(&all, &picks, repo, files).iter().map(|l| (l.id.clone(), l.head.version)).collect();
    let lenses = all
        .iter()
        .map(|l| LensChip {
            id: l.id.clone(),
            title: l.head.title.clone(),
            version: l.head.version,
            picked: now.iter().any(|(id, _)| id == &l.id),
            on: if picks.on.contains(&l.id) { Some(true) } else if picks.off.contains(&l.id) { Some(false) } else { None },
        })
        .collect();
    let stale = guide.is_some_and(|g| {
        let mut ran: Vec<(String, u32)> = g
            .get("lens_run")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|l| Some((l.get("id")?.as_str()?.to_owned(), l.get("version")?.as_u64()? as u32)))
            .collect();
        ran.sort();
        ran != now
    });
    LensView { lenses, stale }
}

/// One line of the Add lens chat (SPEC 44.5).
#[derive(Deserialize, serde::Serialize, Debug, Clone, PartialEq)]
pub struct ChatLine {
    /// `me` or `claude`.
    pub who: String,
    pub text: String,
}

/// The prompt of one turn of the Add lens chat. Claude asks one short question,
/// or writes the whole lens, as one JSON object.
pub fn chat_prompt(talk: &[ChatLine], draft: Option<&LensForm>, cfg: &Config, repos: &[String], kinds: &[&str]) -> String {
    let lines: Vec<String> = talk.iter().map(|l| format!("{}: {}", if l.who == "claude" { "You" } else { "Reviewer" }, l.text.trim())).collect();
    let draft = match draft {
        Some(d) => format!(
            "\nThe lens so far, which the reviewer may have edited by hand:\n{}\n",
            serde_json::to_string_pretty(&serde_json::json!({ "title": d.title, "description": d.description, "text": d.text, "repos": d.repos, "when": d.when, "sources": d.sources, "web": d.web, "diagrams": d.diagrams })).unwrap_or_default()
        ),
        None => String::new(),
    };
    format!(
        r#"You help a reviewer write a lens for Switchboard, a code review app. A lens is one more angle of every review of a repo: the review agent reads the lens text and checks the PR from that angle too, in the same run.

The lens has these fields:
- title: a few words, for example "Compare with Prysm".
- description: one line: what it flags.
- text: what the review agent must look for, as plain instructions to a reviewer who knows the code, at most {max} characters. Name what to compare, what counts as a problem, and how strict to be. No praise, no filler.
- repos: the repos it is on for, as owner/name. Repos the reviewer reviews: {repos}.
- when: patterns of changed files that wake it, such as "beacon_node/**" or "**/*.rs". Leave it empty for any file.
- sources: code it may read beside the PR, as owner/name@branch on GitHub, for example "OffchainLabs/prysm@develop", or one of these folders: {clones}.
- web: pages it may fetch, only on these sites: {web}.
- diagrams: kinds of diagram it asks for, from {kinds}, each with when to draw it: [{{"kind": "...", "when": "..."}}]. Usually none.

Ask first when something needed is unclear, such as which repo or branch to compare with, or which part of the code. Ask one short question at a time, at most three in the whole chat. When you know enough, write the whole lens. When the reviewer asks for a change, write the whole lens again with the change.

Answer with one JSON object and nothing else:
{{"ask": "your question"}}
or
{{"said": "one short line on what you wrote or changed", "lens": {{"title": "...", "description": "...", "text": "...", "repos": [...], "when": [...], "sources": [...], "web": [...], "diagrams": [...]}}}}
{draft}
The chat so far:
{talk}
"#,
        max = lens::MAX_TEXT,
        repos = if repos.is_empty() { "none known".into() } else { repos.join(", ") },
        clones = if cfg.review.spec_clones.is_empty() { "none".into() } else { cfg.review.spec_clones.join(", ") },
        web = cfg.review.web_domains.join(", "),
        kinds = kinds.join(", "),
        draft = draft,
        talk = lines.join("\n"),
    )
}

/// Claude's answer to one turn: a question, or a lens that passes the checks of a
/// save (with an id made from its title), and what it said.
pub fn chat_answer(text: &str, cfg: &Config, kinds: &[&str]) -> Res<Value> {
    let t = text.trim();
    let t = t.strip_prefix("```json").or_else(|| t.strip_prefix("```")).unwrap_or(t);
    let t = t.strip_suffix("```").unwrap_or(t).trim();
    let start = t.find('{').ok_or("Claude gave no lens.")?;
    let end = t.rfind('}').ok_or("Claude gave no lens.")?;
    let v: Value = serde_json::from_str(&t[start..=end]).map_err(|_| "Claude's answer was not a lens. Say it again, or fill in the form.".to_string())?;
    if let Some(q) = v.get("ask").and_then(Value::as_str) {
        return Ok(serde_json::json!({ "ask": q.trim() }));
    }
    let raw = v.get("lens").ok_or("Claude gave no lens.")?;
    let mut form: LensForm = serde_json::from_value(raw.clone()).map_err(|e| format!("Claude's lens has a bad field: {e}"))?;
    form.id = slug(&form.title);
    let l = form.clone().into_lens();
    lens::check(&l, kinds)?;
    check_reach(&l, cfg)?;
    let said = v.get("said").and_then(Value::as_str).unwrap_or("").trim().to_owned();
    Ok(serde_json::json!({ "said": said, "lens": {
        "id": l.id, "title": l.head.title, "description": l.head.description, "text": l.text,
        "repos": l.head.repos, "when": l.head.when, "sources": l.head.sources, "web": l.head.web, "diagrams": l.head.diagrams,
    } }))
}

/// A lens id from a title: lower case, a `-` for each run of other characters.
pub fn slug(title: &str) -> String {
    let mut out = String::new();
    for c in title.to_lowercase().chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            out.push(c);
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    let s: String = out.trim_matches('-').chars().take(lens::MAX_ID).collect();
    let s = s.trim_end_matches('-').to_owned();
    if s.is_empty() { "lens".into() } else { s }
}

impl Hub {
    /// One turn of the Add lens chat (SPEC 44.5). It runs in the background, and the
    /// answer comes as the event `lens_chat`: `{turn, ask}`, `{turn, said, lens}` or `{turn, error}`.
    pub fn lens_chat(&self, turn: u64, talk: Vec<ChatLine>, draft: Option<LensForm>) -> Res<Value> {
        if talk.iter().all(|l| l.text.trim().is_empty()) {
            return Err("Say what the lens should look for.".into());
        }
        let hub = self.arc();
        std::thread::spawn(move || {
            let cfg = hub.config();
            let mut repos: Vec<String> = hub.reviews.lock().unwrap().values().filter(|r| r.row.number > 0).map(|r| r.row.repo.clone()).collect();
            repos.extend(cfg.today.only.iter().cloned());
            repos.sort();
            repos.dedup();
            let prompt = chat_prompt(&talk, draft.as_ref(), &cfg, &repos, lens::KINDS);
            let got = hub.lens_ask(&prompt).and_then(|t| chat_answer(&t, &cfg, lens::KINDS));
            let mut out = match got {
                Ok(v) => v,
                Err(e) => serde_json::json!({ "error": e }),
            };
            out["turn"] = serde_json::json!(turn);
            hub.sink.emit("lens_chat", out);
        });
        Ok(serde_json::json!({ "turn": turn }))
    }

    /// One `claude -p` with no tools beyond reading, in a folder of its own.
    fn lens_ask(&self, prompt: &str) -> Res<String> {
        let dir = self.paths.home.join("lens-chat");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let config = self.config();
        let env = crate::connections::env(&config, &self.active_connection())?;
        let run = crate::review::Run { cwd: &dir, prompt, resume: None, fork: false, env: &env, mcp: None, dirs: &[], web: &[], search: false, context: "", lean: config.review.lean_prompt };
        match crate::review::run(&run, |_| {})? {
            crate::review::Stream::Result { text, error: false, .. } => Ok(text),
            crate::review::Stream::Result { text, .. } => Err(format!("Claude failed: {}", crate::proto::first_line(&text, 200))),
            _ => Err("Claude gave no answer.".into()),
        }
    }

    pub fn lens_list(&self) -> Value {
        list_in(&lens_dir(&self.paths))
    }

    /// Every open PR review shows the change of a lens (its stale line, 44.3).
    fn emit_reviews(&self) {
        let ids: Vec<String> = self.reviews.lock().unwrap().iter().filter(|(_, r)| r.row.number > 0).map(|(k, _)| k.clone()).collect();
        for rid in ids {
            self.emit_review(&rid);
        }
    }

    pub fn lens_save(&self, form: LensForm) -> Res<Value> {
        let l = save_in(&lens_dir(&self.paths), &self.config(), form)?;
        self.emit_reviews();
        tracing::info!(target: "sb::lens", id = %l.id, version = l.head.version, "lens saved");
        Ok(serde_json::to_value(l).unwrap_or(Value::Null))
    }

    pub fn lens_remove(&self, id: &str) -> Res<()> {
        lens::remove(&lens_dir(&self.paths), id)?;
        self.emit_reviews();
        tracing::info!(target: "sb::lens", id, "lens removed");
        Ok(())
    }

    pub fn lens_picks(&self, repo: &str, number: u64) -> Value {
        serde_json::to_value(picks_of(&self.paths, repo, number)).unwrap_or(Value::Null)
    }

    pub fn lens_pick(&self, repo: &str, number: u64, id: &str, on: Option<bool>) -> Res<Value> {
        let p = pick_in(&self.paths, repo, number, id, on)?;
        // The reviews of this PR show the new picks, and whether the take is behind.
        let ids: Vec<String> = self.reviews.lock().unwrap().iter().filter(|(_, r)| r.row.number == number && r.row.repo.eq_ignore_ascii_case(repo)).map(|(k, _)| k.clone()).collect();
        for rid in ids {
            self.emit_review(&rid);
        }
        Ok(serde_json::to_value(p).unwrap_or(Value::Null))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(name: &str) -> Paths {
        let root = std::env::temp_dir().join(format!("sb-hub-lens-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        Paths { home: root.join("home"), runtime: root.join("run"), data: root.join("data"), config: root.join("config/config.toml"), claude: root.join("claude") }
    }

    fn form(id: &str) -> LensForm {
        LensForm { id: id.into(), title: "Compare with Prysm".into(), repos: vec![" sigp/lighthouse ".into(), "".into()], when: vec!["consensus/**".into()], sources: vec!["OffchainLabs/prysm@develop".into()], text: "Find Prysm's code.".into(), ..Default::default() }
    }

    #[test]
    fn save_list_and_remove_a_lens() {
        let p = paths("save");
        let dir = lens_dir(&p);
        let cfg = Config::default();
        let l = save_in(&dir, &cfg, form("prysm")).unwrap();
        assert_eq!((l.head.version, l.head.repos.clone()), (1, vec!["sigp/lighthouse".to_string()]));
        assert_eq!(save_in(&dir, &cfg, form("prysm")).unwrap().head.version, 2);
        let v = list_in(&dir);
        assert_eq!(v["lenses"][0]["id"], "prysm");
        assert_eq!(v["lenses"][0]["version"], 2);
        assert_eq!(v["kinds"].as_array().unwrap().len(), lens::KINDS.len());
        lens::remove(&dir, "prysm").unwrap();
        assert_eq!(list_in(&dir)["lenses"].as_array().unwrap().len(), 0);
    }

    #[test]
    fn a_lens_reaches_only_sites_and_folders_you_allowed() {
        let p = paths("reach");
        let dir = lens_dir(&p);
        let mut cfg = Config::default();
        let mut f = form("x");
        f.web = vec!["evil.example".into()];
        assert!(save_in(&dir, &cfg, f.clone()).unwrap_err().contains("not a site the review may fetch"));
        f.web = vec!["github.com".into()];
        assert!(save_in(&dir, &cfg, f.clone()).is_ok());
        f.sources = vec!["~/specs".into()];
        assert!(save_in(&dir, &cfg, f.clone()).unwrap_err().contains("not one of your spec clones"));
        cfg.review.spec_clones = vec!["~/specs/".into()];
        assert!(save_in(&dir, &cfg, f).is_ok());
    }

    #[test]
    fn a_github_source_is_cloned_pinned_and_read_only_under_the_roots() {
        let p = paths("src");
        let up = p.home.join("up/OffchainLabs/prysm.git");
        std::fs::create_dir_all(&up).unwrap();
        let g = |args: &[&str]| assert!(std::process::Command::new("git").arg("-C").arg(&up).args(args).output().unwrap().status.success(), "{args:?}");
        g(&["init", "-q", "-b", "develop"]);
        std::fs::write(up.join("fc.go"), "package fc\n").unwrap();
        g(&["add", "."]);
        g(&["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "one"]);
        std::env::set_var(GIT_BASE_VAR, format!("file://{}", p.home.join("up").display()));
        let mut cfg = Config::default();
        let dir = lens_dir(&p);
        let mut f = form("prysm");
        f.sources = vec!["OffchainLabs/prysm@develop".into(), "nope/missing@main".into()];
        let l = save_in(&dir, &cfg, f).unwrap();
        let (runs, dirs) = prepare(&p, &cfg, std::slice::from_ref(&l));
        let want = sources_dir(&p).join("OffchainLabs/prysm");
        assert_eq!(dirs, [want.to_string_lossy().into_owned()]);
        assert!(want.join("fc.go").exists(), "the branch is checked out");
        let s = &runs[0].sources;
        assert_eq!(s[0].commit.len(), 12);
        assert!(s[1].folder.is_none() && s[1].error.is_some(), "a source that fails is said, not read");
        // A folder source outside the roots is never read, whatever the lens says.
        let mut bad = l.clone();
        bad.head.sources = vec!["/etc".into()];
        let (runs, dirs) = prepare(&p, &cfg, &[bad.clone()]);
        assert!(dirs.is_empty() && runs[0].sources[0].error.is_some());
        cfg.review.spec_clones = vec!["/etc".into()];
        assert_eq!(prepare(&p, &cfg, &[bad]).1, ["/etc"], "a spec clone is a root");
        std::env::remove_var(GIT_BASE_VAR);
    }

    #[test]
    fn the_view_says_what_runs_and_when_the_take_is_behind() {
        let p = paths("view");
        let dir = lens_dir(&p);
        let cfg = Config::default();
        save_in(&dir, &cfg, form("prysm")).unwrap();
        let files = vec!["consensus/a.rs".to_string()];
        let guide = json!({"steps": [], "lens_run": [{"id": "prysm", "title": "P", "version": 1}]});
        let v = view_of(&p, "sigp/lighthouse", 7, &files, Some(&guide));
        assert_eq!(v.lenses, [LensChip { id: "prysm".into(), title: "Compare with Prysm".into(), version: 1, picked: true, on: None }]);
        assert!(!v.stale);
        save_in(&dir, &cfg, form("prysm")).unwrap();
        assert!(view_of(&p, "sigp/lighthouse", 7, &files, Some(&guide)).stale, "an edit");
        assert!(view_of(&p, "sigp/lighthouse", 7, &files, Some(&json!({"steps": []}))).stale, "a lens picked since");
        pick_in(&p, "sigp/lighthouse", 7, "prysm", Some(false)).unwrap();
        let v = view_of(&p, "sigp/lighthouse", 7, &files, Some(&json!({"steps": []})));
        assert!(!v.stale && !v.lenses[0].picked && v.lenses[0].on == Some(false), "off for the PR, and the guide had none");
        assert!(view_of(&p, "sigp/lighthouse", 7, &files, Some(&guide)).stale, "a lens the guide read is off now");
        assert!(!view_of(&p, "sigp/lighthouse", 7, &files, None).stale, "no guide yet: nothing is behind");
        assert_eq!(view_of(&p, "x/y", 0, &files, Some(&guide)), LensView::default(), "a local review has no lens");
    }

    #[test]
    fn the_chat_asks_or_writes_a_lens_that_passes_a_save() {
        let cfg = Config::default();
        let talk = vec![ChatLine { who: "me".into(), text: "compare with prysm".into() }];
        let p = chat_prompt(&talk, None, &cfg, &["sigp/lighthouse".into()], lens::KINDS);
        assert!(p.contains("Reviewer: compare with prysm") && p.contains("sigp/lighthouse") && p.contains("block_tree") && p.contains("github.com"));
        assert_eq!(chat_answer(r#"{"ask": "Which branch of Prysm?"}"#, &cfg, lens::KINDS).unwrap(), json!({"ask": "Which branch of Prysm?"}));
        let v = chat_answer("```json\n{\"said\": \"A Prysm lens.\", \"lens\": {\"title\": \"Compare with Prysm!\", \"text\": \"Find Prysm's code.\", \"repos\": [\"sigp/lighthouse\"], \"sources\": [\"OffchainLabs/prysm@develop\"]}}\n```", &cfg, lens::KINDS).unwrap();
        assert_eq!(v["lens"]["id"], "compare-with-prysm");
        assert_eq!(v["said"], "A Prysm lens.");
        assert!(chat_answer(r#"{"lens": {"title": "X", "web": ["evil.example"]}}"#, &cfg, lens::KINDS).unwrap_err().contains("not a site"));
        assert!(chat_answer(r#"{"lens": {"title": "X", "diagrams": [{"kind": "pie"}]}}"#, &cfg, lens::KINDS).is_err());
        assert!(chat_answer("I think you should...", &cfg, lens::KINDS).is_err());
        assert_eq!(slug("  Check the spec: v2!! "), "check-the-spec-v2");
        assert_eq!(slug("???"), "lens");
    }

    #[test]
    fn picks_of_a_pr_turn_lenses_on_and_off() {
        let p = paths("picks");
        let dir = lens_dir(&p);
        let cfg = Config::default();
        save_in(&dir, &cfg, form("prysm")).unwrap();
        let mut other = form("other");
        other.repos = vec!["o/r".into()];
        save_in(&dir, &cfg, other).unwrap();
        let files = vec!["consensus/types/src/slot.rs".to_string()];
        let ids = |p: &Paths| picked_for(p, "sigp/lighthouse", 7, &files).into_iter().map(|l| l.id).collect::<Vec<_>>();
        assert_eq!(ids(&p), ["prysm"]);
        pick_in(&p, "SIGP/Lighthouse", 7, "prysm", Some(false)).unwrap();
        pick_in(&p, "sigp/lighthouse", 7, "other", Some(true)).unwrap();
        assert_eq!(ids(&p), ["other"]);
        assert_eq!(picks_of(&p, "sigp/lighthouse", 8), PrPicks::default(), "another PR keeps the defaults");
        pick_in(&p, "sigp/lighthouse", 7, "prysm", None).unwrap();
        pick_in(&p, "sigp/lighthouse", 7, "other", None).unwrap();
        assert_eq!(ids(&p), ["prysm"]);
        assert!(!std::fs::read_to_string(picks_file(&p)).unwrap().contains("#7"), "a PR back to the defaults leaves no row");
        assert!(pick_in(&p, "nope", 7, "prysm", Some(true)).is_err());
        assert!(pick_in(&p, "a/b", 7, "Bad Id", Some(true)).is_err());
    }
}
