//! Plugins (SPEC 43): programs that Switchboard shows and steers from its own page. The
//! first one is Gnomish Relay, the desktop app that brings agents into World of Warcraft.
//! The hub runs `gnomish-relay` with fixed words and reads its JSON. It never runs a shell.

use crate::hub::Hub;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::process::Command;

type Res<T> = Result<T, String>;

/// Every call reads small files, so a slow one is a stuck one.
const WAIT_SECS: u64 = 10;
/// Tests and unusual installs name another program.
const PROGRAM_VAR: &str = "SB_GNOMISH_RELAY";
const LEVELS: [&str; 4] = ["ask", "auto-edit", "full-auto", "chat"];

fn program() -> PathBuf {
    std::env::var_os(PROGRAM_VAR).map_or_else(|| PathBuf::from("gnomish-relay"), PathBuf::from)
}

/// The ids of requests and rules are short and plain, so no word reads as a flag.
fn check_id(id: &str) -> Res<()> {
    let plain = id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if id.is_empty() || id.len() > 64 || !plain || id.starts_with('-') {
        return Err(format!("{id} is not an id of Gnomish Relay."));
    }
    Ok(())
}

fn check_folder(folder: &str) -> Res<()> {
    if folder.trim().is_empty() || folder.starts_with('-') || folder.contains('\0') {
        return Err("Pick a folder.".into());
    }
    Ok(())
}

fn check_level(level: &str) -> Res<()> {
    if LEVELS.contains(&level) {
        return Ok(());
    }
    Err(format!("{level} is not a level. Use ask, auto-edit, full-auto, or chat."))
}

/// What a missing program looks like to the page.
fn not_installed() -> Value {
    json!({ "installed": false })
}

enum Ran {
    Missing,
    Out(String),
}

fn run(program: &PathBuf, words: &[&str]) -> Res<Ran> {
    let mut cmd = Command::new(program);
    cmd.args(words);
    let out = match crate::base::output_within(cmd, WAIT_SECS) {
        Ok(out) => out,
        Err(e) if e.contains("No such file") || e.contains("not found") => return Ok(Ran::Missing),
        Err(e) => return Err(format!("Gnomish Relay didn't answer: {e}")),
    };
    let text = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    if !out.status.success() {
        let why = String::from_utf8_lossy(&out.stderr).trim().to_owned();
        let why = why.strip_prefix("Error: ").unwrap_or(&why).to_owned();
        return Err(if why.is_empty() { text } else { why });
    }
    Ok(Ran::Out(text))
}

/// The state of the desktop app as its `plugin state` prints it, with `installed`.
pub fn relay_state_of(program: &PathBuf) -> Res<Value> {
    let Ran::Out(text) = run(program, &["plugin", "state"])? else {
        return Ok(not_installed());
    };
    let mut state: Value = serde_json::from_str(&text)
        .map_err(|_| "Gnomish Relay is too old for this page. Run gnomish-relay update.".to_owned())?;
    if let Some(obj) = state.as_object_mut() {
        obj.insert("installed".into(), json!(true));
    }
    Ok(state)
}

/// Runs one change and gives the line that the desktop app printed.
fn change(program: &PathBuf, words: &[&str]) -> Res<Value> {
    match run(program, words)? {
        Ran::Missing => Err("Gnomish Relay isn't installed on this computer.".into()),
        Ran::Out(text) => Ok(json!({ "said": text })),
    }
}

pub fn relay_answer_with(program: &PathBuf, id: &str, approve: bool) -> Res<Value> {
    check_id(id)?;
    let word = if approve { "approve" } else { "deny" };
    change(program, &[word, id])
}

pub fn relay_folder_with(program: &PathBuf, folder: &str, level: &str) -> Res<Value> {
    check_folder(folder)?;
    check_level(level)?;
    let folder = crate::expand(folder);
    let folder = folder.to_string_lossy();
    change(program, &["plugin", "folder", &folder, level])
}

pub fn relay_rule_remove_with(program: &PathBuf, id: &str) -> Res<Value> {
    check_id(id)?;
    change(program, &["rules", "remove", id])
}

impl Hub {
    pub fn relay_state(&self) -> Res<Value> {
        relay_state_of(&program())
    }

    /// An Approve here is an Approve on the desktop: Switchboard is the user's desktop.
    pub fn relay_answer(&self, id: &str, approve: bool) -> Res<Value> {
        relay_answer_with(&program(), id, approve)
    }

    pub fn relay_folder(&self, folder: &str, level: &str) -> Res<Value> {
        relay_folder_with(&program(), folder, level)
    }

    pub fn relay_rule_remove(&self, id: &str) -> Res<Value> {
        relay_rule_remove_with(&program(), id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    /// A stand-in for `gnomish-relay` that prints its words, or `state` for `plugin state`.
    fn fake(name: &str, state: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("sb-relay-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("gnomish-relay");
        let script = format!(
            "#!/bin/sh\nif [ \"$1 $2\" = \"plugin state\" ]; then printf '%s' '{state}'; exit 0; fi\n\
             if [ \"$1\" = deny ]; then echo 'Error: no request has the id' \"$2\" >&2; exit 1; fi\n\
             echo \"ran: $*\"\n"
        );
        std::fs::write(&path, script).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    #[test]
    fn the_state_is_the_json_of_the_desktop_app_marked_installed() {
        let program = fake("state", r#"{"version":"0.7.0","chats":[]}"#);

        let state = relay_state_of(&program).unwrap();

        assert_eq!(state["installed"], true);
        assert_eq!(state["version"], "0.7.0");
    }

    #[test]
    fn a_missing_program_is_not_installed_and_old_output_says_to_update() {
        let missing = PathBuf::from("/nonexistent/gnomish-relay");
        assert_eq!(relay_state_of(&missing).unwrap(), not_installed());

        let old = fake("old", "Usage: gnomish-relay <command>");
        assert!(relay_state_of(&old).unwrap_err().contains("gnomish-relay update"));
    }

    #[test]
    fn an_answer_runs_approve_or_deny_and_an_error_keeps_its_reason() {
        let program = fake("answer", "{}");

        let approved = relay_answer_with(&program, "a1b2", true).unwrap();
        let denied = relay_answer_with(&program, "zz99", false).unwrap_err();

        assert_eq!(approved["said"], "ran: approve a1b2");
        assert_eq!(denied, "no request has the id zz99");
    }

    #[test]
    fn a_folder_level_passes_the_folder_as_one_word() {
        let program = fake("folder", "{}");

        let set = relay_folder_with(&program, "/code/my app", "full-auto").unwrap();

        assert_eq!(set["said"], "ran: plugin folder /code/my app full-auto");
    }

    #[test]
    fn ids_levels_and_folders_that_read_as_flags_are_refused_before_any_run() {
        let program = PathBuf::from("/nonexistent/gnomish-relay");

        assert!(relay_answer_with(&program, "--help", true).is_err());
        assert!(relay_answer_with(&program, "a b", true).is_err());
        assert!(relay_rule_remove_with(&program, "").is_err());
        assert!(relay_folder_with(&program, "-x", "ask").is_err());
        assert!(relay_folder_with(&program, "/code", "yolo").is_err());
    }
}
