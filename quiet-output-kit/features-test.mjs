import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

const pluginRoot = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = dirname(pluginRoot);
const root = join(workspaceRoot, ".test-data", "features-" + Date.now());
const projectRoot = join(root, "project");
const outsideRoot = join(root, "outside");
const home = join(root, "index");
mkdirSync(join(projectRoot, "sub"), { recursive: true });
mkdirSync(join(projectRoot, "node_modules"), { recursive: true });
mkdirSync(join(projectRoot, ".git"), { recursive: true });
mkdirSync(outsideRoot, { recursive: true });
mkdirSync(home, { recursive: true });
writeFileSync(join(projectRoot, "a.txt"), "alpha file-index-token\n" + "alpha-line\n".repeat(100));
writeFileSync(join(projectRoot, "sub", "b.md"), "beta nested-token\n" + "beta-line\n".repeat(100));
writeFileSync(join(projectRoot, "bin.dat"), Buffer.from([0, 1, 2, 3, 4]));
writeFileSync(join(projectRoot, "large.txt"), "L".repeat(4096));
writeFileSync(join(projectRoot, "node_modules", "ignored.txt"), "ignored-token");
writeFileSync(join(projectRoot, ".git", "ignored.txt"), "git-token");
writeFileSync(join(outsideRoot, "secret.txt"), "outside-token");
let junctionCreated = false;
try {
  symlinkSync(outsideRoot, join(projectRoot, "link-outside"), "junction");
  junctionCreated = true;
} catch {}

const child = spawn(process.execPath, [join(pluginRoot, "server.mjs")], {
  cwd: workspaceRoot,
  env: { ...process.env, QUIET_OUTPUT_HOME: home },
  windowsHide: true,
  stdio: ["pipe", "pipe", "pipe"]
});
const pending = new Map();
let nextId = 1;
let stderr = "";
child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
rl.on("line", (line) => {
  const message = JSON.parse(line);
  const waiter = pending.get(message.id);
  if (!waiter) return;
  pending.delete(message.id);
  if (message.error) waiter.reject(new Error(JSON.stringify(message.error)));
  else waiter.resolve(message.result);
});
child.on("exit", (code) => {
  for (const waiter of pending.values()) waiter.reject(new Error("server exited " + code + ": " + stderr));
  pending.clear();
});
function request(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("timeout " + method)); }, 30000);
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value); },
      reject: (error) => { clearTimeout(timer); reject(error); }
    });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}
async function call(name, args) {
  const result = await request("tools/call", { name, arguments: args });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  return result.structuredContent;
}
async function callError(name, args, pattern) {
  const result = await request("tools/call", { name, arguments: args });
  assert.equal(result.isError, true);
  assert.match(result.structuredContent.error, pattern);
  return result.structuredContent.error;
}

try {
  await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "features-test", version: "1" } });
  const listed = await request("tools/list", {});
  assert.deepEqual(listed.tools.map((tool) => tool.name).sort(), ["batch_execute", "execute_and_index", "fetch_and_index", "index_path", "search_index"]);
  console.log("PASS tools/list includes index_path and batch_execute");

  const indexed = await call("index_path", { projectRoot, path: projectRoot, maxFileBytes: 2048, maxTotalBytes: 4096, maxFiles: 10 });
  assert.equal(indexed.indexedFiles, 2);
  assert.equal(indexed.contentIds.length, 2);
  assert.ok(indexed.skippedFiles >= 5);
  assert.ok(indexed.skipped.some((item) => item.reason.includes("binary")));
  assert.ok(indexed.skipped.some((item) => item.reason.includes("maxFileBytes")));
  assert.ok(indexed.skipped.some((item) => item.reason.includes("symlink") || item.reason.includes("ignored directory")));
  console.log("PASS index_path directory: files=" + indexed.indexedFiles + " skipped=" + indexed.skippedFiles + " bytes=" + indexed.byteCount);

  const fileHit = await call("search_index", { projectRoot, query: "file-index-token" });
  const nestedHit = await call("search_index", { projectRoot, query: "nested-token" });
  const outsideHit = await call("search_index", { projectRoot, query: "outside-token" });
  assert.equal(fileHit.count, 1);
  assert.equal(nestedHit.count, 1);
  assert.equal(outsideHit.count, 0);
  console.log("PASS indexed search: file token and nested token found; outside token absent");

  const single = await call("index_path", { projectRoot, path: join(projectRoot, "a.txt") });
  assert.equal(single.indexedFiles, 1);
  console.log("PASS index_path single file");

  await callError("index_path", { projectRoot, path: join(outsideRoot, "secret.txt") }, /PATH_OUTSIDE_PROJECT/);
  console.log("PASS path outside project rejected");
  if (junctionCreated) {
    await callError("index_path", { projectRoot, path: join(projectRoot, "link-outside") }, /SYMLINK_NOT_ALLOWED/);
    await callError("index_path", { projectRoot, path: join(projectRoot, "link-outside"), followSymlinks: true }, /PATH_OUTSIDE_PROJECT/);
    console.log("PASS symlink default skip and followSymlinks boundary");
  } else {
    console.log("SKIP symlink fixture: junction creation unavailable");
  }

  const tiny = await call("index_path", { projectRoot, path: projectRoot, maxTotalBytes: 10 });
  assert.ok(tiny.byteCount <= 10);
  assert.equal(tiny.budgetReached, true);
  console.log("PASS index_path total budget: bytes=" + tiny.byteCount + " budgetReached=true");

  const batch = await call("batch_execute", {
    projectRoot,
    commands: [
      "console.log('batch-token-one'); for(let i=0;i<50;i++) console.log('one-'+i);",
      "console.log('batch-token-two'); for(let i=0;i<50;i++) console.log('two-'+i);"
    ],
    queries: ["batch-token-one", "batch-token-two", "batch-token-one"],
    timeoutMs: 10000,
    maxOutputBytes: 4096,
    maxTotalBytes: 8192
  });
  assert.equal(batch.commandResults.length, 2);
  assert.equal(batch.notRunCount, 0);
  assert.equal(batch.timedOut, false);
  assert.equal(batch.truncated, false);
  assert.equal(batch.queries[0].count, 1);
  assert.equal(batch.queries[1].count, 1);
  assert.equal(batch.queries[2].count, 0);
  console.log("PASS batch_execute: commands=2 bytes=" + batch.byteCount + " queries=3 deduped=1");

  const batchHit = await call("search_index", { projectRoot, query: "batch-token-one", contentId: batch.contentId });
  assert.equal(batchHit.count, 1);
  console.log("PASS batch merged content searchable");

  const batchTimeout = await call("batch_execute", {
    projectRoot,
    commands: ["setInterval(() => console.log('wait'), 1000);", "console.log('should-not-run')"],
    queries: ["wait"],
    timeoutMs: 150
  });
  assert.equal(batchTimeout.timedOut, true);
  assert.equal(batchTimeout.commandResults[1].notRun, true);
  console.log("PASS batch shared timeout: second command not run");

  const batchBudget = await call("batch_execute", {
    projectRoot,
    commands: ["process.stdout.write('a'.repeat(1000));", "process.stdout.write('b'.repeat(1000));", "console.log('third')"],
    queries: ["aaa"],
    timeoutMs: 10000,
    maxOutputBytes: 1024,
    maxTotalBytes: 1200
  });
  assert.equal(batchBudget.totalTruncated, true);
  assert.equal(batchBudget.notRunCount, 1);
  assert.ok(batchBudget.byteCount <= 1200);
  console.log("PASS batch total budget: bytes=" + batchBudget.byteCount + " notRun=" + batchBudget.notRunCount);

  console.log("FEATURES TEST OK: index_path, batch_execute, search, boundaries, budgets, timeout, dedupe");
} finally {
  child.stdin.end();
  child.kill();
}
