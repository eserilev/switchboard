//! The commands of the window, for the app and for `sb serve` (SPEC 29). One table,
//! so the two can never drift apart. Arguments come as a JSON object, with the
//! camelCase names that Tauri uses, or the snake_case names.

use crate::hub::{Hub, OpenReq};
use crate::screens::{Win, LOCAL};
use crate::hub_review::{Anchor, NewComment};
use crate::tasks::{NewSprint, NewTask, Place, TaskFields, TaskMove};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use serde_json::{json, Value};

type Res<T> = Result<T, String>;

fn b64(s: &[u8]) -> String {
    B64.encode(s)
}

/// `round_of` as Tauri names it: `roundOf`.
fn camel(name: &str) -> String {
    let mut out = String::new();
    let mut up = false;
    for c in name.chars() {
        if c == '_' {
            up = true;
        } else if up {
            out.extend(c.to_uppercase());
            up = false;
        } else {
            out.push(c);
        }
    }
    out
}

/// One argument. A missing one is null, so an `Option` gets `None`.
fn arg<T: serde::de::DeserializeOwned>(args: &Value, name: &str) -> Res<T> {
    let v = args.get(camel(name)).or_else(|| args.get(name)).cloned().unwrap_or(Value::Null);
    serde_json::from_value(v).map_err(|e| format!("argument {name}: {e}"))
}

/// The commands that run in the order the window sends them (SPEC 29): they change
/// what the window shows, or type in a pane. The app sends them in one lane, and
/// `sb serve` runs them in its read loop. The other commands run side by side.
pub const ORDERED: &[&str] = &[
    "pane_expand",
    "pane_attach",
    "pane_detach",
    "pane_collapse",
    "pane_resize",
    "part_resize",
    "pane_input",
    "pane_image",
];

/// The hub, and the window that sent the command (SPEC 41.8). A command body
/// reads the hub through it; a screen command passes the window on.
pub struct Ctx<'a> {
    pub hub: &'a Hub,
    pub win: Win,
}

impl std::ops::Deref for Ctx<'_> {
    type Target = Hub;
    fn deref(&self) -> &Hub {
        self.hub
    }
}

macro_rules! commands {
    ($( $name:ident ( $($a:ident : $ty:ty),* ) -> $ret:ty => |$h:ident| $body:expr; )*) => {
        /// The name of every command that [`dispatch`] knows.
        pub const COMMANDS: &[&str] = &[$(stringify!($name)),*];

        /// Runs one command of the app's own window on the hub. It can block: call it off the UI thread.
        pub fn dispatch(hub: &Hub, name: &str, args: &Value) -> Res<Value> {
            dispatch_in(hub, LOCAL, name, args)
        }

        /// Runs one command of a window on the hub. It can block: call it off the UI thread.
        pub fn dispatch_in(hub: &Hub, win: Win, name: &str, args: &Value) -> Res<Value> {
            match name {
                $(
                    stringify!($name) => {
                        $( let $a: $ty = arg(args, stringify!($a))?; )*
                        let $h = Ctx { hub, win };
                        let out: Res<$ret> = $body;
                        out.and_then(|v| serde_json::to_value(v).map_err(|e| e.to_string()))
                    }
                )*
                other => Err(format!("unknown command {other}")),
            }
        }
    };
}

commands! {
    panes() -> Value => |h| Ok(json!(h.views()));
    pane_open(req: OpenReq) -> Value => |h| h.open(req).map(|v| json!(v));
    pane_expand(id: String) -> String => |h| h.expand_in(h.win, &id).map(|s| b64(&s));
    pane_collapse() -> () => |h| { h.collapse_in(h.win); Ok(()) };
    pane_resize(cols: u16, rows: u16) -> () => |h| h.resize_in(h.win, cols, rows);
    pane_attach(id: String, owner: String, cols: u16, rows: u16) -> String => |h| h.attach_in(h.win, &id, &owner, cols, rows).map(|s| b64(&s));
    pane_detach(id: String) -> () => |h| { h.detach_in(h.win, &id); Ok(()) };
    part_resize(id: String, cols: u16, rows: u16) -> () => |h| h.part_resize(&id, cols, rows);
    shell_open(tree: String) -> String => |h| h.shell_open(std::path::Path::new(&tree));
    pane_seen(id: String) -> () => |h| h.seen(&id);
    pane_close(id: String) -> () => |h| h.close(&id);
    handover_out(id: String) -> Value => |h| h.handover_out(&id).map(|v| json!(v));
    handover_take() -> Value => |h| h.handover_take().map(|v| json!(v));
    mail_list(id: String) -> Value => |h| h.mail_list(&id);
    mail_agents() -> Value => |h| Ok(json!(h.mail_agents()));
    pane_image(id: String, data: String, ext: String) -> String => |h| {
        let bytes = B64.decode(data.as_bytes()).map_err(|err| format!("the image is not base64: {err}"))?;
        h.paste_image(&id, &bytes, &ext)
    };
    pane_rename(id: String, title: Option<String>) -> () => |h| h.rename(&id, title);
    pane_reorder(ids: Vec<String>) -> () => |h| h.reorder(&ids);
    pane_resume(id: String) -> () => |h| h.resume(&id);
    permit_answer(permit: String, allow: bool) -> () => |h| h.permit_answer(&permit, allow);
    pane_say(id: String, text: String) -> Value => |h| h.pane_say(&id, &text);
    open_prs() -> Value => |h| h.open_prs();
    pane_chat(id: String) -> Value => |h| h.pane_chat(&id);
    trust_answer(id: String, yes: bool) -> () => |h| h.trust(&id, yes);
    connections() -> Value => |h| Ok(json!(h.connection_view()));
    connection_set(name: String) -> () => |h| h.connection_set(&name);
    connection_resume(id: String) -> String => |h| h.connection_resume(&id);
    nvim_open(tree: String, file: Option<String>, line: Option<u32>) -> String => |h| {
        let f = file.as_deref().map(|f| (f, line.unwrap_or(1)));
        h.nvim_open(std::path::Path::new(&tree), f)
    };
    repos() -> Value => |h| Ok(json!(h.repos()));
    layouts() -> Vec<String> => |h| Ok(h.layouts());
    layout_save(name: String) -> () => |h| h.layout_save(&name);
    layout_open(name: String) -> () => |h| h.layout_open(&name);
    settings() -> Value => |h| Ok(h.settings_view());
    settings_save(set: crate::config::SettingsEdit) -> Value => |h| h.settings_save(&set);
    reviews() -> Value => |h| Ok(json!(h.reviews()));
    review_open(url: String, round_of: Option<String>) -> String => |h| h.review_open(&url, round_of.as_deref());
    review_prior(url: String) -> Value => |h| h.review_prior(&url).map(|v| json!(v));
    review_open_local(pane: String) -> String => |h| h.review_open_local(&pane);
    review_chat(id: String) -> Value => |h| h.review_chat(&id).map(|v| json!(v));
    review_step_seen(id: String, step: String) -> () => |h| h.review_step_seen(&id, &step);
    review_dismiss(id: String, note: String, on: bool) -> () => |h| h.review_dismiss(&id, &note, on);
    review_retake(id: String, step: Option<String>) -> () => |h| h.review_retake(&id, step.as_deref());
    review_send_agent(id: String, note: String) -> usize => |h| h.review_send_agent(&id, &note);
    review_view(id: String) -> Value => |h| h.review_view(&id).map(|v| json!(v));
    review_diff(id: String, step: String) -> Value => |h| h.review_diff(&id, &step).map(|v| json!(v));
    review_file_rows(id: String, path: String) -> Value => |h| h.review_file_rows(&id, &path).map(|v| json!(v));
    review_context(id: String, path: String, line: u32) -> Value => |h| h.review_context(&id, &path, line).map(|v| json!(v));
    review_files(id: String) -> Value => |h| h.review_files(&id).map(|v| json!(v));
    review_file_diff(id: String, path: String) -> Value => |h| h.review_file_diff(&id, &path).map(|v| json!(v));
    review_mark(id: String, step: String, checked: bool) -> () => |h| h.review_mark(&id, &step, checked);
    review_ask(id: String, step: String, anchor: Option<Anchor>, thread: Option<String>, text: String) -> String => |h| h.review_ask(&id, &step, anchor, thread, &text);
    review_pin(id: String, thread: String) -> () => |h| h.review_pin(&id, &thread);
    review_draft(id: String, thread: String) -> () => |h| h.review_draft(&id, &thread);
    review_note_comment(id: String, note: String, file: String, line: u32) -> String => |h| h.review_note_comment(&id, &note, &file, line);
    review_pin_edit(id: String, pin: i64, text: Option<String>) -> () => |h| h.review_pin_edit(&id, pin, text);
    review_draft_edit(id: String, draft: i64, text: Option<String>) -> () => |h| h.review_draft_edit(&id, draft, text);
    review_drafts_text(id: String) -> String => |h| h.review_drafts_text(&id);
    review_comment(id: String, comment: NewComment) -> () => |h| h.review_comment(&id, comment);
    review_summary(id: String, text: String) -> () => |h| h.review_summary(&id, &text);
    review_post_preview(id: String) -> Value => |h| h.review_post_preview(&id).map(|v| json!(v));
    review_post(id: String, event: String, summary: String, token: String) -> String => |h| h.review_post(&id, &event, &summary, &token);
    review_update(id: String) -> () => |h| h.review_update(&id);
    review_round(id: String) -> String => |h| h.review_round(&id);
    review_term(id: String, step: Option<String>, start: bool) -> Option<String> => |h| h.review_term(&id, step.as_deref(), start);
    review_step_note(id: String, step: String) -> String => |h| h.review_step_note(&id, &step);
    review_retry(id: String) -> () => |h| h.review_retry(&id);
    review_restart(id: String) -> () => |h| h.review_restart(&id);
    review_close(id: String, keep: bool, discard: Option<Vec<String>>) -> Value => |h| h.review_close(&id, keep, discard).map(|v| json!(v));
    review_nvim(id: String, path: String, line: u32) -> String => |h| h.review_nvim(&id, &path, line);
    review_range(id: String, range: String) -> () => |h| h.review_range(&id, &range);
    review_mark_reviewed(id: String) -> () => |h| h.review_mark_reviewed(&id);
    review_base(id: String, pick: String) -> () => |h| h.review_base(&id, &pick);
    review_base_update(id: String) -> () => |h| h.review_base_update(&id);
    tasks() -> Value => |h| h.tasks().map(|v| json!(v));
    task_add(task: NewTask) -> Value => |h| h.task_add(task).map(|v| json!(v));
    task_edit(id: String, fields: TaskFields) -> Value => |h| h.task_edit(&id, fields).map(|v| json!(v));
    task_status(id: String, status: String, blocked_by: Option<String>) -> Value => |h| h.task_status(&id, &status, blocked_by.as_deref()).map(|v| json!(v));
    task_move(id: String, to: TaskMove) -> Value => |h| h.task_move(&id, to).map(|v| json!(v));
    task_delete(id: String) -> () => |h| h.task_delete(&id);
    task_copy(id: String) -> Value => |h| h.task_copy(&id).map(|v| json!(v));
    task_restore(id: String) -> Value => |h| h.task_restore(&id).map(|v| json!(v));
    task_history(id: String) -> Value => |h| h.task_history(&id).map(|v| json!(v));
    sprint_new(sprint: NewSprint) -> Value => |h| h.sprint_new(sprint).map(|v| json!(v));
    sprint_edit(id: String, sprint: NewSprint) -> Value => |h| h.sprint_edit(&id, sprint).map(|v| json!(v));
    task_start_plan(id: String) -> Value => |h| h.task_start_plan(&id).map(|v| json!(v));
    task_link(task: String, pane: String) -> () => |h| h.task_link(&task, &pane);
    task_unlink(pane: String) -> () => |h| h.task_unlink(&pane);
    task_resume(pane: String) -> String => |h| h.task_resume(&pane);
    sprint_close(id: String, places: Vec<(String, Place)>, next: Option<NewSprint>) -> Value => |h| h.sprint_close(&id, places, next).map(|v| json!(v));
    today(job: Option<String>) -> Value => |h| h.today(job.as_deref());
    today_refresh() -> () => |h| h.today_refresh_now();
    today_board() -> Value => |h| h.today_board();
    today_sweep() -> () => |h| h.today_sweep_now();
    today_watching() -> Value => |h| h.today_watching();
    today_watch(pr: String, on: bool) -> Value => |h| h.today_watch(&pr, on);
    today_done(repo: String, number: u64, changed: bool, on: bool) -> () => |h| h.today_done(&repo, number, changed, on);
    today_later(repo: String, number: u64, changed: bool, until: Option<u64>) -> () => |h| h.today_later(&repo, number, changed, until);
    today_looked(job: String) -> () => |h| h.today_looked(&job);
    today_tell(text: String, job: Option<String>) -> () => |h| h.today_tell(&text, job.as_deref().unwrap_or(crate::today::EVERYTHING));
    today_job(name: String) -> Value => |h| h.today_job(&name);
    today_job_save(form: crate::config::JobForm) -> () => |h| h.today_job_save(&form);
    today_job_remove(name: String) -> () => |h| h.today_job_remove(&name);
    today_repo_check(repo: String) -> Value => |h| h.today_repo_check(&repo);
    hub_restart() -> () => |h| h.ask_restart();
    review_edit(id: String, on: bool) -> () => |h| h.review_edit(&id, on);
    review_work(id: String, task: String) -> Value => |h| h.review_work(&id, &task);
    pr_work(repo: String, number: u64, title: String, task: String) -> Value => |h| h.pr_work(&repo, number, &title, &task);
    today_forget(id: u64) -> () => |h| h.today_forget(id);
    today_goals() -> Value => |h| h.today_goals();
    today_goals_save(goals: crate::goals::Goals) -> () => |h| h.today_goals_save(goals);
    today_goal_fix(repo: String, number: u64, goal: Option<u64>, effect: Option<String>, clear: Option<bool>) -> () => |h| h.today_goal_fix(&repo, number, goal, effect, clear.unwrap_or(false));
    goal_draft() -> Value => |h| h.goal_draft();
    goal_draft_send(text: String, refine: Option<u64>) -> () => |h| h.goal_draft_send(&text, refine);
    goal_draft_save() -> u64 => |h| h.goal_draft_save();
    goal_draft_discard() -> () => |h| h.goal_draft_discard();
    lens_list() -> Value => |h| Ok(h.lens_list());
    lens_save(lens: crate::hub_lens::LensForm) -> Value => |h| h.lens_save(lens);
    lens_remove(id: String) -> () => |h| h.lens_remove(&id);
    lens_chat(turn: u64, talk: Vec<crate::hub_lens::ChatLine>, draft: Option<crate::hub_lens::LensForm>) -> Value => |h| h.lens_chat(turn, talk, draft);
    lens_picks(repo: String, number: u64) -> Value => |h| Ok(h.lens_picks(&repo, number));
    lens_pick(repo: String, number: u64, id: String, on: Option<bool>) -> Value => |h| h.lens_pick(&repo, number, &id, on);
    writing_list() -> Value => |h| Ok(h.writing_list());
    writing_new(kind: String, title: String) -> Value => |h| h.writing_new(&kind, &title);
    writing_text(kind: String, name: String) -> Value => |h| h.writing_text(&kind, &name);
    writing_image(kind: String, src: String) -> String => |h| h.writing_image(&kind, &src);
    writing_open(kind: String, name: String) -> Value => |h| h.writing_open(&kind, &name);
    relay_state() -> Value => |h| h.relay_state();
    relay_answer(id: String, approve: bool) -> Value => |h| h.relay_answer(&id, approve);
    relay_folder(folder: String, level: String) -> Value => |h| h.relay_folder(&folder, &level);
    relay_rule_remove(id: String) -> Value => |h| h.relay_rule_remove(&id);
    kurtosis_state() -> Value => |h| h.kurtosis_state();
    kurtosis_nodes(uuid: String) -> Value => |h| h.kurtosis_nodes(&uuid);
    kurtosis_slots(uuid: String) -> Value => |h| h.kurtosis_slots(&uuid);
    kurtosis_logs(uuid: String, service: String, lines: u32) -> Value => |h| h.kurtosis_logs(&uuid, &service, lines);
    kurtosis_remove(uuid: String) -> Value => |h| h.kurtosis_remove(&uuid);
    pane_input(id: String, data: String, binary: bool) -> () => |h| {
        // `binary` data (mouse reports) is one byte per char.
        let bytes: Vec<u8> = if binary { data.chars().map(|c| c as u8).collect() } else { data.into_bytes() };
        // A key from you: a message for this agent waits until you stop (SPEC 40.4).
        h.mail_key(&id);
        h.input(&id, &bytes)
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn camel_names() {
        assert_eq!(camel("round_of"), "roundOf");
        assert_eq!(camel("id"), "id");
        assert_eq!(camel("blocked_by"), "blockedBy");
    }

    #[test]
    fn arg_takes_both_names_and_null() {
        let a = json!({"roundOf": "r1", "blocked_by": "x"});
        assert_eq!(arg::<Option<String>>(&a, "round_of").unwrap().as_deref(), Some("r1"));
        assert_eq!(arg::<Option<String>>(&a, "blocked_by").unwrap().as_deref(), Some("x"));
        assert_eq!(arg::<Option<String>>(&a, "missing").unwrap(), None);
        assert!(arg::<String>(&a, "missing").is_err());
    }

    #[test]
    fn every_command_once() {
        let mut names: Vec<&str> = COMMANDS.to_vec();
        names.sort();
        let n = names.len();
        names.dedup();
        assert_eq!(names.len(), n);
        assert!(COMMANDS.contains(&"pane_input"));
    }
}
