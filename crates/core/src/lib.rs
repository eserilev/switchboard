//! Switchboard core: everything below the window.
#![recursion_limit = "256"]

pub mod cleanup;
pub mod clip;
pub mod base;
pub mod chat;
pub mod config;
pub mod connections;
pub mod control;
pub mod coverage;
pub mod diagram;
pub mod diff;
pub mod dispatch;
pub mod devices;
pub mod events;
pub mod gh;
pub mod goal_chat;
pub mod goals;
pub mod handover;
pub mod hooks;
pub mod hub;
pub mod hub_handover;
pub mod hub_lens;
pub mod hub_mail;
pub mod hub_goals;
pub mod hub_kurtosis;
pub mod hub_plugins;
pub mod hub_review;
pub mod hub_show;
pub mod hub_sync;
pub mod hub_tasks;
pub mod hub_today;
pub mod hub_writing;
pub mod hub_writing_sync;
pub mod kurtosis;
pub mod lamp;
pub mod lens;
pub mod mail;
pub mod memory;
pub mod mentions;
pub mod nvim;
pub mod open_prs;
pub mod transcript;
pub mod pairing;
pub mod paths;
pub mod phone;
pub mod post;
pub mod proto;
pub mod remote;
pub mod repo_context;
pub mod repos;
pub mod pr_work;
pub mod review;
pub mod review_git;
pub mod sandbox;
pub mod screens;
pub mod store;
pub mod take;
pub mod tasks;
pub mod tmux;
pub mod today;
pub mod today_issues;
pub mod today_notes;
pub mod today_sweep;
pub mod voice;
pub mod writing;
pub mod writing_kinds;
pub mod writing_sync;

/// Seconds since the Unix epoch.
pub fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Replaces a leading `~` with the home folder.
pub fn expand(path: &str) -> std::path::PathBuf {
    match path.strip_prefix('~') {
        Some(rest) => paths::home_dir().join(rest.trim_start_matches('/')),
        None => path.into(),
    }
}
