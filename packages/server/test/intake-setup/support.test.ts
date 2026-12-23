// The helpers the later tests of this folder stand on: each one is shown to tell right from wrong.
import { ConfigFormatError, type DraftOp, ID_PATTERN } from '@erp/config';
import { describe, expect, it } from 'vitest';
import {
  applyBatches,
  CRM,
  EMPTY,
  ids,
  type Layer,
  liveOf,
  SMALL,
  SMALL_IDS,
  unsound,
  wishes,
} from './support.ts';

const textField = (id: string, key: string, typeId: string, order = 30): DraftOp => ({
  op: 'add',
  object: {
    id,
    kind: 'field',
    key,
    body: { typeId, type: 'text', name: { en: key }, order },
  },
});

const allIds = (layer: Layer): string[] => layer.doc.objects.map((o) => o.id);

describe('support: helpers', () => {
  it('gives ids that are valid, different in their last five digits and repeatable', () => {
    const next = ids();
    const made = Array.from({ length: 6000 }, next);
    for (const id of made) expect(id).toMatch(ID_PATTERN);
    expect(new Set(made.map((id) => id.slice(-5))).size).toBe(made.length);
    const again = ids();
    expect(Array.from({ length: 6000 }, again)).toEqual(made);
    expect(ids(7)()).toBe(made[6]);
    const taken = new Set([...allIds(CRM), ...allIds(SMALL)]);
    expect(made.filter((id) => taken.has(id))).toEqual([]);
  });

  it('holds two sound layers', () => {
    expect(unsound(CRM, EMPTY, EMPTY)).toEqual([]);
    expect(unsound(SMALL, EMPTY, EMPTY)).toEqual([]);
    expect(liveOf(CRM, EMPTY).some((o) => o.kind === 'record_type' && o.key === 'deal')).toBe(true);
    expect(liveOf(SMALL, EMPTY).map((o) => o.key)).toEqual(
      expect.arrayContaining(['thing', 'name', 'state', 'admin', 'editor', 'plain']),
    );
  });

  it('gives empty wishes in English, with the parts it is handed', () => {
    expect(wishes()).toEqual({ language: 'en', types: [], fields: [], options: [] });
    const types = [{ key: 't', label: 'Boat', pluralLabel: 'Boats' }];
    expect(wishes({ language: 'de', types })).toEqual({
      language: 'de',
      types,
      fields: [],
      options: [],
    });
  });

  it('adds a field to thing and finds the result sound', () => {
    const id = ids()();
    const after = applyBatches(SMALL, EMPTY, [[textField(id, 'x_note', SMALL_IDS.thing)]]);
    expect(unsound(SMALL, EMPTY, after)).toEqual([]);
    expect(liveOf(SMALL, after).find((o) => o.id === id)).toMatchObject({
      kind: 'field',
      key: 'x_note',
    });
  });

  it('reports a field with an unknown target', () => {
    const next = ids();
    const field = next();
    const after = applyBatches(SMALL, EMPTY, [
      [
        {
          op: 'add',
          object: {
            id: field,
            kind: 'field',
            key: 'x_link',
            body: {
              typeId: SMALL_IDS.thing,
              type: 'reference',
              name: { en: 'Link' },
              order: 30,
              targetTypeId: next(),
            },
          },
        },
      ],
    ]);
    const issues = unsound(SMALL, EMPTY, after);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.some((i) => i.path.includes(field))).toBe(true);
  });

  it('reports a change of the type of a field between two documents', () => {
    const id = ids()();
    const before = applyBatches(SMALL, EMPTY, [[textField(id, 'x_note', SMALL_IDS.thing)]]);
    const after = applyBatches(SMALL, before, [
      [
        {
          op: 'update',
          id,
          body: { typeId: SMALL_IDS.thing, type: 'number', name: { en: 'Note' }, order: 30 },
        },
      ],
    ]);
    expect(unsound(SMALL, EMPTY, after)).toEqual([]);
    expect(unsound(SMALL, before, after).length).toBeGreaterThan(0);
  });

  it('throws on an empty batch and on 201 operations, and applies 200', () => {
    const next = ids();
    const many = (n: number): DraftOp[] =>
      Array.from({ length: n }, (_, i) => textField(next(), `x_f${i}`, SMALL_IDS.thing));
    expect(() => applyBatches(SMALL, EMPTY, [[]])).toThrow(ConfigFormatError);
    expect(() => applyBatches(SMALL, EMPTY, [many(201)])).toThrow(ConfigFormatError);
    expect(applyBatches(SMALL, EMPTY, [many(200)]).objects).toHaveLength(200);
  });

  it('lets 5,000 fields through with a raised objects limit, not with the default', () => {
    const next = ids();
    const type = next();
    const ops: DraftOp[] = [
      {
        op: 'add',
        object: {
          id: type,
          kind: 'record_type',
          key: 'x_big',
          body: { name: { en: 'Big' }, pluralName: { en: 'Bigs' }, storage: 'json' },
        },
      },
      ...Array.from({ length: 5000 }, (_, i) => textField(next(), `x_f${i}`, type, i)),
    ];
    const batches = Array.from({ length: Math.ceil(ops.length / 200) }, (_, i) =>
      ops.slice(i * 200, (i + 1) * 200),
    );
    expect(() => applyBatches(SMALL, EMPTY, batches)).toThrow(
      expect.objectContaining({ issues: [expect.objectContaining({ code: 'too_large' })] }),
    );
    const after = applyBatches(SMALL, EMPTY, batches, { objects: 6000 });
    expect(after.objects).toHaveLength(5001);
  });

  it('shows an override of a template object in the live objects', () => {
    const thing = liveOf(SMALL, EMPTY).find((o) => o.id === SMALL_IDS.thing);
    if (thing?.kind !== 'record_type') throw new Error('no type thing');
    const body = { ...thing.body, name: { en: 'Item' } };
    const after = applyBatches(SMALL, EMPTY, [[{ op: 'update', id: thing.id, body }]]);
    expect(unsound(SMALL, EMPTY, after)).toEqual([]);
    expect(liveOf(SMALL, after).find((o) => o.id === thing.id)).toMatchObject({
      key: 'thing',
      body: { name: { en: 'Item' }, pluralName: { en: 'Things' } },
    });
  });
});
