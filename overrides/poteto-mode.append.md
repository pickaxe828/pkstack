## pkstack portability override

When running outside Cursor (for example in T3 Code, Claude Code, Codex, or Antigravity):

- **Subagent delegation:** If `subagent_type: "poteto-agent"` is unavailable, spawn subagents with the active harness's delegation tool (in T3 Code: native subagents for same-provider work; `orchestrator_capabilities` + `delegate_task` for cross-model, background, or `isolation: "worktree"` work). Open every subagent kickoff with `Read <abs-path>/worker.md and <abs-path>/SKILL.md in full before doing any work.`
- **Model selection:** `~/.cursor/rules/pstack-models.mdc` and Cursor model slugs are not used in pkstack. Choose models dynamically from the active harness's available models (in T3 Code, inspect `orchestrator_capabilities`), matching strong reasoning models to code/judgment roles, faster models to routine/verification work, and distinct vendors to review/design panels.
- **Principles:** Leaf `principle-*` skills are intentionally omitted from pkstack. Apply the inline `## Principles` summaries above directly and cite each principle that changed a decision.
- **Sibling plugin steps:** Replace `/deslop` (from `cursor-team-kit`) with `unslop` + `no-comments`. Replace `control-ui` / `control-cli` with the project's verification skill (`create-verification-skill`), available browser/CLI tools, and `proof`.
