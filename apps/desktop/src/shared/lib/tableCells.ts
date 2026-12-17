export function isMarkdownTableSeparator(line: string) {
  const cells = markdownTableCells(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

export function markdownTableCells(line: string) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replace(/\\\|/g, '|').trim());
}

export function csvCellCount(line: string) {
  return parseCsvRow(line).length;
}

export function parseCsvRow(line: string) {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (character === ',' && !quoted) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += character;
  }
  cells.push(current.trim());
  return cells;
}

/** Read untrusted cells only from an inert template. Never attach its contents. */
export function firstHtmlTable(html: string | null) {
  if (!html || typeof document === 'undefined') {
    return null;
  }
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content.querySelector('table');
}
