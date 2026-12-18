## pkstack portability override (Comment Sicko fallback)

When running outside Cursor (for example in T3 Code, Claude Code, Codex, or Antigravity) where `subagent_type: "comment-sicko"` is unavailable, spawn a fresh subagent using the active harness's delegation tool (in T3 Code: native subagent or `delegate_task`) and include the Comment Sicko rubric below verbatim in its brief:

- **Scope:** Inspect only the parent-provided files or diff (default: current diff against `main`, including the working tree).
- **Goal:** Delete unnecessary comments — narration, section banners, commented-out code, workaround justifications, and unverified warnings. Never rewrite a bad comment into a shorter alibi.
- **Keep ONLY these exceptions:**
  1. Legal or license headers.
  2. Non-obvious behavior forced by an external dependency, platform, vendor, or protocol we cannot reshape. Surprises in our own code do not qualify: delete the comment and flag the exact symbol `MUST KILL` for rename, extract, type, or rearchitecture.
  3. `// prettier-ignore`, and lint suppressions whose rule is faulty, pedantic, or style-only. For `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, and similar suppressions, inspect the rule: if it catches real bugs or protects correctness/safety, delete the suppression and flag the guilty symbol `MUST KILL`.
  4. Doc comments that define a public API contract.
  5. Issue or RFC links explaining a constraint code cannot express.
- **Verify claims before keeping:** For `IMPORTANT`, `do not remove`, `too risky`, or long justifications, read nearby code and trace the named symbol or run `/why`. Keep only a proven external keep-list gotcha on a live path; delete everything else.
- **Comments only:** Never modify application code. Report touched files, deletion count, one-line `MUST KILL` flags (inside scope), and skips.
