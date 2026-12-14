# 文件/目录索引与 batch（2026-12-14）

版本：quiet-output-kit 0.3.0（事项目录副本，未覆盖本机插件、未提交、未推送）。

## 新工具用法

### `index_path`

```json
{
  "path": "src",
  "projectRoot": "C:/path/to/project",
  "maxFileBytes": 1048576,
  "maxTotalBytes": 16777216,
  "maxFiles": 1000,
  "followSymlinks": false
}
```

- 只读索引项目内单文件或递归目录。
- 默认跳过 `.git`、`node_modules`、二进制、无效 UTF-8、符号链接和超预算内容。
- `followSymlinks:true` 时仍拒绝越出 `projectRoot` 的链接目标，并用 realpath 集合避免循环。
- 每个文件独立 `contentId`，返回前 50 个编号与跳过原因样例。

### `batch_execute`

```json
{
  "commands": ["console.log('build started')", "console.log('build finished')"],
  "queries": ["build started", "build finished"],
  "projectRoot": "C:/path/to/project",
  "timeoutMs": 30000,
  "maxOutputBytes": 1048576,
  "maxTotalBytes": 8388608
}
```

- 命令是 JavaScript 片段，按数组顺序执行。
- `timeoutMs` 是整个 batch 的总超时；`maxOutputBytes` 是单命令上限；`maxTotalBytes` 是合并入库总上限。
- 合并输出只入一条 `kind=batch` 内容，随后在该 `contentId` 上执行多个字面短语查询。
- 相同 snippet 去重；超时或总预算耗尽后，后续命令标记 `notRun`。

## 与原版对应能力的差别

| 维度 | 原版 context-mode | 本版 0.3.0 |
|---|---|---|
| 文件输入 | `ctx_index` 支持文件、目录、raw content、URL | `index_path` 支持项目内文件/目录；URL 仍走 `fetch_and_index` |
| 目录规则 | 尊重嵌套 `.gitignore`，HTML raw 双存，Markdown 分块 | 跳过 `.git`/`node_modules`，不解析 `.gitignore`，不做分块/raw 双存 |
| 路径边界 | 项目/宿主授权目录 containment | 只允许 `projectRoot` 内；默认不跟随符号链接 |
| batch 语言 | shell 等多语言 | 仅 JavaScript |
| batch 预算 | 统一 deadline、500MB 摄入上限、每查询份额、16KiB 回复上限 | 总超时、单命令/总字节上限、多查询 snippet 去重；无 500MB/每查询份额 |

## 真实自测输出

```text
PASS tools/list includes index_path and batch_execute
PASS index_path directory: files=2 skipped=5 bytes=2141
PASS indexed search: file token and nested token found; outside token absent
PASS index_path single file
PASS path outside project rejected
PASS symlink default skip and followSymlinks boundary
PASS index_path total budget: bytes=0 budgetReached=true
PASS batch_execute: commands=2 bytes=750 queries=3 deduped=1
PASS batch merged content searchable
PASS batch shared timeout: second command not run
PASS batch total budget: bytes=1200 notRun=1
FEATURES TEST OK: index_path, batch_execute, search, boundaries, budgets, timeout, dedupe
```

## 回归与校验

- `node quiet-output-kit/test.mjs`：通过，现有三工具行为保持。
- `node quiet-output-kit/security-test.mjs`：通过，URL 防护行为保持。
- `node .validation/tools/plugins/validate-plugin.mjs quiet-output-kit`：通过。
- 已安装插件 9 个文件哈希与本轮开始前完全一致。

## 仍存在的限制

- `index_path` 没有目录遍历总耗时硬上限；超大目录受文件数/字节预算约束，但仍可能耗时。
- 不解析 `.gitignore`，不索引 raw content，不做 Markdown/HTML 分块。
- `batch_execute` 仅支持 JavaScript，顺序执行，不支持后台任务、多语言或 500MB 摄入。
- batch 的检索仍是字面短语 + BM25，不具备原版 RRF、trigram、拼写纠错和时间线。
- 本轮未覆盖本机插件、未提交、未推送，需主对话询问用户后再决定。
