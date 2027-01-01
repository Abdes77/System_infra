// The `print` of the detail and text blocks: plain data for the print renderer, from the fields
// the user sees only. Blocks without `print` have none, and the renderer skips them.
import { describe, expect, it } from 'vitest';
import { createRegistry, type PrintContext, registerStandardBlocks } from '../../src';
import { detailSettings } from '../../src/blocks/detail/settings.ts';
import { itemType, PRICE, QTY, row, SECRET, STATUS, TITLE, TYPE } from '../list/helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);

const record = { ...row(3), values: { ...row(3).values, [SECRET]: 'TOP-SECRET-VALUE' } };
const ctx: PrintContext = {
  lang: 'en',
  scope: { user: { id: null }, now: '2030-01-01T00:00:00.000Z', page: {}, vars: {} },
  recordTypes: [itemType()],
  record: (typeId, id) => (typeId === TYPE && id === record.id ? record : null),
  label: () => undefined,
  t: (key) => ({ 'field.empty': '—', 'list.system.createdAt': 'Created' })[key] ?? key,
};
const props = (settings: unknown) => ({
  id: 'b1',
  settings: detailSettings.parse(settings),
  emit: () => undefined,
});
const detail = await registry.get('detail')?.lazyPrint?.();

describe('detail print', () => {
  it('prints section titles, labels and values by field type', () => {
    const node = detail?.print(
      props({
        typeId: TYPE,
        recordId: { value: record.id },
        sections: [{ title: { en: 'Main' }, fields: [TITLE, QTY, PRICE, STATUS, 'createdAt'] }],
      }),
      ctx,
    );
    expect(node).toEqual({
      kind: 'stack',
      children: [
        { kind: 'text', text: 'Main', style: 'heading' },
        { kind: 'field', label: 'Title', value: 'Item 3' },
        { kind: 'field', label: 'Quantity', value: '3' },
        { kind: 'field', label: 'Price', value: '€30.00' },
        { kind: 'field', label: 'Status', value: 'Open' },
        { kind: 'field', label: 'Created', value: expect.stringContaining('2030') },
      ],
    });
  });

  it('leaves out a field the user does not see, and its value', () => {
    const node = detail?.print(
      props({
        typeId: TYPE,
        recordId: { value: record.id },
        sections: [{ fields: [TITLE] }, { title: { en: 'Hidden' }, fields: [SECRET] }],
      }),
      ctx,
    );
    const json = JSON.stringify(node);
    expect(json).not.toContain('TOP-SECRET-VALUE');
    expect(json).not.toContain('Hidden');
    expect(json).toContain('Item 3');
  });

  it('prints nothing when the record was not loaded', () => {
    const node = detail?.print(
      props({ typeId: TYPE, recordId: { value: row(9).id }, sections: [{ fields: [TITLE] }] }),
      ctx,
    );
    expect(node).toEqual({ kind: 'stack', children: [] });
  });
});

describe('print in the standard blocks', () => {
  it('is defined by detail and text, and left out by blocks without a print layout', () => {
    const withPrint = registry
      .list()
      .filter((b) => b.print ?? b.lazyPrint)
      .map((b) => b.type)
      .sort();
    expect(withPrint).toEqual(['calendar', 'detail', 'text']);
    expect(registry.get('list')?.print).toBeUndefined();
    expect(registry.get('list')?.lazyPrint).toBeUndefined();
  });
});
