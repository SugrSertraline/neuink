# RAG validation report

Generated locally from frozen benchmark artifacts; not a CI gate or a frozen-selection verdict.

## A. Retrieval quality (Qasper-v2 select, H1 production path, rerank off)

- Source: `D:\dev\neuink-bench\results\ipc-bge-select-default-h1-v1-report.json`; queries: 455; dataset: `D:\dev\neuink-bench\data\qasper-v2\select`.
- Evidence nDCG@10: 0.49657; R@10: 0.67828; MRR@10: 0.49677.
- Document recall: Qasper-v2 queries are scoped to one paper, so paper-level document recall is 1 by scope construction and is not an empirical routing result.

- body: nDCG@10 0.51024; R@10 0.70567; queries 434.
- float (Table/Figure): nDCG@10 0.22143; R@10 0.40244; queries 82.

## A2. Document routing baseline (external HotpotQA fullwiki, BM25 title+body; not current product)

- Source: `D:\neuink-orchestration\dapr-eval-20261107\phase3-docstage\hotpot-fullwiki-v1\route-results-v5.json`; docs: 5233329; queries: 5447.
- Document R@6: 37.91%; R@10: 38.13%; R@20: 38.39%.

## B. Assistant tool use and citation markers (live replay)

- Source: `D:\dev\neuink-bench\results\assistant-real-retrieval-replay.json`; passed 1/1; model: deepseek-flash.
- Citation marker validity (scenario-level, sourceLedgers key membership): 3/3 valid (100.00%).
- Sentence-level citation coverage (sentences containing a valid marker): 3/6 (50.00%); after stripping list/code prefixes, sentences without markers remain uncited.
- Refusal/limitation heuristic rate (pattern match in answers): 0/1 (0.00%); this is not an unanswerable-question benchmark.
- This replay uses real model responses over frozen retrieval-probe output for one grounding scenario; it is not the full fixture suite and does not measure real retrieval ranking.

## C. Planning text metrics (existing planner outputs)

- select: queries 455; english_query coverage 46.59%; english token recall 91.84%; task token recall 57.14%.
- gate: queries 467; english_query coverage 44.97%; english token recall 91.01%; task token recall 50.00%.
- test: queries 1350; english_query coverage 46.15%; english token recall 91.21%; task token recall 68.60%.
- These are deterministic text-fidelity checks, not retrieval-effect measurements; see `D:/dev/neuink-bench/results/planning-metrics-v2.md`.

## Known gaps

- Citation checks are source-key marker validity plus sentence-level citation coverage; neither verifies that a cited source semantically supports the claim.
- Refusal rate uses a small scenario set and a lexical heuristic; no unanswerable-question benchmark is present.
- This report is generated locally and is not wired into `.github/workflows/branch-validation.yml` as a gate.
