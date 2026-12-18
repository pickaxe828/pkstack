## pkstack portability override

When running outside Cursor (for example in T3 Code, Claude Code, Codex, or Antigravity):

- **Model selection:** If `~/.cursor/rules/pstack-models.mdc` is absent, pick worker models from the active harness's available models (in T3 Code, call `orchestrator_capabilities` once and use available provider/model IDs, or inherit the parent model for uniform slices).
- **Spawning & isolation:** Use the active harness's parallel delegation mechanism instead of Cursor's `subagent_type: generalPurpose` / `environment: "cloud"` / `cloud_base_branch`. In T3 Code, use `delegate_task` with `isolation: "worktree"` for workers that write to the repo (or native subagents for same-provider read-only slices).
