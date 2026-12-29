# 统一检索：文档级路由 + 载体绑定 + 双通道旁路

状态：已接入 `neuink-search` 与 `search_unified` IPC。主助手读取检索路径设置；组合检索默认关闭，关闭时走 `search_segments_batch`。子助手和本地 Agent 仍走批次路径。

## 1. 组合依据

三个来源的实测各自只覆盖一层，单独看都不构成完整管线；合并顺序由符号与增益决定。

| 机制 | 生效层 | 实测 | 结论 |
|---|---|---|---|
| 文档头宽度 20 / 文档上限 20 | 文档路由 | DAPR 271 题：文档级召回 95.20% → 97.05%，CI [+0.79, +4.55] | 开启，默认值取 20/20 |
| 引用追加池 8 | 文档路由 | HotpotQA 524k 篇：@6 76.6% → 89.1%，@10 77.1% → 85.9% | 仅追加在排序之后，不改名次 |
| 子需求拆解 | 证据层 | 同批拆解：BM25 −0.73pp，cross-encoder +5.24pp | 只进证据层，文档层禁止 |
| 命名载体切池 | 证据层 | MultiHopRAG 1558 题：e5-small R@1 +12.71pp（198 改善 / 0 退化），BM25 +5.84pp，BGE-M3 +8.54pp | 明确编号才绑，未编号不猜 |
| 视觉旁路父级聚合 | 文档候选 | DocVQA500：region 0.344、parent 0.340、双路 RRF 0.380 R@10 | 一页一票，不可整页与 region 各投一次 |
| 门控追加（`append_gated`） | 文档候选 | DocVQA100：文本 0.36@10 → 追加后 0.41@11 | 默认策略；文本顺序不变，仅门控打开时追加 |
| 加权融合（`weighted`） | 文档候选 | DocVQA500 双路 RRF 0.380 | 可选；会重排头部，错误视觉信号会挤掉正确文本命中 |
| 字段覆盖 50/50 | 排序 | 全池 0.486 R@10 / 0.366 nDCG@5；受限窗 0.454 / 0.342（上限 0.648） | 收益仍在但绝对值下降，须按池报告 |

被否定的做法一并记录：规则拆解 −2.32pp；语义 kNN 图在 5.2M 语料覆盖率 0.00245%；传播打分 γ=1 掉 7.8pp；把 BGE 排名再次加入融合（三重加权）nDCG@5 从 0.366 降到 0.329。

## 2. 管线顺序

```text
整题 → 文本召回（BM25+E5，无章节/类型限制）
     ∥ 视觉旁路（就绪时）：region 折叠到 parent，一页一票
     → 入口 RRF（文本 1.0 / 视觉 0.5）→ 与冻结范围取交集
     → 文档头（head 20 / cap 20；点名论文单独传入，不被 cap 挤掉）
     → 载体绑定（唯一编号才收窄；多编号/无编号只报告）
     → 每个证据子问题在路由文档内检索（子问题不改变路由集合）
     → 载体收窄为空则退回文档范围并记录 carrier_empty_fallback
```

不变量由结构保证而非约定：路由只读 `question`，`sub_questions` 只在证据阶段出现，`run_unified` 里没有任何路径能让子问题修改 `RoutingStage.documents`。测试 `sub_questions_never_change_the_routed_documents` 固定这一点。

## 3.1 可选召回池与精排

三项都默认关闭，失败时保留上一步排序，不中断搜索。

| 能力 | 默认 | 实测依据 | 降级 |
|---|---|---|---|
| BGE-M3 多向量池 `colbert` / `bge_m3_hybrid`（0.4/0.2/0.4） | 关 | QASPER Recall@30 +2.58~+3.33pp；DORIS C0 相对单向量 +4.52pp、相对 B0 +7.14pp；TREC-COVID 全库 C0-union 相对单向量 +6.86pp P@10 / +6.73pp nDCG@10 | `colbert_head_missing`、`sparse_head_missing`、`provider_unsupported`、`provider_error`，回退单向量 |
| 远程重排 `api_instruction`；`fuse_with_pool` = 分场景 DualRRF（`PoolRrfProfile`） | 指令留空不发字段；融合默认开（旧配置显式 `false` 保留） | 单篇纯文本/补充池与多篇均衡 DualRRF；Qwen3-Reranker-8B 加指令：TREC 2020 +2.41pp，DORIS 相对 B0 +10.24pp，TREC-COVID 相对 B0 +8.29pp。F1 = RRF(C0, Q0-inst) 是 DORIS 确认集 40.71% P@10 / 0.7164 nDCG@10 | 交叉编码器失败时不融合 |
| 单次无锁 Top-25 Listwise，可选再与上游 RRF | 关，且与 scope v6 互斥 | 无重排 API 时 DORIS L1-C0 38.81% P@10 / 0.7060 nDCG@10；TREC-COVID Q0-inst → L1 → F2 85.14% P@10 / 0.8896 nDCG@10 | `listwise_unconfigured`、`listwise_error`，保留上游 |

范围不超过 600 段时全量打分，更宽时只重打单向量前 100。同分按 `hit_identity` 升序。Listwise 沿用 1600 字句末截断；有效标签少于 `min(10, n)` 时保留原序。

`retrieval-probe` 增加 `--multivector-pool off|colbert|bge_m3_hybrid`、`--rerank-api-instruction`、`--rerank-fuse-pool`、`--listwise-rerank`、`--listwise-no-rrf`。

未纳入：固定邻居 Late Chunking、把上下文前拼进交叉编码器、多步滑窗、MaxSim 内部 IDF 或局部窗口微调。

## 3. 契约与降级

- `search_unified` 独立于 `search_segments_batch`，批次请求与结果形状不变；旧调用不受影响。
- 固定降级码：`visual_disabled`、`visual_unavailable`、`visual_no_allowed_entries`、`carrier_unnumbered`、`carrier_multiple`、`carrier_empty_fallback`、`no_documents`。前端持有文案，后端不返回路径或正文。
- 路由为空直接返回空证据，绝不把空集合透传成“全库”。`out_of_scope_entries_from_a_channel_are_dropped` 覆盖通道越界。
- 视觉通道需要配置可用的编码服务并准备匹配的视觉索引；未就绪时降级到文本检索，状态以实际运行结果为准。
- 证据仍只来自文本通道的片段，来源走既有 `formatSearchSegmentsOutput` 与来源账本；视觉候选只作为文档层投票，不生成正文摘录。

## 4. 验证

| 命令 | 结果 |
|---|---|
| `cargo test -p neuink-search --lib` | 181 通过，0 失败 |
| `cargo test -p neuink-ipc --lib commands::search` | 60 通过，2 忽略 |
| `npm --workspace apps/desktop exec tsc -- --noEmit` | 退出码 0 |
| `vitest run -- src/modules/assistant/sdk` | 41 文件 / 441 测试通过，3 跳过 |

覆盖点：路由读头且不受证据过滤影响、点名论文保住 cap、空路由不扩散、通道越界丢弃、视觉缺席降级、载体收窄与空结果回退、未编号不绑定、融合同分确定性、请求取消后不注册来源。

未验证：真实 E5 与真实语料的整合排序质量、原生 Tauri 界面、视觉编码器接线。`cargo check -p neuink-ipc` 一度因其他会话在 `neuink-config` 的改动产生陈旧构建产物而失败，`cargo clean -p neuink-config -p neuink-ipc` 后通过；该失败与本次改动无关。

## 5. 评测口径问题（已于 2026-11-14 修正）

1. **候选池已改为显式参数。** 冻结版 `field_rerank_docvqa500.py` 的 docstring 写 "top50"，代码实际取 `BGE top50 ∪ 全量 Qwen 父级排名` = 500 页全池，min-max 也在全池内做。修正后由 `field_pool_ablation.py` 同表报告三档池（`field-pool-ablation.md`）。受限窗结果：`bge50∪qwen50` 均池 88.55 页、金标可达 324/500、上限 0.648、`field_0.5` 达 0.454/0.342；`bge50∪qwen20` 均池 64.54、可达 284/500、上限 0.568、达 0.452/0.344。`rrf_only` 三档均为 0.380，说明浅池已包含该排序，字段增益从 +0.106 收窄到 +0.074。**跨池绝对值不可比。**
2. **VLM 门控已证伪。** 冻结版触发用 `gold_rank`、候选集追加金标页，`0.90 R@10` 是"含金标页的 11 元集合内排序"，与全池 0.486 不可比。`vlm_gate_v2.py` 用候选侧信号重新标定（dev/holdout 按 `index % 2` 固定划分）：所有 gold-free 规则在 ≤3% 触发率下只覆盖 ≤3% 的失败查询（冻结规则 `field<=0.20`：holdout 触发率 0.02、精度 0.80、失败召回 0.0312）。结论：现有可观测信号不支持把 VLM 作为生产开关。
3. **命名载体切池**的证据仍来自 MultiHopRAG，问题直接点名来源且点名与金标一致率接近 100%，证明的是"用命名载体的价值"，不等于论文图表识别能力。

旧的 v1 产物已移入 `out/vidore-v1/archive-v1/`，相关脚本加了 oracle 运行时警告。

## 6. 当前边界与未启用项

- 引用追加池：`neuink-search` 已包含 `reference_expansion` 抽取与追加 helper，`UnifiedSearchRequest.reference_expansion` 可显式开启；默认关闭。开启时基于条目标题在其它条目的 Segment 文本中做匹配，把 top-5 路由种子引用的条目追加到 routed 列表尾部（最多 8 个、受冻结 scope 过滤、不改原排序）。当前没有独立缓存/可重建引用索引。
- 图表资产不再复制：`images/**` 直接从已存 `<entry>/mineru-output/full.zip` 读取（`entry_assets.rs` 只读），`asset_path` 与 ZIP 相对路径一致。此前的 `<entry>/assets/` 副本、`assets.manifest.json` 与 `backfill_entry_assets` 回填命令一并移除——老库与新建库行为一致，无需迁移。
- 视觉索引只纳入 MinerU 图表资产，以及带 `Figure`、`Table` 或非空 `asset_path` 的 PDF 页。纯文字页和参考文献页不编码。页面与区域源来自原生 PDF，图表资产来自 MinerU，二者同进一个快照（`VisualSourceKind::{Page,Region,Figure,Table}`）。快照格式是 `NEVIS003` 二进制 `f32`，文件为 `visual-<namespace>.vectors.bin`，每条 2048 维向量约 8 KB。旧的 v2 `.vectors.json` 仍可读取，下次成功写入时升级为二进制并删除旧文件。页面与区域共享同一 `parent`（`page:{idx}`），所以一页只投一票，region 只用来取最大分；资产按 `asset:images/...` 独立投票。页面由桌面进程通过 PDFium 渲染，图片发送到本地或远程编码服务；产品不保存页面位图。已编码的 key 只读文件头判断，缺失源才解压或渲染。
- 视觉通道固定使用 Qwen3-VL-Embedding-2B，两种运行方式：`qwen_local`（默认 `http://127.0.0.1:8765`）与 `qwen_api`（https + 密钥）。随包 fastembed 视觉编码已停用，旧设置值仍可反序列化但会被拒绝并提示改选。索引 namespace 由服务上报的模型身份派生。`prepare_visual_search_index` 编码一次、查询只读快照；服务不可达或快照不匹配时固定报 `model_unavailable`/`index_missing` 并退回文本通道。
- 视觉重排（可选，默认关闭）：`visual.rerank` 指向托管多模态 rerank 服务（默认模型名 `Qwen/Qwen3-VL-Reranker-8B`），开启后只对带视觉意图的纯文本查询的前 `top_candidates`（默认 10）视觉候选重排——候选图片来自 MinerU 资产或 PDF 页渲染，查询文本与图片一起发送到所配置的 endpoint（隐私提示见设置页）。窗口内按 reranker 分数重排并把原窗口 cosine 分数集合按降序重新赋值（分数分布不变），窗口外顺序与分数不变；失败、超时或图片缺失时保持原视觉顺序并记录 `visual_rerank_unavailable`。`UnifiedSearchResponse.visual_rerank_used` 取值 `off|applied|unavailable`；图片查询路径不重排。真实 API 启用前需用户显式在设置页打开，并知悉每次查询约增加 1.7–8.8 秒延迟。
- 查询重放记录（可选，默认关闭）：`RetrievalSettings.query_replay` 开启后，每条组合检索在 `<workspace>/.neuink-cache/search/query-replay.jsonl` 追加一条 schema 1 的 JSONL，记录请求元数据、`hybrid_policy=legacy`、完整 fusion 设置、limits、脱敏 rerank/multivector 配置、路由/融合权重/降级、每任务 rerank/pool 标记与 top10 命中定位。不保存片段正文、API key 或查询图像字节；单文件 8 MiB 上限并轮转 `.1` 备份，写入失败只告警、不影响检索。设置页在“检索路径”分组提供开关。
- 真实布局 crop（替代几何四等分）尚未接入；重排阶梯中的启发式字段覆盖可选，默认关闭。
- 宿主开关由 `qna.ts` 读取；新工作区默认启用组合检索（旧 `settings.json` 若显式保存 `"unified": false` 仍保留原值），前端设置页不再暴露旧路径切换开关。

## 7. 重排阶梯（cross-encoder / 尾部范围精排 / 无模型 / 降级）

重排是可选的第三段，阶梯固定为 **cross-encoder → cross_encoder+scope_v6（可选，默认关）→ 字段覆盖（无模型）→ 融合序**。每次任务报告实际用哪一档。尾部范围精排只锁住第 1–8 名，允许第 9、10 名与第 11–20 名互换。锚点只绑定同一篇论文里章节相同、段号差不超过 2 的命中。未配置、引用不合格，或任一待评段落调用失败时，整题保留交叉编码器顺序，搜索本身不失败。

两处会把重排结果写回去的缺陷已接上：

- 重排后给名次写严格递减的 `score`，避免 `results_from_hits` 按原融合分把顺序排回去。
- 批次检索与组合检索共用 `provider_for`。重排开启时召回窗口至少覆盖 `max_candidates`，尾部精排开启时至少 20，并且交叉编码器至少给这 20 条打分。证据窗口取候选窗口与该召回窗口的较大值。精排之后再截回请求的 `top_k`。关闭重排时不改分数、不截断。远程 API 或已填写的模型目录不会因为内置目录缺失而中断检索。
- 换位键使用含 `entry_id` 的命中身份，避免不同论文的相同 `segment_uid` 撞键。超长证据按保守 token 估计跳过：ASCII 每 3 个字符计 1 个 token，其余字符各计 1 个，上限 4096。这比按字符数卡 4096 宽松，同时仍会拒绝真正超过 4096 token 的英文段落。

单篇 dev80 上，scope-rerank v6 相对 bge-reranker-v2-m3 Top10（111/800，P@10 13.875%，Recall@10 78.33%，零命中 9）得到 **115/800，P@10 14.375%，+4/0，Recall@10 82.71%，零命中 5**。它没有达到 119/800，因此产品里默认关闭，不把它写成已经过线。

| 设置 `rerank.mode` | 行为 | 体积 |
|---|---|---|
| `off`（默认） | 不重排 | 0 |
| `heuristic` | 字段覆盖重排：数字/指标词/实体加权，命中查询词才生效 | 0 |
| `cross_encoder` | 本地 ONNX 交叉编码器，只判头部 `max_candidates`（默认 20）；尾部精排开启时至少判前 20 条 | 279 MB（base int8）/ 570 MB（m3 int8） |

降级规则：模型缺失 → `used=heuristic, reason=model_unavailable`；推理失败 → `used=heuristic, reason=provider_error`；`fallback_heuristic=false` 时两档都退回 `used=fused`。单条命中不触发重排。模型目录按目录+mtime 缓存，加载失败也缓存，避免每查询重试 279 MB 模型。

### 接入 cross-encoder

```text
apps/desktop/src-tauri/resources/embedding-models/reranker/
  onnx/model_int8.onnx          # 优先；也接受 onnx/model.onnx、model.onnx
  tokenizer.json
  config.json
  special_tokens_map.json
  tokenizer_config.json
```

导出与量化（本机已验证）：m3 用 `torch.onnx.export` + `quantize_dynamic` → 569.6 MB，fp32 数值差 1e-05；base 上游自带 fp32 ONNX（1112 MB），量化后 **278.9 MB**，top1/top3 排序与 torch 一致。模型字节不进仓库，由设置 `rerank.model_dir` 指向任意目录。

### 实测选择依据（40 题、真实候选池、头部 20）

| 路线 | R@1 | R@5 | R@10 | nDCG@5 | 每查询 |
|---|---:|---:|---:|---:|---:|
| 融合（已含字段覆盖） | 0.300 | 0.450 | 0.475 | 0.391 | — |
| +启发式 | 0.300 | 0.450 | 0.475 | 0.385 | ≈0 |
| +base int8 @256 | 0.350 | 0.425 | 0.475 | 0.385 | 1.2 s |
| +m3 int8 @256 | 0.325 | 0.475 | 0.475 | 0.399 | 4.2 s |

结论：**R@10 由头部宽度与池覆盖决定，重排改变不了**（池覆盖 0.700，头部 20 后上限 0.475）；重排只影响 R@1/nDCG@5，CPU 代价 1.2–4.2 s。所以默认 `off`，字段覆盖留在融合臂里，不重复施加同一信号。


## 8. 启用入口（端到端接线）

默认**不启用**：组合检索会改变论文路由与证据顺序，属于用户决定而不是默认行为。

| 层 | 位置 | 作用 |
|---|---|---|
| 配置 | `AppSettings.retrieval.unified`（默认 false） | 唯一权威来源 |
| IPC | `get_retrieval_settings` / `save_retrieval_settings` | 设置页读写 |
| TS 缓存 | `shared/lib/retrievalMode.ts` | 每轮不重复 IPC；失败**fail-closed** 保持批次路径 |
| 调用方 | `sdk/qna.ts` → `unifiedRetrieval: unified ? {} : null` | 主助手；子助手与本地 Agent 仍走批次路径 |
| 设置页 | 检索与工具 → 检索路径 → 使用组合检索 | 单个开关；保存被拒会回滚开关 |

关闭时全链路退回批次检索；开启后视觉投票、文档路由、载体绑定与重排阶梯才进入真实提问。

## 9. 一次调用跑完整条检索（retrieval-probe）

```powershell
cargo run -p neuink-ipc --bin retrieval-probe --features local-embedding -- `
  --root <库路径> `
  --model-dir apps/desktop/src-tauri/resources/embedding-models/default `
  --question "what accuracy does table 11 report?" `
  [--build-text-index] [--prepare-visual] [--visual-endpoint http://127.0.0.1:8765] `
  [--rerank-mode off|heuristic|cross_encoder] [--rerank-dir <模型目录>] `
  [--rerank-api-endpoint URL] [--rerank-api-model NAME] [--rerank-api-key-env VAR] `
  [--rerank-api-style protocol|dashscope] `
  [--scope-refine] [--scope-llm-endpoint URL] [--scope-llm-model NAME] [--scope-llm-key-env VAR] `
  [--scope-entry ID] [--skip-visual]
```

输出一份 JSON：`text_model`、`text_index`、`visual_prepare`、`routing`、`carriers`、`tasks`（命中数、`rerank_used` / `rerank_reason`、`scope_swaps`、前 10 条的 entry / segment_uid / section_path / score / snippet），以及 `timing_ms`。`--scope-refine` 打开尾部精排；密钥只从环境变量读取，缺失时原因是 `scope_refine_unconfigured`，顺序保持交叉编码器结果。

实测（dev 库，stub 视觉服务 + base int8 重排）：`visual_status=ready`、`rerank_used=cross_encoder`、检索 2.87 s、准备索引 405 ms。

`NEUINK_VISUAL_DEBUG=1` 时，准备失败会打印未能归因的文档（entry/kind/page/region），便于定位源不一致。

### 多篇演示库与空 scope 语义

- `--seed-demo DIR`：写入两篇合成论文（各 3 页、2 张图）到空目录，用于在无真实语料时验证多篇路由；目录非空时拒绝执行，避免覆盖真实库。
- 空 `scope_entry_ids` 现在表示**整库**（`PreparedSearch.entries`），而不是空边界。之前它会让视觉通道报 `visual_no_allowed_entries` 并静默不出票——守卫是对的，推导是错的。

两篇演示库实测：路由 2 篇（无 `single_document` 跳过）、`text_entries=2`、`visual_entries=2`、`visual_gate_open=true`、`rerank_used=cross_encoder`、检索 2.48 s；`carrier_empty_fallback` 属于预期（合成段落没有载体标记，绑定如实报告并回退）。

### 真实 Qwen 服务的实测与两处适配

以下是迁移到 PDFium 之前的历史实验，不代表当前服务依赖。首次真跑暴露三个问题，前两个是环境/夹具，第三个是代码缺陷：

1. 服务真实模式需要 `PyMuPDF`（页面栅格化），原 venv 未安装 → 已装 `pymupdf 2.1`。
2. `--seed-demo` 写的是 4 字节 PDF 桩，MuPDF 无法打开 → 500。合成库只适合 stub 服务。
3. 一次请求把整篇论文的页都交给服务，21 页 × 5 源需要 >60 s，触发客户端超时 → 改为**每 4 页一个请求**（`PAGE_REQUEST_CHUNK`），请求时长有界。

真实实测（`Qwen3-VL-Embedding-2B`，2048 维，身份 `3b3f75…`，真实论文 128 源）：
`visual_prepare` 186,710 ms（≈1.46 s/源，CPU）、`document_count=128`、`embedded_count=128`、`visual_status=ready`、`visual_entries=1`、检索 3.3 s。

### 硬件与耗时（实测）

本机：i5-13400F（10C/16T）、32 GB、纯 CPU。

| 场景 | 128 源首次全量 |
|---|---|
| 默认线程（torch 自取） | 186,710 ms |
| `NEUINK_TORCH_THREADS=8` | **98,237 ms**（≈0.77 s/源） |
| 增量（源未变） | 只编码页面（资产向量复用），约 78 s |

新增 `NEUINK_TORCH_THREADS`：轻薄本按物理核数设置，避免 torch 占用全部逻辑核造成超额订阅。

按 4000 元档轻薄本（R7-8845H 8C/16T / Ultra 5 125H）推算：单篇首次全量约 2–2.5 分钟；把每页 4 个裁切降到 2 个约 1–1.2 分钟。核显无法加速：Windows 上 PyTorch 对 AMD 核显无 ROCm 支持，Intel 核显需 IPEX（未接入）。

### 文本嵌入模型可替换（bge-m3-int8 实测）

`fastembed_provider` 原来只认 `onnx/model.onnx` 且**硬编码 Mean 池化**，因此 bge-m3-int8 无法正确接入（bge-m3 需要 CLS 池化，用 Mean 会得到近乎无用的向量）。已改为：

- 接受 `onnx/model.onnx`、`onnx/model_int8.onnx`、`model.onnx`；
- `neuink-embedding.json` 新增 `pooling`（`mean` 默认 / `cls`），未知值直接报错而不是猜；
- 池化计入模型身份哈希，换池化即换索引命名空间。

切换实测（本机 resources）：`default` 由 e5-small 改为 `bge-m3-int8`（备份在 `default-e5-small`，以目录联接指向模型目录）。探针输出：`model_name=BAAI/bge-m3`、`dimensions=1024`、331 段重建 113 s、检索 `mode=hybrid` 268 ms。

助手路由原先与搜索共用同一目录，且只接受 e5-small，换模型后会**静默关闭**。新增 `embedding-models/router` 专用目录（本机指向 e5 备份），两者互不影响；缺失时回退到搜索目录，但仅当其中仍是校准模型时才启用。

注意：目录联接是本地做法，打包分发必须真实拷贝模型文件。

### 默认模型改为 bge-m3（取消 e5 选项）

- `embedding-lock.json` 指向 `BAAI/bge-m3`：`onnx/model_int8.onnx` 与 1024 维、CLS 池化；随包资源目录 `embedding-models/default` 现在是 bge-m3。
- 构建资源锁定 Xenova/bge-m3 的具体 revision；脚本下载 ONNX 与 tokenizer 文件并逐项校验 SHA-256，本地生成 `neuink-embedding.json`。已存在但不匹配的文件会保留并导致准备失败。
- 打包/开发前的资源校验不再写死 `onnx/model.onnx`，接受 `model.onnx` / `model_int8.onnx`（`onboarding-resources.cjs`）。
- 模型选择器不再出现 e5：e5 目录已移出 `embedding-models/`，`list_text_models` 也跳过 `router`。
- 助手路由仍使用 e5（`embedding-models/router`，指向 `embedding-models-internal/e5-small-router`）：其阈值与 `query:` 前缀是在 e5 上校准的，换模型会静默改变路由行为，所以它是内部编码器而不是用户选项。

### 可替换的文本嵌入模型（推荐清单）

筛选标准不是流行度，而是**当前加载器能否直接吃下**：ONNX 必须是**单文件自包含**、输出 `last_hidden_state`（池化由我们按 manifest 做）。

| 模型 | 维度 | 池化 | 体积 | 可直接安装 | 说明 |
|---|---|---:|---:|---|---|
| bge-m3 int8（Xenova/bge-m3） | 1024 | CLS | 569 MB | ✅ | 与默认同源的官方社区 int8 导出；仓库缺 `special_tokens_map.json`，安装时补齐 |
| multilingual-e5-large quantized（Xenova） | 1024 | Mean | 562 MB | ✅ | e5 家族 1024 维版，需 `query:`/`passage:` 前缀 |
| bge-m3 fp32（BAAI 官方 ONNX） | 1024 | CLS | 2162 MB | ❌ | 图 0.7 MB + `model.onnx_data` 外部权重，内存加载器无法解析，需先内联 |
| bge-large-zh-v1.5 | 1024 | CLS | ~1.3 GB | ❌ | 仓库无 ONNX，需自行 `optimum` 导出 |

禁用项说明：Xenova 的 `sentence_transformers_*` 变体把池化**烘焙进图**，再用我们的池化会得到无意义向量，因此明确排除。

实现：`recommended_text_models.rs`（清单 + 安装 + 元数据合成）、IPC `list_recommended_text_models` / `install_recommended_text_model`、设置页新增「推荐模型」列表（已安装 / 下载安装 / 需自行导出）。

### 外部权重（external data）模型：一次下载两个文件也能直接用

官方 `BAAI/bge-m3` 导出的 ONNX 是「图 725 KB + `model.onnx_data` 2.27 GB」两件套。ONNX Runtime 只有在**按路径**创建 session 时才会解析该 sidecar，而 fastembed 只接受单块字节流。

新增 `path_embedding.rs`（受 `local-embedding` 特性约束）：用 `ort::Session::builder().commit_from_file(path)` 打开图，自行完成分词、Mean/CLS 池化与 L2 归一化；`fastembed_provider` 在检测到 `*_data` 旁车文件时自动改用该后端，否则仍走 fastembed 单文件路径。

配套：
- 推荐条目 `bge-m3-fp32-original` 由「需内联」改为**可直接安装**；
- 安装清单改为 `(远端路径, 本地路径)` 成对声明：官方导出的 tokenizer 在 `onnx/` 下，而加载器要求它们位于模型根目录，安装时自动平铺；
- 安装完成后不仅校验文件存在，还会**跑一次真实推理**（`probe`），失败即报错，不留“看起来装好了”的目录。

代价：该模型约 2.3 GB，安装与首次加载都比 int8 慢；`neuink-search --features local-embedding` 143 项、`commands::search` 45 项通过。

### 三条通道的模型入口 + 本机自检

设置页「模型与接入」现按通道组织：

| 区块 | 内容 |
|---|---|
| 文本嵌入模型 | 当前模型下拉 + 自定义目录 + 推荐列表（一键安装 / 模型页 / 导出命令） |
| 视觉编码模型 | Qwen3-VL-Embedding-2B 模型页 + 服务说明（本地服务需要 torch 等依赖，无需 PyMuPDF） |
| 重排模型 | 推荐列表：`bge-reranker-base int8`（Xenova，279 MB）、官方 fp32（1112 MB）；一键安装后**跑一次打分**验证 |
| 本机检索配置 | **一键测试**：文本模型（加载+embed）、资料库（条目与已解析数）、视觉服务（健康检查）、重排（模型打分或模式说明），逐条给出通过/未通过与耗时 |

新增 IPC：`list_recommended_rerank_models`、`install_recommended_rerank_model`、`run_retrieval_self_check`。
重排安装会补齐缺失的 `special_tokens_map.json`（Xenova 导出没有该文件），并用 `LocalReranker::load` + 一次打分证明可用。

### 页面渲染搬到 Rust（PDFium），去掉 PyMuPDF 与 AGPL

- 新增 `crates/neuink-ipc/src/commands/search/page_render.rs`：用 `pdfium-render` 0.9.5（动态链接）在进程内渲染页面与几何裁切，输出 PNG；DPI 110，与旧服务一致。
- PDFium 非线程安全：单实例绑定于互斥锁后，所有渲染串行；**DLL 缺失时页面源不可用**，通道退化为仅 MinerU 资产并报 `pdfium_unavailable`，不崩溃。
- 视觉编码协议简化：页面/区域像素由本进程渲染后，作为图片交给 `embed_assets`。**本地服务与远程 API 两条路径都保留**——两者都只收图片，服务端不再需要任何 PDF 库。
- `qwen-visual-service/service.py` 移除 PyMuPDF：`/embed_pages` 标记废弃（保留端点返回明确错误），真实模式依赖降为 torch / transformers / qwen_vl_utils / pillow。
- 分发要求：当前仓库包含 Windows x64 的 `pdfium.dll` 及随上游发行包提供的许可文件；其他平台需要对应的 PDFium 动态库。来源及校验信息见 `apps/desktop/src-tauri/resources/pdfium-licenses/PROVENANCE.md`。

验证：`commands::search` 50 项、`neuink-search` 135 项通过；服务 `--stub` 健康检查与 `/embed` 冒烟通过。

### 重排模型：下载后可直接接入

- `LocalReranker` 的文件名白名单新增 `onnx/model_quantized.onnx`（Xenova 导出用这个名字；此前会被判为"模型缺失"，属于真实缺陷）。
- 安装器补齐 Xenova 缺的 `special_tokens_map.json`，并在报告成功前 **真实加载 + 打一次分**。
- 重排设置新增「已安装的重排模型」下拉：选中即写入 `model_dir`，不必手抄路径。

已验证：`neuink-search` 重排 18 项、前端 `RerankSettingsSection` 5 项通过。

### 重排也支持远程 API

- 新增 `RerankTransport { local, api }`：`local` 走进程内 ONNX 交叉编码器（原路径），`api` 走托管 rerank 接口。
- `neuink-search/src/remote_reranking.rs`：`HttpReranker` 适配 Jina / Cohere 同形接口（`POST {model, query, documents, top_n}` → `results[]`，按 `index` 回填 `relevance_score`）。要求 https、非空密钥；响应缺项、越界、非有限值都按错误处理，不做静默填充。
- 阶梯保持不变：API 不可用（缺密钥/地址/模型）→ 字段覆盖 → 融合序；原因码新增 `api_unconfigured`，与 `model_unavailable` 区分。
- 设置：`transport`、`api_endpoint`、`api_model`、`api_key`（只写不读，状态只回报 `has_api_key`）；保存时 `api_key` 为空表示保留原值。
- 自检的重排项按后端输出：本地显示目录，API 显示地址与模型名。

验证：`neuink-config` 16 项、`remote_reranking` 11 项、`commands::search` 53 项、前端 3139 项通过。

### Post-CE 视觉融合 Condition C 加固（尺度不变 `gap_z` + Top-3 锁定）

在无显式图表词、文本通道已有命中的场景下，原有绝对 sigmoid 阈值在不同 Cross-Encoder 底座（如 `bge-reranker-base` 全负 logit 与 `bge-reranker-v2-m3`）间存在标定漂移。现已改为：

- **尺度不变模糊度门控**：`top1_gap_z = (s0 - s1) / std < 1.2`（对任意仿射缩放/平移不变），叠加 `best_anchor_cosine >= 0.32` 才开启 Condition C；
- **硬锁 Top-3 文本结果**：`CONDITION_C_LOCK_HEAD = 3`，仅在第 4 名及之后做 `w_vis = 0.35`、`top_vis = 2`/篇（Top-2 论文锚定衰减）的视觉尾部救援，保证纯文本高置信头部零退化。

端到端实测（真实 Rust 管线）：
- **SPIQA test-A（80 篇 / 200 视觉题 + 40 纯文本对照，`bge-reranker-v2-m3`）**：单篇视觉 `R@5` `0.6750 → 0.8000`（`+12.50pp`）、`R@10` `0.7550 → 0.8400`（`+8.50pp`）；80 篇全库视觉 `R@5` `0.6200 → 0.7300`（`+11.00pp`）、`R@10` `0.6700 → 0.7950`（`+12.50pp`）；纯文本对照单篇 `R@1=0.9250, R@10=1.0000`、全库 `R@1=0.8500, R@10=1.0000`（`ΔR@1 = 0.00`）。
- **QASPER-83（本机 `bge-reranker-base`）**：全集 `Recall@10` `0.6237 → 0.6586`（`+3.48pp`）、`nDCG@10` `0.4306 → 0.4470`（`+1.64pp`）；表格映射子集 `Table Recall@10` `0.4411 → 0.5752`（`+13.18pp`）；纯文本常规题 `ordinary_40` `P@1 / P@3 / P@10 / Hit@10` 全部 `0.00pp` 退化。
