# quiet-output-kit

受 [context-mode](https://github.com/mksglu/context-mode) 核心思路启发的 MiniMax Code 插件独立实现：工具输出不进对话，完整内容进入本机 SQLite FTS5 索引，对话只保留摘要与按需检索片段。

> 本项目没有复制、翻译或继承 context-mode 源码，与其原项目无代码继承关系。原项目采用 ELv2；本仓库不使用 context-mode 作为插件名。详见 [NOTICE.md](NOTICE.md)。
>
> 本仓库采用 [MIT License](LICENSE)，版权人 tao1213213，年份 2026。

## 目录

- `quiet-output-kit/`：MiniMax Code Plugin V1 包，含 MCP 服务、Skill、自测与安装说明。
- `benchmark/run.mjs`：三场景真实负载基准脚本。
- `benchmark/REPORT.md`、`benchmark/results.json`：实测结果。
- `docs/COMPARISON.md`：与原版 context-mode 的只读对比。

## 基准摘要

| 场景 | 原始字节 | 摘要+检索字节 | 节省 |
|---|---:|---:|---:|
| 批量读取 8 个大文件 | 3,198,288 | 4,011 | 99.87% |
| 输出 5000 行的命令 | 482,170 | 1,915 | 99.60% |
| 抓取长网页 | 474,423 | 1,733 | 99.63% |

复现：`node benchmark/run.mjs`。测试数据与索引写入 `benchmark/data/` 和 `benchmark/index/`，已加入 `.gitignore`。

## 验证

- `node quiet-output-kit/test.mjs`：真实 stdio MCP 自测。
- MiniMax Code 官方公开 Plugin V1 校验器：通过。
- 零第三方 npm 依赖；仅使用 Node.js 内置模块。
- 未安装、未启用，未修改 MiniMax Code 现有配置。

## 同步状态

同步目标为 `tao1213213/quiet-output-kit`（public）；不创建 PR，不修改其他仓库。
