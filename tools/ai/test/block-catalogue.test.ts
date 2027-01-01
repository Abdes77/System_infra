// The generated block catalogue (pnpm ai:catalogue): its shape, that the committed file is the fresh
// run, and that the file loads as a JSON module the way packages/server imports it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import catalogue from '../../../packages/server/src/ai/block-catalogue.json' with { type: 'json' };
import { buildCatalogue, CATALOGUE_FILE, catalogueText } from '../block-catalogue.ts';

const STANDARD = [
  'board',
  'button',
  'calendar',
  'chart',
  'chat',
  'datasource.table',
  'detail',
  'email.document',
  'figure',
  'form',
  'inboxConversation',
  'inboxLeads',
  'list',
  'meetings',
  'module_panels',
  'print.barcode',
  'print.button',
  'print.columns',
  'print.divider',
  'print.document',
  'print.field',
  'print.fields',
  'print.image',
  'print.lines',
  'print.pageBreak',
  'print.pageNumber',
  'print.spacer',
  'print.text',
  'print.totals',
  'print.value',
  'report.chart',
  'report.compare',
  'report.export',
  'report.list',
  'report.params',
  'report.pivot',
  'report.table',
  'settings',
  'tabs',
  'text',
  'timeline',
];

describe('block catalogue', () => {
  it('holds the 26 standard types and the 13 inner print blocks, sorted, each with feature, version, title and settings', () => {
    const list = buildCatalogue();
    expect(list.map((e) => e.type)).toEqual(STANDARD);
    for (const e of list) {
      expect(e.feature).toMatch(/\S/);
      expect(Number.isInteger(e.version) && e.version >= 1).toBe(true);
      expect(e.title).toMatch(/\S/);
      expect(e.settings).toMatchObject({ type: 'object' });
    }
    expect(list.find((e) => e.type === 'list')?.title).toBe('List');
    // A dotted type finds its name, flat or nested.
    expect(list.find((e) => e.type === 'datasource.table')?.title).toBe('Table of outside data');
    expect(list.find((e) => e.type === 'print.button')?.title).toBe('Print button');
    expect(list.find((e) => e.type === 'print.field')?.title).toBe('Field');
    expect(list.find((e) => e.type === 'email.document')?.title).toBe('E-mail');
    expect(list.find((e) => e.type === 'report.table')?.title).toBe('Report table');
    expect(list.find((e) => e.type === 'report.params')?.title).toBe('Report filters');
    expect(list.find((e) => e.type === 'report.export')?.title).toBe('Report export');
    expect(list.find((e) => e.type === 'report.compare')?.title).toBe('Report comparison');
    expect(list.find((e) => e.type === 'report.pivot')?.title).toBe('Report cross table');
    expect(list.find((e) => e.type === 'report.chart')?.title).toBe('Report chart');
    expect(list.find((e) => e.type === 'report.list')?.title).toBe('Report list');
  });

  it('names the child lists of a block with slots', () => {
    const list = buildCatalogue();
    expect(list.filter((e) => e.slots !== undefined).map((e) => e.type)).toEqual([
      'email.document',
      'figure',
      'inboxConversation',
      'print.columns',
      'print.document',
      'text',
    ]);
    expect(list.find((e) => e.type === 'print.columns')?.slots).toEqual(['c1', 'c2', 'c3']);
    expect(list.find((e) => e.type === 'email.document')?.slots).toEqual(['body']);
    expect(list.find((e) => e.type === 'print.document')?.slots).toEqual([
      'header',
      'body',
      'footer',
    ]);
    expect(list.find((e) => e.type === 'inboxConversation')?.slots).toEqual(['subject']);
    expect(list.find((e) => e.type === 'text')?.slots).toBe('children');
    expect(list.find((e) => e.type === 'button')).not.toHaveProperty('slots');
  });

  it('is deterministic: two-space JSON, a trailing newline, no paths', () => {
    const text = catalogueText();
    expect(text).toBe(catalogueText());
    expect(text.endsWith('}\n]\n')).toBe(true);
    expect(text).toBe(`${JSON.stringify(JSON.parse(text), null, 2)}\n`);
    expect(text).not.toMatch(/\/home\/|node_modules/);
  });

  it('is the committed file, byte for byte, and loads as a JSON module', () => {
    expect(readFileSync(CATALOGUE_FILE, 'utf8')).toBe(catalogueText());
    expect(catalogue.map((e) => e.type)).toEqual(STANDARD);
  });
});
