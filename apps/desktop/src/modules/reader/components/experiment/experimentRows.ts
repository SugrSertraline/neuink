import { firstHtmlTable, isMarkdownTableSeparator, markdownTableCells, parseCsvRow } from '@/shared/lib/tableCells';

const MAX_COLUMNS = 64;
const MAX_ROWS = 500;
type Grid = { headers: string[]; rows: string[][] };

function htmlGrid(html: string): Grid | null {
  const table = firstHtmlTable(html);
  if (!table || table.querySelector('table,script,style') || table.rows.length > MAX_ROWS) return null;
  const grid: string[][] = [];
  let headings = Math.max(1, table.tHead?.rows.length ?? 0);
  let firstMerged = false;
  for (const [index, tr] of Array.from(table.rows).entries()) {
    if (tr.parentElement?.tagName === 'TFOOT') continue;
    const row = grid[index] ??= [];
    let col = 0;
    for (const cell of Array.from(tr.cells)) {
      while (row[col] !== undefined) col++;
      const { colSpan, rowSpan } = cell;
      if (!rowSpan || index + rowSpan > table.rows.length || col + colSpan > MAX_COLUMNS) return null;
      // Only headers can be repeated across columns. A merged result has no unique metric.
      if (!index && (colSpan > 1 || rowSpan > 1)) firstMerged = true;
      if (!index) headings = Math.max(headings, rowSpan);
      if (index >= headings && (colSpan > 1 || (rowSpan > 1 && col !== 0))) return null;
      cell.querySelectorAll('br').forEach(br => br.replaceWith(' '));
      // Superscript digits must not run into the measurement (90<sup>1</sup> ≠ 901).
      cell.querySelectorAll('sub,sup').forEach(node => node.replaceWith(' ' + node.textContent + ' '));
      const value = (cell.textContent ?? '').trim();
      for (let y = index; y < index + rowSpan; y++) {
        const target = grid[y] ??= [];
        for (let x = col; x < col + colSpan; x++) {
          if (target[x] !== undefined) return null;
          target[x] = value;
        }
      }
      col += colSpan;
    }
  }
  if (firstMerged && headings === 1 && grid[1]?.every(cell => !/^[+−-]?\d/.test(cell))) headings = 2;
  if (headings > 5 || grid.length < headings + 1) return null;
  if (grid.some(row => row.length !== grid[0].length || Object.keys(row).length !== row.length)) return null;
  const headers = Array.from({ length: grid[0].length }, (_, i) =>
    [...new Set(grid.slice(0, headings).map(row => row[i]).filter(Boolean))].join(' / '));
  return { headers, rows: grid.slice(headings) };
}

function textGrid(text: string): Grid | null {
  const lines = text.split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 2 || lines.length > MAX_ROWS) return null;
  const separator = lines.findIndex(line => line.includes('|') && isMarkdownTableSeparator(line));
  if (separator > 0 && lines[separator - 1].includes('|')) {
    const headers = markdownTableCells(lines[separator - 1]);
    const rows: string[][] = [];
    for (const line of lines.slice(separator + 1)) {
      if (!line.includes('|')) break;
      if (isMarkdownTableSeparator(line)) return null;
      rows.push(markdownTableCells(line));
    }
    return { headers, rows };
  }
  const tsv = lines.every(line => line.includes('\t'));
  if (!tsv && !lines.every(line => line.includes(','))) return null;
  const [headers, ...rows] = lines.map(line => tsv ? line.split('\t') : parseCsvRow(line));
  return { headers, rows };
}

function clean(cell: string) {
  return cell.replace(/\\(?:textbf|mathbf|mathrm|text|boldsymbol|underline)\{([^{}]*)\}/g, '$1')
    .replace(/\\pm\b/g, '±').replace(/\\%/g, '%').replace(/^[＊*$]+|[＊*$]+$/g, '')
    .replace(/−/g, '-').replace(/％/g, '%').replace(/\\[,;]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function sourceTableRows(text: string): Grid | null {
  if (!text || text.length > 150_000) return null;
  const grid = /<table\b/i.test(text) ? htmlGrid(text) : textGrid(text);
  if (!grid || grid.headers.length < 2 || grid.headers.length > MAX_COLUMNS || grid.rows.length < 1 ||
      grid.rows.some(row => row.length !== grid.headers.length)) return null;
  return grid;
}

export function experimentRows(text: string): Grid | null {
  const grid = sourceTableRows(text);
  if (!grid) return null;
  return { headers: grid.headers.map(clean), rows: grid.rows.map(row => row.map(clean)) };
}
