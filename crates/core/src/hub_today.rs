//! Today in the hub (SPEC 39): the refresh thread, Done and Later, and the list
//! for the window, the pane tools and `sb today`. The rules live in `today`.

use crate::gh::Gh;
use crate::hub::Hub;
use crate::now;
use crate::review;
use crate::today::{self, Break, Ctx, Data, Item, Seen, CHANGED_KEY, EVERYTHING};
use crate::today_notes::{self, Judgement, Note};
use serde_json::{json, Value};
use std::path::Path;
use std::time::Duration;

type Res<T> = Result<T, String>;

/// The store settings for your notes and Claude's last answer on them (39.12).
const NOTES_KEY: &str = "today.notes";
const JUDGED_KEY: &str = "today.judged";

/// The setting of Claude's answer on the notes of one job.
fn judged_key(job: &str) -> String {
    if job == EVERYTHING {
        // The key from before notes had jobs.
        JUDGED_KEY.to_owned()
    } else {
        format!("{JUDGED_KEY}:{job}")
    }
}

/// The last list, saved so a restart of the hub shows it at once (39.6).
#[derive(serde::Serialize, serde::Deserialize)]
struct Saved {
    data: Data,
    breaks: Vec<Break>,
    me: Option<String>,
    fetched: u64,
}

/// What the last refresh got.
#[derive(Default)]
pub struct TodayState {
    data: Option<Data>,
    breaks: Vec<Break>,
    me: Option<String>,
    fetched: Option<u64>,
    error: Option<String>,
    pub(crate) running: bool,
    /// Set when Today was opened once, or left a saved list from before a restart:
    /// from then on the tick refreshes it.
    opened: bool,
    /// A Claude run on your notes runs now (39.12).
    judging: bool,
    /// The notes or the list changed during the run: run again after it.
    judge_again: bool,
    judge_error: Option<String>,
    /// The saved list was read from disk once.
    restored: bool,
    /// Check what is already done (39.14) runs now.
    sweeping: bool,
    /// When it last ran, and what it did in words.
    swept_at: Option<u64>,
    sweep_note: Option<String>,
    /// The goal run (39.16): it runs now, it runs again after, its last error.
    pub(crate) goal_judging: bool,
    pub(crate) goal_again: bool,
    pub(crate) goal_error: Option<String>,
    /// A round of the goal chat runs now.
    pub(crate) draft_busy: bool,
}

/// The settings of Check what is already done: why each row it marked Done is done,
/// and the last event of each row it read, so an unchanged row is not read again.
const DONE_WHY_KEY: &str = "today.done_why";
/// The watch list (39.15).
const WATCH_KEY: &str = "today.watch";

fn today_sweep_key(repo: &str, number: u64) -> String {
    crate::today_sweep::key(repo, number)
}
const SWEPT_KEY: &str = "today.swept";
/// At most this many rows are read in one run, and a run on its own after a
/// refresh waits this long after the last one.
const SWEEP_MAX: usize = 60;
const SWEEP_EVERY: u64 = 3600;

/// `YYYY-MM-DD` of a time, for a GitHub search.
pub fn ymd(secs: u64) -> String {
    let days = (secs / 86400) as i64;
    // The civil-from-days rule.
    let z = days + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{:04}-{:02}-{:02}", if m <= 2 { y + 1 } else { y }, m, d)
}

/// The searches of one refresh (SPEC 39.6): the open buckets, the area searches
/// and the closed one. One fetch serves every job: a job is a filter on it.
pub fn searches(me: &str, cfg: &today::TodayCfg, now: u64) -> (Vec<String>, Vec<String>, String) {
    let d = |n: u64| ymd(now.saturating_sub(n * 86400));
    // With `only`, each search names its repos: GitHub reads several `repo:` as "any of".
    let only: String = cfg.limit_repos().iter().map(|r| format!(" repo:{r}")).collect();
    let open = vec![
        format!("is:pr is:open archived:false author:{me}{only}"),
        format!("is:pr is:open archived:false review-requested:{me}{only}"),
        format!("is:pr is:open archived:false reviewed-by:{me} -author:{me} updated:>={}{only}", d(30)),
        format!("is:pr is:open archived:false mentions:{me} -author:{me} updated:>={}{only}", d(14)),
    ];
    let area = cfg.area_repos().iter().map(|r| format!("repo:{r} is:pr is:open -author:{me} updated:>={}", d(30))).collect();
    (open, area, format!("is:pr author:{me} is:closed closed:>={}{only}", d(3)))
}

/// The searches of the jobs that read issues or every open item (SPEC 39.13.2):
/// the issue searches, and the searches for the open PRs of a repo you triage.
pub fn job_searches(me: &str, cfg: &today::TodayCfg) -> (Vec<String>, Vec<String>) {
    let mut issues = std::collections::BTreeSet::new();
    let mut prs = std::collections::BTreeSet::new();
    for j in cfg.jobs.values() {
        let repos: Vec<&str> = j.repos.iter().map(|r| r.trim()).filter(|r| !r.is_empty()).collect();
        if repos.is_empty() {
            continue;
        }
        if j.issues() {
            let names: String = repos.iter().map(|r| format!(" repo:{r}")).collect();
            issues.insert(format!("is:issue is:open archived:false involves:{me}{names}"));
            if j.all() {
                for r in &repos {
                    issues.insert(format!("is:issue is:open repo:{r} sort:updated-desc"));
                }
            }
        }
        if j.prs() && j.all() {
            for r in &repos {
                prs.insert(format!("is:pr is:open repo:{r} sort:updated-desc"));
            }
        }
    }
    (issues.into_iter().collect(), prs.into_iter().collect())
}

/// The answers of the PR searches and of the issue searches of one refresh.
type Answers = (Vec<Res<Vec<today::Pr>>>, Vec<Res<Vec<crate::today_issues::Issue>>>);

/// One issue search, as `search` does for PRs.
fn search_issues(gh: &dyn Gh, q: &str) -> Res<Vec<crate::today_issues::Issue>> {
    use crate::today_issues as ti;
    let got = match gh.graphql(&ti::search_query(100), json!({ "q": q })) {
        Err(e) if !e.contains("not logged in") && !e.starts_with("GitHub:") => gh.graphql(&ti::search_query(30), json!({ "q": q })),
        other => other,
    };
    match got? {
        Some(data) => Ok(ti::parse_search(&data)),
        None => Ok(vec![]),
    }
}

/// The most PRs one search reads, page by page.
const SEARCH_MAX: usize = 100;

/// One search, page by page up to `SEARCH_MAX` PRs. A failed page (a GitHub
/// timeout, a cut-off reply) tries once more for fewer PRs, from the same place,
/// so a slow GitHub costs time, not PRs. A login or query error does not retry.
/// When a later page fails, the PRs of the pages before it still count.
fn search(gh: &dyn Gh, q: &str) -> Res<Vec<today::Pr>> {
    search_with(&|query: &str, vars: Value| gh.graphql(query, vars), q)
}

/// `search` with GitHub as a function, for the tests.
fn search_with(gql: &dyn Fn(&str, Value) -> Res<Option<Value>>, q: &str) -> Res<Vec<today::Pr>> {
    let mut out: Vec<today::Pr> = vec![];
    let mut after: Option<String> = None;
    let mut small = false;
    while out.len() < SEARCH_MAX {
        let vars = json!({ "q": q, "after": after });
        let first = if small { gql(&today::search_query_of(10), vars.clone()) } else { gql(&today::search_query(), vars.clone()) };
        let got = match first {
            Err(e) if !small && !e.contains("not logged in") && !e.starts_with("GitHub:") => {
                // GitHub stays slow for a while: the next pages ask for 10 too.
                small = true;
                gql(&today::search_query_of(10), vars)
            }
            other => other,
        };
        let data = match got {
            Ok(Some(d)) => d,
            Ok(None) => break,
            Err(e) if out.is_empty() => return Err(e),
            Err(_) => break,
        };
        let prs = today::parse_search(&data);
        let empty = prs.is_empty();
        out.extend(prs);
        match today::next_page(&data) {
            Some(c) if !empty => after = Some(c),
            _ => break,
        }
    }
    Ok(out)
}

/// One refresh (SPEC 39.6): every search side by side, then the merges into the
/// repos of your conflicting PRs. Some searches can fail; the rest still count.
pub fn fetch(gh: &dyn Gh, me: &str, cfg: &today::TodayCfg, t: u64) -> (Option<Data>, Option<String>) {
    // No repo picked: nothing to read, and no search that would read every repo.
    if cfg.limit_repos().is_empty() {
        return (Some(Data::default()), None);
    }
    let (open_q, area_q, closed_q) = searches(me, cfg, t);
    let (issue_q, wide_q) = job_searches(me, cfg);
    let mut all: Vec<String> = open_q.clone();
    all.extend(area_q.iter().cloned());
    all.push(closed_q);
    all.extend(wide_q.iter().cloned());
    let (results, issue_results): Answers = std::thread::scope(|s| {
        let hs: Vec<_> = all.iter().map(|q| s.spawn(move || search(gh, q))).collect();
        let is: Vec<_> = issue_q.iter().map(|q| s.spawn(move || search_issues(gh, q))).collect();
        (
            hs.into_iter().map(|h| h.join().unwrap_or_else(|_| Err("a search stopped".into()))).collect(),
            is.into_iter().map(|h| h.join().unwrap_or_else(|_| Err("a search stopped".into()))).collect(),
        )
    });
    let mut errors = vec![];
    let mut data = Data::default();
    let mut got = 0;
    let closed_at = open_q.len() + area_q.len();
    for (i, r) in results.into_iter().enumerate() {
        match r {
            Ok(mut prs) => {
                got += 1;
                prs.retain(|p| cfg.reads(&p.repo));
                if i < open_q.len() {
                    data.open.extend(prs);
                } else if i < closed_at {
                    data.area.extend(prs);
                } else if i == closed_at {
                    data.closed.extend(prs);
                } else {
                    data.wide_prs.extend(prs);
                }
            }
            Err(e) => errors.push(e),
        }
    }
    for r in issue_results {
        match r {
            Ok(mut is) => {
                got += 1;
                is.retain(|i| cfg.reads(&i.repo));
                data.issues.extend(is);
            }
            Err(e) => errors.push(e),
        }
    }
    if got == 0 {
        return (None, errors.into_iter().next());
    }
    let mut repos: Vec<String> = data.open.iter().filter(|p| p.author.eq_ignore_ascii_case(me) && p.mergeable == "CONFLICTING").map(|p| p.repo.clone()).collect();
    repos.sort();
    repos.dedup();
    for r in repos.iter().take(5) {
        match search(gh, &format!("repo:{r} is:pr is:merged merged:>={}", ymd(t.saturating_sub(7 * 86400)))) {
            Ok(prs) => data.merged.extend(prs),
            Err(e) => errors.push(e),
        }
    }
    // Open to review: the open PRs of others in the repos of your open PRs that still
    // wait for a review: the oldest 25 and the newest 25 of each, for up to 5 repos.
    let mut mine: Vec<String> = data.open.iter().filter(|p| p.author.eq_ignore_ascii_case(me)).map(|p| p.repo.clone()).collect();
    mine.sort();
    mine.dedup();
    let pool_q: Vec<String> = mine.iter().take(5).flat_map(|r| [pool_search(me, r, "asc"), pool_search(me, r, "desc")]).collect();
    let pool: Vec<Res<Vec<today::Pr>>> = std::thread::scope(|s| {
        let hs: Vec<_> = pool_q.iter().map(|q| s.spawn(move || search(gh, q))).collect();
        hs.into_iter().map(|h| h.join().unwrap_or_else(|_| Err("a search stopped".into()))).collect()
    });
    for r in pool {
        match r {
            Ok(mut prs) => {
                prs.retain(|p| cfg.reads(&p.repo));
                data.pool.extend(prs);
            }
            Err(e) => errors.push(e),
        }
    }
    let err = (!errors.is_empty()).then(|| format!("Some of GitHub did not load: {}", errors[0]));
    (Some(data), err)
}

/// One PR by its number, with the fields of a search (39.15).
pub fn fetch_pr(gh: &dyn Gh, repo: &str, number: u64) -> Res<Option<today::Pr>> {
    let (o, n) = repo.split_once('/').ok_or("not owner/repo")?;
    let q = format!("query($o: String!, $n: String!, $num: Int!) {{ repository(owner: $o, name: $n) {{ pullRequest(number: $num) {{ {} }} }} }}", today::PR_FIELDS);
    Ok(gh.graphql(&q, json!({ "o": o, "n": n, "num": number }))?.and_then(|v| today::parse_pr(&v["repository"]["pullRequest"])))
}

/// The search of Open to review in one repo: open, not a draft, not yours, and no
/// approving review yet.
pub fn pool_search(me: &str, repo: &str, order: &str) -> String {
    format!("repo:{repo} is:pr is:open draft:false -author:{me} review:required sort:created-{order}")
}

impl Hub {
    /// One refresh: every search, side by side. Some can fail; the rest still count.
    fn today_fetch(&self) -> (Option<Data>, Option<String>, Option<String>) {
        let me = match self.today_me() {
            Ok(m) => m,
            Err(e) => return (None, None, Some(e)),
        };
        let gh = self.gh.read().unwrap().clone();
        let (mut data, err) = fetch(gh.as_ref(), &me, &self.config().today, now());
        // The watch list (39.15): each PR on its own, open or not.
        if let Some(d) = data.as_mut() {
            let list = self.today_watch_list();
            d.watch = std::thread::scope(|s| {
                let hs: Vec<_> = list.iter().map(|w| { let gh = gh.clone(); s.spawn(move || fetch_pr(gh.as_ref(), &w.repo, w.number)) }).collect();
                hs.into_iter().filter_map(|h| h.join().ok().and_then(|r| r.ok()).flatten()).collect()
            });
        }
        (data, Some(me), err)
    }

    /// Your login: the config's, the last one, or the one of `gh`.
    fn today_me(&self) -> Res<String> {
        if let Some(u) = self.config().today.user.filter(|u| !u.is_empty()) {
            return Ok(u);
        }
        let known = self.today.lock().unwrap().me.clone();
        if let Some(me) = known {
            return Ok(me);
        }
        let gh = self.gh.read().unwrap().clone();
        gh.login()
    }

    /// The conflicts that are new since the last refresh (SPEC 39.4, upstream_breaks).
    fn today_breaks(&self, data: &Data, me: &str) -> Vec<Break> {
        let t = now();
        let store = self.store.lock().unwrap();
        let old = store.today_prs().unwrap_or_default();
        let mut out = vec![];
        for p in data.open.iter().filter(|p| p.author.eq_ignore_ascii_case(me)) {
            let k = (p.repo.to_lowercase(), p.number);
            let prev = old.get(&k);
            // UNKNOWN: GitHub has not worked it out yet. The next refresh will.
            if p.mergeable == "UNKNOWN" || p.mergeable.is_empty() {
                continue;
            }
            let (broke_at, cause) = match (p.mergeable.as_str(), prev) {
                ("CONFLICTING", Some((m, _, _))) if m == "MERGEABLE" => (Some(t), today::conflict_cause(p, &data.merged)),
                ("CONFLICTING", Some((_, b, c))) => (*b, *c),
                _ => (None, None),
            };
            let _ = store.today_pr_set(&p.repo, p.number, &p.mergeable, broke_at, cause);
            if let Some(at) = broke_at {
                out.push(Break { repo: p.repo.clone(), number: p.number, at, cause });
            }
        }
        out
    }

    /// Starts a refresh on its own thread, unless one runs.
    pub(crate) fn today_refresh(&self) {
        {
            let mut st = self.today.lock().unwrap();
            if st.running {
                return;
            }
            st.running = true;
            st.opened = true;
        }
        self.sink.emit("today", json!({ "refreshing": true }));
        let me = self.me.clone();
        let spawned = std::thread::Builder::new().name("sb-today".into()).spawn(move || {
            let Some(hub) = me.upgrade() else { return };
            let t0 = std::time::Instant::now();
            let read = job_repos(&hub.config().today);
            let (mut data, login, err) = hub.today_fetch();
            if let Some(d) = data.as_mut() {
                d.read = read;
            }
            let breaks = match (&data, &login) {
                (Some(d), Some(m)) => hub.today_breaks(d, m),
                _ => vec![],
            };
            tracing::info!(target: "sb::today", ms = t0.elapsed().as_millis() as u64, ok = data.is_some(), err = ?err, "refresh");
            {
                let mut st = hub.today.lock().unwrap();
                st.running = false;
                st.error = err;
                if login.is_some() {
                    st.me = login;
                }
                if let Some(d) = data {
                    st.data = Some(d);
                    st.breaks = breaks;
                    st.fetched = Some(now());
                    hub.today_save(&st);
                }
            }
            hub.sink.emit("today", json!({ "refreshing": false }));
            hub.today_judge();
            hub.goals_judge();
            hub.today_sweep(false);
        });
        if spawned.is_err() {
            self.today.lock().unwrap().running = false;
        }
    }

    /// From the tick: a refresh when you use Today and the list is old. A saved list
    /// says that you use it, so the refreshes go on after a restart of the hub.
    pub(crate) fn today_tick(&self) {
        self.today_restore();
        let mins = self.config().today.refresh_minutes;
        let (opened, fetched) = {
            let st = self.today.lock().unwrap();
            (st.opened, st.fetched)
        };
        if opened && mins > 0 && fetched.is_none_or(|f| now().saturating_sub(f) >= mins * 60) {
            self.today_refresh();
        }
    }

    fn today_file(&self) -> std::path::PathBuf {
        self.paths.home.join("today").join("list.json")
    }

    /// Saves the list that a refresh got. A failure only logs: the next refresh
    /// saves again.
    fn today_save(&self, st: &TodayState) {
        let Some(data) = st.data.clone() else { return };
        let saved = Saved { data, breaks: st.breaks.clone(), me: st.me.clone(), fetched: st.fetched.unwrap_or(0) };
        let path = self.today_file();
        let res = std::fs::create_dir_all(path.parent().unwrap_or(Path::new(".")))
            .map_err(|e| e.to_string())
            .and_then(|_| serde_json::to_vec(&saved).map_err(|e| e.to_string()))
            .and_then(|b| {
                // A new file, then a rename: a crash never leaves half a list.
                let tmp = path.with_extension("json.tmp");
                std::fs::write(&tmp, b).and_then(|_| std::fs::rename(&tmp, &path)).map_err(|e| e.to_string())
            });
        if let Err(err) = res {
            tracing::warn!(target: "sb::today", %err, "the list was not saved");
        }
    }

    /// The saved list, once after a start, so Today shows at once.
    fn today_restore(&self) {
        let mut st = self.today.lock().unwrap();
        if st.restored || st.data.is_some() {
            st.restored = true;
            return;
        }
        st.restored = true;
        let Ok(bytes) = std::fs::read(self.today_file()) else { return };
        match serde_json::from_slice::<Saved>(&bytes) {
            Ok(s) => {
                st.data = Some(s.data);
                st.breaks = s.breaks;
                if st.me.is_none() {
                    st.me = s.me;
                }
                st.fetched = Some(s.fetched);
                st.opened = true;
            }
            Err(err) => tracing::warn!(target: "sb::today", %err, "the saved list does not read"),
        }
    }

    /// Every item of the last refresh, before Done and Later.
    pub(crate) fn today_items(&self) -> (Vec<Item>, Value) {
        self.today_restore();
        let cfg = self.config().today;
        let (data, breaks, me, meta) = {
            let st = self.today.lock().unwrap();
            let meta = json!({
                "login": st.me, "updated": st.fetched, "refreshing": st.running,
                "error": st.error, "loaded": st.data.is_some(),
            });
            (st.data.clone(), st.breaks.clone(), st.me.clone(), meta)
        };
        (self.today_raw(data, breaks, me, &cfg), meta)
    }

    pub(crate) fn today_raw(&self, data: Option<Data>, breaks: Vec<Break>, me: Option<String>, cfg: &today::TodayCfg) -> Vec<Item> {
        match (data, me) {
            (Some(d), Some(me)) => today::items(&d, &breaks, &Ctx { cfg, me: me.to_lowercase(), now: now() }),
            _ => vec![],
        }
    }

    // ---------- Tell Claude (39.12) ----------

    pub fn today_notes(&self) -> Vec<Note> {
        let raw = self.store.lock().unwrap().get(NOTES_KEY).ok().flatten();
        raw.and_then(|r| serde_json::from_str(&r).ok()).unwrap_or_default()
    }

    fn today_save_notes(&self, notes: &[Note]) -> Res<()> {
        let v = serde_json::to_string(notes).map_err(|e| e.to_string())?;
        self.store.lock().unwrap().set(NOTES_KEY, &v).map_err(|e| e.to_string())
    }

    fn today_judged(&self, job: &str) -> Option<Judgement> {
        let raw = self.store.lock().unwrap().get(&judged_key(job)).ok().flatten();
        raw.and_then(|r| serde_json::from_str(&r).ok())
    }

    fn job_notes(&self, job: &str) -> Vec<Note> {
        self.today_notes().into_iter().filter(|n| n.job == job).collect()
    }

    /// `today_tell(text, job)`: a new note for one job tab. Claude reads that job's
    /// list again with it; other jobs do not change.
    pub fn today_tell(&self, text: &str, job: &str) -> Res<()> {
        let text = today_notes::clean(text).ok_or("Write what is wrong with the list first.")?;
        let job = if self.config().today.jobs.contains_key(job) { job.to_owned() } else { EVERYTHING.to_owned() };
        let mut notes = self.today_notes();
        let id = notes.iter().map(|n| n.id).max().unwrap_or(0) + 1;
        notes.push(Note { id, text, at: now(), job });
        if notes.len() > today_notes::NOTES_MAX {
            notes.remove(0);
        }
        self.today_save_notes(&notes)?;
        self.today_judge();
        Ok(())
    }

    /// `today_forget(id)`: drops a note. Claude reads the list again without it.
    pub fn today_forget(&self, id: u64) -> Res<()> {
        let mut notes = self.today_notes();
        let before = notes.len();
        notes.retain(|n| n.id != id);
        if notes.len() == before {
            return Err("That note is gone already.".into());
        }
        self.today_save_notes(&notes)?;
        self.today_judge();
        Ok(())
    }

    /// Starts a Claude run on the notes and the list, unless its answer for them
    /// is saved already. One run at a time; a change during a run runs again after it.
    pub(crate) fn today_judge(&self) {
        // A job with no notes keeps no answer.
        let notes = self.today_notes();
        let jobs: Vec<String> = self.config().today.job_names();
        for j in jobs.iter().filter(|j| !notes.iter().any(|n| &n.job == *j)) {
            let _ = self.store.lock().unwrap().set(&judged_key(j), "");
        }
        if notes.is_empty() {
            self.today.lock().unwrap().judge_error = None;
            self.sink.emit("today", json!({ "refreshing": self.today.lock().unwrap().running }));
            return;
        }
        {
            let mut st = self.today.lock().unwrap();
            if st.data.is_none() {
                return;
            }
            if st.judging {
                st.judge_again = true;
                return;
            }
            st.judging = true;
        }
        let me = self.me.clone();
        let spawned = std::thread::Builder::new().name("sb-today-notes".into()).spawn(move || {
            let Some(hub) = me.upgrade() else { return };
            loop {
                hub.today_judge_once();
                let mut st = hub.today.lock().unwrap();
                if !st.judge_again {
                    st.judging = false;
                    break;
                }
                st.judge_again = false;
            }
            hub.sink.emit("today", json!({ "refreshing": hub.today.lock().unwrap().running }));
        });
        if spawned.is_err() {
            self.today.lock().unwrap().judging = false;
        }
    }

    /// One Claude run for each job with notes whose list or notes changed.
    fn today_judge_once(&self) {
        let cfg = self.config().today;
        let (data, breaks, me) = {
            let st = self.today.lock().unwrap();
            (st.data.clone(), st.breaks.clone(), st.me.clone())
        };
        let all = self.today_raw(data, breaks, me, &cfg);
        let mut error = None;
        for job in cfg.job_names() {
            let notes = self.job_notes(&job);
            if notes.is_empty() {
                continue;
            }
            let items = today::job_items(&all, &cfg, &job);
            if let Err(e) = self.today_judge_job(&job, &notes, &items) {
                error = Some(e);
            }
        }
        self.today.lock().unwrap().judge_error = error;
    }

    fn today_judge_job(&self, job: &str, notes: &[Note], items: &[Item]) -> Res<()> {
        let (notes, items) = (notes.to_vec(), items.to_vec());
        let input = today_notes::input_of(&notes, &items);
        if self.today_judged(job).is_some_and(|j| j.input == input) {
            return Ok(());
        }
        self.sink.emit("today", json!({ "refreshing": self.today.lock().unwrap().running }));
        let t0 = std::time::Instant::now();
        let got = self.today_ask(&today_notes::prompt(&notes, &items)).and_then(|text| today_notes::parse(&text, &items));
        tracing::info!(target: "sb::today", job, ms = t0.elapsed().as_millis() as u64, ok = got.is_ok(), notes = notes.len(), "notes read");
        let (reply, verdicts) = got?;
        let j = Judgement { input, reply, items: verdicts, at: now() };
        if let Ok(v) = serde_json::to_string(&j) {
            let _ = self.store.lock().unwrap().set(&judged_key(job), &v);
        }
        Ok(())
    }

    /// One `claude -p` run with no tools, in a folder of its own.
    fn today_ask(&self, prompt: &str) -> Res<String> {
        let dir = self.paths.home.join("today");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let config = self.config();
        let env = crate::connections::env(&config, &self.active_connection())?;
        let run = review::Run { cwd: &dir, prompt, resume: None, fork: false, env: &env, mcp: None, dirs: &[], web: &[], search: false, context: "", lean: self.config().review.lean_prompt };
        match review::run(&run, |_| {})? {
            review::Stream::Result { text, error: false, .. } => Ok(text),
            review::Stream::Result { text, .. } => Err(format!("Claude failed: {}", crate::proto::first_line(&text, 200))),
            _ => Err("Claude gave no answer.".into()),
        }
    }

    fn today_view_of(&self, job: &str) -> (today::View, Value) {
        let cfg = self.config().today;
        let (mut items, meta) = self.today_items();
        // Your notes of this job, and only of this job (39.12).
        let job_key = if cfg.jobs.contains_key(job) { job } else { EVERYTHING };
        if let Some(j) = self.today_judged(job_key) {
            today_notes::apply(&mut items, &j);
        }
        self.goals_apply(&mut items);
        let (seen, looked) = {
            let store = self.store.lock().unwrap();
            let seen = store.today_seen().unwrap_or_default();
            let looked = store.get(&format!("today.looked:{job}")).ok().flatten().and_then(|v| v.parse().ok());
            (seen, looked)
        };
        (today::view(&items, &cfg, job, &seen, looked, now()), meta)
    }

    /// `today(job)`: the list of one job. Starts a refresh when it is old.
    pub fn today(&self, job: Option<&str>) -> Res<Value> {
        let job = job.unwrap_or(EVERYTHING);
        self.today_restore();
        let mins = self.config().today.refresh_minutes.max(1);
        let (fetched, running) = {
            let mut st = self.today.lock().unwrap();
            st.opened = true;
            (st.fetched, st.running)
        };
        if !running && fetched.is_none_or(|f| now().saturating_sub(f) >= mins * 60) {
            self.today_refresh();
        }
        let (v, mut meta) = self.today_view_of(job);
        let items_for_meta = self.today_goal_items();
        // The repos of this job that no fetch has read yet: the tab says it waits for them.
        let unread: Vec<String> = {
            let st = self.today.lock().unwrap();
            let read = st.data.as_ref().map(|d| d.read.clone()).unwrap_or_default();
            if read.is_empty() { vec![] } else { self.config().today.job_repos(job).into_iter().filter(|r| !read.contains(r)).collect() }
        };
        meta["unread"] = json!(unread);
        let many = v.repos.len() != 1;
        let mut out = serde_json::to_value(&v).map_err(|e| e.to_string())?;
        let (judging, judge_error) = {
            let st = self.today.lock().unwrap();
            (st.judging, st.judge_error.clone())
        };
        let job_key = v.job.clone();
        let reply = self.today_judged(&job_key).map(|j| j.reply).filter(|r| !r.is_empty());
        if let (Some(o), Some(m)) = (out.as_object_mut(), meta.as_object_mut()) {
            o.append(m);
            o.insert("many_repos".into(), json!(many));
            // The repos you picked: Today reads no other.
            o.insert("picked".into(), json!(self.config().today.limit_repos()));
            o.insert("notes".into(), json!(self.job_notes(&job_key)));
            o.insert("judging".into(), json!(judging));
            o.insert("judge_error".into(), json!(judge_error));
            o.insert("reply".into(), json!(reply));
            let (sweeping, note) = {
                let st = self.today.lock().unwrap();
                (st.sweeping, st.sweep_note.clone())
            };
            o.insert("sweeping".into(), json!(sweeping));
            o.insert("sweep_note".into(), json!(note));
            o.insert("done_why".into(), json!(self.today_done_why()));
            self.goals_meta(o, &items_for_meta);
            o.insert("watched".into(), json!(self.today_watch_list().iter().map(|w| today_sweep_key(&w.repo, w.number)).collect::<Vec<_>>()));
        }
        Ok(out)
    }

    /// The board of Your open PRs: every open PR of yours from the last refresh,
    /// with its Switchboard review when one is open (its take: verdict, summary and
    /// steps), so the board can show Claude's summary next to the PR's state.
    pub fn today_board(&self) -> Res<Value> {
        self.today_restore();
        let cfg = self.config().today;
        let (data, me, meta) = {
            let st = self.today.lock().unwrap();
            let meta = json!({ "login": st.me, "updated": st.fetched, "refreshing": st.running, "error": st.error, "loaded": st.data.is_some() });
            (st.data.clone(), st.me.clone(), meta)
        };
        let cards = match (data, me) {
            (Some(d), Some(me)) => today::board(&d, &Ctx { cfg: &cfg, me: me.to_lowercase(), now: now() }),
            _ => vec![],
        };
        let mut meta = meta;
        meta["cards"] = json!(self.with_reviews(cards));
        meta["watched"] = json!(self.today_watch_list().iter().map(|w| today_sweep_key(&w.repo, w.number)).collect::<Vec<_>>());
        Ok(meta)
    }

    /// The cards, each with its Switchboard review when one is open: its take
    /// (verdict, summary, counts), for Claude's summary on the card.
    fn with_reviews(&self, cards: Vec<today::Card>) -> Vec<Value> {
        let reviews: Vec<(String, u64, Value)> = self
            .reviews
            .lock()
            .unwrap()
            .values()
            .map(|r| {
                let guide: Value = r.row.guide.as_deref().and_then(|g| serde_json::from_str(g).ok()).unwrap_or(Value::Null);
                let take = &guide["take"];
                let v = json!({
                    "id": r.row.id, "status": r.status, "round": r.row.round,
                    "verdict": take["verdict"], "summary": take["summary"],
                    "notes": take["notes"].as_array().map(|n| n.len()).unwrap_or(0),
                    "steps": guide["steps"].as_array().map(|s| s.len()).unwrap_or(0),
                });
                (r.row.repo.to_lowercase(), r.row.number, v)
            })
            .collect();
        cards
            .into_iter()
            .map(|c| {
                let review = reviews.iter().find(|(repo, n, _)| *repo == c.repo.to_lowercase() && *n == c.number).map(|(_, _, v)| v.clone());
                let mut v = serde_json::to_value(&c).unwrap_or(Value::Null);
                v["review"] = review.unwrap_or(Value::Null);
                v
            })
            .collect()
    }

    // ---------- the watch list (39.15) ----------

    pub fn today_watch_list(&self) -> Vec<today::Watch> {
        let raw = self.store.lock().unwrap().get(WATCH_KEY).ok().flatten();
        raw.and_then(|r| serde_json::from_str(&r).ok()).unwrap_or_default()
    }

    /// Adds a PR to the watch list (`on`), or takes it off. `pr` is a link or
    /// `owner/repo#123`. An added PR loads at once. Gives the list.
    pub fn today_watch(&self, pr: &str, on: bool) -> Res<Value> {
        let (repo, number) = today::watch_of(pr).ok_or("Paste a PR link, or owner/repo#123.")?;
        let mut list = self.today_watch_list();
        let at = list.iter().position(|w| w.repo.eq_ignore_ascii_case(&repo) && w.number == number);
        match (on, at) {
            (true, None) => {
                let gh = self.gh.read().unwrap().clone();
                let got = fetch_pr(gh.as_ref(), &repo, number)?.ok_or(format!("{repo}#{number} is not a PR you can read."))?;
                list.insert(0, today::Watch { repo: got.repo.clone(), number, at: now() });
                if let Some(d) = self.today.lock().unwrap().data.as_mut() {
                    d.watch.retain(|p| !(p.repo.eq_ignore_ascii_case(&got.repo) && p.number == number));
                    d.watch.push(got);
                }
            }
            (false, Some(i)) => {
                list.remove(i);
            }
            _ => {}
        }
        let v = serde_json::to_string(&list).map_err(|e| e.to_string())?;
        self.store.lock().unwrap().set(WATCH_KEY, &v).map_err(|e| e.to_string())?;
        self.sink.emit("today", json!({ "refreshing": self.today.lock().unwrap().running }));
        Ok(json!(list))
    }

    /// The watch list as cards, with each one's review, and the PRs not loaded yet.
    pub fn today_watching(&self) -> Res<Value> {
        self.today_restore();
        let cfg = self.config().today;
        let list = self.today_watch_list();
        let (data, me, meta) = {
            let st = self.today.lock().unwrap();
            let meta = json!({ "login": st.me, "updated": st.fetched, "refreshing": st.running, "error": st.error, "loaded": st.data.is_some() });
            (st.data.clone(), st.me.clone(), meta)
        };
        let cards = match (data, me) {
            (Some(d), Some(me)) => today::watch_cards(&d, &Ctx { cfg: &cfg, me: me.to_lowercase(), now: now() }, &list),
            _ => vec![],
        };
        let missing: Vec<String> = list
            .iter()
            .filter(|w| !cards.iter().any(|c| c.repo.eq_ignore_ascii_case(&w.repo) && c.number == w.number))
            .map(|w| format!("{}#{}", w.repo, w.number))
            .collect();
        let mut meta = meta;
        meta["cards"] = json!(self.with_reviews(cards));
        meta["missing"] = json!(missing);
        Ok(meta)
    }

    pub fn today_refresh_now(&self) -> Res<()> {
        self.today_refresh();
        Ok(())
    }

    fn today_key(number: u64, changed: bool) -> u64 {
        if changed {
            number + CHANGED_KEY
        } else {
            number
        }
    }

    /// Done, or its undo (SPEC 39.2). Done keeps the newest event of the PR, so
    /// only a newer one brings it back.
    pub fn today_done(&self, repo: &str, number: u64, changed: bool, on: bool) -> Res<()> {
        let (items, _) = self.today_items();
        let event = items
            .iter()
            .filter(|i| i.repo.eq_ignore_ascii_case(repo) && i.number == number)
            .map(|i| i.last_event)
            .max();
        let seen = if on { Seen { done_at: Some(now()), done_event: event, later_until: None } } else { Seen::default() };
        // Your own Done or Undo takes the place of Claude's reason.
        self.today_why_set(repo, number, None);
        let store = self.store.lock().unwrap();
        store.today_set(repo, Self::today_key(number, changed), &seen).map_err(|e| e.to_string())?;
        // A What changed row that the Done of its PR hid: the undo takes that one too.
        if changed && !on {
            let rows = store.today_seen().map_err(|e| e.to_string())?;
            let row = items.iter().find(|i| i.section == today::Section::Changed && i.repo.eq_ignore_ascii_case(repo) && i.number == number);
            if row.is_some_and(|i| today::changed_done(i, &rows).is_some()) {
                store.today_set(repo, number, &Seen::default()).map_err(|e| e.to_string())?;
            }
        }
        drop(store);
        self.sink.emit("today", json!({ "refreshing": self.today.lock().unwrap().running }));
        Ok(())
    }

    /// Later until a time, or `None` to bring it back.
    pub fn today_later(&self, repo: &str, number: u64, changed: bool, until: Option<u64>) -> Res<()> {
        let seen = Seen { later_until: until, ..Seen::default() };
        self.store.lock().unwrap().today_set(repo, Self::today_key(number, changed), &seen).map_err(|e| e.to_string())?;
        self.sink.emit("today", json!({ "refreshing": self.today.lock().unwrap().running }));
        Ok(())
    }

    // ---------- jobs from the window (39.13.4) ----------

    /// A job's form, for Edit job.
    pub fn today_job(&self, name: &str) -> Res<Value> {
        let f = crate::config::JobForm::of(&self.config().today, name).ok_or(format!("No job \"{name}\" in the config."))?;
        serde_json::to_value(f).map_err(|e| e.to_string())
    }

    /// Saves a job to the config. It works at once: Today refreshes.
    pub fn today_job_save(&self, form: &crate::config::JobForm) -> Res<()> {
        let config = crate::config::Config::today_job_save(&self.paths.config, form)?;
        tracing::info!(target: "sb::today", job = %form.name, repos = ?form.repos, "job saved");
        *self.config.write().unwrap() = config;
        self.today.lock().unwrap().fetched = None;
        self.today_refresh();
        Ok(())
    }

    pub fn today_job_remove(&self, name: &str) -> Res<()> {
        let config = crate::config::Config::today_job_remove(&self.paths.config, name)?;
        tracing::info!(target: "sb::today", job = name, "job removed");
        *self.config.write().unwrap() = config;
        self.sink.emit("today", json!({ "refreshing": self.today.lock().unwrap().running }));
        Ok(())
    }

    /// Add a job's check of a repo: whether you can read it, its open counts and
    /// labels, and a guess at its kind (39.13.4).
    pub fn today_repo_check(&self, repo: &str) -> Res<Value> {
        let repo = repo.trim();
        if !crate::config::repo_name_ok(repo) {
            return Err(format!("{repo} is not owner/name."));
        }
        let (owner, name) = repo.split_once('/').unwrap_or_default();
        let q = "query($o: String!, $n: String!) { repository(owner: $o, name: $n) { isPrivate issues(states: OPEN) { totalCount } pullRequests(states: OPEN) { totalCount } labels(first: 100) { nodes { name } } } }";
        let gh = self.gh.read().unwrap().clone();
        let data = gh.graphql(q, json!({ "o": owner, "n": name })).map_err(|e| {
            if e.contains("Could not resolve") { format!("You can't read {repo}, or it does not exist.") } else { e }
        })?;
        match data {
            Some(d) if !d["repository"].is_null() => Ok(crate::today_issues::repo_guess(&d)),
            _ => Err(format!("You can't read {repo}, or it does not exist.")),
        }
    }

    pub fn today_looked(&self, job: &str) -> Res<()> {
        self.store.lock().unwrap().set(&format!("today.looked:{job}"), &now().to_string()).map_err(|e| e.to_string())
    }

    /// The job for a folder: the first job that holds one of its GitHub repos.
    fn today_job_for(&self, dir: &Path) -> String {
        let cfg = self.config().today;
        let repos = crate::repo_context::repos_of(dir);
        cfg.job_names()
            .into_iter()
            .skip(1)
            .find(|j| cfg.job_repos(j).iter().any(|r| repos.iter().any(|x| x.eq_ignore_ascii_case(r))))
            .unwrap_or_else(|| EVERYTHING.to_owned())
    }

    /// Waits for a first list, at most a minute, for `sb today` and the pane tools.
    fn today_wait(&self) {
        self.today_restore();
        let loaded = self.today.lock().unwrap().data.is_some();
        if loaded {
            return;
        }
        self.today_refresh();
        for _ in 0..120 {
            std::thread::sleep(Duration::from_millis(500));
            if !self.today.lock().unwrap().running {
                return;
            }
        }
    }

    /// `sb today` and the pane tools (SPEC 39.8). With a pane, the job of its repo.
    pub(crate) fn today_socket(&self, pane: Option<&str>, job: Option<&str>, item: Option<(String, u64)>) -> Value {
        self.today_wait();
        let job = match (job, pane) {
            (Some(j), _) => j.to_owned(),
            (None, Some(p)) => {
                let dir = self.panes.lock().unwrap().iter().find(|x| x.row.id == p).map(|x| x.row.tree.clone());
                match dir {
                    Some(d) => self.today_job_for(Path::new(&d)),
                    None => EVERYTHING.to_owned(),
                }
            }
            (None, None) => EVERYTHING.to_owned(),
        };
        let (v, meta) = self.today_view_of(&job);
        if let Some((repo, number)) = item {
            let found = v.now.iter().chain(v.sections.iter().flat_map(|s| &s.items)).chain(&v.done).chain(&v.later).find(|i| i.repo.eq_ignore_ascii_case(&repo) && i.number == number);
            return match found {
                Some(i) => json!({ "ok": true, "item": today::item_json(i) }),
                None => json!({ "ok": false, "error": format!("{repo}#{number} is not on Today's list for {job}.") }),
            };
        }
        if meta["loaded"] != json!(true) {
            let why = meta["error"].as_str().unwrap_or("GitHub did not answer");
            return json!({ "ok": false, "error": format!("Today did not load: {why}") });
        }
        let mut text = today::text(&v, v.repos.len() != 1);
        if let Some(e) = meta["error"].as_str() {
            text.push_str(&format!("\nNote: {e}\n"));
        }
        json!({ "ok": true, "job": job, "text": text })
    }
}

// ---------- Check what is already done (39.14) ----------

impl Hub {
    /// Why each row that Check what is already done marked is done, by `repo#n`.
    pub fn today_done_why(&self) -> std::collections::HashMap<String, String> {
        let raw = self.store.lock().unwrap().get(DONE_WHY_KEY).ok().flatten();
        raw.and_then(|r| serde_json::from_str(&r).ok()).unwrap_or_default()
    }

    fn today_why_set(&self, repo: &str, number: u64, why: Option<&str>) {
        let mut all = self.today_done_why();
        let k = crate::today_sweep::key(repo, number);
        let changed = match why {
            Some(w) => all.insert(k, w.to_owned()).as_deref() != Some(w),
            None => all.remove(&k).is_some(),
        };
        if changed {
            if let Ok(v) = serde_json::to_string(&all) {
                let _ = self.store.lock().unwrap().set(DONE_WHY_KEY, &v);
            }
        }
    }

    /// Starts a run in its own thread. On its own (`force` false) it runs at most once
    /// an hour; the button runs it now and reads every row again.
    pub fn today_sweep(&self, force: bool) {
        {
            let mut st = self.today.lock().unwrap();
            if st.sweeping || st.data.is_none() || st.me.is_none() {
                return;
            }
            if !force && st.swept_at.is_some_and(|t| now().saturating_sub(t) < SWEEP_EVERY) {
                return;
            }
            st.sweeping = true;
        }
        self.sink.emit("today", json!({ "refreshing": self.today.lock().unwrap().running }));
        let me = self.me.clone();
        let spawned = std::thread::Builder::new().name("sb-today-sweep".into()).spawn(move || {
            let Some(hub) = me.upgrade() else { return };
            let t0 = std::time::Instant::now();
            let got = hub.today_sweep_once(force);
            tracing::info!(target: "sb::today", ms = t0.elapsed().as_millis() as u64, ok = got.is_ok(), "checked what is done");
            {
                let mut st = hub.today.lock().unwrap();
                st.sweeping = false;
                st.swept_at = Some(now());
                st.sweep_note = Some(match got {
                    Ok(note) => note,
                    Err(e) => format!("Check what is done failed: {e}"),
                });
            }
            hub.sink.emit("today", json!({ "refreshing": hub.today.lock().unwrap().running }));
        });
        if spawned.is_err() {
            self.today.lock().unwrap().sweeping = false;
        }
    }

    pub fn today_sweep_now(&self) -> Res<()> {
        self.today_sweep(true);
        Ok(())
    }

    /// One run: the rows GitHub can not clear by itself, then your open tasks.
    fn today_sweep_once(&self, force: bool) -> Res<String> {
        use crate::today_sweep as sw;
        let cfg = self.config().today;
        let (data, breaks, me) = {
            let st = self.today.lock().unwrap();
            (st.data.clone(), st.breaks.clone(), st.me.clone())
        };
        let me = me.ok_or("no GitHub login yet")?;
        let items = self.today_raw(data, breaks, Some(me.clone()), &cfg);
        let seen = self.store.lock().unwrap().today_seen().map_err(|e| e.to_string())?;
        let swept: std::collections::HashMap<String, u64> =
            self.store.lock().unwrap().get(SWEPT_KEY).ok().flatten().and_then(|r| serde_json::from_str(&r).ok()).unwrap_or_default();
        let open_now = |i: &Item| {
            let st = seen.get(&today::key(i)).cloned().unwrap_or_default();
            st.done_at.is_none_or(|d| i.last_event > st.done_event.unwrap_or(d)) && st.later_until.is_none_or(|u| u <= now())
        };
        let rows: Vec<Item> = items
            .into_iter()
            .filter(|i| matches!(i.section, today::Section::Fresh | today::Section::Assigned | today::Section::Triage | today::Section::Waiting))
            .filter(open_now)
            .filter(|i| force || swept.get(&sw::key(&i.repo, i.number)) != Some(&i.last_event))
            .take(SWEEP_MAX)
            .collect();
        // Your open tasks with GitHub links.
        let tasks: Vec<crate::tasks::Task> = self.tasks()?.tasks.into_iter().filter(|t| t.status != "done" && t.deleted.is_none()).collect();
        let task_links: Vec<(String, Vec<(String, u64)>)> =
            tasks.iter().map(|t| (t.id.clone(), t.links.iter().filter_map(|l| sw::link_of(l)).collect::<Vec<_>>())).filter(|(_, l)| !l.is_empty()).collect();
        let mut wanted: Vec<(String, u64)> = rows.iter().map(|i| (i.repo.clone(), i.number)).collect();
        for (_, links) in &task_links {
            for l in links {
                if !wanted.iter().any(|w| w.0.eq_ignore_ascii_case(&l.0) && w.1 == l.1) {
                    wanted.push(l.clone());
                }
            }
        }
        let ev = self.today_evidence(&wanted, &me);
        let found = |repo: &str, n: u64| ev.iter().find(|e| e.repo.eq_ignore_ascii_case(repo) && e.number == n);
        // The sure ones: closed or merged.
        let mut marked: Vec<(Item, String)> = vec![];
        let mut ask: Vec<(&Item, &sw::Evidence)> = vec![];
        for i in &rows {
            let Some(e) = found(&i.repo, i.number) else { continue };
            if let Some(why) = sw::sure(e) {
                marked.push((i.clone(), why));
            } else if sw::worth_asking(e, i.reasons.first().map(|r| r.at).unwrap_or(0)) {
                ask.push((i, e));
            }
        }
        // The rest that have a hint: one Claude run.
        let mut error = None;
        if !ask.is_empty() {
            let asks: Vec<sw::Ask> = ask.iter().map(|(i, e)| sw::Ask { line: &i.line, asked: i.reasons.first().map(|r| r.at).unwrap_or(0), e }).collect();
            match self.today_ask(&sw::prompt(&asks)).and_then(|t| sw::answer(&t, &asks)) {
                Ok(done) => {
                    for (k, why) in done {
                        if let Some((i, _)) = ask.iter().find(|(i, _)| sw::key(&i.repo, i.number) == k) {
                            marked.push(((*i).clone(), why));
                        }
                    }
                }
                Err(e) => error = Some(e),
            }
        }
        for (i, why) in &marked {
            let s = Seen { done_at: Some(now()), done_event: Some(i.last_event), later_until: None };
            self.store.lock().unwrap().today_set(&i.repo, today::key(i).1, &s).map_err(|e| e.to_string())?;
            self.today_why_set(&i.repo, i.number, Some(&format!("Claude: {why}")));
        }
        // Remember what was read, so the next run on its own skips it.
        let mut swept = swept;
        for i in &rows {
            if found(&i.repo, i.number).is_some() {
                swept.insert(sw::key(&i.repo, i.number), i.last_event);
            }
        }
        if let Ok(v) = serde_json::to_string(&swept) {
            let _ = self.store.lock().unwrap().set(SWEPT_KEY, &v);
        }
        // Tasks whose links are all merged or closed.
        let mut tasks_done = 0;
        for (id, links) in &task_links {
            let evs: Vec<sw::Evidence> = links.iter().filter_map(|(r, n)| found(r, *n).cloned()).collect();
            let Some(note) = sw::task_done(links, &evs) else { continue };
            let Some(t) = tasks.iter().find(|t| &t.id == id) else { continue };
            let notes = if t.notes.trim().is_empty() { note } else { format!("{}\n\n{note}", t.notes.trim_end()) };
            let fields = crate::tasks::TaskFields { title: t.title.clone(), notes, priority: t.priority.clone(), repo: t.repo.clone(), points: t.points, tags: t.tags.clone(), links: t.links.clone() };
            if self.task_edit(id, fields).and_then(|_| self.task_status(id, "done", None)).is_ok() {
                tasks_done += 1;
            }
        }
        let mut parts = vec![];
        if !marked.is_empty() {
            parts.push(format!("{} {} done", marked.len(), if marked.len() == 1 { "row was" } else { "rows were" }));
        }
        if tasks_done > 0 {
            parts.push(format!("{tasks_done} {} done", if tasks_done == 1 { "task is" } else { "tasks are" }));
        }
        let note = if parts.is_empty() { format!("Checked {} rows: nothing more is done.", rows.len()) } else { format!("Found {}. See Done.", parts.join(" and ")) };
        match error {
            Some(e) if marked.is_empty() => Err(e),
            _ => Ok(note),
        }
    }

    /// What GitHub says now about each issue or PR, 8 at a time. One that does not
    /// load is left out.
    fn today_evidence(&self, wanted: &[(String, u64)], me: &str) -> Vec<crate::today_sweep::Evidence> {
        let gh = self.gh.read().unwrap().clone();
        let mut out = vec![];
        for chunk in wanted.chunks(8) {
            let got: Vec<Option<crate::today_sweep::Evidence>> = std::thread::scope(|s| {
                let hs: Vec<_> = chunk
                    .iter()
                    .map(|(repo, n)| {
                        let gh = gh.clone();
                        s.spawn(move || {
                            let (o, name) = repo.split_once('/')?;
                            let v = gh.graphql(crate::today_sweep::query(), json!({ "o": o, "n": name, "num": n })).ok()??;
                            crate::today_sweep::parse(&v, repo, *n, me)
                        })
                    })
                    .collect();
                hs.into_iter().map(|h| h.join().ok().flatten()).collect()
            });
            out.extend(got.into_iter().flatten());
        }
        out
    }
}

/// Every repo of every job, in lower case and sorted.
fn job_repos(cfg: &today::TodayCfg) -> Vec<String> {
    let mut v: Vec<String> = cfg.jobs.values().flat_map(|j| j.repos.iter().map(|r| r.to_lowercase())).collect();
    v.sort();
    v.dedup();
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A real run against GitHub, read only:
    /// `cargo test -p switchboard-core live_today -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn live_today() {
        let cfg = crate::config::Config::load(&crate::paths::Paths::from_env().config).unwrap_or_default().today;
        let gh = crate::gh::RealGh;
        let me = cfg.user.clone().unwrap_or_else(|| gh.login().unwrap());
        let t = now();
        let t0 = std::time::Instant::now();
        let (data, err) = fetch(&gh, &me, &cfg, t);
        let data = data.expect("no data");
        let items = today::items(&data, &[], &Ctx { cfg: &cfg, me: me.to_lowercase(), now: t });
        let v = today::view(&items, &cfg, EVERYTHING, &Default::default(), None, t);
        println!("{} ms, {} open, {} closed, error {err:?}\n{}", t0.elapsed().as_millis(), data.open.len(), data.closed.len(), today::text(&v, true));
    }

    /// GitHub with `total` PRs that times out on a page of more than 10.
    fn paged(total: u64, calls: &std::sync::Mutex<Vec<String>>, query: &str, vars: Value) -> Res<Option<Value>> {
        let n: u64 = query.split("first: ").nth(1).and_then(|r| r.split(',').next()).and_then(|x| x.trim().parse().ok()).unwrap();
        calls.lock().unwrap().push(format!("{n}@{}", vars["after"]));
        if n > 10 {
            return Err("gh: HTTP 502: timeout".into());
        }
        let from: u64 = vars["after"].as_str().map(|c| c.parse().unwrap()).unwrap_or(0);
        let to = (from + n).min(total);
        let nodes: Vec<Value> = (from..to)
            .map(|k| json!({ "number": k + 1, "title": "t", "url": "u", "state": "OPEN", "author": { "login": "me" }, "repository": { "nameWithOwner": "o/r" } }))
            .collect();
        Ok(Some(json!({ "search": { "nodes": nodes, "pageInfo": { "hasNextPage": to < total, "endCursor": to.to_string() } } })))
    }

    #[test]
    fn a_slow_github_costs_pages_not_prs() {
        // The fall back to a page of 10 once lost every PR after the 10th: 7 of 17.
        let calls = std::sync::Mutex::new(vec![]);
        let got = search_with(&|q: &str, v: Value| paged(17, &calls, q, v), "author:me").unwrap();
        let nums: Vec<u64> = got.iter().map(|p| p.number).collect();
        assert_eq!(nums, (1..=17).collect::<Vec<_>>());
        assert_eq!(calls.lock().unwrap().len(), 3, "25 fails, then 10 and 10: {:?}", calls.lock().unwrap());
        // A login error does not retry, and the first failed page is the error.
        let e = search_with(&|_: &str, _: Value| Err("gh: not logged in".into()), "q").unwrap_err();
        assert!(e.contains("not logged in"));
        // A later page that fails keeps the pages before it.
        let k = std::sync::Mutex::new(0);
        let got = search_with(
            &|q: &str, v: Value| {
                let mut k = k.lock().unwrap();
                *k += 1;
                if *k > 2 {
                    return Err("timeout".into());
                }
                paged(30, &std::sync::Mutex::new(vec![]), &q.replace("first: 25", "first: 10"), v)
            },
            "q",
        )
        .unwrap();
        assert_eq!(got.len(), 20);
        // No page info (an old fake, or the last page) reads one page.
        let one = search_with(&|_: &str, _: Value| Ok(Some(json!({ "search": { "nodes": [] } }))), "q").unwrap();
        assert!(one.is_empty());
    }

    #[test]
    fn ymd_matches_known_days() {
        assert_eq!(ymd(0), "1970-01-01");
        assert_eq!(ymd(crate::chat::epoch("2026-11-23T12:00:00Z").unwrap()), "2026-11-23");
        assert_eq!(ymd(crate::chat::epoch("2000-02-29T23:59:59Z").unwrap()), "2000-02-29");
        assert_eq!(ymd(crate::chat::epoch("2024-03-01T00:00:00Z").unwrap()), "2024-03-01");
    }

    #[test]
    fn searches_cover_the_buckets() {
        let mut cfg = today::TodayCfg { only: vec!["sigp/lighthouse".into()], ..Default::default() };
        cfg.repos.insert("sigp/lighthouse".into(), today::RepoRules { areas: [("store".into(), today::AreaCfg::default())].into(), ..Default::default() });
        let t = crate::chat::epoch("2026-11-23T12:00:00Z").unwrap();
        let (open, area, closed) = searches("eserilev", &cfg, t);
        assert_eq!(open[0], "is:pr is:open archived:false author:eserilev repo:sigp/lighthouse");
        assert!(open[2].contains("updated:>=2026-10-24"));
        assert_eq!(area, ["repo:sigp/lighthouse is:pr is:open -author:eserilev updated:>=2026-10-24"]);
        assert_eq!(closed, "is:pr author:eserilev is:closed closed:>=2026-11-20 repo:sigp/lighthouse");
    }

    #[test]
    fn only_limits_every_search_to_its_repos() {
        let mut cfg = today::TodayCfg { only: vec!["sigp/lighthouse".into()], ..Default::default() };
        cfg.repos.insert("sigp/lighthouse".into(), today::RepoRules { areas: [("store".into(), today::AreaCfg::default())].into(), ..Default::default() });
        cfg.repos.insert("eserilev/lighthouse".into(), today::RepoRules { areas: [("store".into(), today::AreaCfg::default())].into(), ..Default::default() });
        let t = crate::chat::epoch("2026-11-23T12:00:00Z").unwrap();
        let (open, area, closed) = searches("eserilev", &cfg, t);
        assert!(open.iter().all(|q| q.ends_with(" repo:sigp/lighthouse")), "{open:?}");
        assert_eq!(area, ["repo:sigp/lighthouse is:pr is:open -author:eserilev updated:>=2026-10-24"]);
        assert!(closed.ends_with(" repo:sigp/lighthouse"));
        assert!(cfg.reads("SIGP/Lighthouse") && !cfg.reads("eserilev/lighthouse"));
        // With no repo picked, Today reads none: not every repo you touch.
        assert!(!today::TodayCfg::default().reads("eserilev/lighthouse"));
        assert!(today::TodayCfg::default().limit_repos().is_empty());
    }

    #[test]
    fn a_jobs_repo_counts_as_picked_beside_only() {
        let mut cfg = today::TodayCfg { only: vec!["sigp/lighthouse".into()], ..Default::default() };
        cfg.jobs.insert("Bug bounty".into(), today::JobCfg { repos: vec!["ethereum-bounty/lighthouse".into()], ..Default::default() });
        assert!(cfg.reads("ethereum-bounty/lighthouse") && cfg.reads("sigp/lighthouse"));
        assert_eq!(cfg.limit_repos(), ["ethereum-bounty/lighthouse", "sigp/lighthouse"]);
        let t = crate::chat::epoch("2026-11-23T12:00:00Z").unwrap();
        let (open, _, closed) = searches("eserilev", &cfg, t);
        assert!(open.iter().all(|q| q.contains(" repo:ethereum-bounty/lighthouse") && q.contains(" repo:sigp/lighthouse")), "{open:?}");
        assert!(closed.contains(" repo:ethereum-bounty/lighthouse"));
        // A job alone, with no `only`, is picked too.
        cfg.only.clear();
        assert!(cfg.reads("ethereum-bounty/lighthouse") && !cfg.reads("sigp/lighthouse"));
    }
}

