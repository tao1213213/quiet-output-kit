# quiet-output-kit 与原版 context-mode 差异对比

研究基线：context-mode `main` commit `505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef`，版本 2.2.17。只读阅读 README、文档、清单与源码；**未安装、未构建、未执行原版**。

## 结论

两者共享同一个核心思路：大输出留在本机 SQLite，对话只接收摘要或检索片段。原版是覆盖 11 个 Agent、9 个 MCP 工具和自动 hooks 的完整产品；quiet-output-kit 是只覆盖 MiniMax Code、3 个显式 MCP 工具的最小独立实现。quiet-output-kit 更小、更透明、零 npm 依赖，但没有自动拦截、多语言运行时、会话恢复、统计治理和原版的 URL 安全防护。

## 逐项对比

| 维度 | 原版 context-mode | quiet-output-kit | 差异 |
|---|---|---|---|
| 定位 | 11 个 coding Agent 的上下文节省插件 | MiniMax Code Plugin V1 最小实现 | 我们只服务 MiniMax Code |
| 工具 | 9 个：`ctx_execute`、`ctx_batch`、`ctx_index`、`ctx_search`、`ctx_resume`、`ctx_stats`、`ctx_doctor`、`ctx_upgrade`、`ctx_purge` | 3 个：`execute_and_index`、`search_index`、`fetch_and_index` | 去掉批处理、恢复、统计、诊断、升级、清除 |
| 自动 hook | 有：WebFetch 重定向、大读取前置拦截、部分宿主 PostToolUse 替换 | 无 | 我们不会自动改写其他工具输出 |
| 执行语言 | JavaScript、TypeScript、Python、shell、PowerShell 等 | 仅 JavaScript | 我们不引入多语言运行时 |
| 执行超时 | 默认/最大 600 秒 | 默认 30 秒，硬上限 120 秒 | 我们更保守 |
| 输出处理 | 回复上限 16 KiB；超出回复预算的内容仍可入库并提供检索指针 | 默认捕获 1 MiB，硬上限 8 MiB；超出即截断，只索引前缀 | 我们保留更多原文，但超上限会丢尾部 |
| 沙箱边界 | 不是 OS 隔离；以当前用户身份运行。`file=` 有项目/授权目录 containment；URL 抓取有 SSRF 防护 | 不是 OS 隔离；以当前用户身份运行；无目录 containment、无 SSRF 防护 | 我们的信任边界更弱，只能执行可信脚本 |
| 进程终止 | 终止进程树 | `SIGKILL` 子进程 | Windows 进程树边界未确认 |
| 索引结构 | 每项目 `context.db`；events/sources/chunks/meta、Porter Unicode61 FTS、trigram FTS、词表、line_units | 每项目一个 SQLite；contents + 简单 FTS5 body | 原版索引与检索模型更完整 |
| 分块 | 最大 4 KiB，Markdown 按标题切分 | 整条输出作为一条 FTS 文档 | 我们实现更简单，超大单条文档检索精度可能下降 |
| 检索 | BM25 + RRF、拼写纠正、时间线、session/worktree/project 范围、分页 | 字面短语 + BM25，可按 contentId 过滤 | 我们只保留关键词取片段 |
| 摘要预算 | 通常 5 个命中，摘要 800 B，完整代码块可到 2 KiB | 默认 3 条，snippet 36 tokens，外加 JSON 元数据 | 我们的摘要字节更稳定、可测量 |
| 网页抓取 | `ctx_index` 支持 URL；SSRF 防护、逐跳检查、最多 5 次重定向、禁止 HTTPS 降级 | `fetch_and_index` 显式抓取；轻量正则 HTML 转文本 | 我们更简单，但安全与解析能力较弱 |
| 会话连续性 | `ctx_resume`、journal、压缩状态块、历史召回 | 无 | 我们不做会话管理 |
| 统计与治理 | `ctx_stats`、`ctx_doctor`、`ctx_upgrade`、`ctx_purge` | 无 | 我们不扩范围 |
| 运行依赖 | package.json 无 runtime dependencies，但有 MCP SDK、esbuild、zod、htmlparser2 等 devDependencies；Node ≥24.15.0 | 零第三方 npm 依赖；Node 24，内置 `node:sqlite` | 我们无需构建或安装依赖 |
| 平台 | Claude Code、Codex、Gemini CLI、Qwen Code、Pi、OMP、OpenCode、Copilot CLI、Kiro、VS Code、ZCode | MiniMax Code Plugin V1；本机 Windows 实测 | 我们平台范围更窄 |
| 许可 | Elastic License 2.0，源码可用 | 独立代码；尚未选择仓库许可证 | 无代码继承关系；许可需用户后续决定 |
| 遥测/网络 | README 宣称零遥测；URL 索引与显式网络行为有独立路径 | 无遥测；仅 `fetch_and_index` 主动联网 | 我们网络入口更少 |

## 我们少了什么

1. 自动 hooks：不会在用户不知情时替换工具输出，也不会拦截大文件读取或 WebFetch。
2. 多语言执行与批处理：只执行 JavaScript，没有 `ctx_batch`。
3. 完整检索模型：没有分块、trigram、拼写纠正、RRF、时间线和会话范围。
4. URL 安全：没有私网/链路本地地址阻断、重定向逐跳校验或 HTTPS 降级保护。
5. 会话与运维：没有 resume、stats、doctor、upgrade、purge。
6. 原版 11 个 Agent 的适配与验证矩阵。

## 我们多了什么

1. 标准 MiniMax Code Plugin V1 包：`.minimax-plugin/plugin.json`、MCP 配置、Skill、图标和官方公开校验。
2. 真正零第三方 npm 依赖、无构建步骤，直接由 `node server.mjs` 启动。
3. 显式 `projectRoot` 参数，调用方可以明确分库；默认索引根为 `~/.quiet-output-kit/projects/`。
4. 可复现的三场景基准脚本和机器可读结果，而不是只引用原版榜单。
5. 更保守的默认超时和明确的输出截断标志；不自动拦截其他工具，行为更可预测。

## 基准可比性

原版 README 宣称：在 36 条 ≥10 KB 原始输出的样本中，回复中位数为原始字节的 0.6%，即节省 99.4%。我们的三场景“摘要 + 一次检索”节省为 99.87%、99.60%、99.63%。两者样本、工具路径和字节口径不同，**不能直接宣称谁更优**；只能说明本最小版在这三类负载上同样把上下文压到约 0.1%–0.4%。

## 未确认项

- 原版 11 个 Agent 的端到端兼容性、Windows 进程树终止边界、不同 Node 构建的 FTS5 可用性：未实跑，需要对应 Agent + Node ≥24.15 + 目标 OS 的隔离环境运行官方 doctor/E2E。
- quiet-output-kit 在 MiniMax Code 内安装后的工具发现、Skill 自动触发和真实 Agent 调用：未安装，因此未确认。
- quiet-output-kit 在 macOS/Linux 的行为：未实测。
- 动态网页的正文还原质量：只验证 GitHub 仓库页可抓取并可检索，不保证复杂 SPA。

## 来源

- [README](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/README.md)
- [tools.md](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/docs/tools.md)
- [how-it-works.md](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/docs/how-it-works.md)
- [package.json](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/package.json)
- [LICENSE](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/LICENSE)
- [constants.ts](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/contracts/constants.ts)
- [spawn.ts](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/sandbox/spawn.ts)
- [fetch.ts](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/sandbox/fetch.ts)
- [fts.ts](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/store/fts.ts)
- [dispatch.ts](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/src/core/hooks/dispatch.ts)
- [performance.md](https://raw.githubusercontent.com/mksglu/context-mode/505a9f5d55343e9fd172a3a7fc12c47f5b5ca6ef/docs/performance.md)
