// F-16 (docs/security/findings.json): FieldValue links a url value only when it starts with
// http:// or https://; stored values from imports or older data (javascript:, data:) show as text.
import { afterEach, describe, expect, it } from 'vitest';
import type { WidgetField } from '../../src';
import { BlockRuntimeContext, FieldValue } from '../../src';
import { fakeRuntime, type Mounted, mount } from '../contract/helpers';

const url: WidgetField = {
  id: '44444444-4444-4444-8444-444444444444',
  key: 'f',
  type: 'url',
};

let m: Mounted | undefined;
afterEach(() => {
  m?.unmount();
  m = undefined;
});

async function show(value: string): Promise<HTMLElement> {
  m = mount();
  await m.render(
    <BlockRuntimeContext.Provider value={fakeRuntime([])}>
      <FieldValue field={url} value={value} />
    </BlockRuntimeContext.Provider>,
  );
  return m.host;
}

describe('F-16: the url field refuses links that run code', () => {
  for (const value of ['javascript:alert(1)', ' javascript:alert(1)', 'data:text/html,x']) {
    it(`F-16: ${JSON.stringify(value)} renders no a element and shows the text`, async () => {
      const host = await show(value);
      expect(host.querySelector('a')).toBeNull();
      expect(host.textContent).toBe(value);
      expect(host.innerHTML).not.toMatch(/href/i);
    });
  }

  it('F-16: https://x.test still renders a link with rel noopener noreferrer', async () => {
    const host = await show('https://x.test');
    const link = host.querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://x.test');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
  });
});
