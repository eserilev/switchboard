//! Reviews in the hub (SPEC 11).

use crate::diff::Row;
use crate::hub::Hub;
use crate::now;
use crate::nvim;
use crate::repos;
use crate::base::{self, BaseOption, BaseRule, Fork};
use crate::review::{self, PrInfo, Run, Stream};
use crate::store::{DraftRow, ReviewRow, ThreadRow};
use crate::{connections, coverage, expand};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

pub(crate) struct ReviewState {
    pub row: ReviewRow,
    /// `fetching`, `writing`, `ready`, `updating` or `error`.
    pub status: String,
    pub error: Option<String>,
    pub new_head: Option<String>,
    /// The head that a later round found no file change at: the author rebased or
    /// merged the base branch. That round closed itself. In memory only.
    pub empty_round: Option<String>,
    pub last_poll: u64,
    /// The PR diff that the verified checker works on. Built after the fetch.
    pub model: Option<std::sync::Arc<coverage::DiffModel>>,
    /// Rejected guides in a row, and the last one, for the "Not in the guide" step.
    pub attempts: u32,
    pub proposal: Option<Value>,
    pub coverage: Option<CoverageView>,
    /// The pid of the guide's `claude -p` run while it runs. A close stops it.
    pub run_pid: Option<u32>,
    /// The PR's base branch, for example `unstable`, from the last `gh pr view`. For a
    /// local review: the ref the base came from, for example `upstream/unstable`.
    pub base_ref: Option<String>,
    /// A local review: the base you chose for this review (store version 12).
    pub base_pick: Option<String>,
    /// A local review: the choice the last load used, this review's or the repo's.
    pub base_choice: Option<String>,
    /// A local review: the base ref and why, the refs of the Base menu, and when the
    /// base ref was last fetched (seconds since the epoch).
    pub base_label: Option<String>,
    pub bases: Vec<BaseOption>,
    pub base_fetched: Option<u64>,
    /// A local review (SPEC 11.14): `new` (since Mark reviewed) or `all`.
    pub range: String,
    /// A local review: HEAD of its folder when the view loaded. The head of the view
    /// is a snapshot, so the poll compares HEAD with this.
    pub head_commit: Option<String>,
    /// A local review: Mark reviewed was pressed, so `new` has a start.
    pub reviewed: bool,
    /// A local review: the commit that Mark reviewed was on, and the commits of the
    /// view, newest first (at most `COMMITS_MAX`). In memory only.
    pub reviewed_at: Option<String>,
    pub commits: Vec<CommitLine>,
    /// What the last answer of the Ask pane refers to (SPEC 11.15). In memory only.
    pub mentions: Vec<crate::mentions::Mention>,
    /// The places of the last `review_show` call. In memory only.
    pub show: Option<crate::hub_show::Show>,
    /// The diagrams of the Ask pane (`diagram_show`), newest last. In memory only.
    pub drawn: Vec<crate::hub_show::Drawn>,
    /// A local review: an agent's turn ended while the commits loaded, so one more
    /// snapshot runs when the load ends (`turn_snapshot`).
    pub pending_turn: bool,
    /// The pending review on GitHub (SPEC 11.8.1). In memory only.
    pub sync: crate::hub_sync::SyncRun,
    /// The lenses of the last full guide run, as it read them (SPEC 44.3). An update
    /// resumes that session, so it reads the same folders again with no fetch.
    pub lens_run: Vec<crate::lens::LensRun>,
}

impl ReviewState {
    fn new(row: ReviewRow, status: &str, error: Option<String>) -> ReviewState {
        ReviewState {
            row,
            status: status.into(),
            error,
            new_head: None,
            empty_round: None,
            last_poll: now(),
            model: None,
            attempts: 0,
            proposal: None,
            coverage: None,
            run_pid: None,
            base_ref: None,
            base_pick: None,
            base_choice: None,
            base_label: None,
            bases: vec![],
            base_fetched: None,
            range: "new".into(),
            head_commit: None,
            reviewed: false,
            reviewed_at: None,
            commits: vec![],
            mentions: vec![],
            show: None,
            drawn: vec![],
            pending_turn: false,
            lens_run: vec![],
            sync: Default::default(),
        }
    }
}

/// What a load of a local review fetches first.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Fetch {
    No,
    /// Restart: every remote.
    All,
    /// Update base: only the branch of the base ref.
    Base,
}

/// The error of a background job whose review closed while it ran.
const CLOSED: &str = "the review was closed";

/// What a close did, for the window.
#[derive(Serialize, Clone, Debug, Default)]
pub struct CloseResult {
    /// False when the worktree has changes and you have not chosen yet.
    pub closed: bool,
    /// The changes that a removal would lose.
    pub changes: Vec<String>,
}

/// What a closed round of a PR offers to a new review of it.
#[derive(Serialize, Clone, Debug)]
pub struct Prior {
    pub id: String,
    pub round: u32,
    pub head: String,
    /// The reviews you sent in that round.
    pub sent: usize,
}

/// Rejected guides before the app completes the guide itself.
const MAX_ATTEMPTS: u32 = 3;

/// What the window shows about coverage.
#[derive(Serialize, Clone, Debug, Default)]
pub struct CoverageView {
    pub files: usize,
    pub changed_lines: usize,
    /// True when the verified checker accepted the guide.
    pub accepted: bool,
    /// Changed lines that the app put into "Not in the guide".
    pub missed_lines: usize,
    pub binary: Vec<String>,
    /// Differences between git's and GitHub's counts.
    pub github: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
pub struct ReviewView {
    pub id: String,
    pub url: String,
    pub repo: String,
    pub number: u64,
    pub title: String,
    pub head: String,
    pub base: String,
    pub tree: String,
    /// 1 for a full review; later rounds cover only the changes since `since`.
    pub round: u32,
    pub since: Option<String>,
    pub scope_note: Option<String>,
    pub status: String,
    pub error: Option<String>,
    pub new_head: Option<String>,
    /// Edit mode of the Ask pane (SPEC 11.17).
    pub edit: bool,
    /// A later round at this head had no file change, so it closed (`drop_empty_round`).
    pub empty_round: Option<String>,
    /// The PR's base branch, once a fetch or a poll has read it. For a local review:
    /// the ref the base came from, for example `upstream/unstable`.
    pub base_ref: Option<String>,
    /// A local review: the base ref and why it is the base.
    pub base_label: Option<String>,
    /// A local review: the refs of the Base menu.
    pub bases: Vec<BaseOption>,
    /// A local review: the base you chose (for this review or for the repo), or None
    /// for the usual rule.
    pub base_pick: Option<String>,
    /// A local review: when the base ref was last fetched, in seconds since the epoch.
    pub base_fetched: Option<u64>,
    pub guide: Option<Value>,
    pub steps: Vec<StepState>,
    pub threads: Vec<ThreadView>,
    pub pins: Vec<crate::store::PinRow>,
    pub drafts: Vec<DraftRow>,
    /// The review summary you write before you send the review.
    pub summary: String,
    /// The reviews sent to GitHub, oldest first.
    pub posted: Vec<crate::store::PostedRow>,
    pub coverage: Option<CoverageView>,
    /// `pr` or `local` (SPEC 11.11).
    pub kind: String,
    /// For `local`: the agent pane.
    pub pane: Option<String>,
    /// The take notes you dismissed, by their key (`take_key` in review.js).
    pub dismissed: Vec<String>,
    /// A local review: `new` or `all` (SPEC 11.14).
    pub range: String,
    /// A local review: Mark reviewed was pressed, so `new` has a start.
    pub reviewed: bool,
    /// A local review: the commit that Mark reviewed was on.
    pub reviewed_at: Option<String>,
    /// A local review: the commits of the view, newest first.
    pub commits: Vec<CommitLine>,
    /// What the last answer of the Ask pane refers to (SPEC 11.15).
    pub mentions: Vec<crate::mentions::Mention>,
    /// The places of the last `review_show` call.
    pub show: Option<crate::hub_show::Show>,
    /// The diagrams of the Ask pane (SPEC 11.18), newest last.
    pub drawn: Vec<crate::hub_show::Drawn>,
    /// A PR review: its drafts on GitHub, as a pending review (SPEC 11.8.1).
    pub sync: Option<crate::hub_sync::SyncView>,
    /// The lenses of the review, and whether the take is behind them (SPEC 44.4).
    pub lenses: crate::hub_lens::LensView,
}

/// What the window shows before a send: the GitHub account, the head, and where
/// each draft goes. `token` names this exact plan.
#[derive(Serialize, Clone, Debug)]
pub struct PostPreview {
    pub login: String,
    pub plan: crate::post::Plan,
    pub token: String,
    /// The PR head on GitHub when it is newer than the reviewed head. The review then
    /// goes on the reviewed commit.
    pub newer: Option<String>,
}

/// One commit of a local review, for the list in the inspector.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct CommitLine {
    pub id: String,
    pub subject: String,
}

/// A local review lists at most this many commits.
pub const COMMITS_MAX: usize = 30;

#[derive(Serialize, Clone, Debug)]
pub struct StepState {
    pub id: String,
    pub checked: bool,
    pub stale: bool,
}

#[derive(Serialize, Clone, Debug)]
pub struct ThreadView {
    pub id: String,
    pub step: String,
    pub path: Option<String>,
    pub side: Option<String>,
    pub line: Option<u32>,
    pub removed: bool,
    pub busy: bool,
    pub messages: Vec<MessageView>,
}

#[derive(Serialize, Clone, Debug)]
pub struct MessageView {
    pub id: i64,
    pub me: bool,
    pub text: String,
}

#[derive(Deserialize, Debug, Clone)]
pub struct Anchor {
    pub path: String,
    pub side: String,
    pub line: u32,
    #[serde(default)]
    pub text: String,
    /// The head of the diff on screen when you clicked the line.
    #[serde(default)]
    pub head: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct DiffView {
    /// The head of the model that drew these rows. The window refetches a view whose
    /// head is not the review's head, and sends it back with each new anchor.
    pub head: String,
    pub sections: Vec<DiffSection>,
}

/// Every row of one file, with the head of the model that drew them.
#[derive(Serialize, Clone, Debug)]
pub struct FileRows {
    pub head: String,
    pub rows: Vec<Row>,
}

/// The diff of one file in a step, with the step's ranges in it.
#[derive(Serialize, Clone, Debug)]
pub struct DiffSection {
    pub path: String,
    pub old_path: Option<String>,
    pub rows: Vec<Row>,
    /// True when the PR does not change the file and the rows are plain context.
    pub context: bool,
    pub ranges: Vec<coverage::Range>,
    /// Why a file has no lines to show: binary, submodule, rename, mode change.
    pub note: Option<String>,
    /// In a step: the changed lines of the file that the step does not show.
    pub other: Option<OtherChanges>,
}

/// Changed lines of a file outside the current step, and the steps that cover them.
#[derive(Serialize, Clone, Debug)]
pub struct OtherChanges {
    pub lines: usize,
    pub steps: Vec<String>,
}

/// The answer when a click comes from the diff of an older head.
const STALE_VIEW: &str = "The diff on screen is from an older commit. It reloads now; click the line again.";

/// Rows of context around a step's ranges. The ranges already hold some context.
const STEP_CONTEXT: usize = 6;

/// A comment that you write on a line or a range of lines (`review_comment`).
#[derive(Deserialize, Debug, Clone)]
pub struct NewComment {
    pub path: String,
    /// `old` or `new`.
    pub side: String,
    /// The last line. With `start_line`, the comment covers a range.
    pub line: u32,
    #[serde(default)]
    pub start_line: Option<u32>,
    pub text: String,
    /// The head of the diff on screen, and the text of `line` there.
    pub head: String,
    pub line_text: String,
    /// The text came from Claude's take: the draft shows as an agent draft.
    #[serde(default)]
    pub agent: bool,
}

/// One changed file in the Files view.
#[derive(Serialize, Clone, Debug)]
pub struct FileEntry {
    pub path: String,
    pub old_path: Option<String>,
    pub added: usize,
    pub removed: usize,
    pub note: Option<String>,
    /// The ids of the guide steps that cover the file.
    pub steps: Vec<String>,
}

/// The worktree of a review round. Each round has its own, so rounds do not share a checkout.
fn worktree_name(number: u64, round: u32) -> String {
    if round > 1 {
        format!("pr{number}-r{round}")
    } else {
        format!("pr{number}")
    }
}

/// The base of the diff of a round and a note. A first round uses the merge base.
/// A later round starts at the head that the round before reviewed (`review::round_base`).
/// With no new commits since then, the round reviews the whole PR again: you asked
/// for a review, and an empty round helps nobody.
fn scope(f: &review::Fetched, round: u32, since: Option<&str>) -> Res<(String, Option<String>)> {
    match since.filter(|_| round > 1) {
        Some(s) if s == f.head => Ok((f.base.clone(), Some(format!("No new commits since round {}, so this round reviews the whole PR.", round - 1)))),
        Some(s) => review::round_base(&f.tree, s, &f.base, &f.head),
        None => Ok((f.base.clone(), None)),
    }
}

/// Why a file has no lines to show, or `None`.
fn note(f: &coverage::ChangedFile) -> Option<String> {
    if f.binary {
        Some("binary file".to_owned())
    } else if f.submodule {
        Some("submodule".to_owned())
    } else if f.needs_name() {
        Some(match (&f.old_path, &f.new_path) {
            (Some(o), Some(n)) if o != n => format!("renamed from {o}, no line changed"),
            _ => "mode change, no line changed".to_owned(),
        })
    } else {
        None
    }
}

/// The diff section of one file, with no step ranges.
fn section(f: &coverage::ChangedFile) -> DiffSection {
    DiffSection {
        path: f.path().to_owned(),
        old_path: f.old_path.clone(),
        rows: coverage::rows(f, 12),
        context: false,
        ranges: vec![],
        note: note(f),
        other: None,
    }
}

type Res<T> = Result<T, String>;

fn e(x: impl std::fmt::Display) -> String {
    x.to_string()
}

impl Hub {
    pub(crate) fn load_reviews(&self) {
        let rows: Vec<(ReviewRow, Option<String>, Option<String>)> = {
            let store = self.store.lock().unwrap();
            let rows = store.open_reviews().unwrap_or_default();
            rows.into_iter()
                .map(|r| {
                    let range = store.review_range(&r.id).ok().flatten();
                    let pick = store.review_base(&r.id).ok().flatten();
                    (r, range, pick)
                })
                .collect()
        };
        let mut reviews = self.reviews.lock().unwrap();
        for (row, range, pick) in rows {
            // A local review has no guide: it is ready once it has its commits.
            let done = if row.is_local() { !row.head.is_empty() } else { row.guide.is_some() };
            let status = if done { "ready" } else { "error" };
            let error = (!done).then(|| {
                if row.is_local() { "The commits did not load. Use Retry." } else { "The guide was cut off by a restart. It starts again now." }.to_owned()
            });
            let mut st = ReviewState::new(row, status, error);
            st.last_poll = 0;
            // The New or All choice of a local review (SPEC 11.14) survives a restart.
            if let Some(range) = range.filter(|r| r == "new" || r == "all") {
                st.range = range;
            }
            st.base_pick = pick;
            reviews.insert(st.row.id.clone(), st);
        }
        // A PR review with no guide was cut off: a restart of the hub stopped its
        // run. It starts again on its own, a moment after the start (SPEC 11.2).
        let cut: Vec<String> = reviews.values().filter(|r| !r.row.is_local() && r.row.guide.is_none() && r.status == "error").map(|r| r.row.id.clone()).collect();
        drop(reviews);
        if !cut.is_empty() {
            let me = self.me.clone();
            let _ = std::thread::Builder::new().name("sb-review-again".into()).spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(2));
                let Some(hub) = me.upgrade() else { return };
                for id in cut {
                    tracing::info!(target: "sb::review", review = %id, "the guide starts again after a restart");
                    if let Err(err) = hub.review_retry(&id) {
                        tracing::warn!(target: "sb::review", review = %id, %err, "it did not start again");
                    }
                }
            });
        }
        // Once at start: a PR review with drafts or a pending review syncs, so the
        // comments that you wrote before this build go to GitHub too (SPEC 11.8.1).
        let due: Vec<String> = self
            .reviews
            .lock()
            .unwrap()
            .values()
            .filter(|r| !r.row.is_local() && r.status == "ready")
            .map(|r| r.row.id.clone())
            .collect();
        for id in due {
            self.kick_sync_if_drafts(&id);
        }
    }

    /// At start, after `load_reviews`, for each open local review (SPEC 26.1):
    /// - The head ref goes back to the head of the store. A quit during a load can
    ///   leave the ref on a newer snapshot than the saved row, and then `git gc`
    ///   could drop the snapshot that the view shows.
    /// - One turn snapshot: New changes lives in memory only, so work that changed
    ///   before the quit shows again.
    ///
    /// Runs before the window can start a load, so no load races the ref.
    pub(crate) fn start_local(&self) {
        let rows: Vec<(String, String, String)> = self
            .reviews
            .lock()
            .unwrap()
            .values()
            .filter(|r| r.row.is_local() && !r.row.tree.is_empty())
            .map(|r| (r.row.id.clone(), r.row.tree.clone(), r.row.head.clone()))
            .collect();
        let mut trees: Vec<String> = vec![];
        for (id, tree, head) in rows {
            let dir = Path::new(&tree);
            if head.is_empty() || !dir.exists() {
                continue;
            }
            if let Err(err) = repos::git(dir, &["update-ref", &review::snap_ref(&id, "head"), &head]) {
                tracing::warn!(target: "sb::review", review = %id, %err, "the head ref of the view could not be set");
            }
            if !trees.contains(&tree) {
                trees.push(tree);
            }
        }
        for tree in trees {
            self.turn_snapshot(&tree);
        }
    }

    pub fn reviews(&self) -> Vec<ReviewView> {
        let ids: Vec<String> = self.reviews.lock().unwrap().keys().cloned().collect();
        let mut v: Vec<ReviewView> = ids
            .iter()
            .filter_map(|id| self.review_view(id).ok())
            .collect();
        v.sort_by(|a, b| a.id.cmp(&b.id));
        v
    }

    pub fn review_view(&self, id: &str) -> Res<ReviewView> {
        let reviews = self.reviews.lock().unwrap();
        let r = reviews.get(id).ok_or(format!("no review {id}"))?;
        let store = self.store.lock().unwrap();
        let steps = store
            .steps(id)
            .map_err(e)?
            .into_iter()
            .map(|(id, checked, stale)| StepState { id, checked, stale })
            .collect();
        let messages = store.messages(id).map_err(e)?;
        let busy = self.busy_threads();
        let threads = store
            .threads(id)
            .map_err(e)?
            .into_iter()
            .map(|t| ThreadView {
                messages: messages
                    .iter()
                    .filter(|m| m.thread == t.id)
                    .map(|m| MessageView {
                        id: m.id,
                        me: m.me,
                        text: m.text.clone(),
                    })
                    .collect(),
                busy: busy.contains(&t.id),
                id: t.id,
                step: t.step,
                path: t.path,
                side: t.side,
                line: t.line,
                removed: t.removed,
            })
            .collect();
        Ok(ReviewView {
            edit: store.get(&format!("review.edit:{id}")).ok().flatten().as_deref() == Some("1"),
            id: r.row.id.clone(),
            url: r.row.url.clone(),
            repo: r.row.repo.clone(),
            number: r.row.number,
            title: r.row.title.clone(),
            head: r.row.head.clone(),
            base: r.row.base.clone(),
            tree: r.row.tree.clone(),
            round: r.row.round,
            since: r.row.since.clone(),
            scope_note: r.row.scope_note.clone(),
            status: r.status.clone(),
            error: r.error.clone(),
            new_head: r.new_head.clone(),
            empty_round: r.empty_round.clone(),
            base_ref: r.base_ref.clone(),
            base_label: r.base_label.clone(),
            bases: r.bases.clone(),
            base_pick: r.base_choice.clone(),
            base_fetched: r.base_fetched,
            guide: r
                .row
                .guide
                .as_deref()
                .and_then(|g| serde_json::from_str(g).ok()),
            steps,
            threads,
            pins: store.pins(id).map_err(e)?,
            drafts: store.drafts(id).map_err(e)?,
            summary: store.summary(id).map_err(e)?,
            posted: store.posted(id).map_err(e)?,
            coverage: r.coverage.clone(),
            kind: r.row.kind.clone(),
            pane: r.row.pane.clone(),
            dismissed: store.dismissed(id).map_err(e)?,
            range: r.range.clone(),
            reviewed: r.reviewed,
            reviewed_at: r.reviewed_at.clone(),
            commits: r.commits.clone(),
            mentions: r.mentions.clone(),
            show: r.show.clone(),
            drawn: r.drawn.clone(),
            lenses: {
                let guide: Option<Value> = r.row.guide.as_deref().and_then(|g| serde_json::from_str(g).ok());
                let files: Vec<String> = r.model.as_ref().map(|m| m.files.iter().filter_map(|f| f.new_path.clone().or(f.old_path.clone())).collect()).unwrap_or_default();
                crate::hub_lens::view_of(&self.paths, &r.row.repo, r.row.number, &files, guide.as_ref())
            },
            sync: if r.row.is_local() || !self.sync_on() {
                None
            } else {
                Some(crate::hub_sync::view(&r.sync, &store.draft_sync(id).map_err(e)?))
            },
        })
    }

    fn busy_threads(&self) -> Vec<String> {
        BUSY.lock().unwrap().clone()
    }

    pub(crate) fn emit_review(&self, id: &str) {
        if let Ok(v) = self.review_view(id) {
            self.sink.emit("review", json!(v));
        }
    }

    fn set_status(&self, id: &str, status: &str, error: Option<String>) {
        if let Some(r) = self.reviews.lock().unwrap().get_mut(id) {
            r.status = status.into();
            r.error = error;
        }
        self.emit_review(id);
        // A sync waits while the review loads: it runs when the review is ready.
        if status == "ready" {
            self.kick_sync_if_drafts(id);
        }
    }

    /// The check that no run is going and the switch to `status` in one lock: a
    /// double click starts one run, so `run_pid` always names the run a close stops.
    fn claim_run(&self, id: &str, status: &str) -> Res<()> {
        {
            let mut reviews = self.reviews.lock().unwrap();
            let r = reviews.get_mut(id).ok_or(format!("no review {id}"))?;
            if matches!(r.status.as_str(), "fetching" | "writing" | "updating") {
                return Err("the review is still running".into());
            }
            r.status = status.into();
            r.error = None;
        }
        self.emit_review(id);
        Ok(())
    }

    fn save_row(&self, id: &str) {
        let row = self.reviews.lock().unwrap().get(id).map(|r| r.row.clone());
        if let Some(row) = row {
            let _ = self.store.lock().unwrap().save_review(&row, now());
        }
    }

    /// Opens a review from a PR URL. The work runs in the background; `review` events report it.
    /// An error for a local review: the command needs a PR, a guide or GitHub.
    pub(crate) fn pr_only(&self, id: &str) -> Res<()> {
        let local = self.reviews.lock().unwrap().get(id).map(|r| r.row.is_local()).unwrap_or(false);
        if local {
            return Err("This is a review of local commits: it has no PR and no guide.".into());
        }
        Ok(())
    }

    /// Opens a review of the unpushed commits of an agent pane's worktree (SPEC 11.11).
    /// An open local review of the same folder wins. The commits load in the background.
    pub fn review_open_local(&self, pane: &str) -> Res<String> {
        let (tree, repo) = self
            .panes
            .lock()
            .unwrap()
            .iter()
            .find(|p| p.row.id == pane)
            .map(|p| (p.row.tree.clone(), p.row.repo.clone()))
            .ok_or(format!("no pane {pane}"))?;
        let id = self.store.lock().unwrap().next_id("r").map_err(e)?;
        // The check and the insert in one lock: a double click opens one review.
        let mut reviews = self.reviews.lock().unwrap();
        let existing = reviews
            .values_mut()
            .find(|r| r.row.is_local() && review::same_path(Path::new(&r.row.tree), Path::new(&tree)));
        if let Some(r) = existing {
            // The folder can have a new agent pane since the review opened.
            r.row.pane = Some(pane.to_owned());
            let id = r.row.id.clone();
            drop(reviews);
            self.save_row(&id);
            self.emit_review(&id);
            return Ok(id);
        }
        let row = ReviewRow {
            id: id.clone(),
            url: String::new(),
            repo,
            number: 0,
            title: String::new(),
            head: String::new(),
            base: String::new(),
            tree,
            connection: None,
            guide_session: None,
            guide: None,
            round: 1,
            since: None,
            scope_note: None,
            kind: crate::store::LOCAL.into(),
            pane: Some(pane.to_owned()),
        };
        reviews.insert(id.clone(), ReviewState::new(row, "fetching", None));
        drop(reviews);
        self.save_row(&id);
        // The row is "fetching" from its insert: the first load is already claimed,
        // so a Retry now is refused (`claim_local`).
        self.emit_review(&id);
        self.spawn_local(&id, Fetch::No);
        Ok(id)
    }

    /// Reads the range again in the background: a new HEAD, or a Retry. The check
    /// that no load runs and the switch to "fetching" are one lock, so two quick
    /// clicks start one load. With `fetch`, the remotes are fetched first, so the
    /// range uses their branches as they are now.
    fn local_refresh_bg(&self, id: &str, fetch: Fetch) -> Res<()> {
        self.claim_local(id, |_| Ok(()))?;
        self.spawn_local(id, fetch);
        Ok(())
    }

    /// The check that no load runs, `change`, and the switch to "fetching", in one
    /// lock. So a click during a load changes nothing and says so. Any "fetching"
    /// refuses, also with no head yet (a first load, a Retry after an error): two
    /// loads at once can leave the head ref on one snapshot and the row on the
    /// other (SPEC 26.1). `review_open_local` starts its first load with no claim.
    fn claim_local(&self, id: &str, change: impl FnOnce(&mut ReviewState) -> Res<()>) -> Res<()> {
        {
            let mut reviews = self.reviews.lock().unwrap();
            let r = reviews.get_mut(id).ok_or(format!("no review {id}"))?;
            if r.status == "fetching" {
                return Err("the commits are still loading".into());
            }
            change(r)?;
            r.status = "fetching".into();
            r.error = None;
        }
        self.emit_review(id);
        Ok(())
    }

    /// Runs the load that `claim_local` claimed. When a turn ended during it, one
    /// more snapshot runs after it (`turn_snapshot`).
    fn spawn_local(&self, id: &str, fetch: Fetch) {
        let hub = self.arc();
        let rid = id.to_owned();
        std::thread::spawn(move || {
            if let Err(err) = hub.local_refresh(&rid, fetch) {
                hub.set_status(&rid, "error", Some(err));
            }
            let pending = match hub.reviews.lock().unwrap().get_mut(&rid) {
                // A newer load that runs now takes the pending turn itself.
                Some(r) if r.pending_turn && r.status != "fetching" => {
                    r.pending_turn = false;
                    Some(r.row.tree.clone())
                }
                _ => None,
            };
            if let Some(tree) = pending {
                hub.turn_snapshot(&tree);
            }
        });
    }

    /// The commits of a local review: the range rule, then the diff model. The
    /// drafts move to the new head as after a PR update (`load_model`).
    fn local_refresh(&self, id: &str, fetch: Fetch) -> Res<()> {
        let (tree, row_pick, old_ref) = self
            .reviews
            .lock()
            .unwrap()
            .get(id)
            .map(|r| (r.row.tree.clone(), r.base_pick.clone(), r.base_ref.clone()))
            .ok_or("gone")?;
        let dir = Path::new(&tree);
        // A failed fetch (no network, a login prompt) still loads the range, with a note.
        let fetched = match fetch {
            Fetch::No => None,
            Fetch::All => match repos::git(dir, &["fetch", "--all", "--no-tags", "-q"]) {
                Ok(_) => None,
                Err(err) => {
                    tracing::warn!(target: "sb::review", review = id, %err, "fetch of the remotes failed");
                    Some(format!(" The fetch of the remotes failed, so this uses them as they were: {err}"))
                }
            },
            // Update base: only the branch of the base ref.
            Fetch::Base => match old_ref.as_deref() {
                Some(r) => match base::fetch_one(dir, r) {
                    Ok(()) => None,
                    Err(err) => {
                        tracing::warn!(target: "sb::review", review = id, base = r, %err, "fetch of the base failed");
                        Some(format!(" The fetch of {r} failed, so this uses it as it was: {err}"))
                    }
                },
                None => Some(" This base is not a branch of a remote, so there is nothing to fetch.".to_owned()),
            },
        };
        // The base: your choice for this review, else for the repo, else the rules
        // with the parent of a fork. gh runs here, on the load's thread, with no lock.
        let pick = match row_pick {
            Some(p) => Some(p),
            None => match base::repo_root(dir) {
                Some(root) => self.store.lock().unwrap().repo_base(&root).ok().flatten(),
                None => None,
            },
        };
        let rule = BaseRule { pick, fork: self.fork_of(dir) };
        let mut range = review::local_range(dir, &rule)?;
        if let Some(n) = fetched {
            range.note += &n;
        }
        let bases = base::options(dir, &rule, range.base_ref.as_deref());
        let base_fetched = range.base_ref.as_deref().and_then(|r| base::fetched_at(dir, r));
        let (base_ref, base_label) = (range.base_ref.clone(), range.label.clone());
        // The head of the view is the work tree as a commit: the agent's commits and
        // its uncommitted work (SPEC 11.14).
        let snap = review::snapshot(dir)?;
        let work = snap.commit != snap.head;
        let mode = self.reviews.lock().unwrap().get(id).map(|r| r.range.clone()).ok_or(CLOSED)?;
        let reviewed = repos::git(dir, &["rev-parse", "--verify", "-q", &review::snap_ref(id, "reviewed")]).ok();
        let branch = repos::git(dir, &["symbolic-ref", "--short", "-q", "HEAD"]).unwrap_or_default();
        let on = if branch.is_empty() { "a detached HEAD".to_owned() } else { branch };
        let has_reviewed = reviewed.is_some();
        // A snapshot's own parent is the HEAD it was made on.
        let rv_head = reviewed.as_ref().map(|rv| {
            let snapped = repos::git(dir, &["log", "-1", "--format=%s", rv]).unwrap_or_default().starts_with(review::SNAP_SUBJECT);
            if snapped {
                format!("{rv}^")
            } else {
                rv.clone()
            }
        });
        let reviewed_at = rv_head.as_deref().and_then(|h| repos::git(dir, &["rev-parse", "--verify", "-q", &format!("{h}^{{commit}}")]).ok());
        let (base, title, mut note) = match reviewed.filter(|_| mode == "new") {
            Some(rv) => {
                let mut note = "The changes since you marked the work reviewed.".to_owned();
                let rv_head = rv_head.clone().unwrap_or_else(|| rv.clone());
                if repos::git(dir, &["merge-base", "--is-ancestor", &rv_head, &snap.head]).is_err() {
                    note += " HEAD moved off the commit you reviewed (a reset, a rebase or another branch), so this shows the whole difference.";
                }
                (rv, format!("Since you marked reviewed, on {on}"), note)
            }
            None if !range.unpushed && work => (snap.head.clone(), format!("Uncommitted work on {on}"), "No unpushed commits: this shows the uncommitted work.".to_owned()),
            None => {
                let commits = format!("{} commit{}", range.count, if range.count == 1 { "" } else { "s" });
                let title = if work { format!("{commits} and uncommitted work on {on}") } else { format!("{commits} on {on}") };
                (range.base, title, range.note)
            }
        };
        if !snap.skipped.is_empty() {
            note += &format!(" Left out, bigger than {} MB: {}.", review::SNAP_MAX >> 20, snap.skipped.join(", "));
        }
        let commits = commit_lines(dir, &base, &snap.head);
        // The ref keeps the snapshot from `git gc` while the view shows it. Written
        // first, then the row is checked: a close that took the row before the check
        // has maybe dropped the refs already, so this drops them again (no leak).
        repos::git(dir, &["update-ref", &review::snap_ref(id, "head"), &snap.commit])?;
        let open = self.reviews.lock().unwrap().contains_key(id);
        if !open {
            review::drop_snap_refs(dir, id);
            return Err(CLOSED.into());
        }
        match self.reviews.lock().unwrap().get_mut(id) {
            Some(r) => {
                r.row.head = snap.commit;
                r.row.base = base;
                r.row.scope_note = Some(note);
                r.row.title = title;
                r.new_head = None;
                r.head_commit = Some(snap.head);
                r.reviewed = has_reviewed;
                r.reviewed_at = reviewed_at;
                r.commits = commits;
                r.base_ref = base_ref;
                r.base_label = base_label;
                r.bases = bases;
                r.base_fetched = base_fetched;
                r.base_choice = rule.pick;
            }
            None => return Err(CLOSED.into()),
        }
        self.save_row(id);
        self.load_model(id, None)?;
        self.set_status(id, "ready", None);
        Ok(())
    }

    /// Shows `new` (since Mark reviewed) or `all` in a local review (SPEC 11.14).
    pub fn review_range(&self, id: &str, range: &str) -> Res<()> {
        if !matches!(range, "new" | "all") {
            return Err(format!("unknown range {range}"));
        }
        // `claim_local` checks the status first: during a load nothing changes.
        self.claim_local(id, |r| {
            if !r.row.is_local() {
                return Err("Only a review of local work has ranges.".into());
            }
            r.range = range.to_owned();
            Ok(())
        })?;
        let _ = self.store.lock().unwrap().set_review_range(id, range);
        self.spawn_local(id, Fetch::No);
        Ok(())
    }

    /// Sets the base of a local review to `pick`, a branch or a commit, or back to
    /// the usual rule with an empty `pick` (SPEC 11.11). The choice is kept for the
    /// review and for its repo, so every worktree of the repo shares it.
    pub fn review_base(&self, id: &str, pick: &str) -> Res<()> {
        let pick = pick.trim();
        let tree = {
            let reviews = self.reviews.lock().unwrap();
            let r = reviews.get(id).ok_or(format!("no review {id}"))?;
            if !r.row.is_local() {
                return Err("Only a review of local work has a base to choose.".into());
            }
            r.row.tree.clone()
        };
        // git runs with no lock held.
        let dir = Path::new(&tree);
        if !pick.is_empty() {
            base::verify(dir, pick)?;
        }
        let root = base::repo_root(dir);
        let chosen = (!pick.is_empty()).then(|| pick.to_owned());
        self.claim_local(id, |r| {
            r.base_pick = chosen.clone();
            Ok(())
        })?;
        {
            let store = self.store.lock().unwrap();
            let _ = store.set_review_base(id, chosen.as_deref());
            if let Some(root) = &root {
                let _ = store.set_repo_base(root, chosen.as_deref());
            }
        }
        tracing::info!(target: "sb::review", review = id, base = ?chosen, "base chosen");
        self.spawn_local(id, Fetch::No);
        Ok(())
    }

    /// Update base: fetches only the branch of the base ref, then reads the range again.
    pub fn review_base_update(&self, id: &str) -> Res<()> {
        self.claim_local(id, |r| {
            if !r.row.is_local() {
                return Err("Only a review of local work has a base to update.".into());
            }
            Ok(())
        })?;
        self.spawn_local(id, Fetch::Base);
        Ok(())
    }

    /// What GitHub says about the repo of HEAD's remote in `tree`: from memory, else
    /// from the store (for a week), else one `gh api` call. No lock is held during the
    /// call. A failed call is tried again after 10 minutes.
    fn fork_of(&self, tree: &Path) -> Fork {
        const WEEK: u64 = 7 * 24 * 3600;
        let Some(repo) = base::head_github(tree) else { return Fork::Unknown };
        let t = now();
        let mem = FORKS.lock().unwrap().iter().find(|e| e.0 == repo).map(|e| (e.1.clone(), e.2));
        match mem {
            Some((f, at)) if f != Fork::Unknown || t < at + 600 => return f,
            _ => {}
        }
        let key = format!("gh.fork:{repo}");
        let stored = self.store.lock().unwrap().get(&key).ok().flatten();
        let kept = stored.and_then(|s| serde_json::from_str::<(Fork, u64)>(&s).ok()).filter(|(_, at)| t < at + WEEK);
        let (fork, at) = match kept {
            Some(k) => k,
            None => {
                let f = base::gh_fork(&repo).unwrap_or_else(|err| {
                    tracing::info!(target: "sb::review", %repo, %err, "no fork answer from GitHub");
                    Fork::Unknown
                });
                if f != Fork::Unknown {
                    if let Ok(v) = serde_json::to_string(&(&f, t)) {
                        let _ = self.store.lock().unwrap().set(&key, &v);
                    }
                }
                (f, t)
            }
        };
        let mut forks = FORKS.lock().unwrap();
        forks.retain(|e| e.0 != repo);
        forks.push((repo, fork.clone(), at));
        fork
    }

    /// Marks what the view shows as reviewed: the next `new` view starts here.
    pub fn review_mark_reviewed(&self, id: &str) -> Res<()> {
        let mut seen = (String::new(), String::new());
        self.claim_local(id, |r| {
            if !r.row.is_local() || r.row.head.is_empty() {
                return Err("Only a loaded review of local work can be marked reviewed.".into());
            }
            r.range = "new".into();
            seen = (r.row.tree.clone(), r.row.head.clone());
            Ok(())
        })?;
        let (tree, head) = seen;
        let _ = self.store.lock().unwrap().set_review_range(id, "new");
        let dir = Path::new(&tree);
        if let Err(err) = repos::git(dir, &["update-ref", &review::snap_ref(id, "reviewed"), &head]) {
            self.set_status(id, "error", Some(err.clone()));
            return Err(err);
        }
        // As in `local_refresh`: a close that took the row first maybe dropped the refs.
        let open = self.reviews.lock().unwrap().contains_key(id);
        if !open {
            review::drop_snap_refs(dir, id);
            return Err(CLOSED.into());
        }
        tracing::info!(target: "sb::review", review = id, %head, "marked reviewed");
        self.spawn_local(id, Fetch::No);
        Ok(())
    }

    /// After an agent's turn (the Stop hook): when a local review is open on its
    /// folder and the work changed, the review shows New changes. Only there, so
    /// other panes cost nothing. Runs in a thread: the hook waits for nothing.
    /// A turn that ends while the commits load is kept: the load runs this again
    /// when it ends (`spawn_local`).
    pub(crate) fn turn_snapshot(&self, tree: &str) {
        let mut open: Vec<(String, String)> = vec![];
        for r in self.reviews.lock().unwrap().values_mut() {
            if !r.row.is_local() || !review::same_path(Path::new(&r.row.tree), Path::new(tree)) {
                continue;
            }
            if r.status == "ready" {
                open.push((r.row.id.clone(), r.row.head.clone()));
            } else if r.status == "fetching" {
                r.pending_turn = true;
            }
        }
        if open.is_empty() {
            return;
        }
        let hub = self.arc();
        let tree = tree.to_owned();
        std::thread::spawn(move || {
            let dir = Path::new(&tree);
            let Ok(snap) = review::snapshot(dir) else { return };
            let tree_of = |c: &str| repos::git(dir, &["rev-parse", &format!("{c}^{{tree}}")]).ok();
            let now = tree_of(&snap.commit);
            for (id, head) in open {
                if now.is_none() || now == tree_of(&head) {
                    continue;
                }
                let changed = match hub.reviews.lock().unwrap().get_mut(&id) {
                    Some(r) if r.status == "ready" && r.row.head == head => {
                        r.new_head = Some(snap.commit.clone());
                        true
                    }
                    // A load started since: it looks again when it ends.
                    Some(r) if r.status == "fetching" => {
                        r.pending_turn = true;
                        false
                    }
                    _ => false,
                };
                if changed {
                    hub.emit_review(&id);
                }
            }
        });
    }

    /// Puts the comments of a local review into its agent's prompt, as one paste with
    /// no Enter, and keeps them as sent. A stale draft stays: place it again first.
    pub fn review_send_agent(&self, id: &str, note: &str) -> Res<usize> {
        let row = self.reviews.lock().unwrap().get(id).map(|r| r.row.clone()).ok_or("gone")?;
        let pane = row.pane.clone().filter(|_| row.is_local()).ok_or("Send to agent is for a review of local commits.")?;
        let view = self
            .views()
            .into_iter()
            .find(|v| v.id == pane)
            .ok_or("The agent pane is closed. Use Copy all.")?;
        if view.permit.is_some() || view.trust || matches!(view.lamp, crate::lamp::Lamp::Needs | crate::lamp::Lamp::Ended) {
            return Err("The agent is asking you something, or it has ended. Answer it first.".into());
        }
        let drafts: Vec<DraftRow> = self.store.lock().unwrap().drafts(id).map_err(e)?.into_iter().filter(|d| !d.stale).collect();
        let note = note.trim();
        if drafts.is_empty() && note.is_empty() {
            return Err("No comments to send.".into());
        }
        let text = agent_text(&row.head, note, &drafts);
        let paste = crate::hub::bracketed_paste(&text);
        self.input(&pane, paste.as_bytes())?;
        let ids: Vec<i64> = drafts.iter().map(|d| d.id).collect();
        self.store
            .lock()
            .unwrap()
            .record_posted(
                id,
                &crate::store::PostedRow {
                    event: "AGENT".into(),
                    url: String::new(),
                    comments: drafts.len() as u32,
                    time: now(),
                    head: Some(row.head.clone()),
                    body: (!note.is_empty()).then(|| note.to_owned()),
                    lines: Some(text),
                },
                &ids,
            )
            .map_err(e)?;
        self.emit_review(id);
        Ok(drafts.len())
    }

    /// The last closed round of the PR at `url`, when no review of it is open.
    pub fn review_prior(&self, url: &str) -> Res<Option<Prior>> {
        let pr = review::parse_url(url).ok_or("not a GitHub PR URL")?;
        let open = self
            .reviews
            .lock()
            .unwrap()
            .values()
            .any(|r| r.row.repo == pr.repo && r.row.number == pr.number);
        if open {
            return Ok(None);
        }
        let store = self.store.lock().unwrap();
        let Some(row) = store.last_closed(&pr.repo, pr.number).map_err(e)? else {
            return Ok(None);
        };
        let sent = store.posted(&row.id).map_err(e)?.len();
        Ok(Some(Prior {
            id: row.id,
            round: row.round,
            head: row.head,
            sent,
        }))
    }

    /// Opens a review of the PR at `url`. An open review of it wins. With `round_of`,
    /// a closed round of the PR, it starts the next round from that round's head.
    pub fn review_open(&self, url: &str, round_of: Option<&str>) -> Res<String> {
        let pr = review::parse_url(url).ok_or("not a GitHub PR URL")?;
        let existing = self
            .reviews
            .lock()
            .unwrap()
            .values()
            .filter(|r| !r.row.is_local() && r.row.repo == pr.repo && r.row.number == pr.number)
            .max_by_key(|r| r.row.round)
            .map(|r| r.row.id.clone());
        if let Some(id) = existing {
            return Ok(id);
        }
        if let Some(prev) = round_of {
            let prev = self
                .store
                .lock()
                .unwrap()
                .review(prev)
                .map_err(e)?
                .ok_or(format!("no review {prev}"))?;
            if prev.repo != pr.repo || prev.number != pr.number {
                return Err(format!("review {} is not of this PR", prev.id));
            }
            return self.start_round(&prev);
        }
        let id = self.store.lock().unwrap().next_id("r").map_err(e)?;
        let row = ReviewRow {
            id: id.clone(),
            url: url.trim().into(),
            repo: pr.repo.clone(),
            number: pr.number,
            title: format!("#{}", pr.number),
            head: String::new(),
            base: String::new(),
            tree: String::new(),
            connection: Some(self.active_connection()),
            guide_session: None,
            guide: None,
            round: 1,
            since: None,
            scope_note: None,
            kind: "pr".into(),
            pane: None,
        };
        self.reviews
            .lock()
            .unwrap()
            .insert(id.clone(), ReviewState::new(row, "fetching", None));
        self.emit_review(&id);
        let hub = self.arc();
        let rid = id.clone();
        std::thread::spawn(move || {
            if let Err(err) = hub.review_prepare(&rid) {
                hub.set_status(&rid, "error", Some(err));
            }
        });
        Ok(id)
    }

    fn review_prepare(&self, id: &str) -> Res<()> {
        let t0 = std::time::Instant::now();
        let ms = || t0.elapsed().as_millis() as u64;
        let (url, repo, round, since) = {
            let r = self.reviews.lock().unwrap();
            let r = r.get(id).ok_or("gone")?;
            (r.row.url.clone(), r.row.repo.clone(), r.row.round, r.row.since.clone())
        };
        tracing::info!(target: "sb::review", review = id, %url, round, "review: gh pr view");
        let pr = review::gh_view(&url)?;
        tracing::info!(target: "sb::review", review = id, ms = ms(), files = pr.files.len(), head = %pr.head_ref_oid, "review: got the PR");
        let (dir, remote) = self.find_clone(&repo)?;
        tracing::info!(target: "sb::review", review = id, ms = ms(), clone = %dir.display(), %remote, "review: found the clone");
        let f = self.fetch(id, &dir, &remote, &pr, round)?;
        tracing::info!(target: "sb::review", review = id, ms = ms(), tree = %f.tree.display(), "review: worktree ready");
        if f.head != pr.head_ref_oid {
            return Err(format!(
                "the PR head moved during the fetch (GitHub {}, fetched {}). Use Retry.",
                pr.head_ref_oid, f.head
            ));
        }
        let (base, note) = scope(&f, round, since.as_deref())?;
        review::pin(&dir, id, &f.head, &base)?;
        if let Some(r) = self.reviews.lock().unwrap().get_mut(id) {
            r.base_ref = Some(pr.base_ref_name.clone());
            r.row.title = pr.title.clone();
            r.row.head = f.head.clone();
            r.row.base = base;
            r.row.scope_note = note;
            r.row.tree = f.tree.to_string_lossy().into_owned();
            r.row.guide = None;
            r.attempts = 0;
            r.proposal = None;
        }
        self.save_row(id);
        // GitHub's counts are for the whole PR, so only a first round compares them.
        let model = self.load_model(id, (round == 1).then_some(&pr))?;
        if model.files.is_empty() {
            // A later round with nothing in it can never load: the same fetch finds
            // the same nothing. It closes, and the round before says why.
            if round > 1 {
                return self.drop_empty_round(id);
            }
            return Err("The PR changes no file.".into());
        }
        tracing::info!(target: "sb::review", review = id, ms = ms(), "review: diff model checked");
        self.run_guide(id, &pr, None)
    }

    /// Closes a later round that has no file change, and marks the round before it.
    /// The author rebased or merged the base branch, and changed nothing of their own.
    fn drop_empty_round(&self, id: &str) -> Res<()> {
        let (repo, number, round, head) = {
            let r = self.reviews.lock().unwrap();
            let r = r.get(id).ok_or("gone")?;
            (r.row.repo.clone(), r.row.number, r.row.round, r.row.head.clone())
        };
        let prev = self
            .reviews
            .lock()
            .unwrap()
            .values()
            .find(|r| !r.row.is_local() && r.row.repo == repo && r.row.number == number && r.row.round + 1 == round)
            .map(|r| r.row.id.clone());
        tracing::info!(target: "sb::review", review = id, ?prev, %head, "review: empty round, closing it");
        let note = format!(
            "#{number} round {round}: no file changed since round {}. The author rebased or merged the base branch.",
            round - 1
        );
        // The round before is closed: a toast says why, and the launcher still offers
        // a full review of the PR.
        let Some(prev) = prev else {
            let res = self.review_close(id, false, None)?;
            if !res.closed {
                return Err(format!("{note} Close this round."));
            }
            self.sink.emit("review_cleanup", json!({ "review": id, "note": format!("{note} Open the PR again for a full review.") }));
            return Ok(());
        };
        if let Some(r) = self.reviews.lock().unwrap().get_mut(&prev) {
            // After a start the poll has not run yet: the round before shows the head too.
            if r.row.head != head {
                r.new_head = Some(head.clone());
            }
            r.empty_round = Some(head);
        }
        self.emit_review(&prev);
        let res = self.review_close(id, false, None)?;
        if !res.closed {
            return Err(format!("{note} Close this round to go back."));
        }
        Ok(())
    }

    /// The local clone of `owner/name`, and the remote that points at it.
    fn find_clone(&self, repo: &str) -> Res<(PathBuf, String)> {
        // Only remotes matter here, so skip `git status`: it is slow in a big repo.
        let roots: Vec<PathBuf> = self.config().scan.iter().map(|s| expand(s)).collect();
        let candidates = repos::candidates(&self.paths.claude.join("projects"), &roots);
        tracing::debug!(target: "sb::review", count = candidates.len(), %repo, "looking for a clone");
        let mut by_time: Vec<(PathBuf, u64)> = candidates.into_iter().collect();
        by_time.sort_by_key(|x| std::cmp::Reverse(x.1));
        for (p, _) in by_time {
            if let Some(remote) = review::find_remote(&p, repo) {
                return Ok((p, remote));
            }
        }
        Err(format!(
            "no local clone has a remote for {repo}. Clone it under a scanned folder."
        ))
    }

    /// Builds the diff model, runs the verified rebuild check, and compares the
    /// counts with GitHub. A failed rebuild stops the review.
    fn load_model(
        &self,
        id: &str,
        pr: Option<&PrInfo>,
    ) -> Res<std::sync::Arc<coverage::DiffModel>> {
        let (tree, head, base) = self.review_refs(id)?;
        let model = coverage::build(&tree, &base, &head)?;
        coverage::rebuild_ok(&model)
            .map_err(|err| format!("The diff check failed, so the review stops: {err}."))?;
        let github = match pr {
            Some(pr) => {
                let counts = pr
                    .files
                    .iter()
                    .map(|f| (f.path.clone(), (f.additions, f.deletions)))
                    .collect();
                let (errors, warnings) = coverage::compare_github(&model, &counts);
                if let Some(err) = errors.first() {
                    return Err(format!(
                        "The file list check failed, so the review stops: {err}."
                    ));
                }
                warnings
            }
            None => vec![],
        };
        for w in &github {
            tracing::warn!(target: "sb::review", review = id, warning = %w, "git and GitHub differ");
        }
        let view = CoverageView {
            files: model.files.len(),
            changed_lines: model
                .files
                .iter()
                .map(coverage::ChangedFile::changed_lines)
                .sum(),
            accepted: false,
            missed_lines: 0,
            binary: model
                .files
                .iter()
                .filter(|f| f.needs_name())
                .map(|f| f.path().to_owned())
                .collect(),
            github,
        };
        let model = std::sync::Arc::new(model);
        if let Some(r) = self.reviews.lock().unwrap().get_mut(id) {
            r.model = Some(model.clone());
            r.coverage = Some(view);
        }
        // The drafts and the threads follow the head in the same step as the model.
        let moved = self.move_drafts(id, &model)? | self.move_threads(id, &model)?;
        if moved {
            self.emit_review(id);
        }
        // The drafts can be at a new head: the pending review follows.
        self.kick_sync_if_drafts(id);
        Ok(model)
    }

    /// The diff model, built when a review loads from the store.
    pub(crate) fn model(&self, id: &str) -> Res<std::sync::Arc<coverage::DiffModel>> {
        let have = self
            .reviews
            .lock()
            .unwrap()
            .get(id)
            .and_then(|r| r.model.clone());
        match have {
            Some(m) => Ok(m),
            None => self.load_model(id, None),
        }
    }

    /// Stores a guide that the verified checker accepted.
    fn accept_guide(&self, id: &str, guide: Value, missed_lines: usize) {
        if let Some(r) = self.reviews.lock().unwrap().get_mut(id) {
            r.row.guide = Some(guide.to_string());
            r.attempts = 0;
            r.proposal = None;
            if let Some(c) = r.coverage.as_mut() {
                c.accepted = true;
                c.missed_lines = missed_lines;
            }
        }
        self.save_row(id);
        self.emit_review(id);
    }

    /// When the agent is done: the stored guide must pass the checker. If it
    /// does not, or the agent gave up, the app completes the last guide.
    fn finalize_guide(&self, id: &str) -> Res<bool> {
        let model = self.model(id)?;
        let (stored, proposal) = {
            let r = self.reviews.lock().unwrap();
            let r = r.get(id).ok_or("gone")?;
            (
                r.row
                    .guide
                    .as_deref()
                    .and_then(|g| serde_json::from_str::<Value>(g).ok()),
                r.proposal.clone(),
            )
        };
        if let Some(g) = &stored {
            if coverage::check_guide(&model, g).is_ok() {
                // After an update with no new guide, an old note can name a line that
                // is gone: that note goes, the rest stays.
                if crate::take::check(&model, g).is_err() {
                    let missed = r_missed(self, id);
                    self.accept_guide(id, crate::take::strip_bad(&model, g), missed);
                }
                return Ok(true);
            }
        }
        let Some(base) = proposal.or(stored) else {
            return Ok(false);
        };
        let (guide, missed) = coverage::complete(&model, &crate::take::strip_bad(&model, &base))?;
        tracing::warn!(target: "sb::review", review = id, missed, "the app completed the guide");
        self.accept_guide(id, guide, missed);
        Ok(true)
    }

    /// Runs the guide session: a new one, or a resume with an update prompt.
    fn run_guide(&self, id: &str, pr: &PrInfo, update: Option<String>) -> Res<()> {
        let (tree, head, base, session, connection, repo, number, old_lenses) = {
            let r = self.reviews.lock().unwrap();
            let r = r.get(id).ok_or("gone")?;
            (
                PathBuf::from(&r.row.tree),
                r.row.head.clone(),
                r.row.base.clone(),
                r.row.guide_session.clone(),
                r.row
                    .connection
                    .clone()
                    .unwrap_or_else(|| self.active_connection()),
                r.row.repo.clone(),
                r.row.number,
                r.lens_run.clone(),
            )
        };
        self.set_status(
            id,
            if update.is_some() {
                "updating"
            } else {
                "writing"
            },
            None,
        );
        let config = self.config();
        let template = match &config.review.prompt {
            Some(p) => std::fs::read_to_string(expand(p)).map_err(|err| format!("{p}: {err}"))?,
            None => review::DEFAULT_PROMPT.to_owned(),
        };
        let mut specs = spec_dirs(&config);
        // The lenses (SPEC 44): a new run picks and fetches them; an update resumes
        // the session that read them, so it gets the same folders and no fetch.
        let lens_run = match update {
            Some(_) => old_lenses,
            None => {
                let files: Vec<String> = pr.files.iter().map(|f| f.path.clone()).collect();
                let picked = if number > 0 { crate::hub_lens::picked_for(&self.paths, &repo, number, &files) } else { vec![] };
                let (runs, _) = crate::hub_lens::prepare(&self.paths, &config, &picked);
                if !runs.is_empty() {
                    tracing::info!(target: "sb::lens", review = id, lenses = ?runs.iter().map(|l| format!("{}@{}", l.id, l.version)).collect::<Vec<_>>(), "lenses picked");
                }
                runs
            }
        };
        for l in &lens_run {
            for f in l.sources.iter().filter_map(|s| s.folder.clone()) {
                if !specs.contains(&f) {
                    specs.push(f);
                }
            }
        }
        if let Some(r) = self.reviews.lock().unwrap().get_mut(id) {
            r.lens_run = lens_run.clone();
        }
        let prompt = match update.clone() {
            Some(u) => u,
            None => {
                let mut p = review::prompt(&template, pr, &head, &base, &spec_dirs(&config), &config.review.web_domains, &crate::lens::section(&lens_run));
                p += &self.round_prompt(id)?;
                p
            }
        };
        let env = connections::env(&config, &connection)?;
        let sock = self.paths.sock();
        let resume = update.as_ref().and(session.as_deref());
        let run = Run {
            cwd: &tree,
            prompt: &prompt,
            resume,
            fork: false,
            env: &env,
            mcp: Some((&self.sb, id, &sock)),
            dirs: &specs,
            web: &config.review.web_domains,
            search: config.review.web_search,
            context: &crate::repo_context::for_dir(&config, self.paths.config.parent().unwrap_or(Path::new(".")), &tree).text,
            lean: config.review.lean_prompt,
        };
        let result = review::run(&run, |ev| match ev {
            Stream::Started { pid } => match self.reviews.lock().unwrap().get_mut(id) {
                Some(r) => r.run_pid = Some(*pid),
                // The review closed before the run started: stop it now.
                None => review::stop_run(*pid),
            },
            // Past here `run` reaps the process, and its pid can go to another one.
            Stream::Exited => {
                if let Some(r) = self.reviews.lock().unwrap().get_mut(id) {
                    r.run_pid = None;
                }
            }
            Stream::Init { session, .. } => {
                if let Some(r) = self.reviews.lock().unwrap().get_mut(id) {
                    r.row.guide_session = Some(session.clone());
                }
                self.save_row(id);
            }
            _ => {}
        });
        if let Some(r) = self.reviews.lock().unwrap().get_mut(id) {
            r.run_pid = None;
        }
        let result = result?;
        let has_guide = self.finalize_guide(id)?;
        match result {
            Stream::Result { denied, .. } if has_guide => {
                self.set_status(id, "ready", refused_note(&denied))
            }
            Stream::Result { text, .. } => self.set_status(
                id,
                "error",
                Some(format!(
                    "The agent ended with no guide. {}",
                    crate::proto::first_line(&text, 300)
                )),
            ),
            _ => {}
        }
        Ok(())
    }

    /// Starts the next round of a review: a new review of the same PR that covers
    /// only the changes since the head that this review covered. The verified checker
    /// then proves that the new guide covers every line changed since then.
    pub fn review_round(&self, id: &str) -> Res<String> {
        self.pr_only(id)?;
        let prev = self
            .reviews
            .lock()
            .unwrap()
            .get(id)
            .map(|r| r.row.clone())
            .ok_or(format!("no review {id}"))?;
        self.start_round(&prev)
    }

    /// A new round after `prev`, an open or a closed round of the same PR.
    fn start_round(&self, prev: &ReviewRow) -> Res<String> {
        if prev.is_local() {
            return Err("A review of local commits has no rounds. Use Refresh.".into());
        }
        if prev.head.is_empty() || prev.guide.is_none() {
            return Err("Finish this round first: it has no guide yet.".into());
        }
        let later = self
            .reviews
            .lock()
            .unwrap()
            .values()
            .find(|r| r.row.repo == prev.repo && r.row.number == prev.number && r.row.round > prev.round)
            .map(|r| r.row.id.clone());
        if let Some(later) = later {
            return Ok(later);
        }
        let nid = self.store.lock().unwrap().next_id("r").map_err(e)?;
        let row = ReviewRow {
            id: nid.clone(),
            url: prev.url.clone(),
            repo: prev.repo.clone(),
            number: prev.number,
            title: prev.title.clone(),
            head: String::new(),
            base: String::new(),
            tree: String::new(),
            connection: Some(self.active_connection()),
            guide_session: None,
            guide: None,
            round: prev.round + 1,
            since: Some(prev.head.clone()),
            scope_note: None,
            kind: "pr".into(),
            pane: None,
        };
        self.reviews
            .lock()
            .unwrap()
            .insert(nid.clone(), ReviewState::new(row, "fetching", None));
        self.save_row(&nid);
        self.emit_review(&nid);
        let hub = self.arc();
        let rid = nid.clone();
        std::thread::spawn(move || {
            if let Err(err) = hub.review_prepare(&rid) {
                hub.set_status(&rid, "error", Some(err));
            }
        });
        Ok(nid)
    }

    /// The part of the guide prompt for a later round: the scope, and the comments
    /// that the round before sent. Empty for a first round.
    fn round_prompt(&self, id: &str) -> Res<String> {
        let row = self
            .reviews
            .lock()
            .unwrap()
            .get(id)
            .map(|r| r.row.clone())
            .ok_or("gone")?;
        let Some(since) = row.since.clone().filter(|_| row.round > 1) else {
            return Ok(String::new());
        };
        let model = self.model(id)?;
        let files: Vec<String> = model
            .files
            .iter()
            .map(|f| {
                let add = f.added.iter().filter(|m| **m).count();
                let del = f.removed.iter().filter(|m| **m).count();
                format!("- {} (+{add} -{del})", f.path())
            })
            .collect();
        let sent = self
            .store
            .lock()
            .unwrap()
            .posted_for(&row.repo, row.number, row.round - 1)
            .map_err(e)?;
        let mut comments: Vec<String> = vec![];
        for p in &sent {
            if let Some(b) = p.body.as_deref().filter(|b| !b.trim().is_empty()) {
                comments.push(format!("- Summary: {}", b.replace('\n', " ")));
            }
            for l in p.lines.as_deref().unwrap_or("").lines() {
                comments.push(format!("- {l}"));
            }
        }
        let prev = row.round - 1;
        let mut p = format!(
            "\n\nThis is round {} of the review. Round {prev} reviewed commit {since}. This round covers only the changes since then. \
             The rules above about the merge base and the changed files do not apply. \
             The diff of this round is `git diff -U0 {} {}` (the `git` tool, with `diff`). Old line numbers are in {}, new line numbers are at the head. \
             Every changed line of this diff must be in a range, and no other line.\n",
            row.round, row.base, row.head, row.base
        );
        if let Some(n) = &row.scope_note {
            p += &format!("{n}\n");
        }
        p += &format!("Files changed in this round:\n{}\n", files.join("\n"));
        if comments.is_empty() {
            p += &format!("The reviewer sent no comments in round {prev}.\n");
        } else {
            p += &format!(
                "Comments the reviewer sent in round {prev}, at commit {since}:\n{}\n\
                 For each comment, say in the step that changes its code whether the change addresses it. \
                 Put the comments that no change touches in one step with no code, titled \"Round {prev} comments not touched\".\n",
                comments.join("\n")
            );
        }
        Ok(p)
    }

    /// Starts a review again from the start (SPEC 11.13). A review of local commits
    /// fetches its remotes and reads its range again. A PR review fetches the PR and
    /// its base branch again, builds the diff model again against the base as it is
    /// now, and a new guide session writes a new guide. Drafts move with their code.
    /// The check marks go, and so does the review's Claude pane: a new one forks the
    /// new guide session.
    pub fn review_restart(&self, id: &str) -> Res<()> {
        // A local review: fetch the remotes, then read the range again.
        if self.pr_only(id).is_err() {
            return self.local_refresh_bg(id, Fetch::All);
        }
        // The check and the new status in one step: two clicks start one run.
        let row = {
            let mut r = self.reviews.lock().unwrap();
            let r = r.get_mut(id).ok_or("gone")?;
            if matches!(r.status.as_str(), "fetching" | "writing" | "updating") {
                return Err("the review is still running".into());
            }
            r.status = "fetching".into();
            r.error = None;
            r.new_head = None;
            r.row.clone()
        };
        tracing::info!(target: "sb::review", review = id, "restart");
        self.emit_review(id);
        let title = format!("Ask #{}", row.number);
        let ask: Vec<String> = self
            .panes
            .lock()
            .unwrap()
            .iter()
            .filter(|p| p.row.kind == "claude" && p.row.title.as_deref() == Some(title.as_str()))
            .filter(|p| review::same_path(Path::new(&p.row.tree), Path::new(&row.tree)))
            .map(|p| p.row.id.clone())
            .collect();
        for pane in ask {
            let _ = self.close(&pane);
        }
        let _ = self.store.lock().unwrap().clear_steps(id);
        let hub = self.arc();
        let rid = id.to_owned();
        std::thread::spawn(move || {
            if let Err(err) = hub.review_prepare(&rid) {
                hub.set_status(&rid, "error", Some(err));
            }
        });
        Ok(())
    }

    pub fn review_retry(&self, id: &str) -> Res<()> {
        if self.pr_only(id).is_err() {
            return self.local_refresh_bg(id, Fetch::No);
        }
        self.claim_run(id, "fetching")?;
        let hub = self.arc();
        let rid = id.to_owned();
        std::thread::spawn(move || {
            if let Err(err) = hub.review_prepare(&rid) {
                hub.set_status(&rid, "error", Some(err));
            }
        });
        Ok(())
    }

    // ---------- the MCP tools ----------

    pub(crate) fn guide_set(&self, id: &str, guide: Value) -> Res<()> {
        let mut guide = normalize(guide)?;
        // The lenses this run read come from the hub, never from the agent (SPEC 44.3).
        let lens_run = self.reviews.lock().unwrap().get(id).map(|r| r.lens_run.clone()).unwrap_or_default();
        set_lens_run(&mut guide, &lens_run);
        let model = self.model(id)?;
        // The diagrams first (SPEC 11.18). A bad one goes back to the agent and counts as
        // a try; on the last try the guide goes on without it.
        let drawn = crate::diagram::apply(&mut guide);
        if !drawn.is_empty() {
            let attempts = {
                let mut r = self.reviews.lock().unwrap();
                let r = r.get_mut(id).ok_or("gone")?;
                r.attempts += 1;
                r.proposal = Some(guide.clone());
                r.attempts
            };
            if attempts < MAX_ATTEMPTS {
                let takes = crate::take::check(&model, &guide).err().map(|m| format!("{m}\n")).unwrap_or_default();
                let cov = coverage::check_guide(&model, &guide).err().map(|r| r.text()).unwrap_or_default();
                return Err(format!("{}\n{takes}{cov}This was try {attempts} of {MAX_ATTEMPTS}.", drawn.join("\n")));
            }
            tracing::info!(target: "sb::review", review = id, "bad diagrams dropped on the last try");
        }
        // The takes and whys first. A wrong one counts as a try; on the last try the
        // bad parts go and the rest of the guide stays.
        let guide = match crate::take::check(&model, &guide) {
            Ok(()) => guide,
            Err(msg) => {
                // The good parts are the proposal: if the agent stops now, the app
                // completes that, as for a coverage refusal.
                let stripped = crate::take::strip_bad(&model, &guide);
                let attempts = {
                    let mut r = self.reviews.lock().unwrap();
                    let r = r.get_mut(id).ok_or("gone")?;
                    r.attempts += 1;
                    r.proposal = Some(stripped.clone());
                    r.attempts
                };
                if attempts < MAX_ATTEMPTS {
                    // Every problem in one answer: the coverage ones too.
                    let cov = coverage::check_guide(&model, &stripped).err().map(|r| r.text()).unwrap_or_default();
                    return Err(format!("{msg}{cov}This was try {attempts} of {MAX_ATTEMPTS}."));
                }
                tracing::info!(target: "sb::review", review = id, "bad takes dropped on the last try");
                crate::take::strip_bad(&model, &guide)
            }
        };
        match coverage::check_guide(&model, &guide) {
            Ok(()) => {
                tracing::info!(target: "sb::review", review = id, "guide accepted by the checker");
                self.accept_guide(id, guide, 0);
                Ok(())
            }
            Err(report) => {
                let attempts = {
                    let mut r = self.reviews.lock().unwrap();
                    let r = r.get_mut(id).ok_or("gone")?;
                    r.attempts += 1;
                    r.proposal = Some(guide.clone());
                    r.attempts
                };
                tracing::info!(target: "sb::review", review = id, attempts, uncovered = report.uncovered.len(), bad = report.bad_ranges.len(), "guide refused by the checker");
                if attempts >= MAX_ATTEMPTS {
                    // Enough tries: keep what is good, and add every missed change.
                    let (done, missed) = coverage::complete(&model, &guide)?;
                    self.accept_guide(id, done, missed);
                    return Ok(());
                }
                Err(format!(
                    "{}This was try {attempts} of {MAX_ATTEMPTS}.",
                    report.text()
                ))
            }
        }
    }

    pub(crate) fn guide_update(&self, id: &str, step: &str, fields: Value) -> Res<()> {
        let mut guide: Value = {
            let r = self.reviews.lock().unwrap();
            let g = r
                .get(id)
                .and_then(|r| r.row.guide.clone())
                .ok_or("no guide yet: call guide_set_steps first")?;
            serde_json::from_str(&g).map_err(e)?
        };
        {
            let steps = guide
                .get_mut("steps")
                .and_then(Value::as_array_mut)
                .ok_or("the guide has no steps")?;
            let s = steps
                .iter_mut()
                .find(|s| s.get("id").and_then(Value::as_str) == Some(step))
                .ok_or(format!("no step {step}"))?;
            let obj = fields.as_object().ok_or("fields must be an object")?;
            for (k, v) in obj {
                if k != "id" {
                    s[k] = v.clone();
                }
            }
        }
        let mut guide = normalize(guide)?;
        // Only the changed step's diagrams must pass; a bad one elsewhere goes.
        let mine = format!("step {step} diagram");
        let drawn: Vec<String> = crate::diagram::apply(&mut guide).into_iter().filter(|e| e.starts_with(&mine)).collect();
        if !drawn.is_empty() {
            return Err(drawn.join("\n"));
        }
        let model = self.model(id)?;
        // Only the changed step must pass; a bad take elsewhere (from a guide that an
        // update completed) goes, so it never blocks this step.
        let changed: Value = json!({ "partial": true, "lens_run": guide.get("lens_run").cloned().unwrap_or(json!([])), "steps": guide["steps"].as_array().map(|a| a.iter().filter(|s| s["id"] == step).cloned().collect::<Vec<_>>()).unwrap_or_default() });
        crate::take::check(&model, &changed)?;
        let guide = crate::take::strip_bad(&model, &guide);
        coverage::check_guide(&model, &guide).map_err(|r| r.text())?;
        let _ = self
            .store
            .lock()
            .unwrap()
            .set_step(id, step, None, Some(false));
        self.accept_guide(id, guide, 0);
        Ok(())
    }

    fn review_refs(&self, id: &str) -> Res<(PathBuf, String, String)> {
        let r = self.reviews.lock().unwrap();
        let r = r.get(id).ok_or(format!("no review {id}"))?;
        Ok((
            PathBuf::from(&r.row.tree),
            r.row.head.clone(),
            r.row.base.clone(),
        ))
    }

    fn step(&self, id: &str, step: &str) -> Res<Value> {
        let r = self.reviews.lock().unwrap();
        let g = r
            .get(id)
            .and_then(|r| r.row.guide.clone())
            .ok_or("no guide")?;
        let g: Value = serde_json::from_str(&g).map_err(e)?;
        g["steps"]
            .as_array()
            .and_then(|s| s.iter().find(|s| s["id"] == step).cloned())
            .ok_or(format!("no step {step}"))
    }

    // ---------- the diff column ----------

    /// The diff of a step, drawn from the verified model: the same lines and masks
    /// that the checker accepted. There is no second copy from another `git diff`.
    pub fn review_diff(&self, id: &str, step: &str) -> Res<DiffView> {
        let s = self.step(id, step)?;
        let mut ranges = coverage::step_ranges(&s);
        // Files with no lines (binary, renames, mode changes) show as sections too.
        let named: Vec<String> = s
            .get("files")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect();
        let model = self.model(id)?;
        let mut sections: Vec<DiffSection> = vec![];
        let add = |fi: usize, range: Option<coverage::Range>, sections: &mut Vec<DiffSection>| {
            let f = &model.files[fi];
            if let Some(sec) = sections.iter_mut().find(|sec| sec.path == f.path()) {
                sec.ranges.extend(range);
                return;
            }
            let mut sec = section(f);
            sec.ranges.extend(range);
            sections.push(sec);
        };
        for r in ranges.drain(..) {
            let fi = model.files.iter().position(|f| {
                let p = if r.side == "old" {
                    f.old_path.as_deref()
                } else {
                    f.new_path.as_deref()
                };
                p == Some(r.file.as_str())
            });
            if let Some(fi) = fi {
                add(fi, Some(r), &mut sections);
            }
        }
        for n in &named {
            if let Some(fi) = model.files.iter().position(|f| f.path() == n) {
                add(fi, None, &mut sections);
            }
        }
        // A step shows only its own part of each file. The bar names the rest.
        let all_steps = self.guide_steps(id);
        for sec in sections.iter_mut().filter(|sec| !sec.ranges.is_empty()) {
            let Some(f) = model.files.iter().find(|f| f.path() == sec.path) else {
                continue;
            };
            let (rows, hidden) = coverage::step_rows(f, &sec.ranges, STEP_CONTEXT);
            sec.rows = rows;
            if hidden.is_empty() {
                continue;
            }
            let steps = all_steps
                .iter()
                .filter(|st| st.get("id").and_then(Value::as_str) != Some(step))
                .filter(|st| {
                    let rs = coverage::step_ranges(st);
                    hidden.iter().any(|&(old, n)| {
                        let path = if old { &f.old_path } else { &f.new_path };
                        rs.iter().any(|g| {
                            (g.side == "old") == old
                                && path.as_deref() == Some(g.file.as_str())
                                && g.from <= n
                                && n <= g.to
                        })
                    })
                })
                .filter_map(|st| st.get("id").and_then(Value::as_str).map(str::to_owned))
                .collect();
            sec.other = Some(OtherChanges {
                lines: hidden.len(),
                steps,
            });
        }
        Ok(DiffView {
            head: model.head.clone(),
            sections,
        })
    }

    /// Every changed file of the PR, in path order, with the steps that cover it.
    /// The steps of the current guide, or none.
    fn guide_steps(&self, id: &str) -> Vec<Value> {
        let guide: Option<Value> = self
            .reviews
            .lock()
            .unwrap()
            .get(id)
            .and_then(|r| r.row.guide.as_deref().and_then(|g| serde_json::from_str(g).ok()));
        guide
            .and_then(|g| g.get("steps").and_then(Value::as_array).cloned())
            .unwrap_or_default()
    }

    pub fn review_files(&self, id: &str) -> Res<Vec<FileEntry>> {
        let model = self.model(id)?;
        let steps = self.guide_steps(id);
        let mut files: Vec<FileEntry> = model
            .files
            .iter()
            .map(|f| {
                let covers = |s: &Value| {
                    let by_range = coverage::step_ranges(s).iter().any(|r| {
                        let p = if r.side == "old" { &f.old_path } else { &f.new_path };
                        p.as_deref() == Some(r.file.as_str())
                    });
                    let named = s
                        .get("files")
                        .and_then(Value::as_array)
                        .is_some_and(|a| a.iter().any(|n| n.as_str() == Some(f.path())));
                    by_range || named
                };
                FileEntry {
                    path: f.path().to_owned(),
                    old_path: f.old_path.clone(),
                    added: f.added.iter().filter(|m| **m).count(),
                    removed: f.removed.iter().filter(|m| **m).count(),
                    note: note(f),
                    steps: steps
                        .iter()
                        .filter(|s| covers(s))
                        .filter_map(|s| s.get("id").and_then(Value::as_str).map(str::to_owned))
                        .collect(),
                }
            })
            .collect();
        files.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(files)
    }

    /// The diff of one whole file, from the verified model.
    pub fn review_file_diff(&self, id: &str, path: &str) -> Res<DiffView> {
        let model = self.model(id)?;
        let f = model
            .files
            .iter()
            .find(|f| f.path() == path)
            .ok_or(format!("This review does not change {path}."))?;
        Ok(DiffView {
            head: model.head.clone(),
            sections: vec![section(f)],
        })
    }

    /// Every row of one file, for the expand buttons of the diff.
    pub fn review_file_rows(&self, id: &str, path: &str) -> Res<FileRows> {
        let model = self.model(id)?;
        let f = model
            .files
            .iter()
            .find(|f| f.path() == path)
            .ok_or(format!("This review does not change {path}."))?;
        Ok(FileRows {
            head: model.head.clone(),
            rows: coverage::all_rows(f),
        })
    }

    pub fn review_mark(&self, id: &str, step: &str, checked: bool) -> Res<()> {
        self.store
            .lock()
            .unwrap()
            .set_step(id, step, Some(checked), None)
            .map_err(e)?;
        self.emit_review(id);
        Ok(())
    }

    // ---------- threads (SPEC 11.5) ----------

    /// Asks a question. A new thread forks the guide session; a follow-up resumes the thread.
    pub fn review_ask(
        &self,
        id: &str,
        step: &str,
        anchor: Option<Anchor>,
        thread: Option<String>,
        text: &str,
    ) -> Res<String> {
        self.pr_only(id)?;
        let guide_session = self
            .reviews
            .lock()
            .unwrap()
            .get(id)
            .and_then(|r| r.row.guide_session.clone())
            .ok_or("the guide session has not started")?;
        // A new thread on a line keeps the head and the code around the line, so it
        // moves with the code as drafts do. The model comes first: no lock is held.
        let at = match &anchor {
            Some(a) if thread.is_none() => {
                let m = self.model(id)?;
                let old = a.side == "old";
                let x = crate::post::model_file(&m, &a.path, old)
                    .and_then(|f| crate::post::anchor_at(f, old, a.line, a.line));
                // The line must be from the diff of this head, with this text.
                if a.head != m.head || !x.as_ref().is_some_and(|x| crate::post::same_line(&a.text, &x.text)) {
                    return Err(STALE_VIEW.into());
                }
                x.map(|x| (m.head.clone(), x))
            }
            _ => None,
        };
        let store = self.store.lock().unwrap();
        let t = match thread {
            Some(tid) => store
                .threads(id)
                .map_err(e)?
                .into_iter()
                .find(|t| t.id == tid)
                .ok_or(format!("no thread {tid}"))?,
            None => {
                let t = ThreadRow {
                    id: store.next_id("t").map_err(e)?,
                    review: id.into(),
                    step: step.into(),
                    path: anchor.as_ref().map(|a| a.path.clone()),
                    side: anchor.as_ref().map(|a| a.side.clone()),
                    line: anchor.as_ref().map(|a| a.line),
                    line_text: at.as_ref().map(|(_, x)| x.text.clone()).or_else(|| anchor.as_ref().map(|a| a.text.clone())),
                    fork_session: None,
                    removed: false,
                    head: at.as_ref().map(|(h, _)| h.clone()),
                    before: at.as_ref().map(|(_, x)| x.before.clone()),
                    after: at.as_ref().map(|(_, x)| x.after.clone()),
                };
                store.save_thread(&t).map_err(e)?;
                t
            }
        };
        if BUSY.lock().unwrap().contains(&t.id) {
            return Err("this thread is still answering; wait for it".into());
        }
        store.add_message(&t.id, true, text, now()).map_err(e)?;
        let pins: Vec<String> = store
            .pins(id)
            .map_err(e)?
            .into_iter()
            .filter(|p| p.step == t.step)
            .map(|p| p.text)
            .collect();
        drop(store);

        let prompt = match &t.fork_session {
            // A plain follow-up can start with "-", and claude would read it as a flag.
            Some(_) => format!("Answer in a few plain, connected sentences. Follow-up question: {text}"),
            None => thread_prompt(&self.step(id, &t.step)?, &t, &pins, text),
        };
        let (resume, fork) = match &t.fork_session {
            Some(f) => (f.clone(), false),
            None => (guide_session, true),
        };
        BUSY.lock().unwrap().push(t.id.clone());
        self.emit_review(id);
        let hub = self.arc();
        let (rid, tid) = (id.to_owned(), t.id.clone());
        std::thread::spawn(move || {
            let res = hub.run_thread(&rid, &tid, &prompt, &resume, fork);
            BUSY.lock().unwrap().retain(|b| b != &tid);
            if let Err(err) = res {
                let _ = hub.store.lock().unwrap().add_message(
                    &tid,
                    false,
                    &format!("Error: {err}"),
                    now(),
                );
            }
            hub.emit_review(&rid);
        });
        Ok(t.id)
    }

    fn run_thread(
        &self,
        id: &str,
        thread: &str,
        prompt: &str,
        resume: &str,
        fork: bool,
    ) -> Res<()> {
        let (tree, connection) = {
            let r = self.reviews.lock().unwrap();
            let r = r.get(id).ok_or("gone")?;
            (PathBuf::from(&r.row.tree), r.row.connection.clone())
        };
        // Threads use the active connection (D4).
        let conn = self.active_connection();
        let _ = connection;
        let config = self.config();
        let env = connections::env(&config, &conn)?;
        let specs = spec_dirs(&config);
        let sock = self.paths.sock();
        let run = Run {
            cwd: &tree,
            prompt,
            resume: Some(resume),
            fork,
            env: &env,
            mcp: Some((&self.sb, id, &sock)),
            dirs: &specs,
            web: &config.review.web_domains,
            search: config.review.web_search,
            context: &crate::repo_context::for_dir(&config, self.paths.config.parent().unwrap_or(Path::new(".")), &tree).text,
            lean: config.review.lean_prompt,
        };
        let result = review::run(&run, |ev| match ev {
            Stream::Init { session, .. } if fork => {
                let store = self.store.lock().unwrap();
                if let Ok(Some(mut t)) = store
                    .threads(id)
                    .map(|ts| ts.into_iter().find(|t| t.id == thread))
                {
                    t.fork_session = Some(session.clone());
                    let _ = store.save_thread(&t);
                }
            }
            Stream::Delta(d) => self.sink.emit(
                "review_stream",
                json!({ "review": id, "thread": thread, "delta": d }),
            ),
            _ => {}
        })?;
        if let Stream::Result { text, error, denied, .. } = result {
            let mut text = if error {
                format!("Error: {text}")
            } else {
                text
            };
            if let Some(note) = refused_note(&denied) {
                text = format!("{text}\n\n{note}");
            }
            self.store
                .lock()
                .unwrap()
                .add_message(thread, false, &text, now())
                .map_err(e)?;
        }
        Ok(())
    }

    /// Asks the thread's fork for a one-line summary, without changing the fork.
    fn summarize(&self, id: &str, thread: &str, ask: &str) -> Res<(ThreadRow, String)> {
        let t = self
            .store
            .lock()
            .unwrap()
            .threads(id)
            .map_err(e)?
            .into_iter()
            .find(|t| t.id == thread)
            .ok_or(format!("no thread {thread}"))?;
        let fork = t
            .fork_session
            .clone()
            .ok_or("the thread has no answer yet")?;
        let tree = PathBuf::from(
            self.reviews
                .lock()
                .unwrap()
                .get(id)
                .map(|r| r.row.tree.clone())
                .ok_or("gone")?,
        );
        let config = self.config();
        let env = connections::env(&config, &self.active_connection())?;
        let specs = spec_dirs(&config);
        let run = Run {
            cwd: &tree,
            prompt: ask,
            resume: Some(&fork),
            fork: true,
            env: &env,
            mcp: None,
            dirs: &specs,
            web: &config.review.web_domains,
            search: config.review.web_search,
            context: &crate::repo_context::for_dir(&config, self.paths.config.parent().unwrap_or(Path::new(".")), &tree).text,
            lean: config.review.lean_prompt,
        };
        match review::run(&run, |_| {})? {
            Stream::Result {
                text, error: false, ..
            } => Ok((t, crate::proto::first_line(&text, 300))),
            Stream::Result { text, .. } => Err(text),
            _ => Err("no result".into()),
        }
    }

    pub fn review_pin(&self, id: &str, thread: &str) -> Res<()> {
        self.pr_only(id)?;
        let (t, line) = self.summarize(id, thread, "Summarize your last answer as one line of at most 20 words, in simple English. Reply with the line only.")?;
        self.store
            .lock()
            .unwrap()
            .add_pin(id, &t.step, &line)
            .map_err(e)?;
        self.emit_review(id);
        Ok(())
    }

    pub fn review_draft(&self, id: &str, thread: &str) -> Res<()> {
        self.pr_only(id)?;
        let (t, line) = self.summarize(
            id,
            thread,
            "Write your last answer as one short PR review comment: one or two sentences, simple English, no greeting. Reply with the comment only.",
        )?;
        let d = DraftRow {
            id: 0,
            path: t.path.clone(),
            side: t.side.clone(),
            line: t.line,
            start_line: None,
            text: line,
            agent: true,
            head: None,
            line_text: None,
            stale: false,
            before: None,
            after: None,
        };
        // The draft goes on the thread's line only when that line still has the text
        // that the question was about. Else it is stale, and you place it yourself.
        let d = match (&d.path, d.line, self.model(id)) {
            (Some(path), Some(n), Ok(m)) => {
                let old = d.side.as_deref() == Some("old");
                let at = crate::post::model_file(&m, path, old).and_then(|f| crate::post::anchor_at(f, old, n, n));
                // The thread must be at this head, on a line it did not lose, with the
                // text that the question was about.
                let good = !t.removed
                    && t.head.as_deref() == Some(m.head.as_str())
                    && at.as_ref().is_some_and(|a| t.line_text.as_deref() == Some(a.text.as_str()));
                match at.filter(|_| good) {
                    Some(a) => DraftRow { head: Some(m.head.clone()), line_text: Some(a.text), before: Some(a.before), after: Some(a.after), ..d },
                    None => DraftRow { head: Some(m.head.clone()), stale: true, ..d },
                }
            }
            (Some(_), Some(_), Err(_)) => DraftRow { stale: true, ..d },
            _ => d,
        };
        self.store.lock().unwrap().add_draft(id, &d).map_err(e)?;
        self.emit_review(id);
        self.kick_sync(id);
        Ok(())
    }

    /// A PR comment from a note of the guide, in the user's voice (SPEC 11.12.1). A fork
    /// of the guide session writes it: it has read the code. It saves nothing: the window
    /// puts the text in the comment form, and you edit it before you add it.
    pub fn review_note_comment(&self, id: &str, note: &str, file: &str, line: u32) -> Res<String> {
        let (tree, session) = {
            let r = self.reviews.lock().unwrap();
            let r = r.get(id).ok_or("no such review")?;
            (PathBuf::from(&r.row.tree), r.row.guide_session.clone())
        };
        let session = session.ok_or("the guide session has not started")?;
        let note: String = note.trim().chars().take(4000).collect();
        if note.is_empty() {
            return Err("the note is empty".into());
        }
        let guide = crate::writing::guide(&crate::writing::dir(&self.paths), "comment")?;
        let voice = self.voice().map(|v| crate::voice::section(&v, "comment")).unwrap_or_default();
        let prompt = note_comment_prompt(&note, file, line, &guide, &voice);
        let config = self.config();
        let env = connections::env(&config, &self.active_connection())?;
        let specs = spec_dirs(&config);
        let run = Run {
            cwd: &tree,
            prompt: &prompt,
            resume: Some(&session),
            fork: true,
            env: &env,
            mcp: None,
            dirs: &specs,
            web: &config.review.web_domains,
            search: config.review.web_search,
            context: &crate::repo_context::for_dir(&config, self.paths.config.parent().unwrap_or(Path::new(".")), &tree).text,
            lean: config.review.lean_prompt,
        };
        match review::run(&run, |_| {})? {
            Stream::Result { text, error: false, .. } => Ok(comment_text(&text)),
            Stream::Result { text, .. } => Err(text),
            _ => Err("no result".into()),
        }
    }

    /// The user's voice samples (SPEC 36.10): the file when it is fresh, else a new read
    /// of GitHub. When GitHub fails, the old file, if there is one.
    pub fn voice(&self) -> Option<crate::voice::Voice> {
        let old = crate::voice::read(&self.paths.home);
        if old.as_ref().is_some_and(|v| crate::voice::fresh(v, now() as i64)) {
            return old;
        }
        match crate::voice::fetch(&*self.gh(), now() as i64) {
            Ok(v) => {
                let _ = crate::voice::save(&self.paths.home, &v);
                Some(v)
            }
            Err(_) => old,
        }
    }

    pub fn review_pin_edit(&self, id: &str, pin: i64, text: Option<String>) -> Res<()> {
        {
            let store = self.store.lock().unwrap();
            match text.filter(|t| !t.trim().is_empty()) {
                Some(t) => store.edit_pin(pin, &t),
                None => store.delete_pin(pin),
            }
            .map_err(e)?;
        }
        self.emit_review(id);
        Ok(())
    }

    pub fn review_draft_edit(&self, id: &str, draft: i64, text: Option<String>) -> Res<()> {
        {
            let store = self.store.lock().unwrap();
            match text.filter(|t| !t.trim().is_empty()) {
                Some(t) => store.edit_draft(draft, &t),
                None => store.delete_draft(draft),
            }
            .map_err(e)?;
        }
        self.emit_review(id);
        self.kick_sync(id);
        Ok(())
    }

    /// All drafts as `path:line: text`, one for each line.
    pub fn review_drafts_text(&self, id: &str) -> Res<String> {
        let drafts = self.store.lock().unwrap().drafts(id).map_err(e)?;
        Ok(drafts
            .iter()
            .map(|d| match (&d.path, d.line) {
                (Some(p), Some(l)) => format!("{p}:{l}: {}", d.text),
                (Some(p), None) => format!("{p}: {}", d.text),
                _ => d.text.clone(),
            })
            .collect::<Vec<_>>()
            .join("\n"))
    }

    /// A comment that you write on a line or a range of lines. The line must exist
    /// in the diff model at the reviewed head.
    pub fn review_comment(&self, id: &str, c: NewComment) -> Res<()> {
        let NewComment {
            path,
            side,
            line,
            start_line,
            text,
            head,
            line_text,
            agent,
        } = c;
        let (path, side, head, line_text) = (path.as_str(), side.as_str(), head.as_str(), line_text.as_str());
        let text = text.trim();
        if text.is_empty() {
            return Err("The comment is empty.".into());
        }
        if side != "old" && side != "new" {
            return Err(format!("Unknown side: {side}"));
        }
        let start = start_line.unwrap_or(line);
        let model = self.model(id)?;
        let f = crate::post::model_file(&model, path, side == "old")
            .ok_or(format!("This review does not change {path}."))?;
        if start == 0 || start > line || crate::post::line_text(f, side == "old", line).is_none() {
            return Err(format!("{path} has no lines {start} to {line}."));
        }
        // The line must be from the diff of this head, with the text you saw.
        if head != model.head
            || !crate::post::line_text(f, side == "old", line).is_some_and(|t| crate::post::same_line(line_text, &t))
        {
            return Err(STALE_VIEW.into());
        }
        let d = DraftRow {
            id: 0,
            path: Some(path.to_owned()),
            side: Some(side.to_owned()),
            line: Some(line),
            start_line: (start < line).then_some(start),
            text: text.to_owned(),
            agent,
            head: Some(model.head.clone()),
            line_text: None,
            stale: false,
            before: None,
            after: None,
        };
        let d = match crate::post::anchor_at(f, side == "old", start, line) {
            Some(a) => DraftRow { line_text: Some(a.text), before: Some(a.before), after: Some(a.after), ..d },
            None => d,
        };
        self.store.lock().unwrap().add_draft(id, &d).map_err(e)?;
        self.emit_review(id);
        self.kick_sync(id);
        Ok(())
    }

    pub fn review_summary(&self, id: &str, text: &str) -> Res<()> {
        self.store
            .lock()
            .unwrap()
            .set_summary(id, text)
            .map_err(e)?;
        Ok(())
    }

    /// Builds the plan for a send, on the head that you reviewed. Every line must
    /// match GitHub's diff at that commit. When the PR has newer commits, the review
    /// still goes on the reviewed commit, as GitHub allows, and the plan says so.
    fn post_plan(&self, id: &str) -> Res<(ReviewRow, crate::post::Plan, Option<String>)> {
        self.pr_only(id)?;
        let row = self
            .reviews
            .lock()
            .unwrap()
            .get(id)
            .map(|r| r.row.clone())
            .ok_or(format!("no review {id}"))?;
        let model = self.model(id)?;
        if model.head != row.head {
            return Err("The diff is not at the reviewed head. Reopen the review.".into());
        }
        let gh = self.gh();
        let pr = gh.view(&row.url)?;
        let newer = (pr.head_ref_oid != row.head).then(|| pr.head_ref_oid.clone());
        let diff = match &newer {
            None => gh.pr_diff(&row.repo, row.number)?,
            Some(_) => gh.diff_at(&row.repo, &row.url, &pr.base_ref_name, &row.head).map_err(|err| {
                format!("The PR has new commits, and GitHub's diff at the reviewed commit did not load ({err}). Use Update guide: your comments move with their code.")
            })?,
        };
        let gh = crate::post::parse_pr_diff(&diff);
        // A draft added while a new model loaded can still be at the old head: move
        // the drafts once more before the plan.
        if self.move_drafts(id, &model)? {
            self.emit_review(id);
        }
        let drafts = self.store.lock().unwrap().drafts(id).map_err(e)?;
        // In a later round the old side is the code of the round before, not GitHub's base.
        Ok((row.clone(), crate::post::plan(&model, &gh, &drafts, row.round == 1), newer))
    }

    pub fn review_post_preview(&self, id: &str) -> Res<PostPreview> {
        let (_, plan, newer) = self.post_plan(id)?;
        Ok(PostPreview {
            login: self.gh().login()?,
            token: plan.token(),
            plan,
            newer,
        })
    }

    /// Sends the review. `token` is the plan that you saw; the app builds the plan
    /// again and sends nothing if it differs.
    pub fn review_post(&self, id: &str, event: &str, summary: &str, token: &str) -> Res<String> {
        // One send of a review at a time: a second send waits for nothing and stops.
        let _sending = Sending::take(id)?;
        let (row, plan, _) = self.post_plan(id)?;
        if plan.token() != token {
            return Err("The review changed after the preview. Check it again.".into());
        }
        let payload = crate::post::payload(&plan, event, summary)?;
        // A send that reached GitHub but was not recorded here (the app stopped) is
        // on GitHub already. Find it, record it, and do not send it again.
        let url = match self.already_sent(&row, &payload)? {
            Some(url) => {
                tracing::warn!(target: "sb::review", review = id, %url, "review: GitHub has this review already; not sent again");
                url
            }
            None => {
                tracing::info!(target: "sb::review", review = id, event, comments = plan.inline.len(), "review: send to GitHub");
                self.send_now(id, &row, &plan, event, &payload, token)?
            }
        };
        let posted = crate::store::PostedRow {
            event: event.to_owned(),
            url: url.clone(),
            comments: plan.inline.len() as u32,
            time: now(),
            head: Some(plan.head.clone()),
            body: payload["body"].as_str().map(str::to_owned),
            lines: Some(
                plan.inline
                    .iter()
                    .map(|c| format!("{}:{}{}: {}", c.path, c.line, if c.side == "LEFT" { " (old)" } else { "" }, c.text))
                    .collect::<Vec<_>>()
                    .join("\n"),
            ),
        };
        {
            let store = self.store.lock().unwrap();
            store.record_posted(id, &posted, &plan.drafts()).map_err(e)?;
            // The pending review is sent: it is not pending any more.
            store.set_gh_pending(id, None).map_err(e)?;
        }
        if let Some(r) = self.reviews.lock().unwrap().get_mut(id) {
            r.sync.has_pending = false;
        }
        self.emit_review(id);
        Ok(url)
    }

    /// Sends the plan (SPEC 11.8.1): a sync first, then the pending review goes out.
    /// With no comment on a line and no pending review, one REST call sends it.
    fn send_now(&self, id: &str, row: &ReviewRow, plan: &crate::post::Plan, event: &str, payload: &Value, token: &str) -> Res<String> {
        let gh = self.gh();
        let body = payload["body"].as_str().unwrap_or("").to_owned();
        if !self.sync_on() {
            return gh.submit_rest(&row.repo, row.number, payload);
        }
        self.claim_sync(id)?;
        let res = (|| {
            if let Err(err) = self.sync_held(id) {
                // GitHub took no pending review from the app: the send works as before
                // the sync, in one REST call. With a pending review that has only some
                // of the comments, nothing is sent.
                let (pending, _) = self.store.lock().unwrap().gh_pending(id).map_err(e)?;
                if pending.is_some() {
                    return Err(err);
                }
                tracing::warn!(target: "sb::review", review = id, error = %err, "review: no pending review on GitHub; send in one call");
                return gh.submit_rest(&row.repo, row.number, payload);
            }
            // A sync can bring in comments from the website: then the plan changed.
            let (_, now_plan, _) = self.post_plan(id)?;
            if now_plan.token() != token {
                return Err("The review changed after the preview: GitHub had comments that are drafts now. Check it again.".into());
            }
            let blocked = self.reviews.lock().unwrap().get(id).and_then(|r| r.sync.blocked.clone());
            if blocked.is_some() {
                // A pending review from the website on another commit: the app sends
                // this review in one call, as before the sync.
                return gh.submit_rest(&row.repo, row.number, payload);
            }
            let (pending, at) = self.store.lock().unwrap().gh_pending(id).map_err(e)?;
            let sync = self.store.lock().unwrap().draft_sync(id).map_err(e)?;
            for c in &plan.inline {
                let s = sync.iter().find(|s| s.id == c.draft);
                if s.and_then(|s| s.gh_id.as_ref()).is_none() || s.and_then(|s| s.gh_sig.clone()) != Some(crate::post::sig(c)) {
                    let why = s.and_then(|s| s.gh_error.clone()).unwrap_or_else(|| "not on GitHub yet".into());
                    return Err(format!("{}:{}: {why}. Nothing is sent. Try again.", c.path, c.line));
                }
            }
            match pending {
                Some(p) if at.as_deref() == Some(plan.head.as_str()) => gh.submit(&p, event, &body),
                Some(_) => Err("The pending review on GitHub is on another commit. Try again.".into()),
                None if plan.inline.is_empty() => gh.submit_rest(&row.repo, row.number, payload),
                None => Err("The comments are not on GitHub yet. Try again.".into()),
            }
        })();
        self.release_sync(id);
        res
    }

    /// The link of a review on GitHub that is this send: same login, commit, type,
    /// summary and line comments. Reads only.
    fn already_sent(&self, row: &ReviewRow, payload: &Value) -> Res<Option<String>> {
        let gh = self.gh();
        let login = gh.login()?;
        let reviews = gh.reviews(&row.repo, row.number)?;
        for (rid, url) in crate::post::sent_candidates(&reviews, &login, payload) {
            let comments = gh.review_comments(&row.repo, row.number, rid)?;
            if crate::post::same_comments(&comments, payload) {
                return Ok(Some(url));
            }
        }
        Ok(None)
    }

    /// Fetches the PR and puts its head in the review's worktree. The checkout runs
    /// under the tree lock, and only while the review is open: a review closed during
    /// the network fetch gets no worktree. The review row takes the path in the same
    /// lock, so a close always sees the worktree it has to remove.
    fn fetch(&self, id: &str, dir: &Path, remote: &str, pr: &PrInfo, round: u32) -> Res<review::Fetched> {
        // The head this review has now: pinned before the fetch moves `sb-pr-<n>`, so
        // it never looks like work of yours (a review from before the pins has none).
        let (old_head, old_base) = self
            .reviews
            .lock()
            .unwrap()
            .get(id)
            .map(|r| (r.row.head.clone(), r.row.base.clone()))
            .unwrap_or_default();
        if !old_head.is_empty() {
            review::pin(dir, id, &old_head, &old_base)?;
        }
        let (head, base) = review::fetch_refs(dir, remote, pr)?;
        let _trees = self.trees.lock().unwrap();
        let own = match self.reviews.lock().unwrap().get(id) {
            None => return Err(CLOSED.into()),
            Some(r) => (!r.row.tree.is_empty()).then(|| PathBuf::from(&r.row.tree)),
        };
        let tree = review::checkout_tree_for(dir, &worktree_name(pr.number, round), &head, own.as_deref())?;
        if let Some(r) = self.reviews.lock().unwrap().get_mut(id) {
            r.row.tree = tree.to_string_lossy().into_owned();
        }
        Ok(review::Fetched { head, base, tree })
    }

    /// Closes a review and cleans up after it (SPEC 11.10).
    /// - No choice (`keep` false, `discard` None): when the worktree has changes,
    ///   nothing happens, and the result lists them, so you can choose.
    /// - `discard` Some(list): the changes you saw go with the worktree. When it now
    ///   has a change that is not on the list, nothing happens, and the result lists
    ///   the changes again.
    /// - `keep`: the worktree stays when it has changes.
    ///
    /// The close stops the guide run, closes the review's Claude pane and its nvim
    /// panes with no unsaved files, and then removes the worktree in the background.
    pub fn review_close(&self, id: &str, keep: bool, discard: Option<Vec<String>>) -> Res<CloseResult> {
        let row = self
            .reviews
            .lock()
            .unwrap()
            .get(id)
            .map(|r| r.row.clone())
            .ok_or(format!("no review {id}"))?;
        let tree = PathBuf::from(&row.tree);
        // A local review reads the agent's own worktree: its changes, its panes and the
        // folder are not the review's, so the close leaves them all.
        let main = (!row.tree.is_empty() && !row.is_local()).then(|| repos::main_checkout(&tree)).flatten();
        if !keep {
            if let Some(main) = &main {
                let st = review::tree_state(main, &tree)?;
                let seen = discard.as_deref().unwrap_or(&[]);
                if st.exists && st.worktree && st.changes.iter().any(|c| !seen.contains(c)) {
                    return Ok(CloseResult {
                        closed: false,
                        changes: st.changes,
                    });
                }
            }
        }
        // Take the review out under the tree lock: a checkout of it is then either
        // done, with the path in `row`, or never happens.
        let (row, pid) = {
            let _trees = self.trees.lock().unwrap();
            let st = self.reviews.lock().unwrap().remove(id).ok_or("gone")?;
            (st.row, st.run_pid)
        };
        tracing::info!(target: "sb::review", review = id, tree = %row.tree, ?pid, keep, ?discard, "review close");
        {
            // The last row, with its worktree path, so the sweep at start finds it.
            let store = self.store.lock().unwrap();
            store.save_review(&row, now()).map_err(e)?;
            store.close_review(id, now()).map_err(e)?;
        }
        if let Some(pid) = pid {
            review::stop_run(pid);
        }
        if !row.tree.is_empty() && !row.is_local() {
            for pane in self.review_panes(&row) {
                let _ = self.close(&pane);
            }
        }
        // A local review's snapshot refs (SPEC 11.14) are the review's own, never
        // the agent's: they go with it.
        if row.is_local() && !row.tree.is_empty() {
            review::drop_snap_refs(&tree, id);
        }
        self.sink.emit("review_closed", json!(id));
        let hub = self.arc();
        std::thread::spawn(move || {
            let note = hub.clean_after(&row, discard.unwrap_or_default());
            if let Some(note) = note {
                hub.sink.emit("review_cleanup", json!({ "review": row.id, "note": note }));
            }
        });
        Ok(CloseResult {
            closed: true,
            changes: vec![],
        })
    }

    /// The panes that a close of `row` stops: its Claude pane, and nvim panes in its
    /// worktree with no unsaved files.
    fn review_panes(&self, row: &ReviewRow) -> Vec<String> {
        let title = format!("Ask #{}", row.number);
        let nvim_dir = self.paths.nvim_dir();
        let panes: Vec<(String, String, Option<String>)> = self
            .panes
            .lock()
            .unwrap()
            .iter()
            .filter(|p| review::same_path(Path::new(&p.row.tree), Path::new(&row.tree)))
            .map(|p| (p.row.id.clone(), p.row.kind.clone(), p.row.title.clone()))
            .collect();
        panes
            .into_iter()
            .filter(|(_, kind, t)| match kind.as_str() {
                "claude" => t.as_deref() == Some(title.as_str()),
                "nvim" => nvim_saved(&crate::nvim::socket(&nvim_dir, Path::new(&row.tree))),
                _ => false,
            })
            .map(|(id, _, _)| id)
            .collect()
    }

    /// Removes the worktree of a closed review when the rule allows it, and the PR
    /// branch when no open review of the PR is left. Pins the head first. Returns a
    /// note for the window when the worktree stays.
    fn clean_after(&self, row: &ReviewRow, discard: Vec<String>) -> Option<String> {
        // Never for a local review: its tree is the agent's. A pin there would also
        // hide the agent's unpushed commits from `local_changes`.
        if row.tree.is_empty() || row.is_local() {
            return None;
        }
        let tree = PathBuf::from(&row.tree);
        let main = repos::main_checkout(&tree)
            .or_else(|| self.find_clone(&row.repo).ok().map(|(d, _)| d))?;
        if let Err(err) = review::pin(&main, &row.id, &row.head, &row.base) {
            tracing::warn!(target: "sb::review", review = %row.id, %err, "pin failed: the worktree stays");
            return Some(format!("{} stays: {err}", row.tree));
        }
        let _trees = self.trees.lock().unwrap();
        let (open_review, pr_open) = {
            let reviews = self.reviews.lock().unwrap();
            (
                reviews.values().any(|r| !r.row.tree.is_empty() && review::same_path(Path::new(&r.row.tree), &tree)),
                reviews.values().any(|r| r.row.repo == row.repo && r.row.number == row.number),
            )
        };
        let panes: Vec<String> = self
            .panes
            .lock()
            .unwrap()
            .iter()
            .filter(|p| review::same_path(Path::new(&p.row.tree), &tree))
            .map(|p| p.row.title.clone().unwrap_or_else(|| format!("{} pane {}", p.row.kind, p.row.id)))
            .collect();
        let state = match review::tree_state(&main, &tree) {
            Ok(s) => s,
            Err(err) => return Some(format!("{} stays: {err}", row.tree)),
        };
        let facts = crate::cleanup::Facts {
            tree: state,
            in_store: !row.is_local(),
            open_review,
            panes,
            discard,
        };
        let verdict = crate::cleanup::verdict(&facts);
        tracing::info!(target: "sb::review", review = %row.id, tree = %row.tree, ?verdict, "review cleanup");
        let note = match verdict {
            crate::cleanup::Verdict::Remove { force } => {
                review::remove_tree(&main, &tree, force).err().map(|err| format!("{} stays: {err}", row.tree))
            }
            crate::cleanup::Verdict::Gone => None,
            crate::cleanup::Verdict::Keep(why) => Some(format!("{} stays: {why}.", row.tree)),
            crate::cleanup::Verdict::Ask(c) => Some(format!("{} stays: it has {} change(s).", row.tree, c.len())),
        };
        // The branch goes only while it still points at this review's head: a commit
        // of yours on it stays.
        if !pr_open && !row.head.is_empty() {
            let _ = repos::git(&main, &["update-ref", "-d", &format!("refs/heads/sb-pr-{}", row.number), &row.head]);
        }
        let _ = repos::git(&main, &["worktree", "prune"]);
        note
    }

    /// At start: cleans up after reviews that closed before this version, and after
    /// cleanups that a quit cut short. Same rule as a close, with no discard.
    pub(crate) fn sweep_closed(&self) {
        self.sweep_snap_refs();
        let rows = self.store.lock().unwrap().closed_reviews().unwrap_or_default();
        let mut done = std::collections::HashSet::new();
        // The newest row of a folder decides: rows are oldest first.
        for row in rows.iter().rev() {
            if row.tree.is_empty() || !done.insert(row.tree.clone()) || !Path::new(&row.tree).exists() {
                continue;
            }
            if let Some(note) = self.clean_after(row, vec![]) {
                tracing::info!(target: "sb::review", review = %row.id, %note, "sweep");
            }
        }
    }

    /// At start: drops the snapshot refs (SPEC 11.14) of local reviews that closed.
    /// A close saves to the store first and drops the refs after, so a quit in
    /// between leaves them. Only refs under `refs/sb/review/<id>/` of a closed
    /// review go: never a branch, a file or a commit of the agent (SPEC 26.1).
    fn sweep_snap_refs(&self) {
        let rows = self.store.lock().unwrap().closed_local_reviews().unwrap_or_default();
        let mut trees: Vec<&str> = vec![];
        for row in &rows {
            if !row.tree.is_empty() && !trees.contains(&row.tree.as_str()) {
                trees.push(&row.tree);
            }
        }
        for tree in trees {
            let dir = Path::new(tree);
            if !dir.exists() {
                continue;
            }
            let Ok(refs) = repos::git(dir, &["for-each-ref", "--format=%(refname)", "refs/sb/review/"]) else {
                continue;
            };
            for r in refs.lines() {
                let Some(id) = r.strip_prefix("refs/sb/review/").and_then(|x| x.split('/').next()) else {
                    continue;
                };
                // An id is never used again, so a closed review never opens; the
                // open check is a second guard.
                let closed = rows.iter().any(|row| row.id == id);
                let open = self.reviews.lock().unwrap().contains_key(id);
                if closed && !open {
                    match repos::git(dir, &["update-ref", "-d", r]) {
                        Ok(_) => tracing::info!(target: "sb::review", review = id, %r, "sweep: a snapshot ref of a closed review"),
                        Err(err) => tracing::warn!(target: "sb::review", review = id, %r, %err, "sweep: a snapshot ref stays"),
                    }
                }
            }
        }
    }

    // ---------- new commits (SPEC 11.7) ----------

    pub(crate) fn review_tick(&self, n: u64) {
        let every = self.config().poll_head_minutes.max(1) * 60;
        if !n.is_multiple_of(30) {
            return;
        }
        // The pending reviews on GitHub: retries, and a check every 2 minutes.
        self.sync_tick();
        // A local review: a new HEAD in its tree is a new head (SPEC 11.11). One
        // `rev-parse` for each local review every 30 s.
        let locals: Vec<(String, String, String)> = self
            .reviews
            .lock()
            .unwrap()
            .values()
            .filter(|r| r.row.is_local() && r.status == "ready")
            .map(|r| (r.row.id.clone(), r.row.tree.clone(), r.row.head.clone()))
            .collect();
        for (id, tree, head) in locals {
            if let Ok(now_head) = repos::git(Path::new(&tree), &["rev-parse", "HEAD"]) {
                // The view's head is a snapshot: compare HEAD with the HEAD it was made
                // on. After a restart that is not in memory: a snapshot's parent.
                let known = self.reviews.lock().unwrap().get(&id).and_then(|r| r.head_commit.clone());
                let made_on = match known {
                    Some(h) => h,
                    None => {
                        let dir = Path::new(&tree);
                        let snapped = repos::git(dir, &["log", "-1", "--format=%s", &head]).unwrap_or_default().starts_with(review::SNAP_SUBJECT);
                        let h = if snapped { repos::git(dir, &["rev-parse", &format!("{head}^")]).unwrap_or_else(|_| head.clone()) } else { head.clone() };
                        // Only for the snapshot read above: a Refresh that ran since
                        // set a newer head and its own HEAD (SPEC 26.1).
                        if let Some(r) = self.reviews.lock().unwrap().get_mut(&id) {
                            if r.row.head == head && r.head_commit.is_none() {
                                r.head_commit = Some(h.clone());
                            }
                        }
                        h
                    }
                };
                let changed = {
                    let mut reviews = self.reviews.lock().unwrap();
                    // Only while the row still shows the snapshot read above: after a
                    // Refresh, `now_head` can be older than the view.
                    match reviews.get_mut(&id) {
                        Some(r) if r.status == "ready" && r.row.head == head && r.head_commit.as_deref().unwrap_or(&made_on) != now_head && r.new_head.as_deref() != Some(now_head.as_str()) => {
                            r.new_head = Some(now_head);
                            true
                        }
                        _ => false,
                    }
                };
                if changed {
                    self.emit_review(&id);
                }
            }
        }
        let due: Vec<(String, String)> = self
            .reviews
            .lock()
            .unwrap()
            .values()
            .filter(|r| !r.row.is_local() && r.status == "ready" && now().saturating_sub(r.last_poll) >= every)
            .map(|r| (r.row.id.clone(), r.row.url.clone()))
            .collect();
        for (id, url) in due {
            if let Some(r) = self.reviews.lock().unwrap().get_mut(&id) {
                r.last_poll = now();
            }
            let hub = self.arc();
            std::thread::spawn(move || {
                if let Ok(pr) = review::gh_view(&url) {
                    // Compare with the head as it is now: an Update can have moved it
                    // while `gh` ran.
                    let changed = match hub.reviews.lock().unwrap().get_mut(&id) {
                        Some(r) => {
                            r.base_ref = Some(pr.base_ref_name.clone());
                            let moved = !r.row.head.is_empty() && pr.head_ref_oid != r.row.head;
                            if moved {
                                r.new_head = Some(pr.head_ref_oid.clone());
                            }
                            moved
                        }
                        None => false,
                    };
                    if changed {
                        hub.emit_review(&id);
                    }
                }
            });
        }
    }

    /// Moves the review to the new head: stale steps, re-anchored threads, a guide update.
    pub fn review_update(&self, id: &str) -> Res<()> {
        if self.pr_only(id).is_err() {
            return self.local_refresh_bg(id, Fetch::No);
        }
        self.claim_run(id, "updating")?;
        let hub = self.arc();
        let rid = id.to_owned();
        std::thread::spawn(move || {
            if let Err(err) = hub.review_update_now(&rid) {
                hub.set_status(&rid, "error", Some(err));
            }
        });
        Ok(())
    }

    fn review_update_now(&self, id: &str) -> Res<()> {
        let (url, repo, old, round, since) = {
            let r = self.reviews.lock().unwrap();
            let r = r.get(id).ok_or("gone")?;
            (r.row.url.clone(), r.row.repo.clone(), r.row.head.clone(), r.row.round, r.row.since.clone())
        };
        self.set_status(id, "updating", None);
        let pr = review::gh_view(&url)?;
        let (dir, remote) = self.find_clone(&repo)?;
        let f = self.fetch(id, &dir, &remote, &pr, round)?;
        if f.head != pr.head_ref_oid {
            return Err(format!(
                "the PR head moved during the fetch (GitHub {}, fetched {}). Use Update again.",
                pr.head_ref_oid, f.head
            ));
        }
        let changed = review::changed_files(&f.tree, &old, &f.head).unwrap_or_default();
        let (base, note) = scope(&f, round, since.as_deref())?;
        review::pin(&dir, id, &f.head, &base)?;
        if let Some(r) = self.reviews.lock().unwrap().get_mut(id) {
            r.row.head = f.head.clone();
            r.row.base = base;
            r.row.scope_note = note;
            r.base_ref = Some(pr.base_ref_name.clone());
            r.new_head = None;
            r.attempts = 0;
            r.proposal = None;
        }
        self.save_row(id);
        self.load_model(id, (round == 1).then_some(&pr))?;
        let guide: Option<Value> = self.reviews.lock().unwrap().get(id).and_then(|r| {
            r.row
                .guide
                .as_deref()
                .and_then(|g| serde_json::from_str(g).ok())
        });
        let mut stale = vec![];
        if let Some(g) = &guide {
            for s in g["steps"].as_array().into_iter().flatten() {
                let files: Vec<String> = coverage::step_ranges(s)
                    .into_iter()
                    .map(|r| r.file)
                    .collect();
                if let Some(sid) = s["id"].as_str() {
                    if files.iter().any(|f| changed.contains(f)) {
                        stale.push(sid.to_owned());
                        let _ = self
                            .store
                            .lock()
                            .unwrap()
                            .set_step(id, sid, None, Some(true));
                    }
                }
            }
        }
        let prompt = format!(
            "The PR has new commits. The head is now {}. The worktree is checked out at it. Changed files since {old}: {}. \
             Read the new code. Call guide_set_steps with the full guide for the new head, with the text \
             and the takes for the new code, written by the same rules. Keep the id of each step \
             that still applies, so the reviewer keeps its notes. Every changed line of the new diff must be in a range. \
             Reply with one line when done.\n\n{}",
            f.head,
            if changed.is_empty() { "(none)".to_owned() } else { changed.join(", ") },
            review::style()
        );
        self.run_guide(id, &pr, Some(prompt))?;
        let _ = stale;
        Ok(())
    }

    /// Puts each draft on its code at the model's head. Runs on every model load, so
    /// every path that changes the head (update, retry, restart) moves the drafts.
    /// - At the draft's own head: a draft with no stored text gets it.
    /// - At a new head: the draft moves to the same code (`post::move_anchor`), or
    ///   becomes stale. A draft with no stored text cannot move, so it is stale.
    fn move_drafts(&self, id: &str, model: &coverage::DiffModel) -> Res<bool> {
        let drafts = self.store.lock().unwrap().drafts(id).map_err(e)?;
        let mut changed = false;
        for d in drafts {
            let (Some(path), Some(line)) = (&d.path, d.line) else {
                continue;
            };
            let old = d.side.as_deref() == Some("old");
            let start = d.start_line.unwrap_or(line);
            let f = crate::post::model_file(model, path, old);
            let same_head = d.head.as_deref() == Some(model.head.as_str());
            let at = match (&d.line_text, same_head) {
                (Some(_), true) => continue,
                (None, true) if !d.stale => f.and_then(|f| crate::post::anchor_at(f, old, start, line)),
                (None, _) => None,
                (Some(text), false) => f.and_then(|f| {
                    crate::post::move_anchor(f, old, text, d.before.as_deref(), d.after.as_deref())
                }),
            };
            if d.stale && same_head {
                continue;
            }
            self.store
                .lock()
                .unwrap()
                .place_draft(d.id, &model.head, at.as_ref())
                .map_err(e)?;
            changed = true;
        }
        Ok(changed)
    }

    /// Moves each thread on a line to its code at the model's head, with the rule of
    /// the drafts (`post::move_anchor`). A thread whose code is gone keeps its line
    /// and shows "line removed"; a draft from it is stale.
    fn move_threads(&self, id: &str, model: &coverage::DiffModel) -> Res<bool> {
        let threads = self.store.lock().unwrap().threads(id).map_err(e)?;
        let mut changed = false;
        for mut t in threads {
            let (Some(path), Some(_), Some(text)) = (t.path.clone(), t.line, t.line_text.clone()) else {
                continue;
            };
            if t.head.as_deref() == Some(model.head.as_str()) {
                continue;
            }
            let old = t.side.as_deref() == Some("old");
            let at = crate::post::model_file(model, &path, old).and_then(|f| {
                crate::post::move_anchor(f, old, &text, t.before.as_deref(), t.after.as_deref())
            });
            match at {
                Some(a) => {
                    t.line = Some(a.line);
                    t.line_text = Some(a.text);
                    t.before = Some(a.before);
                    t.after = Some(a.after);
                    t.removed = false;
                }
                None => t.removed = true,
            }
            t.head = Some(model.head.clone());
            self.store.lock().unwrap().save_thread(&t).map_err(e)?;
            changed = true;
        }
        Ok(changed)
    }

    /// Opens nvim in the review worktree at a file and line.
    /// Opens nvim in the review's folder at `path` and `line`, next to the old side
    /// of the view (`git show <base>:<path>`), in diff mode (SPEC 11.14). The new
    /// side is the file itself, so you can edit it.
    pub fn review_nvim(&self, id: &str, path: &str, line: u32) -> Res<String> {
        let (tree, base) = self
            .reviews
            .lock()
            .unwrap()
            .get(id)
            .map(|r| (PathBuf::from(&r.row.tree), r.row.base.clone()))
            .ok_or("gone")?;
        if !rel_ok(path) {
            return Err(format!("not a path in the review: {path:?}"));
        }
        let file = tree.join(path);
        let pane = self.nvim_open(&tree, Some((&file.to_string_lossy(), line.max(1))))?;
        if base.is_empty() {
            return Ok(pane);
        }
        let lua = self.paths.nvim_dir().join("sb_diff.lua");
        std::fs::write(&lua, nvim::DIFF_LUA).map_err(e)?;
        let sock = nvim::socket(&self.paths.nvim_dir(), &tree);
        let expr = nvim::diff_expr(&lua, &tree, &base, path, line.max(1));
        // A new nvim needs a moment before it listens, and one at a "Press ENTER"
        // prompt answers after you press Enter. The pane shows at once.
        nvim::when_ready(sock, expr, std::time::Duration::from_secs(60), "review diff");
        Ok(pane)
    }

    /// The Claude Code pane of a review. It forks the guide session in the review
    /// worktree, so it knows the review. With no pane and `start`, it starts one that
    /// opens on `step`. Returns the pane id.
    pub fn review_term(&self, id: &str, step: Option<&str>, start: bool) -> Res<Option<String>> {
        // A local review shows its agent pane itself, while that pane is open.
        let local = self.reviews.lock().unwrap().get(id).filter(|r| r.row.is_local()).map(|r| r.row.pane.clone());
        if let Some(pane) = local {
            let open = pane.filter(|p| self.panes.lock().unwrap().iter().any(|x| &x.row.id == p));
            return Ok(open);
        }
        let (tree, number, repo, session, connection) = {
            let r = self.reviews.lock().unwrap();
            let r = r.get(id).ok_or("gone")?;
            (
                r.row.tree.clone(),
                r.row.number,
                r.row.repo.clone(),
                r.row.guide_session.clone(),
                r.row.connection.clone(),
            )
        };
        let title = format!("Ask #{number}");
        let found = self
            .panes
            .lock()
            .unwrap()
            .iter()
            .find(|p| {
                p.row.kind == "claude"
                    && p.row.tree == tree
                    && p.row.title.as_deref() == Some(title.as_str())
                    // An ended fork with no session id cannot resume: start a new one.
                    && (p.lamp() != crate::lamp::Lamp::Ended || p.row.session.is_some())
            })
            .map(|p| p.row.id.clone());
        if found.is_some() || !start {
            return Ok(found);
        }
        let session = session.ok_or("the guide session has not started")?;
        let first = match step {
            Some(s) => format!(
                "{} Wait for my question. Reply only: Ready.",
                step_note(&self.step(id, s)?)
            ),
            None => "I have questions about this review. Wait for my question. Reply only: Ready.".into(),
        };
        let name = repo.rsplit('/').next().unwrap_or(&repo).to_owned();
        // `sb mcp --ask` with only `review_show`, and the rules to cite code (SPEC 11.15).
        let (mcp, system, allow) = self.ask_start(id, &tree);
        let view = self.spawn(
            "claude",
            &name,
            Path::new(&tree),
            Some(title),
            crate::hub::Start {
                resume: Some(session),
                fork: true,
                dirs: spec_dirs(&self.config()),
                // The pane asks before other sites; these it fetches with no prompt.
                // `review_show` runs with no prompt: it only moves the view.
                allow,
                mcp,
                system,
                first: Some(first),
                // The guide session file is in the config dir of its connection.
                connection,
                // It answers questions; rust-analyzer would take 1 to 4 GB for each review.
                rust: Some(false),
                // The worktree holds the PR's files: its settings must not load.
                setting_sources: Some(review::SETTING_SOURCES),
                // The PR can hold instructions: sandbox mode `review` covers this pane (SPEC 31).
                ask: true,
                edit: self.review_edits(id),
            },
        )?;
        Ok(Some(view.id))
    }

    /// One line that tells the review's Claude Code pane the current step.
    pub fn review_step_note(&self, id: &str, step: &str) -> Res<String> {
        self.pr_only(id)?;
        Ok(step_note(&self.step(id, step)?))
    }

    /// Stops every running guide run. The app calls it at exit.
    pub fn stop_runs(&self) {
        for pid in self.reviews.lock().unwrap().values().filter_map(|r| r.run_pid) {
            review::stop_run(pid);
        }
    }

    /// The Claude pane of a PR review (`review_term`): its id, its session id once the
    /// hooks report it, and its connection.
    fn ask_pane(&self, tree: &str, number: u64) -> Option<(String, Option<String>, Option<String>)> {
        let title = format!("Ask #{number}");
        self.panes
            .lock()
            .unwrap()
            .iter()
            .filter(|p| p.row.kind == "claude" && p.row.tree == tree && p.row.title.as_deref() == Some(title.as_str()))
            .max_by_key(|p| p.row.session.is_some())
            .map(|p| (p.row.id.clone(), p.row.session.clone(), p.row.connection.clone()))
    }

    /// The questions and answers in the review's Claude pane, each with its step
    /// (SPEC 11.5). Read from Claude's session file, so it works for a full-screen
    /// Claude and after a restart. Empty when the pane or its file is not there yet.
    pub fn review_chat(&self, id: &str) -> Res<Vec<crate::chat::Turn>> {
        let (tree, number) = {
            let r = self.reviews.lock().unwrap();
            let r = r.get(id).ok_or("gone")?;
            if r.row.is_local() {
                return Ok(vec![]);
            }
            (r.row.tree.clone(), r.row.number)
        };
        let Some((_, Some(session), connection)) = self.ask_pane(&tree, number) else {
            return Ok(vec![]);
        };
        let config = self.config();
        let mut dirs = vec![];
        if let Some(dir) = connection.as_deref().and_then(|c| config.connections.get(c)).and_then(|c| c.dir.as_deref()) {
            dirs.push(expand(dir));
        }
        dirs.push(self.paths.claude.clone());
        let file = dirs.iter().find_map(|d| session_file(&d.join("projects"), &session));
        let Some(file) = file else { return Ok(vec![]) };
        let text = std::fs::read_to_string(&file).map_err(e)?;
        let seen = self.store.lock().unwrap().steps_seen(id).map_err(e)?;
        Ok(crate::chat::turns(&text, &seen))
    }

    /// You view `step` now: questions you ask from now on belong to it.
    pub fn review_step_seen(&self, id: &str, step: &str) -> Res<()> {
        self.store.lock().unwrap().step_seen(id, step, now()).map_err(e)
    }

    /// Dismisses a take note, or brings it back (`on` false). `note` is its key.
    pub fn review_dismiss(&self, id: &str, note: &str, on: bool) -> Res<()> {
        self.pr_only(id)?;
        self.store.lock().unwrap().dismiss(id, note, on).map_err(e)?;
        self.emit_review(id);
        Ok(())
    }

    /// Writes Claude's take again: for one step, or for the PR when `step` is None.
    /// The guide session does it, with the notes you dismissed, so it does not repeat
    /// them (SPEC 11.12).
    /// Work on this PR (SPEC 11.16): a new agent in a worktree on the PR's own
    /// branch. `task` is its first message, pasted with no Enter: the user sends it.
    /// Gives the new pane's id.
    pub fn review_work(&self, id: &str, task: &str) -> Res<Value> {
        self.pr_only(id)?;
        let row = self.reviews.lock().unwrap().get(id).map(|r| r.row.clone()).ok_or("the review is closed")?;
        tracing::info!(target: "sb::review", id, "work on the PR of a review");
        self.pr_work(&row.repo, row.number, &row.title, task)
    }

    /// Work on a PR with no review open: the same as `review_work`, from Today's
    /// board of your open PRs. `title` names the new pane.
    pub fn pr_work(&self, repo: &str, number: u64, title: &str, task: &str) -> Res<Value> {
        let (owner, name) = repo.split_once('/').ok_or("the PR has no GitHub repo")?;
        let gh = self.gh.read().unwrap().clone();
        let q = "query($o: String!, $n: String!, $num: Int!) { repository(owner: $o, name: $n) { pullRequest(number: $num) { headRefName headRepository { nameWithOwner } } } }";
        let data = gh
            .graphql(q, json!({ "o": owner, "n": name, "num": number }))?
            .ok_or("GitHub did not say where the PR's branch is.")?;
        let pr = &data["repository"]["pullRequest"];
        let branch = pr["headRefName"].as_str().unwrap_or("").to_owned();
        let head_repo = pr["headRepository"]["nameWithOwner"].as_str().map(str::to_owned);
        let (clone, base_remote) = self.find_clone(repo)?;
        let head = crate::pr_work::Head { number, branch: &branch, repo: head_repo.as_deref(), base_remote: &base_remote };
        let p = crate::pr_work::prepare(&clone, &head)?;
        tracing::info!(target: "sb::review", repo, number, tree = %p.tree.display(), branch = %p.branch, reused = p.reused, "work on the PR");
        let task = task.trim();
        let first = (!task.is_empty()).then(|| crate::pr_work::first_message(number, title, &p, task));
        let title: String = format!("#{number} {title}").chars().take(60).collect();
        let pane = self.open(crate::hub::OpenReq {
            repo: clone.to_string_lossy().into(),
            place: "tree".into(),
            branch: None,
            tree: Some(p.tree.to_string_lossy().into()),
            run: "claude".into(),
            title: Some(title),
            task: None,
            first,
        })?;
        Ok(json!({ "pane": pane.id, "tree": p.tree, "branch": p.branch, "push": p.push, "reused": p.reused, "note": p.note }))
    }

    pub fn review_retake(&self, id: &str, step: Option<&str>) -> Res<()> {
        self.pr_only(id)?;
        if let Some(s) = step {
            self.step(id, s)?;
        }
        // The check and the switch to "updating" in one lock: a double click starts
        // one run.
        let row = {
            let mut reviews = self.reviews.lock().unwrap();
            let r = reviews.get_mut(id).ok_or("gone")?;
            if matches!(r.status.as_str(), "fetching" | "writing" | "updating") {
                return Err("the review is still running".into());
            }
            if r.row.guide_session.is_none() {
                return Err("the guide session has not started".into());
            }
            r.status = "updating".into();
            r.error = None;
            r.row.clone()
        };
        self.emit_review(id);
        let dismissed = self.store.lock().unwrap().dismissed(id).map_err(e)?;
        let mine: Vec<&String> = dismissed.iter().filter(|k| step.is_none_or(|s| k.starts_with(&format!("{s}|")))).collect();
        let what = match step {
            Some(s) => format!("Write your take on step {s} again. Read its code at {} first. Call guide_update_step with id {s} and fields {{\"take\": ...}}.", row.head),
            None => format!("Write your take on the whole PR again. Read the code at {} first. Call guide_set_steps with the full guide, with the new PR take and every step as it is.", row.head),
        };
        let what = format!("{}\n\n{what}", review::style());
        let prompt = if mine.is_empty() {
            format!("{what} Reply with one line when done.")
        } else {
            let list: Vec<String> = mine.iter().map(|k| format!("- {}", k.split_once('|').map(|x| x.1).unwrap_or(k))).collect();
            format!("{what} The reviewer dismissed these notes; do not write them again:\n{}\nReply with one line when done.", list.join("\n"))
        };
        let pr = PrInfo {
            number: row.number,
            title: row.title.clone(),
            body: String::new(),
            head_ref_oid: row.head.clone(),
            head_ref_name: String::new(),
            base_ref_name: String::new(),
            base_ref_oid: String::new(),
            files: vec![],
        };
        let hub = self.arc();
        let rid = id.to_owned();
        std::thread::spawn(move || {
            if let Err(err) = hub.run_guide(&rid, &pr, Some(prompt)) {
                hub.set_status(&rid, "error", Some(err));
            }
        });
        Ok(())
    }

    /// Tests only: adds a review row as a review with a guide, with no gh and no agent.
    #[doc(hidden)]
    pub fn debug_add_review(&self, row: ReviewRow) {
        let id = row.id.clone();
        self.reviews
            .lock()
            .unwrap()
            .insert(id.clone(), ReviewState::new(row, "ready", None));
        self.save_row(&id);
    }

    /// Tests only: the fetch and the gated checkout of a review, with no gh.
    #[doc(hidden)]
    pub fn debug_fetch(&self, id: &str, dir: &Path, remote: &str, pr: &PrInfo, round: u32) -> Res<PathBuf> {
        self.fetch(id, dir, remote, pr, round).map(|f| f.tree)
    }

    /// Tests only: the review part of the ticker at second `n`.
    #[doc(hidden)]
    pub fn debug_tick(&self, n: u64) {
        self.review_tick(n)
    }

    /// Tests only: the reviews as a restart reads them from the store.
    #[doc(hidden)]
    pub fn debug_reload_reviews(&self) {
        self.reviews.lock().unwrap().clear();
        self.load_reviews();
        self.start_local();
    }

    /// Tests only: the cleanup that runs at start.
    #[doc(hidden)]
    pub fn debug_sweep(&self) {
        self.sweep_closed()
    }

    pub fn review_repo_of(&self, id: &str) -> Option<PathBuf> {
        let tree = self
            .reviews
            .lock()
            .unwrap()
            .get(id)
            .map(|r| r.row.tree.clone())?;
        repos::main_checkout(Path::new(&tree))
    }
}

/// True for a path that stays inside the folder it joins: not empty, not absolute,
/// not from `~`, no `..` piece and no NUL. The proved check (SPEC 24.1, A7 and A8).
pub(crate) fn rel_ok(path: &str) -> bool {
    git_argcheck::rel_ok(path.as_bytes())
}

/// Checks the shape of a guide, and gives every step a `ranges` list.
fn normalize(mut guide: Value) -> Res<Value> {
    let steps = guide
        .get_mut("steps")
        .and_then(Value::as_array_mut)
        .ok_or("the guide needs a steps array")?;
    if steps.is_empty() {
        return Err("the guide has no steps".into());
    }
    let mut ids = std::collections::HashSet::new();
    for (i, s) in steps.iter_mut().enumerate() {
        let id = s
            .get("id")
            .and_then(Value::as_str)
            .ok_or(format!("step {i} has no id"))?
            .to_owned();
        if !ids.insert(id.clone()) {
            return Err(format!("step id {id} is used twice"));
        }
        s.get("title")
            .and_then(Value::as_str)
            .ok_or(format!("step {id} has no title"))?;
        let ranges = coverage::step_ranges(s);
        s["ranges"] = serde_json::to_value(ranges).map_err(e)?;
    }
    Ok(guide)
}

/// Puts the lenses the run read into the guide, over anything the agent wrote
/// there, and drops `partial`, which only an update's check may set (SPEC 44.3).
fn set_lens_run(guide: &mut Value, runs: &[crate::lens::LensRun]) {
    let Some(o) = guide.as_object_mut() else { return };
    o.remove("partial");
    match serde_json::to_value(runs) {
        Ok(v) if !runs.is_empty() => {
            o.insert("lens_run".into(), v);
        }
        _ => {
            o.remove("lens_run");
        }
    }
}

/// Threads that wait for an answer.
static BUSY: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

/// The fork answers of GitHub this run: `owner/name`, the answer, and when.
static FORKS: std::sync::Mutex<Vec<(String, Fork, u64)>> = std::sync::Mutex::new(Vec::new());

/// The reviews with a send to GitHub in progress.
static SENDING: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

/// A send in progress. It ends when the value drops, also on an error.
struct Sending(String);

impl Sending {
    fn take(id: &str) -> Res<Sending> {
        let mut s = SENDING.lock().unwrap();
        if s.iter().any(|x| x == id) {
            return Err("This review is being sent already.".into());
        }
        s.push(id.to_owned());
        Ok(Sending(id.to_owned()))
    }
}

impl Drop for Sending {
    fn drop(&mut self) {
        SENDING.lock().unwrap().retain(|x| x != &self.0);
    }
}

/// The paste that sends a local review's comments to its agent. Line numbers are at
/// `head`; the agent can have moved on since then.
fn agent_text(head: &str, note: &str, drafts: &[DraftRow]) -> String {
    let mut t = format!(
        "Review comments on commit {} (line numbers are at that commit):\n",
        &head[..head.len().min(12)]
    );
    if !note.is_empty() {
        t += &format!("{note}\n");
    }
    for d in drafts {
        let at = match (d.path.as_deref(), d.line) {
            (Some(p), Some(l)) => {
                let range = match d.start_line {
                    Some(s) if s != l => format!("{s}-{l}"),
                    _ => l.to_string(),
                };
                let old = if d.side.as_deref() == Some("old") { " (old side)" } else { "" };
                format!("{p}:{range}{old}")
            }
            (Some(p), None) => p.to_owned(),
            _ => "general".into(),
        };
        t += &format!("- {at}: {}\n", d.text.trim());
    }
    // One paste: no control character but the line breaks.
    t.trim_end()
        .chars()
        .map(|c| if c.is_control() && c != '\n' { ' ' } else { c })
        .collect()
}

/// The lines of the review's last coverage that the app put into "Not in the guide".
fn r_missed(hub: &Hub, id: &str) -> usize {
    hub.reviews.lock().unwrap().get(id).and_then(|r| r.coverage.as_ref().map(|c| c.missed_lines)).unwrap_or(0)
}

/// `<projects>/<any folder>/<session>.jsonl`, the file of a Claude session.
fn session_file(projects: &Path, session: &str) -> Option<PathBuf> {
    if session.is_empty() || !session.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return None;
    }
    let name = format!("{session}.jsonl");
    std::fs::read_dir(projects).ok()?.flatten().map(|d| d.path().join(&name)).find(|p| p.is_file())
}

/// True when the nvim at `sock` has no unsaved file. An nvim that does not answer
/// counts as unsaved, so its pane stays.
fn nvim_saved(sock: &Path) -> bool {
    crate::nvim::expr(sock, "len(getbufinfo({'bufmodified': 1}))")
        .map(|n| n.trim() == "0")
        .unwrap_or(false)
}

/// "I am on step s2 "Title" (a.rs:3-9 (new))." on one line. The guide agent wrote
/// these fields, so control characters become spaces: the line goes into a tmux
/// command and into the pane as keys.
fn step_note(step: &Value) -> String {
    let mut p = format!(
        "I am on step {} \"{}\"",
        step["id"].as_str().unwrap_or("?"),
        step["title"].as_str().unwrap_or("")
    );
    let ranges = coverage::step_ranges(step);
    if !ranges.is_empty() {
        let list: Vec<String> = ranges
            .iter()
            .map(|r| format!("{}:{}-{} ({})", r.file, r.from, r.to, r.side))
            .collect();
        p += &format!(" ({})", list.join(", "));
    }
    p.push('.');
    p.chars().map(|c| if c.is_control() { ' ' } else { c }).collect()
}

fn thread_prompt(step: &Value, t: &ThreadRow, pins: &[String], question: &str) -> String {
    let mut p = format!(
        "The reviewer has a question about step {} \"{}\"",
        step["id"].as_str().unwrap_or("?"),
        step["title"].as_str().unwrap_or("")
    );
    let ranges = coverage::step_ranges(step);
    if !ranges.is_empty() {
        let list: Vec<String> = ranges
            .iter()
            .map(|r| format!("{}:{}-{} ({})", r.file, r.from, r.to, r.side))
            .collect();
        p += &format!(" ({})", list.join(", "));
    }
    p += ".\n";
    if let (Some(path), Some(line)) = (&t.path, t.line) {
        p += &format!(
            "The question is about {path}:{line} ({} side): `{}`\n",
            t.side.as_deref().unwrap_or("new"),
            t.line_text.as_deref().unwrap_or("").trim()
        );
    }
    if !pins.is_empty() {
        p += "Notes the reviewer pinned for this step:\n";
        for pin in pins {
            p += &format!("- {pin}\n");
        }
    }
    p += "\nDo not call the guide tools. Answer the question first, in a few sentences. Follow the writing rules of the guide prompt, when you have them: brief, one fact per sentence, the real names.\n\nQuestion: ";
    p += question;
    p
}

/// The commits of a local view, newest first: `base..head`, at most `COMMITS_MAX`.
/// A failed `git log` gives no list; the view still loads.
fn commit_lines(dir: &Path, base: &str, head: &str) -> Vec<CommitLine> {
    let range = format!("{base}..{head}");
    let max = format!("-n{COMMITS_MAX}");
    let fmt = "--format=%h%x09%s";
    // The base of a root commit is the empty tree, which is no commit: every commit counts.
    let root = repos::git(dir, &["rev-parse", "--verify", "-q", &format!("{base}^{{commit}}")]).is_err();
    let out = if root { repos::git(dir, &["log", &max, fmt, head, "--"]) } else { repos::git(dir, &["log", &max, fmt, &range, "--"]) };
    let out = out.unwrap_or_default();
    out.lines()
        .filter_map(|l| l.split_once('\t'))
        .map(|(id, subject)| CommitLine { id: id.to_owned(), subject: subject.to_owned() })
        .collect()
}

/// A line for the review header about pages the agent could not fetch, so a spec
/// page that did not load is not a silent gap in the guide. Other refused calls,
/// such as a Bash command that is not on the list, are only in the log: the agent
/// tries another way, and you cannot fix them in the config.
/// The prompt of `review_note_comment`. The guide and the voice are the user's rules
/// and samples; the note is Claude's own.
fn note_comment_prompt(note: &str, file: &str, line: u32, guide: &str, voice: &str) -> String {
    format!(
        "Turn your note below into a PR review comment. The user posts it under their own name, on {file} line {line}.\n\n\
Your note: \"{note}\"\n\n\
You wrote the note for the reviewer, who had the code open. The comment is for the PR author and for later readers. \
They did not see the note, and they do not know which code it is about.\n\n\
- Check the note against the code first. If the code shows that the note is wrong, reply with one line that starts with \"Not a problem:\" and says why.\n\
- Start with one or two sentences of background: what the code does now, with the names of the functions, types or limits.\n\
- Then the problem as a concrete case: who does what, and what goes wrong.\n\
- Then the fix you suggest.\n\
- At most 100 words. Markdown. No heading, no greeting, no sign-off.\n\n\
Reply with the comment only.\n\n{guide}\n\n{voice}"
    )
    .trim_end()
    .to_owned()
}

/// The reply of a comment run, with no code fence around all of it, at most 3000 chars.
fn comment_text(reply: &str) -> String {
    let t = reply.trim();
    // A fence around the whole reply: drop its two lines.
    let t = match (t.starts_with("```"), t.ends_with("```"), t.split_once('\n')) {
        (true, true, Some((_, rest))) if t.matches("```").count() == 2 => rest.trim_end_matches('`').trim(),
        _ => t,
    };
    t.chars().take(3000).collect()
}

fn refused_note(denied: &[String]) -> Option<String> {
    let web: Vec<&str> = denied
        .iter()
        .map(String::as_str)
        .filter(|d| d.starts_with("WebFetch") || d.starts_with("WebSearch"))
        .collect();
    if web.is_empty() {
        return None;
    }
    Some(format!(
        "A page did not load: {}. To allow a site, add it to review.web_domains in the config.",
        web.join("; ")
    ))
}

/// The spec clones of the config, with `~` expanded.
pub(crate) fn spec_dirs(config: &crate::config::Config) -> Vec<String> {
    config
        .review
        .spec_clones
        .iter()
        .map(|s| expand(s).to_string_lossy().into_owned())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn note_comment_prompt_has_the_note_line_guide_and_voice() {
        let p = note_comment_prompt("cap per builder", "a.rs", 12, "GUIDE", "VOICE");
        assert!(p.starts_with("Turn your note"), "the prompt does not start with a flag");
        assert!(p.contains("a.rs line 12") && p.contains("\"cap per builder\""));
        assert!(p.find("GUIDE").unwrap() < p.find("VOICE").unwrap());
        assert!(!note_comment_prompt("n", "a.rs", 1, "G", "").ends_with(char::is_whitespace));
    }

    #[test]
    fn comment_text_drops_a_fence_around_the_whole_reply() {
        assert_eq!(comment_text("  plain text \n"), "plain text");
        assert_eq!(comment_text("```markdown\nWe queue it.\n```"), "We queue it.");
        assert_eq!(comment_text("```\nWe queue it.\n```"), "We queue it.");
        let two = "```rust\na\n```\nand\n```rust\nb\n```";
        assert_eq!(comment_text(two), two, "two blocks stay");
        assert_eq!(comment_text(&"x".repeat(4000)).len(), 3000);
    }

    #[test]
    fn rel_ok_keeps_a_path_inside_its_folder() {
        for p in ["a.rs", "src/lib.rs", ".github/x.yml", "a..b/c", "./a"] {
            assert!(rel_ok(p), "{p}");
        }
        for p in ["", "/etc/passwd", "~/x", "~", "..", "../a", "a/../../b", "a/..", "a\0b"] {
            assert!(!rel_ok(p), "{p:?}");
        }
    }

    #[test]
    fn the_header_names_only_refused_pages() {
        assert_eq!(refused_note(&[]), None);
        assert_eq!(refused_note(&["Bash git diff $(git merge-base HEAD x)".into()]), None);
        let n = refused_note(&["Bash ls".into(), "WebFetch https://example.com".into()]).unwrap();
        assert!(n.starts_with("A page did not load: WebFetch https://example.com.") && !n.contains("Bash"), "{n}");
    }

    #[test]
    fn only_one_send_of_a_review_runs_at_a_time() {
        let first = Sending::take("rs1").unwrap();
        assert!(Sending::take("rs1").is_err());
        // Another review can send at the same time.
        let other = Sending::take("rs2").unwrap();
        drop(first);
        let again = Sending::take("rs1").unwrap();
        drop(again);
        drop(other);
        // From many threads at once, exactly one wins.
        let wins: usize = (0..16)
            .map(|_| std::thread::spawn(|| Sending::take("rs3").map(std::mem::forget).is_ok()))
            .collect::<Vec<_>>()
            .into_iter()
            .map(|h| h.join().unwrap() as usize)
            .sum();
        assert_eq!(wins, 1);
        SENDING.lock().unwrap().retain(|x| x != "rs3");
    }

    #[test]
    fn thread_prompt_has_the_anchor_and_pins() {
        let step = json!({"id":"s3","title":"Proposal path","file":"gloas.rs","lines":[1374,1384]});
        let t = ThreadRow {
            id: "t1".into(),
            review: "r1".into(),
            step: "s3".into(),
            path: Some("gloas.rs".into()),
            side: Some("new".into()),
            line: Some(1379),
            line_text: Some("  builder_params.slot - 1,".into()),
            fork_session: None,
            removed: false,
            head: None,
            before: None,
            after: None,
        };
        let p = thread_prompt(&step, &t, &["Use safe_sub.".into()], "saturating or safe?");
        assert!(p.contains("gloas.rs:1379"));
        assert!(p.contains("`builder_params.slot - 1,`"));
        assert!(p.contains("- Use safe_sub."));
        assert!(p.ends_with("saturating or safe?"));
    }

    #[test]
    fn the_agent_cannot_write_which_lenses_ran() {
        let forged = json!({"lens_run": [{"id": "fake", "version": 9}], "partial": true, "steps": []});
        let mut g = forged.clone();
        set_lens_run(&mut g, &[]);
        assert!(g.get("lens_run").is_none() && g.get("partial").is_none());
        let mut g = forged;
        set_lens_run(&mut g, &[crate::lens::LensRun { id: "prysm".into(), title: "P".into(), version: 2, ..Default::default() }]);
        assert_eq!(g["lens_run"], json!([{"id": "prysm", "title": "P", "version": 2}]));
        assert!(g.get("partial").is_none());
    }

    #[test]
    fn step_note_is_one_line() {
        let step = json!({"id":"s2","title":"Two\nlines","ranges":[{"file":"a.rs","side":"new","from":3,"to":9}]});
        assert_eq!(step_note(&step), "I am on step s2 \"Two lines\" (a.rs:3-9 (new)).");
        // A line break in any field would start a second tmux command.
        let step = json!({"id":"s1\nrun-shell 'x' #","title":"t\r\u{1b}[2J","ranges":[{"file":"a\n.rs","side":"new","from":1,"to":1}]});
        let note = step_note(&step);
        assert!(!note.chars().any(char::is_control), "{note:?}");
    }
}

