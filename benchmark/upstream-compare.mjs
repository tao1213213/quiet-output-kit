import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

const benchRoot = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = dirname(benchRoot);
const dataRoot = join(benchRoot, "data");
const runtimeRoot = join(workspaceRoot, ".test-data", "upstream-compare-" + Date.now());
mkdirSync(dataRoot, { recursive: true });
mkdirSync(join(dataRoot, "batch"), { recursive: true });
mkdirSync(runtimeRoot, { recursive: true });
mkdirSync(join(runtimeRoot, "home"), { recursive: true });
mkdirSync(join(runtimeRoot, "codex"), { recursive: true });
mkdirSync(join(runtimeRoot, "upstream-data"), { recursive: true });
const upstreamHome = join(workspaceRoot, ".upstream", "runtime", "compare-home");
const upstreamData = join(workspaceRoot, ".upstream", "runtime", "compare-data");
mkdirSync(upstreamHome, { recursive: true });
mkdirSync(upstreamData, { recursive: true });

const files = [];
for (let f = 0; f < 8; f++) {
  const file = join(dataRoot, "batch", "inventory-" + String(f + 1).padStart(2, "0") + ".log");
  if (!existsSync(file)) {
    const lines = [];
    for (let i = 0; i < 4000; i++) {
      const fileId = "FILE-" + String(f + 1).padStart(2, "0");
      const record = "RECORD-" + String(i).padStart(8, "0");
      lines.push(fileId + " " + record + " level=INFO service=inventory processed_sku=" + (100000 + f * 4000 + i) + " quantity=" + (i % 97) + " warehouse=HF" + (f + 1));
    }
    writeFileSync(file, lines.join("\n") + "\n");
  }
  files.push(file);
}

const batchScript = "const fs=require('node:fs');for(const f of " + JSON.stringify(files) + "){process.stdout.write('=== '+f+' ===\\n');process.stdout.write(fs.readFileSync(f,'utf8'));}";
const commandScript = "for(let i=0;i<5000;i++){console.log('RUN-20261213 task=build step='+i+' status=ok duration_ms='+(i%83)+' message=\"compiled module module_'+i+'\"');}";
const webpageUrl = "https://github.com/mksglu/context-mode";

function runNode(script) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ["-e", script], { cwd: workspaceRoot, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    proc.stdout.on("data", (chunk) => chunks.push(chunk));
    proc.stderr.on("data", (chunk) => chunks.push(chunk));
    proc.on("error", reject);
    proc.on("close", (code) => code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error("baseline exited " + code)));
  });
}

function client(command, args, env) {
  const child = spawn(command, args, { cwd: workspaceRoot, env: { ...process.env, ...env }, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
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
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error("timeout " + method)); }, timeoutMs);
      pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); }
      });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }
  return {
    request,
    call: (name, args) => request("tools/call", { name, arguments: args }),
    getStderr: () => stderr,
    close: () => { child.stdin.end(); child.kill(); }
  };
}

function textOf(result) {
  return (result.content || []).map((item) => item.text || "").join("\n");
}

function metric(name, rawBytes, summaryResult, searchResult, extra) {
  const summaryBytes = Buffer.byteLength(textOf(summaryResult), "utf8");
  const retrievalBytes = Buffer.byteLength(textOf(searchResult), "utf8");
  const combinedBytes = summaryBytes + retrievalBytes;
  return {
    name,
    rawBytes,
    summaryBytes,
    retrievalBytes,
    combinedBytes,
    summarySavingsPct: Number((100 * (1 - summaryBytes / rawBytes)).toFixed(2)),
    combinedSavingsPct: Number((100 * (1 - combinedBytes / rawBytes)).toFixed(2)),
    summaryText: textOf(summaryResult),
    retrievalText: textOf(searchResult),
    ...extra
  };
}

async function runHook(agent, payload) {
  const runtime = upstreamHome;
  mkdirSync(runtime, { recursive: true });
  const child = spawn(process.execPath, [join(workspaceRoot, ".upstream", "context-mode", "node_modules", "context-mode", "cli.mjs"), "hook", "--agent", agent], {
    cwd: workspaceRoot,
    env: { ...process.env, HOME: runtime, USERPROFILE: runtime, CONTEXT_MODE_DATA_DIR: join(runtime, "data"), CODEX_HOME: join(runtime, "codex") },
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"]
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
  child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
  child.stdin.end(JSON.stringify(payload));
  const code = await new Promise((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  return { exitCode: code, stdoutBytes: Buffer.byteLength(stdout), stderrBytes: Buffer.byteLength(stderr), stdout, stderr };
}

const ours = client(process.execPath, [join(workspaceRoot, "quiet-output-kit", "server.mjs")], { QUIET_OUTPUT_HOME: join(runtimeRoot, "ours") });
const upstream = client(process.execPath, [join(workspaceRoot, ".upstream", "context-mode", "node_modules", "context-mode", "cli.mjs"), "server", "--agent", "codex"], {
  HOME: upstreamHome,
  USERPROFILE: upstreamHome,
  CONTEXT_MODE_DATA_DIR: upstreamData,
  CODEX_HOME: join(upstreamHome, "codex")
});

try {
  await ours.request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "compare", version: "1" } });
  await upstream.request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "compare", version: "1" } });

  const batchRaw = await runNode(batchScript);
  const oursBatchSummary = await ours.call("execute_and_index", { projectRoot: workspaceRoot, script: batchScript, timeoutMs: 120000, maxOutputBytes: 8 * 1024 * 1024 });
  const oursBatchSearch = await ours.call("search_index", { projectRoot: workspaceRoot, contentId: oursBatchSummary.structuredContent.contentId, query: "FILE-06 RECORD-00003210", limit: 1 });
  const upstreamBatchSummary = await upstream.call("ctx_index", { path: join(dataRoot, "batch").replaceAll("\\", "/") });
  const upstreamBatchSearch = await upstream.call("ctx_search", { queries: ["FILE-06 RECORD-00003210"], scope: "worktree" });
  const batch = {
    name: "批量读取 8 个大文件",
    rawBytes: batchRaw.length,
    ours: metric("quiet-output-kit", batchRaw.length, oursBatchSummary, oursBatchSearch, {}),
    upstream: metric("context-mode", batchRaw.length, upstreamBatchSummary, upstreamBatchSearch, {})
  };

  const commandRaw = await runNode(commandScript);
  const oursCommandSummary = await ours.call("execute_and_index", { projectRoot: workspaceRoot, script: commandScript, timeoutMs: 120000, maxOutputBytes: 8 * 1024 * 1024 });
  const oursCommandSearch = await ours.call("search_index", { projectRoot: workspaceRoot, contentId: oursCommandSummary.structuredContent.contentId, query: "step=4321", limit: 1 });
  const upstreamCommandSummary = await upstream.call("ctx_execute", { language: "javascript", code: commandScript, intent: "step=4321", timeoutMs: 120000 });
  const upstreamCommandSearch = await upstream.call("ctx_search", { queries: ["step=4321"], scope: "worktree" });
  const command = {
    name: "输出 5000 行的命令",
    rawBytes: commandRaw.length,
    ours: metric("quiet-output-kit", commandRaw.length, oursCommandSummary, oursCommandSearch, {}),
    upstream: metric("context-mode", commandRaw.length, upstreamCommandSummary, upstreamCommandSearch, {})
  };

  const webResponse = await fetch(webpageUrl, { headers: { accept: "text/html", "user-agent": "quiet-output-kit-compare/1" } });
  const webRaw = Buffer.from(await webResponse.arrayBuffer());
  const oursWebSummary = await ours.call("fetch_and_index", { projectRoot: workspaceRoot, url: webpageUrl, maxBytes: 10 * 1024 * 1024, timeoutMs: 60000 });
  const oursWebSearch = await ours.call("search_index", { projectRoot: workspaceRoot, contentId: oursWebSummary.structuredContent.contentId, query: "Context Mode", limit: 1 });
  const upstreamWebSummary = await upstream.call("ctx_index", { url: webpageUrl });
  const upstreamWebSearch = await upstream.call("ctx_search", { queries: ["Context Mode"], scope: "worktree" });
  const web = {
    name: "抓取长网页",
    rawBytes: webRaw.length,
    ours: metric("quiet-output-kit", webRaw.length, oursWebSummary, oursWebSearch, {}),
    upstream: metric("context-mode", webRaw.length, upstreamWebSummary, upstreamWebSearch, {})
  };

  const large = Array.from({ length: 5000 }, (_, i) => "AUTO-HOOK-UNIQUE task=build step=" + i + " status=ok message=\"compiled module module_" + i + "\"").join("\n");
  const hookBase = { session_id: "22222222-2222-2222-2222-222222222222", turn_id: "33333333-3333-3333-3333-333333333333", transcript_path: join(runtimeRoot, "transcript.jsonl"), cwd: workspaceRoot, tool_use_id: "exec-44444444-4444-4444-4444-444444444444" };
  const hooks = {
    codexSmall: await runHook("codex", { ...hookBase, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "echo hello" } }),
    codexLarge: await runHook("codex", { ...hookBase, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "cat benchmark/data/inventory-01.log" } }),
    claudeSmall: await runHook("claude-code", { ...hookBase, hook_event_name: "PostToolUse", tool_name: "Read", tool_input: { file_path: files[0] }, tool_response: "hello" }),
    claudeLarge: await runHook("claude-code", { ...hookBase, hook_event_name: "PostToolUse", tool_name: "Read", tool_input: { file_path: files[0] }, tool_response: large })
  };

  for (const scenario of [batch, command, web]) {
    if (/Internal error/.test(scenario.upstream.summaryText + scenario.upstream.retrievalText)) console.error("UPSTREAM STDERR", upstream.getStderr());
    assert.doesNotMatch(scenario.upstream.summaryText, /Internal error/, scenario.name + " summary: " + scenario.upstream.summaryText);
    assert.doesNotMatch(scenario.upstream.retrievalText, /Internal error/, scenario.name + " retrieval: " + scenario.upstream.retrievalText);
  }
  const results = {
    generatedAt: new Date().toISOString(),
    nodeVersion: process.version,
    upstreamVersion: JSON.parse(readFileSync(join(workspaceRoot, ".upstream", "context-mode", "node_modules", "context-mode", "package.json"), "utf8")).version,
    methodology: "rawBytes 为同一脚本直接运行或同一 URL 直接抓取的 UTF-8 字节；summaryBytes 为 MCP content text 字节；retrievalBytes 为一次关键词检索 content text 字节；combinedBytes = summaryBytes + retrievalBytes。",
    scenarios: { batch, command, web },
    hooks
  };
  writeFileSync(join(benchRoot, "upstream-compare.json"), JSON.stringify(results, null, 2) + "\n");
  const report = [
    "# quiet-output-kit 与原版 context-mode 同口径实测",
    "",
    "生成时间：" + results.generatedAt,
    "",
    "环境：Node " + results.nodeVersion + " / " + process.platform + " / context-mode " + results.upstreamVersion,
    "",
    results.methodology,
    "",
    "| 场景 | 原始字节 | 移植版摘要 | 移植版检索 | 移植版合计 | 原版摘要 | 原版检索 | 原版合计 | 移植版节省 | 原版节省 |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...Object.values(results.scenarios).map((s) => "| " + s.name + " | " + s.rawBytes + " | " + s.ours.summaryBytes + " | " + s.ours.retrievalBytes + " | " + s.ours.combinedBytes + " | " + s.upstream.summaryBytes + " | " + s.upstream.retrievalBytes + " | " + s.upstream.combinedBytes + " | " + s.ours.combinedSavingsPct + "% | " + s.upstream.combinedSavingsPct + "% |"),
    "",
    "## 自动拦截实跑",
    "",
    "- Codex PreToolUse 小输出：stdout " + hooks.codexSmall.stdoutBytes + " B，放行。",
    "- Codex PreToolUse 大文件读取：stdout " + hooks.codexLarge.stdoutBytes + " B，返回 deny + ctx_execute 指引。",
    "- Claude PostToolUse 小输出：stdout " + hooks.claudeSmall.stdoutBytes + " B，放行。",
    "- Claude PostToolUse 大输出：stdout " + hooks.claudeLarge.stdoutBytes + " B，返回 updatedToolOutput 检索指针。",
    "",
    "## 摘要与检索样例",
    "",
    "### 移植版批量读文件摘要",
    "",
    textOf(oursBatchSummary),
    "",
    "### 原版批量读文件摘要",
    "",
    textOf(upstreamBatchSummary),
    "",
    "### 移植版检索",
    "",
    textOf(oursBatchSearch),
    "",
    "### 原版检索",
    "",
    textOf(upstreamBatchSearch),
    ""
  ].join("\n");
  writeFileSync(join(benchRoot, "UPSTREAM-COMPARISON.md"), report);
  console.log(report);
} finally {
  ours.close();
  upstream.close();
}
