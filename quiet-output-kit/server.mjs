import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 120_000;
const DEFAULT_OUTPUT_BYTES = 1024 * 1024;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const DEFAULT_FETCH_BYTES = 2 * 1024 * 1024;
const MAX_FETCH_BYTES = 10 * 1024 * 1024;
const MAX_FETCH_TIMEOUT_MS = 60_000;
const MAX_REDIRECTS = 5;
const DEFAULT_INDEX_FILE_BYTES = 1024 * 1024;
const MAX_INDEX_FILE_BYTES = 8 * 1024 * 1024;
const DEFAULT_INDEX_TOTAL_BYTES = 16 * 1024 * 1024;
const MAX_INDEX_TOTAL_BYTES = 64 * 1024 * 1024;
const DEFAULT_INDEX_FILES = 1000;
const MAX_INDEX_FILES = 5000;
const DEFAULT_BATCH_TOTAL_BYTES = 8 * 1024 * 1024;
const MAX_BATCH_TOTAL_BYTES = 32 * 1024 * 1024;
const MAX_BATCH_COMMANDS = 20;
const MAX_BATCH_QUERIES = 10;
const DEFAULT_DENY_HOSTS = [
  "localhost", ".localhost", ".local", ".internal",
  "metadata.google.internal", "metadata", "instance-data",
  "169.254.169.254", "100.100.100.200", "192.0.0.192", "fd00:ec2::254"
];

function boundedNumber(value, fallback, maximum) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 1) throw new Error("Expected a positive integer");
  return Math.min(value, maximum);
}

function projectPath(value) {
  const root = resolve(value || process.env.QUIET_OUTPUT_PROJECT_ROOT || process.cwd());
  if (!statSync(root).isDirectory()) throw new Error("projectRoot must be a directory");
  return root;
}

function databasePath(projectRoot) {
  const root = projectPath(projectRoot);
  const home = process.env.QUIET_OUTPUT_HOME || join(homedir(), ".quiet-output-kit", "projects");
  const key = createHash("sha256").update(root).digest("hex").slice(0, 16);
  const file = join(home, key + ".sqlite");
  mkdirSync(dirname(file), { recursive: true });
  return { root, file };
}

function withDatabase(projectRoot, action) {
  const { root, file } = databasePath(projectRoot);
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
    db.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS contents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        content_id TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL,
        source TEXT NOT NULL,
        created_at TEXT NOT NULL,
        byte_count INTEGER NOT NULL,
        body TEXT NOT NULL
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS contents_fts USING fts5(
        body,
        content='contents',
        content_rowid='id'
      );
    `);
    db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES ('project_root', ?)").run(root);
    return action(db, root, file);
  } finally {
    db.close();
  }
}

function storeContent(db, kind, source, byteCount, body) {
  const createdAt = new Date().toISOString();
  const result = db.prepare(
    "INSERT INTO contents(content_id, kind, source, created_at, byte_count, body) VALUES (?, ?, ?, ?, ?, ?)"
  ).run("pending", kind, source, createdAt, byteCount, body);
  const id = Number(result.lastInsertRowid);
  const contentId = "c" + id;
  db.prepare("UPDATE contents SET content_id = ? WHERE id = ?").run(contentId, id);
  db.prepare("INSERT INTO contents_fts(rowid, body) VALUES (?, ?)").run(id, body);
  return { contentId, createdAt };
}

function preview(text, maxLines = 8, maxChars = 1200) {
  const lines = text.split(/\r?\n/).slice(0, maxLines).join("\n");
  return { text: lines.slice(0, maxChars), truncated: lines.length > maxChars || text.split(/\r?\n/).length > maxLines };
}

function validateScript(script) {
  if (typeof script !== "string" || script.length === 0) throw new Error("script is required");
  if (script.length > 100_000) throw new Error("script exceeds 100000 characters");
}

async function runScript(script, cwd, timeoutMs, maxOutputBytes) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, ["-e", script], { cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    let bytes = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;
    const finish = (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveRun({ code, signal, output: Buffer.concat(chunks).toString("utf8"), bytes, truncated, timedOut });
    };
    const onData = (chunk) => {
      if (settled || truncated) return;
      const remaining = maxOutputBytes - bytes;
      if (chunk.length >= remaining) {
        if (remaining > 0) chunks.push(chunk.subarray(0, remaining));
        bytes = maxOutputBytes;
        truncated = true;
        child.kill("SIGKILL");
      } else {
        chunks.push(chunk);
        bytes += chunk.length;
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rejectRun(error);
    });
    child.on("close", (code, signal) => finish(code, signal));
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
  });
}

export async function executeAndIndex(input) {
  validateScript(input.script);
  const timeoutMs = boundedNumber(input.timeoutMs, DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS);
  const maxOutputBytes = boundedNumber(input.maxOutputBytes, DEFAULT_OUTPUT_BYTES, MAX_OUTPUT_BYTES);
  const projectRoot = projectPath(input.projectRoot);
  const cwd = input.cwd ? resolve(input.cwd) : projectRoot;
  if (!statSync(cwd).isDirectory()) throw new Error("cwd must be a directory");
  const result = await runScript(input.script, cwd, timeoutMs, maxOutputBytes);
  const stored = withDatabase(projectRoot, (db) => storeContent(db, "execute", input.script, result.bytes, result.output));
  return {
    ...stored,
    kind: "execute",
    projectRoot,
    exitCode: result.code,
    signal: result.signal,
    timedOut: result.timedOut,
    truncated: result.truncated,
    byteCount: result.bytes,
    outputLimitBytes: maxOutputBytes,
    preview: preview(result.output)
  };
}

function queryDatabase(db, root, query, contentId, limit) {
  const literal = '"' + query.replaceAll('"', '""') + '"';
  const rows = contentId
    ? db.prepare(`
        SELECT c.content_id AS contentId, c.kind, c.source, c.created_at AS createdAt,
               c.byte_count AS byteCount, snippet(contents_fts, 0, '[', ']', ' … ', 36) AS snippet,
               bm25(contents_fts) AS rank
        FROM contents_fts JOIN contents c ON c.id = contents_fts.rowid
        WHERE contents_fts MATCH ? AND c.content_id = ?
        ORDER BY rank LIMIT ?
      `).all(literal, contentId, limit)
    : db.prepare(`
        SELECT c.content_id AS contentId, c.kind, c.source, c.created_at AS createdAt,
               c.byte_count AS byteCount, snippet(contents_fts, 0, '[', ']', ' … ', 36) AS snippet,
               bm25(contents_fts) AS rank
        FROM contents_fts JOIN contents c ON c.id = contents_fts.rowid
        WHERE contents_fts MATCH ?
        ORDER BY rank LIMIT ?
      `).all(literal, limit);
  return { projectRoot: root, query, count: rows.length, results: rows };
}

export function searchIndex(input) {
  if (typeof input.query !== "string" || input.query.trim() === "") throw new Error("query is required");
  if (input.query.length > 500) throw new Error("query exceeds 500 characters");
  const limit = boundedNumber(input.limit, 3, 20);
  const projectRoot = projectPath(input.projectRoot);
  return withDatabase(projectRoot, (db, root) => queryDatabase(db, root, input.query, input.contentId, limit));
}

function isWithinProject(root, target) {
  const rel = relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
}

function projectFilePath(projectRoot, rawPath, followSymlinks) {
  const target = resolve(rawPath);
  if (!isWithinProject(projectRoot, target)) throw new Error("PATH_OUTSIDE_PROJECT: " + rawPath);
  let stat;
  try { stat = lstatSync(target); }
  catch { throw new Error("PATH_NOT_FOUND: " + rawPath); }
  if (stat.isSymbolicLink()) {
    if (!followSymlinks) throw new Error("SYMLINK_NOT_ALLOWED: " + rawPath);
    const real = realpathSync(target);
    if (!isWithinProject(projectRoot, real)) throw new Error("PATH_OUTSIDE_PROJECT: " + rawPath);
    return real;
  }
  return target;
}

function decodeTextBuffer(buffer) {
  if (buffer.includes(0)) return null;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buffer); }
  catch { return null; }
}

export async function indexPath(input) {
  if (typeof input.path !== "string" || input.path.trim() === "") throw new Error("path is required");
  const projectRoot = projectPath(input.projectRoot);
  const followSymlinks = input.followSymlinks === true;
  const maxFileBytes = boundedNumber(input.maxFileBytes, DEFAULT_INDEX_FILE_BYTES, MAX_INDEX_FILE_BYTES);
  const maxTotalBytes = boundedNumber(input.maxTotalBytes, DEFAULT_INDEX_TOTAL_BYTES, MAX_INDEX_TOTAL_BYTES);
  const maxFiles = boundedNumber(input.maxFiles, DEFAULT_INDEX_FILES, MAX_INDEX_FILES);
  const target = projectFilePath(projectRoot, input.path, followSymlinks);
  const targetStat = statSync(target);
  const contentIds = [];
  const skipped = [];
  const visited = new Set();
  let indexedFiles = 0;
  let skippedFiles = 0;
  let totalBytes = 0;
  let budgetReached = false;

  const skip = (file, reason) => {
    skippedFiles++;
    if (skipped.length < 20) skipped.push({ path: file, reason });
  };

  const indexFile = (file, label) => {
    if (indexedFiles >= maxFiles) { budgetReached = true; return false; }
    let stat;
    try { stat = statSync(file); }
    catch { skip(label, "stat failed"); return true; }
    if (!stat.isFile()) { skip(label, "not a regular file"); return true; }
    if (stat.size > maxFileBytes) { skip(label, "file exceeds maxFileBytes"); return true; }
    if (stat.size > maxTotalBytes - totalBytes) { skip(label, "total budget reached"); budgetReached = true; return false; }
    let buffer;
    try { buffer = readFileSync(file); }
    catch { skip(label, "read failed"); return true; }
    const text = decodeTextBuffer(buffer);
    if (text === null) { skip(label, "binary or invalid UTF-8"); return true; }
    const stored = withDatabase(projectRoot, (db) => storeContent(db, "file", label, buffer.length, text));
    contentIds.push(stored.contentId);
    indexedFiles++;
    totalBytes += buffer.length;
    return true;
  };

  const walk = (dir) => {
    if (budgetReached || indexedFiles >= maxFiles) return;
    let realDir;
    try { realDir = realpathSync(dir); }
    catch { skip(dir, "realpath failed"); return; }
    if (visited.has(realDir)) { skip(dir, "symlink cycle"); return; }
    visited.add(realDir);
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); }
    catch { skip(dir, "readdir failed"); return; }
    for (const entry of entries) {
      if (budgetReached || indexedFiles >= maxFiles) break;
      if (entry.name === ".git" || entry.name === "node_modules") { skip(join(dir, entry.name), "ignored directory"); continue; }
      const full = join(dir, entry.name);
      const label = relative(projectRoot, full).split(sep).join("/");
      let stat;
      try { stat = lstatSync(full); }
      catch { skip(label, "lstat failed"); continue; }
      if (stat.isSymbolicLink()) {
        if (!followSymlinks) { skip(label, "symlink not followed"); continue; }
        try {
          const real = realpathSync(full);
          if (!isWithinProject(projectRoot, real)) { skip(label, "symlink outside project"); continue; }
          stat = statSync(real);
        } catch { skip(label, "symlink target unavailable"); continue; }
      }
      if (stat.isDirectory()) walk(full);
      else if (stat.isFile()) {
        if (!indexFile(full, label)) break;
      } else skip(label, "not a regular file");
    }
  };

  if (targetStat.isDirectory()) walk(target);
  else if (targetStat.isFile()) indexFile(target, relative(projectRoot, target).split(sep).join("/"));
  else throw new Error("PATH_NOT_FILE_OR_DIRECTORY: " + input.path);

  return {
    kind: "index",
    projectRoot,
    path: input.path,
    indexedFiles,
    skippedFiles,
    byteCount: totalBytes,
    maxFileBytes,
    maxTotalBytes,
    maxFiles,
    budgetReached,
    followSymlinks,
    contentIds: contentIds.slice(0, 50),
    contentIdsTruncated: contentIds.length > 50,
    skipped
  };
}

export async function batchExecute(input) {
  if (!Array.isArray(input.commands) || input.commands.length < 1 || input.commands.length > MAX_BATCH_COMMANDS) {
    throw new Error("commands must contain 1 to " + MAX_BATCH_COMMANDS + " JavaScript snippets");
  }
  if (!Array.isArray(input.queries) || input.queries.length < 1 || input.queries.length > MAX_BATCH_QUERIES) {
    throw new Error("queries must contain 1 to " + MAX_BATCH_QUERIES + " keywords");
  }
  input.commands.forEach(validateScript);
  input.queries.forEach((query) => {
    if (typeof query !== "string" || query.trim() === "") throw new Error("queries must be non-empty strings");
    if (query.length > 500) throw new Error("query exceeds 500 characters");
  });
  const projectRoot = projectPath(input.projectRoot);
  const cwd = input.cwd ? resolve(input.cwd) : projectRoot;
  if (!statSync(cwd).isDirectory()) throw new Error("cwd must be a directory");
  const timeoutMs = boundedNumber(input.timeoutMs, DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS);
  const maxOutputBytes = boundedNumber(input.maxOutputBytes, DEFAULT_OUTPUT_BYTES, MAX_OUTPUT_BYTES);
  const maxTotalBytes = boundedNumber(input.maxTotalBytes, DEFAULT_BATCH_TOTAL_BYTES, MAX_BATCH_TOTAL_BYTES);
  const deadline = Date.now() + timeoutMs;
  const commandResults = [];
  const blocks = [];
  let totalBytes = 0;
  let timedOut = false;
  let totalTruncated = false;
  let stopped = false;

  for (let i = 0; i < input.commands.length; i++) {
    const marker = "=== command " + (i + 1) + " ===\n";
    const separator = blocks.length > 0 ? "\n\n" : "";
    const overhead = Buffer.byteLength(separator + marker, "utf8");
    const remainingBytes = maxTotalBytes - totalBytes - overhead;
    const remainingMs = deadline - Date.now();
    if (stopped || remainingMs <= 0 || remainingBytes <= 0) {
      if (!stopped && remainingMs <= 0) timedOut = true;
      if (!stopped && remainingBytes <= 0) totalTruncated = true;
      stopped = true;
      commandResults.push({ command: i + 1, notRun: true, reason: timedOut ? "timeout" : totalTruncated ? "total budget" : "previous command stopped" });
      continue;
    }
    const cap = Math.min(maxOutputBytes, remainingBytes);
    const result = await runScript(input.commands[i], cwd, remainingMs, cap);
    const block = separator + marker + result.output;
    blocks.push(block);
    totalBytes += Buffer.byteLength(block, "utf8");
    commandResults.push({
      command: i + 1,
      notRun: false,
      exitCode: result.code,
      signal: result.signal,
      timedOut: result.timedOut,
      truncated: result.truncated,
      byteCount: result.bytes
    });
    if (result.timedOut) { timedOut = true; stopped = true; }
    if (result.truncated && result.bytes >= remainingBytes) { totalTruncated = true; stopped = true; }
  }

  const body = blocks.join("");
  const stored = withDatabase(projectRoot, (db, root) => {
    const stored = storeContent(db, "batch", "batch:" + input.commands.length, totalBytes, body);
    const seen = new Set();
    const queries = input.queries.map((query) => {
      const found = queryDatabase(db, root, query, stored.contentId, 3);
      const results = found.results.filter((row) => {
        if (seen.has(row.snippet)) return false;
        seen.add(row.snippet);
        return true;
      });
      return { query, count: results.length, results };
    });
    return { ...stored, queries };
  });
  return {
    ...stored,
    kind: "batch",
    projectRoot,
    commandResults,
    commandCount: input.commands.length,
    notRunCount: commandResults.filter((item) => item.notRun).length,
    byteCount: totalBytes,
    outputLimitBytes: maxTotalBytes,
    perCommandOutputLimitBytes: maxOutputBytes,
    timeoutMs,
    timedOut,
    truncated: totalTruncated || commandResults.some((item) => item.truncated),
    totalTruncated,
    preview: preview(body)
  };
}

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&[a-z]+;/gi, " ");
}

function htmlToText(html) {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? decodeEntities(titleMatch[1]).trim() : "";
  const text = decodeEntities(
    html
      .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<\/(p|div|section|article|h[1-6]|li|tr)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  ).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return { title, text };
}

function ipv4Number(ip) {
  const parts = ip.split(".").map(Number);
  return ((parts[0] * 256 + parts[1]) * 256 + parts[2]) * 256 + parts[3];
}

function inCidr4(ip, base, prefix) {
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return ((ipv4Number(ip) & mask) >>> 0) === ((ipv4Number(base) & mask) >>> 0);
}

function expandEmbeddedIpv4(ip) {
  const colon = ip.lastIndexOf(":");
  if (colon < 0) return ip;
  const tail = ip.slice(colon + 1);
  if (isIP(tail) !== 4) return ip;
  const value = ipv4Number(tail);
  return ip.slice(0, colon + 1) + ((value >>> 16) & 0xffff).toString(16) + ":" + (value & 0xffff).toString(16);
}

function ipv6Words(ip) {
  ip = expandEmbeddedIpv4(ip.split("%")[0]);
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves[1] ? halves[1].split(":") : [];
  if (halves.length === 1 && left.length !== 8) return null;
  if (halves.length === 2 && left.length + right.length >= 8) return null;
  const words = [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  if (words.length !== 8 || words.some((word) => !/^[0-9a-f]{1,4}$/i.test(word))) return null;
  return words.map((word) => parseInt(word, 16));
}

function inCidr6(words, base, prefix) {
  for (let i = 0; i < 8; i++) {
    const bits = Math.min(8, prefix - i * 8);
    if (bits <= 0) break;
    const mask = bits === 8 ? 0xff : (0xff << (8 - bits)) & 0xff;
    if (((words[i] & mask) & 0xff) !== ((base[i] & mask) & 0xff)) return false;
  }
  return true;
}

function assertPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) {
    const blocked = [
      ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
      ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
      ["192.168.0.0", 16], ["198.51.100.0", 24], ["203.0.113.0", 24],
      ["224.0.0.0", 4], ["240.0.0.0", 4]
    ];
    if (blocked.some(([base, prefix]) => inCidr4(address, base, prefix))) {
      throw new Error("BLOCKED_ADDRESS: private or reserved address " + address);
    }
    return;
  }
  if (family === 6) {
    const words = ipv6Words(address);
    if (!words) throw new Error("BLOCKED_ADDRESS: invalid IPv6 address " + address);
    if (words.slice(0, 5).every((word) => word === 0) && words[5] === 0xffff) {
      const ipv4 = [words[6] >>> 8, words[6] & 0xff, words[7] >>> 8, words[7] & 0xff].join(".");
      assertPublicAddress(ipv4);
      return;
    }
    const blocked = [
      [[0, 0, 0, 0, 0, 0, 0, 0], 128],
      [[0, 0, 0, 0, 0, 0, 0, 1], 128],
      [[0x64, 0xff9b, 0, 0, 0, 0, 0, 0], 96],
      [[0x100, 0, 0, 0, 0, 0, 0, 0], 64],
      [[0x2001, 0xdb8, 0, 0, 0, 0, 0, 0], 32],
      [[0x2001, 2, 0, 0, 0, 0, 0, 0], 48],
      [[0x2001, 0x10, 0, 0, 0, 0, 0, 0], 28],
      [[0xfc00, 0, 0, 0, 0, 0, 0, 0], 7],
      [[0xfe80, 0, 0, 0, 0, 0, 0, 0], 10],
      [[0xff00, 0, 0, 0, 0, 0, 0, 0], 8]
    ];
    if (blocked.some(([base, prefix]) => inCidr6(words, base, prefix))) {
      throw new Error("BLOCKED_ADDRESS: private or reserved address " + address);
    }
    return;
  }
  throw new Error("BLOCKED_ADDRESS: not an IP address " + address);
}

function normalizeHostList(value, name) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 100 || value.some((item) => typeof item !== "string" || item.length > 253 || !item.trim())) {
    throw new Error(name + " must be an array of at most 100 hostnames");
  }
  return value.map((item) => item.trim().toLowerCase());
}

function hostMatches(hostname, pattern) {
  return pattern.startsWith(".") ? hostname === pattern.slice(1) || hostname.endsWith(pattern) : hostname === pattern;
}

export async function validateUrlPolicy(rawUrl, options = {}) {
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error("BLOCKED_URL: url must be absolute HTTP(S)"); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("BLOCKED_URL: only HTTP(S) URLs are allowed");
  if (url.username || url.password) throw new Error("BLOCKED_URL: credentials in URL are not allowed");
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const allowHosts = normalizeHostList(options.allowHosts, "allowHosts");
  const denyHosts = [...DEFAULT_DENY_HOSTS, ...normalizeHostList(options.denyHosts, "denyHosts")];
  if (allowHosts.length > 0 && !allowHosts.some((pattern) => hostMatches(hostname, pattern))) {
    throw new Error("BLOCKED_HOST: hostname not in allowHosts: " + hostname);
  }
  if (denyHosts.some((pattern) => hostMatches(hostname, pattern))) {
    throw new Error("BLOCKED_HOST: hostname in denyHosts: " + hostname);
  }
  if (isIP(hostname)) {
    assertPublicAddress(hostname);
    return url;
  }
  let addresses;
  try { addresses = await dnsLookup(hostname, { all: true, verbatim: true }); }
  catch { throw new Error("DNS_LOOKUP_FAILED: " + hostname); }
  if (addresses.length === 0) throw new Error("DNS_LOOKUP_FAILED: " + hostname);
  for (const entry of addresses) assertPublicAddress(entry.address);
  return url;
}

function requestOnce(url, signal) {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? httpsRequest : httpRequest;
    const req = transport(url, {
      method: "GET",
      signal,
      headers: {
        "user-agent": "quiet-output-kit/0.1.0",
        accept: "text/html,application/xhtml+xml,text/plain,application/json,application/xml,text/xml"
      },
      lookup: (hostname, options, callback) => {
        if (typeof options === "function") { callback = options; options = {}; }
        dnsLookup(hostname, { all: true, verbatim: true }).then((addresses) => {
          try {
            if (addresses.length === 0) throw new Error("DNS_LOOKUP_FAILED: " + hostname);
            for (const entry of addresses) assertPublicAddress(entry.address);
            if (options && options.all) callback(null, addresses);
            else {
              const selected = addresses[0];
              callback(null, selected.address, selected.family);
            }
          } catch (error) { callback(error); }
        }).catch(callback);
      }
    }, (response) => resolve(response));
    req.on("error", reject);
    req.end();
  });
}

export function readLimitedResponse(response, maxBytes) {
  return new Promise((resolve, reject) => {
    const declared = Number(response.headers["content-length"] || 0);
    if (Number.isFinite(declared) && declared > maxBytes) {
      response.resume();
      reject(new Error("RESPONSE_TOO_LARGE: content-length " + declared + " exceeds " + maxBytes));
      return;
    }
    const chunks = [];
    let bytes = 0;
    let settled = false;
    response.on("data", (chunk) => {
      if (settled) return;
      if (bytes + chunk.length > maxBytes) {
        settled = true;
        response.destroy();
        reject(new Error("RESPONSE_TOO_LARGE: response exceeds " + maxBytes + " bytes"));
        return;
      }
      chunks.push(chunk);
      bytes += chunk.length;
    });
    response.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    response.on("error", (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

export function resolveRedirect(current, location) {
  if (!location) throw new Error("REDIRECT_MISSING: redirect has no location");
  const next = new URL(location, current);
  if (current.protocol === "https:" && next.protocol !== "https:") throw new Error("REDIRECT_DOWNGRADE: HTTPS to HTTP is not allowed");
  return next;
}

export async function safeFetch(rawUrl, options = {}) {
  const maxBytes = boundedNumber(options.maxBytes, DEFAULT_FETCH_BYTES, MAX_FETCH_BYTES);
  const timeoutMs = boundedNumber(options.timeoutMs, 30_000, MAX_FETCH_TIMEOUT_MS);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("FETCH_TIMEOUT")), timeoutMs);
  let current = new URL(rawUrl);
  try {
    for (let hop = 0; ; hop++) {
      current = await validateUrlPolicy(current.href, options);
      const response = await requestOnce(current, controller.signal);
      if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
        const location = response.headers.location;
        response.resume();
        if (hop >= MAX_REDIRECTS) throw new Error("REDIRECT_LIMIT: more than " + MAX_REDIRECTS + " redirects");
        current = resolveRedirect(current, location);
        continue;
      }
      if (!response.statusCode || response.statusCode < 200 || response.statusCode >= 300) {
        response.resume();
        throw new Error("HTTP " + response.statusCode);
      }
      const contentType = response.headers["content-type"] || "";
      if (!/^(text\/|application\/(json|xml|xhtml\+xml|javascript|x-www-form-urlencoded))/i.test(contentType)) {
        response.resume();
        throw new Error("unsupported content-type: " + contentType);
      }
      const body = await readLimitedResponse(response, maxBytes);
      return { url: current.href, status: response.statusCode, contentType, body };
    }
  } catch (error) {
    if (controller.signal.aborted) throw new Error("FETCH_TIMEOUT: exceeded " + timeoutMs + " ms");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAndIndex(input) {
  let url;
  try { url = new URL(input.url); } catch { throw new Error("url must be absolute HTTP(S)"); }
  const maxBytes = boundedNumber(input.maxBytes, DEFAULT_FETCH_BYTES, MAX_FETCH_BYTES);
  const timeoutMs = boundedNumber(input.timeoutMs, 30_000, MAX_FETCH_TIMEOUT_MS);
  const projectRoot = projectPath(input.projectRoot);
  const response = await safeFetch(url.href, {
    maxBytes,
    timeoutMs,
    allowHosts: input.allowHosts,
    denyHosts: input.denyHosts
  });
  const raw = response.body.toString("utf8");
  const converted = /html|xhtml/i.test(response.contentType) ? htmlToText(raw) : { title: "", text: raw };
  const stored = withDatabase(projectRoot, (db) => storeContent(db, "fetch", url.href, response.body.length, converted.text));
  return {
    ...stored,
    kind: "fetch",
    projectRoot,
    url: url.href,
    finalUrl: response.url,
    httpStatus: response.status,
    contentType: response.contentType,
    title: converted.title,
    truncated: false,
    byteCount: response.body.length,
    outputLimitBytes: maxBytes,
    timeoutMs,
    preview: preview(converted.text)
  };
}

const tools = [
  {
    name: "execute_and_index",
    description: "在本地子进程执行 JavaScript，将 stdout/stderr 存入当前项目的 SQLite FTS5 索引，只返回摘要。仅执行可信脚本。",
    inputSchema: {
      type: "object", additionalProperties: false,
      required: ["script"],
      properties: {
        script: { type: "string", description: "要执行的 JavaScript 源码" },
        projectRoot: { type: "string", description: "当前项目绝对路径，用于分库" },
        cwd: { type: "string", description: "子进程工作目录，默认 projectRoot" },
        timeoutMs: { type: "integer", minimum: 1, maximum: MAX_TIMEOUT_MS },
        maxOutputBytes: { type: "integer", minimum: 1, maximum: MAX_OUTPUT_BYTES }
      }
    }
  },
  {
    name: "search_index",
    description: "按字面关键词检索当前项目已索引内容，返回内容编号和少量命中片段。",
    inputSchema: {
      type: "object", additionalProperties: false,
      required: ["query", "projectRoot"],
      properties: {
        query: { type: "string", description: "关键词或字面短语" },
        projectRoot: { type: "string", description: "与写入时相同的项目绝对路径" },
        contentId: { type: "string", description: "可选：限定某条内容" },
        limit: { type: "integer", minimum: 1, maximum: 20 }
      }
    }
  },
  {
    name: "fetch_and_index",
    description: "显式抓取 HTTP(S) 网页正文，转文本后存入当前项目索引，只返回摘要。这是唯一主动联网的工具。",
    inputSchema: {
      type: "object", additionalProperties: false,
      required: ["url", "projectRoot"],
      properties: {
        url: { type: "string", description: "HTTP(S) 地址" },
        projectRoot: { type: "string", description: "当前项目绝对路径，用于分库" },
        maxBytes: { type: "integer", minimum: 1, maximum: MAX_FETCH_BYTES },
        timeoutMs: { type: "integer", minimum: 1, maximum: MAX_FETCH_TIMEOUT_MS },
        allowHosts: { type: "array", items: { type: "string" }, maxItems: 100, description: "可选：只允许这些主机；空数组表示不限制" },
        denyHosts: { type: "array", items: { type: "string" }, maxItems: 100, description: "可选：额外拒绝这些主机；以点开头时匹配子域" }
      }
    }
  },
  {
    name: "index_path",
    description: "只读索引项目内的单个文件或递归目录；跳过二进制、符号链接和超预算内容，返回内容编号。",
    inputSchema: {
      type: "object", additionalProperties: false,
      required: ["path", "projectRoot"],
      properties: {
        path: { type: "string", description: "项目内文件或目录路径" },
        projectRoot: { type: "string", description: "当前项目绝对路径" },
        maxFileBytes: { type: "integer", minimum: 1, maximum: MAX_INDEX_FILE_BYTES },
        maxTotalBytes: { type: "integer", minimum: 1, maximum: MAX_INDEX_TOTAL_BYTES },
        maxFiles: { type: "integer", minimum: 1, maximum: MAX_INDEX_FILES },
        followSymlinks: { type: "boolean", default: false, description: "默认 false；true 时仍拒绝越出项目的链接目标" }
      }
    }
  },
  {
    name: "batch_execute",
    description: "按顺序执行多个 JavaScript 片段，共用总超时与总摄入预算；合并入库后一次检索多个关键词并去重。",
    inputSchema: {
      type: "object", additionalProperties: false,
      required: ["commands", "queries", "projectRoot"],
      properties: {
        commands: { type: "array", items: { type: "string" }, minItems: 1, maxItems: MAX_BATCH_COMMANDS, description: "JavaScript 片段，按顺序执行" },
        queries: { type: "array", items: { type: "string" }, minItems: 1, maxItems: MAX_BATCH_QUERIES, description: "合并输出上的检索词" },
        projectRoot: { type: "string", description: "当前项目绝对路径" },
        cwd: { type: "string", description: "子进程工作目录，默认 projectRoot" },
        timeoutMs: { type: "integer", minimum: 1, maximum: MAX_TIMEOUT_MS, description: "整个 batch 的总超时" },
        maxOutputBytes: { type: "integer", minimum: 1, maximum: MAX_OUTPUT_BYTES, description: "每条命令输出上限" },
        maxTotalBytes: { type: "integer", minimum: 1, maximum: MAX_BATCH_TOTAL_BYTES, description: "合并后的总摄入上限" }
      }
    }
  }
];

function toolResult(value, isError = false) {
  return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value, isError };
}

async function dispatch(name, args) {
  if (name === "execute_and_index") return toolResult(await executeAndIndex(args || {}));
  if (name === "search_index") return toolResult(searchIndex(args || {}));
  if (name === "fetch_and_index") return toolResult(await fetchAndIndex(args || {}));
  if (name === "index_path") return toolResult(await indexPath(args || {}));
  if (name === "batch_execute") return toolResult(await batchExecute(args || {}));
  throw new Error("unknown tool: " + name);
}

async function handle(message) {
  if (!message || message.id === undefined) return null;
  const base = { jsonrpc: "2.0", id: message.id };
  try {
    if (message.method === "initialize") {
      return { ...base, result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "quiet-output-kit", version: "0.3.0" },
        instructions: "大输出先执行或索引，再按关键词检索；文件/目录用 index_path，多命令用 batch_execute；只有 fetch_and_index 会主动联网。"
      } };
    }
    if (message.method === "ping") return { ...base, result: {} };
    if (message.method === "tools/list") return { ...base, result: { tools } };
    if (message.method === "tools/call") {
      try { return { ...base, result: await dispatch(message.params?.name, message.params?.arguments) }; }
      catch (error) { return { ...base, result: toolResult({ error: error.message }, true) }; }
    }
    return { ...base, error: { code: -32601, message: "Method not found" } };
  } catch (error) {
    return { ...base, error: { code: -32603, message: error.message } };
  }
}

async function main() {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let message;
    try { message = JSON.parse(line); }
    catch { process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n"); continue; }
    const response = await handle(message);
    if (response) process.stdout.write(JSON.stringify(response) + "\n");
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
