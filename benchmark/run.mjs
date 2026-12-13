import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const benchRoot = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = dirname(benchRoot);
const dataRoot = join(benchRoot, "data");
const indexRoot = join(benchRoot, "index");
const serverPath = join(workspaceRoot, "quiet-output-kit", "server.mjs");
const webpageUrl = "https://github.com/mksglu/context-mode";
mkdirSync(dataRoot, { recursive: true });
mkdirSync(indexRoot, { recursive: true });

const files = [];
for (let f = 0; f < 8; f++) {
  const file = join(dataRoot, "inventory-" + String(f + 1).padStart(2, "0") + ".log");
  const lines = [];
  for (let i = 0; i < 4000; i++) {
    const fileId = "FILE-" + String(f + 1).padStart(2, "0");
    const record = "RECORD-" + String(i).padStart(8, "0");
    lines.push(fileId + " " + record + " level=INFO service=inventory processed_sku=" + (100000 + f * 4000 + i) + " quantity=" + (i % 97) + " warehouse=HF" + (f + 1));
  }
  writeFileSync(file, lines.join("\n") + "\n");
  files.push(file);
}

const batchScript = "const fs=require('node:fs');for(const f of " + JSON.stringify(files) + "){process.stdout.write('=== '+f+' ===\\n');process.stdout.write(fs.readFileSync(f,'utf8'));}";
const commandScript = "for(let i=0;i<5000;i++){console.log('RUN-20261213 task=build step='+i+' status=ok duration_ms='+(i%83)+' message=\"compiled module module_'+i+'\"');}";

const child = spawn(process.execPath, [serverPath], {
  cwd: workspaceRoot,
  env: { ...process.env, QUIET_OUTPUT_HOME: indexRoot },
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

function request(method, params, timeoutMs = 120000) {
  const id = nextId++;
  return new Promise((resolveRpc, rejectRpc) => {
    const timer = setTimeout(() => { pending.delete(id); rejectRpc(new Error("timeout waiting for " + method)); }, timeoutMs);
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolveRpc(value); },
      reject: (error) => { clearTimeout(timer); rejectRpc(error); }
    });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}

async function call(name, args) {
  const result = await request("tools/call", { name, arguments: args });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  return result;
}

function runNode(script) {
  return new Promise((resolveRun, rejectRun) => {
    const proc = spawn(process.execPath, ["-e", script], { cwd: workspaceRoot, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    proc.stdout.on("data", (chunk) => chunks.push(chunk));
    proc.stderr.on("data", (chunk) => chunks.push(chunk));
    proc.on("error", rejectRun);
    proc.on("close", (code) => {
      if (code !== 0) rejectRun(new Error("baseline exited " + code));
      else resolveRun(Buffer.concat(chunks));
    });
  });
}

function metric(name, rawBytes, summaryResult, searchResult, extra) {
  const summaryBytes = Buffer.byteLength(summaryResult.content[0].text, "utf8");
  const retrievalBytes = Buffer.byteLength(searchResult.content[0].text, "utf8");
  const combinedBytes = summaryBytes + retrievalBytes;
  return {
    name,
    rawBytes,
    summaryBytes,
    retrievalBytes,
    combinedBytes,
    summarySavingsPct: Number((100 * (1 - summaryBytes / rawBytes)).toFixed(2)),
    combinedSavingsPct: Number((100 * (1 - combinedBytes / rawBytes)).toFixed(2)),
    contentId: summaryResult.structuredContent.contentId,
    query: extra.query,
    ...extra
  };
}

try {
  await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "benchmark", version: "1" } });

  const batchRaw = await runNode(batchScript);
  const batchStart = performance.now();
  const batchSummary = await call("execute_and_index", { projectRoot: workspaceRoot, script: batchScript, timeoutMs: 120000, maxOutputBytes: 8 * 1024 * 1024 });
  const batchSearch = await call("search_index", { projectRoot: workspaceRoot, contentId: batchSummary.structuredContent.contentId, query: "FILE-06 RECORD-00003210", limit: 1 });
  const batchMs = Math.round(performance.now() - batchStart);
  assert.equal(batchSummary.structuredContent.exitCode, 0);
  assert.equal(batchSummary.structuredContent.truncated, false);
  assert.equal(batchSummary.structuredContent.byteCount, batchRaw.length);
  assert.equal(batchSearch.structuredContent.count, 1);
  const batch = metric("批量读取 8 个大文件", batchRaw.length, batchSummary, batchSearch, { files: files.length, linesPerFile: 4000, query: "FILE-06 RECORD-00003210", elapsedMs: batchMs });

  const commandRaw = await runNode(commandScript);
  const commandStart = performance.now();
  const commandSummary = await call("execute_and_index", { projectRoot: workspaceRoot, script: commandScript, timeoutMs: 120000, maxOutputBytes: 8 * 1024 * 1024 });
  const commandSearch = await call("search_index", { projectRoot: workspaceRoot, contentId: commandSummary.structuredContent.contentId, query: "step=4321", limit: 1 });
  const commandMs = Math.round(performance.now() - commandStart);
  assert.equal(commandSummary.structuredContent.exitCode, 0);
  assert.equal(commandSummary.structuredContent.truncated, false);
  assert.equal(commandSummary.structuredContent.byteCount, commandRaw.length);
  assert.equal(commandSearch.structuredContent.count, 1);
  const command = metric("运行输出 5000 行的命令", commandRaw.length, commandSummary, commandSearch, { outputLines: 5000, query: "step=4321", elapsedMs: commandMs });

  const webStart = performance.now();
  const response = await fetch(webpageUrl, { headers: { accept: "text/html", "user-agent": "quiet-output-kit-benchmark/1" } });
  assert.equal(response.ok, true, "web baseline HTTP " + response.status);
  const webRaw = Buffer.from(await response.arrayBuffer());
  writeFileSync(join(dataRoot, "webpage.html"), webRaw);
  const webSummary = await call("fetch_and_index", { projectRoot: workspaceRoot, url: webpageUrl, maxBytes: 10 * 1024 * 1024 });
  const webSearch = await call("search_index", { projectRoot: workspaceRoot, contentId: webSummary.structuredContent.contentId, query: "Context Mode", limit: 1 });
  const webMs = Math.round(performance.now() - webStart);
  assert.equal(webSummary.structuredContent.truncated, false);
  assert.equal(webSearch.structuredContent.count, 1);
  const web = metric("抓取长网页", webRaw.length, webSummary, webSearch, { url: webpageUrl, httpStatus: response.status, contentType: response.headers.get("content-type"), query: "Context Mode", fetchedBytesByTool: webSummary.structuredContent.byteCount, elapsedMs: webMs });

  const results = {
    generatedAt: new Date().toISOString(),
    nodeVersion: process.version,
    platform: process.platform,
    methodology: "rawBytes 为不经插件直接运行/抓取的 UTF-8 字节数；summaryBytes 为 MCP tools/call 返回 content[0].text 的 UTF-8 字节数；retrievalBytes 为一次 search_index 返回 content[0].text 的 UTF-8 字节数；combinedBytes = summaryBytes + retrievalBytes。",
    scenarios: [batch, command, web]
  };
  writeFileSync(join(benchRoot, "results.json"), JSON.stringify(results, null, 2) + "\n");
  const report = [
    "# quiet-output-kit 真实负载基准",
    "",
    "生成时间：" + results.generatedAt,
    "",
    "环境：Node " + results.nodeVersion + " / " + results.platform,
    "",
    results.methodology,
    "",
    "| 场景 | 原始输出字节 | 摘要字节 | 检索片段字节 | 摘要+检索字节 | 仅摘要节省 | 摘要+检索节省 |",
    "|---|---:|---:|---:|---:|---:|---:|",
    ...results.scenarios.map((s) => "| " + s.name + " | " + s.rawBytes + " | " + s.summaryBytes + " | " + s.retrievalBytes + " | " + s.combinedBytes + " | " + s.summarySavingsPct + "% | " + s.combinedSavingsPct + "% |"),
    "",
    "## 场景明细",
    "",
    "- 批量读文件：" + batch.files + " 个文件，每个 4000 行；检索 " + batch.query + "；MCP 执行+检索耗时 " + batch.elapsedMs + " ms。",
    "- 多行命令：" + command.outputLines + " 行；检索 " + command.query + "；MCP 执行+检索耗时 " + command.elapsedMs + " ms。",
    "- 长网页：" + web.url + "；HTTP " + web.httpStatus + "；检索 " + web.query + "；抓取+检索耗时 " + web.elapsedMs + " ms。",
    "",
    "复现：在工作区根目录运行 node benchmark/run.mjs。测试数据写入 benchmark/data/，索引写入 benchmark/index/。",
    ""
  ].join("\n");
  writeFileSync(join(benchRoot, "REPORT.md"), report);
  console.log(report);
} finally {
  child.stdin.end();
  child.kill();
}
