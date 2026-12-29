**2026 年 12 月 17 日 · Windows x64 预览版 0.1.5-alpha.1**

[下载便携版 ZIP，约 725.1 MB](https://cdn.sugrsertraline.top/neuink/releases/current/Neuink-windows-x64-portable.zip) · [校验文件](https://cdn.sugrsertraline.top/neuink/releases/current/SHA256SUMS.txt) · [应用源码 5e3585f](https://github.com/SugrSertraline/neuink/commit/5e3585f5819d4f9337bdf2d4e9242fb0fba7dbed)

升级前请退出应用，备份并保留自己的 `data` 目录。请勿用新包中的空资料目录覆盖旧资料。安装步骤见[第一次使用](start.md)。

## 这次可以试什么

| 想做的事 | 从这里开始 |
| --- | --- |
| 读懂一句话 | 在[重排阅读](reflow.md)中悬停同一正文段落 3 秒，突出当前段落。移开或滚动即恢复。聚焦精简段落后按住 O 可临时看原文。 |
| 留下研究问题 | 选中文字，点击同一行的“加入构思”。选中目标构思，再按灵感、研究背景、研究问题或方法步骤保存，保留原文出处。 |
| 对照两张图 | 在 [PDF](pdf.md) 或重排中打开大图，滚轮围绕画布中心缩放。开启辅助线后按 F 固定。点“选择配图”就能并排或叠加本篇的其他配图，也能直接回到原文。 |
| 回顾读过的论文 | 在[每日看板](workspace.md)放大论文词云，选择 1、7 或 30 天，点击高频词查找读过的论文。关系图可缩放查看不同层次的标签。 |
| 记录和核对资料 | 把图片拖进[文档笔记](notes.md)。在[条目信息](library.md)查看刊会评级，CCF 依据正式目录，JCR 查询需要 Clarivate Journals API 授权。 |
| 切换翻译和解析来源 | 点服务名称展开或收起配置。[翻译](translation.md)单列小牛翻译（东北大学）。[PDF 解析](import.md)可选 MinerU 官方服务、NeuInk 账号、OXR 或 SoMark。 |
| 给不同任务选模型 | 到[模型与助手](settings.md)设置全局默认、简单和复杂任务模型，个别任务可单独指定。对话中临时换模型不改变全局默认。 |

## 入口调整

本次预览移除了试用中的“研读”菜单、章节速览、图表巡览、工作台布局预设和选区“AI 研读”。段落聚光改为自动触发。图表对照收进大图窗口。原有提问、解释、分屏、研究卡片和来源记录继续保留。

## 核对下载文件

七牛云本次构建为 `20261217.002925`，压缩包共 725,103,251 字节。打开 PowerShell，在下载目录运行下面的命令，将结果与下方 SHA-256 对照。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\Neuink-windows-x64-portable.zip
```

`3d25f85bd6248f12bbc9cbd496020f97004423631185f692c6742c9ab5c107a0`

[构建信息](https://cdn.sugrsertraline.top/neuink/releases/current/build-info.json) · [最新文件清单](https://cdn.sugrsertraline.top/neuink/releases/latest.json) · [GitHub 历史版本](https://github.com/SugrSertraline/neuink/releases)

以下介绍其他常用功能。部分截图保留较早版本布局，设置入口以本版文字说明为准。

## 从翻译开始阅读

推荐先配置小牛翻译，也可选择 DeepL、Azure、Qwen-MT 或自己配置的大模型。单词、选区、片段、逐句和整篇可统一来源，也可分别选择。

原始 PDF 保留版式，支持原文与译文分屏；重排可在整段双语、逐句对照和纯中文之间切换。全文翻译任务支持暂停、继续与失败重试，已有译文保留。

![原文与译文 PDF 分屏阅读](../public/screenshots/current-translation-parallel.png)

查看[翻译与双语阅读](translation.md)。

## 推荐 MinerU 客户端与已有 Zotero 资料

推荐路线是 **MinerU 客户端解析 PDF → Neuink 读取结果目录并明确导入本地 → 配置小牛翻译 → 阅读与笔记**。已有 MinerU 目录、ZIP 或 RAR 可直接沿用，不必重复请求解析。

Zotero 接入本机资料，来源缓存保持来源身份；只有明确导入才生成独立本地副本。来源笔记可导入、比较差异，并在支持的条件下明确确认写回。

在线解析来源在“设置 → PDF 解析”选择。已有本地结果可从“导入与来源”直接导入，无需再次解析。

查看 [MinerU](import.md)与 [Zotero](zotero.md)。

## 用属性和文件夹整理资料

- **统一属性定义**：独立属性管理页决定整个资料库使用的字段，条目详情与表格编辑每篇论文的值。
- **多种字段类型**：文本、数字、日期、单选、多选和是否。日期可精确到年、月或日，选项可逐项增删和排序。
- **发表信息与评价字段**：期刊/会议、年份、DOI、作者、JCR、CCF 等可直接填写，评价等级由用户自行核对。
- **表格快速编辑**：点击属性值修改，选项变更直接保存，也可留空。
- **查找空白属性**：arXiv、Crossref 结果经选择后填充支持的空白字段；Sciverse、Zotero 已知字段映射到中文，冲突内容保留。

纯表格、纯标签文件夹、标签与表格三种视图可以切换。表头对话框提供排序、列设置，列宽可拖动；操作按钮随宽度逐项收进“更多”。查看[条目、标签与属性](library.md)。

## 多种阅读与笔记，配合 TextFold

PDF 原文、重排、图表悬停、多标签与左右分屏可以配合使用。批注、片段笔记、文档笔记与标签综合笔记各自保留用途，来源链接连接记录与原文。

TextFold 阅读详略提供原文、精简、要点、结论和主题，支持整篇切换和单段调整。生成时处理对应的中英结果；已保存结果可以继续使用，失败段落可单独重试，原因在任务区查看。

![TextFold 单段精简及中英结果](../public/screenshots/current-textfold.png)

查看[重排与 TextFold](reflow.md)、[笔记](notes.md)和[来源链接](sources.md)。

## 大模型自选，也能接入本地 Codex

模型与服务商由你选择，支持兼容接口及不同任务分工。本机已有并登录的 Codex、Claude Code 和 OpenCode 可通过本地 Agent 接入，在 Neuink 内结合论文、笔记与引用使用。

![本地 Codex 会话、来源引用与 PDF 阅读](../public/screenshots/current-local-codex.png)

助手回答保留来源入口；需要改笔记或资料时先查看提案，再决定是否应用。查看[助手使用](assistant.md)与[模型设置](settings.md)。

## 本地优先，云端按需部署

基础阅读、整理与笔记无需登录，数据默认保存在便携程序旁的 data。解析、翻译和 AI 按需配置，材料交给所选服务处理。

云端同步默认关闭，提供[配套后端源码与部署说明](https://github.com/SugrSertraline/neuink/blob/alpha/deploy/server/README.md)。可以自行部署、验证连接并登录后确认开启，也可完全不用。同步范围、云端内容和问题处理见[同步指南](sync.md)。

账户和本机存储放在同一设置页；服务器连接成功后保留配置，可在“更改”弹窗编辑。来源读取、下载、解析和同步任务集中在右下角，按任务查看状态与处理入口。

## Windows 便携版

当前支持 **Windows 10 / Windows 11 x64**，不再提供或维护 macOS 版本。完整解压后运行 Neuink.exe；更新前退出并备份 data，保留自己的资料目录。

- [推荐上手路线](start.md)
- [完整窗口功能图集](screenshots.md)
- [Windows 便携版下载](https://cdn.sugrsertraline.top/neuink/releases/current/Neuink-windows-x64-portable.zip)
- [GitHub 历史版本](https://github.com/SugrSertraline/neuink/releases)
- [数据保留与备份](data.md)
