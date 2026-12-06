//! A side-by-side test of the system prompt of the review runs (`review.lean_prompt`):
//! one hub of its own opens real PRs and writes their guides, with Claude Code's
//! default prompt or with the short one. It costs tokens, so it is ignored. Run
//! one arm per hub, side by side:
//!   SB_AB_ARM=default SB_AB_CLONE=<a clone> SB_AB_OUT=<dir> SB_AB_PRS=<url,url> \
//!     cargo test -p sb --test prompt_ab -- --ignored --nocapture
//! It writes `<arm>-usage.jsonl` (one line per `claude -p` run) and `<arm>-<n>.json`
//! (the status, time, coverage and guide of each PR) to `SB_AB_OUT`.

use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};
use switchboard_core::hub::{Hub, Sink};

struct Quiet;
impl Sink for Quiet {
    fn emit(&self, _: &str, _: Value) {}
    fn output(&self, _: &str, _: &[u8]) {}
}

#[test]
#[ignore]
fn prompt_ab_arm() {
    let var = |k: &str| std::env::var(k).unwrap_or_else(|_| panic!("set {k}"));
    let arm = var("SB_AB_ARM");
    assert!(arm == "default" || arm == "lean", "SB_AB_ARM is default or lean");
    let clone = PathBuf::from(var("SB_AB_CLONE"));
    let out = PathBuf::from(var("SB_AB_OUT"));
    let prs: Vec<String> = var("SB_AB_PRS").split(',').map(|s| s.trim().to_owned()).filter(|s| !s.is_empty()).collect();
    std::fs::create_dir_all(&out).unwrap();
    let root = out.join(format!("home-{arm}"));
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(
        root.join("config.toml"),
        format!("scan = [\"{}\"]\n\n[review]\nlean_prompt = {}\n", clone.parent().unwrap().display(), arm == "lean"),
    )
    .unwrap();
    std::env::set_var("SB_HOME", &root);
    std::env::set_var("SB_TMUX_SOCKET", format!("sb-ab-{arm}-{}", std::process::id()));
    std::env::set_var("SB_CLAUDE_USAGE", out.join(format!("{arm}-usage.jsonl")));
    // A run inside a Switchboard pane has the app's socket here: use our own.
    std::env::remove_var("SB_SOCK");
    let hub = Hub::start(switchboard_core::paths::Paths::from_env(), PathBuf::from(env!("CARGO_BIN_EXE_sb")), Arc::new(Quiet)).unwrap();

    let t0 = Instant::now();
    let ids: Vec<(String, String)> = prs.iter().map(|u| (u.clone(), hub.review_open(u, None).unwrap())).collect();
    let mut done: Vec<Option<(Value, Duration)>> = vec![None; ids.len()];
    while done.iter().any(Option::is_none) && t0.elapsed() < Duration::from_secs(40 * 60) {
        for (k, (_, id)) in ids.iter().enumerate() {
            if done[k].is_some() {
                continue;
            }
            let v = hub.review_view(id).unwrap();
            if v.status == "ready" || v.status == "error" {
                let row = json!({
                    "arm": arm, "url": ids[k].0, "status": v.status, "error": v.error,
                    "secs": t0.elapsed().as_secs(),
                    "coverage": v.coverage.as_ref().map(|c| json!({ "accepted": c.accepted, "missed_lines": c.missed_lines, "changed_lines": c.changed_lines, "files": c.files })),
                    "guide": v.guide,
                });
                println!("{arm} {} {} after {}s", ids[k].0, v.status, t0.elapsed().as_secs());
                done[k] = Some((row, t0.elapsed()));
            }
        }
        std::thread::sleep(Duration::from_secs(3));
    }
    for (k, d) in done.into_iter().enumerate() {
        let row = d.map(|(r, _)| r).unwrap_or_else(|| json!({ "arm": arm, "url": ids[k].0, "status": "timeout" }));
        std::fs::write(out.join(format!("{arm}-{k}.json")), serde_json::to_string_pretty(&row).unwrap()).unwrap();
    }
    // Tests own their tmux server; the app never kills one.
    switchboard_core::tmux::kill_server(&std::env::var("SB_TMUX_SOCKET").unwrap());
}
