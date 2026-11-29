//! Check what is already done (SPEC 39.14) on a real hub with a fake GitHub: a
//! closed issue leaves the list as Done with its reason, an open one with no
//! evidence stays and asks no Claude run, and a task whose PR merged is done.
//! Nothing here reaches GitHub or Claude.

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

fn issue(n: u64, labels: &[&str], assignee: Option<&str>, comments: Value) -> Value {
    json!({
        "number": n, "title": format!("Report {n}"), "url": format!("https://github.com/eb/lh/issues/{n}"),
        "createdAt": iso(5), "updatedAt": iso(1), "author": { "login": "rep" }, "authorAssociation": "NONE",
        "repository": { "nameWithOwner": "eb/lh" },
        "labels": { "nodes": labels.iter().map(|l| json!({ "name": l })).collect::<Vec<_>>() },
        "assignees": { "nodes": assignee.map(|a| vec![json!({ "login": a })]).unwrap_or_default() },
        "comments": comments, "timelineItems": { "nodes": [] }
    })
}

#[derive(Default)]
struct Fake {
    asked: Mutex<Vec<u64>>,
}

impl Gh for Fake {
    fn graphql(&self, query: &str, vars: Value) -> Res<Option<Value>> {
        if query.contains("issueOrPullRequest") {
            let n = vars["num"].as_u64().unwrap();
            self.asked.lock().unwrap().push(n);
            let pr = |num: u64| json!({ "number": num, "title": "Fix it", "state": "MERGED", "mergedAt": iso(1), "author": { "login": "ann" }, "repository": { "nameWithOwner": "eb/lh" } });
            let node = match n {
                1 => json!({ "__typename": "Issue", "state": "CLOSED", "stateReason": "COMPLETED", "title": "Report 1", "comments": { "nodes": [] },
                    "timelineItems": { "nodes": [ { "__typename": "CrossReferencedEvent", "willCloseTarget": true, "source": pr(7) } ] } }),
                9 => json!({ "__typename": "PullRequest", "state": "MERGED", "title": "Task PR", "comments": { "nodes": [] } }),
                _ => json!({ "__typename": "Issue", "state": "OPEN", "stateReason": null, "title": "Report 2", "comments": { "nodes": [] }, "timelineItems": { "nodes": [] } }),
            };
            return Ok(Some(json!({ "repository": { "issueOrPullRequest": node } })));
        }
        let q = vars["q"].as_str().unwrap_or("").to_owned();
        let nodes = if q.starts_with("is:issue is:open archived:false involves:me") {
            vec![issue(1, &[], Some("me"), json!({ "nodes": [] })), issue(2, &[], Some("me"), json!({ "nodes": [] }))]
        } else {
            vec![]
        };
        Ok(Some(json!({ "search": { "nodes": nodes } })))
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
fn check_what_is_done_marks_closed_rows_and_finished_tasks() {
    let root = std::env::temp_dir().join(format!("sb-today-sweep-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("config.toml"), "[today]\nuser = \"me\"\n[today.jobs.Reports]\nrepos = [\"eb/lh\"]\nread = [\"issues\"]\n").unwrap();
    std::env::set_var("SB_HOME", &root);
    std::env::set_var("SB_TMUX_SOCKET", format!("sb-test-today-sweep-{}", std::process::id()));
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
    let task = |title: &str, link: &str| {
        let t: switchboard_core::tasks::NewTask = serde_json::from_value(json!({ "title": title, "notes": "Start here.", "links": [link] })).unwrap();
        hub.task_add(t).unwrap().id
    };
    let merged = task("Ship the fix", "https://github.com/eb/lh/pull/9");
    let open = task("Answer the report", "https://github.com/eb/lh/issues/2");

    // The refresh runs the check on its own after it.
    hub.today(Some("Reports")).unwrap();
    wait_for("the refresh and the check", || {
        let v = hub.today(Some("Reports")).unwrap();
        v["loaded"] == true && v["refreshing"] == false && v["sweeping"] == false && v["sweep_note"].is_string()
    });
    let v = hub.today(Some("Reports")).unwrap();
    let shown: Vec<u64> = v["sections"].as_array().unwrap().iter().flat_map(|s| s["items"].as_array().unwrap().iter().map(|i| i["number"].as_u64().unwrap())).collect();
    assert_eq!(shown, [2], "the closed report left the list: {v}");
    assert_eq!(v["done"].as_array().unwrap().iter().map(|i| i["number"].as_u64().unwrap()).collect::<Vec<_>>(), [1]);
    assert_eq!(v["done_why"]["eb/lh#1"], "Claude: Closed: #7 fixed it.");
    assert_eq!(v["sweep_note"], "Found 1 row was done and 1 task is done. See Done.", "{}", v["sweep_note"]);
    let tasks = hub.tasks().unwrap().tasks;
    let t = tasks.iter().find(|t| t.id == merged).unwrap();
    assert_eq!(t.status, "done");
    assert!(t.notes.starts_with("Start here.") && t.notes.ends_with("Done by Switchboard: #9 merged."), "{}", t.notes);
    assert_ne!(tasks.iter().find(|t| t.id == open).unwrap().status, "done", "an open issue keeps its task open");

    // The button reads every row again; your own Undo takes Claude's reason away.
    let before = fake.asked.lock().unwrap().len();
    hub.today_sweep_now().unwrap();
    wait_for("the second check", || hub.today(Some("Reports")).unwrap()["sweeping"] == false && fake.asked.lock().unwrap().len() > before);
    hub.today_done("eb/lh", 1, false, false).unwrap();
    assert!(hub.today(Some("Reports")).unwrap()["done_why"].get("eb/lh#1").is_none());
}
