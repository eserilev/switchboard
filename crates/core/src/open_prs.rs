//! The open PRs of the repos you follow (SPEC 42.2, the PRs tab of the phone). One
//! GitHub search, read only. The repos are Today's `only` and its jobs' repos.

use serde::Serialize;
use serde_json::{json, Value};

/// How many PRs one search gives, newest update first.
pub const MAX: u32 = 50;

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct OpenPr {
    pub repo: String,
    pub number: u64,
    pub title: String,
    pub url: String,
    pub author: String,
    pub draft: bool,
    /// Seconds since the Unix epoch.
    pub updated: u64,
    /// `APPROVED`, `CHANGES_REQUESTED`, `REVIEW_REQUIRED`, or empty.
    pub decision: String,
    pub additions: u64,
    pub deletions: u64,
    /// The open review of this PR in Switchboard, if one is open.
    pub review: Option<String>,
}

/// The search text: every repo, open PRs only, the newest update first.
pub fn search(repos: &[String]) -> Option<String> {
    let names: Vec<&str> = repos.iter().map(|r| r.trim()).filter(|r| is_repo(r)).collect();
    if names.is_empty() {
        return None;
    }
    let mut q = String::from("is:pr is:open archived:false sort:updated-desc");
    for r in names {
        q.push_str(" repo:");
        q.push_str(r);
    }
    Some(q)
}

/// `owner/name` with GitHub's characters only, so no word of the search comes from elsewhere.
pub fn is_repo(r: &str) -> bool {
    let mut parts = r.split('/');
    let ok = |p: &str| !p.is_empty() && p.len() <= 100 && p.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')) && p != "." && p != "..";
    matches!((parts.next(), parts.next(), parts.next()), (Some(o), Some(n), None) if ok(o) && ok(n))
}

pub fn query() -> String {
    format!(
        "query($q: String!) {{ search(query: $q, type: ISSUE, first: {MAX}) {{ nodes {{ ... on PullRequest {{ number title url isDraft updatedAt reviewDecision additions deletions author {{ login }} repository {{ nameWithOwner }} }} }} }} }}"
    )
}

/// The PRs of a search answer. A node that is not a PR, or lacks a number, a repo
/// or a link, is left out.
pub fn parse(data: &Value) -> Vec<OpenPr> {
    let nodes = data.pointer("/search/nodes").and_then(Value::as_array).cloned().unwrap_or_default();
    nodes
        .iter()
        .filter_map(|n| {
            let number = n["number"].as_u64()?;
            let repo = n.pointer("/repository/nameWithOwner")?.as_str()?.to_owned();
            let url = n["url"].as_str()?.to_owned();
            Some(OpenPr {
                repo,
                number,
                title: n["title"].as_str().unwrap_or("").to_owned(),
                url,
                author: n.pointer("/author/login").and_then(Value::as_str).unwrap_or("ghost").to_owned(),
                draft: n["isDraft"].as_bool().unwrap_or(false),
                updated: n["updatedAt"].as_str().and_then(crate::chat::epoch).unwrap_or(0),
                decision: n["reviewDecision"].as_str().unwrap_or("").to_owned(),
                additions: n["additions"].as_u64().unwrap_or(0),
                deletions: n["deletions"].as_u64().unwrap_or(0),
                review: None,
            })
        })
        .collect()
}

pub fn vars(q: &str) -> Value {
    json!({ "q": q })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_search_names_each_repo_and_only_real_repo_names() {
        assert_eq!(search(&["sigp/lighthouse".into(), " ethereum-bounty/lighthouse ".into()]).unwrap(), "is:pr is:open archived:false sort:updated-desc repo:sigp/lighthouse repo:ethereum-bounty/lighthouse");
        assert_eq!(search(&[]), None);
        // A name that would add words or flags to the search is left out.
        for bad in ["a/b is:closed", "a", "a/b/c", "/b", "a/", "../x", "a/..", "a/b\"", "a/b repo:x/y", "a b/c", ""] {
            assert!(!is_repo(bad), "{bad}");
        }
        assert_eq!(search(&["a/b is:closed".into()]), None);
        assert!(is_repo("o.k/r_e-po.rs"));
    }

    #[test]
    fn parse_reads_prs_and_skips_what_is_not_one() {
        let data = json!({ "search": { "nodes": [
            { "number": 10675, "title": "Gloas min epochs", "url": "https://github.com/sigp/lighthouse/pull/10675", "isDraft": true,
              "updatedAt": "2026-11-28T10:00:00Z", "reviewDecision": "REVIEW_REQUIRED", "additions": 120, "deletions": 4,
              "author": { "login": "eserilev" }, "repository": { "nameWithOwner": "sigp/lighthouse" } },
            { "number": 7, "url": "u", "repository": { "nameWithOwner": "a/b" }, "author": null },
            {},
            { "title": "no number", "url": "u", "repository": { "nameWithOwner": "a/b" } },
        ] } });
        let v = parse(&data);
        assert_eq!(v.len(), 2);
        assert_eq!((v[0].number, v[0].draft, v[0].author.as_str(), v[0].additions), (10675, true, "eserilev", 120));
        assert_eq!(v[0].updated, crate::chat::epoch("2026-11-28T10:00:00Z").unwrap());
        assert_eq!((v[1].author.as_str(), v[1].title.as_str(), v[1].updated), ("ghost", "", 0));
        assert!(parse(&json!(null)).is_empty() && parse(&json!({ "search": { "nodes": "x" } })).is_empty());
    }

    /// Random JSON never panics parse: only PRs with the three keys come out.
    #[test]
    fn parse_never_panics_on_random_answers() {
        let mut s: u64 = 0x9e37_79b9_7f4a_7c15;
        let mut next = || {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            s
        };
        let leaf = |r: u64| match r % 6 {
            0 => json!(null),
            1 => json!(r % 1000),
            2 => json!(format!("s{}", r % 7)),
            3 => json!(r.is_multiple_of(2)),
            4 => json!([]),
            _ => json!({}),
        };
        for _ in 0..2000 {
            let mut nodes = vec![];
            for _ in 0..(next() % 5) {
                let mut n = serde_json::Map::new();
                for k in ["number", "title", "url", "isDraft", "updatedAt", "author", "repository", "additions"] {
                    if next().is_multiple_of(2) {
                        let v = if k == "repository" && next().is_multiple_of(2) { json!({ "nameWithOwner": leaf(next()) }) } else { leaf(next()) };
                        n.insert(k.into(), v);
                    }
                }
                nodes.push(Value::Object(n));
            }
            // A PR comes out exactly when it has a number, a repo name and a link.
            let want = nodes.iter().filter(|n| n["number"].is_u64() && n.pointer("/repository/nameWithOwner").is_some_and(Value::is_string) && n["url"].is_string()).count();
            let got = parse(&json!({ "search": { "nodes": nodes } }));
            assert_eq!(got.len(), want);
            assert!(got.iter().all(|p| !p.author.is_empty() && p.review.is_none()));
        }
    }
}
