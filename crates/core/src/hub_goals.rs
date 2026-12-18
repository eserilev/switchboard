//! Goals of Today in the hub (SPEC 39.16): the store, the Claude run that puts items
//! on goals, your fixes, and the goal chat, where Claude helps you write a goal in
//! rounds. `goals.rs` and `goal_chat.rs` hold the pure parts.

use crate::goal_chat::{self, Draft};
use crate::goals::{self, Effect, Fix, Goals, Judged};
use crate::hub::Hub;
use crate::now;
use crate::review;
use crate::today::Item;
use serde_json::{json, Map, Value};
use std::collections::HashMap;

type Res<T> = Result<T, String>;

const GOALS_KEY: &str = "today.goals";
const JUDGED_KEY: &str = "today.goal_judged";
const FIX_KEY: &str = "today.goal_fix";
const DRAFT_KEY: &str = "today.goal_draft";
/// The most batches of one goal run: a long list waits for the next refresh.
const RUNS_MAX: usize = 6;

impl Hub {
    fn setting<T: serde::de::DeserializeOwned + Default>(&self, key: &str) -> T {
        let raw = self.store.lock().unwrap().get(key).ok().flatten();
        raw.and_then(|r| serde_json::from_str(&r).ok()).unwrap_or_default()
    }

    fn set_setting<T: serde::Serialize>(&self, key: &str, v: &T) -> Res<()> {
        let s = serde_json::to_string(v).map_err(|e| e.to_string())?;
        self.store.lock().unwrap().set(key, &s).map_err(|e| e.to_string())
    }

    pub fn goals(&self) -> Goals {
        self.setting(GOALS_KEY)
    }

    fn goal_judged(&self) -> HashMap<String, Judged> {
        self.setting(JUDGED_KEY)
    }

    fn goal_fixes(&self) -> HashMap<String, Fix> {
        self.setting(FIX_KEY)
    }

    fn emit_today(&self) {
        self.sink.emit("today", json!({ "refreshing": self.today.lock().unwrap().running }));
    }

    /// Puts the goals on the items, for a view.
    pub(crate) fn goals_apply(&self, items: &mut [Item]) {
        let g = self.goals();
        goals::apply(items, &g, &self.goal_judged(), &self.goal_fixes(), &crate::hub_today::ymd(now()));
    }

    /// Every item of the last refresh, with its goal: for the counts of the goal views.
    pub(crate) fn today_goal_items(&self) -> Vec<Item> {
        let (mut items, _) = self.today_items();
        self.goals_apply(&mut items);
        items
    }

    /// The goals part of `today`: each goal with its count, Not now, and the runs.
    pub(crate) fn goals_meta(&self, o: &mut Map<String, Value>, items: &[Item]) {
        let g = self.goals();
        let list: Vec<Value> = g
            .goals
            .iter()
            .enumerate()
            .map(|(p, x)| {
                let mut keys: Vec<String> = items.iter().filter(|i| i.goal.as_ref().is_some_and(|m| m.id == x.id)).map(|i| goals::key(&i.repo, i.number)).collect();
                keys.sort();
                keys.dedup();
                let repos: std::collections::BTreeSet<String> = items.iter().filter(|i| i.goal.as_ref().is_some_and(|m| m.id == x.id)).map(|i| i.repo.to_lowercase()).collect();
                json!({ "id": x.id, "place": p + 1, "name": x.name, "deadline": x.deadline, "count": keys.len(), "repos": repos.len() })
            })
            .collect();
        let st = self.today.lock().unwrap();
        o.insert("goals".into(), json!(list));
        o.insert("not_now".into(), json!(g.not_now));
        o.insert("goal_judging".into(), json!(st.goal_judging));
        o.insert("goal_error".into(), json!(st.goal_error));
        o.insert("draft_busy".into(), json!(st.draft_busy));
    }

    // ---------- commands ----------

    /// `today_goals`: your goals and Not now, for Edit goals.
    pub fn today_goals(&self) -> Res<Value> {
        serde_json::to_value(self.goals()).map_err(|e| e.to_string())
    }

    /// `today_goals_save(goals)`: the whole list from Edit goals, in its order. A goal
    /// with id 0 is new. Claude reads the list again for the changed goals.
    pub fn today_goals_save(&self, mut g: Goals) -> Res<()> {
        if g.goals.len() > goals::GOALS_MAX {
            return Err(format!("At most {} goals.", goals::GOALS_MAX));
        }
        let old = self.goals();
        let mut next = old.goals.iter().map(|x| x.id).chain(g.goals.iter().map(|x| x.id)).max().unwrap_or(0) + 1;
        let mut clean = vec![];
        for x in g.goals.drain(..) {
            let mut x = goals::clean_goal(x)?;
            if x.id == 0 {
                x.id = next;
                next += 1;
            }
            clean.push(x);
        }
        g.goals = clean;
        let mut next_n = g.not_now.iter().map(|n| n.id).max().unwrap_or(0) + 1;
        g.not_now = g
            .not_now
            .into_iter()
            .filter_map(|mut n| {
                n.name = n.name.trim().chars().take(60).collect();
                n.words = n.words.iter().map(|w| w.trim().to_owned()).filter(|w| !w.is_empty()).take(12).collect();
                if n.words.is_empty() && !n.name.is_empty() {
                    n.words = vec![n.name.clone()];
                }
                if n.id == 0 {
                    n.id = next_n;
                    next_n += 1;
                }
                (!n.name.is_empty()).then_some(n)
            })
            .take(goals::NOT_NOW_MAX)
            .collect();
        self.set_setting(GOALS_KEY, &g)?;
        // A fix that names a goal you removed is gone too.
        let mut fixes = self.goal_fixes();
        fixes.retain(|_, f| f.goal.is_none_or(|id| g.goals.iter().any(|x| x.id == id)));
        self.set_setting(FIX_KEY, &fixes)?;
        self.emit_today();
        self.goals_judge();
        Ok(())
    }

    /// `today_goal_fix(repo, number, goal, effect, clear)`: you put an item on a goal,
    /// or on none (`goal` null). `clear` drops your fix: the hint or Claude decide again.
    pub fn today_goal_fix(&self, repo: &str, number: u64, goal: Option<u64>, effect: Option<String>, clear: bool) -> Res<()> {
        let k = goals::key(repo, number);
        let mut fixes = self.goal_fixes();
        if clear {
            fixes.remove(&k);
        } else {
            if let Some(id) = goal {
                if !self.goals().goals.iter().any(|g| g.id == id) {
                    return Err("That goal is gone.".into());
                }
            }
            let effect = match effect.as_deref().map(str::to_lowercase).as_deref() {
                Some("blocks") => Some(Effect::Blocks),
                Some("related") => Some(Effect::Related),
                Some("moves") | None => Some(Effect::Moves),
                Some(x) => return Err(format!("No such effect: {x}.")),
            };
            fixes.insert(k, Fix { goal, effect: goal.and(effect) });
        }
        self.set_setting(FIX_KEY, &fixes)?;
        self.emit_today();
        Ok(())
    }

    // ---------- the goal run ----------

    /// Starts the Claude run that puts the new and changed items on goals. One at a
    /// time; a change during a run runs again after it.
    pub(crate) fn goals_judge(&self) {
        if self.goals().goals.is_empty() {
            return;
        }
        {
            let mut st = self.today.lock().unwrap();
            if st.goal_judging {
                st.goal_again = true;
                return;
            }
            st.goal_judging = true;
        }
        let me = self.me.clone();
        let spawned = std::thread::Builder::new().name("sb-today-goals".into()).spawn(move || {
            let Some(hub) = me.upgrade() else { return };
            hub.emit_today();
            loop {
                let err = hub.goals_judge_once().err();
                let mut st = hub.today.lock().unwrap();
                st.goal_error = err;
                if !st.goal_again {
                    st.goal_judging = false;
                    break;
                }
                st.goal_again = false;
            }
            hub.emit_today();
        });
        if spawned.is_err() {
            self.today.lock().unwrap().goal_judging = false;
        }
    }

    /// Batches until every item has an answer for its input, or `RUNS_MAX`.
    fn goals_judge_once(&self) -> Res<()> {
        for _ in 0..RUNS_MAX {
            let g = self.goals();
            let (items, _) = self.today_items();
            let judged = self.goal_judged();
            let batch = goals::to_read(&g, &items, &judged);
            if batch.is_empty() {
                return Ok(());
            }
            let t0 = std::time::Instant::now();
            let text = self.goal_ask(&goals::prompt(&g, &batch), None, false)?.0;
            let got = goals::parse(&text, &g, &batch)?;
            tracing::info!(target: "sb::today", items = batch.len(), answered = got.len(), ms = t0.elapsed().as_millis() as u64, "goals read");
            let mut judged = self.goal_judged();
            let gfp = goals::goals_fp(&g);
            for it in &batch {
                let k = goals::key(&it.repo, it.number);
                // An item Claude left out counts as no goal, so it is not asked again.
                let j = got.get(&k).cloned().unwrap_or(Judged { fp: goals::item_fp(&gfp, it), goal: None, effect: None, why: String::new() });
                judged.insert(k, j);
            }
            // Answers for items that left the list go.
            let live: std::collections::HashSet<String> = items.iter().map(|i| goals::key(&i.repo, i.number)).collect();
            judged.retain(|k, _| live.contains(k));
            self.set_setting(JUDGED_KEY, &judged)?;
            self.emit_today();
        }
        Ok(())
    }

    /// One `claude -p` run in the Today folder. `resume`: a session to go on with;
    /// `research`: it may read the spec clones and the sites of the review config.
    /// Returns the text and the session.
    fn goal_ask(&self, prompt: &str, resume: Option<&str>, research: bool) -> Res<(String, Option<String>)> {
        let dir = self.paths.home.join("today");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let config = self.config();
        let env = crate::connections::env(&config, &self.active_connection())?;
        let dirs = if research { crate::hub_review::spec_dirs(&config) } else { vec![] };
        let web: Vec<String> = if research { config.review.web_domains.clone() } else { vec![] };
        let run = review::Run {
            cwd: &dir,
            prompt,
            resume,
            fork: false,
            env: &env,
            mcp: None,
            dirs: &dirs,
            web: &web,
            search: research && config.review.web_search,
            context: "",
            lean: config.review.lean_prompt,
        };
        let mut session = resume.map(str::to_owned);
        let res = review::run(&run, |ev| {
            if let review::Stream::Init { session: s, .. } = ev {
                session = Some(s.clone());
            }
        })?;
        match res {
            review::Stream::Result { text, error: false, .. } => Ok((text, session)),
            review::Stream::Result { text, .. } => Err(format!("Claude failed: {}", crate::proto::first_line(&text, 200))),
            _ => Err("Claude gave no answer.".into()),
        }
    }

    // ---------- the goal chat ----------

    fn draft(&self) -> Option<Draft> {
        let raw = self.store.lock().unwrap().get(DRAFT_KEY).ok().flatten();
        raw.filter(|r| !r.is_empty()).and_then(|r| serde_json::from_str(&r).ok())
    }

    fn set_draft(&self, d: Option<&Draft>) -> Res<()> {
        match d {
            Some(d) => self.set_setting(DRAFT_KEY, d),
            None => self.store.lock().unwrap().set(DRAFT_KEY, "").map_err(|e| e.to_string()),
        }
    }

    /// `goal_draft`: the goal you write with Claude now, or null.
    pub fn goal_draft(&self) -> Res<Value> {
        let busy = self.today.lock().unwrap().draft_busy;
        Ok(match self.draft() {
            Some(d) => {
                let mut v = serde_json::to_value(&d).map_err(|e| e.to_string())?;
                v["busy"] = json!(busy);
                v
            }
            None => Value::Null,
        })
    }

    /// `goal_draft_send(text, refine)`: your words to Claude. With no draft, or a draft
    /// of another goal, it starts one: of a new goal, or of goal `refine`. Claude
    /// answers in the background; the window hears `today`.
    pub fn goal_draft_send(&self, text: &str, refine: Option<u64>) -> Res<()> {
        let text: String = text.trim().chars().take(2000).collect();
        if text.is_empty() {
            return Err("Write the goal in your words first.".into());
        }
        {
            let mut st = self.today.lock().unwrap();
            if st.draft_busy {
                return Err("Claude is still on the last round. Wait for it.".into());
            }
            st.draft_busy = true;
        }
        let g = self.goals();
        let mut d = match self.draft() {
            Some(d) if d.refine == refine || refine.is_none() => d,
            _ => Draft::new(refine.and_then(|id| g.goals.iter().find(|x| x.id == id).cloned())),
        };
        d.turns.push(goal_chat::Turn::me(&text, now()));
        d.error = None;
        if let Err(e) = self.set_draft(Some(&d)) {
            self.today.lock().unwrap().draft_busy = false;
            return Err(e);
        }
        self.emit_today();
        let me = self.me.clone();
        let spawned = std::thread::Builder::new().name("sb-goal-chat".into()).spawn(move || {
            let Some(hub) = me.upgrade() else { return };
            let res = hub.goal_round(d.clone(), &text);
            let mut d = hub.draft().unwrap_or(d);
            if let Err(e) = res {
                d.error = Some(e);
                let _ = hub.set_draft(Some(&d));
            }
            hub.today.lock().unwrap().draft_busy = false;
            hub.emit_today();
        });
        if spawned.is_err() {
            self.today.lock().unwrap().draft_busy = false;
            return Err("The goal chat did not start.".into());
        }
        Ok(())
    }

    fn goal_round(&self, mut d: Draft, text: &str) -> Res<()> {
        let g = self.goals();
        let (mut items, _) = self.today_items();
        self.goals_apply(&mut items);
        let prompt = match d.session {
            None => goal_chat::first_prompt(text, d.refine_goal.as_ref(), &g, &items),
            Some(_) => goal_chat::next_prompt(text),
        };
        let t0 = std::time::Instant::now();
        let (reply, session) = self.goal_ask(&prompt, d.session.as_deref(), true)?;
        let secs = t0.elapsed().as_secs();
        let round = goal_chat::parse(&reply, &items, &d)?;
        d.session = session.or(d.session);
        d.apply(round, secs, now());
        self.set_draft(Some(&d))
    }

    /// `goal_draft_save`: the draft becomes a goal: in place of the goal it refines,
    /// or after your other goals. Its matches count at once, as Claude's answers.
    pub fn goal_draft_save(&self) -> Res<u64> {
        let d = self.draft().ok_or("There is no goal draft.")?;
        if self.today.lock().unwrap().draft_busy {
            return Err("Claude is still on the last round. Wait for it.".into());
        }
        let mut g = self.goals();
        let mut goal = goals::clean_goal(d.goal.clone())?;
        let id = match d.refine.filter(|id| g.goals.iter().any(|x| x.id == *id)) {
            Some(id) => {
                goal.id = id;
                if let Some(x) = g.goals.iter_mut().find(|x| x.id == id) {
                    *x = goal;
                }
                id
            }
            None => {
                if g.goals.len() >= goals::GOALS_MAX {
                    return Err(format!("At most {} goals. Remove one first.", goals::GOALS_MAX));
                }
                goal.id = g.goals.iter().map(|x| x.id).max().unwrap_or(0) + 1;
                let id = goal.id;
                g.goals.push(goal);
                id
            }
        };
        self.set_setting(GOALS_KEY, &g)?;
        // The matches of the chat are Claude's answers for the new goals.
        let (items, _) = self.today_items();
        let gfp = goals::goals_fp(&g);
        let mut judged = self.goal_judged();
        for m in &d.matches {
            if let Some(it) = items.iter().find(|i| goals::key(&i.repo, i.number) == m.item) {
                judged.insert(m.item.clone(), Judged { fp: goals::item_fp(&gfp, it), goal: Some(id), effect: Some(m.effect), why: m.why.clone() });
            }
        }
        self.set_setting(JUDGED_KEY, &judged)?;
        self.set_draft(None)?;
        self.emit_today();
        self.goals_judge();
        Ok(id)
    }

    /// `goal_draft_discard`: drops the draft. Your goals do not change.
    pub fn goal_draft_discard(&self) -> Res<()> {
        if self.today.lock().unwrap().draft_busy {
            return Err("Claude is still on the last round. Wait for it.".into());
        }
        self.set_draft(None)?;
        self.emit_today();
        Ok(())
    }
}
