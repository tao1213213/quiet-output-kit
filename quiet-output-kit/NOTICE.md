# 独立实现与来源说明

quiet-output-kit 是受 context-mode（https://github.com/mksglu/context-mode）核心思路启发的独立重写：将工具输出留在本地、索引进 SQLite、只向模型返回摘要与检索片段。

本包没有复制、翻译或继承 context-mode 源码，与其原项目无代码继承关系。插件名不使用 context-mode，以避免混淆。context-mode 原项目采用 ELv2 许可；本包代码不依赖该许可下的源代码。

官方 MiniMax Code Plugin V1 规范与公开校验器仅用于格式兼容与校验，不属于 context-mode 源码。
