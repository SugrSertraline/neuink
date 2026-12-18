import { TASKS } from '@/shared/lib/modelRouting';

// Temporary tester-facing surface. Existing runtime configuration stays intact.
export const ADVANCED_ASSISTANT_SETTINGS_VISIBLE = false;
const ALL_SETTINGS_CATEGORIES = [
  { group: '通用', id: 'appearance', title: '外观与界面', tabs: ['appearance'] },
  { group: '通用', id: 'reader', title: '阅读与批注', tabs: ['reader'] },
  { group: '文献处理', id: 'imports', title: '导入与来源', tabs: ['imports'] },
  { group: '文献处理', id: 'parser', title: 'PDF 解析', tabs: ['parser'] },
  { group: '文献处理', id: 'translation', title: '翻译', tabs: ['translation'] },
  { group: '智能功能', id: 'models', title: '模型与助手', tabs: ['models', 'main-agent', 'subagents'] },
  { group: '智能功能', id: 'agents', title: 'Agent 与权限', tabs: ['agents'] },
  { group: '智能功能', id: 'index', title: '检索与索引', tabs: ['index', 'index-text', 'index-visual', 'index-rerank'] },
  { group: '智能功能', id: 'external-tools', title: '搜索与研究', tabs: ['external-tools'] },
  { group: '数据管理', id: 'account', title: '账户与同步', tabs: ['account', 'data'] },
  { group: '数据管理', id: 'storage', title: '存储与恢复', tabs: ['storage'] },
] as const;

export type SettingsTab = typeof ALL_SETTINGS_CATEGORIES[number]['tabs'][number];
export function visibleSettingsTab(tab: SettingsTab): SettingsTab {
  if (tab === 'data') return 'account';
  if (ADVANCED_ASSISTANT_SETTINGS_VISIBLE) return tab;
  if (tab === 'main-agent' || tab === 'subagents') return 'models';
  return tab;
}
export const SETTINGS_CATEGORIES = ALL_SETTINGS_CATEGORIES.map(category => ({
  ...category, tabs: category.tabs.filter(tab => visibleSettingsTab(tab) === tab) as SettingsTab[],
}));
export type SettingsNavigationTarget = { id: string; nonce: number };
export type SettingDefinition = {
  id: string;
  tab: SettingsTab;
  title: string;
  description: string;
  keywords: string;
};

// Metadata only: never index user values, credentials, paths or document content.
const ALL_SETTINGS_CATALOG: SettingDefinition[] = [
  ...Object.entries(TASKS).filter(([key]) => key !== 'chat').map(([key, [title]]) => ({
    id: 'models-task-' + key, tab: 'models' as const, title: title + '模型',
    description: '指定任务模型或跟随分类。', keywords: '任务模型 ' + (key === 'attributes' ? '推荐属性' : '')
  })),
  { id: 'data-cloud-sync', tab: 'account', title: '云端同步与问题处理', description: '查看同步失败、依赖未就绪及版本冲突，重试同步。', keywords: '同步 失败 未就绪 冲突 配额 同步维护 清理云端旧版本' },
  { id: 'data-cloud-account', tab: 'account', title: '个人账户', description: '连接服务器、登录账户，管理个人资料和登录设备。', keywords: '同步 账号 登录 服务器 云端 设备 局域网 密码 头像 昵称 空间' },
  { id: 'parser-zotero', tab: 'imports', title: 'Zotero 本地资料', description: '设置 Zotero 目录，读取论文列表并选择导入。', keywords: 'zotero 文献 论文 导入 数据目录 文件夹 附件' },
  { id: 'tools-local-agent', tab: 'agents', title: '本地 Agent', description: '检测本地 Agent，管理已记住的操作授权。', keywords: 'claudecode Claude Code Codex OpenCode 本地 agent 智能体 工具 检测 权限 授权 以后都允许 撤销 恢复询问' },
  { id: 'appearance-style', tab: 'appearance', title: '界面风格', description: '标准、拟物和玻璃。', keywords: '主题 theme 外观 皮肤 材质' },
  { id: 'appearance-color', tab: 'appearance', title: '强调色', description: '选中、焦点与主要操作使用的颜色预设。', keywords: '主题 颜色 配色 蓝色 绿色 紫色' },
  { id: 'appearance-scale', tab: 'appearance', title: '界面缩放', description: '调整标题栏、侧栏、阅读区和弹窗的大小。', keywords: '字体太小 字体大小 放大 缩小 DPI 比例' },
  { id: 'appearance-transparency', tab: 'appearance', title: '降低透明度', description: '切换玻璃通透效果与实色显示。', keywords: '主题 玻璃 模糊 透明 辅助 实色 折射 通透' },
  { id: 'reader-mode', tab: 'reader', title: 'PDF 阅读预设', description: '分别配置悬停速读、侧卡精读和专注阅读。', keywords: '悬停速读 侧卡精读 左右卡片 单击 专注阅读 默认阅读方式 阅读模式' },
  { id: 'reader-auto-fold', tab: 'reader', title: '自动生成阅读详略', description: '打开重排版时自动生成尚未处理的阅读详略。', keywords: '文本折叠 阅读详略 重排 自动 生成 助手模型' },
  { id: 'reader-open-pdf', tab: 'reader', title: '打开条目时直接阅读', description: '打开 PDF 原文，关闭后先显示概览。', keywords: '默认打开PDF 默认打开 PDF 打开条目 直接阅读 阅读方式 概览 详情' },
  { id: 'reader-preview', tab: 'reader', title: 'PDF 悬停预览', description: '悬停时查看对应片段。', keywords: '阅读 鼠标 预览 浮层 卡片' },
  { id: 'reader-sentence-hover', tab: 'reader', title: 'PDF 悬停显示粒度', description: '在片段预览内容中分别选择原文和译文的整段或逐句显示。', keywords: '阅读 句子 逐句 hover 翻译 联动' },
  { id: 'reader-reflow-preview', tab: 'reader', title: '重排悬停预览', description: '重排视图悬停时查看对应片段。', keywords: '阅读 reflow 鼠标 预览' },
  { id: 'reader-inline-annotation-hover', tab: 'reader', title: '行内批注', description: '悬停 PDF 选区批注时查看该处原文和批注。', keywords: '划词 高亮 选中文字 悬停 批注' },
  { id: 'reader-paper-reference-hover', tab: 'reader', title: '文内引用悬停', description: '悬停参考文献、图表引用时预览目标；点击定位仍可使用。', keywords: '参考文献 图表 引用 图片 表格 hover 预览' },
  { id: 'reader-preview-content', tab: 'reader', title: '预览显示内容', description: '当前 PDF 方案的原文、译文、片段笔记和批注。重排预览在重排工具栏中单独配置。', keywords: '悬停 片段笔记 区域 内容' },
  { id: 'reader-regions', tab: 'reader', title: '默认显示 PDF 分段框', description: '控制 PDF 上分段区域框的默认显示。', keywords: '默认显示区域 框线 阅读 高亮' },
  { id: 'reader-open-note', tab: 'reader', title: '单击打开侧卡', description: '按 PDF 阅读方案设置。关闭后可用 Alt + 单击打开。', keywords: '打开片段笔记 左键 手势 点击 笔记 侧卡 Alt' },
  { id: 'reader-close-overlay', tab: 'reader', title: '关闭侧卡', description: '点击空白处或再次点击当前片段关闭。', keywords: '空白处关闭片段浮层 再次点击片段关闭 笔记 批注' },
  { id: 'translation-model', tab: 'translation', title: '默认翻译来源', description: '选择专用翻译服务、任务分类或大模型，各行为可跟随默认或单独指定。', keywords: '任务模型 AI 阅读 全文 整篇 翻译 模型' },
  { id: 'translation-sources', tab: 'translation', title: '翻译行为与使用来源', description: '分别指定单词、选区、片段、逐句与整篇翻译使用的来源。', keywords: '翻译来源 独立模型 默认模型 词库 逐句 全局 小牛 NiuTrans DeepL Azure Qwen-MT' },
  { id: 'translation-service', tab: 'translation', title: '翻译模型与服务配置', description: '为小牛翻译、东北大学校园版、DeepL、Azure 或 Qwen-MT 分别填写 API Key 并验证保存。', keywords: '小牛 NiuTrans DeepL Azure Qwen-MT 额度 API Key 密钥 微软 通义 全局 翻译' },
  { id: 'translation-model-connections', tab: 'translation', title: '翻译的大模型连接', description: '查看已有大模型连接，前往模型与助手配置后，在翻译来源中选择使用。', keywords: '大模型 连接 配置 LLM 翻译 API Key' },
  { id: 'translation-selection', tab: 'translation', title: '选中文字后自动翻译', description: '选择文字后自动调用翻译服务。', keywords: '划词 选区 翻译 英译中' },
  { id: 'translation-auto', tab: 'translation', title: '解析后自动翻译 PDF', description: '解析成功后自动启动英译中。', keywords: 'PDF自动翻译 自动翻译 数据与解析' },
  { id: 'translation-content', tab: 'translation', title: '自动翻译内容范围', description: '选择段落、标题、表格等参与翻译的内容类型。', keywords: '翻译 图片 公式 页眉 页脚 列表' },
  { id: 'parser-default', tab: 'parser', title: '默认解析服务', description: '选择 PDF 解析服务，保存连接不会切换服务。', keywords: '默认 解析 服务商 导入与解析' },
  { id: 'parser-auto', tab: 'parser', title: '导入 PDF 后自动解析', description: '默认关闭；开启后使用已配置的解析服务，客户端结果导入不受影响。', keywords: '上传PDF后自动开始解析 导入 解析' },
  { id: 'parser-account', tab: 'parser', title: '账号解析服务', description: '登录后使用 Neuink 服务器解析论文。', keywords: 'MinerU 账号 局域网 服务器 登录 排队 解析' },
  { id: 'parser-mineru-official', tab: 'parser', title: 'MinerU 官方服务', description: '用两页样稿验证官方精准解析，验证成功后保存 Token。', keywords: 'MinerU 官方 精准解析 Token API Key VLM 解析测试' },
  { id: 'parser-oxr', tab: 'parser', title: 'OXR 公共服务', description: '免费解析 PDF，无需密钥，文件会上传至公共服务。', keywords: 'OXR OCR 解析 免费' },
  { id: 'parser-somark', tab: 'parser', title: 'SoMark 官方服务', description: '配置 SoMark 官方解析密钥。', keywords: 'SoMark OCR 解析 API Key' },
  { id: 'parser-zip', tab: 'imports', title: '导入 MinerU 客户端结果', description: '使用客户端生成的结果目录、ZIP 或 RAR。', keywords: '离线 解析 导入 目录 ZIP RAR content_list' },
  { id: 'parser-mineru-local', tab: 'imports', title: 'MinerU 本地结果目录', description: '选择或自动查找 MinerU 解析结果所在的文件夹。', keywords: 'MinerU 本地 自动查找 下载 结果目录 导入' },
  { id: 'data-workspace', tab: 'storage', title: '数据位置', description: '数据固定保存在程序文件夹内，随程序一起移动。', keywords: '工作区 workspace 位置 路径 目录 data 便携 U盘 USB' },
  { id: 'models-connections', tab: 'models', title: '自定义大模型配置', description: '选择公开模型预设，自动填入参数；配置 API Key、接口地址和模型 ID。', keywords: '大模型 大语言模型 密钥 API Key token 凭据 Base URL Provider Ollama OpenAI 模型预设 models.dev OpenRouter 公开目录 自动填充' },
  { id: 'models-advanced', tab: 'models', title: '模型高级参数', description: '在模型编辑中设置上下文、最大输出、Temperature 和 Top P。', keywords: '采样 温度 token 上下文窗口 参数' },
  { id: 'models-global', tab: 'models', title: '全局默认模型', description: '设置通用 AI 任务使用的大模型。', keywords: '默认大模型 全局默认 任务模型' },
  { id: 'models-simple', tab: 'models', title: '简单任务模型', description: '为高频提取和核对任务选择模型。', keywords: '简单任务 轻量 标题 属性 标签' },
  { id: 'models-complex', tab: 'models', title: '复杂任务模型', description: '为分析、问答和研究选择模型。', keywords: '复杂任务 推理 论文' },
  { id: 'models-tasks', tab: 'models', title: '按任务单独指定模型', description: '为某项任务指定模型或恢复分类默认值。', keywords: '模型分配 覆盖' },
  { id: 'models-assistant', tab: 'models', title: '助手对话与资料问答', description: '指定对话与资料问答使用的模型。', keywords: '任务模型 助手 对话 AI' },
  { id: 'agent-main', tab: 'main-agent', title: '主助手与执行权限', description: '身份、模型、工具调用和写入提案权限。', keywords: '主Agent 主 Agent 系统提示词 委派 权限 prompt' },
  { id: 'agent-delegation', tab: 'main-agent', title: '允许委派子助手', description: '控制主助手能否委派任务型子助手。', keywords: '委派 子Agent 子 Agent 权限' },
  { id: 'agent-tools', tab: 'main-agent', title: '允许调用工具', description: '控制主助手执行阶段的工具调用。', keywords: '主助手 工具权限 开关' },
  { id: 'agent-proposals', tab: 'main-agent', title: '允许生成写入提案', description: '控制主助手能否提出数据修改建议。', keywords: '主助手 写入 权限 提案 开关' },
  { id: 'agent-subagents', tab: 'subagents', title: '子助手', description: '配置内置子助手的模型、权限和系统提示词。', keywords: '子Agent 子 Agent worker 权限 启用' },
  { id: 'tools-services', tab: 'external-tools', title: 'Sciverse 外部检索', description: '配置科学文献检索服务和访问凭据。', keywords: 'Sciverse 检索 服务 插件 工具 API Key 密钥 外部工具' },
  { id: 'tools-research', tab: 'external-tools', title: '论文与网页检索', description: '免费免密钥检索、网页读取、确认下载 PDF，以及可选 Tavily 增强。', keywords: 'arXiv Crossref OpenAlex DuckDuckGo Tavily 免费 免配置 论文 下载 PDF 搜索 网页 URL API Key 密钥' },
  { id: 'tools-venues', tab: 'external-tools', title: '刊会评级', description: '更新 CCF 目录并配置 Clarivate Journals API。', keywords: 'CCF JCR 分区 期刊 会议 评级 科睿唯安 API Key 密钥' },
  { id: 'index-quick', tab: 'index', title: '检索与索引快速配置', description: '开启语义搜索、更新索引或检查搜索功能。', keywords: '关键词搜索 文本索引 图片检索 构建 重建 自检 通道总览' },
  { id: 'tools-model-access', tab: 'index-text', title: '文本模型', description: '更换语义搜索使用的本地模型或远程 API。', keywords: '文本检索器 模型 embedding 嵌入 bge-m3 e5 维度 模型目录 onnx 下载 HuggingFace' },
  { id: 'tools-visual', tab: 'index-visual', title: '图像模型', description: '配置图片与图表搜索，安装本地服务或连接远程 API。', keywords: '视觉编码服务 视觉服务 视觉检索 双通道 Qwen 图像 页面 图表 视觉索引 启动服务 下载 endpoint' },
  { id: 'tools-rerank', tab: 'index-rerank', title: '结果重排', description: '用本地模型或远程 API 调整搜索结果的顺序。', keywords: '重排 rerank reranker 交叉编码器 cross encoder 模型 onnx 下载 jina cohere 百炼' },
  { id: 'tools-download-confirmation', tab: 'external-tools', title: '下载论文前确认', description: '控制主动添加论文时的二次确认，模型任务仍需授权。', keywords: '下载 PDF 添加 论文 确认 二次确认 不再确认 防误触' },
  { id: 'tools-deep-research', tab: 'external-tools', title: '深度研究组件', description: '在可选服务中按需安装 Research，查看进度、取消或重试安装。', keywords: 'research DeerFlow 深度研究 可选服务 安装 组件 环境 进度 检查' },
  { id: 'tools-assistant-debug', tab: 'agents', title: '助手调试信息', description: '仅本机显示安全错误类别和状态码，默认关闭。', keywords: '调试 debug 诊断 工具报错 错误详情' },
  { id: 'tools-mcp', tab: 'external-tools', title: 'MCP 与工具连接', description: '注册工具服务并配置连接参数。', keywords: 'MCP 服务 插件 工具 外部工具' }
];
export const SETTINGS_CATALOG = ALL_SETTINGS_CATALOG.filter(item =>
  ADVANCED_ASSISTANT_SETTINGS_VISIBLE || (visibleSettingsTab(item.tab) === item.tab && item.id !== 'tools-mcp'));

export function settingsCategory(tab: SettingsTab) {
  return SETTINGS_CATEGORIES.find(category => category.tabs.includes(visibleSettingsTab(tab)))!;
}

export const ADMIN_PASSWORD_RESET_COMMAND = '/neuink::admin/account/password-reset --revoke-all-sessions --confirm-intent';
export const ADMIN_PASSWORD_RESET_TARGET = 'account-admin-password-reset';
export function searchSettings(query: string): SettingDefinition[] {
  if (query.trim() === ADMIN_PASSWORD_RESET_COMMAND) return [{ id: ADMIN_PASSWORD_RESET_TARGET, tab: 'account', title: '重置当前管理员密码', description: '验证管理员身份后设置新密码，并撤销全部设备登录。', keywords: '' }];
  const terms = query.trim().normalize('NFKC').toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return SETTINGS_CATALOG.map((item, index) => {
    const title = item.title.toLocaleLowerCase();
    const text = `${item.title} ${item.description} ${item.keywords} 设置 ${settingsCategory(item.tab).title}`.toLocaleLowerCase();
    const score = terms.every(term => text.includes(term))
      ? terms.reduce((sum, term) => sum + (title.includes(term) ? 10 : 1), 0) : 0;
    return { item, index, score };
  }).filter(hit => hit.score > 0).sort((a, b) => b.score - a.score || a.index - b.index).map(hit => hit.item);
}

const LAST_TAB_KEY = 'neuink.settings.lastTab';
export function readSettingsTab(): SettingsTab {
  try {
    const saved = window.localStorage.getItem(LAST_TAB_KEY);
    if (saved === 'tasks') return 'translation';
    const tab = ALL_SETTINGS_CATEGORIES.flatMap(category => [...category.tabs]).find(tab => tab === saved);
    return tab ? visibleSettingsTab(tab) : 'appearance';
  } catch { return 'appearance'; }
}
export function rememberSettingsTab(tab: SettingsTab) {
  try { window.localStorage.setItem(LAST_TAB_KEY, tab); } catch { /* Navigation remains usable without persistence. */ }
}
