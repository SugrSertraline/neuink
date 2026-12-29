export type VenueKind = '期刊' | '会议';
export type DirectoryRow = { kind: VenueKind; grade: string; short: string; name: string; area: string; page: number };
export type Directory = { year: number; rows: DirectoryRow[] };
type Text = [x: number, y: number, width: number, text: string];
type Box = [left: number, top: number, right: number, bottom: number];
export type TablePage = { height: number; items: Text[]; lines: Box[] };

function textInCell(items: Text[], [left, top, right, bottom]: Box, height: number) {
  return items.filter(([x,y,w]) => x + w/2 > left && x + w/2 < right && height-y > top && height-y < bottom)
    .map(v => v[3]).join(' ').replace(/\s+/g, ' ').trim();
}

// Preserve table cells. A nearest substring search can silently assign a neighbouring rank.
export function parseDirectory(pages: TablePage[]): Directory {
  const cover = pages[0]?.items.map(t => t[3]).join('').replace(/\s/g, '') ?? '';
  const year = Number(/目录[（(](20\d\d)年[）)]/.exec(cover)?.[1]);
  if (!cover.includes('中国计算机学会推荐国际学术会议和期刊目录') || !year || year > new Date().getFullYear())
    throw new Error('无法核实 CCF 正式目录年份');
  let kind: VenueKind | undefined, grade = '', area = '', ordinal = 0;
  const rows: DirectoryRow[] = [];
  const invalid = (page: number) => new Error(`CCF 第${page} 页表格结构已变化`);
  for (const [index,{ items, lines, height }] of pages.entries()) {
    if (!index) continue;
    const heading = items.find(t => /学会推荐国际学术(期刊|会议)$/.test(t[3]));
    if (heading) {
      kind = heading[3].endsWith('期刊') ? '期刊' : '会议';
      const areaLine = items.find(t => /^[（(]/.test(t[3]) && t[1] > heading[1]-80 && t[1] < heading[1]);
      area = areaLine ? items.filter(t => Math.abs(t[1]-areaLine[1]) < 2).map(t => t[3]).join('').replace(/[（）()\s]/g,'') : '';
      grade = '';
    }
    const number = items.find(t => /^[一二三]、/.test(t[3]));
    if (number) {
      const title = items.filter(t => Math.abs(t[1]-number[1]) < 2).map(t => t[3]).join('').replace(/\s/g,'');
      grade = /^[一二三]、([ABC])类$/.exec(title)?.[1] ?? '';
      ordinal = 0;
    }
    const anchors = items.filter(([x,,,s]) => x > 40 && x < 110 && /^\d+$/.test(s));
    if (!kind || !grade || !area || !anchors.length) throw invalid(index+1);
    for (const [,y,,serial] of anchors) {
      if (Number(serial) !== ++ordinal) throw invalid(index+1);
      const cells = lines.filter(([l,t,r,b]) => l>35 && t<height-y && b>height-y && b-t>10 && b-t<72 && r-l>22 && r-l<365);
      const full = cells.find(([l,,r]) => l>150 && l<245 && r>380);
      const abbr = cells.find(([l,,r]) => l>105 && l<150 && r<245);
      const name = full && textInCell(items, full, height);
      const short = abbr ? textInCell(items, abbr, height).replace(/- /g,'-') : '';
      if (!name || name.length>256 || short.length>75) throw invalid(index+1);
      rows.push({ kind, grade, area, page: index+1, name, short });
    }
  }
  const sections = new Set(rows.map(row => [row.area,row.kind,row.grade].join('|')));
  if (rows.length < 500 || sections.size < 60) throw new Error('CCF 目录不完整');
  return { year, rows };
}

export async function readDirectory(bytes: ArrayBuffer) {
  const [pdf, { default: Worker }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?worker')]);
  const port = new Worker();
  const worker = pdf.PDFWorker.create({ port });
  const loading = pdf.getDocument({ data: new Uint8Array(bytes), worker, useSystemFonts: false, disableFontFace: true });
  try {
    const doc = await loading.promise;
    if (doc.numPages > 160) throw new Error('CCF 目录页数异常');
    const pages: TablePage[] = [];
    for (let i=1; i<=doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const ops = await page.getOperatorList();
      const items: Text[] = [];
      for (const run of content.items) {
        if ('str' in run && run.str.trim()) items.push([run.transform[4], run.transform[5], run.width, run.str.trim()]);
      }
      const lines: Box[] = [];
      ops.fnArray.forEach((op, j) => {
        const bounds = op === pdf.OPS.constructPath && ops.argsArray[j]?.[2];
        if (bounds?.length === 4) lines.push(bounds);
      });
      pages.push({ height: page.view[3], items, lines });
      page.cleanup();
    }
    return parseDirectory(pages);
  } finally {
    try { await loading.destroy(); } finally { worker.destroy(); port.terminate(); }
  }
}
