import { splitAcademicSentences } from '../../translation/sentenceAlignment';

/** Work on rendered source text so inline markup and the browser selection stay intact. */
export function reflowSentence(range: Range): Range | undefined {
  const node = range.startContainer;
  const paragraph = (node instanceof Element ? node : node.parentElement)?.closest('p');
  if (!paragraph || !paragraph.contains(range.endContainer) ||
      !paragraph.closest('[data-reflow-body="paragraph"][data-reading-selection-source]') ||
      !paragraph.closest('[data-reflow-original], [data-reading-sentence-index][lang="en"]') ||
      paragraph.querySelector('.katex, math, img, br, [aria-hidden="true"]')) return;
  const before = document.createRange();
  before.selectNodeContents(paragraph);
  before.setEnd(node, range.startOffset);
  const start = before.toString().length;
  const end = start + range.toString().length;
  const text = paragraph.textContent ?? '';
  let offset = 0;
  for (const sentence of splitAcademicSentences(text, /[。！？]/.test(text))) {
    const left = text.indexOf(sentence, offset);
    const right = left + sentence.length;
    if (left < 0 || left > start) return;
    offset = right;
    if (end > right || (range.collapsed && start === right && right < text.length)) continue;
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    const result = document.createRange();
    let position = 0;
    for (let item = walker.nextNode(); item; item = walker.nextNode()) {
      const next = position + (item.textContent?.length ?? 0);
      if (left >= position && left < next) result.setStart(item, left - position);
      if (right <= next) {
        result.setEnd(item, right - position);
        return result;
      }
      position = next;
    }
  }
}
