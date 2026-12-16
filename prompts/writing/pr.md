The description of a pull request, new or rewritten.

Write it from what you know of this session: the problem, what you tried, and why this fix. Then read the full diff against the merge base with the PR's base branch. Check each claim against it. Cut a claim that the diff does not show, unless it is a fact you saw in this session, such as a test result.

The shape, in at most 200 words for most PRs:
- One opening sentence that says what the PR does.
- `**Before:**` what happened, and why it was bad. Two faults are two bullets: the cause, an arrow, the result.
- `**Now:**` what happens instead. Add why you did it this way when a reviewer will ask.
- `**Example:**` one real case, before and now. Leave it out when it adds nothing.
- `**Tested:**` only what really ran, and its result. Say what nobody tested when a reviewer needs to know. Never write that a test passed when you did not see it pass.

When the PR adds something new, leave out Before and say what people can do now. A small PR needs only the opening sentence and Tested. Do not list the changed files or retell the diff.

If the repo has a PR template (look in the root, `.github/` and `docs/`), keep its headings and put this text under them. Link the issue that the PR fixes only when you know its number.
