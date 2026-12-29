// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';

import {
  fileToBase64,
  imagesFromTransfer,
  imageAltFromPath
} from './useMarkdownNoteImages';

describe('Markdown note image input', () => {
  it('prefers an image file and ignores non-image clipboard files', () => {
    const textFile = new File(['notes'], 'notes.txt', { type: 'text/plain' });
    const imageFile = new File(['pixels'], 'figure.png', { type: 'image/png' });
    const clipboard = {
      files: [textFile, imageFile],
      items: []
    } as unknown as DataTransfer;

    expect(imagesFromTransfer(clipboard)).toEqual([imageFile]);
    expect(imagesFromTransfer(null)).toEqual([]);
  });

  it('preserves image order without duplicating files exposed as both items and files', () => {
    const first = new File(['pixels'], 'a.png', { type: 'image/png' });
    const second = new File(['pixels'], 'b.JPG');
    expect(imagesFromTransfer({ files: [first, second], items: [{ kind: 'file', getAsFile: () => first }] } as unknown as DataTransfer))
      .toEqual([first, second]);
  });

  it('falls back to image clipboard items when the file list is empty', () => {
    const imageFile = new File(['pixels'], 'clipboard.webp', { type: 'image/webp' });
    const clipboard = {
      files: [],
      items: [
        { kind: 'string', type: 'text/plain', getAsFile: () => null },
        { kind: 'file', type: 'image/webp', getAsFile: () => imageFile }
      ]
    } as unknown as DataTransfer;

    expect(imagesFromTransfer(clipboard)).toEqual([imageFile]);
  });

  it('creates readable alt text for both Windows and POSIX paths', () => {
    expect(imageAltFromPath('C:\\papers\\result_chart-01.png')).toBe('result chart 01');
    expect(imageAltFromPath('/tmp/diagram.svg')).toBe('diagram');
  });

  it('encodes binary clipboard data without corrupting chunk boundaries', async () => {
    const bytes = new Uint8Array(0x8000 + 3);
    bytes[0] = 1;
    bytes[0x8000] = 2;
    bytes[0x8001] = 3;
    bytes[0x8002] = 255;
    const file = new File([bytes], 'large.png', { type: 'image/png' });
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => bytes.buffer
    });

    expect(await fileToBase64(file)).toBe(window.btoa(String.fromCharCode(...bytes)));
  });
});
