# quiet-output-kit 真实负载基准

生成时间：2026-12-13T13:22:02.189Z

环境：Node v24.21.0 / win32

rawBytes 为不经插件直接运行/抓取的 UTF-8 字节数；summaryBytes 为 MCP tools/call 返回 content[0].text 的 UTF-8 字节数；retrievalBytes 为一次 search_index 返回 content[0].text 的 UTF-8 字节数；combinedBytes = summaryBytes + retrievalBytes。

| 场景 | 原始输出字节 | 摘要字节 | 检索片段字节 | 摘要+检索字节 | 仅摘要节省 | 摘要+检索节省 |
|---|---:|---:|---:|---:|---:|---:|
| 批量读取 8 个大文件 | 3198288 | 1330 | 2681 | 4011 | 99.96% | 99.87% |
| 运行输出 5000 行的命令 | 482170 | 1154 | 761 | 1915 | 99.76% | 99.6% |
| 抓取长网页 | 474423 | 1089 | 644 | 1733 | 99.77% | 99.63% |

## 场景明细

- 批量读文件：8 个文件，每个 4000 行；检索 FILE-06 RECORD-00003210；MCP 执行+检索耗时 237 ms。
- 多行命令：5000 行；检索 step=4321；MCP 执行+检索耗时 124 ms。
- 长网页：https://github.com/mksglu/context-mode；HTTP 200；检索 Context Mode；抓取+检索耗时 5147 ms。

复现：在工作区根目录运行 node benchmark/run.mjs。测试数据写入 benchmark/data/，索引写入 benchmark/index/。
