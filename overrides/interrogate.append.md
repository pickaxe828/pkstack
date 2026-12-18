## pkstack portability override

When running outside Cursor (for example in T3 Code, Claude Code, Codex, or Antigravity):

- Follow the `arena` portability override for model selection and parallel spawning: pick 2–3 distinct available models from the active harness (`orchestrator_capabilities` in T3 Code) instead of `~/.cursor/rules/pstack-models.mdc`, and spawn adversaries in parallel via `delegate_task` (with `isolation: "worktree"` when testing against the repo, copying any uncommitted diff into each worktree) or the harness's native subagent tool.
