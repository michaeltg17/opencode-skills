#!/usr/bin/env node
// Generates skills/<group>/index.json for every skill group in this repo.
//
// OpenCode reads <base-url>/index.json, then downloads <base-url>/<entry.name>/<file>
// for every listed file, and refreshes its cache only when an entry's "version"
// changes (packages/core/src/skill/discovery.ts). So:
//   - the group directory IS the catalog root: point a repo's "skills" entry at it
//   - "files" are relative to the skill directory, never absolute
//   - "version" is a content hash, so it changes exactly when the content does
//
// Usage:
//   node scripts/build-index.mjs            write the indexes
//   node scripts/build-index.mjs --check    fail (exit 1) if an index is stale
//   node scripts/build-index.mjs github     only the named group

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skillsRoot = path.join(repoRoot, "skills");
const INDEX = "index.json";
const IGNORED = new Set(["node_modules"]);
const SKILL_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const args = process.argv.slice(2);
const check = args.includes("--check");
const only = args.filter((arg) => !arg.startsWith("-"));

const rel = (target) => path.relative(repoRoot, target).split(path.sep).join("/");

function fail(message) {
  throw new Error(message);
}

/** Real files under dir, as paths relative to dir, forward slashes, sorted. */
async function listFiles(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || IGNORED.has(entry.name)) continue;
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const nested of await listFiles(target)) found.push(`${entry.name}/${nested}`);
    } else if (entry.isFile()) {
      found.push(entry.name);
    }
  }
  return found.sort();
}

async function readIfExists(dir, file) {
  try {
    return await readFile(path.join(dir, file));
  } catch (error) {
    if (error?.code === "ENOENT") return undefined;
    throw error;
  }
}

/** Hash over file paths and bytes, so a rename or a reorder moves the version too. */
function contentHash(dir, files) {
  const hash = createHash("sha256");
  for (const file of files) {
    hash.update(file).update("\0");
    hash.update(createHash("sha256").update(readFileSync(path.join(dir, file))).digest()).update("\0");
  }
  return hash.digest("hex").slice(0, 12);
}

/**
 * The loader reads exactly these frontmatter keys and ignores the rest
 * (packages/core/src/config/plugin/skill-file.ts). An invented key is dead weight at best and a
 * skipped file if that schema ever tightens, so reject it here. `name` is only a display label -
 * the skill id is the directory name - so a name that disagrees with the folder is a lie.
 */
const FRONTMATTER_KEYS = new Set(["name", "description", "metadata", "disable-model-invocation"]);

function checkFrontmatter(target, id, entryFile, text) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!block) fail(`${rel(target)}: ${entryFile} has no frontmatter - OpenCode skips the file, so it never loads`);
  const keys = new Map();
  let quoted = false;
  for (const line of block[1].split(/\r?\n/)) {
    if (quoted) {
      quoted = unescapedQuotes(line) % 2 === 1;
      continue;
    }
    const key = /^[A-Za-z][A-Za-z0-9_-]*(?=:)/.exec(line);
    if (!key) continue; // indented (metadata:) or a value continuation
    keys.set(key[0], line.slice(key[0].length + 1).trim());
    quoted = unescapedQuotes(line) % 2 === 1;
  }
  for (const key of keys.keys()) {
    if (FRONTMATTER_KEYS.has(key)) continue;
    fail(`${rel(target)}: ${entryFile} frontmatter key "${key}" is not read by the loader - remove it`);
  }
  if (keys.has("name") && keys.get("name").replace(/^["']|["']$/g, "") !== id) {
    fail(`${rel(target)}: ${entryFile} frontmatter name must match the folder name "${id}" (the folder is the skill id)`);
  }
  if (!keys.get("description")) {
    fail(`${rel(target)}: ${entryFile} needs a frontmatter description - without it the skill is never advertised`);
  }
}

function unescapedQuotes(line) {
  return (line.match(/(?<!\\)"/g) ?? []).length + (line.match(/(?<!\\)'/g) ?? []).length;
}

async function buildGroup(groupDir) {
  const entries = [];
  for (const entry of await readdir(groupDir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const target = path.join(groupDir, entry.name);
    if (entry.isFile()) {
      if (entry.name !== INDEX) fail(`${rel(target)}: a group directory holds only skill folders (and ${INDEX})`);
      continue;
    }
    if (!entry.isDirectory()) continue;
    if (!SKILL_ID.test(entry.name)) fail(`${rel(target)}: skill id must be lowercase kebab-case`);

    const files = await listFiles(target);
    const entryFile = files.includes("SKILL.md") ? "SKILL.md" : files.includes(`${entry.name}.md`) ? `${entry.name}.md` : null;
    if (!entryFile) fail(`${rel(target)}: needs SKILL.md or ${entry.name}.md`);
    // A skill body whose newlines were flattened (a bad -replace in a shell script turns
    // CRLF into the two characters \n) parses as no frontmatter and is silently skipped by
    // OpenCode, so catch it here where it is loud. One-line .graphql files are fine.
    const entryText = readFileSync(path.join(target, entryFile)).toString("utf8");
    if (!entryText.includes("\n")) {
      fail(`${rel(path.join(target, entryFile))}: has no line breaks - the file was flattened by an edit`);
    }
    checkFrontmatter(target, entry.name, entryFile, entryText);
    entries.push({ name: entry.name, version: contentHash(target, files), files });
  }
  if (entries.length === 0) fail(`${rel(groupDir)}: no skills in this group`);

  entries.sort((a, b) => a.name.localeCompare(b.name));
  const body = `${JSON.stringify({ skills: entries }, null, 2)}\n`;

  const indexFile = path.join(groupDir, INDEX);
  const current = await readIfExists(groupDir, INDEX);
  const stale = current === undefined || current.toString("utf8") !== body;
  if (check) {
    if (stale) fail(`${rel(indexFile)} is stale - run: node scripts/build-index.mjs`);
  } else if (stale) {
    await writeFile(indexFile, body, "utf8");
  }
  return { group: path.basename(groupDir), entries, wrote: !check && stale };
}

async function main() {
  if (!(await stat(skillsRoot).then(() => true, () => false))) fail(`no ${rel(skillsRoot)} directory`);
  const groups = [];
  for (const entry of await readdir(skillsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".") || IGNORED.has(entry.name)) continue;
    if (only.length > 0 && !only.includes(entry.name)) continue;
    groups.push(path.join(skillsRoot, entry.name));
  }
  if (groups.length === 0) fail(only.length ? `no such group: ${only.join(", ")}` : "no skill groups found");

  for (const group of groups) {
    const { group: name, entries, wrote } = await buildGroup(group);
    const status = check ? "up to date" : wrote ? "written" : "unchanged";
    console.log(`skills/${name}/index.json: ${entries.length} skill(s), ${status}`);
    for (const entry of entries) console.log(`  ${entry.name}  ${entry.version}  ${entry.files.length} file(s)`);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
