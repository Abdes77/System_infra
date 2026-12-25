// @vitest-environment node
// The text of a `legalEntity` value on paper (step T14FS03): the company's name by the print
// context's lookup, "Unknown company" through the real `records`-bound `t` for an id it does not
// know, and the id itself for a context without a lookup.
import { readFileSync } from 'node:fs';
import { initI18n } from '@erp/i18n';
import { describe, expect, it } from 'vitest';
import type { PrintContext } from '../../src';
import { entityText, type WidgetField } from '../../src/fields/format.ts';
import { printValue } from '../../src/fields/printValue.ts';

const ENTITY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const field: WidgetField = {
  id: '55555555-5555-4555-8555-555555555555',
  key: 'company',
  type: 'legalEntity',
};

/** The print context as the browser builds it: `t` of the catalog `records` of a real instance. */
async function context(lang: string, entity?: PrintContext['entity']): Promise<PrintContext> {
  const i18n = await initI18n({
    lang,
    fetcher: async (url) => {
      const name = url.split('/').pop() ?? '';
      const body = JSON.parse(readFileSync(`packages/i18n/locales/${name}`, 'utf8'));
      return { ok: true, json: async () => body };
    },
  });
  const t = i18n.getFixedT(null, 'records');
  return { lang, t: (key) => t(key), ...(entity ? { entity } : {}) } as PrintContext;
}

const names = (id: string) => (id === ENTITY ? 'Northwind BV' : undefined);

describe('entityText', () => {
  it('is the name, the unknown text, or the id without a lookup', () => {
    const unknown = () => 'nobody';
    expect(entityText(ENTITY, names, unknown)).toBe('Northwind BV');
    expect(entityText(OTHER, names, unknown)).toBe('nobody');
    expect(entityText(OTHER, undefined, unknown)).toBe(OTHER);
  });
});

describe('printValue of a legalEntity field', () => {
  it('prints the name of a known company', async () => {
    expect(printValue(field, ENTITY, await context('en', names))).toBe('Northwind BV');
  });

  it('prints money:unknownEntity of the catalog for an id the lookup does not know', async () => {
    expect(printValue(field, OTHER, await context('en', names))).toBe('Unknown company');
    const xb = printValue(field, OTHER, await context('ar-XB', names));
    expect(xb.startsWith('⟦')).toBe(true);
    expect(xb).not.toContain('money');
  });

  it('prints the id for a context built without a lookup, and the dash when empty', async () => {
    expect(printValue(field, ENTITY, await context('en'))).toBe(ENTITY);
    const ctx = await context('en', names);
    expect(printValue(field, null, ctx)).toBe(ctx.t('field.empty'));
  });
});
