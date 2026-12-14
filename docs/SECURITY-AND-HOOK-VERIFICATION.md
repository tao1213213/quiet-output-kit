# URL 防护、Hook 核实与回归记录（2026-12-14）

## URL 防护实现

- 协议仅允许 HTTP(S)。
- 支持 `allowHosts` 精确主机白名单；`denyHosts` 支持精确主机和以点开头的子域后缀。
- 默认拒绝 localhost、`.local`、`.internal`、云元数据主机名。
- DNS 解析后拒绝回环、RFC1918、链路本地、CGNAT、组播、保留地址、IPv6 ULA/link-local 和 IPv4-mapped 私网。
- 每一跳重定向重新校验协议、主机和解析地址；禁止 HTTPS 降级；最多 5 跳。
- 响应默认 2 MiB、硬上限 10 MiB；超限拒绝，不索引入不完整正文。
- 请求默认 30 秒、硬上限 60 秒。

本机 DNS 对 GitHub 返回 Fake-IP `198.18.0.27`。为保持合法地址行为，未阻断 `198.18/15` 保留网段；其余私网/元数据阻断不变。

## 恶意样例测试

命令：`node quiet-output-kit/security-test.mjs`

真实输出：

```text
PASS blocked: file:///etc/passwd
PASS blocked: ftp://example.com/file
PASS blocked: http://127.0.0.1:8080/
PASS blocked: http://10.0.0.1/
PASS blocked: http://172.16.0.1/
PASS blocked: http://192.168.1.1/
PASS blocked: http://169.254.169.254/latest/meta-data/
PASS blocked: http://100.100.100.200/latest/meta-data/
PASS blocked: http://metadata.google.internal/computeMetadata/v1/
PASS blocked: http://[::1]/
PASS blocked: http://[fd00:ec2::254]/
PASS blocked: https://github.com/  (allowHosts 不含 github.com)
PASS blocked: https://github.com/  (denyHosts 含 github.com)
PASS blocked: https://sub.example.com/  (denyHosts=.example.com)
PASS allowed public address with allowHosts
PASS relative redirect resolution
PASS HTTPS downgrade redirect blocked
PASS blocked: http://127.0.0.1/after-redirect
PASS redirect target revalidated against private address
PASS oversized response rejected
PASS response at exact byte limit accepted
SECURITY TEST OK: protocol, host lists, private/link-local/metadata, redirects, size limit
```

## Hook 核实结论

依据本机随 MiniMax Code 提供的 `C:/开发/Mimiax工作区/数据目录/.minimax/.builtin-skills/plugin-creator/references/local-plugin-hooks.md`：

- 第 152 行：`PostToolUse` 仅支持 `additionalContext`，明确写着 **tool-result replacement is unsupported**。
- 第 244–245 行再次明确：MiniMax-format `PostToolUse` 不能替换工具结果，只能添加模型上下文。
- `PreToolUse` 支持 `updatedInput`、`additionalContext`、`permissionDecision`，可以做前置拒绝/改写，但不能改变已经返回的工具输出。

原版实跑输出使用 Claude 专有字段 `updatedToolOutput`；MiniMax 不接受该字段。因此本轮不实现自动后置替换钩子，Skill 已改为要求 Agent 主动调用。

## 原版自动拦截实跑

| 用例 | 原版真实输出 |
|---|---|
| Codex PreToolUse 小输出 | stdout 0 B，放行 |
| Codex PreToolUse 大文件读取 | stdout 465 B，`permissionDecision: deny`，指向 `ctx_execute` |
| Claude PostToolUse 小输出 | stdout 0 B，放行 |
| Claude PostToolUse 大输出 | stdout 642 B，`updatedToolOutput` 检索指针 |

## 回归

命令：`node quiet-output-kit/test.mjs`

真实结果：

```text
PASS initialize: quiet-output-kit 0.2.0
PASS tools/list: execute_and_index, search_index, fetch_and_index
PASS dependency boundary: server imports node: builtins only
PASS execute_and_index: exit=0 bytes=1740 contentId=c1
PASS search_index: 命中 stderr-selftest-token
PASS timeout: timedOut=true signal=SIGKILL
PASS output cap: truncated=true bytes=1024
PASS fetch_and_index: status=200 bytes=50414 contentId=c4
PASS fetch search: 命中 context-mode
SELFTEST OK: execute -> index -> search, timeout, cap, fetch -> index -> search
```

官方公开校验：

```text
validate-plugin: quiet-output-kit passed the public Plugin V1 checks.
```

## 已安装插件未变

已安装目录 `C:/开发/Mimiax工作区/数据目录/.minimax/plugins/quiet-output-kit` 的 8 个文件逐项与 Git HEAD 基线 blob 对比，全部 `MatchesHEAD=True`。本轮改造只在事项目录副本。
