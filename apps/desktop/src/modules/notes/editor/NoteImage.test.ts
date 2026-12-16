// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { Markdown } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';
import { afterEach, expect, it, vi } from 'vitest';
import { NoteImage, noteImageWidth } from './NoteImage';
import { copyNoteImage } from './noteImageClipboard';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('round-trips quotes and special characters without embedding an absolute path or losing layout', () => {
  const attrs = { src: 'assets/A&B.png', alt: 'A & B "图" <1> ]', title: 'He said "hi"', width: 55, alignment: 'right' };
  const editor = new Editor({ extensions: [StarterKit, NoteImage, Markdown],
    content: { type: 'doc', content: [{ type: 'image', attrs }] } });
  try {
    const saved = editor.getMarkdown();
    expect(saved).toContain('assets/A&amp;B.png');
    editor.commands.setContent(saved, { contentType: 'markdown' });
    expect(editor.state.doc.firstChild?.attrs).toMatchObject(attrs);
    expect(noteImageWidth('not a number')).toBe(100);
  } finally { editor.destroy(); }
});

it('copies PNG pixels at natural dimensions and reports a blocked clipboard', async () => {
  const image = document.createElement('img');
  Object.defineProperties(image, { decode: { value: async () => {} },
    naturalWidth: { value: 420 }, naturalHeight: { value: 200 } });
  image.src = 'data:image/png;base64,YQ==';
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb, type) {
    expect([this.width, this.height, type]).toEqual([420, 200, 'image/png']);
    cb(new Blob(['png'], { type }));
  });
  vi.stubGlobal('ClipboardItem', class {
    constructor(public data: Record<string, Promise<Blob>>) {}
  });
  const write = vi.fn(async ([item]) => { expect((await item.data['image/png']).type).toBe('image/png'); });
  vi.stubGlobal('navigator', { clipboard: { write } });
  const notify = vi.fn(() => 'toast');
  await copyNoteImage(image, notify);
  expect(drawImage).toHaveBeenCalledWith(image, 0, 0);
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
  write.mockRejectedValueOnce(new Error('denied'));
  await copyNoteImage(image, notify);
  expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'danger' }));
});
