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

impl Hub {
    pub fn lens_list(&self) -> Value {
        list_in(&lens_dir(&self.paths))
    }

    pub fn lens_save(&self, form: LensForm) -> Res<Value> {
        let l = save_in(&lens_dir(&self.paths), &self.config(), form)?;
        tracing::info!(target: "sb::lens", id = %l.id, version = l.head.version, "lens saved");
        Ok(serde_json::to_value(l).unwrap_or(Value::Null))
    }

    pub fn lens_remove(&self, id: &str) -> Res<()> {
        lens::remove(&lens_dir(&self.paths), id)?;
        tracing::info!(target: "sb::lens", id, "lens removed");
        Ok(())
    }

    pub fn lens_picks(&self, repo: &str, number: u64) -> Value {
        serde_json::to_value(picks_of(&self.paths, repo, number)).unwrap_or(Value::Null)
    }

    pub fn lens_pick(&self, repo: &str, number: u64, id: &str, on: Option<bool>) -> Res<Value> {
        let p = pick_in(&self.paths, repo, number, id, on)?;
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
