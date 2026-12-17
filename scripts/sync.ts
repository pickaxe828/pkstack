#!/usr/bin/env bun
/**
 * Sync vendored upstream skills from `.agents/skills/` into `skills/upstream/`
 * (so `bunx skills add pickaxe828/pkstack` discovers them) and generate
 * `THIRD_PARTY_LICENSES.md` from `skills-lock.json` + `origins.toml`.
 *
 * Usage:
 *   bun scripts/sync.ts                  # mirror upstream skills + regenerate licenses
 *   bun scripts/sync.ts --licenses-only  # regenerate THIRD_PARTY_LICENSES.md only
 *   bun scripts/sync.ts --check          # fail if mirror or THIRD_PARTY_LICENSES.md is stale
 */

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const LOCK_PATH = join(ROOT, "skills-lock.json");
const ORIGINS_PATH = join(ROOT, "origins.toml");
const STAGING_DIR = join(ROOT, ".agents", "skills");
const UPSTREAM_DIR = join(ROOT, "skills", "upstream");
const LICENSES_PATH = join(ROOT, "THIRD_PARTY_LICENSES.md");

const args = new Set(process.argv.slice(2));
const checkOnly = args.has("--check");
const licensesOnly = args.has("--licenses-only");

interface LockEntry {
  source: string;
  sourceType: string;
  skillPath?: string;
  commit?: string;
  computedHash?: string;
}

interface SkillsLock {
  version: number;
  skills: Record<string, LockEntry>;
}

interface OriginEntry {
  source: string;
  status?: "adapted" | "desynced";
  commit?: string;
  note?: string;
}

interface OriginsFile {
  skills?: Record<string, OriginEntry>;
}

interface LicenseInfo {
  repo: string;
  spdxId: string;
  name: string;
  htmlUrl?: string;
  text?: string;
}

function readLock(): SkillsLock {
  if (!existsSync(LOCK_PATH)) {
    return { version: 2, skills: {} };
  }
  return JSON.parse(readFileSync(LOCK_PATH, "utf8")) as SkillsLock;
}

async function readOrigins(): Promise<Record<string, OriginEntry>> {
  if (!existsSync(ORIGINS_PATH)) {
    return {};
  }
  const mod = (await import(ORIGINS_PATH)) as { default: OriginsFile };
  return mod.default?.skills ?? {};
}

function collectFiles(dir: string, base = dir): Map<string, Buffer> {
  const result = new Map<string, Buffer>();
  if (!existsSync(dir)) return result;
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === ".DS_Store") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const [k, v] of collectFiles(full, base)) {
        result.set(k, v);
      }
    } else if (entry.isFile()) {
      result.set(relative(base, full).replaceAll("\\", "/"), readFileSync(full));
    }
  }
  return result;
}

function dirsEqual(a: string, b: string): boolean {
  const filesA = collectFiles(a);
  const filesB = collectFiles(b);
  if (filesA.size !== filesB.size) return false;
  for (const [path, bufA] of filesA) {
    const bufB = filesB.get(path);
    if (!bufB || !bufA.equals(bufB)) return false;
  }
  return true;
}

function syncUpstreamMirror(lock: SkillsLock): boolean {
  const lockedNames = Object.keys(lock.skills).sort();
  let stale = false;

  if (checkOnly) {
    const existing = existsSync(UPSTREAM_DIR)
      ? readdirSync(UPSTREAM_DIR).filter((n) => statSync(join(UPSTREAM_DIR, n)).isDirectory()).sort()
      : [];

    if (JSON.stringify(existing) !== JSON.stringify(lockedNames)) {
      console.error(
        `skills/upstream/ does not match skills-lock.json.\n  expected: ${lockedNames.join(", ") || "(none)"}\n  found:    ${existing.join(", ") || "(none)"}`,
      );
      stale = true;
    }

    for (const name of lockedNames) {
      const staged = join(STAGING_DIR, name);
      const mirrored = join(UPSTREAM_DIR, name);
      if (existsSync(staged) && !dirsEqual(staged, mirrored)) {
        console.error(`skills/upstream/${name} differs from .agents/skills/${name}. Run: bun scripts/sync.ts`);
        stale = true;
      }
    }
    return !stale;
  }

  if (lockedNames.length === 0) {
    if (existsSync(UPSTREAM_DIR)) {
      rmSync(UPSTREAM_DIR, { recursive: true, force: true });
    }
    return true;
  }

  for (const name of lockedNames) {
    const staged = join(STAGING_DIR, name);
    if (!existsSync(staged)) {
      throw new Error(`Missing staged skill at .agents/skills/${name}. Run \`bunx skills install\` first.`);
    }
  }

  mkdirSync(UPSTREAM_DIR, { recursive: true });

  // Remove skills no longer in skills-lock.json
  for (const entry of readdirSync(UPSTREAM_DIR)) {
    if (!lock.skills[entry]) {
      rmSync(join(UPSTREAM_DIR, entry), { recursive: true, force: true });
      console.log(`removed  skills/upstream/${entry}`);
    }
  }

  // Mirror each locked skill cleanly
  for (const name of lockedNames) {
    const src = join(STAGING_DIR, name);
    const dest = join(UPSTREAM_DIR, name);
    rmSync(dest, { recursive: true, force: true });
    cpSync(src, dest, {
      recursive: true,
      filter: (p) => !p.endsWith("/.DS_Store"),
    });
    console.log(`mirrored skills/upstream/${name}`);
  }

  return true;
}

function getGitHubToken(): string | undefined {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  try {
    const proc = Bun.spawnSync(["gh", "auth", "token"], { stdout: "pipe", stderr: "ignore" });
    if (proc.exitCode === 0) {
      const token = proc.stdout.toString().trim();
      if (token) return token;
    }
  } catch {
    // gh CLI not installed
  }
  return undefined;
}

async function fetchGitHubLicense(repo: string, token?: string): Promise<LicenseInfo> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "pkstack-license-generator",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`https://api.github.com/repos/${repo}/license`, { headers });
  if (res.status === 404) {
    console.warn(`warning: no LICENSE file found in https://github.com/${repo}`);
    return { repo, spdxId: "UNKNOWN", name: "No LICENSE file found" };
  }
  if (!res.ok) {
    throw new Error(`GitHub API error (${res.status}) fetching license for ${repo}: ${await res.text()}`);
  }

  const data = (await res.json()) as {
    html_url?: string;
    content?: string;
    encoding?: string;
    license?: { spdx_id?: string; name?: string };
  };

  const text =
    data.content && data.encoding === "base64"
      ? Buffer.from(data.content.replaceAll("\n", ""), "base64").toString("utf8").trim()
      : undefined;

  return {
    repo,
    spdxId: data.license?.spdx_id ?? "UNKNOWN",
    name: data.license?.name ?? "Unknown",
    htmlUrl: data.html_url,
    text,
  };
}

async function generateLicensesMarkdown(lock: SkillsLock, origins: Record<string, OriginEntry>): Promise<string> {
  type Row = {
    skill: string;
    status: string;
    source: string;
    commit?: string;
    path?: string;
    note?: string;
  };

  const rows: Row[] = [];
  const githubRepos = new Set<string>();

  for (const [skill, entry] of Object.entries(lock.skills)) {
    rows.push({
      skill,
      status: "synced",
      source: entry.source,
      commit: entry.commit,
      path: entry.skillPath,
    });
    if (entry.sourceType === "github" && /^[^/]+\/[^/]+$/.test(entry.source)) {
      githubRepos.add(entry.source);
    }
  }

  for (const [skill, entry] of Object.entries(origins)) {
    rows.push({
      skill,
      status: entry.status ?? "adapted",
      source: entry.source,
      commit: entry.commit,
      note: entry.note,
    });
    if (/^[^/]+\/[^/]+$/.test(entry.source)) {
      githubRepos.add(entry.source);
    }
  }

  rows.sort((a, b) => a.skill.localeCompare(b.skill));

  const token = getGitHubToken();
  const licenses = new Map<string, LicenseInfo>();
  for (const repo of [...githubRepos].sort()) {
    licenses.set(repo, await fetchGitHubLicense(repo, token));
  }

  const lines: string[] = [
    "# Third-Party Licenses",
    "",
    "This file is auto-generated by `bun scripts/sync.ts` from `skills-lock.json` and `origins.toml`.",
    "",
    "| Skill | Status | Upstream | Commit | License |",
    "| --- | --- | --- | --- | --- |",
  ];

  for (const row of rows) {
    const lic = licenses.get(row.source);
    const repoLink = `[${row.source}](https://github.com/${row.source})`;
    const commitCell = row.commit
      ? `[\`${row.commit.slice(0, 7)}\`](https://github.com/${row.source}/commit/${row.commit})`
      : "—";
    const licenseCell = lic ? (lic.htmlUrl ? `[${lic.spdxId}](${lic.htmlUrl})` : lic.spdxId) : "—";
    const statusCell = row.note ? `${row.status} (${row.note})` : row.status;
    lines.push(`| \`${row.skill}\` | ${statusCell} | ${repoLink} | ${commitCell} | ${licenseCell} |`);
  }

  for (const repo of [...licenses.keys()].sort()) {
    const lic = licenses.get(repo)!;
    lines.push("", `## ${repo}`, "");
    if (lic.text) {
      lines.push("```text", lic.text, "```");
    } else {
      lines.push(`No \`LICENSE\` file was detected at https://github.com/${repo}. Verify redistribution terms before publishing.`);
    }
  }

  lines.push("");
  return lines.join("\n");
}

const lock = readLock();
const origins = await readOrigins();

let ok = true;
if (!licensesOnly) {
  ok = syncUpstreamMirror(lock) && ok;
}

const markdown = await generateLicensesMarkdown(lock, origins);
if (checkOnly) {
  const current = existsSync(LICENSES_PATH) ? readFileSync(LICENSES_PATH, "utf8") : "";
  if (current !== markdown) {
    console.error("THIRD_PARTY_LICENSES.md is out of date. Run: bun scripts/sync.ts");
    ok = false;
  }
} else {
  writeFileSync(LICENSES_PATH, markdown, "utf8");
  console.log("updated  THIRD_PARTY_LICENSES.md");
}

if (!ok) {
  process.exit(1);
}
