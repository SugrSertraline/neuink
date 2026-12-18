# 学习生产力方案的外部事实依据

> 核验日期：2026-11-06。只记录官方来源支持的事实和由此提出的设计判断；不代表 Neuink 已实现这些能力。本机 MinerU 的安装版本、服务接口和实际样例尚未核验。本文不是市场全量调查或学习效果实验。

## 1. MinerU：本地输入支持已验证，当前接入能力另行核验

访问时，官方 GitHub 的最新发布为 **4.1.7**。以下输入结论依据该发布标签内的 README，而不是搜索引擎中的旧版本摘要。[官方发布](https://github.com/opendatalab/MinerU/releases/tag/mineru-4.1.7-released)、[4.1.7 README](https://github.com/opendatalab/MinerU/blob/mineru-4.1.7-released/README.md)。

| 输入 | 4.1.7 官方说明 | 对方案的约束 |
|---|---|---|
| PDF、图片 | 支持本地解析，提供 Flash、Basic、Standard、Advanced 四档 | 可规划扫描页、拍照资料和 PDF 进入同一资料流程；质量和运行资源需要样例验证 |
| DOCX、PPTX | 支持本地输入，Office 使用 Flash 原生解析 | 不应再把“必须先转 PDF”当作上游固有限制；原生解析不等于能保真呈现 Word 分页或幻灯片版式 |

上述输入和档位来自 [4.1.7 README 的 Supported Inputs](https://github.com/opendatalab/MinerU/blob/mineru-4.1.7-released/README.md#supported-inputs)。格式支持不等于所有文件都能准确解析，也不能反推旧版服务、官方云 API 或 Neuink 现有 Provider 的能力。

### 接口与输出不能混用

- **版本与协议分别识别。** 4.1 虽继续使用 `/v1` 路径，却是破坏性更新：旧 `/v1/uploads`、`/v1/parse/jobs` 已移除，由 `/v1/tasks` 替代；不能只看路径中的版本号判断兼容。[4.1 迁移说明](https://opendatalab.github.io/MinerU/reference/migration_4_1/)。
- **异步与同步是不同入口。** Tasks 接收 JSON manifest，经上传、状态查询和逐文件下载取结果；同步 `/v1/file_parse` 属于另行启动的 wrapper，接收单文件 multipart，不在主 API Server 或 Router 上。[Tasks API](https://opendatalab.github.io/MinerU/usage/tasks/)、[file-parse API](https://opendatalab.github.io/MinerU/usage/file_parse/)。
- **输出名称不代表相同结构。** `mineru parse --json` 是命令响应，不能直接当作 Middle JSON；`mineru-kit parse` 提供 Markdown、Middle JSON、ZIP。当前 Tasks 的默认 ZIP 包含 Markdown、Middle JSON、Structured Content 和图片；Content List V1/V2 是渲染目标，不意味着每个入口默认返回它们。[输出契约](https://opendatalab.github.io/MinerU/reference/output_files/)。
- **结构版本须随结果保存。** 当前 Middle JSON 用 `schema`、`schema_version` 标识契约，生产者版本在 `metadata.producer.version`；旧 `pdf_info` 等字段不属于新契约。图片引用也须随结果保存。[输出契约](https://opendatalab.github.io/MinerU/reference/output_files/)。

Neuink 的既有消费约定另见 [MinerU 输出与接入约定](ref-mineru-output-files.md)，其中包含 `content_list_v2` / `content_list` 归一化和 `middle.json` 定位补充。**设计可以支持多格式；实施前必须单独验证适配器。** 最小核验包括实际版本、入口及参数、四种输入各一份非个人资料样例、响应/ZIP 结构、页码/幻灯片或段落锚点、图片/表格/公式、失败与重试。不能把安装升级写成兼容性已完成。

## 2. 三条可借鉴的官方学习流程

Google 原 NotebookLM 帮助链接在核验日重定向到 Gemini Notebook 帮助；下表仅引用流程，不以品牌名称作为比较依据。[原帮助入口](https://support.google.com/notebooklm/answer/16164461?hl=en)。

| 流程 | 官方已描述的能力 | 对 Neuink 的设计启示（推论） |
|---|---|---|
| 选择材料 → 回答 → 回到证据 → 保存笔记 | Google 的来源问答允许选择参与回答的材料；点击引用可回到引文上下文，保存回答为笔记时保留可点击引用。Studio 可生成 study guide 等报告。[问答](https://support.google.com/gemininotebook/answer/16179559?hl=en)、[笔记本与报告](https://support.google.com/gemininotebook/answer/16206563?hl=en) | 引用应能重新定位原文，并进入后续笔记与练习；“带引用聊天”本身不足以构成差异 |
| 自主限定范围 → 练习 → 请求帮助 → 重练 | Google 的卡片/测验可设置难度和提示要求；提供 Explain、测验 Hint，以及卡片掌握标记、进度恢复和错卡重练。聊天也有 Learning Guide 风格。[卡片与测验](https://support.google.com/gemininotebook/answer/16958963)、[聊天设置](https://support.google.com/gemininotebook/answer/16179559?hl=en) | 学习者控制帮助程度已有参照；可把“自己尝试、逐级提示、查看依据、确认理解”贯穿阅读和练习，并验证其实际效果 |
| 课堂记录 → 笔记与录音关联 → 回放上下文 | OneNote 的 Windows 桌面流程把录制时的笔记与音视频关联；回放时可定位到当时写下的笔记。[Microsoft 官方说明](https://support.microsoft.com/en-us/onenote/onenote-help-and-learning/record-audio-or-video-notes) | 录音应保留时间锚点及其与笔记的关系；不能只产生一篇脱离现场的摘要。该来源不证明各移动端功能完全一致 |

## 3. 能主张的差异与仍需证明的价值

以下是产品方向，不是已证实的竞品缺口：

- 以同一学习任务串起材料原件、解析片段、个人尝试、AI 提示、引用笔记和复习记录；将多格式支持落实为稳定证据关系，而不只是增加导入按钮。
- 桌面承担多材料对照与整理；手机承担采集、继续阅读和短时回忆；平板再扩展手写、图解与并排批注。跨设备保持同一任务、来源锚点和学习进度，交互按设备能力设计。
- 展示时验证“能否更快找回依据、能否发现错误解释、能否独立完成后续问题”，而非用生成数量代替学习成效。上述官方功能说明只能证明产品提供了功能，不能证明 Neuink 的方案更有效。

不宜宣称引用问答、学习指南、测验、渐进帮助或音频关联笔记是首创。差异应由具体组合、控制方式、可追溯程度和真实任务验证来支撑。
