//! The Kurtosis plugin (SPEC 43.3): the enclaves of this computer, their nodes, their
//! slots and their logs. The hub runs `docker` with fixed words and reads its JSON;
//! only Remove runs `kurtosis`. It never runs a shell.

use crate::hub::Hub;
use crate::kurtosis::{self as k, Enclave, Run};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

type Res<T> = Result<T, String>;

/// Docker answers in well under a second; a slow one is a stuck one.
const WAIT_SECS: u64 = 10;
/// Removing an enclave stops and deletes all its containers.
const REMOVE_SECS: u64 = 180;
/// One call of a beacon API on this computer.
const BEACON_WAIT: Duration = Duration::from_secs(2);
/// The slots of the Slots tab.
const SLOTS: u64 = 32;
/// The most log lines one call gives.
const LINES_MAX: usize = 2000;
/// The runs file keeps the last lines only.
const RUNS_KEEP: usize = 200;

fn docker() -> PathBuf {
    std::env::var_os("SB_DOCKER").map_or_else(|| PathBuf::from("docker"), PathBuf::from)
}

/// The `kurtosis` program: `SB_KURTOSIS`, else `kurtosis` in the config, else on PATH.
fn kurtosis_program(config: Option<&str>) -> Option<PathBuf> {
    if let Some(p) = std::env::var_os("SB_KURTOSIS") {
        return Some(PathBuf::from(p));
    }
    if let Some(p) = config.filter(|p| !p.is_empty()) {
        return Some(crate::expand(p));
    }
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|d| d.join("kurtosis")).find(|p| p.is_file())
}

enum Ran {
    Missing,
    Out(String, String),
}

fn run(program: &PathBuf, words: &[&str], secs: u64) -> Res<Ran> {
    let mut cmd = Command::new(program);
    cmd.args(words);
    let out = match crate::base::output_within(cmd, secs) {
        Ok(out) => out,
        Err(e) if e.contains("No such file") || e.contains("not found") => return Ok(Ran::Missing),
        Err(e) => return Err(format!("{} didn't answer: {e}", program.display())),
    };
    let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    if !out.status.success() {
        let why = stderr.trim();
        return Err(if why.is_empty() { stdout.trim().to_owned() } else { why.to_owned() });
    }
    Ok(Ran::Out(stdout, stderr))
}

/// The output of a docker call; a missing docker is an error with its reason.
fn docker_out(words: &[&str]) -> Res<String> {
    docker_out_with(&docker(), words)
}

fn docker_out_with(program: &PathBuf, words: &[&str]) -> Res<String> {
    match run(program, words, WAIT_SECS)? {
        Ran::Missing => Err("Docker isn't installed on this computer.".into()),
        Ran::Out(out, _) => Ok(out),
    }
}

fn ids(out: &str) -> Vec<&str> {
    out.split_whitespace().filter(|id| id.chars().all(|c| c.is_ascii_hexdigit())).collect()
}

/// All enclaves with their services, newest first.
pub fn enclaves() -> Res<Vec<Enclave>> {
    enclaves_with(&docker())
}

pub fn enclaves_with(program: &PathBuf) -> Res<Vec<Enclave>> {
    let docker_out = |w: &[&str]| docker_out_with(program, w);
    let nets = docker_out(&["network", "ls", "-q", "--filter", &format!("label={}", k::LABEL_ENCLAVE_NAME)])?;
    let nets = ids(&nets);
    if nets.is_empty() {
        return Ok(vec![]);
    }
    let mut words = vec!["network", "inspect"];
    words.extend(&nets);
    let mut list = k::parse_networks(&docker_out(&words)?);
    let ctrs = docker_out(&["ps", "-aq", "--filter", &format!("label={}=user-service", k::LABEL_TYPE)])?;
    let ctrs = ids(&ctrs);
    if !ctrs.is_empty() {
        let mut words = vec!["inspect"];
        words.extend(&ctrs);
        for (uuid, svc) in k::parse_containers(&docker_out(&words)?) {
            if let Some(e) = list.iter_mut().find(|e| e.uuid == uuid) {
                e.services.push(svc);
            }
        }
    }
    Ok(list)
}

fn find(uuid: &str) -> Res<Enclave> {
    enclaves()?.into_iter().find(|e| e.uuid == uuid).ok_or_else(|| "That enclave is gone.".to_owned())
}

/// Slots that no longer change, by enclave and slot. A slot near the head can still
/// get its block, so only older ones are kept.
fn slot_cache() -> &'static Mutex<HashMap<(String, u64), k::Slot>> {
    static C: OnceLock<Mutex<HashMap<(String, u64), k::Slot>>> = OnceLock::new();
    C.get_or_init(Default::default)
}

impl Hub {
    fn kurtosis_dir(&self) -> PathBuf {
        self.paths.home.join("kurtosis")
    }

    fn kurtosis_runs(&self) -> Vec<Run> {
        let text = std::fs::read_to_string(self.kurtosis_dir().join("runs.jsonl")).unwrap_or_default();
        k::parse_runs(&text)
    }

    /// The pane of each enclave, kept once known: the runs file is cut later.
    fn kurtosis_panes(&self, list: &[Enclave]) -> BTreeMap<String, String> {
        let file = self.kurtosis_dir().join("panes.json");
        let mut known: BTreeMap<String, String> = std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        let missing: Vec<&Enclave> = list.iter().filter(|e| !known.contains_key(&e.uuid)).collect();
        if missing.is_empty() {
            return known;
        }
        let runs = self.kurtosis_runs();
        let mut changed = false;
        for e in missing {
            if let Some(p) = k::attribute(&e.name, e.created, &runs) {
                known.insert(e.uuid.clone(), p);
                changed = true;
            }
        }
        // Enclaves that are gone leave the file.
        known.retain(|uuid, _| list.iter().any(|e| &e.uuid == uuid));
        if changed && std::fs::create_dir_all(self.kurtosis_dir()).is_ok() {
            let _ = std::fs::write(&file, serde_json::to_string(&known).unwrap_or_default());
        }
        known
    }

    /// The enclaves of this computer, each with its pane, nodes and other services.
    pub fn kurtosis_state(&self) -> Res<Value> {
        let remove = kurtosis_program(self.config().kurtosis.as_deref()).is_some();
        let list = match enclaves() {
            Ok(l) => l,
            Err(e) if e.contains("isn't installed") => return Ok(json!({ "installed": false, "why": e })),
            Err(e) => return Ok(json!({ "installed": true, "error": e, "enclaves": [], "remove": remove })),
        };
        let engine = docker_out(&["ps", "-q", "--filter", &format!("label={}=kurtosis-engine", k::LABEL_TYPE)]).map(|o| !o.trim().is_empty()).unwrap_or(false);
        let panes = self.kurtosis_panes(&list);
        let views = self.views();
        let now = crate::now();
        let enclaves: Vec<Value> = list
            .iter()
            .map(|e| {
                let (nodes, other) = k::nodes(&e.services);
                let pane = panes.get(&e.uuid);
                let view = pane.and_then(|p| views.iter().find(|v| &v.id == p));
                let label = view.map(|v| v.title.clone().filter(|t| !t.is_empty()).unwrap_or_else(|| v.branch.clone()));
                let running = e.services.iter().filter(|s| s.running).count();
                let state = if e.services.is_empty() { "empty" } else if running == 0 { "stopped" } else { "running" };
                let image = nodes.first().and_then(|n| n.cl.as_ref()).and_then(|cl| e.services.iter().find(|s| &s.name == cl)).map(|s| s.image.clone());
                json!({
                    "uuid": e.uuid, "name": e.name, "created": e.created, "age": now.saturating_sub(e.created),
                    "pane": pane, "pane_label": label, "pane_alive": view.is_some_and(|v| v.lamp.as_str() != "ended"),
                    "state": state, "running": running, "image": image,
                    "nodes": nodes,
                    "tools": other.iter().map(|s| json!({ "name": s.name, "running": s.running, "ports": s.ports.iter().filter(|p| p.http && p.host.is_some()).collect::<Vec<_>>() })).collect::<Vec<_>>(),
                    "services": e.services,
                })
            })
            .collect();
        Ok(json!({ "installed": true, "engine": engine, "remove": remove, "enclaves": enclaves }))
    }

    /// What each consensus node of an enclave says: head, finality and peers.
    pub fn kurtosis_nodes(&self, uuid: &str) -> Res<Value> {
        let e = find(uuid)?;
        let (nodes, _) = k::nodes(&e.services);
        let status: Vec<Value> = std::thread::scope(|s| {
            let hs: Vec<_> = nodes
                .iter()
                .map(|n| {
                    let port = n.beacon;
                    s.spawn(move || port.map(|p| k::beacon(p, BEACON_WAIT)))
                })
                .collect();
            hs.into_iter().zip(&nodes).map(|(h, n)| json!({ "n": n.n, "beacon": h.join().ok().flatten() })).collect()
        });
        Ok(json!({ "uuid": uuid, "nodes": status }))
    }

    /// The last 32 slots as the node with the highest head has them.
    pub fn kurtosis_slots(&self, uuid: &str) -> Res<Value> {
        let e = find(uuid)?;
        let (nodes, _) = k::nodes(&e.services);
        let heads: Vec<(u32, u16, Option<u64>)> = std::thread::scope(|s| {
            let hs: Vec<_> = nodes.iter().filter_map(|n| n.beacon.map(|p| (n.n, p))).map(|(n, p)| s.spawn(move || (n, p, k::beacon(p, BEACON_WAIT).head))).collect();
            hs.into_iter().filter_map(|h| h.join().ok()).collect()
        });
        let Some(&(node, port, Some(head))) = heads.iter().filter(|h| h.2.is_some()).max_by_key(|h| h.2) else {
            return Err("No node of this enclave answers on its beacon API.".into());
        };
        let from = head.saturating_sub(SLOTS - 1);
        let want: Vec<u64> = (from..=head).collect();
        let cached: HashMap<u64, k::Slot> = {
            let c = slot_cache().lock().unwrap();
            want.iter().filter_map(|s| c.get(&(uuid.to_owned(), *s)).map(|x| (*s, x.clone()))).collect()
        };
        let fetched: Vec<k::Slot> = std::thread::scope(|s| {
            let hs: Vec<_> = want.iter().filter(|n| !cached.contains_key(n)).map(|&n| s.spawn(move || k::slot(port, n, BEACON_WAIT))).collect();
            hs.into_iter().filter_map(|h| h.join().ok().and_then(Result::ok)).collect()
        });
        {
            let mut c = slot_cache().lock().unwrap();
            for sl in fetched.iter().filter(|sl| sl.slot + 2 < head) {
                c.insert((uuid.to_owned(), sl.slot), sl.clone());
            }
        }
        let mut slots: Vec<k::Slot> = cached.into_values().chain(fetched).collect();
        slots.sort_by_key(|s| std::cmp::Reverse(s.slot));
        let per_epoch = k::slots_per_epoch(port, BEACON_WAIT);
        Ok(json!({ "uuid": uuid, "node": node, "head": head, "per_epoch": per_epoch, "slots": slots }))
    }

    /// The last lines of one service's log, both streams in time order.
    pub fn kurtosis_logs(&self, uuid: &str, service: &str, lines: u32) -> Res<Value> {
        let e = find(uuid)?;
        let svc = e.services.iter().find(|s| s.name == service).ok_or_else(|| format!("{service} isn't a service of {}.", e.name))?;
        if !svc.container.chars().all(|c| c.is_ascii_hexdigit()) || svc.container.is_empty() {
            return Err("That service has no container.".into());
        }
        let n = (lines as usize).clamp(1, LINES_MAX).to_string();
        let (out, err) = match run(&docker(), &["logs", "--timestamps", "--tail", &n, &svc.container], WAIT_SECS)? {
            Ran::Missing => return Err("Docker isn't installed on this computer.".into()),
            Ran::Out(o, e) => (o, e),
        };
        let lines = k::merge_logs(&out, &err, LINES_MAX);
        Ok(json!({ "uuid": uuid, "service": service, "running": svc.running, "lines": lines }))
    }

    /// Removes an enclave with `kurtosis enclave rm -f`. Only the page asks for it.
    pub fn kurtosis_remove(&self, uuid: &str) -> Res<Value> {
        let e = find(uuid)?;
        k::check_name(&e.name)?;
        let program = kurtosis_program(self.config().kurtosis.as_deref())
            .ok_or("The kurtosis program isn't on the hub's PATH. Set kurtosis = \"<path>\" in the config.")?;
        tracing::info!(target: "sb::kurtosis", enclave = %e.name, "remove");
        match run(&program, &["enclave", "rm", "-f", &e.name], REMOVE_SECS)? {
            Ran::Missing => Err(format!("{} isn't there. Fix kurtosis in the config.", program.display())),
            Ran::Out(..) => Ok(json!({ "said": format!("Removed {}.", e.name) })),
        }
    }
}

/// The pane hook keeps each Bash command that names Kurtosis, so the hub can tell
/// which pane started an enclave. The file keeps its last lines only.
pub fn note_run(home: &std::path::Path, pane: &str, cmd: &str, at: u64) {
    if !k::is_kurtosis(cmd) {
        return;
    }
    let dir = home.join("kurtosis");
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    let file = dir.join("runs.jsonl");
    let mut lines: Vec<String> = std::fs::read_to_string(&file).unwrap_or_default().lines().map(str::to_owned).collect();
    let cmd: String = cmd.chars().take(2000).collect();
    lines.push(serde_json::to_string(&Run { pane: pane.into(), at, cmd }).unwrap_or_default());
    let skip = lines.len().saturating_sub(RUNS_KEEP);
    let tmp = dir.join(format!(".runs.{}.tmp", std::process::id()));
    if std::fs::write(&tmp, lines[skip..].join("\n") + "\n").is_ok() {
        let _ = std::fs::rename(&tmp, &file);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_runs_file_keeps_only_kurtosis_commands_and_its_last_lines() {
        let home = std::env::temp_dir().join(format!("sb-kt-runs-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);

        note_run(&home, "p1", "cargo test", 1);
        for i in 0..(RUNS_KEEP as u64 + 5) {
            note_run(&home, "p2", &format!("kurtosis run --enclave e{i} pkg"), 10 + i);
        }

        let runs = k::parse_runs(&std::fs::read_to_string(home.join("kurtosis/runs.jsonl")).unwrap());
        assert_eq!(runs.len(), RUNS_KEEP);
        assert!(runs.iter().all(|r| r.pane == "p2"));
        assert_eq!(runs.last().unwrap().at, 10 + RUNS_KEEP as u64 + 4);
        let _ = std::fs::remove_dir_all(&home);
    }

    /// A stand-in for `docker` that answers the four calls of `enclaves` from files.
    fn fake_docker(name: &str, nets: &str, ctrs: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("sb-kt-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("nets.json"), nets).unwrap();
        std::fs::write(dir.join("ctrs.json"), ctrs).unwrap();
        let d = dir.display();
        let script = format!(
            "#!/bin/sh\ncase \"$1 $2\" in\n\
             'network ls') echo aa11 ;;\n\
             'network inspect') cat {d}/nets.json ;;\n\
             'ps -aq') echo bb22; echo cc33 ;;\n\
             inspect*) [ \"$2 $3\" = 'bb22 cc33' ] && cat {d}/ctrs.json ;;\n\
             *) echo \"unknown $*\" >&2; exit 1 ;;\nesac\n"
        );
        let path = dir.join("docker");
        std::fs::write(&path, script).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    #[test]
    fn enclaves_come_from_docker_with_their_services() {
        let nets = serde_json::json!([{ "Created": "2026-12-17T10:00:00Z", "Labels": { k::LABEL_ENCLAVE_ID: "u1", k::LABEL_ENCLAVE_NAME: "ab-pr" } }]).to_string();
        let svc = |name: &str, enclave: &str| serde_json::json!({ "Id": "bb22ff", "State": { "Running": true }, "Config": { "Image": "lighthouse:pr", "Labels": {
            k::LABEL_TYPE: "user-service", k::LABEL_ENCLAVE_ID: enclave, k::LABEL_SERVICE: name, k::LABEL_PORTS: "http:4000/TCP/http" } },
            "NetworkSettings": { "Ports": { "4000/tcp": [{ "HostPort": "32804" }] } } });
        let ctrs = serde_json::json!([svc("cl-1-lighthouse-geth", "u1"), svc("dora", "u1"), svc("lost", "u9")]).to_string();

        let list = enclaves_with(&fake_docker("list", &nets, &ctrs)).unwrap();

        assert_eq!(list.len(), 1);
        assert_eq!(list[0].name, "ab-pr");
        assert_eq!(list[0].services.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["cl-1-lighthouse-geth", "dora"]);
        assert_eq!(list[0].services[0].port("http"), Some(32804));
    }

    #[test]
    fn no_docker_says_so() {
        let e = enclaves_with(&PathBuf::from("/nonexistent/docker")).unwrap_err();
        assert!(e.contains("isn't installed"), "{e}");
    }

    #[test]
    fn container_ids_are_hex_only() {
        assert_eq!(ids("abc123\n--help\nDEF\n"), ["abc123", "DEF"]);
    }
}
