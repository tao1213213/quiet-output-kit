# 静默输出工具箱（quiet-output-kit）

把大命令输出和网页正文留在本机：脚本在子进程中执行，输出写入按项目划分的 SQLite FTS5 索引，对话只收到摘要；需要细节时再按关键词取片段。

> **独立实现声明**：本项目受 [context-mode](https://github.com/mksglu/context-mode) 的核心思路启发，但未复制、翻译或继承其源码，与原项目无代码继承关系。原项目采用 ELv2 许可；本包使用独立代码，并避免使用 context-mode 作为插件名。

## 能力

| 工具 | 作用 | 联网 |
|---|---|---|
| `execute_and_index` | 执行 JavaScript，索引 stdout/stderr，返回摘要 | 服务本身不联网；脚本拥有当前用户权限 |
| `search_index` | 在当前项目的 FTS5 索引中检索片段 | 否 |
| `fetch_and_index` | 抓取 HTTP(S) 正文、转文本、索引并返回摘要 | 是，仅显式调用时 |
| `index_path` | 只读索引项目内文件或递归目录，跳过二进制/符号链接/超预算内容 | 否 |
| `batch_execute` | 多 JavaScript 片段顺序执行，共用总超时/总预算，合并索引后多关键词检索 | 服务本身不联网；脚本拥有当前用户权限 |

零第三方 npm 依赖，只使用 Node.js 内置模块：`node:child_process`、`node:sqlite`、`node:fs`、`node:http` 等。要求 Node.js 24（本机验证 v24.21.0）。

## 数据位置

默认索引根目录：`~/.quiet-output-kit/projects/`。每个 `projectRoot` 解析为绝对路径后取 SHA-256 前 16 位，对应一个 SQLite 文件。测试可用环境变量 `QUIET_OUTPUT_HOME` 改到其他目录。

SQLite 保存内容编号、类型、来源、时间、字节数和正文；FTS5 保存全文索引。内容为明文，无遥测、无自动清理、无云端上传。

## 自测

在插件目录运行：

```powershell
node test.mjs
node features-test.mjs
node security-test.mjs
```

自测通过真实 stdio MCP 握手调用三个工具，覆盖执行→索引→检索、超时、输出截断和本地 HTTP 抓取→索引→检索。测试数据写入当前工作区父目录的 `.test-data/`，不会写入 MiniMax Code 配置。

## 安装（由用户决定，本次未安装）

1. 先确认 Node.js 24 已在 PATH 中：`node --version`。
2. 在 MiniMax Code 中运行 `mcode plugin marketplace list`，确认当前 profile 的本地插件目录；不要凭默认数据目录猜测。
3. 将整个 `quiet-output-kit` 文件夹复制到该本地插件目录下，保留隐藏目录 `.minimax-plugin`。
4. 执行 `mcode plugin enable quiet-output-kit@local --json`，随后刷新插件页或新建任务。
5. 在对话中说明“大输出请用静默输出工具箱”，Agent 会按配套 Skill 选择工具。

桌面端如提供“本地插件/导入插件”入口，也可直接选择整个 `quiet-output-kit` 目录；入口名称以当前客户端为准。

## 卸载

1. 执行 `mcode plugin disable quiet-output-kit@local --json`。
2. 执行 `mcode plugin remove quiet-output-kit@local --json`，或在上一步确认的本地插件目录中移除 `quiet-output-kit` 文件夹。
3. 如需清除索引，另行确认后删除用户目录下的 `.quiet-output-kit/projects/`；卸载插件不会自动删除这些数据。

## 已知上限

- 执行工具不是安全沙箱：脚本继承用户权限，可访问文件系统并自行联网；只执行可信脚本。
- 执行默认超时 30 秒、输出上限 1 MiB；硬上限分别为 120 秒和 8 MiB。截断后只索引已收到的前缀，不保证完整。
- 网页抓取默认上限 2 MiB，硬上限 10 MiB；超限拒绝而非截断入库。默认拒绝回环、私网、链路本地和云元数据地址，重定向会重新校验；只做轻量 HTML 转文本，不执行 JavaScript，不保证还原复杂页面排版。
- MiniMax Code 的 PostToolUse 只能追加 `additionalContext`，不能替换工具结果；本插件因此需要 Agent 按 Skill 主动调用，达不到原版 context-mode 的自动后置拦截效果。
- `index_path` 只读且默认不跟随符号链接；跳过 `.git`、`node_modules`、二进制和无效 UTF-8。不支持 `.gitignore` 规则、Markdown 分块或 HTML raw 双存。
- `batch_execute` 只支持 JavaScript，按顺序执行；不支持原版 shell/Python 多语言、后台任务或 500MB 摄入预算。
- FTS5 查询按字面短语处理；不支持同义词、向量检索或跨项目联合检索。
- 官方公开校验器只证明 Plugin V1 格式通过；不等于 Marketplace 审核、上架或当前客户端已安装。
