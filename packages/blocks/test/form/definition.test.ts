// The form and detail blocks' definitions and the pure helpers behind them.
import { describe, expect, it } from 'vitest';
import { createRegistry, defineBlock, registerStandardBlocks, settingsJsonSchema } from '../../src';
import { detailBlock } from '../../src/blocks/detail/definition.ts';
import { formBlock } from '../../src/blocks/form/definition.ts';
import {
  changedPatch,
  createValues,
  differing,
  missingRequired,
  resolveRecordId,
  resolveSections,
} from '../../src/blocks/form/model.ts';
import { fieldOf } from '../../src/blocks/list/query.ts';
import { PRICE, QTY, SECRET, STATUS, TITLE, TYPE } from '../list/helpers.tsx';
import { formType, RECORD } from './helpers.tsx';

const scope = {
  user: { id: null },
  now: '2030-01-01T00:00:00.000Z',
  page: { item: RECORD },
};
const sections = [{ fields: [TITLE, QTY] }, { title: { en: 'More' }, fields: [PRICE, SECRET] }];
const editForm = {
  typeId: TYPE,
  mode: 'edit',
  recordId: { var: 'page.item' },
  sections,
};

describe('form and detail block definitions', () => {
  it('are standard blocks of the feature core with their events', () => {
    const registry = createRegistry();
    registerStandardBlocks(registry);
    expect(registry.get('form')).toBe(formBlock);
    expect(registry.get('detail')).toBe(detailBlock);
    expect(defineBlock(formBlock)).toBe(formBlock);
    expect(defineBlock(detailBlock)).toBe(detailBlock);
    expect(formBlock.feature).toBe('core');
    expect(detailBlock.feature).toBe('core');
    expect(formBlock.events).toEqual(['saved', 'cancelled']);
    expect(detailBlock.events).toEqual(['edit', 'deleted']);
  });

  it('fills defaults and refuses settings it cannot show', () => {
    const create = { typeId: TYPE, mode: 'create', sections: [{ fields: [TITLE] }] };
    expect(formBlock.settings.parse(create)).toEqual(create);
    expect(formBlock.settings.parse(editForm)).toEqual(editForm);
    const refused = [
      { ...create, typeId: 'x_item' },
      { ...create, mode: 'view' },
      { ...create, sections: [] },
      { ...create, sections: [{ fields: [] }] },
      { ...create, sections: [{ fields: [TITLE] }, { fields: [TITLE] }] },
      // edit mode (the default) needs the record id
      { typeId: TYPE, sections: [{ fields: [TITLE] }] },
      { ...editForm, recordId: { field: 'id' } },
      { ...editForm, recordId: 'abc' },
    ];
    for (const s of refused)
      expect(formBlock.settings.safeParse(s).success, JSON.stringify(s)).toBe(false);
    const detail = { typeId: TYPE, recordId: { var: 'page.item' }, sections };
    expect(detailBlock.settings.parse(detail)).toEqual(detail);
    expect(detailBlock.settings.safeParse({ typeId: TYPE, sections }).success).toBe(false);
  });

  it('labels every setting for the generated form', () => {
    for (const [block, name] of [
      [formBlock, 'form'],
      [detailBlock, 'detail'],
    ] as const) {
      const schema = settingsJsonSchema(block) as {
        properties: Record<string, Record<string, unknown>>;
      };
      for (const [key, prop] of Object.entries(schema.properties)) {
        expect(prop['x-label'], key).toBe(`records:${name}.settings.${key}`);
        expect(typeof prop.title, key).toBe('string');
      }
      expect(schema.properties.typeId?.['x-widget']).toBe('recordType');
    }
  });

  it('takes at most three sources of copied values, each target once per source', () => {
    const create = { typeId: TYPE, mode: 'create', sections: [{ fields: [TITLE] }] };
    const source = { typeId: TYPE, recordId: { var: 'page.item' } };
    const pair = { from: QTY, to: TITLE };
    const copy = { ...source, fields: [pair] };
    const ok = { ...create, copyFrom: [copy, copy, copy] };
    expect(formBlock.settings.parse(ok)).toEqual(ok);
    const many = Array.from({ length: 31 }, (_, i) => ({
      from: QTY,
      to: `0190a2c4-0000-7000-8000-${String(i).padStart(12, '1')}`,
    }));
    const refused = [
      [copy, copy, copy, copy],
      [{ ...source, fields: [] }],
      [{ ...source, fields: many }],
      [{ ...source, fields: [pair, pair] }],
      [{ ...source, fields: [{ from: 'title', to: TITLE }] }],
      [{ typeId: TYPE, fields: [pair] }],
    ];
    for (const copyFrom of refused) {
      expect(formBlock.settings.safeParse({ ...create, copyFrom }).success).toBe(false);
    }
    expect(
      formBlock.data?.(formBlock.settings.parse({ ...create, copyFrom: [copy] }), scope),
    ).toEqual([{ source: 'records', kind: 'record', typeId: TYPE, id: RECORD }]);
    expect(formBlock.version).toBe(1);
  });

  it('declares the record it reads: only in edit mode, only with a usable id', () => {
    expect(formBlock.data?.(formBlock.settings.parse(editForm), scope)).toEqual([
      { source: 'records', kind: 'record', typeId: TYPE, id: RECORD },
    ]);
    const create = formBlock.settings.parse({ ...editForm, mode: 'create' });
    expect(formBlock.data?.(create, scope)).toEqual([]);
    expect(formBlock.data?.(formBlock.settings.parse(editForm), { ...scope, page: {} })).toEqual(
      [],
    );
    expect(
      detailBlock.data?.(
        detailBlock.settings.parse({ typeId: TYPE, recordId: { value: RECORD }, sections }),
        scope,
      ),
    ).toEqual([{ source: 'records', kind: 'record', typeId: TYPE, id: RECORD }]);
  });
});

describe('form helpers', () => {
  it('resolves the record id from a value or a page variable, and from nothing else', () => {
    expect(resolveRecordId({ var: 'page.item' }, scope)).toBe(RECORD);
    expect(resolveRecordId({ value: RECORD }, scope)).toBe(RECORD);
    expect(resolveRecordId({ var: 'page.other' }, scope)).toBeNull();
    expect(resolveRecordId({ value: 'not an id' }, scope)).toBeNull();
    expect(resolveRecordId(undefined, scope)).toBeNull();
  });

  it('leaves out fields the user does not see and sections left empty', () => {
    const type = formType();
    const shown = resolveSections(type, sections, true);
    expect(shown.map((s) => s.fields.map((f) => f.ref))).toEqual([[TITLE, QTY], [PRICE]]);
    expect(shown[1]?.title).toEqual({ en: 'More' });
    expect(resolveSections(type, [{ fields: [SECRET] }], true)).toEqual([]);
    // A form edits custom fields only; a detail view may show system fields.
    expect(resolveSections(type, [{ fields: ['id', TITLE] }], true)[0]?.fields).toHaveLength(1);
    expect(resolveSections(type, [{ fields: ['id', TITLE] }], false)[0]?.fields).toHaveLength(2);
  });

  it('sends only the fields that changed, and clears with null', () => {
    const base = { [TITLE]: 'A', [QTY]: 3 };
    expect(changedPatch(base, { [TITLE]: 'A', [QTY]: 4 })).toEqual({ [QTY]: 4 });
    expect(changedPatch(base, { [QTY]: null })).toEqual({ [QTY]: null });
    expect(changedPatch(base, { [PRICE]: null })).toEqual({});
    expect(changedPatch(base, {})).toEqual({});
    expect(createValues({ [TITLE]: 'A', [QTY]: null, [STATUS]: '' })).toEqual({ [TITLE]: 'A' });
  });

  it('finds the required fields without a value and the fields that differ after a conflict', () => {
    const fields = resolveSections(formType(), [{ fields: [TITLE, QTY] }], true)[0]?.fields ?? [];
    expect(missingRequired(fields, () => undefined)).toEqual([TITLE]);
    expect(missingRequired(fields, () => '')).toEqual([TITLE]);
    expect(missingRequired(fields, (id) => (id === TITLE ? 'x' : undefined))).toEqual([]);
    expect(fieldOf(formType(), TITLE)?.field.required).toBe(true);
    expect(differing({ [TITLE]: 'Mine', [QTY]: 3 }, { [TITLE]: 'Theirs', [QTY]: 3 })).toEqual([
      TITLE,
    ]);
    expect(differing({ [TITLE]: 'Same' }, { [TITLE]: 'Same' })).toEqual([]);
  });
});
