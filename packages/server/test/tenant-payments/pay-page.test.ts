// The small page of a pay address (step TWS9S12; autobuild/SPEC.md Q45.904): one sentence and the
// way back, in the reader's language, without style or script, and everything in it escaped.
import { describe, expect, it } from 'vitest';
import en from '../../src/tenant-payments/locales/en.json' with { type: 'json' };
import { type PayPage, type PayPageTexts, payPage } from '../../src/tenant-payments/pay-page.ts';

const base: PayPage = {
  why: 'late',
  status: 200,
  cancelUrl: 'https://shop.example.test/basket',
  acceptLanguage: null,
};
const texts = (mark: string): PayPageTexts => ({
  title: `${mark} title`,
  back: `${mark} back`,
  why: Object.fromEntries(
    Object.keys(en.why).map((why) => [why, `${mark} ${why}`]),
  ) as PayPageTexts['why'],
});
const catalogs = { en: texts('en'), sv: texts('sv'), ar: texts('ar') };
/** The language, the direction and the sentence of a page. */
async function read(acceptLanguage: string | null) {
  const res = payPage({ ...base, acceptLanguage }, catalogs);
  const html = await res.text();
  const [, lang, dir] = /<html lang="([^"]*)" dir="([^"]*)">/.exec(html) ?? [];
  const sentence = /<p>(\w+ late)<\/p>/.exec(html)?.[1];
  return [res.headers.get('content-language'), lang, dir, sentence];
}

describe('payPage', () => {
  it('has one sentence for each case, and each its own words where they differ', async () => {
    for (const [why, sentence] of Object.entries(en.why)) {
      const html = await payPage({ ...base, why: why as PayPage['why'] }).text();
      expect(html).toContain(`<p>${sentence}</p>`);
      expect(sentence).toMatch(/^[A-Z][^.]*\.$/);
    }
  });

  it.each<[string | null, string, string]>([
    [null, 'en', 'ltr'],
    ['', 'en', 'ltr'],
    ['sv', 'sv', 'ltr'],
    ['sv-SE,sv;q=0.9,en;q=0.8', 'sv', 'ltr'],
    ['AR-eg', 'ar', 'rtl'],
    ['fi, ar;q=0.5', 'ar', 'rtl'],
    ['fi', 'en', 'ltr'],
    ['*', 'en', 'ltr'],
    ['constructor, __proto__', 'en', 'ltr'],
    ['"><script>alert(1)</script>', 'en', 'ltr'],
  ])('speaks the language of `%s`: %s, %s', async (header, lang, dir) => {
    expect(await read(header)).toEqual([lang, lang, dir, `${lang} late`]);
  });

  it('escapes what is stored and what the catalog says', async () => {
    const cancelUrl = `https://shop.example.test/?a=1&b='"><script>alert(1)</script>`;
    const loud = { en: { ...texts('<b>&'), title: '</title><script>' } };
    const html = await payPage({ ...base, cancelUrl }, loud).text();
    expect(html).toContain(
      'href="https://shop.example.test/?a=1&amp;b=&#39;&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"',
    );
    expect(html).toContain('<title>&lt;/title&gt;&lt;script&gt;</title>');
    expect(html).toContain('<p>&lt;b&gt;&amp; late</p>');
    expect(html).not.toMatch(/<script|<b>|<style|\son\w+=|\sstyle=/);
  });

  it('forbids everything it does not have, and says when to come back', () => {
    const res = payPage({ ...base, why: 'unavailable', status: 503, retryAfter: 5 });
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('5');
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('content-security-policy')).toMatch(/^default-src 'none';/);
    expect(payPage(base).headers.get('retry-after')).toBeNull();
  });

  it('has no link where the payment is not known', async () => {
    const html = await payPage({ ...base, why: 'busy', status: 429, cancelUrl: null }).text();
    expect(html).not.toContain('<a');
    expect(html).toContain(en.why.busy);
  });
});
