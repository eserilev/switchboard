//! `~/.config/switchboard/config.toml` (SPEC 14). A missing file gives the defaults.

use serde::Deserialize;
use std::collections::BTreeMap;
use std::path::Path;

#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(deny_unknown_fields, default)]
pub struct Config {
    pub leader: String,
    pub scan: Vec<String>,
    /// End a session that waits unseen in Your turn for this many minutes. 0 turns it off.
    pub idle_end_minutes: u64,
    pub poll_head_minutes: u64,
    pub connections: BTreeMap<String, ConnectionCfg>,
    pub review: ReviewCfg,
    pub tasks: TasksCfg,
    pub sandbox: SandboxCfg,
    pub pane_tools: PaneToolsCfg,
    /// Messages between agents, on this computer and the server (SPEC 40).
    pub messages: MessagesCfg,
    /// This computer's name in agent addresses, as `p3@<machine>`. With none, the
    /// host name, cut at the first dot.
    pub machine: Option<String>,
    /// Your own notes for each repo, by `owner/name` (SPEC 37).
    pub repos: BTreeMap<String, RepoCfg>,
    /// Device windows (SPEC 41).
    pub devices: DevicesCfg,
    /// Today (SPEC 39): what needs you on GitHub.
    pub today: crate::today::TodayCfg,
    /// Remote mode (SPEC 29): the ssh host of the hub, for example `me@box`. With
    /// none, the hub runs here.
    pub remote: Option<String>,
    /// True: the window opens on this computer, though `remote` names a host. Both
    /// hubs run either way; the machine rows in the rail set it (SPEC 29.13).
    pub remote_off: bool,
    /// The program that links the window to the remote hub. With none,
    /// `ssh -T <remote> sb attach`, with `~/.local/bin` and `~/.cargo/bin` on its PATH.
    pub remote_command: Option<Vec<String>>,
    /// True: Claude panes keep Claude Code's full-screen mode (`"tui": "fullscreen"`).
    /// False (the default): they start in its normal mode, so the pane keeps its
    /// history and the window shows a scroll bar (SPEC 12).
    pub claude_fullscreen: bool,
    /// The `kurtosis` program for Remove in the Kurtosis plugin (SPEC 43.3), when it
    /// is not on the hub's PATH. `~` is the home folder.
    pub kurtosis: Option<String>,
}

/// One repo's table, `[repos."owner/name"]` (SPEC 37).
#[derive(Deserialize, Debug, Clone, PartialEq, Default)]
#[serde(deny_unknown_fields, default)]
pub struct RepoCfg {
    /// Files or folders of notes that agents of this repo get, in order. A folder
    /// gives its `.md` files by name. A relative path is from the config folder.
    pub context: Vec<String>,
}

#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct ConnectionCfg {
    /// `claude` or `endpoint`.
    pub kind: String,
    /// The `CLAUDE_CONFIG_DIR`. With none, the connection uses your own `~/.claude` and its login.
    #[serde(default)]
    pub dir: Option<String>,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    /// `keyring:<name>` reads the token with `secret-tool`.
    #[serde(default)]
    pub token: Option<String>,
}

#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(deny_unknown_fields, default)]
pub struct ReviewCfg {
    pub prompt: Option<String>,
    pub spec_clones: Vec<String>,
    /// The sites the review agent can fetch, as host names (SPEC 11.2). Other
    /// sites are refused: the PR body can hold instructions, and a fetch to any
    /// site could send out the code.
    pub web_domains: Vec<String>,
    /// Lets the review agent use WebSearch.
    pub web_search: bool,
    /// A test: every `claude -p` run of the app gets a short system prompt of its
    /// own in place of Claude Code's default one, and only the tools it reads
    /// with. Off: the default prompt, as before.
    pub lean_prompt: bool,
}

impl Default for ReviewCfg {
    fn default() -> Self {
        ReviewCfg {
            prompt: None,
            spec_clones: Vec::new(),
            web_domains: [
                "github.com",
                "raw.githubusercontent.com",
                "ethereum.github.io",
                "eips.ethereum.org",
            ]
            .map(String::from)
            .to_vec(),
            web_search: false,
            lean_prompt: false,
        }
    }
}

/// The `[sandbox]` table (SPEC 31): which agents run Bash in Claude Code's sandbox.
#[derive(Deserialize, serde::Serialize, Debug, Clone, PartialEq)]
#[serde(deny_unknown_fields, default)]
pub struct SandboxCfg {
    /// `off`, `review` (only the review Ask panes) or `all` (every agent).
    pub mode: String,
    /// The hosts that commands in the sandbox can reach. `*.x.org` takes every
    /// host under x.org.
    pub domains: Vec<String>,
    /// More folders that commands in the sandbox can write. The tree of the pane
    /// and its git folder are always writable.
    pub write: Vec<String>,
    /// Commands that run outside the sandbox, as `Bash` rule patterns such as `gh *`.
    pub unsandboxed: Vec<String>,
}

pub const SANDBOX_MODES: [&str; 3] = ["off", "review", "all"];

impl Default for SandboxCfg {
    fn default() -> Self {
        SandboxCfg {
            mode: "review".into(),
            domains: [
                "github.com",
                "api.github.com",
                "*.githubusercontent.com",
                "crates.io",
                "index.crates.io",
                "static.crates.io",
                "registry.npmjs.org",
                "pypi.org",
                "files.pythonhosted.org",
            ]
            .map(String::from)
            .to_vec(),
            write: Vec::new(),
            unsandboxed: ["git push *", "git fetch *", "git pull *", "gh *", "docker *"].map(String::from).to_vec(),
        }
    }
}

impl SandboxCfg {
    /// True when a claude pane runs in the sandbox. `ask` is true for a review Ask pane.
    pub fn covers(&self, ask: bool) -> bool {
        match self.mode.as_str() {
            "all" => true,
            "review" => ask,
            _ => false,
        }
    }

    /// The rules of the Settings window for the sandbox fields.
    fn clean(&self) -> Result<SandboxCfg, String> {
        if !SANDBOX_MODES.contains(&self.mode.as_str()) {
            return Err(format!("Sandbox mode {} is not off, review or all.", self.mode));
        }
        let domains: Vec<String> = tidy(&self.domains).iter().map(|d| d.to_ascii_lowercase()).collect();
        if let Some(bad) = domains.iter().find(|d| !host_ok(d.strip_prefix("*.").unwrap_or(d))) {
            return Err(format!("{bad} is not a host name. Write it like github.com or *.github.com, with no https:// and no path."));
        }
        let write = tidy(&self.write);
        if let Some(bad) = write.iter().find(|w| !crate::expand(w).is_absolute()) {
            return Err(format!("{bad} is not a full path. Start it with / or ~/."));
        }
        Ok(SandboxCfg { mode: self.mode.clone(), domains, write, unsandboxed: tidy(&self.unsandboxed) })
    }
}

/// The fields that the Settings window changes (SPEC 14.1).
#[derive(Deserialize, Debug, Clone, PartialEq, Default)]
#[serde(deny_unknown_fields)]
pub struct SettingsEdit {
    pub scan: Vec<String>,
    pub spec_clones: Vec<String>,
    pub web_domains: Vec<String>,
    pub web_search: bool,
    /// With none, the `[sandbox]` table stays as it is.
    #[serde(default)]
    pub sandbox: Option<SandboxCfg>,
}

/// Trims each item and drops empty items and repeats.
fn tidy(v: &[String]) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for s in v.iter().map(|s| s.trim()).filter(|s| !s.is_empty()) {
        if !out.iter().any(|o| o == s) {
            out.push(s.to_owned());
        }
    }
    out
}

/// True for a plain host name such as `github.com`.
fn host_ok(d: &str) -> bool {
    !d.is_empty() && d.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

impl SettingsEdit {
    /// Trims each item and drops empty items and repeats. A site must be a plain
    /// host name: anything else would break the tool list of the review agent.
    fn clean(&self) -> Result<SettingsEdit, String> {
        let web_domains: Vec<String> = tidy(&self.web_domains).iter().map(|d| d.to_ascii_lowercase()).collect();
        if let Some(bad) = web_domains.iter().find(|d| !host_ok(d)) {
            return Err(format!("{bad} is not a host name. Write it like github.com, with no https:// and no path."));
        }
        Ok(SettingsEdit {
            scan: tidy(&self.scan),
            spec_clones: tidy(&self.spec_clones),
            web_domains,
            web_search: self.web_search,
            sandbox: self.sandbox.as_ref().map(SandboxCfg::clean).transpose()?,
        })
    }
}

/// The `[tasks]` table (SPEC 27.11).
#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(deny_unknown_fields, default)]
pub struct TasksCfg {
    /// The length of a new sprint in days.
    pub sprint_days: u32,
    /// The start of the branch name for an agent started from a task.
    pub branch_prefix: String,
}

impl Default for TasksCfg {
    fn default() -> Self {
        TasksCfg { sprint_days: 14, branch_prefix: "sb/".into() }
    }
}

/// The `[pane_tools]` table (SPEC 36): the `switchboard` MCP server in agent panes.
#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(deny_unknown_fields, default)]
pub struct PaneToolsCfg {
    /// Off: panes start with no `switchboard` server and no start note.
    pub enabled: bool,
}

/// The `[devices]` table (SPEC 41).
#[derive(Deserialize, Debug, Clone, PartialEq, Default)]
#[serde(deny_unknown_fields, default)]
pub struct DevicesCfg {
    /// The one address, `<ip>:<port>`, where `sb serve` takes device sessions. With none, it takes none.
    pub listen: Option<String>,
}

#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(deny_unknown_fields, default)]
pub struct MessagesCfg {
    /// Off: no agent can send, and nothing is delivered.
    pub enabled: bool,
}

impl Default for MessagesCfg {
    fn default() -> Self {
        MessagesCfg { enabled: true }
    }
}

impl Default for PaneToolsCfg {
    fn default() -> Self {
        PaneToolsCfg { enabled: true }
    }
}

impl Default for Config {
    fn default() -> Self {
        Config {
            leader: "ctrl+space".into(),
            scan: vec!["~/Documents/Code".into()],
            idle_end_minutes: 0,
            poll_head_minutes: 2,
            connections: BTreeMap::new(),
            review: ReviewCfg::default(),
            tasks: TasksCfg::default(),
            sandbox: SandboxCfg::default(),
            pane_tools: PaneToolsCfg::default(),
            messages: MessagesCfg::default(),
            machine: None,
            repos: BTreeMap::new(),
            devices: DevicesCfg::default(),
            today: crate::today::TodayCfg::default(),
            remote: None,
            remote_off: false,
            remote_command: None,
            claude_fullscreen: false,
            kurtosis: None,
        }
    }
}

/// Makes `doc[key]` a normal table. A missing key gets a new one, and an inline
/// table (`review = { ... }`) turns into a normal one with the same keys.
fn table_at(doc: &mut toml_edit::Document, key: &str, path: &Path) -> Result<(), String> {
    let Some(item) = doc.get_mut(key) else {
        doc[key] = toml_edit::table();
        return Ok(());
    };
    if item.is_table() {
        return Ok(());
    }
    match std::mem::take(item).into_table() {
        Ok(t) => {
            *item = toml_edit::Item::Table(t);
            Ok(())
        }
        Err(old) => {
            *item = old;
            Err(format!("{}: {key} is not a table.", path.display()))
        }
    }
}

/// Writes a config file through a new file and a rename, so a crash never leaves
/// half a config. A symlinked config stays a symlink: the new file goes next to
/// the file it points to. The file keeps its mode.
pub fn write_file(path: &Path, text: &str) -> Result<(), String> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let is_link = std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink());
    let target = if is_link {
        match std::fs::canonicalize(path) {
            Ok(t) => t,
            // A link to a file that is not there yet: follow it one step.
            Err(_) => {
                let to = std::fs::read_link(path).map_err(|e| format!("{}: {e}", path.display()))?;
                path.parent().unwrap_or(Path::new("/")).join(to)
            }
        }
    } else {
        path.to_path_buf()
    };
    let dir = target.parent().unwrap_or(Path::new("/"));
    std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let name = target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let n = NEXT.fetch_add(1, Ordering::SeqCst);
    let tmp = dir.join(format!(".{name}.{}.{n}.new", std::process::id()));
    std::fs::write(&tmp, text).map_err(|e| format!("{}: {e}", tmp.display()))?;
    if let Ok(m) = std::fs::metadata(&target) {
        if let Err(e) = std::fs::set_permissions(&tmp, m.permissions()) {
            let _ = std::fs::remove_file(&tmp);
            return Err(format!("{}: {e}", tmp.display()));
        }
    }
    std::fs::rename(&tmp, &target).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("{}: {e}", target.display())
    })
}

impl Config {
    /// The argv of the remote link, or `None` when the hub runs here. `SB_REMOTE`
    /// sets the host for one run, and wins over `remote_off`.
    /// The host whose hub holds the mailbox (SPEC 40.1), when it is not this
    /// computer: `SB_REMOTE`, else `remote`, in both modes of the switch.
    pub fn mail_host(&self) -> Option<String> {
        sb_remote_env().or_else(|| self.remote.clone()).filter(|h| !h.is_empty())
    }

    /// The command that runs `sb msg <args>` on the mailbox host. `SB_MAIL_LINK`
    /// (a JSON list) replaces the ssh part, for tests.
    pub fn mail_argv(&self, args: &[&str]) -> Option<Vec<String>> {
        let host = self.mail_host()?;
        if let Some(prefix) = std::env::var("SB_MAIL_LINK").ok().and_then(|v| serde_json::from_str::<Vec<String>>(&v).ok()) {
            return Some(prefix.into_iter().chain(args.iter().map(|a| a.to_string())).collect());
        }
        // Each arg is a fixed word or a machine name: letters, digits, - and _.
        let safe = args.iter().all(|a| a.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')));
        if !safe {
            return None;
        }
        let mut argv: Vec<String> = ["ssh", "-T", "-o", "BatchMode=yes", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3"].map(String::from).to_vec();
        argv.push(host);
        argv.push(format!("PATH=\"$HOME/.local/bin:$HOME/.cargo/bin:$PATH\" exec sb msg {}", args.join(" ")));
        Some(argv)
    }

    pub fn remote_argv(&self) -> Option<(String, Vec<String>)> {
        self.remote_argv_with(sb_remote_env())
    }

    /// The argv of the link to the server, whichever machine the window shows
    /// first (SPEC 29.13): `SB_REMOTE`, else `remote`. `remote_off` only picks
    /// the machine shown at the start.
    pub fn server_argv(&self) -> Option<(String, Vec<String>)> {
        self.remote_argv_with(sb_remote_env().or_else(|| self.remote.clone()).filter(|h| !h.is_empty()))
    }

    fn remote_argv_with(&self, env: Option<String>) -> Option<(String, Vec<String>)> {
        let host = match env {
            Some(h) => h,
            None if self.remote_off => return None,
            None => self.remote.clone()?,
        };
        let argv = self.remote_command.clone().unwrap_or_else(|| {
            vec![
                "ssh".into(),
                "-T".into(),
                // No prompt: a new host key or a password fails at once, with
                // ssh's reason, not after the hello wait. The window has no terminal.
                "-o".into(),
                "BatchMode=yes".into(),
                "-o".into(),
                "ServerAliveInterval=15".into(),
                "-o".into(),
                "ServerAliveCountMax=3".into(),
                host.clone(),
                "PATH=\"$HOME/.local/bin:$HOME/.cargo/bin:$PATH\" exec sb attach".into(),
            ]
        });
        Some((host, argv))
    }

    /// Turns remote mode off or on in the config file, for the next start. Keeps
    /// every other key and the comments. On needs a `remote` host.
    pub fn set_remote_off(path: &Path, off: bool) -> Result<Config, String> {
        let text = match std::fs::read_to_string(path) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(e) => return Err(format!("{}: {e}", path.display())),
        };
        let mut doc: toml_edit::Document = text
            .parse()
            .map_err(|e: toml_edit::TomlError| format!("{}: {}. Fix the file, then try again.", path.display(), e.message()))?;
        if off {
            doc["remote_off"] = toml_edit::value(true);
        } else {
            doc.remove("remote_off");
        }
        let text = doc.to_string();
        let config = Config::parse(&text).map_err(|e| format!("{}: {e}", path.display()))?;
        if !off && config.remote.is_none() {
            return Err(format!("{}: set remote = \"me@box\" first.", path.display()));
        }
        write_file(path, &text)?;
        Ok(config)
    }
}

/// The host of `SB_REMOTE`, when it is set and not empty.
pub fn sb_remote_env() -> Option<String> {
    std::env::var("SB_REMOTE").ok().filter(|h| !h.is_empty())
}

impl Config {

    pub fn load(path: &Path) -> Result<Config, String> {
        match std::fs::read_to_string(path) {
            Ok(text) => Config::parse(&text).map_err(|e| format!("{}: {e}", path.display())),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Config::default()),
            Err(e) => Err(format!("{}: {e}", path.display())),
        }
    }

    /// Writes the Settings fields into the config file, and keeps every other key
    /// and the comments. Returns the new config. A file that does not parse is not
    /// changed: the error names the problem.
    pub fn edit(path: &Path, set: &SettingsEdit) -> Result<Config, String> {
        let set = set.clean()?;
        let text = match std::fs::read_to_string(path) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(e) => return Err(format!("{}: {e}", path.display())),
        };
        let mut doc: toml_edit::Document = text
            .parse()
            .map_err(|e: toml_edit::TomlError| format!("{}: {}. Fix the file, then save again.", path.display(), e.message()))?;
        let list = |v: &[String]| toml_edit::value(v.iter().map(String::as_str).collect::<toml_edit::Array>());
        doc["scan"] = list(&set.scan);
        table_at(&mut doc, "review", path)?;
        doc["review"]["spec_clones"] = list(&set.spec_clones);
        doc["review"]["web_domains"] = list(&set.web_domains);
        doc["review"]["web_search"] = toml_edit::value(set.web_search);
        if let Some(sb) = &set.sandbox {
            table_at(&mut doc, "sandbox", path)?;
            doc["sandbox"]["mode"] = toml_edit::value(sb.mode.as_str());
            doc["sandbox"]["domains"] = list(&sb.domains);
            doc["sandbox"]["write"] = list(&sb.write);
            doc["sandbox"]["unsandboxed"] = list(&sb.unsandboxed);
        }
        let text = doc.to_string();
        // The app reads the file with the same rules at its next start.
        let config = Config::parse(&text).map_err(|e| format!("{}: {e}", path.display()))?;
        write_file(path, &text)?;
        Ok(config)
    }

    /// Adds a `[connections.<name>]` table, written with `toml_edit`, so a value
    /// with a quote or a backslash stays one TOML string. Keeps every other key
    /// and the comments. Returns false when the name is there already.
    pub fn add_connection(path: &Path, name: &str, conn: &ConnectionCfg) -> Result<bool, String> {
        let text = match std::fs::read_to_string(path) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(e) => return Err(format!("{}: {e}", path.display())),
        };
        let mut doc: toml_edit::Document = text
            .parse()
            .map_err(|e: toml_edit::TomlError| format!("{}: {}. Fix the file, then try again.", path.display(), e.message()))?;
        let fresh = !doc.contains_key("connections");
        table_at(&mut doc, "connections", path)?;
        let Some(conns) = doc["connections"].as_table_mut() else {
            return Err(format!("{}: connections is not a table.", path.display()));
        };
        if fresh {
            conns.set_implicit(true);
        }
        if conns.contains_key(name) {
            return Ok(false);
        }
        let mut t = toml_edit::Table::new();
        t["kind"] = toml_edit::value(conn.kind.as_str());
        for (k, v) in [("dir", &conn.dir), ("url", &conn.url), ("model", &conn.model), ("token", &conn.token)] {
            if let Some(v) = v {
                t[k] = toml_edit::value(v.as_str());
            }
        }
        conns.insert(name, toml_edit::Item::Table(t));
        let text = doc.to_string();
        Config::parse(&text).map_err(|e| format!("{}: {e}", path.display()))?;
        write_file(path, &text)?;
        Ok(true)
    }

    pub fn parse(text: &str) -> Result<Config, String> {
        let c: Config = toml::from_str(text).map_err(|e| e.message().to_owned())?;
        for (name, conn) in &c.connections {
            match conn.kind.as_str() {
                "claude" => {}
                "endpoint" if conn.url.is_some() => {}
                "endpoint" => return Err(format!("connection {name}: an endpoint needs url")),
                other => return Err(format!("connection {name}: unknown kind {other}")),
            }
        }
        if !SANDBOX_MODES.contains(&c.sandbox.mode.as_str()) {
            return Err(format!("sandbox: mode {} is not off, review or all", c.sandbox.mode));
        }
        Ok(c)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_text_gives_defaults() {
        assert_eq!(Config::parse("").unwrap(), Config::default());
    }

    #[test]
    fn full_config() {
        let c = Config::parse(
            r#"
            leader = "ctrl+a"
            idle_end_minutes = 30
            [connections.a]
            kind = "claude"
            dir = "~/.claude-a"
            [connections.local]
            kind = "endpoint"
            dir = "~/.claude-local"
            url = "http://127.0.0.1:8080"
            model = "qwen3-coder"
            token = "keyring:local"
            [review]
            spec_clones = ["~/specs"]
            web_domains = ["example.org"]
            web_search = true
            "#,
        )
        .unwrap();
        assert_eq!(c.leader, "ctrl+a");
        assert_eq!(c.connections.len(), 2);
        assert_eq!(c.review.spec_clones, vec!["~/specs"]);
        assert_eq!(c.review.web_domains, vec!["example.org"]);
        assert!(c.review.web_search);
        // With no `web_domains`, the default sites stay.
        let d = Config::parse("[review]\nspec_clones = []").unwrap();
        assert!(d.review.web_domains.contains(&"raw.githubusercontent.com".to_owned()));
    }

    #[test]
    fn edit_keeps_comments_and_other_keys() {
        let dir = std::env::temp_dir().join(format!("sb-config-edit-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.join("config.toml");
        // No file yet: the edit writes one.
        let set = SettingsEdit {
            scan: vec![" ~/code ".into(), "".into(), "~/code".into(), "~/notes".into()],
            spec_clones: vec![],
            web_domains: vec!["GitHub.com".into()],
            web_search: true,
            sandbox: None,
        };
        let c = Config::edit(&path, &set).unwrap();
        assert_eq!(c.scan, vec!["~/code", "~/notes"]);
        assert_eq!(c.review.web_domains, vec!["github.com"]);
        assert!(c.review.web_search);
        // A file with comments, another key and a review table.
        std::fs::write(&path, "# my config\nleader = \"ctrl+a\" # the key\nscan = [\"~/x\"]\n\n[review]\nprompt = \"p.md\"\n").unwrap();
        let c = Config::edit(&path, &SettingsEdit { scan: vec!["~/y".into()], ..set.clone() }).unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.contains("# my config") && text.contains("# the key"), "{text}");
        assert_eq!((c.leader.as_str(), c.scan.clone(), c.review.prompt.as_deref()), ("ctrl+a", vec!["~/y".to_owned()], Some("p.md")));
        assert_eq!(Config::load(&path).unwrap(), c);
        // A bad site, and a file that does not parse, change nothing.
        let bad = SettingsEdit { web_domains: vec!["https://x.org/a".into()], ..set.clone() };
        assert!(Config::edit(&path, &bad).unwrap_err().contains("not a host name"));
        std::fs::write(&path, "scan = [").unwrap();
        assert!(Config::edit(&path, &set).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "scan = [");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn sandbox_defaults_parse_and_edit() {
        let d = Config::default().sandbox;
        assert_eq!(d.mode, "review");
        assert!(d.covers(true) && !d.covers(false));
        assert!(d.domains.contains(&"*.githubusercontent.com".to_owned()));
        assert!(d.unsandboxed.contains(&"gh *".to_owned()));
        let c = Config::parse("[sandbox]\nmode = \"all\"\nwrite = [\"~/.kube\"]").unwrap();
        assert!(c.sandbox.covers(false));
        assert_eq!(c.sandbox.write, vec!["~/.kube"]);
        // Fields left out keep their defaults.
        assert_eq!(c.sandbox.domains, d.domains);
        assert!(!Config::parse("[sandbox]\nmode = \"off\"").unwrap().sandbox.covers(true));
        assert!(Config::parse("[sandbox]\nmode = \"some\"").unwrap_err().contains("mode"));

        let dir = std::env::temp_dir().join(format!("sb-config-sandbox-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("config.toml");
        std::fs::write(&path, "# top\n[sandbox]\nmode = \"off\" # mine\n").unwrap();
        let base = SettingsEdit { scan: vec!["~/c".into()], ..SettingsEdit::default() };
        // With no sandbox fields, the table stays as it is.
        assert_eq!(Config::edit(&path, &base).unwrap().sandbox.mode, "off");
        let sb = SandboxCfg {
            mode: "all".into(),
            domains: vec![" *.Example.org ".into(), "x.io".into(), "x.io".into()],
            write: vec!["~/out".into(), "/tmp/b".into()],
            unsandboxed: vec!["make deploy".into(), "".into()],
        };
        let c = Config::edit(&path, &SettingsEdit { sandbox: Some(sb.clone()), ..base.clone() }).unwrap();
        assert_eq!(c.sandbox.mode, "all");
        assert_eq!(c.sandbox.domains, vec!["*.example.org", "x.io"]);
        assert_eq!(c.sandbox.write, vec!["~/out", "/tmp/b"]);
        assert_eq!(c.sandbox.unsandboxed, vec!["make deploy"]);
        assert!(std::fs::read_to_string(&path).unwrap().contains("# top"));
        assert_eq!(Config::load(&path).unwrap(), c);
        // Bad fields change nothing.
        let bad = |s: SandboxCfg| Config::edit(&path, &SettingsEdit { sandbox: Some(s), ..base.clone() }).unwrap_err();
        assert!(bad(SandboxCfg { mode: "most".into(), ..sb.clone() }).contains("mode"));
        assert!(bad(SandboxCfg { domains: vec!["https://x.org".into()], ..sb.clone() }).contains("not a host name"));
        assert!(bad(SandboxCfg { domains: vec!["a.*.org".into()], ..sb.clone() }).contains("not a host name"));
        assert!(bad(SandboxCfg { write: vec!["out".into()], ..sb.clone() }).contains("full path"));
        assert_eq!(Config::load(&path).unwrap(), c);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn edit_takes_inline_tables_and_keeps_a_symlink_and_mode() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("sb-config-link-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("dots")).unwrap();
        let real = dir.join("dots/config.toml");
        std::fs::write(&real, "review = { prompt = \"p.md\" }\nsandbox = { mode = \"off\" }\n").unwrap();
        std::fs::set_permissions(&real, std::fs::Permissions::from_mode(0o600)).unwrap();
        let link = dir.join("config.toml");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let set = SettingsEdit {
            scan: vec!["~/c".into()],
            web_search: true,
            sandbox: Some(SandboxCfg { mode: "all".into(), ..SandboxCfg::default() }),
            ..SettingsEdit::default()
        };
        let c = Config::edit(&link, &set).unwrap();
        assert_eq!(c.review.prompt.as_deref(), Some("p.md"));
        assert!(c.review.web_search);
        assert_eq!(c.sandbox.mode, "all");
        assert!(std::fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
        assert_eq!(Config::load(&real).unwrap(), c);
        let mode = std::fs::metadata(&real).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
        // No temp file is left.
        assert_eq!(std::fs::read_dir(dir.join("dots")).unwrap().count(), 1);
        // A key that is not a table at all is still an error.
        std::fs::write(&real, "review = 3\n").unwrap();
        assert!(Config::edit(&link, &set).unwrap_err().contains("review is not a table"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn add_connection_writes_strings_as_toml() {
        let dir = std::env::temp_dir().join(format!("sb-config-conn-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.join("config.toml");
        let conn = ConnectionCfg {
            kind: "endpoint".into(),
            dir: Some("~/.claude-x".into()),
            url: Some("https://h/\"a\\b\nscan = 1".into()),
            model: Some("m\"1".into()),
            token: None,
        };
        assert!(Config::add_connection(&path, "x", &conn).unwrap());
        let c = Config::load(&path).unwrap();
        assert_eq!(c.connections["x"], conn);
        assert_eq!(c.scan, Config::default().scan);
        assert!(std::fs::read_to_string(&path).unwrap().contains("[connections.x]"));
        // A second add of the same name changes nothing.
        assert!(!Config::add_connection(&path, "x", &conn).unwrap());
        let other = ConnectionCfg { kind: "claude".into(), url: None, model: None, ..conn.clone() };
        assert!(Config::add_connection(&path, "y", &other).unwrap());
        assert_eq!(Config::load(&path).unwrap().connections.len(), 2);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn remote_off_runs_the_hub_here_and_keeps_the_host() {
        let dir = std::env::temp_dir().join(format!("sb-config-remote-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.join("config.toml");
        // No host: remote mode cannot go on.
        assert!(Config::set_remote_off(&path, false).is_err());
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(&path, "# my box\nremote = \"me@box\"\n").unwrap();
        let c = Config::load(&path).unwrap();
        let (host, argv) = c.remote_argv_with(None).unwrap();
        assert_eq!(host, "me@box");
        assert!(argv.contains(&"BatchMode=yes".to_owned()));
        let c = Config::set_remote_off(&path, true).unwrap();
        assert!(c.remote_off && c.remote_argv_with(None).is_none());
        // The server's link runs all the same; remote_off only picks the machine shown.
        if sb_remote_env().is_none() {
            assert_eq!(c.server_argv().unwrap().0, "me@box");
        }
        assert_eq!(Config::load(&path).unwrap(), c);
        // SB_REMOTE wins.
        assert_eq!(c.remote_argv_with(Some("other".into())).unwrap().0, "other");
        let c = Config::set_remote_off(&path, false).unwrap();
        assert!(!c.remote_off && c.remote_argv_with(None).is_some());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "# my box\nremote = \"me@box\"\n");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn unknown_key_names_the_key() {
        let e = Config::parse("leadr = 'x'").unwrap_err();
        assert!(e.contains("leadr"), "{e}");
    }

    #[test]
    fn endpoint_needs_url() {
        let e = Config::parse("[connections.x]\nkind='endpoint'\ndir='/x'").unwrap_err();
        assert!(e.contains("url"), "{e}");
    }

    #[test]
    fn missing_file_is_default() {
        assert_eq!(
            Config::load(Path::new("/nonexistent/sb.toml")).unwrap(),
            Config::default()
        );
    }
}

// ---------- Today jobs from the window (SPEC 39.13.4) ----------

/// The Add a job form. `old_name`: the job it edits, when it is an edit.
#[derive(serde::Deserialize, serde::Serialize, Debug, Clone, PartialEq, Default)]
#[serde(default)]
pub struct JobForm {
    pub name: String,
    pub old_name: Option<String>,
    pub repos: Vec<String>,
    pub read: Vec<String>,
    pub scope: String,
    pub kind: String,
    pub severity: Vec<String>,
    pub tag_labels: Vec<String>,
    pub hide_labels: Vec<String>,
    pub reply_days: u64,
}

/// True for `owner/name` with GitHub's characters.
pub fn repo_name_ok(r: &str) -> bool {
    let ok = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    matches!(r.split_once('/'), Some((o, n)) if ok(o) && ok(n) && !n.contains('/'))
}

impl JobForm {
    fn clean(&self) -> Result<JobForm, String> {
        let mut f = self.clone();
        f.name = f.name.trim().to_owned();
        if f.name.is_empty() {
            return Err("Give the job a name.".into());
        }
        if f.name.eq_ignore_ascii_case(crate::today::EVERYTHING) {
            return Err(format!("\"{}\" is the tab of every repo. Pick another name.", crate::today::EVERYTHING));
        }
        let trim = |v: &[String]| -> Vec<String> {
            let mut out: Vec<String> = vec![];
            for x in v.iter().map(|x| x.trim()).filter(|x| !x.is_empty()) {
                if !out.iter().any(|o| o.eq_ignore_ascii_case(x)) {
                    out.push(x.to_owned());
                }
            }
            out
        };
        f.repos = trim(&f.repos);
        if f.repos.is_empty() {
            return Err("Add a repo, as owner/name.".into());
        }
        if let Some(bad) = f.repos.iter().find(|r| !repo_name_ok(r)) {
            return Err(format!("{bad} is not owner/name."));
        }
        f.read = trim(&f.read).into_iter().filter(|r| r == "prs" || r == "issues").collect();
        if f.read.is_empty() {
            return Err("Read PRs, issues or both.".into());
        }
        if f.scope != "all" {
            f.scope = "mine".into();
        }
        if f.kind != "reports" {
            f.kind = "code".into();
        }
        f.severity = trim(&f.severity);
        f.tag_labels = trim(&f.tag_labels);
        f.hide_labels = trim(&f.hide_labels);
        if f.reply_days == 0 {
            f.reply_days = 2;
        }
        Ok(f)
    }

    /// The form of a job in the config, for Edit job.
    pub fn of(cfg: &crate::today::TodayCfg, name: &str) -> Option<JobForm> {
        let j = cfg.jobs.get(name)?;
        let r = j.repos.first().map(|r| cfg.rules(r)).unwrap_or_default();
        Some(JobForm {
            name: name.to_owned(),
            old_name: Some(name.to_owned()),
            repos: j.repos.clone(),
            read: if j.read.is_empty() { vec!["prs".into()] } else { j.read.clone() },
            scope: if j.all() { "all".into() } else { "mine".into() },
            kind: r.kind,
            severity: r.severity,
            tag_labels: r.tag_labels,
            hide_labels: r.hide_labels,
            reply_days: r.reply_days,
        })
    }
}

fn read_doc(path: &Path) -> Result<toml_edit::Document, String> {
    let text = match std::fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(format!("{}: {e}", path.display())),
    };
    text.parse().map_err(|e: toml_edit::TomlError| format!("{}: {}. Fix the file, then save again.", path.display(), e.message()))
}

/// `doc[a][b]…` as a table, made when missing. A table only of other tables is
/// implicit, so the file gets no empty `[today.jobs]` header.
fn sub_table<'a>(t: &'a mut toml_edit::Table, key: &str, implicit: bool, path: &Path) -> Result<&'a mut toml_edit::Table, String> {
    if !t.contains_key(key) {
        let mut n = toml_edit::Table::new();
        n.set_implicit(implicit);
        t.insert(key, toml_edit::Item::Table(n));
    }
    let item = t.get_mut(key).expect("just added");
    if let Some(inline) = item.as_inline_table().cloned() {
        *item = toml_edit::Item::Table(inline.into_table());
    }
    item.as_table_mut().ok_or_else(|| format!("{}: {key} is not a table.", path.display()))
}

fn save_doc(path: &Path, doc: &toml_edit::Document) -> Result<Config, String> {
    let text = doc.to_string();
    let config = Config::parse(&text).map_err(|e| format!("{}: {e}", path.display()))?;
    write_file(path, &text)?;
    Ok(config)
}

impl Config {
    /// Writes a Today job, and the rules of its repos when they are bug reports.
    /// Keeps every other key and the comments. An edit that renames the job
    /// takes out the old one.
    pub fn today_job_save(path: &Path, form: &JobForm) -> Result<Config, String> {
        let f = form.clean()?;
        let mut doc = read_doc(path)?;
        let root = doc.as_table_mut();
        let today = sub_table(root, "today", false, path)?;
        {
            let jobs = sub_table(today, "jobs", true, path)?;
            if let Some(old) = f.old_name.as_deref().filter(|o| *o != f.name) {
                jobs.remove(old);
            }
            let job = sub_table(jobs, &f.name, false, path)?;
            job["repos"] = toml_edit::value(f.repos.iter().map(String::as_str).collect::<toml_edit::Array>());
            job["read"] = toml_edit::value(f.read.iter().map(String::as_str).collect::<toml_edit::Array>());
            job["scope"] = toml_edit::value(f.scope.as_str());
        }
        let repos = sub_table(today, "repos", true, path)?;
        for r in &f.repos {
            if f.kind == "code" && !repos.contains_key(r) {
                continue;
            }
            let t = sub_table(repos, r, false, path)?;
            t["kind"] = toml_edit::value(f.kind.as_str());
            if f.kind == "reports" {
                let list = |v: &[String]| toml_edit::value(v.iter().map(String::as_str).collect::<toml_edit::Array>());
                t["severity"] = list(&f.severity);
                t["tag_labels"] = list(&f.tag_labels);
                t["hide_labels"] = list(&f.hide_labels);
                t["reply_days"] = toml_edit::value(f.reply_days as i64);
            }
        }
        save_doc(path, &doc)
    }

    /// Takes a Today job out of the config. The rules of its repos stay: another
    /// job can use them.
    pub fn today_job_remove(path: &Path, name: &str) -> Result<Config, String> {
        let mut doc = read_doc(path)?;
        let gone = doc
            .get_mut("today")
            .and_then(|t| t.get_mut("jobs"))
            .and_then(|j| j.as_table_like_mut())
            .and_then(|j| j.remove(name))
            .is_some();
        if !gone {
            return Err(format!("No job \"{name}\" in the config."));
        }
        save_doc(path, &doc)
    }
}

#[cfg(test)]
mod job_tests {
    use super::*;

    #[test]
    fn a_job_saves_with_its_repo_rules_and_keeps_the_file() {
        let dir = std::env::temp_dir().join(format!("sb-jobcfg-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("config.toml");
        std::fs::write(&path, "# mine\nleader = \"ctrl+b\"\n\n[today]\nuser = \"me\" # me\n\n[today.repos.\"sigp/lighthouse\"]\nstale_days = 9\n").unwrap();
        let form = JobForm {
            name: "Bug bounty".into(),
            repos: vec![" ethereum-bounty/lighthouse ".into()],
            read: vec!["issues".into(), "prs".into(), "x".into()],
            scope: "all".into(),
            kind: "reports".into(),
            severity: vec!["High".into(), "Low".into()],
            hide_labels: vec!["wontfix".into()],
            reply_days: 3,
            ..Default::default()
        };
        let c = Config::today_job_save(&path, &form).unwrap();
        let j = &c.today.jobs["Bug bounty"];
        assert_eq!((j.repos.clone(), j.read.clone(), j.all()), (vec!["ethereum-bounty/lighthouse".to_owned()], vec!["issues".to_owned(), "prs".to_owned()], true));
        let r = c.today.rules("ethereum-bounty/lighthouse");
        assert_eq!((r.kind.as_str(), r.severity.len(), r.reply_days), ("reports", 2, 3));
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.starts_with("# mine\n") && text.contains("user = \"me\" # me") && text.contains("stale_days = 9"), "{text}");
        assert!(!text.contains("[today.jobs]\n"), "no empty header: {text}");
        // Edit with a new name: the old job goes.
        let mut edit = JobForm::of(&c.today, "Bug bounty").unwrap();
        edit.name = "Bounty".into();
        let c = Config::today_job_save(&path, &edit).unwrap();
        assert!(c.today.jobs.contains_key("Bounty") && !c.today.jobs.contains_key("Bug bounty"));
        // Remove keeps the repo's rules.
        let c = Config::today_job_remove(&path, "Bounty").unwrap();
        assert!(c.today.jobs.is_empty());
        assert_eq!(c.today.rules("ethereum-bounty/lighthouse").kind, "reports");
        assert!(Config::today_job_remove(&path, "Bounty").is_err());
        // Bad forms.
        for (f, why) in [
            (JobForm { name: "Everything".into(), repos: vec!["a/b".into()], read: vec!["prs".into()], ..Default::default() }, "Pick another name"),
            (JobForm { name: "x".into(), repos: vec!["nope".into()], read: vec!["prs".into()], ..Default::default() }, "not owner/name"),
            (JobForm { name: "x".into(), repos: vec!["a/b".into()], ..Default::default() }, "Read PRs"),
        ] {
            assert!(Config::today_job_save(&path, &f).unwrap_err().contains(why));
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
