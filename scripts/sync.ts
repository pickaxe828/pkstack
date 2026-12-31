#!/usr/bin/env bun
/**
 * Sync vendored upstream skills from `.agents/skills/` into `skills/upstream/<owner>/`
 * (so `bunx skills add pickaxe828/pkstack` discovers them) and generate
 * `THIRD_PARTY_LICENSES.md` from `skills-lock.json` + `origins.toml`.
 *
 * Usage:
 *   bun scripts/sync.ts                  # mirror upstream skills + regenerate licenses
 *   bun scripts/sync.ts --licenses-only  # regenerate THIRD_PARTY_LICENSES.md only
 *   bun scripts/sync.ts --check          # fail if mirror or THIRD_PARTY_LICENSES.md is stale
 */

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const LOCK_PATH = join(ROOT, "skills-lock.json");
const ORIGINS_PATH = join(ROOT, "origins.toml");
const STAGING_DIR = join(ROOT, ".agents", "skills");
const UPSTREAM_DIR = join(ROOT, "skills", "upstream");
const OVERRIDES_DIR = join(ROOT, "overrides");
const OVERRIDE_SUFFIX = ".append.md";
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

interface LicenseOverride {
  spdx: string;
  url?: string;
  note?: string;
  text?: string;
}

interface OriginsFile {
  skills?: Record<string, OriginEntry>;
  licenses?: Record<string, LicenseOverride>;
}

interface LicenseInfo {
  key: string;
  heading: string;
  repo: string;
  spdxId: string;
  htmlUrl?: string;
  text?: string;
  note?: string;
}

function readLock(): SkillsLock {
  if (!existsSync(LOCK_PATH)) {
    return { version: 2, skills: {} };
  }
  return JSON.parse(readFileSync(LOCK_PATH, "utf8")) as SkillsLock;
}

async function readOriginsFile(): Promise<OriginsFile> {
  if (!existsSync(ORIGINS_PATH)) {
    return {};
  }
  const mod = (await import(ORIGINS_PATH)) as { default: OriginsFile };
  return mod.default ?? {};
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

function mapsEqual(a: Map<string, Buffer>, b: Map<string, Buffer>): boolean {
  if (a.size !== b.size) return false;
  for (const [path, bufA] of a) {
    const bufB = b.get(path);
    if (!bufB || !bufA.equals(bufB)) return false;
  }
  return true;
}

function listOverrideNames(): string[] {
  if (!existsSync(OVERRIDES_DIR)) return [];
  return readdirSync(OVERRIDES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(OVERRIDE_SUFFIX))
    .map((entry) => entry.name.slice(0, -OVERRIDE_SUFFIX.length))
    .sort();
}

function readOverride(skillName: string): string | undefined {
  const overridePath = join(OVERRIDES_DIR, `${skillName}${OVERRIDE_SUFFIX}`);
  if (!existsSync(overridePath)) return undefined;
  const content = readFileSync(overridePath, "utf8").trim();
  return content.length > 0 ? content : undefined;
}

function mergeOverride(skillMd: string, overrideText: string): string {
  return `${skillMd.trimEnd()}\n\n${overrideText.trim()}\n`;
}

function collectExpectedFiles(stagedDir: string, skillName: string): Map<string, Buffer> {
  const files = collectFiles(stagedDir);
  const overrideText = readOverride(skillName);
  if (overrideText) {
    const skillMd = files.get("SKILL.md");
    if (!skillMd) {
      throw new Error(`Cannot apply override for ${skillName}: missing SKILL.md in ${stagedDir}`);
    }
    files.set("SKILL.md", Buffer.from(mergeOverride(skillMd.toString("utf8"), overrideText), "utf8"));
  }
  return files;
}

/** Path of a locked skill relative to `skills/upstream/`, grouped by GitHub owner: `<owner>/<name>`. */
function mirrorPath(name: string, entry: LockEntry): string {
  const owner = entry.source.match(/^([A-Za-z0-9-]+)\/[^/]+$/)?.[1];
  if (!owner) {
    throw new Error(`Cannot group skill "${name}": source "${entry.source}" is not in <owner>/<repo> form.`);
  }
  return `${owner}/${name}`;
}

function listDirs(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

/** Skill dirs present in the mirror, relative to `skills/upstream/`. Ungrouped skills are listed as `<name>`. */
function listMirroredPaths(): string[] {
  return listDirs(UPSTREAM_DIR)
    .flatMap((dir) =>
      existsSync(join(UPSTREAM_DIR, dir, "SKILL.md"))
        ? [dir]
        : listDirs(join(UPSTREAM_DIR, dir)).map((name) => `${dir}/${name}`),
    )
    .sort();
}

function syncUpstreamMirror(lock: SkillsLock): boolean {
  const lockedNames = Object.keys(lock.skills).sort();
  const pathByName = new Map(lockedNames.map((name) => [name, mirrorPath(name, lock.skills[name])]));
  const expectedPaths = [...pathByName.values()].sort();
  const overrideNames = listOverrideNames();
  let stale = false;

  for (const name of overrideNames) {
    if (!lock.skills[name]) {
      const msg = `Orphan override overrides/${name}${OVERRIDE_SUFFIX}: skill "${name}" is not in skills-lock.json.`;
      if (checkOnly) {
        console.error(msg);
        stale = true;
      } else {
        throw new Error(msg);
      }
    }
  }

  if (checkOnly) {
    const existing = listMirroredPaths();

    if (JSON.stringify(existing) !== JSON.stringify(expectedPaths)) {
      console.error(
        `skills/upstream/ does not match skills-lock.json.\n  expected: ${expectedPaths.join(", ") || "(none)"}\n  found:    ${existing.join(", ") || "(none)"}`,
      );
      stale = true;
    }

    for (const [name, path] of pathByName) {
      const staged = join(STAGING_DIR, name);
      const mirrored = join(UPSTREAM_DIR, path);
      if (existsSync(staged) && !mapsEqual(collectExpectedFiles(staged, name), collectFiles(mirrored))) {
        console.error(`skills/upstream/${path} differs from .agents/skills/${name} (with overrides). Run: bun scripts/sync.ts`);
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

  // Remove skills no longer in skills-lock.json (or mirrored under the wrong owner), then emptied owner dirs
  for (const path of listMirroredPaths()) {
    if (!expectedPaths.includes(path)) {
      rmSync(join(UPSTREAM_DIR, path), { recursive: true, force: true });
      console.log(`removed  skills/upstream/${path}`);
    }
  }
  for (const dir of listDirs(UPSTREAM_DIR)) {
    if (readdirSync(join(UPSTREAM_DIR, dir)).every((file) => file === ".DS_Store")) {
      rmSync(join(UPSTREAM_DIR, dir), { recursive: true, force: true });
    }
  }

  // Mirror each locked skill cleanly and apply any append-only override
  for (const [name, path] of pathByName) {
    const src = join(STAGING_DIR, name);
    const dest = join(UPSTREAM_DIR, path);
    rmSync(dest, { recursive: true, force: true });
    cpSync(src, dest, {
      recursive: true,
      filter: (p) => !p.endsWith("/.DS_Store"),
    });
    const overrideText = readOverride(name);
    if (overrideText) {
      const skillMdPath = join(dest, "SKILL.md");
      if (!existsSync(skillMdPath)) {
        throw new Error(`Cannot apply override for ${name}: missing ${skillMdPath}`);
      }
      writeFileSync(skillMdPath, mergeOverride(readFileSync(skillMdPath, "utf8"), overrideText), "utf8");
      console.log(`mirrored skills/upstream/${path} (+override)`);
    } else {
      console.log(`mirrored skills/upstream/${path}`);
    }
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

function githubHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "pkstack-license-generator",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function detectSpdxFromText(text: string): string {
  if (/MIT License/i.test(text) || /Permission is hereby granted, free of charge/i.test(text)) {
    return "MIT";
  }
  if (/Apache License/i.test(text) && /Version 2\.0/i.test(text)) {
    return "Apache-2.0";
  }
  if (/ISC License/i.test(text) || /Permission to use, copy, modify, and\/or distribute/i.test(text)) {
    return "ISC";
  }
  if (/Redistribution and use in source and binary forms/i.test(text)) {
    if (/Neither the name of/i.test(text)) return "BSD-3-Clause";
    return "BSD-2-Clause";
  }
  if (/GNU GENERAL PUBLIC LICENSE/i.test(text)) {
    if (/Version 3/i.test(text)) return "GPL-3.0";
    if (/Version 2/i.test(text)) return "GPL-2.0";
  }
  if (/Mozilla Public License Version 2\.0/i.test(text)) {
    return "MPL-2.0";
  }
  if (/This is free and unencumbered software released into the public domain/i.test(text)) {
    return "Unlicense";
  }
  return "Custom";
}

function ancestorDirsShallowFirst(skillPath?: string): string[] {
  if (!skillPath) return [];
  const dir = dirname(skillPath).replaceAll("\\", "/");
  if (!dir || dir === ".") return [];
  const parts = dir.split("/").filter(Boolean);
  const dirs: string[] = [];
  for (let i = 1; i <= parts.length; i++) {
    dirs.push(parts.slice(0, i).join("/"));
  }
  return dirs;
}

const LICENSE_FILE_RE = /^(licen[sc]e|copying)(\.(md|txt))?$/i;

function createLicenseResolver(overrides: Record<string, LicenseOverride>, token?: string) {
  const headers = githubHeaders(token);
  const rootCache = new Map<string, LicenseInfo | null>();
  const dirCache = new Map<string, LicenseInfo | null>();

  async function fetchRootLicense(repo: string): Promise<LicenseInfo | null> {
    if (rootCache.has(repo)) return rootCache.get(repo)!;

    const res = await fetch(`https://api.github.com/repos/${repo}/license`, { headers });
    if (res.status === 404) {
      rootCache.set(repo, null);
      return null;
    }
    if (!res.ok) {
      throw new Error(`GitHub API error (${res.status}) fetching license for ${repo}: ${await res.text()}`);
    }

    const data = (await res.json()) as {
      html_url?: string;
      content?: string;
      encoding?: string;
      license?: { spdx_id?: string };
    };

    const text =
      data.content && data.encoding === "base64"
        ? Buffer.from(data.content.replaceAll("\n", ""), "base64").toString("utf8").trim()
        : undefined;

    const info: LicenseInfo = {
      key: repo,
      heading: repo,
      repo,
      spdxId: data.license?.spdx_id && data.license.spdx_id !== "NOASSERTION" ? data.license.spdx_id : (text ? detectSpdxFromText(text) : "UNKNOWN"),
      htmlUrl: data.html_url,
      text,
    };
    rootCache.set(repo, info);
    return info;
  }

  async function fetchDirLicense(repo: string, dir: string): Promise<LicenseInfo | null> {
    const cacheKey = `${repo}/${dir}`;
    if (dirCache.has(cacheKey)) return dirCache.get(cacheKey)!;

    const res = await fetch(`https://api.github.com/repos/${repo}/contents/${dir}`, { headers });
    if (res.status === 404) {
      dirCache.set(cacheKey, null);
      return null;
    }
    if (!res.ok) {
      throw new Error(`GitHub API error (${res.status}) listing ${repo}/${dir}: ${await res.text()}`);
    }

    const entries = (await res.json()) as Array<{ name: string; path: string; type: string }>;
    const match = Array.isArray(entries)
      ? entries.find((e) => e.type === "file" && LICENSE_FILE_RE.test(e.name))
      : undefined;

    if (!match) {
      dirCache.set(cacheKey, null);
      return null;
    }

    const fileRes = await fetch(`https://api.github.com/repos/${repo}/contents/${match.path}`, { headers });
    if (!fileRes.ok) {
      throw new Error(`GitHub API error (${fileRes.status}) fetching ${repo}/${match.path}: ${await fileRes.text()}`);
    }
    const fileData = (await fileRes.json()) as { html_url?: string; content?: string; encoding?: string };
    const text =
      fileData.content && fileData.encoding === "base64"
        ? Buffer.from(fileData.content.replaceAll("\n", ""), "base64").toString("utf8").trim()
        : undefined;

    const info: LicenseInfo = {
      key: cacheKey,
      heading: `${repo} (${dir})`,
      repo,
      spdxId: text ? detectSpdxFromText(text) : "UNKNOWN",
      htmlUrl: fileData.html_url,
      text,
    };
    dirCache.set(cacheKey, info);
    return info;
  }

  async function resolveLicense(repo: string, skillPath?: string): Promise<LicenseInfo> {
    // 1. Check explicit overrides in origins.toml (specific subpath first, then repo)
    const ancestors = ancestorDirsShallowFirst(skillPath);
    for (const dir of [...ancestors].reverse()) {
      const overrideKey = `${repo}/${dir}`;
      if (overrides[overrideKey]) {
        const o = overrides[overrideKey];
        return {
          key: overrideKey,
          heading: `${repo} (${dir})`,
          repo,
          spdxId: o.spdx,
          htmlUrl: o.url,
          text: o.text,
          note: o.note,
        };
      }
    }
    if (overrides[repo]) {
      const o = overrides[repo];
      return {
        key: repo,
        heading: repo,
        repo,
        spdxId: o.spdx,
        htmlUrl: o.url,
        text: o.text,
        note: o.note,
      };
    }

    // 2. Check repository root LICENSE via GitHub License API
    const rootLicense = await fetchRootLicense(repo);
    if (rootLicense) return rootLicense;

    // 3. Monorepo fallback: check ancestor directories (shallowest first, e.g. `pstack/LICENSE`)
    for (const dir of ancestors) {
      const subLicense = await fetchDirLicense(repo, dir);
      if (subLicense) return subLicense;
    }

    console.warn(`warning: no LICENSE file found in https://github.com/${repo}${skillPath ? ` (for ${skillPath})` : ""}`);
    return {
      key: repo,
      heading: repo,
      repo,
      spdxId: "UNKNOWN",
    };
  }

  return { resolveLicense };
}

async function generateLicensesMarkdown(lock: SkillsLock, originsFile: OriginsFile): Promise<string> {
  type Row = {
    skill: string;
    status: string;
    source: string;
    commit?: string;
    path?: string;
    note?: string;
  };

  const rows: Row[] = [];

  for (const [skill, entry] of Object.entries(lock.skills)) {
    rows.push({
      skill,
      status: "synced",
      source: entry.source,
      commit: entry.commit,
      path: entry.skillPath,
      note: readOverride(skill) ? "with local override" : undefined,
    });
  }

  for (const [skill, entry] of Object.entries(originsFile.skills ?? {})) {
    rows.push({
      skill,
      status: entry.status ?? "adapted",
      source: entry.source,
      commit: entry.commit,
      note: entry.note,
    });
  }

  rows.sort((a, b) => a.skill.localeCompare(b.skill));

  const token = getGitHubToken();
  const { resolveLicense } = createLicenseResolver(originsFile.licenses ?? {}, token);

  const rowLicenses = new Map<string, LicenseInfo>();
  const uniqueLicenses = new Map<string, LicenseInfo>();

  for (const row of rows) {
    if (!/^[^/]+\/[^/]+$/.test(row.source)) continue;
    const lic = await resolveLicense(row.source, row.path);
    rowLicenses.set(row.skill, lic);
    uniqueLicenses.set(lic.key, lic);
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
    const lic = rowLicenses.get(row.skill);
    const repoLink = `[${row.source}](https://github.com/${row.source})`;
    const commitCell = row.commit
      ? `[\`${row.commit.slice(0, 7)}\`](https://github.com/${row.source}/commit/${row.commit})`
      : "—";
    const licenseCell = lic ? (lic.htmlUrl ? `[${lic.spdxId}](${lic.htmlUrl})` : lic.spdxId) : "—";
    const statusCell = row.note ? `${row.status} (${row.note})` : row.status;
    lines.push(`| \`${row.skill}\` | ${statusCell} | ${repoLink} | ${commitCell} | ${licenseCell} |`);
  }

  for (const key of [...uniqueLicenses.keys()].sort()) {
    const lic = uniqueLicenses.get(key)!;
    lines.push("", `## ${lic.heading}`, "");
    if (lic.text) {
      lines.push("```text", lic.text, "```");
    } else if (lic.note) {
      lines.push(lic.note);
    } else {
      lines.push(`No \`LICENSE\` file was detected at https://github.com/${lic.repo}. Verify redistribution terms before publishing.`);
    }
  }

  lines.push("");
  return lines.join("\n");
}

const lock = readLock();
const originsFile = await readOriginsFile();

let ok = true;
if (!licensesOnly) {
  ok = syncUpstreamMirror(lock) && ok;
}

const markdown = await generateLicensesMarkdown(lock, originsFile);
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
