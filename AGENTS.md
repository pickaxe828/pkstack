# AGENTS.md

Guidelines for agents working inside `pkstack`.

## Architecture & Intent

- `pkstack` bundles owned skills (`skills/<name>/`) and curated upstream skills (`skills/upstream/<owner>/<name>/`, grouped by GitHub owner) so users can install the whole stack with `bunx skills add pickaxe828/pkstack`.
- Upstream skills are managed directly by `bunx skills` (configured via `skills.config.yaml` and tracked in `skills-lock.json`).
- Keep repo tooling minimal: rely on `bunx skills` for add/remove/check/update, and only maintain thin scripts (`scripts/sync.ts`) for gaps `bunx skills` does not cover (mirroring, append-only overrides, and license generation).

## Rules

- **Never edit `skills/upstream/*` directly.** Upstream syncs overwrite that directory. For additive tweaks that should keep syncing with upstream, add `overrides/<name>.append.md` and run `bun scripts/sync.ts`. For structural rewrites, desync first (move to `skills/<name>/`, remove via `bunx skills remove <name> -y`, add to `exclude` in `skills.config.yaml`, and record provenance in `origins.toml`).
- **Never commit `.agents/skills/` or remove the `skills/upstream/` mirror.** `bunx skills` intentionally excludes locked `.agents/skills/` entries when discovering skills from a repo; `.agents/skills/` is a gitignored staging directory and `skills/upstream/` is what makes vendored skills installable.
- **Never hand-edit `THIRD_PARTY_LICENSES.md`.** Always regenerate it with `bun scripts/sync.ts`.
- **Don't build wrapper CLIs duplicating `bunx skills`.** Use `bunx skills` + `skills.config.yaml` directly.
- **Check skill name collisions** before adding new skills (`duplicates: error` is enabled in `skills.config.yaml`).

## Verification

After adding, removing, updating, overriding, or desyncing skills (or editing `origins.toml` / `overrides/*` / `scripts/sync.ts`):

```bash
bun scripts/sync.ts
bun scripts/sync.ts --check
bunx skills add . --list
```
