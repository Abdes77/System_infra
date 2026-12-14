// The record need's optional members `fields` and `via` (T10AS02) pass the walk unchanged, and
// the scope convention of a template: `page.id` and the reserved `page.$typeId`.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { PRINT_TYPE_KEY, printedRecord } from '../../src/blocks/index.ts';
import { collectNeeds, createPrintRegistry, definePrint, type PrintNeed } from '../../src/walk.ts';
import { INV1, INVOICE, SCOPE } from './fake-ctx.ts';

describe('record needs that the loader can follow', () => {
  it('pass fields and via through collectNeeds unchanged', () => {
    const need: PrintNeed = {
      source: 'records',
      kind: 'record',
      typeId: 't',
      id: 'r',
      fields: ['f1', 'f2'],
      via: ['ref1', 'ref2'],
    };
    const registry = createPrintRegistry();
    registry.register(
      definePrint({
        type: 'probe',
        version: 1,
        feature: 'core',
        settings: z.object({}),
        migrate: (s) => s as object,
        needs: () => [need],
        print: () => null,
      }),
    );
    const needs = collectNeeds(
      { id: 'n1', type: 'probe', v: 1, settings: {} },
      { registry, features: ['core'], scope: SCOPE },
    );
    expect(needs).toEqual([need]);
  });
});

describe('printedRecord', () => {
  it('reads page.id and page.$typeId', () => {
    expect(PRINT_TYPE_KEY).toBe('$typeId');
    expect(printedRecord(SCOPE)).toEqual({ typeId: INVOICE, id: INV1 });
  });

  it('is null when either is missing or not text', () => {
    const base = { user: { id: null }, now: SCOPE.now };
    expect(printedRecord(base)).toBeNull();
    expect(printedRecord({ ...base, page: { id: INV1 } })).toBeNull();
    expect(printedRecord({ ...base, page: { $typeId: INVOICE } })).toBeNull();
    expect(printedRecord({ ...base, page: { id: 7, $typeId: INVOICE } })).toBeNull();
    expect(printedRecord({ ...base, page: { id: '', $typeId: INVOICE } })).toBeNull();
  });
});
