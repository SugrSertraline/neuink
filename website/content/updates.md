**2026 年 12 月 22 日 · Windows x64**　`0.1.5-beta.1`

[下载便携版 ZIP，约 725.0 MB](https://cdn.sugrsertraline.top/neuink/releases/current/Neuink-windows-x64-portable.zip) · [校验文件](https://cdn.sugrsertraline.top/neuink/releases/current/SHA256SUMS.txt) · [应用源码 fe68df8](https://github.com/SugrSertraline/neuink/commit/fe68df8a27a26d452fd0f63089935790488f18bd)

升级前请退出 NeuInk，备份并保留整个 `data` 目录。替换程序与资源时，跳过新包中的 `data`，避免覆盖原有资料。首次使用请查看[解压与启动说明](start.md)。

## 本次优化

- **大资料库**　条目表优先渲染当前可见的行，减少滚动长列表时需要处理的内容。
- **PDF 搜索**　按页统计匹配结果，减少在长文档中定位命中项时的重复计算。
- **超长页面**　限制单边位图尺寸，降低高倍缩放时的内存占用。极长页面放大后，局部清晰度可能受限。

本包内置 BGE-M3 文本检索模型。如果之前使用 E5 建立语义索引，切换到 BGE-M3 后请到“设置 → 检索与索引”重建文本索引。已使用相同模型的用户无需为本次更新重复构建。

## 阅读时可以这样试

| 想做的事 | 从这里开始 |
| --- | --- |
| 逐句看译文 | 在已有逐句译文的 [PDF](pdf.md) 上移动鼠标，沿下划线核对当前句的译文。 |
| 对照几段原文 | 在“侧卡精读”中单击不同段落，同时展开多张侧卡，拖动卡片调整位置。 |
| 阅读双栏论文 | 切换到[重排阅读](reflow.md)，在对应段落下记笔记、加批注。 |
| 比较实验结果 | 在含有可识别数值的表格上点击“可视化”，按数据选择分组对比、条形图或散点图。基础图表无需配置 AI。 |
| 比较同篇配图 | 打开大图后点“选择配图”，并排查看或叠加对照。 |

## 旧版研究资料

此测试版移除了论文卡片和研究构思入口，也不提供卡片篮。升级不会删除已保存的研究资料和来源记录。需要继续编辑这些内容的用户，建议先备份资料并保留原版本。PDF 侧卡、片段笔记和批注仍可使用。

## 核对下载文件

本次构建编号为 `20261222.204208`，压缩包共 725,014,512 字节。程序未签名。请核对下载来源，在下载目录打开 PowerShell，运行以下命令，将结果与下方 SHA-256 对照。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\Neuink-windows-x64-portable.zip
```

`ff8cf0d0f72fe71e85db70133a8843ee50115ca4f399837738302c063377ce26`

[本版固定下载](https://cdn.sugrsertraline.top/neuink/releases/v0.1.5-beta.1/Neuink-windows-x64-portable.zip) · [本版构建信息](https://cdn.sugrsertraline.top/neuink/releases/v0.1.5-beta.1/build-info.json) · [最新文件清单](https://cdn.sugrsertraline.top/neuink/releases/latest.json) · [GitHub 历史版本](https://github.com/SugrSertraline/neuink/releases)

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

云端同步默认关闭，提供[配套后端源码与部署说明](https://github.com/SugrSertraline/neuink/blob/beta/deploy/server/README.md)。可以自行部署、验证连接并登录后确认开启，也可完全不用。同步范围、云端内容和问题处理见[同步指南](sync.md)。

账户和本机存储放在同一设置页；服务器连接成功后保留配置，可在“更改”弹窗编辑。来源读取、下载、解析和同步任务集中在右下角，按任务查看状态与处理入口。

## Windows 便携版

当前支持 **Windows 10 / Windows 11 x64**，不再提供或维护 macOS 版本。完整解压后运行 Neuink.exe；更新前退出并备份 data，保留自己的资料目录。

- [推荐上手路线](start.md)
- [完整窗口功能图集](screenshots.md)
- [Windows 便携版下载](https://cdn.sugrsertraline.top/neuink/releases/current/Neuink-windows-x64-portable.zip)
- [GitHub 历史版本](https://github.com/SugrSertraline/neuink/releases)
- [数据保留与备份](data.md)
