//! The watch list (SPEC 39.15) on a real hub with a fake GitHub: add a PR by its
//! link or short name, its card, a refresh that loads it again, and Unwatch.
//! Nothing here reaches GitHub.

use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use switchboard_core::gh::{Fate, Gh, PrPending};
use switchboard_core::hub::{Hub, Sink};
use switchboard_core::post::Inline;
use switchboard_core::review::PrInfo;

struct Quiet;

impl Sink for Quiet {
    fn emit(&self, _event: &str, _payload: Value) {}
    fn output(&self, _pane: &str, _data: &[u8]) {}
}

type Res<T> = Result<T, String>;

fn iso(days_ago: u64) -> String {
    let t = switchboard_core::now() - days_ago * 86400;
    let d = switchboard_core::hub_today::ymd(t);
    let s = t % 86400;
    format!("{d}T{:02}:{:02}:{:02}Z", s / 3600, s % 3600 / 60, s % 60)
}

#[derive(Default)]
struct Fake {
    loads: Mutex<Vec<u64>>,
}

fn pr(n: u64, author: &str, state: &str) -> Value {
    json!({ "number": n, "title": format!("PR {n}"), "url": format!("https://github.com/sigp/lighthouse/pull/{n}"), "isDraft": false, "state": state,
        "createdAt": iso(3), "updatedAt": iso(1), "author": { "login": author }, "repository": { "nameWithOwner": "sigp/lighthouse" },
        "labels": { "nodes": [] }, "additions": 5, "deletions": 1, "mergeable": "MERGEABLE", "baseRefName": "unstable",
        "reviewRequests": { "nodes": [ { "requestedReviewer": { "login": "me" } } ] }, "timelineItems": { "nodes": [] }, "latestReviews": { "nodes": [] },
        "commits": { "nodes": [] }, "comments": { "nodes": [] }, "reviewThreads": { "nodes": [] }, "files": { "nodes": [] } })
}

impl Gh for Fake {
    fn graphql(&self, query: &str, vars: Value) -> Res<Option<Value>> {
        if query.contains("pullRequest(number") {
            let n = vars["num"].as_u64().unwrap();
            self.loads.lock().unwrap().push(n);
            let merged = self.loads.lock().unwrap().iter().filter(|x| **x == n).count() > 1;
            let node = match n {
                10 => pr(10, "bob", if merged { "MERGED" } else { "OPEN" }),
                _ => Value::Null,
            };
            return Ok(Some(json!({ "repository": { "pullRequest": node } })));
        }
        Ok(Some(json!({ "search": { "nodes": [] } })))
    }
    fn view(&self, _url: &str) -> Res<PrInfo> {
        Err("no".into())
    }
    fn pr_diff(&self, _repo: &str, _number: u64) -> Res<String> {
        Err("no".into())
    }
    fn diff_at(&self, _repo: &str, _url: &str, _base: &str, _head: &str) -> Res<String> {
        Err("no".into())
    }
    fn login(&self) -> Res<String> {
        Ok("me".into())
    }
    fn reviews(&self, _repo: &str, _number: u64) -> Res<Value> {
        Err("no".into())
    }
    fn review_comments(&self, _repo: &str, _number: u64, _review: u64) -> Res<Value> {
        Err("no".into())
    }
    fn submit_rest(&self, _repo: &str, _number: u64, _payload: &Value) -> Res<String> {
        Err("no".into())
    }
    fn pending(&self, _repo: &str, _number: u64) -> Res<PrPending> {
        Err("no".into())
    }
    fn fate(&self, _review: &str) -> Res<Fate> {
        Err("no".into())
    }
    fn create_pending(&self, _pr_id: &str, _commit: &str) -> Res<String> {
        Err("no".into())
    }
    fn add_comment(&self, _review: &str, _c: &Inline) -> Res<String> {
        Err("no".into())
    }
    fn edit_comment(&self, _comment: &str, _body: &str) -> Res<()> {
        Err("no".into())
    }
    fn delete_comment(&self, _comment: &str) -> Res<()> {
        Err("no".into())
    }
    fn delete_review(&self, _review: &str) -> Res<()> {
        Err("no".into())
    }
    fn submit(&self, _review: &str, _event: &str, _body: &str) -> Res<String> {
        Err("no".into())
    }
}

fn wait_for(what: &str, f: impl Fn() -> bool) {
    let end = Instant::now() + Duration::from_secs(15);
    while Instant::now() < end {
        if f() {
            return;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    panic!("timed out: {what}");
}

#[test]
fn a_watched_pr_has_a_card_until_you_unwatch_it() {
    let root = std::env::temp_dir().join(format!("sb-today-watch-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("config.toml"), "[today]\nuser = \"me\"\n").unwrap();
    std::env::set_var("SB_HOME", &root);
    std::env::set_var("SB_TMUX_SOCKET", format!("sb-test-today-watch-{}", std::process::id()));
    std::env::remove_var("SB_SOCK");
    struct Kill(String, PathBuf);
    impl Drop for Kill {
        fn drop(&mut self) {
            switchboard_core::tmux::kill_server(&self.0);
            let _ = std::fs::remove_dir_all(&self.1);
        }
    }
    let _kill = Kill(std::env::var("SB_TMUX_SOCKET").unwrap(), root.clone());
    let hub = Hub::start(switchboard_core::paths::Paths::from_env(), PathBuf::from(env!("CARGO_BIN_EXE_sb")), Arc::new(Quiet)).unwrap();
    let fake = Arc::new(Fake::default());
    hub.debug_set_gh(fake.clone());
    hub.today(None).unwrap();
    wait_for("the first refresh", || hub.today(None).unwrap()["refreshing"] == false && hub.today(None).unwrap()["loaded"] == true);

    assert!(hub.today_watch("no", true).unwrap_err().contains("owner/repo#123"));
    assert!(hub.today_watch("sigp/lighthouse#11", true).unwrap_err().contains("not a PR you can read"));
    let list = hub.today_watch("https://github.com/sigp/lighthouse/pull/10", true).unwrap();
    assert_eq!(list.as_array().unwrap().len(), 1);
    hub.today_watch("sigp/lighthouse#10", true).unwrap();
    assert_eq!(hub.today_watch_list().len(), 1, "a second add keeps one row");
    let w = hub.today_watching().unwrap();
    let c = &w["cards"][0];
    assert_eq!((c["number"].as_u64(), c["group"].as_str(), c["mine"].as_bool()), (Some(10), Some("fix"), Some(false)), "{w}");
    assert!(c["todo"][0].as_str().unwrap().contains("Review asked of you"));
    assert!(w["missing"].as_array().unwrap().is_empty());

    // A refresh loads it again: now merged, so it is finished.
    hub.today_refresh_now().unwrap();
    wait_for("the refresh", || hub.today_watching().unwrap()["cards"][0]["group"] == "done");

    hub.today_watch("sigp/lighthouse#10", false).unwrap();
    assert!(hub.today_watching().unwrap()["cards"].as_array().unwrap().is_empty());
    assert!(hub.today_watch_list().is_empty());
}
