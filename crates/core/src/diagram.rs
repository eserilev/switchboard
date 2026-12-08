//! Diagrams of a guide step (SPEC 11.18). The agent fills in a small fixed form, the
//! `diagram` of a step; this module checks it and draws it as Mermaid text, with one
//! template for each kind. The agent never writes Mermaid, so the same data always
//! gives the same picture, and a wrong diagram goes back to the agent as an error.
//!
//! The kinds copy how Ethereum researchers draw (ethresear.ch, eth2book, the Gloas
//! fork choice spec):
//! - `block_tree`: time runs left to right, and each block points to its parent. A
//!   Gloas block with both payloads gets a FULL and an EMPTY node beside it, as in the
//!   spec's `ForkChoiceNode`, and a child builds on one of them. A block with one
//!   payload says FULL or EMPTY in its own box.
//! - `message_flow`: numbered messages between actors. A solid arrow sends, a dashed
//!   arrow replies or observes, a cross is a message that is dropped.
//! - `states`: the states of one thing and what moves it between them.
//! - `checkpoints`: justification and finality, with FFG votes as dotted arrows.
//! - `slot_timeline`: what happens when inside a slot, with the deadlines.

use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

pub const KINDS: [&str; 5] = ["block_tree", "message_flow", "states", "checkpoints", "slot_timeline"];

/// What the agent reads about each kind: when to use it and its fields. In the order of
/// `KINDS`. A lens picks kinds by name; it never brings a template or a text of its own.
const DOCS: [&str; 5] = [
    include_str!("../../../prompts/diagrams/block_tree.md"),
    include_str!("../../../prompts/diagrams/message_flow.md"),
    include_str!("../../../prompts/diagrams/states.md"),
    include_str!("../../../prompts/diagrams/checkpoints.md"),
    include_str!("../../../prompts/diagrams/slot_timeline.md"),
];

/// The text of `{{diagram_kinds}}` in the guide prompt: the docs of the given kinds, in
/// the order of `KINDS`, whatever the order asked. An unknown name is left out.
pub fn docs(kinds: &[&str]) -> String {
    KINDS
        .iter()
        .zip(DOCS)
        .filter(|(k, _)| kinds.contains(k))
        .map(|(_, d)| d.trim_end())
        .collect::<Vec<_>>()
        .join("\n")
}

const MAX_LABEL: usize = 40;
const MAX_NODES: usize = 12;
const MAX_ACTORS: usize = 6;
const MAX_STEPS: usize = 14;

const BLOCK_STATUS: [&str; 6] = ["normal", "head", "orphaned", "missing", "invalid", "attacker"];
const PAYLOADS: [&str; 3] = ["full", "empty", "both"];
const LINK_STYLES: [&str; 2] = ["wrong", "ref"];
const SEND_KINDS: [&str; 4] = ["send", "reply", "observe", "drop"];
const CHECKPOINT_STATES: [&str; 4] = ["finalized", "justified", "unrealized", "none"];

// The colours of the app (web/style.css): must red, done green, accent gold, muted grey.
const RED: &str = "#e5928a";
const GREEN: &str = "#6cbb92";
const GOLD: &str = "#d9b56c";
const GREY: &str = "#8b95a6";

/// Draws a diagram, or returns every problem with it.
pub fn render(d: &Value) -> Result<String, Vec<String>> {
    let mut errs = vec![];
    let Some(obj) = d.as_object() else {
        return Err(vec!["`diagram` must be an object with a `kind`".into()]);
    };
    let kind = obj.get("kind").and_then(Value::as_str).unwrap_or("");
    let out = match kind {
        "block_tree" => block_tree(d, &mut errs),
        "message_flow" => message_flow(d, &mut errs),
        "states" => states(d, &mut errs),
        "checkpoints" => checkpoints(d, &mut errs),
        "slot_timeline" => slot_timeline(d, &mut errs),
        _ => {
            errs.push(format!("`kind` must be one of {}", KINDS.join(", ")));
            String::new()
        }
    };
    if errs.is_empty() {
        Ok(out)
    } else {
        Err(errs)
    }
}

/// How a diagram plays step by step in the window: for a `message_flow`, the number
/// of steps, and the step (from 1) that owns each note and each red box, in the order
/// Mermaid draws them. The window draws the whole diagram once, so nothing moves, and
/// frame k shows steps 1 to k and marks step k. Other kinds, and a diagram with a
/// problem, do not play.
pub fn play(d: &Value) -> Option<Value> {
    if s(d, "kind") != Some("message_flow") || render(d).is_err() {
        return None;
    }
    let steps = arr(d, "steps");
    let owners = |f: &dyn Fn(&Value) -> bool| -> Vec<usize> { steps.iter().enumerate().filter(|(_, m)| f(m)).map(|(i, _)| i + 1).collect() };
    let notes = owners(&|m| s(m, "note").is_some_and(|n| !n.trim().is_empty()));
    let boxes = owners(&|m| m.get("wrong").and_then(Value::as_bool) == Some(true));
    (steps.len() > 1).then(|| json!({"steps": steps.len(), "notes": notes, "boxes": boxes}))
}

/// Draws the diagram of each step into its `mermaid` field. A step with a bad
/// diagram loses `diagram` and `mermaid`; the problems come back, one line each.
/// The agent never sets `mermaid` itself.
pub fn apply(guide: &mut Value) -> Vec<String> {
    let mut errs = vec![];
    let Some(steps) = guide.get_mut("steps").and_then(Value::as_array_mut) else {
        return errs;
    };
    for (i, s) in steps.iter_mut().enumerate() {
        let Some(obj) = s.as_object_mut() else { continue };
        obj.remove("mermaid");
        obj.remove("mermaid_play");
        let Some(d) = obj.get("diagram").cloned() else { continue };
        if d.is_null() {
            obj.remove("diagram");
            continue;
        }
        let name = obj.get("id").and_then(Value::as_str).map(|id| format!("step {id}")).unwrap_or(format!("step {i}"));
        match render(&d) {
            Ok(m) => {
                obj.insert("mermaid".into(), Value::String(m));
                if let Some(p) = play(&d) {
                    obj.insert("mermaid_play".into(), p);
                }
            }
            Err(list) => {
                obj.remove("diagram");
                errs.extend(list.into_iter().map(|e| format!("{name} diagram: {e}")));
            }
        }
    }
    errs
}

// ---- helpers ----

fn arr<'a>(d: &'a Value, key: &str) -> &'a [Value] {
    d.get(key).and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[])
}

fn s<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get(key).and_then(Value::as_str)
}

/// An id: a letter, then up to 7 letters or digits. Mermaid gets it with a prefix, so
/// a word such as `end` never clashes with its own words. No `_`: the payload nodes of
/// block `A` are `b_A_full` and `b_A_empty`, and a block `A_full` would be the same.
fn id_ok(id: &str) -> bool {
    let mut c = id.chars();
    matches!(c.next(), Some(x) if x.is_ascii_alphabetic()) && id.len() <= 8 && c.all(|x| x.is_ascii_alphanumeric())
}

/// A label: one line, at most `MAX_LABEL` characters. The Mermaid form escapes every
/// character that has a meaning in Mermaid.
fn label(v: Option<&str>, what: &str, max: usize, errs: &mut Vec<String>) -> String {
    let t = v.unwrap_or("").trim();
    if t.chars().count() > max {
        errs.push(format!("{what} is longer than {max} characters: \"{t}\""));
    }
    if t.chars().any(char::is_control) {
        errs.push(format!("{what} must be one line"));
    }
    esc(t)
}

fn esc(t: &str) -> String {
    let mut o = String::new();
    for c in t.chars() {
        match c {
            '#' => o += "#35;",
            '"' => o += "#quot;",
            ';' => o += "#59;",
            '<' => o += "#lt;",
            '>' => o += "#gt;",
            '`' => o += "#96;",
            '{' => o += "#123;",
            '}' => o += "#125;",
            '|' => o += "#124;",
            c if c.is_control() => o.push(' '),
            c => o.push(c),
        }
    }
    o
}

fn one_of(v: Option<&str>, list: &[&str], dflt: &str, what: &str, errs: &mut Vec<String>) -> String {
    match v {
        None => dflt.to_owned(),
        Some(x) if list.contains(&x) => x.to_owned(),
        Some(x) => {
            errs.push(format!("{what} is \"{x}\"; it must be one of {}", list.join(", ")));
            dflt.to_owned()
        }
    }
}

/// Checks the ids of a list: each one is there, has the right form, and is used once.
fn ids(items: &[Value], what: &str, max: usize, errs: &mut Vec<String>) -> Vec<String> {
    if items.is_empty() {
        errs.push(format!("`{what}` is empty"));
    }
    if items.len() > max {
        errs.push(format!("`{what}` has {} items; at most {max}", items.len()));
    }
    let mut seen = HashSet::new();
    let mut out = vec![];
    for (i, it) in items.iter().enumerate() {
        let id = s(it, "id").unwrap_or("");
        if !id_ok(id) {
            errs.push(format!("{what} {i}: `id` \"{id}\" must be a letter, then up to 7 letters or digits"));
        } else if !seen.insert(id.to_owned()) {
            errs.push(format!("{what}: id {id} is used twice"));
        }
        out.push(id.to_owned());
    }
    out
}

fn known(id: Option<&str>, set: &HashSet<&str>, what: &str, errs: &mut Vec<String>) -> bool {
    match id {
        Some(x) if set.contains(x) => true,
        Some(x) => {
            errs.push(format!("{what} \"{x}\" is not an id of the diagram"));
            false
        }
        None => {
            errs.push(format!("{what} is missing"));
            false
        }
    }
}

// ---- block_tree ----

/// A block tree in the form of the fork choice: `flowchart RL`, each block points to
/// its parent, so time runs left to right. The head and its ancestors are the
/// canonical chain: the template marks them, the agent does not.
fn block_tree(d: &Value, errs: &mut Vec<String>) -> String {
    let blocks = arr(d, "blocks");
    let list = ids(blocks, "blocks", MAX_NODES, errs);
    let set: HashSet<&str> = list.iter().map(String::as_str).collect();
    let by: HashMap<&str, &Value> = list.iter().map(String::as_str).zip(blocks.iter()).collect();
    let mut parent: HashMap<&str, &str> = HashMap::new();
    let mut roots = 0;
    let mut heads = vec![];
    for (id, b) in list.iter().zip(blocks) {
        let what = format!("block {id}");
        match b.get("parent") {
            None | Some(Value::Null) => roots += 1,
            Some(p) => {
                let p = p.as_str();
                if known(p, &set, &format!("{what}: `parent`"), errs) {
                    let p = p.unwrap_or("");
                    if p == id {
                        errs.push(format!("{what} is its own parent"));
                    }
                    parent.insert(id.as_str(), set.get(p).copied().unwrap_or(""));
                    if let (Some(cs), Some(ps)) = (b.get("slot").and_then(Value::as_u64), by[p].get("slot").and_then(Value::as_u64)) {
                        if cs <= ps {
                            errs.push(format!("{what} has slot {cs}, not after its parent {p} at slot {ps}"));
                        }
                    }
                    if let Some(pp) = s(b, "parent_payload") {
                        let have = s(by[p], "payload");
                        let ok = match pp {
                            "full" => matches!(have, Some("full" | "both")),
                            "empty" => matches!(have, Some("empty" | "both")),
                            _ => false,
                        };
                        if !ok {
                            errs.push(format!("{what}: `parent_payload` \"{pp}\" needs block {p} to have `payload` \"{pp}\" or \"both\""));
                        }
                    }
                }
            }
        }
        if b.get("slot").is_some_and(|v| !v.is_u64()) {
            errs.push(format!("{what}: `slot` must be a whole number"));
        }
        let st = one_of(s(b, "status"), &BLOCK_STATUS, "normal", &format!("{what}: `status`"), errs);
        if st == "head" {
            heads.push(id.as_str());
        }
        one_of(s(b, "payload"), &PAYLOADS, "full", &format!("{what}: `payload`"), errs);
        label(s(b, "label"), &format!("{what}: `label`"), MAX_LABEL, errs);
        label(s(b, "weight"), &format!("{what}: `weight`"), 12, errs);
    }
    if !blocks.is_empty() && roots == 0 {
        errs.push("no block has `parent` null: the tree needs a root".into());
    }
    if heads.len() > 1 {
        errs.push(format!("{} blocks have status head; at most one", heads.len()));
    }
    // A loop of parents has no root on its way.
    for id in &list {
        let mut at = id.as_str();
        for _ in 0..=list.len() {
            match parent.get(at) {
                Some(p) => at = p,
                None => break,
            }
        }
        if parent.contains_key(at) {
            errs.push(format!("the parents of block {id} go round in a loop"));
            break;
        }
    }
    // The canonical chain: the head and its ancestors.
    let mut canon = HashSet::new();
    if let Some(h) = heads.first() {
        let mut at = *h;
        for _ in 0..=list.len() {
            if !canon.insert(at) {
                break;
            }
            let st = by.get(at).and_then(|b| s(b, "status")).unwrap_or("normal");
            if at != *h && matches!(st, "orphaned" | "missing" | "invalid") {
                errs.push(format!("block {at} is {st}, but it is an ancestor of the head {h}"));
            }
            match parent.get(at) {
                Some(p) => at = p,
                None => break,
            }
        }
    }
    let links = arr(d, "links");
    if links.len() > 6 {
        errs.push(format!("`links` has {} items; at most 6", links.len()));
    }
    // A link goes to a block, or to the payload of a block: "A.full", "A.empty".
    let target_ok = |t: &str| -> bool {
        match t.split_once('.') {
            None => set.contains(t),
            Some((b, p)) => set.contains(b) && matches!((p, by.get(b).and_then(|x| s(x, "payload"))), ("full", Some("full" | "both")) | ("empty", Some("empty" | "both"))),
        }
    };
    for (i, l) in links.iter().enumerate() {
        for end in ["from", "to"] {
            let t = s(l, end).unwrap_or("");
            if !target_ok(t) {
                errs.push(format!("link {i}: `{end}` \"{t}\" is not a block, or a payload of one such as \"A.full\""));
            }
        }
        one_of(s(l, "style"), &LINK_STYLES, "ref", &format!("link {i}: `style`"), errs);
        label(s(l, "label"), &format!("link {i}: `label`"), MAX_LABEL, errs);
    }
    if !errs.is_empty() {
        return String::new();
    }

    // A block with both payloads gets a FULL and an EMPTY node beside it, as in the
    // spec's fork choice. A block with one payload says it in its own box: that keeps
    // the tree narrow, and a child or link that points at the payload points at the box.
    let split: HashSet<&str> = list.iter().zip(blocks).filter(|(_, b)| s(b, "payload") == Some("both")).map(|(id, _)| id.as_str()).collect();
    let node = |t: &str| match t.split_once('.') {
        Some((b, p)) if split.contains(b) => format!("b_{b}_{p}"),
        Some((b, _)) => format!("b_{b}"),
        None => format!("b_{t}"),
    };
    let mut o = String::from("flowchart RL\n");
    for (id, b) in list.iter().zip(blocks) {
        let mut text = match b.get("slot").and_then(Value::as_u64) {
            Some(n) => format!("{id} · slot {n}"),
            None => id.clone(),
        };
        match s(b, "payload") {
            Some("full") => text += " · FULL",
            Some("empty") => text += " · EMPTY",
            _ => {}
        }
        // The status shows as the colour of the box only: red is enough.
        let mut lines = vec![text];
        if let Some(l) = s(b, "label").filter(|l| !l.trim().is_empty()) {
            lines.push(esc(l.trim()));
        }
        let mut extra = vec![];
        if let Some(w) = s(b, "weight").filter(|w| !w.trim().is_empty()) {
            extra.push(esc(w.trim()));
        }
        if b.get("boost").and_then(Value::as_bool) == Some(true) {
            extra.push("+boost".into());
        }
        if !extra.is_empty() {
            lines.push(extra.join(" · "));
        }
        o += &format!("  {}[\"{}\"]\n", node(id), lines.join("\n"));
    }
    for id in list.iter().filter(|id| split.contains(id.as_str())) {
        for (k, name) in [("full", "FULL"), ("empty", "EMPTY")] {
            o += &format!("  {}([\"{name}\"])\n", node(&format!("{id}.{k}")));
            o += &format!("  {} --> {}\n", node(&format!("{id}.{k}")), node(id));
        }
    }
    for (id, b) in list.iter().zip(blocks) {
        let Some(p) = s(b, "parent") else { continue };
        let to = match s(b, "parent_payload") {
            Some(pp) => format!("{p}.{pp}"),
            None => p.to_owned(),
        };
        o += &format!("  {} --> {}\n", node(id), node(&to));
    }
    let mut wrong = vec![];
    // `linkStyle` counts edges in the order they are written: the payload edges, the
    // parent edges, then these links.
    let first = 2 * split.len() + blocks.iter().filter(|b| s(b, "parent").is_some()).count();
    for (nth, l) in (first..).zip(links) {
        let text = s(l, "label").map(str::trim).filter(|t| !t.is_empty()).map(esc);
        let arrow = match text {
            Some(t) => format!("-. \"{t}\" .->"),
            None => "-.->".into(),
        };
        o += &format!("  {} {arrow} {}\n", node(s(l, "from").unwrap_or("")), node(s(l, "to").unwrap_or("")));
        if s(l, "style") == Some("wrong") {
            wrong.push(nth);
        }
    }
    o += &format!("  classDef head stroke:{GOLD},stroke-width:3px\n");
    o += &format!("  classDef canon stroke:{GOLD},stroke-width:1.5px\n");
    o += &format!("  classDef orphaned stroke:{GREY},stroke-dasharray:2 3,color:{GREY}\n");
    o += &format!("  classDef missing stroke:{GREY},stroke-dasharray:6 4,color:{GREY}\n");
    o += &format!("  classDef invalid stroke:{RED},stroke-width:2px,stroke-dasharray:6 4,color:{RED}\n");
    o += &format!("  classDef attacker stroke:{RED},stroke-width:2px\n");
    o += &format!("  classDef full stroke:{GREEN},stroke-width:1.5px\n");
    o += &format!("  classDef empty stroke:{GREY},stroke-dasharray:4 3\n");
    for (id, b) in list.iter().zip(blocks) {
        let st = s(b, "status").unwrap_or("normal");
        let class = match st {
            "normal" if canon.contains(id.as_str()) => "canon",
            "normal" => continue,
            x => x,
        };
        o += &format!("  class {} {class}\n", node(id));
    }
    for id in list.iter().filter(|id| split.contains(id.as_str())) {
        o += &format!("  class {} full\n", node(&format!("{id}.full")));
        o += &format!("  class {} empty\n", node(&format!("{id}.empty")));
    }
    for n in wrong {
        o += &format!("  linkStyle {n} stroke:{RED},stroke-width:2px,color:{RED}\n");
    }
    o
}

// ---- message_flow ----

/// Messages between actors, numbered, in the form of the ePBS flows on ethresear.ch.
fn message_flow(d: &Value, errs: &mut Vec<String>) -> String {
    let actors = arr(d, "actors");
    let list = ids(actors, "actors", MAX_ACTORS, errs);
    let set: HashSet<&str> = list.iter().map(String::as_str).collect();
    for (id, a) in list.iter().zip(actors) {
        label(s(a, "label"), &format!("actor {id}: `label`"), 24, errs);
    }
    let steps = arr(d, "steps");
    if steps.is_empty() {
        errs.push("`steps` is empty".into());
    }
    if steps.len() > MAX_STEPS {
        errs.push(format!("`steps` has {} items; at most {MAX_STEPS}", steps.len()));
    }
    for (i, m) in steps.iter().enumerate() {
        let what = format!("step {}", i + 1);
        known(s(m, "from"), &set, &format!("{what}: `from`"), errs);
        known(s(m, "to"), &set, &format!("{what}: `to`"), errs);
        one_of(s(m, "kind"), &SEND_KINDS, "send", &format!("{what}: `kind`"), errs);
        if s(m, "msg").map(str::trim).unwrap_or("").is_empty() {
            errs.push(format!("{what}: `msg` is empty"));
        }
        label(s(m, "msg"), &format!("{what}: `msg`"), 50, errs);
        label(s(m, "note"), &format!("{what}: `note`"), 50, errs);
    }
    if !errs.is_empty() {
        return String::new();
    }
    let mut o = String::from("sequenceDiagram\n  autonumber\n");
    for (id, a) in list.iter().zip(actors) {
        let l = s(a, "label").map(str::trim).filter(|l| !l.is_empty()).map(esc).unwrap_or(id.clone());
        o += &format!("  participant a_{id} as {l}\n");
    }
    for m in steps {
        let arrow = match s(m, "kind").unwrap_or("send") {
            "send" => "->>",
            "drop" => "-x",
            _ => "-->>",
        };
        let wrong = m.get("wrong").and_then(Value::as_bool) == Some(true);
        let (from, to) = (s(m, "from").unwrap_or(""), s(m, "to").unwrap_or(""));
        let mut line = format!("  a_{from}{arrow}a_{to}: {}\n", esc(s(m, "msg").unwrap_or("").trim()));
        if let Some(n) = s(m, "note").map(str::trim).filter(|n| !n.is_empty()) {
            let over = if from == to { format!("a_{from}") } else { format!("a_{from},a_{to}") };
            line += &format!("  Note over {over}: {}\n", esc(n));
        }
        if wrong {
            line = format!("  rect rgba(229, 146, 138, 0.16)\n{}  end\n", line.lines().map(|l| format!("  {l}\n")).collect::<String>());
        }
        o += &line;
    }
    o
}

// ---- states ----

/// The states of one thing, such as the payload status of a fork choice node.
fn states(d: &Value, errs: &mut Vec<String>) -> String {
    let items = arr(d, "states");
    let list = ids(items, "states", MAX_NODES, errs);
    let set: HashSet<&str> = list.iter().map(String::as_str).collect();
    for (id, st) in list.iter().zip(items) {
        label(s(st, "label"), &format!("state {id}: `label`"), MAX_LABEL, errs);
    }
    let initial = s(d, "initial");
    known(initial, &set, "`initial`", errs);
    let moves = arr(d, "transitions");
    if moves.len() > MAX_STEPS {
        errs.push(format!("`transitions` has {} items; at most {MAX_STEPS}", moves.len()));
    }
    let mut next: HashMap<&str, Vec<&str>> = HashMap::new();
    for (i, t) in moves.iter().enumerate() {
        let what = format!("transition {i}");
        let a = known(s(t, "from"), &set, &format!("{what}: `from`"), errs);
        let b = known(s(t, "to"), &set, &format!("{what}: `to`"), errs);
        if a && b {
            next.entry(s(t, "from").unwrap_or("")).or_default().push(s(t, "to").unwrap_or(""));
        }
        label(s(t, "on"), &format!("{what}: `on`"), MAX_LABEL, errs);
    }
    if let Some(start) = initial.filter(|x| set.contains(x)) {
        let mut seen: HashSet<&str> = HashSet::from([start]);
        let mut todo = vec![start];
        while let Some(x) = todo.pop() {
            for y in next.get(x).into_iter().flatten() {
                if seen.insert(y) {
                    todo.push(y);
                }
            }
        }
        for id in &list {
            if !seen.contains(id.as_str()) {
                errs.push(format!("state {id} cannot be reached from the initial state {start}"));
            }
        }
    }
    if !errs.is_empty() {
        return String::new();
    }
    let mut o = String::from("stateDiagram-v2\n  direction LR\n");
    for (id, st) in list.iter().zip(items) {
        let l = s(st, "label").map(str::trim).filter(|l| !l.is_empty()).map(esc).unwrap_or(id.clone());
        o += &format!("  state \"{l}\" as s_{id}\n");
    }
    o += &format!("  [*] --> s_{}\n", initial.unwrap_or(""));
    for t in moves {
        let on = s(t, "on").map(str::trim).filter(|x| !x.is_empty()).map(esc);
        let wrong = t.get("wrong").and_then(Value::as_bool) == Some(true);
        let text = match (on, wrong) {
            (Some(x), true) => format!(": ✕ {x}"),
            (Some(x), false) => format!(": {x}"),
            (None, true) => ": ✕".into(),
            (None, false) => String::new(),
        };
        o += &format!("  s_{} --> s_{}{text}\n", s(t, "from").unwrap_or(""), s(t, "to").unwrap_or(""));
    }
    o += &format!("  classDef bad stroke:{RED},stroke-width:2px,color:{RED}\n");
    for (id, st) in list.iter().zip(items) {
        if st.get("bad").and_then(Value::as_bool) == Some(true) {
            o += &format!("  class s_{id} bad\n");
        }
    }
    o
}

// ---- checkpoints ----

/// Justification and finality, as eth2book draws it: epoch checkpoints left to right,
/// and FFG votes as dotted arrows from the source to the target.
fn checkpoints(d: &Value, errs: &mut Vec<String>) -> String {
    let items = arr(d, "checkpoints");
    let list = ids(items, "checkpoints", MAX_NODES, errs);
    let set: HashSet<&str> = list.iter().map(String::as_str).collect();
    let epoch: HashMap<&str, u64> = list.iter().map(String::as_str).zip(items.iter()).filter_map(|(id, c)| c.get("epoch").and_then(Value::as_u64).map(|e| (id, e))).collect();
    for (id, c) in list.iter().zip(items) {
        let what = format!("checkpoint {id}");
        if !c.get("epoch").is_some_and(Value::is_u64) {
            errs.push(format!("{what}: `epoch` must be a whole number"));
        }
        if let Some(p) = c.get("parent").filter(|p| !p.is_null()) {
            if known(p.as_str(), &set, &format!("{what}: `parent`"), errs) {
                let p = p.as_str().unwrap_or("");
                if let (Some(a), Some(b)) = (epoch.get(id.as_str()), epoch.get(p)) {
                    if a <= b {
                        errs.push(format!("{what} at epoch {a} is not after its parent {p} at epoch {b}"));
                    }
                }
            }
        }
        one_of(s(c, "state"), &CHECKPOINT_STATES, "none", &format!("{what}: `state`"), errs);
        label(s(c, "label"), &format!("{what}: `label`"), MAX_LABEL, errs);
    }
    let votes = arr(d, "votes");
    if votes.len() > 6 {
        errs.push(format!("`votes` has {} items; at most 6", votes.len()));
    }
    for (i, v) in votes.iter().enumerate() {
        let what = format!("vote {i}");
        let a = known(s(v, "source"), &set, &format!("{what}: `source`"), errs);
        let b = known(s(v, "target"), &set, &format!("{what}: `target`"), errs);
        if a && b {
            if let (Some(x), Some(y)) = (epoch.get(s(v, "source").unwrap_or("")), epoch.get(s(v, "target").unwrap_or(""))) {
                if x >= y {
                    errs.push(format!("{what}: the source at epoch {x} must be before the target at epoch {y}"));
                }
            }
        }
        label(s(v, "label"), &format!("{what}: `label`"), 16, errs);
    }
    if !errs.is_empty() {
        return String::new();
    }
    let mut o = String::from("flowchart RL\n");
    for (id, c) in list.iter().zip(items) {
        let mut l = format!("{id} · epoch {}", c.get("epoch").and_then(Value::as_u64).unwrap_or(0));
        if let Some(x) = s(c, "label").map(str::trim).filter(|x| !x.is_empty()) {
            l += &format!("\n{}", esc(x));
        }
        o += &format!("  c_{id}[\"{l}\"]\n");
    }
    for (id, c) in list.iter().zip(items) {
        if let Some(p) = s(c, "parent") {
            o += &format!("  c_{id} --> c_{p}\n");
        }
    }
    for v in votes {
        let arrow = match s(v, "label").map(str::trim).filter(|x| !x.is_empty()) {
            Some(t) => format!("-. \"{}\" .->", esc(t)),
            None => "-.->".into(),
        };
        o += &format!("  c_{} {arrow} c_{}\n", s(v, "source").unwrap_or(""), s(v, "target").unwrap_or(""));
    }
    o += &format!("  classDef finalized stroke:{GREEN},stroke-width:3px\n");
    o += &format!("  classDef justified stroke:{GREEN},stroke-width:1.5px\n");
    o += &format!("  classDef unrealized stroke:{GREEN},stroke-dasharray:6 4\n");
    for (id, c) in list.iter().zip(items) {
        if let Some(x @ ("finalized" | "justified" | "unrealized")) = s(c, "state") {
            o += &format!("  class c_{id} {x}\n");
        }
    }
    o
}

// ---- slot_timeline ----

/// What happens when inside one slot: the deadlines and the events, in time order,
/// left to right. A late event is red.
fn slot_timeline(d: &Value, errs: &mut Vec<String>) -> String {
    let slot_ms = d.get("slot_ms").and_then(Value::as_u64).unwrap_or(12_000);
    if d.get("slot_ms").is_some_and(|v| !v.is_u64()) || slot_ms == 0 || slot_ms > 60_000 {
        errs.push("`slot_ms` must be a whole number from 1 to 60000".into());
    }
    let marks = arr(d, "marks");
    let events = arr(d, "events");
    if events.is_empty() {
        errs.push("`events` is empty".into());
    }
    if marks.len() + events.len() > MAX_STEPS {
        errs.push(format!("{} marks and events; at most {MAX_STEPS}", marks.len() + events.len()));
    }
    let mut items: Vec<(u64, bool, usize)> = vec![];
    for (list, is_mark, what) in [(marks, true, "mark"), (events, false, "event")] {
        for (i, x) in list.iter().enumerate() {
            let w = format!("{what} {i}");
            match x.get("at_ms").and_then(Value::as_u64) {
                Some(t) if t <= slot_ms => items.push((t, is_mark, i)),
                _ => errs.push(format!("{w}: `at_ms` must be a whole number from 0 to {slot_ms}")),
            }
            if s(x, "label").map(str::trim).unwrap_or("").is_empty() {
                errs.push(format!("{w}: `label` is empty"));
            }
            label(s(x, "label"), &format!("{w}: `label`"), MAX_LABEL, errs);
            if !is_mark {
                label(s(x, "actor"), &format!("{w}: `actor`"), 20, errs);
                if let Some(e) = x.get("end_ms") {
                    let at = x.get("at_ms").and_then(Value::as_u64).unwrap_or(0);
                    if !e.as_u64().is_some_and(|e| e > at && e <= slot_ms) {
                        errs.push(format!("{w}: `end_ms` must be a whole number after `at_ms`, at most {slot_ms}"));
                    }
                }
            }
        }
    }
    if !errs.is_empty() {
        return String::new();
    }
    // A slot is drawn the way researchers draw one: a time axis to scale, from 0 to the
    // slot's end, a lane per actor, each event at its time (a point, or a bar from
    // `at_ms` to `end_ms`), and each deadline as a vertical line across all lanes.
    let secs = |t: u64| {
        if t.is_multiple_of(1000) {
            format!("{}s", t / 1000)
        } else {
            format!("{:.1}s", t as f64 / 1000.0)
        }
    };
    // In a gantt task a ":" ends the name; the ratio sign looks the same.
    let name = |t: &str| esc(t.trim()).replace(':', "\u{2236}");
    let mut lanes: Vec<(String, Vec<usize>)> = vec![];
    let mut order: Vec<usize> = (0..events.len()).collect();
    order.sort_by_key(|&i| (events[i].get("at_ms").and_then(Value::as_u64).unwrap_or(0), i));
    for &i in &order {
        let who = s(&events[i], "actor").map(str::trim).filter(|a| !a.is_empty()).unwrap_or("Events").to_owned();
        match lanes.iter_mut().find(|(w, _)| *w == who) {
            Some((_, v)) => v.push(i),
            None => lanes.push((who, vec![i])),
        }
    }
    let mut o = String::from("gantt\n  dateFormat x\n  axisFormat %-Ss\n  tickInterval 1second\n  todayMarker off\n");
    o += &format!("  section Slot\n  {} : done, t_slot, 0, {slot_ms}\n", name(&format!("slot · {}", secs(slot_ms))));
    // A deadline is a gold point with its name in the Slot lane, and a line across all
    // lanes (`vert`; the window hides the line's own text, which falls below the chart).
    items.sort_by_key(|&(t, is_mark, i)| (t, !is_mark, i));
    for &(t, is_mark, i) in &items {
        if is_mark {
            let text = name(&format!("{} · {}", s(&marks[i], "label").unwrap_or(""), secs(t)));
            o += &format!("  {text} : milestone, active, t_d{i}, {t}, {t}\n  {text} : vert, t_m{i}, {t}, {t}\n");
        }
    }
    for (who, list) in &lanes {
        o += &format!("  section {}\n", name(who));
        for &i in list {
            let x = &events[i];
            let at = x.get("at_ms").and_then(Value::as_u64).unwrap_or(0);
            let end = x.get("end_ms").and_then(Value::as_u64).filter(|&e| e > at);
            let crit = if x.get("late").and_then(Value::as_bool) == Some(true) { "crit, " } else { "" };
            let when = match end {
                Some(e) => format!("{}–{}", secs(at), secs(e)),
                None => secs(at),
            };
            let text = name(&format!("{} · {when}", s(x, "label").unwrap_or("")));
            match end {
                Some(e) => o += &format!("  {text} : {crit}t_e{i}, {at}, {e}\n"),
                None => o += &format!("  {text} : milestone, {crit}t_e{i}, {at}, {at}\n"),
            }
        }
    }
    o
}

/// One example of each kind, for the prompt and the tests.
pub fn examples() -> Vec<Value> {
    vec![
        json!({"kind": "block_tree",
            "blocks": [
                {"id": "P", "slot": 9, "parent": null, "payload": "full"},
                {"id": "A", "slot": 10, "parent": "P", "parent_payload": "full", "payload": "full", "label": "sends payload H"},
                {"id": "C", "slot": 11, "parent": "P", "parent_payload": "full", "status": "attacker", "label": "bid block_hash = H, no payload"},
                {"id": "D", "slot": 12, "parent": "A", "parent_payload": "full", "status": "head"}
            ],
            "links": [{"from": "C", "to": "A.full", "label": "bid points at H", "style": "wrong"}]}),
        json!({"kind": "message_flow",
            "actors": [{"id": "B", "label": "Builder"}, {"id": "P", "label": "Proposer"}, {"id": "N", "label": "Gossip"}],
            "steps": [
                {"from": "B", "to": "P", "msg": "bid (SignedExecutionPayloadBid)"},
                {"from": "P", "to": "N", "msg": "beacon block with the bid"},
                {"from": "B", "to": "N", "msg": "payload envelope", "kind": "drop", "wrong": true, "note": "never sent"}
            ]}),
        json!({"kind": "states", "initial": "PEND",
            "states": [{"id": "PEND", "label": "PENDING"}, {"id": "FULL", "label": "FULL"}, {"id": "EMPTY", "label": "EMPTY"}],
            "transitions": [{"from": "PEND", "to": "FULL", "on": "payload verified"}, {"from": "PEND", "to": "EMPTY", "on": "no payload by the PTC deadline"}]}),
        json!({"kind": "checkpoints",
            "checkpoints": [{"id": "A", "epoch": 1, "parent": null, "state": "finalized"}, {"id": "B", "epoch": 2, "parent": "A", "state": "justified"}, {"id": "C", "epoch": 3, "parent": "B", "state": "unrealized"}],
            "votes": [{"source": "B", "target": "C", "label": "70%"}]}),
        json!({"kind": "slot_timeline", "slot_ms": 12000,
            "marks": [{"at_ms": 3000, "label": "attestation deadline"}, {"at_ms": 9000, "label": "PTC deadline"}],
            "events": [{"at_ms": 400, "actor": "Proposer", "label": "block B arrives"}, {"at_ms": 1000, "end_ms": 2500, "actor": "Builder", "label": "builds the payload"},
                {"at_ms": 9400, "actor": "Builder", "label": "envelope arrives", "late": true}]}),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_example_draws() {
        for ex in examples() {
            let m = render(&ex).unwrap_or_else(|e| panic!("{}: {e:?}", ex["kind"]));
            assert!(!m.is_empty());
        }
    }

    #[test]
    fn block_tree_points_to_parents_and_marks_the_chain() {
        let m = render(&examples()[0]).unwrap();
        assert!(m.starts_with("flowchart RL\n"));
        // A block with one payload says it in its box, and a child points at the box.
        assert!(m.contains("  b_A[\"A · slot 10 · FULL\nsends payload H\"]\n"), "{m}");
        assert!(m.contains("  b_A --> b_P\n") && !m.contains("b_A_full"));
        // The head is gold; its ancestors are the canonical chain without the agent saying so.
        assert!(m.contains("class b_D head") && m.contains("class b_A canon") && m.contains("class b_P canon"));
        assert!(m.contains("class b_C attacker") && !m.contains("class b_C canon"));
        // The wrong link is dotted and red. Edges count from 0: the 3 parent edges come
        // first, so it is edge 3.
        assert!(m.contains("  b_C -. \"bid points at H\" .-> b_A\n"));
        assert_eq!(m.lines().filter(|l| l.contains("-->") || l.contains(".->")).position(|l| l.contains("bid points at H")), Some(3));
        assert!(m.contains("linkStyle 3 stroke:#e5928a"), "{m}");
    }

    #[test]
    fn a_block_with_both_payloads_gets_two_payload_nodes() {
        let d = json!({"kind": "block_tree", "blocks": [
            {"id": "A", "slot": 1, "parent": null, "payload": "both"},
            {"id": "B", "slot": 2, "parent": "A", "parent_payload": "empty"},
            {"id": "C", "slot": 3, "parent": "A", "parent_payload": "full", "status": "head"}
        ], "links": [{"from": "B", "to": "C", "style": "wrong"}]});
        let m = render(&d).unwrap();
        assert!(m.contains("  b_A_full([\"FULL\"])\n  b_A_full --> b_A\n  b_A_empty([\"EMPTY\"])\n  b_A_empty --> b_A\n"), "{m}");
        assert!(m.contains("  b_B --> b_A_empty\n  b_C --> b_A_full\n"));
        assert!(m.contains("class b_A_full full") && m.contains("class b_A_empty empty"));
        // 2 payload edges and 2 parent edges come first.
        assert!(m.contains("linkStyle 4 stroke"), "{m}");
    }

    #[test]
    fn docs_follow_the_order_of_kinds_and_skip_unknown_names() {
        let all = docs(&KINDS);
        let at: Vec<usize> = KINDS.iter().map(|k| all.find(&format!("  - `{k}`")).unwrap()).collect();
        assert!(at.windows(2).all(|w| w[0] < w[1]), "{at:?}");
        assert_eq!(docs(&["states", "block_tree", "pie"]), docs(&["block_tree", "states"]));
        assert!(!docs(&["states"]).contains("block_tree") && docs(&[]).is_empty());
    }

    #[test]
    fn the_example_in_the_prompt_draws() {
        let p = &docs(&KINDS);
        let at = p.find("For example, block B").and_then(|n| p[n..].find('`').map(|k| n + k + 1)).expect("the prompt has a block_tree example");
        let ex = &p[at..p[at..].find('`').map(|n| at + n).unwrap()];
        let d: Value = serde_json::from_str(ex).expect("the example is JSON");
        let m = render(&d).unwrap();
        assert!(m.contains("class b_B orphaned") && m.contains("class b_C head") && m.contains("40% · +boost"), "{m}");
    }

    #[test]
    fn the_same_data_gives_the_same_text() {
        for ex in examples() {
            assert_eq!(render(&ex), render(&ex.clone()));
        }
    }

    #[test]
    fn every_problem_comes_back_at_once() {
        let d = json!({"kind": "block_tree", "blocks": [
            {"id": "A", "slot": 5, "parent": "Z"},
            {"id": "end", "slot": 4, "parent": "A", "parent_payload": "full", "status": "head"},
            {"id": "Q", "parent": null, "status": "sideways", "label": "x".repeat(41)},
            {"id": "Q", "parent": null},
            {"id": "1x", "parent": null, "status": "head"}
        ]});
        let e = render(&d).unwrap_err().join("\n");
        for want in [
            "`parent` \"Z\" is not an id",
            "id Q is used twice",
            "block end has slot 4, not after its parent A at slot 5",
            "`parent_payload` \"full\" needs block A",
            "`status` is \"sideways\"",
            "longer than 40 characters",
            "\"1x\" must be a letter",
            "2 blocks have status head",
        ] {
            assert!(e.contains(want), "missing {want:?} in\n{e}");
        }
    }

    #[test]
    fn a_loop_of_parents_and_a_bad_ancestor_are_refused() {
        let d = json!({"kind": "block_tree", "blocks": [{"id": "R", "parent": null}, {"id": "A", "parent": "B"}, {"id": "B", "parent": "A"}]});
        assert!(render(&d).unwrap_err().iter().any(|e| e.contains("loop")));
        let d = json!({"kind": "block_tree", "blocks": [{"id": "R", "parent": null, "status": "invalid"}, {"id": "H", "parent": "R", "status": "head"}]});
        assert!(render(&d).unwrap_err().iter().any(|e| e.contains("block R is invalid, but it is an ancestor of the head H")));
    }

    #[test]
    fn labels_cannot_break_out_of_mermaid() {
        let d = json!({"kind": "block_tree", "blocks": [{"id": "A", "parent": null, "label": "a\"] --> x; click A call(1) %%"}]});
        let m = render(&d).unwrap();
        assert!(m.contains("  b_A[\"A\na#quot;] --#gt; x#59; click A call(1) %%\"]\n"), "{m}");
        assert!(render(&json!({"kind": "block_tree", "blocks": [{"id": "A", "parent": null, "label": "two\nlines"}]})).is_err());
    }

    #[test]
    fn message_flow_numbers_and_marks_wrong_steps() {
        let m = render(&examples()[1]).unwrap();
        assert!(m.starts_with("sequenceDiagram\n  autonumber\n  participant a_B as Builder\n"));
        assert!(m.contains("  a_B->>a_P: bid (SignedExecutionPayloadBid)\n"));
        assert!(m.contains("  rect rgba(229, 146, 138, 0.16)\n    a_B-xa_N: payload envelope\n    Note over a_B,a_N: never sent\n  end\n"), "{m}");
        let bad = json!({"kind": "message_flow", "actors": [{"id": "A"}], "steps": [{"from": "A", "to": "Q", "msg": ""}]});
        let e = render(&bad).unwrap_err().join("\n");
        assert!(e.contains("step 1: `to` \"Q\"") && e.contains("step 1: `msg` is empty"), "{e}");
    }

    #[test]
    fn a_message_flow_says_which_step_owns_each_note_and_box() {
        let ex = &examples()[1];
        // Step 3 has the note and the red box.
        assert_eq!(play(ex), Some(json!({"steps": 3, "notes": [3], "boxes": [3]})));
        let d = json!({"kind": "message_flow", "actors": [{"id": "A"}, {"id": "B"}], "steps": [
            {"from": "A", "to": "B", "msg": "one", "note": "n1"}, {"from": "B", "to": "A", "msg": "two", "wrong": true},
            {"from": "A", "to": "B", "msg": "three", "note": " "}, {"from": "A", "to": "B", "msg": "four", "note": "n4", "wrong": true}]});
        assert_eq!(play(&d), Some(json!({"steps": 4, "notes": [1, 4], "boxes": [2, 4]})));
        assert_eq!(play(&d), play(&d.clone()));
        // Other kinds, a broken diagram and one step do not play.
        assert!(play(&examples()[0]).is_none() && play(&json!({"kind": "message_flow"})).is_none());
        assert!(play(&json!({"kind": "message_flow", "actors": [{"id": "A"}], "steps": [{"from": "A", "to": "A", "msg": "x"}]})).is_none());
        // A guide step with a message_flow gets its map; the agent cannot set one.
        let mut g = json!({"steps": [{"id": "s1", "title": "t", "diagram": ex.clone(), "mermaid_play": {"steps": 99}}]});
        assert!(apply(&mut g).is_empty());
        assert_eq!(g["steps"][0]["mermaid_play"], json!({"steps": 3, "notes": [3], "boxes": [3]}));
    }

    #[test]
    fn states_must_all_be_reachable() {
        let m = render(&examples()[2]).unwrap();
        assert!(m.contains("  [*] --> s_PEND\n  s_PEND --> s_FULL: payload verified\n"));
        let d = json!({"kind": "states", "initial": "A", "states": [{"id": "A"}, {"id": "B"}], "transitions": []});
        assert!(render(&d).unwrap_err().iter().any(|e| e.contains("state B cannot be reached")));
    }

    #[test]
    fn checkpoint_votes_go_forward() {
        let m = render(&examples()[3]).unwrap();
        assert!(m.contains("  c_B -. \"70%\" .-> c_C\n") && m.contains("class c_A finalized"));
        let d = json!({"kind": "checkpoints", "checkpoints": [{"id": "A", "epoch": 2, "parent": null}, {"id": "B", "epoch": 1, "parent": "A"}], "votes": [{"source": "A", "target": "B"}]});
        let e = render(&d).unwrap_err().join("\n");
        assert!(e.contains("not after its parent") && e.contains("source at epoch 2 must be before the target at epoch 1"), "{e}");
    }

    #[test]
    fn slot_timeline_is_a_time_axis_with_a_lane_per_actor() {
        let m = render(&examples()[4]).unwrap();
        let lines: Vec<&str> = m.lines().map(str::trim).collect();
        assert_eq!(lines, [
            "gantt", "dateFormat x", "axisFormat %-Ss", "tickInterval 1second", "todayMarker off",
            "section Slot", "slot · 12s : done, t_slot, 0, 12000",
            "attestation deadline · 3s : milestone, active, t_d0, 3000, 3000",
            "attestation deadline · 3s : vert, t_m0, 3000, 3000",
            "PTC deadline · 9s : milestone, active, t_d1, 9000, 9000",
            "PTC deadline · 9s : vert, t_m1, 9000, 9000",
            "section Proposer", "block B arrives · 0.4s : milestone, t_e0, 400, 400",
            "section Builder", "builds the payload · 1s–2.5s : t_e1, 1000, 2500",
            "envelope arrives · 9.4s : milestone, crit, t_e2, 9400, 9400",
        ]);
        // A ":" in a label would end the task's name.
        let d = json!({"kind": "slot_timeline", "events": [{"at_ms": 0, "actor": "PTC: votes", "label": "a: b"}]});
        let m = render(&d).unwrap();
        assert!(m.contains("section PTC\u{2236} votes") && m.contains("a\u{2236} b · 0s"), "{m}");
        let d = json!({"kind": "slot_timeline", "events": [{"at_ms": 13000, "label": "x"}]});
        assert!(render(&d).unwrap_err().iter().any(|e| e.contains("from 0 to 12000")));
        let d = json!({"kind": "slot_timeline", "events": [{"at_ms": 5000, "end_ms": 4000, "label": "x"}]});
        assert!(render(&d).unwrap_err().iter().any(|e| e.contains("`end_ms` must be")));
    }

    #[test]
    fn apply_draws_good_diagrams_and_drops_bad_ones() {
        let mut g = json!({"steps": [
            {"id": "s1", "title": "t", "diagram": examples()[0].clone(), "mermaid": "graph TD; evil"},
            {"id": "s2", "title": "t", "diagram": {"kind": "pie"}},
            {"id": "s3", "title": "t", "mermaid": "graph TD; evil"}
        ]});
        let errs = apply(&mut g);
        assert!(g["steps"][0]["mermaid"].as_str().unwrap().starts_with("flowchart RL"));
        assert!(g["steps"][1].get("diagram").is_none() && g["steps"][1].get("mermaid").is_none());
        assert!(g["steps"][2].get("mermaid").is_none(), "only the hub sets mermaid");
        assert_eq!(errs.len(), 1);
        assert!(errs[0].starts_with("step s2 diagram: `kind` must be one of"));
    }

    #[test]
    fn random_input_never_panics() {
        // A small fixed generator: the same cases each run.
        let mut seed: u64 = 0x5eed;
        let mut next = |n: u64| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed % n
        };
        let ids = ["A", "B", "C", "end", "", "1", "A.full", "B.empty"];
        let pick = |k: u64| ids[k as usize % ids.len()];
        for _ in 0..3000 {
            let kind = KINDS[next(5) as usize];
            let n = next(5);
            let items: Vec<Value> = (0..n)
                .map(|_| {
                    let payload = ["full", "empty", "both", "x"][next(4) as usize];
                    let pp = ["full", "empty"][next(2) as usize];
                    let status = BLOCK_STATUS[next(6) as usize];
                    json!({"id": pick(next(8)), "parent": if next(3) == 0 { Value::Null } else { json!(pick(next(8))) },
                        "slot": next(6), "epoch": next(6), "payload": payload,
                        "parent_payload": pp, "status": status,
                        "from": pick(next(8)), "to": pick(next(8)), "msg": "m", "label": "l\"", "at_ms": next(14000),
                        "source": pick(next(8)), "target": pick(next(8)), "state": "justified"})
                })
                .collect();
            let d = json!({"kind": kind, "blocks": items, "actors": items, "steps": items, "states": items, "transitions": items,
                "initial": pick(next(8)), "checkpoints": items, "votes": items, "links": items, "marks": items, "events": items});
            if let Ok(m) = render(&d) {
                // Every label is quoted and escaped: no raw quote inside a label.
                for l in m.lines() {
                    assert!(!l.contains("l\""), "{l}");
                }
            }
        }
    }
}
