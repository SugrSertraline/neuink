#!/usr/bin/env node
/**
 * Build a local development validation report for retrieval quality and assistant
 * tool use from existing benchmark artifacts. It never runs models or writes outside
 * the requested output path.
 *
 * Usage:
 *   node scripts/retrieval/build-validation-report.mjs \
 *     --bench-root D:/dev/neuink-bench \
 *     --hotpot-route D:/neuink-orchestration/.../hotpot-fullwiki-v1/route-results-v5.json \
 *     --out docs/development/rag-validation-report.md
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const benchRoot = resolve(option('--bench-root', 'D:/dev/neuink-bench'));
const results = (file) => resolve(benchRoot, 'results', file);
const out = resolve(option('--out', 'docs/development/rag-validation-report.md'));
const hotpotRoute = option('--hotpot-route', '');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const fmt = (value, digits = 5) => (typeof value === 'number' ? value.toFixed(digits) : '—');
const pct = (value) => (typeof value === 'number' ? `${(value * 100).toFixed(2)}%` : '—');

const retrievalPath = results('ipc-bge-select-default-h1-v1-report.json');
const assistantPath = results('assistant-real-retrieval-replay.json');
const lines = [
  '# RAG validation report',
  '',
  'Generated locally from frozen benchmark artifacts; not a CI gate or a frozen-selection verdict.',
  '',
];

if (existsSync(retrievalPath)) {
  const retrieval = readJson(retrievalPath);
  const method = retrieval.methods?.unified_ipc ?? {};
  lines.push(
    '## A. Retrieval quality (Qasper-v2 select, H1 production path, rerank off)',
    '',
    `- Source: \`${retrievalPath}\`; queries: ${retrieval.query_count ?? '—'}; dataset: \`${retrieval.dataset ?? '—'}\`.`,
    `- Evidence nDCG@10: ${fmt(method['nDCG@10'])}; R@10: ${fmt(method['R@10'])}; MRR@10: ${fmt(method['MRR@10'])}.`,
    '- Document recall: Qasper-v2 queries are scoped to one paper, so paper-level document recall is 1 by scope construction and is not an empirical routing result.',
    ''
  );
  for (const [label, key] of [['body', 'body'], ['float (Table/Figure)', 'float']]) {
    const slice = method.slices?.[key];
    if (slice) {
      lines.push(`- ${label}: nDCG@10 ${fmt(slice['nDCG@10'])}; R@10 ${fmt(slice['R@10'])}; queries ${slice.queries ?? '—'}.`);
    }
  }
  lines.push('');
} else {
  lines.push('## A. Retrieval quality', '', `- Missing artifact: \`${retrievalPath}\`.`, '');
}

if (hotpotRoute && existsSync(resolve(hotpotRoute))) {
  const route = readJson(resolve(hotpotRoute));
  const arm = route['title_body_b0'] ?? route['title_body'];
  if (arm?.recall) {
    lines.push(
      '## A2. Document routing baseline (external HotpotQA fullwiki, BM25 title+body; not current product)',
      '',
      `- Source: \`${resolve(hotpotRoute)}\`; docs: ${arm.docs}; queries: ${arm.queries_used}.`,
      `- Document R@6: ${pct(arm.recall['6'])}; R@10: ${pct(arm.recall['10'])}; R@20: ${pct(arm.recall['20'])}.`,
      ''
    );
  }
}

if (existsSync(assistantPath)) {
  const assistant = readJson(assistantPath);
  const scenarios = assistant.scenarios ?? [];
  let markers = 0;
  let invalid = 0;
  let refusals = 0;
  let claimSentences = 0;
  let citedClaims = 0;
  const refusalPattern = /(无法回答|无法确定|没有足够|证据不足|not enough evidence|cannot answer|can't answer)/i;
  for (const scenario of scenarios) {
    const answer = String(scenario.answer ?? '');
    const sentences = answer
      .replace(/```[\s\S]*?```/g, ' ')
      .split(/\r?\n/)
      .map(line => line.replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+|>\s*)/, ''))
      .flatMap(line => line.split(/(?<=[。！？!?])|(?<=\.)(?=\s|$)/))
      .map(sentence => sentence.trim())
      .filter(sentence => sentence.length > 0);
    claimSentences += sentences.length;
    citedClaims += sentences.filter(sentence => /\[S\d+\]/.test(sentence)).length;
    const keys = new Set();
    for (const ledger of scenario.sourceLedgers ?? []) {
      for (const entry of ledger.sources ?? []) {
        if (Array.isArray(entry) && typeof entry[0] === 'number') keys.add(entry[0]);
      }
    }
    for (const match of answer.matchAll(/\[S(\d+)\]/g)) {
      markers += 1;
      if (!keys.has(Number(match[1]))) invalid += 1;
    }
    if (refusalPattern.test(answer)) refusals += 1;
  }
  lines.push(
    '## B. Assistant tool use and citation markers (live replay)',
    '',
    `- Source: \`${assistantPath}\`; passed ${assistant.passed}/${assistant.total}; model: ${assistant.configuration?.model ?? 'unknown'}.`,
    `- Citation marker validity (scenario-level, sourceLedgers key membership): ${markers - invalid}/${markers} valid (${pct(markers ? (markers - invalid) / markers : null)}).`,
    `- Sentence-level citation coverage (sentences containing a valid marker): ${citedClaims}/${claimSentences} (${pct(claimSentences ? citedClaims / claimSentences : null)}); after stripping list/code prefixes, sentences without markers remain uncited.`,
    `- Refusal/limitation heuristic rate (pattern match in answers): ${refusals}/${scenarios.length} (${pct(scenarios.length ? refusals / scenarios.length : null)}); this is not an unanswerable-question benchmark.`,
    '- This replay uses real model responses over frozen retrieval-probe output for one grounding scenario; it is not the full fixture suite and does not measure real retrieval ranking.',
    ''
  );
} else {
  lines.push('## B. Assistant tool use', '', `- Missing artifact: \`${assistantPath}\`.`, '');
}

const metricsPath = results('planning-metrics-v2.json');
if (existsSync(metricsPath)) {
  const planning = readJson(metricsPath);
  lines.push('## C. Planning text metrics (existing planner outputs)', '');
  for (const [name, split] of Object.entries(planning.splits ?? {})) {
    lines.push(
      `- ${name}: queries ${split.queries}; english_query coverage ${pct(split.english_query?.presence_rate)}; english token recall ${pct(split.english_query?.mean_token_recall)}; task token recall ${pct(split.tasks?.mean_task_token_recall)}.`
    );
  }
  lines.push('- These are deterministic text-fidelity checks, not retrieval-effect measurements; see `D:/dev/neuink-bench/results/planning-metrics-v2.md`.', '');
}

lines.push(
  '## Known gaps',
  '',
  '- Citation checks are source-key marker validity plus sentence-level citation coverage; neither verifies that a cited source semantically supports the claim.',
  '- Refusal rate uses a small scenario set and a lexical heuristic; no unanswerable-question benchmark is present.',
  '- This report is generated locally and is not wired into `.github/workflows/branch-validation.yml` as a gate.',
  ''
);

writeFileSync(out, lines.join('\n'), 'utf8');
console.log(`wrote ${out}`);
