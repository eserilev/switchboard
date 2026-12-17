//! The Kurtosis plugin (SPEC 43.3): the parts with no hub. Docker's JSON gives the
//! enclaves and their services, Kurtosis's labels name them, and each consensus
//! node's beacon API gives its head. A file of the pane hook links an enclave to
//! the pane that started it.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::time::Duration;

type Res<T> = Result<T, String>;

pub const LABEL_ENCLAVE_ID: &str = "com.kurtosistech.enclave-id";
pub const LABEL_ENCLAVE_NAME: &str = "com.kurtosistech.enclave-name";
pub const LABEL_SERVICE: &str = "com.kurtosistech.id";
pub const LABEL_PORTS: &str = "com.kurtosistech.ports";
pub const LABEL_TYPE: &str = "com.kurtosistech.container-type";
pub const LABEL_CREATED: &str = "com.kurtosistech.enclave-creation-time";

/// Seconds since the epoch of an RFC 3339 time with `Z` or an offset such as `-08:00`.
/// Docker gives a network's time in local time.
pub fn epoch_any(t: &str) -> Option<u64> {
    let base = crate::chat::epoch(t)?;
    let tail = t.get(19..)?.trim_start_matches(|c: char| c == '.' || c.is_ascii_digit());
    let sign = match tail.chars().next() {
        Some('+') => 1i64,
        Some('-') => -1,
        _ => return Some(base),
    };
    let h: i64 = tail.get(1..3)?.parse().ok()?;
    let m: i64 = tail.get(4..6)?.parse().ok()?;
    // 07:58 at -08:00 is 15:58 in UTC: the offset comes off.
    u64::try_from(base as i64 - sign * (h * 3600 + m * 60)).ok()
}

/// One named port of a service, and the port on this computer that reaches it.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Port {
    pub name: String,
    pub private: u16,
    pub host: Option<u16>,
    /// True for a port that serves web pages or an HTTP API.
    pub http: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Service {
    pub name: String,
    pub container: String,
    pub image: String,
    pub running: bool,
    pub ports: Vec<Port>,
}

impl Service {
    pub fn port(&self, name: &str) -> Option<u16> {
        self.ports.iter().find(|p| p.name == name).and_then(|p| p.host)
    }
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Enclave {
    pub uuid: String,
    pub name: String,
    pub created: u64,
    pub services: Vec<Service>,
}

/// The enclaves of `docker network inspect` on the networks that Kurtosis names.
pub fn parse_networks(json: &str) -> Vec<Enclave> {
    let list: Vec<Value> = serde_json::from_str(json).unwrap_or_default();
    let mut out: Vec<Enclave> = list
        .iter()
        .filter_map(|n| {
            let labels = n.get("Labels")?;
            let uuid = labels.get(LABEL_ENCLAVE_ID)?.as_str()?.to_owned();
            let name = labels.get(LABEL_ENCLAVE_NAME)?.as_str()?.to_owned();
            let created = labels
                .get(LABEL_CREATED)
                .and_then(Value::as_str)
                .and_then(epoch_any)
                .or_else(|| n.get("Created").and_then(Value::as_str).and_then(epoch_any))
                .unwrap_or(0);
            Some(Enclave { uuid, name, created, services: vec![] })
        })
        .collect();
    out.sort_by(|a, b| b.created.cmp(&a.created).then(a.name.cmp(&b.name)));
    out
}

/// One port of the label: its name, number, protocol (`tcp`, `udp`) and if it serves HTTP.
pub type PortSpec = (String, u16, String, bool);

/// `http:4000/TCP/http,metrics:5054/TCP` as Kurtosis writes it in its label.
pub fn parse_port_specs(spec: &str) -> Vec<PortSpec> {
    spec.split(',')
        .filter_map(|one| {
            let (name, rest) = one.split_once(':')?;
            let mut parts = rest.split('/');
            let num: u16 = parts.next()?.parse().ok()?;
            let proto = parts.next().unwrap_or("tcp").to_ascii_lowercase();
            let app = parts.next().unwrap_or("");
            let http = app.eq_ignore_ascii_case("http") || matches!(name, "http" | "dashboard" | "web");
            Some((name.to_owned(), num, proto, http))
        })
        .collect()
}

/// The services of `docker inspect` on Kurtosis's user-service containers, by enclave uuid.
pub fn parse_containers(json: &str) -> Vec<(String, Service)> {
    let list: Vec<Value> = serde_json::from_str(json).unwrap_or_default();
    let mut out: Vec<(String, Service)> = list
        .iter()
        .filter_map(|c| {
            let config = c.get("Config")?;
            let labels = config.get("Labels")?;
            if labels.get(LABEL_TYPE).and_then(Value::as_str) != Some("user-service") {
                return None;
            }
            let enclave = labels.get(LABEL_ENCLAVE_ID)?.as_str()?.to_owned();
            let name = labels.get(LABEL_SERVICE)?.as_str()?.to_owned();
            let bound = c.pointer("/NetworkSettings/Ports");
            let host_of = |num: u16, proto: &str| -> Option<u16> {
                let list = bound?.get(format!("{num}/{proto}"))?.as_array()?;
                list.iter().find_map(|b| b.get("HostPort")?.as_str()?.parse().ok())
            };
            let spec = labels.get(LABEL_PORTS).and_then(Value::as_str).unwrap_or("");
            let mut ports: Vec<Port> = parse_port_specs(spec)
                .into_iter()
                .map(|(name, private, proto, http)| Port { host: host_of(private, &proto), name, private, http })
                .collect();
            ports.sort_by(|a, b| a.name.cmp(&b.name));
            let service = Service {
                name,
                container: c.get("Id").and_then(Value::as_str).unwrap_or("").chars().take(12).collect(),
                image: config.get("Image").and_then(Value::as_str).unwrap_or("").to_owned(),
                running: c.pointer("/State/Running").and_then(Value::as_bool).unwrap_or(false),
                ports,
            };
            Some((enclave, service))
        })
        .collect();
    out.sort_by(|a, b| a.1.name.cmp(&b.1.name));
    out
}

/// The role and node number of a service of the ethereum-package: `cl-2-lighthouse-geth`
/// is the consensus client of node 2.
pub fn role(service: &str) -> Option<(&str, u32, &str)> {
    let mut parts = service.splitn(3, '-');
    let role = parts.next()?;
    if !matches!(role, "cl" | "el" | "vc") {
        return None;
    }
    let n: u32 = parts.next()?.parse().ok()?;
    let rest = parts.next().unwrap_or("");
    let client = rest.split('-').next().unwrap_or("");
    Some((role, n, client))
}

/// One node of the network: its consensus, execution and validator services.
#[derive(Serialize, Debug, Clone, PartialEq, Default)]
pub struct Node {
    pub n: u32,
    pub cl: Option<String>,
    pub cl_client: String,
    pub el: Option<String>,
    pub el_client: String,
    pub vc: Option<String>,
    /// The beacon API on this computer.
    pub beacon: Option<u16>,
}

/// The nodes of an enclave, by number, and the services that are no node.
pub fn nodes(services: &[Service]) -> (Vec<Node>, Vec<&Service>) {
    let mut out: Vec<Node> = vec![];
    let mut other = vec![];
    for s in services {
        let Some((r, n, client)) = role(&s.name) else {
            other.push(s);
            continue;
        };
        let i = match out.iter().position(|x| x.n == n) {
            Some(i) => i,
            None => {
                out.push(Node { n, ..Node::default() });
                out.len() - 1
            }
        };
        let node = &mut out[i];
        match r {
            "cl" => {
                node.cl = Some(s.name.clone());
                node.cl_client = client.to_owned();
                node.beacon = s.port("http");
            }
            "el" => {
                node.el = Some(s.name.clone());
                node.el_client = client.to_owned();
            }
            _ => node.vc = Some(s.name.clone()),
        }
    }
    out.sort_by_key(|x| x.n);
    (out, other)
}

/// A Bash command of a pane that named Kurtosis (the pane hook writes one per line).
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Run {
    pub pane: String,
    pub at: u64,
    pub cmd: String,
}

/// The enclave names that a command gives: `--enclave x`, `--enclave=x`, `-e x`
/// after `kurtosis run`, and `enclave add --name x`.
pub fn names_in(cmd: &str) -> Vec<String> {
    let words: Vec<&str> = cmd.split_whitespace().map(|w| w.trim_matches(|c| c == '"' || c == '\'' || c == ';')).collect();
    let mut out = vec![];
    for (i, w) in words.iter().enumerate() {
        let next = words.get(i + 1).copied().unwrap_or("");
        let name = if let Some(v) = w.strip_prefix("--enclave=") {
            v
        } else if *w == "--enclave" || (*w == "--name" && words[..i].contains(&"enclave")) {
            next
        } else {
            continue;
        };
        let name = name.trim_matches(|c| c == '"' || c == '\'');
        if !name.is_empty() && !name.starts_with('-') && !out.iter().any(|n| n == name) {
            out.push(name.to_owned());
        }
    }
    out
}

/// The pane that started an enclave: the last command that names it, else the last
/// command that runs Kurtosis with no name in the half hour before it, run first.
pub fn attribute(name: &str, created: u64, runs: &[Run]) -> Option<String> {
    let named = runs.iter().filter(|r| r.at <= created + 60 && names_in(&r.cmd).iter().any(|n| n == name)).max_by_key(|r| r.at);
    if let Some(r) = named {
        return Some(r.pane.clone());
    }
    let near = |r: &&Run| r.at <= created + 5 && created.saturating_sub(r.at) <= 1800 && names_in(&r.cmd).is_empty();
    let runs_it = |r: &&Run| r.cmd.contains("kurtosis run") || r.cmd.contains("kurtosis-run") || r.cmd.contains(" run ");
    runs.iter().filter(near).filter(runs_it).max_by_key(|r| r.at).or_else(|| runs.iter().filter(near).max_by_key(|r| r.at)).map(|r| r.pane.clone())
}

/// The runs of the hook file, one JSON per line; a bad line is skipped.
pub fn parse_runs(text: &str) -> Vec<Run> {
    text.lines().filter_map(|l| serde_json::from_str(l).ok()).collect()
}

/// True for a Bash command that the pane hook keeps: one that names `kurtosis` as a
/// program or a script (`kurtosis run`, `kurtosis-run`), not a word that holds it.
pub fn is_kurtosis(cmd: &str) -> bool {
    cmd.match_indices("kurtosis").any(|(i, w)| {
        let before = cmd[..i].chars().next_back();
        let after = cmd[i + w.len()..].chars().next();
        let starts = before.is_none_or(|c| c.is_whitespace() || matches!(c, '/' | ';' | '&' | '|' | '(' | '"' | '\''));
        let ends = after.is_none_or(|c| c.is_whitespace() || matches!(c, '-' | ';' | '&' | '|' | ')' | '"' | '\''));
        starts && ends
    })
}

/// One line of a service's log.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Line {
    /// Seconds since the epoch, from Docker's time, for the order.
    pub at: u64,
    /// The time of day as Docker gives it: `14:02:11.004`.
    pub time: String,
    /// error, warn, info, debug, or empty.
    pub level: &'static str,
    pub text: String,
}

/// Takes out terminal colours: `ESC [ ... m`.
pub fn strip_ansi(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for d in chars.by_ref() {
                    if d.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
            continue;
        }
        out.push(c);
    }
    out
}

/// The level of a log line: the first level word near its start. Lighthouse writes
/// `INFO`, `WARN`, `ERRO`, `CRIT`, `DEBG`; geth `INFO [..]`, `ERROR[..]`; others `level=info`.
pub fn level_of(line: &str) -> &'static str {
    let head: String = line.chars().take(80).collect::<String>().to_ascii_lowercase();
    let words = head.split(|c: char| !c.is_ascii_alphabetic());
    for w in words {
        match w {
            "crit" | "erro" | "error" | "fatal" | "eror" => return "error",
            "warn" | "warning" | "wrn" => return "warn",
            "info" | "inf" => return "info",
            "debg" | "debug" | "dbug" | "trce" | "trace" | "dbg" => return "debug",
            _ => {}
        }
    }
    ""
}

/// One line of `docker logs --timestamps`: `2026-12-17T14:02:11.004567Z text`.
pub fn parse_log_line(raw: &str) -> Line {
    let raw = strip_ansi(raw.trim_end());
    let (stamp, text) = match raw.split_once(' ') {
        Some((s, t)) if crate::chat::epoch(s).is_some() => (s.to_owned(), t.to_owned()),
        _ => (String::new(), raw.clone()),
    };
    let at = crate::chat::epoch(&stamp).unwrap_or(0);
    let time = stamp.get(11..23).unwrap_or("").to_owned();
    Line { at, time, level: level_of(&text), text }
}

/// The lines of both streams of `docker logs`, in time order, the last `max`.
pub fn merge_logs(stdout: &str, stderr: &str, max: usize) -> Vec<Line> {
    let mut all: Vec<(String, Line)> = stdout
        .lines()
        .chain(stderr.lines())
        .filter(|l| !l.trim().is_empty())
        .map(|l| (l.split(' ').next().unwrap_or("").to_owned(), parse_log_line(l)))
        .collect();
    // The full stamp sorts by its text: Docker writes it in UTC with nanoseconds.
    all.sort_by(|a, b| a.0.cmp(&b.0));
    let skip = all.len().saturating_sub(max);
    all.into_iter().skip(skip).map(|(_, l)| l).collect()
}

/// A GET of a local HTTP API: the status and the body. HTTP/1.0, so no chunks.
pub fn http_get(port: u16, path: &str, wait: Duration) -> Res<(u16, String)> {
    if !path.starts_with('/') || path.contains(['\r', '\n', ' ']) {
        return Err(format!("{path} is not a path"));
    }
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut s = TcpStream::connect_timeout(&addr, wait).map_err(|e| e.to_string())?;
    s.set_read_timeout(Some(wait)).map_err(|e| e.to_string())?;
    s.set_write_timeout(Some(wait)).map_err(|e| e.to_string())?;
    // One write: a server that reads the request once gets all of it.
    let req = format!("GET {path} HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\nAccept: application/json\r\n\r\n");
    s.write_all(req.as_bytes()).map_err(|e| e.to_string())?;
    let mut buf = vec![];
    // A beacon answer is small; a large one is cut, not read for ever.
    s.take(4 << 20).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&buf);
    let (head, body) = text.split_once("\r\n\r\n").ok_or("no HTTP answer")?;
    let status: u16 = head.split_whitespace().nth(1).and_then(|s| s.parse().ok()).ok_or("no HTTP status")?;
    Ok((status, body.to_owned()))
}

/// What one consensus node says about itself.
#[derive(Serialize, Debug, Clone, PartialEq, Default)]
pub struct Beacon {
    pub head: Option<u64>,
    pub distance: Option<u64>,
    pub syncing: Option<bool>,
    pub el_offline: Option<bool>,
    pub finalized: Option<u64>,
    pub justified: Option<u64>,
    pub peers: Option<u64>,
    pub error: Option<String>,
}

fn num(v: Option<&Value>) -> Option<u64> {
    let v = v?;
    v.as_u64().or_else(|| v.as_str()?.parse().ok())
}

fn get_json(port: u16, path: &str, wait: Duration) -> Res<Value> {
    let (status, body) = http_get(port, path, wait)?;
    if status != 200 {
        return Err(format!("{path}: HTTP {status}"));
    }
    serde_json::from_str(&body).map_err(|_| format!("{path}: not JSON"))
}

/// The head, finality and peers of the beacon API at `port`.
pub fn beacon(port: u16, wait: Duration) -> Beacon {
    let mut b = Beacon::default();
    match get_json(port, "/eth/v1/node/syncing", wait) {
        Ok(v) => {
            b.head = num(v.pointer("/data/head_slot"));
            b.distance = num(v.pointer("/data/sync_distance"));
            b.syncing = v.pointer("/data/is_syncing").and_then(Value::as_bool);
            b.el_offline = v.pointer("/data/el_offline").and_then(Value::as_bool);
        }
        Err(e) => {
            b.error = Some(e);
            return b;
        }
    }
    if let Ok(v) = get_json(port, "/eth/v1/beacon/states/head/finality_checkpoints", wait) {
        b.finalized = num(v.pointer("/data/finalized/epoch"));
        b.justified = num(v.pointer("/data/current_justified/epoch"));
    }
    if let Ok(v) = get_json(port, "/eth/v1/node/peer_count", wait) {
        b.peers = num(v.pointer("/data/connected"));
    }
    b
}

/// `SLOTS_PER_EPOCH` of the node's spec: 8 in the minimal preset, 32 in mainnet's.
pub fn slots_per_epoch(port: u16, wait: Duration) -> Option<u64> {
    num(get_json(port, "/eth/v1/config/spec", wait).ok()?.pointer("/data/SLOTS_PER_EPOCH"))
}

/// One slot as the chain of one node has it.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Slot {
    pub slot: u64,
    pub proposed: bool,
    pub proposer: Option<u64>,
    pub root: Option<String>,
}

/// The block of `slot` on the chain of the node at `port`; a 404 is a missed slot.
pub fn slot(port: u16, slot: u64, wait: Duration) -> Res<Slot> {
    let (status, body) = http_get(port, &format!("/eth/v1/beacon/headers?slot={slot}"), wait)?;
    if status == 404 {
        return Ok(Slot { slot, proposed: false, proposer: None, root: None });
    }
    if status != 200 {
        return Err(format!("HTTP {status}"));
    }
    let v: Value = serde_json::from_str(&body).map_err(|_| "not JSON".to_owned())?;
    let first = v.pointer("/data/0");
    let Some(h) = first else {
        return Ok(Slot { slot, proposed: false, proposer: None, root: None });
    };
    Ok(Slot {
        slot,
        proposed: true,
        proposer: num(h.pointer("/header/message/proposer_index")),
        root: h.get("root").and_then(Value::as_str).map(str::to_owned),
    })
}

/// An enclave name as Kurtosis takes it: no word that reads as a flag.
pub fn check_name(name: &str) -> Res<()> {
    let plain = name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.');
    if name.is_empty() || name.len() > 128 || !plain || name.starts_with('-') {
        return Err(format!("{name} is not an enclave name."));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::net::TcpListener;

    fn container(enclave: &str, name: &str, ports: &str, bound: Value, running: bool) -> Value {
        json!({
            "Id": format!("{name}0123456789abcdef"),
            "State": { "Running": running, "Status": if running { "running" } else { "exited" } },
            "Config": { "Image": format!("{name}:latest"), "Labels": {
                LABEL_TYPE: "user-service", LABEL_ENCLAVE_ID: enclave, LABEL_SERVICE: name, LABEL_PORTS: ports } },
            "NetworkSettings": { "Ports": bound },
        })
    }

    #[test]
    fn networks_give_the_enclaves_newest_first() {
        let nets = json!([
            { "Name": "kt-a", "Created": "2026-12-17T10:00:00.1Z", "Labels": { LABEL_ENCLAVE_ID: "u1", LABEL_ENCLAVE_NAME: "old" } },
            { "Name": "bridge", "Created": "2026-12-17T12:00:00Z", "Labels": {} },
            { "Name": "kt-b", "Created": "2026-12-17T03:00:00.5-08:00", "Labels": { LABEL_ENCLAVE_ID: "u2", LABEL_ENCLAVE_NAME: "new" } },
            { "Name": "kt-c", "Created": "2026-12-17T01:00:00-08:00", "Labels": { LABEL_ENCLAVE_ID: "u3", LABEL_ENCLAVE_NAME: "labelled", LABEL_CREATED: "2026-12-17T09:30:00Z" } },
        ]);

        let e = parse_networks(&nets.to_string());

        assert_eq!(e.iter().map(|x| x.name.as_str()).collect::<Vec<_>>(), ["new", "old", "labelled"]);
        assert_eq!(e[0].created, crate::chat::epoch("2026-12-17T11:00:00Z").unwrap(), "a local time with its offset");
        assert_eq!(e[1].created, crate::chat::epoch("2026-12-17T10:00:00Z").unwrap());
        assert_eq!(e[2].created, crate::chat::epoch("2026-12-17T09:30:00Z").unwrap(), "Kurtosis's label wins");
        assert_eq!(epoch_any("2026-12-17T07:58:35.23898193+01:30"), crate::chat::epoch("2026-12-17T06:28:35Z"));
    }

    #[test]
    fn ports_come_from_the_label_with_the_host_port_of_docker() {
        let c = json!([
            container("u1", "cl-1-lighthouse-geth", "http:4000/TCP/http,metrics:5054/TCP/http,tcp-discovery:9000/TCP,udp-discovery:9000/UDP",
                json!({ "4000/tcp": [{ "HostIp": "0.0.0.0", "HostPort": "32804" }], "9000/tcp": [{ "HostPort": "32846" }], "9000/udp": [{ "HostPort": "32810" }], "5054/tcp": null }), true),
            json!({ "Id": "x", "Config": { "Labels": { LABEL_TYPE: "api-container", LABEL_ENCLAVE_ID: "u1", LABEL_SERVICE: "api" } } }),
        ]);

        let s = parse_containers(&c.to_string());

        assert_eq!(s.len(), 1, "only user services");
        let (enclave, svc) = &s[0];
        assert_eq!(enclave, "u1");
        assert_eq!(svc.port("http"), Some(32804));
        assert_eq!(svc.port("metrics"), None);
        assert_eq!(svc.port("udp-discovery"), Some(32810), "a udp port has its own binding");
        assert_eq!(svc.port("tcp-discovery"), Some(32846));
        assert!(svc.ports.iter().find(|p| p.name == "http").unwrap().http);
        assert!(!svc.ports.iter().find(|p| p.name == "tcp-discovery").unwrap().http);
        assert_eq!(svc.container, "cl-1-lightho");
        assert!(svc.running);
    }

    #[test]
    fn services_group_into_nodes_by_number() {
        let svc = |name: &str, port: Option<u16>| Service {
            name: name.into(),
            container: String::new(),
            image: String::new(),
            running: true,
            ports: port.map(|p| vec![Port { name: "http".into(), private: 4000, host: Some(p), http: true }]).unwrap_or_default(),
        };
        let all = vec![
            svc("cl-1-lighthouse-geth", Some(1)),
            svc("el-1-geth-lighthouse", None),
            svc("vc-1-geth-lighthouse", None),
            svc("cl-10-prysm-reth", Some(10)),
            svc("dora", Some(99)),
            svc("cl-x-bad", None),
        ];

        let (nodes, other) = nodes(&all);

        assert_eq!(nodes.iter().map(|n| n.n).collect::<Vec<_>>(), [1, 10]);
        assert_eq!(nodes[0].cl_client, "lighthouse");
        assert_eq!(nodes[0].el_client, "geth");
        assert_eq!(nodes[0].beacon, Some(1));
        assert_eq!(nodes[0].vc.as_deref(), Some("vc-1-geth-lighthouse"));
        assert_eq!(nodes[1].cl_client, "prysm");
        assert_eq!(other.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["dora", "cl-x-bad"]);
    }

    #[test]
    fn a_command_names_its_enclave_in_each_form() {
        assert_eq!(names_in("kurtosis run --enclave ab-pr github.com/ethpandaops/ethereum-package --args-file a.yaml"), ["ab-pr"]);
        assert_eq!(names_in("kurtosis run --enclave=\"ab-base\" pkg"), ["ab-base"]);
        assert_eq!(names_in("kurtosis enclave add --name scratch"), ["scratch"]);
        assert!(names_in("kurtosis enclave ls").is_empty());
        assert!(names_in("kurtosis run --enclave --verbosity brief").is_empty());
    }

    #[test]
    fn an_enclave_goes_to_the_pane_that_named_it_else_to_the_last_run_before_it() {
        let r = |pane: &str, at: u64, cmd: &str| Run { pane: pane.into(), at, cmd: cmd.into() };
        let runs = vec![
            r("p3", 1000, "kurtosis run --enclave ab-pr pkg"),
            r("p8", 1100, "kurtosis-run custody.yaml"),
            r("p5", 1150, "kurtosis enclave ls"),
            r("p9", 5000, "kurtosis run pkg"),
        ];

        assert_eq!(attribute("ab-pr", 1010, &runs).as_deref(), Some("p3"));
        assert_eq!(attribute("local-eth-testnet", 1160, &runs).as_deref(), Some("p8"), "a run wins over a list");
        assert_eq!(attribute("late", 1150 + 1801, &runs), None, "over half an hour");
        assert_eq!(attribute("other", 990, &runs), None, "no command before it");
        assert_eq!(attribute("ab-pr", 900, &runs), None, "the name came after");
    }

    #[test]
    fn the_hook_keeps_commands_that_run_kurtosis_only() {
        assert!(is_kurtosis("kurtosis run --enclave x pkg"));
        assert!(is_kurtosis("cd a && kurtosis enclave ls"));
        assert!(is_kurtosis("~/Binaries/Kurtosis/kurtosis enclave inspect x"));
        assert!(is_kurtosis("kurtosis-run custody.yaml"));
        assert!(!is_kurtosis("python3 cmd.py kurtosis_state '{}'"));
        assert!(!is_kurtosis("ls ~/.switchboard/kurtosis/"));
        assert!(!is_kurtosis("grep -n kurtosisfoo x"));
    }

    #[test]
    fn log_levels_of_each_client() {
        assert_eq!(level_of("Dec 17 14:02:11.004 INFO Synced  slot: 410"), "info");
        assert_eq!(level_of("Dec 17 14:02:11.004 ERRO RPC error  protocol: x"), "error");
        assert_eq!(level_of("Dec 17 14:02:11.004 CRIT Beacon block processing error"), "error");
        assert_eq!(level_of("WARN [12-17|14:02:11.004] Snapshot extension registration failed"), "warn");
        assert_eq!(level_of("ERROR[12-17|14:02:11.004] Beacon backfilling failed"), "error");
        assert_eq!(level_of("time=\"2026-12-17\" level=debug msg=\"x\""), "debug");
        assert_eq!(level_of("2026-12-17 14:02:11.004 INFO  - Slot Event"), "info");
        assert_eq!(level_of("plain text with no level"), "");
    }

    #[test]
    fn both_streams_merge_in_time_order_without_colours() {
        let out = "2026-12-17T14:02:11.000000001Z \u{1b}[32mINFO\u{1b}[0m one\n2026-12-17T14:02:13.5Z INFO three\n";
        let err = "2026-12-17T14:02:12.000000000Z WARN two\n\n";

        let lines = merge_logs(out, err, 2);

        assert_eq!(lines.iter().map(|l| l.text.as_str()).collect::<Vec<_>>(), ["WARN two", "INFO three"]);
        assert_eq!(lines[0].level, "warn");
        assert_eq!(lines[0].time, "14:02:12.000");
        assert_eq!(merge_logs(out, err, 10)[0].text, "INFO one");
    }

    /// A one-shot HTTP server that answers each path from `answers`.
    fn serve(answers: Vec<(&'static str, u16, &'static str)>) -> u16 {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for s in l.incoming() {
                let mut s = s.unwrap();
                let mut req = String::new();
                let mut buf = [0u8; 512];
                while !req.contains("\r\n\r\n") {
                    let n = s.read(&mut buf).unwrap_or(0);
                    if n == 0 {
                        break;
                    }
                    req.push_str(&String::from_utf8_lossy(&buf[..n]));
                }
                let path = req.split_whitespace().nth(1).unwrap_or("").to_owned();
                let (status, body) = answers.iter().find(|a| a.0 == path).map(|a| (a.1, a.2)).unwrap_or((404, "{}"));
                let _ = write!(s, "HTTP/1.0 {status} X\r\nContent-Type: application/json\r\n\r\n{body}");
            }
        });
        port
    }

    #[test]
    fn a_beacon_node_gives_its_head_finality_and_peers() {
        let port = serve(vec![
            ("/eth/v1/node/syncing", 200, r#"{"data":{"head_slot":"412","sync_distance":"0","is_syncing":false,"el_offline":false}}"#),
            ("/eth/v1/beacon/states/head/finality_checkpoints", 200, r#"{"data":{"finalized":{"epoch":"10","root":"0x"},"current_justified":{"epoch":"11","root":"0x"}}}"#),
            ("/eth/v1/node/peer_count", 200, r#"{"data":{"connected":"3"}}"#),
            ("/eth/v1/config/spec", 200, r#"{"data":{"SLOTS_PER_EPOCH":"8","SECONDS_PER_SLOT":"6"}}"#),
            ("/eth/v1/beacon/headers?slot=411", 200, r#"{"data":[{"root":"0xab","header":{"message":{"proposer_index":"17"}}}]}"#),
        ]);
        let wait = Duration::from_secs(2);

        let b = beacon(port, wait);

        assert!(b.error.is_none(), "{:?}", b.error);
        assert_eq!((b.head, b.distance, b.syncing, b.finalized, b.justified, b.peers), (Some(412), Some(0), Some(false), Some(10), Some(11), Some(3)));
        assert!(b.error.is_none());
        assert_eq!(slots_per_epoch(port, wait), Some(8));
        let hit = slot(port, 411, wait).unwrap();
        assert_eq!((hit.proposed, hit.proposer, hit.root.as_deref()), (true, Some(17), Some("0xab")));
        assert!(!slot(port, 409, wait).unwrap().proposed, "a 404 is a missed slot");
    }

    #[test]
    fn a_node_that_does_not_answer_gives_its_error() {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        drop(l);

        let b = beacon(port, Duration::from_millis(300));

        assert!(b.error.is_some() && b.head.is_none());
        assert!(http_get(port, "/a b", Duration::from_millis(100)).is_err());
    }

    #[test]
    fn names_that_read_as_flags_are_refused() {
        assert!(check_name("ab-10811-pr").is_ok());
        assert!(check_name("-f").is_err());
        assert!(check_name("a b").is_err());
        assert!(check_name("").is_err());
    }
}
