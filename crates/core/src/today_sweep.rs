//! Check what is already done (SPEC 39.14). A row of Today that GitHub's state can
//! not clear by itself (an issue that asked you long ago, a report with no owner, a
//! thread that waits on the team) can still be done: a PR merged that fixes it, you
//! answered it, or it was closed. This module reads that evidence from GitHub, finds
//! the sure cases, and asks Claude about the rest. Only a clear yes marks a row Done.
//!
//! It also finds your Switchboard tasks whose GitHub links are all merged or closed.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// A PR that names the issue: it mentions it, or links it to close it.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct RefPr {
    pub repo: String,
    pub number: u64,
    pub title: String,
    /// OPEN, CLOSED or MERGED.
    pub state: String,
    pub merged_at: u64,
    pub author: String,
    /// The PR says it closes the issue ("Fixes #…"), or is linked to close it.
    pub closes: bool,
}

/// What GitHub says about one issue or PR now.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct Evidence {
    pub repo: String,
    pub number: u64,
    /// `issue` or `pr`.
    pub kind: String,
    pub title: String,
    /// OPEN, CLOSED or MERGED.
    pub state: String,
    /// For a closed issue: COMPLETED, NOT_PLANNED, DUPLICATE or empty.
    pub reason: String,
    /// Your newest comment on it, 0 for none.
    pub my_comment: u64,
    /// The newest comment of someone else, 0 for none.
    pub their_comment: u64,
    pub prs: Vec<RefPr>,
}

/// The GraphQL query of one issue or PR, with its comments and the PRs that name it.
pub fn query() -> &'static str {
    "query($o: String!, $n: String!, $num: Int!) { repository(owner: $o, name: $n) { issueOrPullRequest(number: $num) { \
     __typename \
     ... on Issue { state stateReason title comments(last: 30) { nodes { author { login } createdAt } } \
       timelineItems(last: 40, itemTypes: [CROSS_REFERENCED_EVENT, CONNECTED_EVENT]) { nodes { __typename \
         ... on CrossReferencedEvent { willCloseTarget source { ... on PullRequest { number title state mergedAt author { login } repository { nameWithOwner } } } } \
         ... on ConnectedEvent { subject { ... on PullRequest { number title state mergedAt author { login } repository { nameWithOwner } } } } } } } \
     ... on PullRequest { state title comments(last: 30) { nodes { author { login } createdAt } } } } } }"
}

fn t(v: &Value) -> u64 {
    v.as_str().and_then(crate::chat::epoch).unwrap_or(0)
}

fn s(v: &Value) -> String {
    v.as_str().unwrap_or("").to_owned()
}

fn nodes(v: &Value) -> impl Iterator<Item = &Value> {
    v["nodes"].as_array().into_iter().flatten().filter(|n| !n.is_null())
}

fn ref_pr(p: &Value, closes: bool) -> Option<RefPr> {
    let number = p["number"].as_u64()?;
    let merged_at = t(&p["mergedAt"]);
    let state = if merged_at > 0 { "MERGED".to_owned() } else { s(&p["state"]) };
    Some(RefPr { repo: s(&p["repository"]["nameWithOwner"]), number, title: s(&p["title"]), state, merged_at, author: s(&p["author"]["login"]), closes })
}

/// The evidence from the query's answer. `me` is your login.
pub fn parse(data: &Value, repo: &str, number: u64, me: &str) -> Option<Evidence> {
    let n = &data["repository"]["issueOrPullRequest"];
    let kind = match n["__typename"].as_str()? {
        "Issue" => "issue",
        "PullRequest" => "pr",
        _ => return None,
    };
    let mine = |c: &Value| c["author"]["login"].as_str().is_some_and(|l| l.eq_ignore_ascii_case(me));
    let comments: Vec<&Value> = nodes(&n["comments"]).collect();
    let my_comment = comments.iter().filter(|c| mine(c)).map(|c| t(&c["createdAt"])).max().unwrap_or(0);
    let their_comment = comments.iter().filter(|c| !mine(c)).map(|c| t(&c["createdAt"])).max().unwrap_or(0);
    let mut prs: Vec<RefPr> = vec![];
    for e in nodes(&n["timelineItems"]) {
        let got = match e["__typename"].as_str() {
            Some("CrossReferencedEvent") => ref_pr(&e["source"], e["willCloseTarget"].as_bool().unwrap_or(false)),
            Some("ConnectedEvent") => ref_pr(&e["subject"], true),
            _ => None,
        };
        if let Some(p) = got {
            match prs.iter_mut().find(|x| x.repo == p.repo && x.number == p.number) {
                Some(x) => x.closes |= p.closes,
                None => prs.push(p),
            }
        }
    }
    Some(Evidence { repo: repo.to_owned(), number, kind: kind.into(), title: s(&n["title"]), state: s(&n["state"]), reason: s(&n["stateReason"]), my_comment, their_comment, prs })
}

/// The cases that need no judgement: it is closed or merged. Gives the reason, in
/// words for the Done list.
pub fn sure(e: &Evidence) -> Option<String> {
    match (e.kind.as_str(), e.state.as_str()) {
        ("pr", "MERGED") => Some("It merged.".into()),
        ("pr", "CLOSED") => Some("It was closed.".into()),
        ("issue", "CLOSED") => {
            let fix = e.prs.iter().find(|p| p.state == "MERGED" && p.closes);
            Some(match (fix, e.reason.as_str()) {
                (Some(p), _) => format!("Closed: #{} fixed it.", p.number),
                (None, "NOT_PLANNED") => "Closed as not planned.".into(),
                (None, "DUPLICATE") => "Closed as a duplicate.".into(),
                _ => "It was closed.".into(),
            })
        }
        _ => None,
    }
}

/// An open row is worth a question to Claude only when something points to done:
/// a merged PR names it, or you wrote after it asked you (`asked`, 0 for not known)
/// and nobody wrote after you.
pub fn worth_asking(e: &Evidence, asked: u64) -> bool {
    e.state == "OPEN" && (e.prs.iter().any(|p| p.state == "MERGED") || (e.my_comment > asked && e.my_comment >= e.their_comment))
}

/// One row for Claude: the Today line, and the evidence.
pub struct Ask<'a> {
    pub line: &'a str,
    pub asked: u64,
    pub e: &'a Evidence,
}

pub fn key(repo: &str, number: u64) -> String {
    format!("{}#{number}", repo.to_lowercase())
}

fn day(t: u64) -> String {
    if t == 0 {
        return "never".into();
    }
    crate::hub_today::ymd(t)
}

/// The prompt: each row with what GitHub says, and the rule for a clear yes.
pub fn prompt(rows: &[Ask]) -> String {
    let mut p = String::from(
        "Some rows of my Today list may be done already. For each row below, say whether it is clearly done, from the evidence given. \
         Done means: a merged PR does what the row asks (fixes the issue, adds the feature, answers the question), or my last comment already \
         answered what was asked and nobody asked again. A PR that only mentions the issue, or a PR that is still open, is not enough. When you are \
         not sure, it is not done.\n\nAnswer with JSON only: {\"items\": [{\"row\": \"owner/repo#123\", \"done\": true, \"why\": \"one short plain sentence, \
         for example: #9811 merged and adds this.\"}]}. List only the rows that are done.\n\n",
    );
    for r in rows {
        let e = r.e;
        p.push_str(&format!("Row {}: {} \"{}\". Today says: {}\n", key(&e.repo, e.number), e.kind, e.title, r.line));
        p.push_str(&format!("  Asked of me on {}. My last comment: {}. Their last comment: {}.\n", day(r.asked), day(e.my_comment), day(e.their_comment)));
        for pr in &e.prs {
            p.push_str(&format!(
                "  PR {}#{} by {}, {}{}{}: \"{}\"\n",
                pr.repo,
                pr.number,
                pr.author,
                pr.state.to_lowercase(),
                if pr.merged_at > 0 { format!(" on {}", day(pr.merged_at)) } else { String::new() },
                if pr.closes { ", says it closes this" } else { ", mentions this" },
                pr.title
            ));
        }
    }
    p
}

/// The rows Claude says are done, with why. Rows it does not know, or a "done" that
/// is not `true`, are left out.
pub fn answer(text: &str, rows: &[Ask]) -> Result<Vec<(String, String)>, String> {
    let (a, b) = (text.find('{'), text.rfind('}'));
    let (Some(a), Some(b)) = (a, b) else { return Err("Claude gave no JSON.".into()) };
    if b < a {
        return Err("Claude gave no JSON.".into());
    }
    let v: Value = serde_json::from_str(&text[a..=b]).map_err(|e| format!("Claude's JSON did not read: {e}"))?;
    let known: std::collections::HashSet<String> = rows.iter().map(|r| key(&r.e.repo, r.e.number)).collect();
    let mut out = vec![];
    for it in v["items"].as_array().into_iter().flatten() {
        let row = it["row"].as_str().unwrap_or("").trim().trim_start_matches("https://github.com/").replace("/pull/", "#").replace("/issues/", "#").to_lowercase();
        if it["done"] != true || !known.contains(&row) || out.iter().any(|(k, _)| k == &row) {
            continue;
        }
        let why: String = it["why"].as_str().unwrap_or("").trim().chars().take(200).collect();
        out.push((row, if why.is_empty() { "Claude found it done.".into() } else { why }));
    }
    Ok(out)
}

/// A GitHub issue or PR link of a task: `(owner/repo, number)`.
pub fn link_of(link: &str) -> Option<(String, u64)> {
    let rest = link.trim().strip_prefix("https://github.com/")?;
    let mut parts = rest.split(['/', '#', '?']);
    let (owner, repo, kind, n) = (parts.next()?, parts.next()?, parts.next()?, parts.next()?);
    let word = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    if !word(owner) || !word(repo) || !matches!(kind, "pull" | "issues") {
        return None;
    }
    Some((format!("{owner}/{repo}"), n.parse().ok()?))
}

/// A task is done when it has GitHub links and every one is merged or closed. Gives
/// the note to add to it.
pub fn task_done(links: &[(String, u64)], ev: &[Evidence]) -> Option<String> {
    if links.is_empty() {
        return None;
    }
    let mut words = vec![];
    for (repo, n) in links {
        let e = ev.iter().find(|e| e.repo.eq_ignore_ascii_case(repo) && e.number == *n)?;
        match e.state.as_str() {
            "MERGED" => words.push(format!("#{n} merged")),
            "CLOSED" => words.push(format!("#{n} was closed")),
            _ => return None,
        }
    }
    Some(format!("Done by Switchboard: {}.", words.join(", ")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn issue(state: &str, reason: &str, comments: Value, timeline: Value) -> Value {
        json!({ "repository": { "issueOrPullRequest": { "__typename": "Issue", "state": state, "stateReason": reason, "title": "Batch checks",
            "comments": { "nodes": comments }, "timelineItems": { "nodes": timeline } } } })
    }
    fn pr_ref(n: u64, state: &str, merged: Option<&str>, closes: bool) -> Value {
        json!({ "__typename": "CrossReferencedEvent", "willCloseTarget": closes, "source": { "number": n, "title": format!("PR {n}"), "state": state,
            "mergedAt": merged, "author": { "login": "ann" }, "repository": { "nameWithOwner": "sigp/lighthouse" } } })
    }

    #[test]
    fn evidence_reads_comments_and_the_prs_that_name_it() {
        let data = issue(
            "OPEN",
            "",
            json!([{ "author": { "login": "Me" }, "createdAt": "2026-01-10T00:00:00Z" }, { "author": { "login": "bob" }, "createdAt": "2026-01-05T00:00:00Z" }, null]),
            json!([pr_ref(9, "MERGED", Some("2026-01-12T00:00:00Z"), false), pr_ref(9, "MERGED", Some("2026-01-12T00:00:00Z"), true), pr_ref(10, "OPEN", None, false), { "__typename": "ConnectedEvent", "subject": { "number": 11, "state": "CLOSED", "repository": { "nameWithOwner": "sigp/lighthouse" } } }]),
        );
        let e = parse(&data, "sigp/lighthouse", 1, "me").unwrap();
        assert_eq!((e.kind.as_str(), e.state.as_str()), ("issue", "OPEN"));
        assert!(e.my_comment > e.their_comment && e.their_comment > 0);
        assert_eq!(e.prs.len(), 3, "one row for each PR");
        assert!(e.prs[0].closes && e.prs[0].state == "MERGED", "a closing link on either event counts");
        assert!(e.prs[2].closes, "a connected PR closes it");
        assert!(parse(&json!({ "repository": null }), "a/b", 1, "me").is_none());
    }

    #[test]
    fn sure_cases_are_closed_or_merged() {
        let mut e = Evidence { kind: "issue".into(), state: "CLOSED".into(), ..Default::default() };
        assert_eq!(sure(&e).as_deref(), Some("It was closed."));
        e.reason = "NOT_PLANNED".into();
        assert_eq!(sure(&e).as_deref(), Some("Closed as not planned."));
        e.prs.push(RefPr { number: 9, state: "MERGED".into(), closes: true, ..Default::default() });
        assert_eq!(sure(&e).as_deref(), Some("Closed: #9 fixed it."));
        e.state = "OPEN".into();
        assert_eq!(sure(&e), None, "an open issue is never sure");
        let p = Evidence { kind: "pr".into(), state: "MERGED".into(), ..Default::default() };
        assert_eq!(sure(&p).as_deref(), Some("It merged."));
    }

    #[test]
    fn only_rows_with_a_hint_go_to_claude() {
        let mut e = Evidence { kind: "issue".into(), state: "OPEN".into(), ..Default::default() };
        assert!(!worth_asking(&e, 100), "no evidence: not worth a run");
        e.prs.push(RefPr { state: "OPEN".into(), ..Default::default() });
        assert!(!worth_asking(&e, 100), "an open PR is no evidence");
        e.my_comment = 200;
        assert!(worth_asking(&e, 100), "you wrote after it asked you");
        e.their_comment = 300;
        assert!(!worth_asking(&e, 100), "and they wrote again after you");
        e.prs.push(RefPr { state: "MERGED".into(), ..Default::default() });
        assert!(worth_asking(&e, 100), "a merged PR names it");
    }

    #[test]
    fn claude_answer_keeps_only_clear_yes_for_known_rows() {
        let e1 = Evidence { repo: "sigp/lighthouse".into(), number: 1914, kind: "issue".into(), ..Default::default() };
        let e2 = Evidence { repo: "sigp/lighthouse".into(), number: 7966, kind: "issue".into(), ..Default::default() };
        let rows = [Ask { line: "jimmy asked you.", asked: 0, e: &e1 }, Ask { line: "x", asked: 0, e: &e2 }];
        let p = prompt(&rows);
        assert!(p.contains("Row sigp/lighthouse#1914") && p.contains("When you are not sure, it is not done."));
        let text = r##"Here: {"items": [{"row": "https://github.com/sigp/lighthouse/issues/1914", "done": true, "why": "#9811 merged and adds this."},
            {"row": "sigp/lighthouse#7966", "done": false, "why": "no"}, {"row": "other/repo#1", "done": true}, {"row": "sigp/lighthouse#1914", "done": true}]}"##;
        assert_eq!(answer(text, &rows).unwrap(), vec![("sigp/lighthouse#1914".to_owned(), "#9811 merged and adds this.".to_owned())]);
        assert!(answer("no json", &rows).is_err());
    }

    #[test]
    fn a_task_is_done_when_all_its_links_are() {
        assert_eq!(link_of("https://github.com/sigp/lighthouse/pull/10510#discussion"), Some(("sigp/lighthouse".into(), 10510)));
        assert_eq!(link_of("https://github.com/sigp/lighthouse/issues/7"), Some(("sigp/lighthouse".into(), 7)));
        assert_eq!(link_of("https://github.com/sigp/lighthouse/tree/main"), None);
        assert_eq!(link_of("https://example.com/a/b/pull/1"), None);
        let ev = |n, state: &str| Evidence { repo: "sigp/lighthouse".into(), number: n, state: state.into(), ..Default::default() };
        let links = vec![("sigp/lighthouse".to_owned(), 1), ("sigp/lighthouse".to_owned(), 2)];
        assert_eq!(task_done(&links, &[ev(1, "MERGED"), ev(2, "CLOSED")]).as_deref(), Some("Done by Switchboard: #1 merged, #2 was closed."));
        assert_eq!(task_done(&links, &[ev(1, "MERGED"), ev(2, "OPEN")]), None);
        assert_eq!(task_done(&links, &[ev(1, "MERGED")]), None, "a link with no answer keeps it open");
        assert_eq!(task_done(&[], &[]), None, "a task with no links is never done by this");
    }
}
