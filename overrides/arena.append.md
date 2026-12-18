## pkstack portability override

When running outside Cursor (for example in T3 Code, Claude Code, Codex, or Antigravity):

- **Model selection:** If `~/.cursor/rules/pstack-models.mdc` is absent, select 2–3 distinct available models (preferring multiple vendors) from the active harness (`orchestrator_capabilities` in T3 Code) for Phase B candidates, and choose a Phase C cross-judge from a different vendor than the parent model when available.
- **Spawning & isolation:** Launch Phase B candidates in parallel using the active harness's delegation tool (in T3 Code: `delegate_task` with `isolation: "worktree"` when candidates edit repo files, or separate `/tmp/arena-<slug>/candidate-<n>/` output directories).
- **Principles:** Leaf `principle-*` skills are omitted from pkstack; apply the inline `## Principles` summaries in `poteto-mode` directly.
