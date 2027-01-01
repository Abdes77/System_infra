// The document frame draws exactly the text that was read, or the error text.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { frameText } from '../../src/document/allow.ts';
import { DocumentFrame } from '../../src/document/DocumentFrame.tsx';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { built, hostile } from './corpus.ts';

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  print: { preview: { refused: string } };
};

let view: Mounted;
beforeEach(() => {
  view = mount();
});
afterEach(() => view.unmount());

const draw = (html: string) =>
  view.render(<DocumentFrame html={html} title="Document" widthPx={600} heightPx={800} />);

describe('DocumentFrame', () => {
  it('draws the text it read, shut in, at the size it was given', async () => {
    for (const [name, html] of built().filter(([n]) => /^(everyKind|hostile texts)/.test(n))) {
      await draw(html);
      const frame = view.host.querySelector('iframe');
      expect(frame?.getAttribute('srcdoc'), name).toBe(frameText(html, true));
      expect(frame?.getAttribute('sandbox')).toBe('');
      expect(frame?.hasAttribute('allow')).toBe(false);
      expect(frame?.getAttribute('title')).toBe('Document');
      expect([frame?.getAttribute('width'), frame?.getAttribute('height')]).toEqual(['600', '800']);
    }
  });

  it('shows the error text instead of a hostile document, and nothing of it', async () => {
    for (const [name, html] of hostile({ tricks: false })) {
      await draw(html);
      expect(view.host.querySelector('iframe'), name).toBeNull();
      expect(view.host.textContent, name).toBe(en.print.preview.refused);
    }
  });
});
