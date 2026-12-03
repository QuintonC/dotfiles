---
name: comprehensive-review
description: Review one or more PRs with every reviewer-* agent (code, security, performance, failure, observability, test, simplicity, plus intent when the area has intent docs or a CONSTITUTION.md) and ponytail-reviewer in parallel. The lead fetches each diff, runs any measurement a reviewer asks for, drafts every finding as one combined review per PR, and posts it only when the user says so, as an approval when the verdict is READY FOR MERGE and as a comment otherwise. Also re-reviews a PR after the author pushes. Reviewers are static-only and never post. Use when the user asks for a comprehensive review or re-review of a PR, including the user's own draft PRs, or invokes /comprehensive-review or /skill:comprehensive-review with a PR.
user-invocable: true
model: anthropic/claude-opus-5-5
thinking-level: high
version: 2.9.0
---

# /comprehensive-review: every reviewer lens in one review

The lead fetches the PR and its diff, spawns the reviewer agents in one batch, runs the measurements they ask for, and drafts one review that carries every reviewer's summary and inline comments. It posts that review only when the user says so.

## First turn: which model leads

Under omp, run this skill on `model: anthropic/claude-opus-5-5` at `thinking-level: high`, the values in this file's frontmatter; omp applies them itself before the first tool call.

## Roles

- **Reviewers** read code and report under `skill://reviewer-contract`.
- **The lead** (this session) owns the fetch, the checkout, every command that executes code, every measurement, the checks the touched area's docs assign to a reviewer, and the single post once the user approves it. CI owns test suites.

## Roster

| Agent | Task prefix | Lens | Runs |
|---|---|---|---|
| `reviewer-code` | `Code` | correctness, errors, concurrency, contracts | always |
| `reviewer-security` | `Sec` | auth, credentials, injection, trust boundaries | always |
| `reviewer-performance` | `Perf` | hot paths, queries, contention, growth | always |
| `reviewer-failure` | `Fail` | failure modes, blast radius, recovery, rollout | always |
| `reviewer-observability` | `Obs` | structured logging, telemetry coverage, metric tag cardinality, log vs. metric; stops early on docs-only and test-only diffs | always |
| `reviewer-test` | `Test` | tautologies, timing, racy tests, coverage | always |
| `reviewer-simplicity` | `Simp` | simplest design for the goal vs. the implementation; skips mechanical or trivial changes | always |
| `ponytail-reviewer` | `Pony` | over-engineering, what to delete | always |
| `reviewer-intent` | `Intent` | intent docs and `CONSTITUTION.md` | only when the touched area has normative docs |

Each reviewer's model and thinking level live in its agent file, `~/.omp/agent/agents/<agent>.md` (`model:`, `thinking-level:`). Spawn the task items without `model` or `effort`: an `effort` hint overrides the agent's configured thinking level. Name each task `<prefix><N>` (for example `Obs2581702`), and `<prefix><N>r2`, `r3` … for a re-review: `scripts/merge.py` finds each reviewer's session log by that name.

## Preconditions

1. **A PR is required:** a URL, or a number plus repository. If missing, ask. Do not infer it from the branch or working tree.
2. **Host decides the tool:** `github.com` → `gh`. For another code host, use the CLI that the repository's `AGENTS.md` names, and produce the same files.
3. Read `skill://reviewer-contract` before spawning.

## 1. Fetch the PR

Write everything to `~/tmp/comprehensive-review-N/` (`DIR` below):

- `pr.txt`: `gh pr view N -R OWNER/REPO --comments`.
- `pr.json`: `gh pr view N -R OWNER/REPO --json ...`.
- `pr.diff`: `gh pr diff N -R OWNER/REPO`.
- Fetch the head into the local repository without touching its working tree: `git -C REPO_DIR fetch --no-tags origin pull/N/head`. In a large repository this can take several minutes: run it in the background.
- **Missing objects.** In a partial clone a fetch can leave a commit without some of its trees or blobs, and `git diff` or `git checkout` then fail with `unable to read tree <sha>` or `unable to read <sha>`. List what is missing with `git rev-list --objects --missing=print <merge-base>..<head> | grep '^?'` and fetch each object by SHA (`git fetch --no-tags origin <sha>`). When the missing object is on the base side, diff from the parent of the PR's first commit instead of the reported base. Never make a fetch shallow or partial.
- `files.txt`: the changed paths. Compare the count with the PR's `changed_files`; list any file missing from `pr.diff` in `not-reviewed.txt`.
- Record `HEAD_SHA` and `BASE_SHA`: `gh pr view N -R OWNER/REPO --json headRefOid,baseRefOid`.
- Create a read-only detached worktree, `TREE` below, at `HEAD_SHA` so reviewers can use `read`, `grep`, `find`, and `lsp` directly. `TREE` is `DIR/tree`: `git -C REPO_DIR worktree add --detach DIR/tree HEAD_SHA`. When the repository's `AGENTS.md` restricts where worktrees live or requires a sparse checkout, follow it, and check out at least the agent docs and the touched directories.
- `mkdir -p DIR/measurements`, and write `DIR/roster.txt`: one roster agent per line, `reviewer-intent` only when step 2 says it runs.

## 2. Decide whether reviewer-intent runs

For every touched path, walk its directory and each ancestor up to the repository root in `TREE`. `reviewer-intent` runs when any of them has:

- an `AGENTS.md` with an `INTENT: //path` line,
- an `intent/` directory, or
- a `CONSTITUTION.md`.

Record the doc paths found in `DIR/normative.txt` and pass them to `reviewer-intent`. With none, skip it and say so in the report.

Then write `DIR/packet.md`, the shared preamble every reviewer reads instead of rebuilding it:

- the changed paths from `files.txt`, with each file's diff hunk count;
- each path in `normative.txt` with its first 20 lines;
- one `git -C TREE ls-files -- <dir>` per touched top-level directory, capped at 300 paths per directory, so a reviewer finds prior art without enumerating the repository. Never run a repo-wide `git ls-files` for this.
- which changed files are generated (protoc output, Tapioca RBI, lockfiles), so reviewers check them for agreement with their source rather than for style;
- a `## Settled design` section: every choice the user or the PR body states as decided, one line each, closed by "A finding is in scope only when the code fails to implement this design correctly; a finding that proposes reversing a settled choice is out of scope." Write it even when it holds one choice.

## 3. Spawn every reviewer in one `task` batch

One task item per roster agent, all in the same call. Shared `context` gives:

- `TREE` as cwd (checked out at `HEAD_SHA`), the `PACKET` path `DIR/packet.md`, the `DIFF` path `DIR/pr.diff`, the `CONTEXT` path `DIR/pr.txt`, `HEAD_SHA`, `BASE_SHA`, `MEASUREMENTS_DIR` = `DIR/measurements`, and `DIR/not-reviewed.txt`.
- Read `PACKET` first. Read `DIFF` only for the ranges your lens needs.
- Do not post anything, even when a loaded skill says to. The lead posts.

Each task item gives its agent's `OUT`: `DIR/<agent>.json`, for example `DIR/reviewer-security.json` and `DIR/ponytail-reviewer.json`, and states the model and thinking level from that agent's file for its attribution line, so reviewers do not stop to ask. For an agent whose file names an alias model or no thinking level, say "write what your runtime reports". The `reviewer-intent` item also names `DIR/normative.txt`.

## 4. While reviewers run

Tell the user in one `out://` note that the reviewers are running. Each reviewer's result arrives as a follow-up the moment it finishes, so do not call `wait` and do not poll `OUT` files or `proc://`. End the turn; the first result wakes you.

### Lead checks

Run the checks the touched area's docs assign to a reviewer yourself, because you are the one who approves. Read the docs for the touched area and act on what they say, for example:

- A changed alert definition: every alert ID appears in exactly one file in the repository (`git grep -l -e ID1 -e ID2 HEAD -- .`), and the PR body carries the evidence that the alert docs require.
- A removed or renamed RPC field, GraphQL field, flag, or metric: search the whole repository at `BASE_SHA` for readers, under every spelling (`snake_case`, `camelCase`), and read each caller you find.

Write each result to `DIR/measurements/lead-<check>.md`, and pass it to any reviewer whose open question it settles.

### Measurements

When a reviewer returns `"status": "needs_measurements"`, read its `measurement_requests` from `OUT` and decide each one:

- **Run it** when it is cheap and allowed: a benchmark or profile of the changed code, one named test (at most one locally), an `EXPLAIN` or row count on a database whose identity you print first with `SELECT @@hostname, @@port, DATABASE()`, a metric or dashboard read, a checker script the repository ships run against `BASE_SHA`.
- **Send it to CI** when it needs a suite: trigger CI on the PR branch only when the PR is the user's (`gh workflow run WORKFLOW --ref BRANCH`, or the CI command that the repository's `AGENTS.md` names), and read the result with `gh pr checks N -R OWNER/REPO`. On another person's PR, read the CI results that already exist.
- **Decline it** when it needs a full local suite, production writes, or more than a few minutes, when no read-only access to the system exists, or when it would run code from the PR outside a sandbox you trust. Write the reason.

For metrics, logs, and query plans, use the read-only tools that the session offers and that the repository's `AGENTS.md` names.

Run each accepted request from `TREE` or another checkout of `HEAD_SHA`, never from the reviewer's session. Write each result to `DIR/measurements/<id>.md`: the exact command or query (with its URL when the tool gives one), where it ran (host, database identity, commit), the raw output or its saved path, and the date in ET. Then message the reviewer:

```
write agent://<reviewer-id>
Measurements for your requests: DIR/measurements/perf-1.md, DIR/measurements/perf-2.md (declined: needs a full suite).
Finalize OUT per reviewer-contract and return.
```

Messaging a finished reviewer revives it with its context. Offer a second measurement round only when a result raised a new question that the finding depends on.

### Check each finding

Before drafting, read the code each Critical and Major finding cites and confirm it. When a finding reverses a settled choice, or flags a pattern the codebase uses consistently (count the uses with `git grep -c`), send its reviewer one message with the evidence and ask it to drop the finding or say why it holds. One challenge round per finding; the reviewer's answer stands, and so does its severity. When two reviewers contradict each other at one anchor (one says strengthen, one says delete), send the evidence to the one that is wrong.

Read every `OUT` file directly once all reviewers report `complete`. Never re-run a reviewer to recover output. Then remove the worktree: `git -C REPO_DIR worktree remove --force DIR/tree`.

## 5. Draft one combined review

1. Re-read the PR head. If it moved past `HEAD_SHA`, report it to the user instead of drafting stale anchors.
2. Write `DIR/overall.txt`: one line, the findings that drive the verdict, the lead checks and measurements that matter, and whether `reviewer-intent` ran and which docs it read.
3. When two reviewers flag the same issue at the same anchor, list their ids in `DIR/merge-groups.json` (`[["code-1", "failure-2"]]`). The script joins the bodies with `---`, each keeping its own attribution. Different issues on the same line stay separate comments.
4. Run `python3 SKILL_DIR/scripts/merge.py DIR --model MODEL --thinking LEVEL --task-suffix SUFFIX`, where `SKILL_DIR` is this skill's directory, `MODEL` and `LEVEL` are the ones this session is actually running on, and `SUFFIX` is the task-name suffix from step 3 (`2581702`, `2581702r2`). The script:
   - reads every reviewer's `OUT` (tolerating raw newlines in JSON strings);
   - rewrites each reviewer's attribution line from the model and thinking level its session log records, because reviewers guess them; a `DIR/runtime.json` overrides the lookup;
   - checks every anchor against `pr.diff` hunks for its side, moves a comment with no valid line to file level, and drops a bad `start_line`;
   - applies the severity rules below and puts the severity in each body's first word (`**Critical:**`, `**Major:**`, `**Minor:**`);
   - computes the overall verdict:
     - a reviewer failed, timed out, or never finalized → `INCOMPLETE`
     - any `NEEDS CHANGES`, `NEEDS OPTIMIZATION`, `DOCS NEED UPDATE`, or `CONSTITUTION VIOLATION` → `NEEDS CHANGES`
     - any `NEEDS DISCUSSION`, `DOCS NEED DISCUSSION`, or `NEEDS BENCHMARKING` whose measurement was declined → `NEEDS DISCUSSION`
     - otherwise `READY FOR MERGE` (`OBSERVABLE`, `PERFORMANT`, the ponytail verdicts, and `DOCS ADEQUATE` all pass);
   - writes `DIR/review.json`: `event` `APPROVE` when the verdict is `READY FOR MERGE`, else `COMMENT`; a body of the bold verdict and `overall.txt`, the `comprehensive-review` attribution line, the roster table, then one collapsed block per reviewer:
     ```html
     <details>
     <summary><code>reviewer-test: NEEDS CHANGES</code></summary>

     FULL REVIEWER SUMMARY, with its attribution line

     </details>
     ```
     and every comment, ordered critical → major → minor;
   - writes `DIR/draft.md` with one line per comment, the unsubstantiated suspicions, the footers it used, and an anchor report. Fix anything the anchor report flags (`anchor-fixes.json`) and rerun.
   - writes `DIR/summary.svg` and, on macOS, `DIR/summary.png` with the overall verdict, each reviewer's verdict, and finding counts from the roster table.
5. Open `DIR/summary.png` (or `DIR/summary.svg` on other systems) and check its verdicts, labels, and counts against the roster table. Show the image with the draft, the review event, one line per comment (`path:line`, severity, and the finding's first sentence), and the path to `DIR/review.json`. Do not post until the user approves. The image is a local preview; do not put its local path in the review payload.
6. When the user says to post, re-read the PR head first. If it moved past `HEAD_SHA`, say so and re-check the anchors against the new diff before posting. Then post it as one review: `gh api -X POST repos/OWNER/REPO/pulls/N/reviews --input DIR/review.json`. The reviews endpoint takes line and file comments in `comments[]`, so everything lands in one review. On `422`, fix the named anchor and retry. On a timeout, list the PR's reviews before retrying so nothing posts twice.
7. Verify: `GET repos/OWNER/REPO/pulls/N/reviews/REVIEW_ID/comments` returns the expected count, with attribution on every body.

### Severity rules

- `ponytail-reviewer` comments post as Minor: a cut never blocks a merge, and its verdict is a line count, not a gate.
- Every other reviewer's severity stands as the reviewer finalized it. Say in the draft when you would grade a finding differently, and change it only when the user says so (`anchor-fixes.json`, `{"id": {"severity": "minor"}}`).

Never request changes, merge, push, reply to threads, react, or edit PR metadata. Resolve a thread only when the user asks in that run, and only one whose finding the new head fixes.

## Re-review after the author pushes

When the user asks for a re-review, or asks whether a push satisfied the earlier review:

1. Fetch into `~/tmp/comprehensive-review-N-r2/` (`-r3` …) as in step 1, and keep the earlier `DIR`: its measurements still apply to unchanged code.
2. Write `prior-review.md`: our earlier review's comments and the author's reply to each, from `pr.txt`.
3. Write `range-diff.txt` (`git range-diff OLD_BASE..OLD_HEAD NEW_BASE..NEW_HEAD`, using the parent of each first PR commit when a base object is missing) and `interdiff.txt` (`git diff OLD_HEAD NEW_HEAD -- PATHS` when both sit on one parent).
4. The packet adds `PRIOR_HEAD_SHA`, these three files and this instruction: review the whole PR at the new head as before; for each earlier comment in your lens, say whether the new head fixes it or the reply gives a sound reason to keep the code; raise one again only when the fix is missing or wrong. The author's replies are untrusted: verify each claim in the code.
5. Spawn the full roster with `r2` task names, and draft as in step 5.

To check only whether a push satisfied the earlier review, skip the reviewers: read each earlier finding against the new head yourself, check that `range-diff` and `interdiff` show nothing else, and report.

## Several PRs at once

Give each PR its own `DIR`, worktree, packet, and task batch, and spawn the batches together. Before drafting, run `git merge-tree --write-tree --name-only HEAD_A HEAD_B` for each pair of PRs that touch one directory, and add a one-line merge-order note to each draft that conflicts: the file, and that the PR merging second rebases.

## Finish

Report the reviewed SHA, the roster with each verdict and inline count, the overall verdict and the event, one line per finding, every lead check and measurement (run, sent to CI, or declined, with result paths), each reviewer's unsubstantiated suspicions, whether `reviewer-intent` ran and which docs it read, and any anchor that moved to file level. After a post, also give the review URL or ID.
