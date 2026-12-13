import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

const pluginRoot = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = dirname(pluginRoot);
const home = join(workspaceRoot, ".test-data", "run-" + Date.now());
const projectRoot = workspaceRoot;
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
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("timeout waiting for " + method)); }, 10_000);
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

let httpServer;
try {
  const init = await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "selftest", version: "1" } });
  assert.equal(init.serverInfo.name, "quiet-output-kit");
  console.log("PASS initialize: quiet-output-kit " + init.serverInfo.version);

  const listed = await request("tools/list", {});
  assert.deepEqual(listed.tools.map((tool) => tool.name).sort(), ["execute_and_index", "fetch_and_index", "search_index"]);
  console.log("PASS tools/list: execute_and_index, search_index, fetch_and_index");

  const source = readFileSync(join(pluginRoot, "server.mjs"), "utf8");
  for (const match of source.matchAll(/from\s+["']([^"']+)["']/g)) assert.ok(match[1].startsWith("node:"), "non-builtin import: " + match[1]);
  console.log("PASS dependency boundary: server imports node: builtins only");

  const executed = await call("execute_and_index", {
    projectRoot,
    timeoutMs: 5000,
    script: "console.log('quiet-output-selftest-token'); for (let i = 0; i < 200; i++) console.log('line-' + i); console.error('stderr-selftest-token');"
  });
  assert.equal(executed.exitCode, 0);
  assert.equal(executed.timedOut, false);
  assert.equal(executed.truncated, false);
  assert.ok(executed.byteCount > 1000);
  assert.match(executed.contentId, /^c\d+$/);
  assert.match(executed.preview.text, /quiet-output-selftest-token/);
  console.log("PASS execute_and_index: exit=0 bytes=" + executed.byteCount + " contentId=" + executed.contentId);

  const found = await call("search_index", { projectRoot, query: "stderr-selftest-token", limit: 3 });
  assert.equal(found.count, 1);
  assert.equal(found.results[0].contentId, executed.contentId);
  assert.match(found.results[0].snippet, /stderr-selftest-token/);
  console.log("PASS search_index: " + found.results[0].snippet);

  const timed = await call("execute_and_index", {
    projectRoot,
    timeoutMs: 150,
    script: "setInterval(() => console.log('still-running'), 1000);"
  });
  assert.equal(timed.timedOut, true);
  console.log("PASS timeout: timedOut=true signal=" + timed.signal);

  const capped = await call("execute_and_index", {
    projectRoot,
    maxOutputBytes: 1024,
    script: "process.stdout.write('x'.repeat(10000));"
  });
  assert.equal(capped.truncated, true);
  assert.equal(capped.byteCount, 1024);
  console.log("PASS output cap: truncated=true bytes=" + capped.byteCount);

  httpServer = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end("<!doctype html><html><head><title>Selftest Page</title></head><body><h1>Fetch Token</h1><p>fetch-selftest-token body</p><script>bad()</script></body></html>");
  });
  await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const port = httpServer.address().port;
  const fetched = await call("fetch_and_index", { projectRoot, url: "http://127.0.0.1:" + port + "/", maxBytes: 4096 });
  assert.equal(fetched.httpStatus, 200);
  assert.equal(fetched.title, "Selftest Page");
  assert.match(fetched.preview.text, /fetch-selftest-token/);
  assert.doesNotMatch(fetched.preview.text, /bad\(\)/);
  console.log("PASS fetch_and_index: status=200 bytes=" + fetched.byteCount + " contentId=" + fetched.contentId);

  const fetchFound = await call("search_index", { projectRoot, query: "fetch-selftest-token", contentId: fetched.contentId });
  assert.equal(fetchFound.count, 1);
  assert.match(fetchFound.results[0].snippet, /fetch-selftest-token/);
  console.log("PASS fetch search: " + fetchFound.results[0].snippet);

  const dbFiles = [];
  const { readdirSync } = await import("node:fs");
  for (const file of readdirSync(home)) if (file.endsWith(".sqlite")) dbFiles.push(file);
  assert.equal(dbFiles.length, 1);
  assert.ok(existsSync(join(home, dbFiles[0])));
  console.log("PASS SQLite FTS5 file: " + join(home, dbFiles[0]));
  console.log("SELFTEST OK: execute -> index -> search, timeout, cap, fetch -> index -> search");
} finally {
  if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
  child.stdin.end();
  child.kill();
}
