---
name: review-rubric
description: "Rules for code, tests, commits, and pull request text, as a checklist. Load before writing or reviewing code."
---

# Review rubric

Rules for code, tests, commits, and pull request text. An author loads this before writing. A reviewer applies it to one change and reports findings.

## Principles

> - When writing code, we don't leave code comments unless strictly necessary. We prefer self-documenting method and variable names.
> - We like concise, clean code, methods should be well named and minimally sized.
> - We like our pull requests descriptions to be concise; what are we trying to achieve, any key decisions, not exhaustive lists of files we've changed.
> - Prefer a single commit for PRs. If the commits get too large, prefer splitting up in different PRs. Care about the reviewers.
> - Just push the PRs when they are ready. (25 November 2026. This replaces "Always confirm before pushing code." A force push, a merge, and a new pull request that the user did not ask for still need the user's approval.)
> - Use a practical adaptation of ASD-STE100 Simplified Technical English (STE)
>
> - Terse, clean, readable code. Optimize for whoever reads it a year from now.
> - Be gentle with changes: the smallest diff that does the job. Don't touch extra files, extract helpers, add constants, or introduce error classes the change doesn't need.
> - No new abstraction for a single caller. Match the surrounding file's existing idiom instead of improving on it.
> - No comments. At most one or two lines, and only when the reason is genuinely non-obvious and critical.
> - Names and structure carry the explanation; if a comment feels needed, try renaming or reshaping first.
> - Apply all of this by default. Don't wait to be asked.

## Checks

Answer every check for the change.

### Simpler

1. **Can it be simpler?** For each new method, class, and file: which lines can go with no change in behavior? Count the lines. Ask this of every change.
2. **One caller.** A new method, class, module, error class, wrapper, or file with one caller: inline it. A wrapper that passes its arguments through: remove it. An abstraction must remove more lines than it adds.
3. **Constants.** A value with one use goes inline at its call site (`open_timeout: 10`). A list or table with one reader lives in the method that reads it, or in a small predicate (`time?(key)`). A constant stays only when it has several readers or a test stubs it. Avoid a block of screaming-case constants at the top of a production file. Fixture values that a test file reads many times can stay constants. A fixed internal discriminant is a literal in its type and at its few producers and consumers, not a value derived from an exported runtime constant.
4. **Repetition.** The same literal, message, or shape three times or more: say it once, or derive it from data that already exists (a struct definition, not a label for each field). Two uses stay inline.
5. **Smallest diff.** A file, hunk, rename, or restyle that the goal does not need: remove it.

### Reasons

6. **Precedent is not a reason.** A value or pattern copied from nearby code must be right for this change: a fixed 1h window, a block of timeout constants, `.to_a` before `.size`, a metrics keepalive for a limit that the platform does not have. Ask why it is here, and measure a platform limit before code works around it. "The project does it" is a finding. A rule in the project's `AGENTS.md` is different: it binds. A claim that code follows the repository's convention cites repeated local examples, not a passing lint or test run.
7. **Use what the other side offers.** For a call to a service or library, read its source or documentation. Prefer its own mechanism (an `ETag` with a conditional request) to one built around it (a timer cache).
8. **Avoidable cost.** A copy, allocation, query, or request that the code can avoid: `x.to_a.size` on a large field, one read for each item. A change made only for the type checker takes the form with no runtime cost (`x.none?`, not `x.to_a.empty?`), and the PR description says why the checker needed it.
9. **What the consumer sees.** A caller must tell "not present" from "not observed" from "broken". A wrong or partial answer must not read as an empty or a valid one: `T::Struct.from_hash` turns `"broken"` into `0.0` for a `Float` field. An agent that calls an RPC needs a reason, not a bare 500.

### Style

10. **Comments are heavily discouraged.** Use names and structure that make variables, inputs, outputs, and side effects clear. If code needs an explanation, rename or reshape it first. Add a comment only when a critical constraint or reason cannot be made clear in the code itself, and keep it to one or two lines. `# typed:`, `# frozen_string_literal:`, `#:` signatures, and schema annotations are not explanatory comments.
11. **Arguments.** At most one positional parameter. The rest are keywords. Use shorthand when the name matches: `{ route:, outcome: }`, `report(route:, status:)`. Drop nil values with `.compact`, not with a placeholder such as `"none"`.
12. **Signatures in Ruby.** RBS comments when the project's `sorbet/config` has `--enable-experimental-rbs-comments`, else `sig` blocks. One style in one file. With RBS on, write `T.let` as `names = [] #: Array[String]`. A `T::Struct` field keeps its `T.` type.
13. **Names and shape.** A method is small, and its name says what it returns or does. A flat run of guard clauses stays flat: do not nest guards in a block only to group them.
14. **Metrics and logs.** Metric names are inline. A metrics function exists only when more than one place emits the metric. Logs follow the project's rule. No PII.
15. **No bypass.** `T.unsafe`, `rubocop:disable`, `eslint-disable`, `@ts-ignore`, or `typed: false` on new code.

### Correct

16. **Bugs.** Wrong result, nil, boundary, race, error path, retry, stale cache, deploy order between parts that deploy apart. Static membership uses a `Set`, `Object.hasOwn(record, key)`, or a null-prototype object: `record[key]` accepts inherited keys such as `toString`.
17. **Claims.** The PR description or commit message says what the change does and what stays the same. Find where the diff contradicts it.
18. **Tests.** A new test fails on a plausible bug that a consumer would see. No test of wiring, log lines, source text, or defaults. The project's test rules apply. The test files of one feature share one set of factories in `test/support`, and a factory has a default for each value that a test does not read. A test asserts what only it can catch: an optional field, a parsed value, a nested list. It does not assert a field again that a type or another test already refuses. Two tests with the same stubs are one test. Measure line and branch coverage before and after a test change, and state both. Say when the test data comes from source or documentation and not from a recorded response.

### Commit and pull request text

19. One commit. The description says what the change achieves and the key decisions. No file list and no exhaustive table. Short sentences, active voice.

## Rules for a reviewer

- Read `~/.claude/lessons.md`: search its `## ` headings, then read each section about code, a language, tests, commits, or pull requests. A rule there is a rule here. If the two disagree, the lesson wins.
- Report only what this change introduces.
- Do not reopen a decision that the user made. If you think it is wrong, raise it once as a decision for the user.
- No praise, no summary of the change, and no finding that the formatter or linter owns.
- Each finding names a file and line, and gives the code after the change or the lines to delete.
- A proposal that adds a method, class, or constant names its callers. A proposal that adds lines needs a bug behind it.

## Keep this current

When the user corrects code style, add the rule here in the same turn, and append the lesson to `~/.claude/lessons.md`.
