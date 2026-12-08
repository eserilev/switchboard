# Switchboard

A desktop app for many AI agents on one screen, plus a guided PR review. `SPEC.md` is the design. `spikes/README.md` has the spike results.

## Rules

- Write all prose in simple English: comments, docs, commit messages.
- Everything Claude writes for the user inside the app (guides, takes, notes, Ask answers, summaries, dossiers) is terse plain English with no jargon. Every `claude -p` run gets `review::WRITING` as an appended system prompt, and so does the Ask pane. A new prompt or agent the app starts for itself gets it too.
- Commits are one line. No AI credit lines.
- No npm in the build. Front-end libraries are vendored in `web/vendor/` with a `VERSION` file.
- Never use tmux `%pane:off` for a tile. tmux stops reading the pane. Use `pause` and `continue`.
- The app never kills the tmux server. Only tests do.
- `SPEC.md` section 23 records where the build differs from the spec. Keep it true.
- A `claude -p` run puts the prompt first. List flags take it otherwise.
- Lock rule: never hold a lock in an `if let` on the guard when the block locks again. Take the value first.

## Proofs

`crates/guide-check` (SPEC 24), `crates/git-argcheck` (SPEC 24.1), `crates/diffparse` (SPEC 24.2), `crates/draftmove` (SPEC 24.4), `crates/lens-check` (SPEC 44.7) and `crates/outq` (SPEC 29) are proved in Lean with Aeneas (`proofs/`). They stay in the Aeneas subset:
- `while` loops and small functions. No `?`, no closures, no `&&` or `||` in a loop condition, no iterators.
- A `return` inside a loop only when the loop is the last statement.
- No add that can overflow: loop with an index `k < bound`, not `l <= to`.
- No `VecDeque`, `HashMap`, `pop` or `remove`: Aeneas has no model of them. Use a `Vec` and an index.
After a change to `guide-check`, `git-argcheck`, `diffparse`, `draftmove`, `lens-check` or `outq`, run `scripts/check-proofs.sh`. It regenerates `proofs/GuideCheck/Code`, `proofs/GitArgCheck/Code`, `proofs/DiffParse/Code`, `proofs/DraftMove/Code`, `proofs/LensCheck/Code` and `proofs/OutQ/Code`; commit them too. CI fails when a proved crate changes and its `Code/Source.sha256` does not. `scripts/install-proof-tools.sh` installs Charon and Aeneas. Never weaken a statement in `proofs/Statements.lean` to make a proof pass.

After a change to the permission flow (`sb permit`, `on_permit`, `permit_answer`, `answer_permits`), run `scripts/check-models.sh` and keep `models/permit.qnt` true (SPEC 25).
After a change to remote mode or the screens of the windows (`remote.rs`: the windows, the writer, the screen thread; `screens.rs`; `events.rs` and `crates/evseq`; the screen lock and `expand_in`, `collapse_in`, `show`, `fresh_screen` in `hub.rs`; `dispatch::ORDERED`; the lane in the app; `expand` in `web/app.js`), run it too and keep `models/windows.qnt` true (SPEC 29, 41.8). All window traffic of `sb serve` goes through the writer thread: never write to the socket from another thread.
The command table of SPEC 41.7 is `crates/scope-check`. A new command of `dispatch` goes in one of its class lists, or a test fails. `remote::answer` calls `gate` before `dispatch_in`; keep it the only call of `dispatch` in `remote.rs`. `scope-check` stays in the Aeneas subset.
After a change to pairing, device sessions or their removal (`pairing.rs`, `devices.rs`, `Conn::listed`, `end_unlisted`, the `device` table), run `scripts/check-models.sh` and keep `models/pairing.qnt` true (SPEC 41.4). No socket command may pair a device or change its classes.
After a change to review close or worktree cleanup (`review_close`, `clean_after`, `sweep_closed`, `fetch`, `cleanup::verdict`), run it too and keep `models/review_close.qnt` true (SPEC 26).
After a change to the send of a review or the pending review sync (`review_post`, `send_now`, `already_sent`, `hub_sync.rs`, `post::sync_ops`, `record_posted`, `set_gh_pending`, `delete_draft`), run it too and keep `models/review_send.qnt` true (SPEC 26.2).
After a change to the local review load (`claim_local`, `spawn_local`, `local_refresh`, `review_open_local`, `review_mark_reviewed`, `turn_snapshot`, the local part of `review_tick`, `start_local`, `sweep_snap_refs`), run it too and keep `models/local_load.qnt` true (SPEC 26.1).
After a change to the lens life cycle (`lens.rs` save and remove, the pinned versions and source commits of a run, the stale mark of a take), run it too and keep `models/lens.qnt` true (SPEC 44.8).

## Build and test

```sh
export CARGO_TARGET_DIR=~/.cache/switchboard-target
cargo nextest run --workspace   # all test binaries at once: about 20 s (brew install cargo-nextest)
cargo test --workspace          # the same, one binary at a time: about 2 minutes
cargo clippy --all-targets -- -D warnings
cargo run -p switchboard
web-tests/run.sh          # the window checks alone
```

The core tests start real tmux servers on sockets named `sb-test-*`. They need `tmux` 3.2 or newer.
