import { fetchCcfCatalog, fetchJcrReport, type JournalReport } from '@/shared/ipc/venueApi';
import { readDirectory, type Directory } from './ccfDirectory';
import { mentionsWorkshop, unambiguousLabel, excludedVenue, formatIssn, fullName, matchVenue, type VenueEvidence } from './venueIdentity';
import type { FieldSuggestion } from './aiFieldCompletion';

const DAY = 86_400_000;
const cacheKey = 'neuink.ccf.directory.v1';
const ccfSource = 'https://www.ccf.org.cn/Academic_Evaluation/By_category/';
type Cached = { checked: number; directory: Directory; digest: string };
let catalog: Cached | undefined;
let reading: Promise<Cached> | undefined;
let retryAfter = 0;

function storedDirectory() {
  try {
    const saved = JSON.parse(localStorage.getItem(cacheKey) ?? 'null') as Cached | null;
    if (saved && Number.isFinite(saved.checked) && Number.isInteger(saved.directory.year) &&
        saved.directory.rows.length >= 500 && saved.directory.rows.every(row =>
          /^[ABC]$/.test(row.grade) && typeof row.short === 'string' && typeof row.name === 'string' &&
          (row.kind === '期刊' || row.kind === '会议'))) return saved;
  } catch { /* Rebuild a missing or malformed local catalogue on demand. */ }
}

async function refreshCatalog() {
  const bytes = await fetchCcfCatalog();
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).join('-');
  const directory = catalog?.digest === digest ? catalog.directory : await readDirectory(bytes);
  if (catalog && catalog.directory.year > directory.year) throw new Error('拒绝回退到较旧的 CCF 目录');
  catalog = { checked: Date.now(), directory, digest };
  try { localStorage.setItem(cacheKey, JSON.stringify(catalog)); } catch { /* Memory cache remains available. */ }
  return catalog;
}

export async function currentDirectory(online: boolean) {
  catalog ??= storedDirectory();
  if (catalog && Date.now() >= catalog.checked && Date.now()-catalog.checked < DAY) return catalog.directory;
  if (!online || Date.now() < retryAfter) return;
  reading ??= refreshCatalog().catch(e => { retryAfter = Date.now() + 60_000; throw e; })
    .finally(() => { reading = undefined; });
  return (await reading).directory;
}

// Share requests across readers without persisting licensed reports or credentials on disk.
const journalCache = new Map<string, { expires: number; task: Promise<JournalReport | null> }>();
let tail = Promise.resolve();
if (typeof window !== 'undefined') window.addEventListener('neuink:research-settings', () => journalCache.clear());
function latestJournal(name: string, issn: string) {
  const key = JSON.stringify([name.toLowerCase(), issn]);
  const cached = journalCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.task;
  const task = tail.then(() => fetchJcrReport(name, issn));
  tail = task.then(() => {}, () => {
    if (journalCache.get(key)?.task === task) journalCache.delete(key);
  });
  if (journalCache.size >= 128) journalCache.delete(journalCache.keys().next().value!);
  journalCache.set(key,{task,expires:Date.now()+DAY});
  return task;
}

function reportSource({ id, year }: JournalReport) {
  return 'https://api.clarivate.com/apis/wos-journals/v1/journals/' + encodeURIComponent(id) + '/reports/year/' + year;
}

export function journalSuggestion(report: JournalReport | null) {
  if (!report?.ranks.length) return { notice: '未找到可核实的 JCR 分区。' };
  const { year, ranks } = report;
  const values = new Set(ranks.map(r => r.quartile));
  const quote = ranks.map(r => `${r.category}${r.edition ? ' ('+r.edition+')' : ''} · ${r.quartile}`).join('，');
  if (values.size !== 1) return { notice: `JCR ${year} 各学科分区不同，请按学科选择。${quote}` };
  const source = reportSource(report);
  return { row: { name: 'JCR 分区', value: ranks[0].quartile, year: String(year), quote, source } };
}

export interface LookupResult {
  suggestions: FieldSuggestion[];
  notices: string[];
  canonical?: string;
  journal?: boolean;
  incomplete?: boolean;
}

export async function lookupOfficial(venue: string, evidence: VenueEvidence, ccf: boolean, jcr: boolean,
  online: boolean, authorized: boolean, indexing = false): Promise<LookupResult> {
  const result: LookupResult = { suggestions: [], notices: [] };
  if (excludedVenue(venue, evidence)) {
    result.notices.push('预印本、附属会议及非正式长文不套用主会评级。');
    return result;
  }
  let journalName = venue;
  const issn = formatIssn(evidence.issn);
  if (evidence.type === '期刊' || issn) result.journal = true;
  if (evidence.type === '会议' || /\b(?:conference|symposium|proceedings)\b/i.test(venue)) result.journal = false;
  if (ccf || jcr || indexing) {
    const directory = await currentDirectory(online).catch(() => undefined);
    const row = directory && matchVenue(directory, venue, evidence);
    if (row && directory) {
      result.journal = row.kind === '期刊';
      journalName = fullName(row);
      result.canonical = unambiguousLabel(directory,row);
      if (ccf) result.suggestions.push({
        name: 'CCF 等级', value: row.grade, year: String(directory.year), source: ccfSource,
        quote: `${row.area} · ${row.kind} · ${row.name} · ${row.grade} 类（第 ${row.page} 页）`,
      });
    } else if (ccf) {
      if (directory) result.notices.push(`CCF ${directory.year} 未唯一匹配该刊会。`);
      else {
        result.incomplete = true;
        result.notices.push(catalog ? `CCF 目录更新失败，已暂停使用旧版（${catalog.directory.year}）。` : 'CCF 正式目录暂不可用。');
      }
    }
  }
  if (mentionsWorkshop(venue,evidence)) result.journal = false;
  if ((jcr || indexing) && result.journal !== false && online) {
    if (!authorized) result.notices.push('如需 JCR 分区，请在设置中搜索「刊会评级」并配置 Clarivate Journals API 密钥。');
    else if (evidence.issn && !issn) result.notices.push('ISSN 格式或校验位有误，已跳过 JCR 查询。');
    else {
      try {
        const report = await latestJournal(journalName, issn);
        const { row, notice } = journalSuggestion(report);
        if (jcr && row) result.suggestions.push(row);
        if (jcr && notice) result.notices.push(notice);
        // A quartile is not proof of indexing. Require explicit edition evidence.
        const sci = report?.ranks.find(rank => /^SCIE?$/i.test(rank.edition?.trim() ?? ''));
        if (indexing && report && sci) result.suggestions.push({
          name: '收录情况', value: 'SCI', year: String(report.year),
          source: reportSource(report), quote: journalName + ' · ' + sci.category + ' · ' + sci.edition,
        });
      } catch (e) {
        result.incomplete = true;
        result.notices.push(typeof e === 'string' ? e : 'JCR 查询暂不可用。');
      }
    }
  }
  return result;
}
