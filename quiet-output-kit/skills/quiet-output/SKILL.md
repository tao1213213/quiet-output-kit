---
name: quiet-output
description: 当命令、批量文件读取或网页抓取可能产生大量输出时，使用静默输出工具箱在本机执行并索引，只把摘要和检索片段带回对话。
---

# 静默输出工具箱

## 何时使用

预计输出会很长的本地命令、批量读文件、构建/测试日志、网页正文抓取，优先使用本插件的 MCP 工具。不要先把完整输出读进对话再自行压缩。

- `execute_and_index`：执行可信 JavaScript，把 stdout/stderr 合并索引进本机 SQLite，只返回退出码、字节数、预览和内容编号。
- `search_index`：按关键词检索当前项目已索引内容，返回少量相关片段。
- `fetch_and_index`：显式抓取 HTTP(S) 网页正文，转为文本后索引，只返回摘要。

## 执行流程

1. 确认任务需要执行脚本或抓取网页；涉及不可信脚本、密钥、生产数据或破坏性操作时，先取得用户授权。
2. 调用 `execute_and_index` 时传入当前工作区绝对路径作为 `projectRoot`，保证按项目分库。脚本必须是 JavaScript；工具使用 `node -e` 在子进程执行，不经过 shell。
3. 根据返回的 `contentId`、`exitCode`、`timedOut`、`truncated` 判断结果。若 `timedOut` 或 `truncated` 为 true，不要声称获得完整结果。
4. 需要细节时调用 `search_index`，传入同一个 `projectRoot`、具体关键词和较小的 `limit`。优先使用报错码、文件名、异常短语，避免只传过于宽泛的词。
5. 网页抓取只使用 `fetch_and_index`；抓取后同样用 `search_index` 取回相关正文。抓取工具是唯一会主动联网的路径。

## 工具参数要点

- `execute_and_index`：`script` 必填；`projectRoot`、`cwd`、`timeoutMs`、`maxOutputBytes` 可选。超时与输出均有硬上限。
- `search_index`：`query`、`projectRoot` 必填；`limit` 建议 1–5；可用 `contentId` 缩小范围。
- `fetch_and_index`：`url`、`projectRoot` 必填；只接受 HTTP(S)，正文有字节上限。

## 边界

- 索引位于用户目录下 `.quiet-output-kit/projects/`，每个项目一个 SQLite 文件；文件内容是明文，不要索引密钥或不必要的敏感数据。
- 本插件不是沙箱。执行工具继承当前用户权限，脚本仍可能读写文件或联网；只执行可信脚本。
- 不自动改写其他工具输出，不提供 Gateway、托管服务、统计面板或多语言运行时。
