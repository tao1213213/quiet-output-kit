# 原版 context-mode 隔离安装、改动与回滚记录

日期：2026-12-14

## 安装方式

- 版本：`context-mode@2.2.17`，来自 npm mirror。
- 安装目录：事项目录 `.upstream/context-mode/`。
- 命令：`npm install --prefix .upstream/context-mode context-mode@2.2.17 --ignore-scripts --no-audit --no-fund`。
- 未执行全局 `npm i -g context-mode`。
- 未执行 `context-mode setup`、`upgrade` 或任何 Agent 插件安装命令。

## 配置影响

原版官方安装文档说明：全局安装会提供 `context-mode` 命令；`setup` 会修改 Agent 的 MCP、hooks、skills 配置，并在 `~/.context-mode/backups` 留备份。

本轮全部避开：

- 未改 `~/.codex/config.toml`、`~/.codex/hooks.json`。
- 未改 Claude、Gemini、Qwen、MiniMax Code 的 Agent 配置。
- 未改 MiniMax Code 的 `config.yaml`、`mcp.json` 或 `hooks.json`。
- 未改已安装的 `quiet-output-kit` 插件文件。

## 隔离环境

原版 MCP/Hook 实跑时设置：

- `HOME` / `USERPROFILE`：`.upstream/runtime/compare-home/`
- `CONTEXT_MODE_DATA_DIR`：`.upstream/runtime/compare-data/`
- `CODEX_HOME`：上述隔离 HOME 下的 `codex/`

所有索引、journal、备份候选均留在事项目录。

## 本轮新增/修改文件

- `.upstream/`：原版 npm 包、探针与隔离运行数据；已加入 `.gitignore`，不会进入提交。
- `.test-data/`：移植版索引与对比运行数据；已加入 `.gitignore`。
- `benchmark/data/batch/`：8 个同口径测试文件；已加入 `.gitignore`。
- `benchmark/upstream-compare.mjs`、`benchmark/upstream-compare.json`、`benchmark/UPSTREAM-COMPARISON.md`：对比脚本与结果。
- `quiet-output-kit/server.mjs`、`quiet-output-kit/security-test.mjs`、`quiet-output-kit/test.mjs`、Skill、manifest：防护与回归改造。
- `docs/UPSTREAM-GAPS-2026-12-14.md`：全量差距清单。

## 回滚办法

由于本轮未运行 `setup`，没有 Agent 配置需要恢复。若用户后续要求清理：

1. 停止仍在运行的原版 MCP/Hook 探针进程（本轮脚本均在 finally 中结束子进程）。
2. 经用户逐项确认后，删除事项目录下的 `.upstream/` 与 `.test-data/`。
3. 若只回滚代码改造，使用 Git 恢复 `quiet-output-kit/` 与 `benchmark/` 中本轮文件；不要覆盖已安装插件，除非用户另行明确同意。

注意：原版包采用 ELv2，`.upstream/` 已被 `.gitignore` 排除，不得提交到 MIT 仓库。
