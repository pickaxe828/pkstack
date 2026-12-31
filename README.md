# pkstack

Personal agent skills and curated upstream skills in one installable stack.

## Why

- **One-command setup:** Install owned and upstream skills together via `bunx skills add pickaxe828/pkstack` instead of picking individual skills on every machine or project.
- **Automated upstream syncs:** GitHub Actions checks upstream repos and opens PRs when vendored skills change, regenerating [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md) automatically.
- **Minimal tooling:** Built directly on `bunx skills` (`skills.config.yaml` + `skills-lock.json`) with only a tiny mirror/license script — easy to fork as a template for your own stack.

## Install

Install pkstack (both owned and vendored upstream skills) in one command via the [`skills` CLI](https://github.com/vercel-labs/skills):

```bash
# Interactive (project-local)
bunx skills add pickaxe828/pkstack

# Interactive (global / user-wide)
bunx skills add pickaxe828/pkstack -g

# Install every skill non-interactively to all detected agents
bunx skills add pickaxe828/pkstack --all -g
```

To pull updates later (including synced upstream updates):

```bash
bunx skills update        # project-local
bunx skills update -g     # global
```

Alternatively, clone and run [`install.sh`](install.sh) (copies all bundled skills into `~/.claude/skills` and `~/.codex/skills`, skipping existing ones):

```bash
git clone https://github.com/pickaxe828/pkstack
./pkstack/install.sh                    # ~/.claude/skills and ~/.codex/skills, whichever exist
./pkstack/install.sh ~/some/skills/dir  # or name the directories
```

## Skills

### Owned (`skills/`)

- [`proof`](skills/proof/SKILL.md) — gather observed evidence that a change works and report it in the PR. Triggers: "with proof", "with prove", "proof in PR".
- [`session-end`](skills/session-end/SKILL.md) — user-invoked (`/session-end`): survey worktrees, branches, stashes, PRs, and temp resources, flag anything needing attention, and clean up only what the current session created and no longer uses.
- [`spec-to-pr`](skills/spec-to-pr/SKILL.md) — user-invoked (`/spec-to-pr #4`): implement a spec issue with TDD, run a review council to a target score, and open a PR with proof. Uses `tdd`, `council`, and `proof` (all bundled in pkstack).

### Vendored upstreams (`skills/upstream/<owner>/`)

Curated upstream skills from [anthropics/skills](https://github.com/anthropics/skills), [cursor/plugins](https://github.com/cursor/plugins) (`pstack`), [mattpocock/skills](https://github.com/mattpocock/skills), and [t3dotgg/tstack](https://github.com/t3dotgg/tstack), grouped by the GitHub owner they came from (e.g. `skills/upstream/mattpocock/`). See [`skills-lock.json`](skills-lock.json) and [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md) for the full list, pinned commits, and licenses.

## Maintaining this repo

### Add an upstream skill

[`skills.config.yaml`](skills.config.yaml) pins installs to `.agents/skills/` (gitignored) and tracks them in `skills-lock.json`. After adding or removing an upstream skill, run `bun scripts/sync.ts` to mirror it into `skills/upstream/<owner>/` (where `bunx skills add pickaxe828/pkstack` discovers it) and update `THIRD_PARTY_LICENSES.md`:

```bash
# Preview skills in an upstream repo
bunx skills add <owner/repo> --list

# Add specific skills (or omit --skill to pick interactively)
bunx skills add <owner/repo> --skill <name> -p -y

# Mirror into skills/upstream/<owner>/ and regenerate THIRD_PARTY_LICENSES.md
bun scripts/sync.ts
```

To remove a vendored skill:

```bash
bunx skills remove <name> -y
bun scripts/sync.ts
```

### Add your own skill

```bash
bunx skills init skills/<name>
```

### Override an upstream skill (without desyncing)

For small additive tweaks (such as cross-harness portability instructions) while continuing to receive automated upstream updates:

1. Create `overrides/<name>.append.md` with the Markdown section to append to `SKILL.md`.
2. Run `bun scripts/sync.ts` — it mirrors the upstream skill into `skills/upstream/<owner>/<name>/` and appends the override to `SKILL.md`.
3. `bun scripts/sync.ts --check` verifies both the mirrored files and that no orphan override files exist.

### Desync (fork) an upstream skill

If you want to customize a vendored skill and stop syncing it from upstream:

1. Move `skills/upstream/<owner>/<name>` to `skills/<name>`.
2. Untrack it: `bunx skills remove <name> -y`.
3. Add `<name>` to `exclude` in `skills.config.yaml` and record its origin in [`origins.toml`](origins.toml).
4. Regenerate licenses: `bun scripts/sync.ts`.

### CI / Automation

- [`.github/workflows/sync-upstreams.yml`](.github/workflows/sync-upstreams.yml) runs weekly (and via manual dispatch) to run `bunx skills update -p -y`, run `bun scripts/sync.ts`, and open a PR with upstream changes and updated licenses.
  - Enable **Settings → Actions → General → Allow GitHub Actions to create and approve pull requests** in GitHub for PR creation to work.
- [`.github/workflows/verify.yml`](.github/workflows/verify.yml) runs on PRs and pushes to `main` to verify `skills/upstream/` matches `skills-lock.json` and `THIRD_PARTY_LICENSES.md` is up to date.
