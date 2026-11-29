//! An agent's conversation as messages, for the phone's agent screen (SPEC 42.5).
//! Claude Code keeps each session in a JSON lines file. This reads its end and gives
//! your prompts, Claude's text and short rows for the tools it ran, with no terminal
//! frame. It only reads.

use serde::Serialize;
use serde_json::Value;

/// How much of the end of a session file one call reads. A long session is tens of MB.
pub const TAIL_BYTES: u64 = 2 << 20;
/// The newest items one call gives.
pub const MAX_ITEMS: usize = 80;
/// The longest text of one item, in characters.
pub const MAX_TEXT: usize = 8000;
/// The longest tool output shown, in characters.
pub const MAX_OUTPUT: usize = 1200;

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Item {
    /// A prompt you typed, or a message typed in for you.
    You { text: String, at: u64 },
    /// Claude's text.
    Claude { text: String, at: u64 },
    /// A tool Claude ran: a short label ("Read web/m/m.js"), its input in short, and
    /// its output in short once it came.
    Tool { id: String, name: String, label: String, input: String, output: Option<String>, error: bool, at: u64 },
}

fn cut(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_owned();
    }
    let mut t: String = s.chars().take(max).collect();
    t.push('…');
    t
}

/// The file name of a path, for a short label.
fn short_path(p: &str) -> String {
    let parts: Vec<&str> = p.trim_end_matches('/').rsplitn(3, '/').collect();
    match parts.as_slice() {
        [name, dir, _] | [name, dir] if !dir.is_empty() => format!("{dir}/{name}"),
        [name, ..] => (*name).to_owned(),
        [] => String::new(),
    }
}

/// A label that says what the tool did, as a person says it.
pub fn label(name: &str, input: &Value) -> String {
    let s = |k: &str| input.get(k).and_then(Value::as_str).unwrap_or("");
    let one = |t: &str| cut(t.lines().next().unwrap_or("").trim(), 80);
    match name {
        "Read" => format!("Read {}", short_path(s("file_path"))),
        "Write" => format!("Wrote {}", short_path(s("file_path"))),
        "Edit" | "MultiEdit" => format!("Edited {}", short_path(s("file_path"))),
        "NotebookEdit" => format!("Edited {}", short_path(s("notebook_path"))),
        "Bash" if !s("description").is_empty() => one(s("description")),
        "Bash" => format!("Ran {}", one(s("command"))),
        "Grep" => format!("Searched for {}", one(s("pattern"))),
        "Glob" => format!("Found files {}", one(s("pattern"))),
        "WebFetch" => format!("Read {}", one(s("url"))),
        "WebSearch" => format!("Searched the web for {}", one(s("query"))),
        "Agent" | "Task" => format!("Asked an agent: {}", one(s("description"))),
        "TodoWrite" => "Updated its to-do list".into(),
        "AskUserQuestion" => "Asked you a question".into(),
        n if n.starts_with("mcp__") => {
            let tool = n.rsplit("__").next().unwrap_or(n);
            format!("Used {}", tool.replace('_', " "))
        }
        n => format!("Used {n}"),
    }
}

/// The input of a tool in short: the command, the path, or the JSON.
fn input_text(name: &str, input: &Value) -> String {
    let s = |k: &str| input.get(k).and_then(Value::as_str);
    let t = match name {
        "Bash" => s("command").map(str::to_owned),
        "Read" | "Write" | "Edit" | "MultiEdit" => s("file_path").map(str::to_owned),
        "Grep" | "Glob" => s("pattern").map(str::to_owned),
        _ => None,
    };
    cut(&t.unwrap_or_else(|| serde_json::to_string_pretty(input).unwrap_or_default()), MAX_OUTPUT)
}

/// The text of a tool result: a string, or the text blocks of a list.
fn result_text(c: &Value) -> String {
    match c {
        Value::String(s) => s.clone(),
        Value::Array(a) => a.iter().filter_map(|b| b.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n"),
        _ => String::new(),
    }
}

/// The messages of the JSON lines `jsonl`, oldest first, the newest `MAX_ITEMS` only.
/// A line that does not parse (the first, cut line of a tail) is skipped.
pub fn items(jsonl: &str) -> (Vec<Item>, usize) {
    let mut out: Vec<Item> = vec![];
    for line in jsonl.lines() {
        let Ok(v) = serde_json::from_str::<Value>(line) else { continue };
        if v.get("isSidechain").and_then(Value::as_bool) == Some(true) {
            continue;
        }
        let at = v.get("timestamp").and_then(Value::as_str).and_then(crate::chat::epoch).unwrap_or(0);
        match v.get("type").and_then(Value::as_str) {
            Some("user") => {
                if let Some(text) = crate::chat::prompt_text(&v) {
                    out.push(Item::You { text: cut(&text, MAX_TEXT), at });
                    continue;
                }
                // A tool's output: it joins the row of its call.
                for b in v.pointer("/message/content").and_then(Value::as_array).into_iter().flatten() {
                    if b.get("type").and_then(Value::as_str) != Some("tool_result") {
                        continue;
                    }
                    let id = b.get("tool_use_id").and_then(Value::as_str).unwrap_or("");
                    let text = cut(result_text(b.get("content").unwrap_or(&Value::Null)).trim(), MAX_OUTPUT);
                    let err = b.get("is_error").and_then(Value::as_bool).unwrap_or(false);
                    if let Some(Item::Tool { output, error, .. }) = out.iter_mut().rev().find(|i| matches!(i, Item::Tool { id: x, .. } if x == id)) {
                        *output = Some(text);
                        *error = err;
                    }
                }
            }
            Some("assistant") => {
                for b in v.pointer("/message/content").and_then(Value::as_array).into_iter().flatten() {
                    match b.get("type").and_then(Value::as_str) {
                        Some("text") => {
                            let t = b.get("text").and_then(Value::as_str).unwrap_or("").trim();
                            if t.is_empty() {
                                continue;
                            }
                            // One answer in several blocks is one message.
                            if let Some(Item::Claude { text, .. }) = out.last_mut() {
                                if text.chars().count() < MAX_TEXT {
                                    text.push_str("\n\n");
                                    text.push_str(t);
                                    *text = cut(text, MAX_TEXT);
                                    continue;
                                }
                            }
                            out.push(Item::Claude { text: cut(t, MAX_TEXT), at });
                        }
                        Some("tool_use") => {
                            let name = b.get("name").and_then(Value::as_str).unwrap_or("tool").to_owned();
                            let input = b.get("input").cloned().unwrap_or(Value::Null);
                            out.push(Item::Tool {
                                id: b.get("id").and_then(Value::as_str).unwrap_or("").to_owned(),
                                label: label(&name, &input),
                                input: input_text(&name, &input),
                                name,
                                output: None,
                                error: false,
                                at,
                            });
                        }
                        _ => {}
                    }
                }
            }
            _ => {}
        }
    }
    let more = out.len().saturating_sub(MAX_ITEMS);
    (out.split_off(more), more)
}

/// The end of the file at `path`: the last `TAIL_BYTES`, from the first full line.
pub fn tail(path: &std::path::Path) -> std::io::Result<String> {
    use std::io::{Read, Seek, SeekFrom};
    let mut f = std::fs::File::open(path)?;
    let len = f.metadata()?.len();
    let from = len.saturating_sub(TAIL_BYTES);
    f.seek(SeekFrom::Start(from))?;
    let mut b = Vec::with_capacity((len - from) as usize);
    f.read_to_end(&mut b)?;
    let text = String::from_utf8_lossy(&b).into_owned();
    Ok(if from > 0 { text.split_once('\n').map(|x| x.1.to_owned()).unwrap_or_default() } else { text })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn line(v: Value) -> String {
        v.to_string() + "\n"
    }

    #[test]
    fn a_session_gives_your_prompts_claudes_text_and_tool_rows() {
        let mut j = String::new();
        j += "{\"type\":\"mode\"}\n";
        j += &line(json!({ "type": "user", "timestamp": "2026-11-29T10:00:00Z", "message": { "content": "fix the test" } }));
        j += &line(json!({ "type": "user", "isMeta": true, "message": { "content": "<system-reminder>x</system-reminder>" } }));
        j += &line(json!({ "type": "assistant", "message": { "content": [{ "type": "thinking", "thinking": "hmm" }, { "type": "text", "text": "I'll look." }, { "type": "tool_use", "id": "t1", "name": "Read", "input": { "file_path": "/home/e/sw/web/m/m.js" } }] } }));
        j += &line(json!({ "type": "user", "message": { "content": [{ "type": "tool_result", "tool_use_id": "t1", "content": "line 1\nline 2" }] } }));
        j += &line(json!({ "type": "assistant", "message": { "content": [{ "type": "tool_use", "id": "t2", "name": "Bash", "input": { "command": "cargo test", "description": "Run the tests" } }] } }));
        j += &line(json!({ "type": "user", "message": { "content": [{ "type": "tool_result", "tool_use_id": "t2", "is_error": true, "content": [{ "type": "text", "text": "1 failed" }] }] } }));
        j += &line(json!({ "type": "assistant", "isSidechain": true, "message": { "content": [{ "type": "text", "text": "a sub-agent" }] } }));
        j += &line(json!({ "type": "assistant", "message": { "content": [{ "type": "text", "text": "One test fails." }] } }));
        j += &line(json!({ "type": "assistant", "message": { "content": [{ "type": "text", "text": "Here is why." }] } }));
        let (v, more) = items(&j);
        assert_eq!(more, 0);
        assert_eq!(v.len(), 5, "{v:#?}");
        assert_eq!(v[0], Item::You { text: "fix the test".into(), at: crate::chat::epoch("2026-11-29T10:00:00Z").unwrap() });
        assert!(matches!(&v[1], Item::Claude { text, .. } if text == "I'll look."));
        assert!(matches!(&v[2], Item::Tool { label, output: Some(o), error: false, .. } if label == "Read m/m.js" && o == "line 1\nline 2"));
        assert!(matches!(&v[3], Item::Tool { label, input, output: Some(o), error: true, .. } if label == "Run the tests" && input == "cargo test" && o == "1 failed"));
        assert!(matches!(&v[4], Item::Claude { text, .. } if text == "One test fails.\n\nHere is why."), "two blocks in a row are one message");
    }

    #[test]
    fn labels_read_as_a_person_says_them() {
        assert_eq!(label("Edit", &json!({ "file_path": "/a/b/c/hub.rs" })), "Edited c/hub.rs");
        assert_eq!(label("Bash", &json!({ "command": "git status\nmore" })), "Ran git status");
        assert_eq!(label("Grep", &json!({ "pattern": "fn main" })), "Searched for fn main");
        assert_eq!(label("mcp__switchboard__message_send", &json!({})), "Used message send");
        assert_eq!(label("Read", &json!({ "file_path": "x.rs" })), "Read x.rs");
        assert_eq!(label("Read", &json!({})), "Read ");
        assert_eq!(label("Odd", &json!(null)), "Used Odd");
    }

    #[test]
    fn only_the_newest_items_come_with_a_count_of_the_rest() {
        let j: String = (0..MAX_ITEMS + 7).map(|i| line(json!({ "type": "user", "message": { "content": format!("q{i}") } }))).collect();
        let (v, more) = items(&j);
        assert_eq!((v.len(), more), (MAX_ITEMS, 7));
        assert_eq!(v[0], Item::You { text: "q7".into(), at: 0 });
        let long = "x".repeat(MAX_TEXT + 50);
        let (v, _) = items(&line(json!({ "type": "user", "message": { "content": long } })));
        assert!(matches!(&v[0], Item::You { text, .. } if text.chars().count() == MAX_TEXT + 1));
    }

    #[test]
    fn the_tail_of_a_big_file_starts_at_a_whole_line() {
        let dir = std::env::temp_dir().join(format!("sb-transcript-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("s.jsonl");
        let row = line(json!({ "type": "user", "message": { "content": "a question of some length to fill the file" } }));
        let n = (TAIL_BYTES as usize / row.len()) + 50;
        std::fs::write(&path, row.repeat(n)).unwrap();
        let t = tail(&path).unwrap();
        assert!(t.len() as u64 <= TAIL_BYTES && t.starts_with("{\"message\""), "{}", &t[..60]);
        assert_eq!(items(&t).0.len(), MAX_ITEMS);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// Random lines never panic, and every tool output lands on a row of its call.
    #[test]
    fn random_sessions_never_panic() {
        let mut s: u64 = 0x2545_f491_4f6c_dd1d;
        let mut next = move || {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            s
        };
        const NAMES: [&str; 5] = ["Read", "Bash", "Edit", "mcp__x__y", "Q"];
        for _ in 0..1500 {
            let mut j = String::new();
            for _ in 0..(next() % 12) {
                let id = format!("t{}", next() % 4);
                let v = match next() % 7 {
                    0 => json!({ "type": "user", "message": { "content": format!("p{}", next() % 9) } }),
                    1 => {
                        let name = NAMES[(next() % 5) as usize];
                        let input = if next().is_multiple_of(2) { json!({ "file_path": "/a/b" }) } else { json!(next() % 3) };
                        json!({ "type": "assistant", "message": { "content": [{ "type": "tool_use", "id": id, "name": name, "input": input }] } })
                    }
                    2 => {
                        let content = if next().is_multiple_of(2) { json!("out") } else { json!([{ "type": "text" }, 3]) };
                        json!({ "type": "user", "message": { "content": [{ "type": "tool_result", "tool_use_id": id, "content": content }] } })
                    }
                    3 => json!({ "type": "assistant", "message": { "content": [{ "type": "text", "text": "" }, { "type": "text", "text": "hi" }] } }),
                    4 => json!({ "type": "assistant", "message": { "content": "not a list" } }),
                    5 => json!({ "type": 7, "message": null }),
                    _ => json!("x"),
                };
                j += &line(v);
                if next().is_multiple_of(10) {
                    j += "{broken\n";
                }
            }
            let (v, _) = items(&j);
            for i in &v {
                match i {
                    Item::You { text, .. } | Item::Claude { text, .. } => assert!(!text.is_empty()),
                    Item::Tool { label, .. } => assert!(!label.is_empty()),
                }
            }
        }
    }
}
