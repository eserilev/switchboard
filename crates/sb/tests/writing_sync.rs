//! Writing on two machines (SPEC 45.7), end to end: a "server" hub and a "Mac" hub,
//! linked by `sb msg watch` through a script in place of ssh. The test sets
//! process-wide variables: it is its own binary.

use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use switchboard_core::hub::{Hub, Sink};
use switchboard_core::paths::Paths;

#[derive(Default)]
struct Events(Mutex<Vec<Value>>);
impl Sink for Events {
    fn emit(&self, event: &str, payload: Value) {
        if event == "writing_synced" {
            self.0.lock().unwrap().push(payload);
        }
    }
    fn output(&self, _pane: &str, _data: &[u8]) {}
}

fn wait_for(what: &str, f: impl Fn() -> bool) {
    let end = Instant::now() + Duration::from_secs(40);
    while !f() {
        assert!(Instant::now() < end, "timed out: {what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

struct Clean(Vec<String>, PathBuf);
impl Drop for Clean {
    fn drop(&mut self) {
        for s in &self.0 {
            switchboard_core::tmux::kill_server(s);
        }
        let _ = std::fs::remove_dir_all(&self.1);
    }
}

fn start(root: &Path, socket: &str, config: &str) -> (Arc<Hub>, Arc<Events>) {
    std::fs::create_dir_all(root).unwrap();
    std::fs::write(root.join("config.toml"), config).unwrap();
    std::env::set_var("SB_HOME", root);
    std::env::set_var("SB_TMUX_SOCKET", socket);
    let ev = Arc::new(Events::default());
    (Hub::start(Paths::from_env(), PathBuf::from(env!("CARGO_BIN_EXE_sb")), ev.clone()).unwrap(), ev)
}

#[test]
fn drafts_and_kinds_are_the_same_on_two_machines() {
    let pid = std::process::id();
    let root = std::env::temp_dir().join(format!("sb-wsync-e2e-{pid}"));
    let _ = std::fs::remove_dir_all(&root);
    let (sa, sb) = (format!("sb-test-ws-a-{pid}"), format!("sb-test-ws-b-{pid}"));
    let _clean = Clean(vec![sa.clone(), sb.clone()], root.clone());
    std::env::remove_var("SB_SOCK");
    std::env::remove_var("SB_REMOTE");
    let (ha, hb) = (root.join("a"), root.join("b"));
    let draft = |h: &Path, n: &str| h.join("home/writing/drafts/blog-post").join(n);
    let text = |h: &Path, n: &str| std::fs::read_to_string(draft(h, n)).unwrap_or_default();

    // The Mac has a post and an image from before. The server never saw Writing.
    std::fs::create_dir_all(draft(&hb, "img")).unwrap();
    std::fs::write(draft(&hb, "slot.md"), "# The slot").unwrap();
    let png: Vec<u8> = (0..300_000u32).map(|i| (i * 7) as u8).collect();
    std::fs::write(draft(&hb, "img/chart.png"), &png).unwrap();

    let (hub_a, ev_a) = start(&ha, &sa, "machine = \"box\"\n");
    // The hello can come in one piece with the request of the link. It must not get lost.
    {
        use std::io::{BufRead, BufReader, Write};
        let mut s = std::os::unix::net::UnixStream::connect(ha.join("run/sock")).unwrap();
        s.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
        let watch = switchboard_core::proto::Request::Mail(switchboard_core::proto::MailOp::Watch { machine: "probe".into() });
        s.write_all(format!("{}\n{}\n", serde_json::to_string(&watch).unwrap(), json!({ "writing": { "hello": 1 } })).as_bytes()).unwrap();
        let mut line = String::new();
        BufReader::new(&s).read_line(&mut line).expect("the server sends its list");
        assert!(line.contains("\"list\""), "{line}");
    }

    // In place of ssh. With the file `down`, the server can not be reached.
    let (down, pidf) = (root.join("down"), root.join("pid"));
    let script = format!("[ -e '{}' ] && exit 1; echo $$ > '{}'; export SB_HOME='{}'; exec '{}' msg \"$@\"", down.display(), pidf.display(), ha.display(), env!("CARGO_BIN_EXE_sb"));
    std::env::set_var("SB_MAIL_LINK", json!(["sh", "-c", script, "sh"]).to_string());
    let (hub_b, ev_b) = start(&hb, &sb, "machine = \"mac\"\nremote = \"box\"\n");

    wait_for("the post on the server", || text(&ha, "slot.md") == "# The slot");
    wait_for("its image", || std::fs::read(draft(&ha, "img/chart.png")).is_ok_and(|b| b == png));
    let list = hub_a.writing_list();
    assert!(list["drafts"].as_array().unwrap().iter().any(|d| d["title"] == "The slot"), "{list}");
    wait_for("the status on both", || {
        let (a, b) = (hub_a.writing_list()["sync"].clone(), hub_b.writing_list()["sync"].clone());
        a["machine"] == "mac" && a["up"] == true && b["machine"] == "box" && b["up"] == true && b["error"].is_null() && b["at"].as_u64() > Some(0)
    });
    assert!(ev_a.0.lock().unwrap().iter().any(|e| e["changed"][0].as_str().is_some_and(|k| k.contains("blog-post"))));

    // A draft made on the server, a save there, and a plain kind for write_guide.
    let d = hub_a.writing_new("blog-post", "From the box").unwrap();
    assert_eq!(d["name"], "from-the-box");
    wait_for("the server's draft on the Mac", || text(&hb, "from-the-box.md").starts_with("# From the box"));
    std::fs::write(draft(&ha, "slot.md"), "# The slot, edited on the box").unwrap();
    hub_a.writing_saved(&draft(&ha, "slot.md"));
    wait_for("the server's edit on the Mac", || text(&hb, "slot.md") == "# The slot, edited on the box");
    std::fs::write(hb.join("writing/release-notes.md"), "Notes for a release.").unwrap();
    wait_for("the Mac's kind on the server", || ha.join("writing/release-notes.md").exists());

    // A delete goes over, and the text stays in `old`.
    std::fs::remove_file(draft(&hb, "from-the-box.md")).unwrap();
    wait_for("the delete on the server", || !draft(&ha, "from-the-box.md").exists());
    let day = std::fs::read_dir(ha.join("home/writing/old")).unwrap().next().unwrap().unwrap().path();
    assert!(std::fs::read_dir(day.join("drafts/blog-post")).unwrap().flatten().any(|e| e.file_name().to_string_lossy().starts_with("from-the-box.")));

    // The link goes down. Both edit the same draft. Both texts are on both after it.
    std::fs::write(&down, "").unwrap();
    let link: i32 = std::fs::read_to_string(&pidf).unwrap().trim().parse().unwrap();
    unsafe { libc::kill(link, libc::SIGTERM) };
    wait_for("the Mac sees the link is down", || hub_b.writing_list()["sync"]["up"] == false);
    wait_for("the server sees it too", || hub_a.writing_list()["sync"]["up"] == false);
    std::fs::write(draft(&ha, "slot.md"), "# Box").unwrap();
    std::fs::write(draft(&hb, "slot.md"), "# Mac").unwrap();
    std::thread::sleep(Duration::from_secs(1));
    assert_eq!(hub_b.writing_list()["sync"]["machine"], "box");
    std::fs::remove_file(&down).unwrap();
    for h in [&ha, &hb] {
        let t0 = Instant::now();
        while !(text(h, "slot.md") == "# Mac" && text(h, "slot-from-box.md") == "# Box") {
            if t0.elapsed() > Duration::from_secs(25) {
                let ls = |h: &Path| std::fs::read_dir(h.join("home/writing/drafts/blog-post")).unwrap().flatten().map(|e| format!("{:?}={:?}", e.file_name(), std::fs::read_to_string(e.path()).unwrap_or_default())).collect::<Vec<_>>();
                panic!("a {:?}\nb {:?}\nsync a {} b {}\nbase {}", ls(&ha), ls(&hb), hub_a.writing_list()["sync"], hub_b.writing_list()["sync"], std::fs::read_to_string(hb.join("home/writing/sync.json")).unwrap());
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }
    let copies = |ev: &Events| ev.0.lock().unwrap().iter().any(|e| e["copies"][0] == "drafts/blog-post/slot.md");
    wait_for("both windows know", || copies(&ev_a) && copies(&ev_b));

    // Quiet: with no change, nothing more happens.
    std::thread::sleep(Duration::from_secs(3));
    let n = (ev_a.0.lock().unwrap().len(), ev_b.0.lock().unwrap().len());
    std::thread::sleep(Duration::from_secs(5));
    assert_eq!(n, (ev_a.0.lock().unwrap().len(), ev_b.0.lock().unwrap().len()));
}
