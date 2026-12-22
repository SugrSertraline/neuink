import type { Directory, DirectoryRow, VenueKind } from './ccfDirectory';

export interface VenueEvidence {
  type?: string;
  issn?: string;
  /** Only used locally for excluding non-main tracks, never sent to a search provider. */
  quote?: string;
}

const clean = (s: string) => s.normalize('NFKC').replace(/<\/?sup>/gi, '').replace(/(\d)\s+(st|nd|rd|th)\b/gi, '$1$2')
  .replace(/[–—‑]/g,'-').replace(/\s+/g,' ').trim();
const key = (s: string) => clean(s).toLowerCase().replace(/\bthe\b/g, '').replace(/[\s.,:/&'’()-]/g,'');
const ordinal = /^(?:(?:the\s+)?(?:(?:\d+(?:st|nd|rd|th))|(?:(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[- ])?(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth|fortieth|fiftieth|sixtieth|seventieth|eightieth|ninetieth))\s+|第\s*[\d一二三四五六七八九十百]+\s*届\s*)/i;
const nonMain = /\b(?:findings(?:\s+of)?|short papers?|demos?|demonstrations?|technical briefs?|summar(?:y|ies)|companion proceedings|journal track|doctoral consortium|posters? track)\b|短文集/i;
const workshop = /\bworkshops?\b|研讨会/i;
export const mentionsWorkshop = (raw: string, evidence: VenueEvidence) => workshop.test(raw) || workshop.test(evidence.quote ?? '');

export function excludedVenue(raw: string, evidence: VenueEvidence) {
  if (evidence.type && ['预印本','学位论文'].includes(evidence.type)) return true;
  return nonMain.test(clean(raw)) || nonMain.test(clean(evidence.quote ?? '')) ||
    /^(?:arxiv|biorxiv|medrxiv|ssrn)\b/i.test(raw);
}

function stripDate(text: string) {
  return text.replace(/^(?:19|20)\d\d(?:年|\s+)\s*/, '')
    .replace(/(?:[ '’\-]+(?:(?:19|20)?\d\d)|\s*\((?:19|20)\d\d\))$/,'').trim();
}
function conferenceName(raw: string) {
  const name = clean(raw).replace(/^proceedings\s+of\s+(?:the\s+)?/i,'')
    .replace(/,\s+[\p{L} .-]+(?:,\s+[\p{L} .-]+)?(?:\.\s*PMLR\s+\d+)?,\s*(?:19|20)\d\d\.?$/iu,'');
  return stripDate(stripDate(name).replace(ordinal,'').replace(/^annual\s+/i, ''));
}
const aliases: Record<string,string[]> = {
  SIGKDD: ['KDD'],
  NeurIPS: ['NIPS','Advances in Neural Information Processing Systems'],
  CVPR: ['IEEE/CVF Conference on Computer Vision and Pattern Recognition','IEEE Conference on Computer Vision and Pattern Recognition'],
  TEC: ['TEVC'],
};

function names(text: string) {
  return clean(text).split(/\s*\(原\s*/).map((s,i) => i ? s.replace(/\)$/,'').trim() : s);
}
export const canonicalName = (row: DirectoryRow) => names(row.short)[0] || names(row.name)[0];
export const fullName = (row: DirectoryRow) => names(row.name)[0];

const indexes = new WeakMap<Directory,Map<string, Set<DirectoryRow>>>();
function indexOf(directory: Directory) {
  const present = indexes.get(directory);
  if (present) return present;
  const index = new Map<string,Set<DirectoryRow>>();
  for (const row of directory.rows) {
    for (const alias of [...names(row.name), ...names(row.short), ...(aliases[canonicalName(row)] ?? [])]) {
      if (!alias) continue;
      const id = key(alias);
      const hits = index.get(id) ?? new Set();
      hits.add(row);
      index.set(id,hits);
    }
  }
  indexes.set(directory,index);
  return index;
}

export function matchVenue(directory: Directory, raw: string, evidence: VenueEvidence = {}) {
  if (excludedVenue(raw,evidence)) return;
  const index = indexOf(directory);
  const type = evidence.type;
  const kind: VenueKind | undefined = type === '会议' || type === '期刊' ? type :
    /^proceedings of\b|\bconference\b|\bsymposium\b/i.test(raw) ? '会议' : evidence.issn ? '期刊' : undefined;
  const found = new Set<DirectoryRow>();
  const lookup = (name: string, only?: VenueKind) => {
    for (const row of index.get(key(name)) ?? []) {
      if ((!only || only===row.kind) && (!kind || kind===row.kind)) found.add(row);
    }
  };
  lookup(raw);
  const name = conferenceName(raw);
  lookup(name, '会议');
  const pair = /^(.+?)\s*\(([^()]+)\)$/.exec(name);
  if (pair) {
    const main = index.get(key(conferenceName(pair[1])));
    const acronym = index.get(key(conferenceName(pair[2])));
    if (main && acronym) {
      for (const r of main) if (acronym.has(r) && (!kind || kind === r.kind)) found.add(r);
    }
  }
  const [first] = found;
  if (!first || (mentionsWorkshop(raw,evidence) && !workshop.test(first.name))) return;
  // One venue may appear in multiple areas. One acronym may also denote distinct venues.
  if ([...found].some(row => row.name !== first.name || row.kind !== first.kind || row.grade !== first.grade)) return;
  return first;
}

export function unambiguousLabel(directory: Directory, row: DirectoryRow) {
  const short = canonicalName(row);
  return matchVenue(directory, short)?.name === row.name ? short : fullName(row);
}

export function formatIssn(input = '') {
  const id = input.trim().toUpperCase().replace(/^ISSN\s*:?\s*/,'').replace('-','');
  if (!/^\d{7}[\dX]$/.test(id)) return '';
  const sum = [...id].reduce((n,c,i) => n + (c==='X'?10:Number(c))*(8-i),0);
  return sum % 11 === 0 ? id.slice(0,4)+'-'+id.slice(4) : '';
}
