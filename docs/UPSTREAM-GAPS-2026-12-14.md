# context-mode 原版全量差距清单（2026-12-14）

核对基线：`mksglu/context-mode` commit `505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef`，npm 包 2.2.17。只读阅读官方 README、docs、源码，并在事项目录隔离安装后实跑 MCP 与 Hook。

本轮结论：共识别 19 项差距。URL SSRF 防护、文件/目录索引、batch 已补齐；MiniMax `PostToolUse` 不能替换工具结果，因此原版式自动后置拦截达不到。其余项未在本轮扩范围实现。

| # | 能力点 | 原版行为 | quiet-output-kit 现状 | 分类 | 来源 |
|---|---|---|---|---|---|
| 1 | 多语言执行 | shell、PowerShell、JS、TS、Python、任意 PATH 运行时 | 仅 JavaScript | 能补 | [execute.ts](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/tools/execute.ts) |
| 2 | 后台任务 | `background:true` 分离启动并返回 PID | 无 | 能补 | [execute.ts](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/tools/execute.ts) |
| 3 | 文件/目录/URL/raw content 索引 | `ctx_index` 支持文件、目录、文本、URL；跳过二进制；HTML 文本与 raw 双存 | 已补 `index_path`：项目内单文件/递归目录、只读、跳过二进制/符号链接、单文件与总量/文件数上限；URL 仍由 `fetch_and_index` 负责 | 能补（本轮已完成；raw content、HTML raw 双存、`.gitignore` 未做） | [index.ts](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/tools/index.ts) |
| 4 | batch | 多命令统一 deadline、合并索引、多查询、去重、每查询预算、500MB 摄入上限 | 已补 `batch_execute`：JavaScript 片段顺序执行、总超时、单命令/总摄入预算、合并索引、多查询、片段去重 | 能补（本轮已完成；仅 JS、默认总预算 8MiB/硬上限 32MiB，无 500MB） | [batch.ts](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/tools/batch.ts) |
| 5 | 检索范围与排序 | 多查询；session/worktree/project；source/offset/sort/after；Porter+trigram BM25、RRF、timeline、拼写纠错 | 单查询、当前项目或 contentId、字面短语 BM25 | 能补 | [search.ts](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/tools/search.ts) |
| 6 | 分块与摘要预算 | 最大 4KiB 块；Markdown 标题路径；16KiB 回复上限；5 命中；800B/代码块 2KiB 摘要；超限先全文索引 | 整文一列；前 8 行/1200 字预览；截断后尾部丢失 | 能补 | [constants.ts](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/contracts/constants.ts) |
| 7 | 会话日志与显式恢复 | journal 记录 prompt/tool/error/cost/decision；`ctx_resume` 返回 ≤2KiB 状态或按 seq 读整行 | 无 session/event/resume | 能补 | [06-tools-session.md](https://github.com/mksglu/context-mode/blob/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/docs/architecture/modules/06-tools-session.md) |
| 8 | 压缩后自动恢复 | SessionStart/UserPromptSubmit 注入状态与 BM25 召回 | 无 Hook 状态恢复 | 未确认（MiniMax PostCompact 只能观察，需额外状态 Hook 验证） | [09-hooks.md](https://github.com/mksglu/context-mode/blob/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/docs/architecture/modules/09-hooks.md)；本机 `hooks.md` |
| 9 | 统计 | 按会话、项目、全部时间统计产出/返回/节省字节、工具、来源、近 7 天 | 无统计工具 | 能补 | [06-tools-session.md](https://github.com/mksglu/context-mode/blob/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/docs/architecture/modules/06-tools-session.md) |
| 10 | 诊断 | D1–D11 安装/Node/SQLite/宿主配置/索引/运行时检查，FAIL 给出修复 | 无 | 能补 | [07-tools-ops.md](https://github.com/mksglu/context-mode/blob/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/docs/architecture/modules/07-tools-ops.md) |
| 11 | 升级/卸载 | 调用宿主更新命令、再生配置、清理 v1、确认后卸载 | 仅手工宿主命令；MiniMax 非交互升级路径未验证 | 未确认 | [07-tools-ops.md](https://github.com/mksglu/context-mode/blob/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/docs/architecture/modules/07-tools-ops.md) |
| 12 | 清除与保留 | 按 session/source/project purge；30 天闲置、500MB 项目上限、14 天无 owner 清理 | 无自动清理，只能手工删目录 | 能补 | [02-store.md](https://github.com/mksglu/context-mode/blob/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/docs/architecture/modules/02-store.md) |
| 13 | hooks 自动拦截 | PreToolUse deny/rewrite 大 Read、curl/http/build；PostToolUse >4KiB 自动索引替换；子代理 A/B/C 路由 | 完全依赖 Agent 主动调用 | 宿主不支持（PostToolUse 替换）；前置 deny/rewrite 可补 | [08-enforcement.md](https://github.com/mksglu/context-mode/blob/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/docs/architecture/modules/08-enforcement.md)；本机 `local-plugin-hooks.md` |
| 14 | 沙箱/进程树 | argv 直启、剥离 preload；POSIX 进程组、Windows `taskkill /T` 杀整树 | 仅 `SIGKILL` 直接子进程；两者都不是 OS 级权限沙箱 | 能补 | [spawn.ts](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/sandbox/spawn.ts) |
| 15 | SSRF | 每跳解析并阻断私网、回环、链路本地；固定已检查 IP；处理代理 | 本轮已补协议/主机名单、私网/元数据阻断、重定向复验、大小与超时限制 | 能补（本轮已完成） | [fetch.ts](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/sandbox/fetch.ts) |
| 16 | 平台适配 | Claude、Codex、Gemini、Qwen、Copilot、VS Code、Kiro、ZCode、Pi、OpenCode 等 | 仅 MiniMax Code | 能补（需新增适配器） | [10-adapters.md](https://github.com/mksglu/context-mode/blob/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/docs/architecture/modules/10-adapters.md) |
| 17 | 记忆文件 | 自动读取 AGENTS/CLAUDE/GEMINI/QWEN/Copilot/Kiro 记忆文件并纳入检索 | 无 | 能补 | [auto-memory.ts](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/index/auto-memory.ts) |
| 18 | 失败策略 | Hook fail-open；busy 写入 spool；大输出 detached 写入；结构化错误 | 工具直接返回 error，无 spool/fallback/detached 补偿 | 能补 | [hooks 目录](https://github.com/mksglu/context-mode/tree/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/hooks) |
| 19 | 性能预算 | Hook p95 40/60ms、CPU 20ms、5s 超时；1MiB 实测 114–134ms，GS6 FAIL | 只有超时/字节上限，无 p95 或节省率基准 | 能补 | [performance.md](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/docs/performance.md) |

## 文档与源码不一致

- README 称支持 11 个 Agent，但 `10-adapters.md` 实际列 10 个 adapter ID；两处都没有 MiniMax 适配器。
- `docs/tools.md` 称 doctor 只读，但 `doctor.ts` 在 D8 完整性失败时会执行 heal；应以源码为准。

## 本轮未扩范围实现

文件/目录索引与 batch 已在本轮实现。仍未实现：多语言、后台任务、高级检索、分块预算、会话恢复、统计、诊断、清除、进程树、记忆文件、失败补偿和性能预算。

## 本轮实际做到与未做

### `index_path`

- 做到：项目内单文件、递归目录、只读入库、按文件独立 `contentId`、二进制/无效 UTF-8 跳过、默认不跟随符号链接、越界路径拒绝、单文件/总字节/文件数上限、跳过 `.git` 与 `node_modules`。
- 未做：原版 `.gitignore` 解析、Markdown 4KiB 分块、HTML raw 双存、raw content 输入、目录遍历总耗时硬上限。

### `batch_execute`

- 做到：1–20 个 JavaScript 片段顺序执行、整个 batch 一个 deadline、单命令与合并总字节预算、合并索注入一条内容、1–10 个关键词一次检索、相同 snippet 去重、超时/预算后后续命令标记 `notRun`。
- 未做：原版 shell/Python 多语言、后台任务、500MB 摄入上限、原版 16KiB 回复预算与每查询字节份额、RRF/trigram 检索。
