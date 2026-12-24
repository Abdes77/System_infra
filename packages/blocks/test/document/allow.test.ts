// The wall of the document frame: what our builders write passes, everything else does not. The
// same corpus is read by Chromium itself in e2e/print/document-frame.spec.ts, which is the proof:
// the DOM of these tests parses some forms differently.
import { describe, expect, it } from 'vitest';
import { drawable, FRAME_POLICY, frameText, isAllowed } from '../../src/document/allow.ts';
import { built, hostile } from './corpus.ts';

describe('the final text', () => {
  const html = '<!doctype html>\n<html lang="ar" dir="rtl"><head></head><body>x</body></html>';

  it('has one doctype and right after it the policy of the frame', () => {
    const text = frameText(html);
    expect(text).toBe(
      `<!doctype html><meta http-equiv="Content-Security-Policy" content="${FRAME_POLICY}">\n${html.slice(16)}`,
    );
    expect(frameText(`  <!DOCTYPE HTML>x`)).not.toMatch(/doctype.*doctype/i);
    for (const part of [
      "default-src 'none'",
      'img-src data:',
      "form-action 'none'",
      "base-uri 'none'",
    ]) {
      expect(FRAME_POLICY).toContain(part);
    }
  });

  it('counts this sheet as page 1 of a number not known here', () => {
    const footer = 'Page <span class="pageNumber"></span> of <span class="totalPages"></span>';
    expect(frameText(footer)).toContain(
      'Page <span class="pageNumber">1</span> of <span class="totalPages">…</span>',
    );
  });

  it('makes a document that scrolls a stop of the Tab key, with a ring in the frame', () => {
    const text = frameText(html, true);
    expect(text).toContain('<body tabindex="0">');
    expect(text.indexOf('<style>body:focus-visible')).toBeGreaterThan(text.indexOf(FRAME_POLICY));
    expect(frameText(html)).not.toMatch(/tabindex|focus-visible/);
  });
});

describe('what our builders write', () => {
  it.each(built())('is drawn: %s', (_name, html) => {
    expect(drawable(html)).toBe(frameText(html));
    expect(drawable(html, true)).toBe(frameText(html, true));
  });
});

describe('everything else', () => {
  it.each(hostile({ tricks: false }))('is not drawn: %s', (_name, html) => {
    expect(drawable(html)).toBeNull();
    expect(drawable(html, true)).toBeNull();
  });

  it('is not drawn when the text cannot be read', () => {
    const before = globalThis.DOMParser;
    try {
      globalThis.DOMParser = class {
        parseFromString(): never {
          throw new Error('no parser');
        }
      } as unknown as typeof DOMParser;
      expect(isAllowed('<p>x</p>')).toBe(false);
    } finally {
      globalThis.DOMParser = before;
    }
  });
});
