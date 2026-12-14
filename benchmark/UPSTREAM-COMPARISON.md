# quiet-output-kit 与原版 context-mode 同口径实测

生成时间：2026-12-14T00:06:42.941Z

环境：Node v24.21.0 / win32 / context-mode 2.2.17

rawBytes 为同一脚本直接运行或同一 URL 直接抓取的 UTF-8 字节；summaryBytes 为 MCP content text 字节；retrievalBytes 为一次关键词检索 content text 字节；combinedBytes = summaryBytes + retrievalBytes。

| 场景 | 原始字节 | 移植版摘要 | 移植版检索 | 移植版合计 | 原版摘要 | 原版检索 | 原版合计 | 移植版节省 | 原版节省 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 批量读取 8 个大文件 | 3198336 | 1337 | 2743 | 4080 | 226 | 2642 | 2868 | 99.87% | 99.91% |
| 输出 5000 行的命令 | 482170 | 1154 | 766 | 1920 | 3083 | 876 | 3959 | 99.6% | 99.18% |
| 抓取长网页 | 474426 | 1159 | 644 | 1803 | 209 | 4153 | 4362 | 99.62% | 99.08% |

## 自动拦截实跑

- Codex PreToolUse 小输出：stdout 0 B，放行。
- Codex PreToolUse 大文件读取：stdout 465 B，返回 deny + ctx_execute 指引。
- Claude PostToolUse 小输出：stdout 0 B，放行。
- Claude PostToolUse 大输出：stdout 642 B，返回 updatedToolOutput 检索指针。

## 摘要与检索样例

### 移植版批量读文件摘要

{"contentId":"c1","createdAt":"2026-12-14T00:06:38.358Z","kind":"execute","projectRoot":"C:\\开发\\Mimiax工作区\\数据目录\\.minimax\\bunny\\spaces\\context-mode-移植版-5839eae3-57ca-45c4-a9f1-e10fb98bda17\\artifacts\\0ab4d115-context-mode-移植插件","exitCode":0,"signal":null,"timedOut":false,"truncated":false,"byteCount":3198336,"outputLimitBytes":8388608,"preview":{"text":"=== C:\\开发\\Mimiax工作区\\数据目录\\.minimax\\bunny\\spaces\\context-mode-移植版-5839eae3-57ca-45c4-a9f1-e10fb98bda17\\artifacts\\0ab4d115-context-mode-移植插件\\benchmark\\data\\batch\\inventory-01.log ===\nFILE-01 RECORD-00000000 level=INFO service=inventory processed_sku=100000 quantity=0 warehouse=HF1\nFILE-01 RECORD-00000001 level=INFO service=inventory processed_sku=100001 quantity=1 warehouse=HF1\nFILE-01 RECORD-00000002 level=INFO service=inventory processed_sku=100002 quantity=2 warehouse=HF1\nFILE-01 RECORD-00000003 level=INFO service=inventory processed_sku=100003 quantity=3 warehouse=HF1\nFILE-01 RECORD-00000004 level=INFO service=inventory processed_sku=100004 quantity=4 warehouse=HF1\nFILE-01 RECORD-00000005 level=INFO service=inventory processed_sku=100005 quantity=5 warehouse=HF1\nFILE-01 RECORD-00000006 level=INFO service=inventory processed_sku=100006 quantity=6 warehouse=HF1","truncated":true}}

### 原版批量读文件摘要

Indexed 8 source(s), 784 chunk(s) from C:/开发/Mimiax工作区/数据目录/.minimax/bunny/spaces/context-mode-移植版-5839eae3-57ca-45c4-a9f1-e10fb98bda17/artifacts/0ab4d115-context-mode-移植插件/benchmark/data/batch.

### 移植版检索

{"projectRoot":"C:\\开发\\Mimiax工作区\\数据目录\\.minimax\\bunny\\spaces\\context-mode-移植版-5839eae3-57ca-45c4-a9f1-e10fb98bda17\\artifacts\\0ab4d115-context-mode-移植插件","query":"FILE-06 RECORD-00003210","count":1,"results":[{"contentId":"c1","kind":"execute","source":"const fs=require('node:fs');for(const f of [\"C:\\\\开发\\\\Mimiax工作区\\\\数据目录\\\\.minimax\\\\bunny\\\\spaces\\\\context-mode-移植版-5839eae3-57ca-45c4-a9f1-e10fb98bda17\\\\artifacts\\\\0ab4d115-context-mode-移植插件\\\\benchmark\\\\data\\\\batch\\\\inventory-01.log\",\"C:\\\\开发\\\\Mimiax工作区\\\\数据目录\\\\.minimax\\\\bunny\\\\spaces\\\\context-mode-移植版-5839eae3-57ca-45c4-a9f1-e10fb98bda17\\\\artifacts\\\\0ab4d115-context-mode-移植插件\\\\benchmark\\\\data\\\\batch\\\\inventory-02.log\",\"C:\\\\开发\\\\Mimiax工作区\\\\数据目录\\\\.minimax\\\\bunny\\\\spaces\\\\context-mode-移植版-5839eae3-57ca-45c4-a9f1-e10fb98bda17\\\\artifacts\\\\0ab4d115-context-mode-移植插件\\\\benchmark\\\\data\\\\batch\\\\inventory-03.log\",\"C:\\\\开发\\\\Mimiax工作区\\\\数据目录\\\\.minimax\\\\bunny\\\\spaces\\\\context-mode-移植版-5839eae3-57ca-45c4-a9f1-e10fb98bda17\\\\artifacts\\\\0ab4d115-context-mode-移植插件\\\\benchmark\\\\data\\\\batch\\\\inventory-04.log\",\"C:\\\\开发\\\\Mimiax工作区\\\\数据目录\\\\.minimax\\\\bunny\\\\spaces\\\\context-mode-移植版-5839eae3-57ca-45c4-a9f1-e10fb98bda17\\\\artifacts\\\\0ab4d115-context-mode-移植插件\\\\benchmark\\\\data\\\\batch\\\\inventory-05.log\",\"C:\\\\开发\\\\Mimiax工作区\\\\数据目录\\\\.minimax\\\\bunny\\\\spaces\\\\context-mode-移植版-5839eae3-57ca-45c4-a9f1-e10fb98bda17\\\\artifacts\\\\0ab4d115-context-mode-移植插件\\\\benchmark\\\\data\\\\batch\\\\inventory-06.log\",\"C:\\\\开发\\\\Mimiax工作区\\\\数据目录\\\\.minimax\\\\bunny\\\\spaces\\\\context-mode-移植版-5839eae3-57ca-45c4-a9f1-e10fb98bda17\\\\artifacts\\\\0ab4d115-context-mode-移植插件\\\\benchmark\\\\data\\\\batch\\\\inventory-07.log\",\"C:\\\\开发\\\\Mimiax工作区\\\\数据目录\\\\.minimax\\\\bunny\\\\spaces\\\\context-mode-移植版-5839eae3-57ca-45c4-a9f1-e10fb98bda17\\\\artifacts\\\\0ab4d115-context-mode-移植插件\\\\benchmark\\\\data\\\\batch\\\\inventory-08.log\"]){process.stdout.write('=== '+f+' ===\\n');process.stdout.write(fs.readFileSync(f,'utf8'));}","createdAt":"2026-12-14T00:06:38.358Z","byteCount":3198336,"snippet":" … HF6\nFILE-06 RECORD-00003209 level=INFO service=inventory processed_sku=123209 quantity=8 warehouse=HF6\n[FILE-06 RECORD-00003210] level=INFO service=inventory processed_sku=123210 quantity=9 warehouse=HF6\nFILE-06 RECORD-00003211 level … ","rank":-0.000001}]}

### 原版检索

Query "FILE-06 RECORD-00003210":
benchmark/data/batch/inventory-06.log #78: FILE-06 RECORD-00003210 level=INFO service=inventory processed_sku=123210 quantity=9 warehouse=HF6
FILE-06 RECORD-00003211 level=INFO service=inventory processed_sku=123211 quantity=10 warehouse=HF6
FILE-06 RECORD-00003212 level=INFO service=inventory processed_sku=123212 quantity=11 warehouse=HF6
FILE-06 RECORD-00003213 level=INFO service=inventory processed_sku=123213 quantity=12 warehouse=HF6
FILE-06 RECORD-00003214 level=INFO service=inventory processed_sku=123214 quantity=13 warehouse=HF6
FILE-06 RECORD-00003215 level=INFO service=inventory processed_sku=123215 quantity=14 warehouse=HF6
FILE-06 RECORD-00003216 level=INFO service=inventory processed_sku=123216 quantity=15 warehouse=HF6
FILE-06 RECORD-00003217 level=INFO service=inventory processed_sku=123217 quantity=16 warehouse=HF6
benchmark/data/batch/inventory-08.log #78: FILE-08 RECORD-00003210 level=INFO service=inventory processed_sku=131210 quantity=9 warehouse=HF8
FILE-08 RECORD-00003211 level=INFO service=inventory processed_sku=131211 quantity=10 warehouse=HF8
FILE-08 RECORD-00003212 level=INFO service=inventory processed_sku=131212 quantity=11 warehouse=HF8
FILE-08 RECORD-00003213 level=INFO service=inventory processed_sku=131213 quantity=12 warehouse=HF8
FILE-08 RECORD-00003214 level=INFO service=inventory processed_sku=131214 quantity=13 warehouse=HF8
FILE-08 RECORD-00003215 level=INFO service=inventory processed_sku=131215 quantity=14 warehouse=HF8
FILE-08 RECORD-00003216 level=INFO service=inventory processed_sku=131216 quantity=15 warehouse=HF8
FILE-08 RECORD-00003217 level=INFO service=inventory processed_sku=131217 quantity=16 warehouse=HF8
benchmark/data/batch/inventory-07.log #78: FILE-07 RECORD-00003210 level=INFO service=inventory processed_sku=127210 quantity=9 warehouse=HF7
FILE-07 RECORD-00003211 level=INFO service=inventory processed_sku=127211 quantity=10 warehouse=HF7
FILE-07 RECORD-00003212 level=INFO service=inventory processed_sku=127212 quantity=11 warehouse=HF7
FILE-07 RECORD-00003213 level=INFO service=inventory processed_sku=127213 quantity=12 warehouse=HF7
FILE-07 RECORD-00003214 level=INFO service=inventory processed_sku=127214 quantity=13 warehouse=HF7
FILE-07 RECORD-00003215 level=INFO service=inventory processed_sku=127215 quantity=14 warehouse=HF7
FILE-07 RECORD-00003216 level=INFO service=inventory processed_sku=127216 quantity=15 warehouse=HF7
FILE-07 RECORD-00003217 level=INFO service=inventory processed_sku=127217 quantity=16 warehouse=HF7
More: ctx_search({queries:["FILE-06 RECORD-00003210"], scope:"worktree", offset:3})
