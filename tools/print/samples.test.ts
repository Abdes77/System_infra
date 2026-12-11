// The print template samples of `pnpm print:samples` (T10AS13), built to HTML only: no renderer.
import { describe, expect, it } from 'vitest';
import {
  buildTemplateSample,
  LANGS,
  SAMPLE_RECORD_NAMES,
  templateNames,
} from './samples/build.mjs';

describe('print template samples', () => {
  it('has at least the three templates', () => {
    expect(templateNames()).toEqual(
      expect.arrayContaining(['invoice-like', 'letter', 'record-card']),
    );
  });

  for (const name of templateNames()) {
    for (const lang of LANGS) {
      describe(`${name} in ${lang}`, () => {
        const sample = buildTemplateSample(name, lang);

        it('prints the record, in the direction of the language, with no left-out block', () => {
          expect(sample.html).toContain(SAMPLE_RECORD_NAMES[lang]);
          expect(sample.html).toContain(lang === 'ar' ? 'dir="rtl"' : 'dir="ltr"');
          expect(sample.notices).toEqual([]);
        });
      });
    }
  }

  it('prints the total of invoice-like in two currencies', () => {
    for (const lang of LANGS) {
      const html = buildTemplateSample('invoice-like', lang).html;
      // The foot of the lines table: the Total row has one line per currency (EUR 2,800.00 and
      // USD 752.50, the sums of the 25 lines' amounts), never added across currencies.
      const foot = /<tfoot>([\s\S]*?)<\/tfoot>/.exec(html)?.[1] ?? '';
      const footRows = foot.split('</tr>').filter((r) => r.includes('<td'));
      const moneyRows = footRows.filter((r) => /2,800\.00|752\.50/.test(r));
      expect(moneyRows).toHaveLength(2);
      expect(moneyRows[0]).toMatch(/2,800\.00/);
      expect(moneyRows[0]).toContain('€');
      expect(moneyRows[1]).toMatch(/752\.50/);
      expect(moneyRows[1]).toMatch(/\$|USD/);
      // Every line has its amount cell filled (the formula column).
      const body = /<tbody>([\s\S]*?)<\/tbody>/.exec(html)?.[1] ?? '';
      const rows = body.split('</tr>').filter((r) => r.includes('<td'));
      expect(rows).toHaveLength(25);
      for (const row of rows) expect(row).not.toMatch(/<td[^>]*><\/td>\s*$/);
    }
  });

  it('prints every field type on the record card and two pages of the letter', () => {
    const card = buildTemplateSample('record-card', 'en').html;
    for (const text of ['Dana Smith', 'dana@example.com', 'Harbour Campus', 'Open', 'Yes']) {
      expect(card).toContain(text);
    }
    expect(buildTemplateSample('letter', 'en').html).toMatch(/page-break|break-after|break-before/);
  });
});
