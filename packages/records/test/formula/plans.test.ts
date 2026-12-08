// `planFormula` and the six purposes (docs/design/part-07.md 4.4; docs/FORMULAS.md "Purposes",
// "Money rounding"): each accepts one formula and refuses one with its issue.
import { describe, expect, it } from 'vitest';
import type { FieldDef, SchemaView } from '../../src/contract.ts';
import {
  FORMULA_PURPOSES,
  type FormulaPurpose,
  type PlanFormulaOptions,
  planFormula,
} from '../../src/formula/server.ts';

const DEAL = 'type-deal';
const f = (id: string, key: string, type: string, more: Partial<FieldDef> = {}): FieldDef =>
  ({ id, key, type, ...more }) as FieldDef;

const schema: SchemaView = {
  types: [
    {
      id: DEAL,
      key: 'deal',
      storage: 'json',
      fields: [
        f('f-title', 'title', 'text'),
        f('f-quantity', 'quantity', 'number'),
        f('f-price', 'unit_price', 'money'),
        f('f-stage', 'stage', 'choice', { options: [{ id: 'open' }, { id: 'won' }] }),
        f('f-customer', 'customer', 'reference', { targetTypeId: 'type-company' }),
        f('f-secret', 'secret', 'number'),
        f('f-files', 'files', 'attachment'),
      ],
    },
    {
      id: 'type-company',
      key: 'company',
      storage: 'json',
      fields: [f('c-name', 'name', 'text')],
    },
    {
      id: 'type-task',
      key: 'task',
      storage: 'json',
      fields: [
        f('t-deal', 'deal', 'reference', { targetTypeId: DEAL }),
        f('t-hours', 'hours', 'number'),
      ],
    },
  ],
};

function plan(src: string, purpose: FormulaPurpose, opts?: PlanFormulaOptions) {
  return planFormula(schema, DEAL, src, purpose, opts);
}

function issue(src: string, purpose: FormulaPurpose, opts?: PlanFormulaOptions) {
  const r = plan(src, purpose, opts);
  if (r.ok) throw new Error(`${src} was accepted for ${purpose}`);
  expect(r.issues).toHaveLength(1);
  return r.issues[0];
}

function accepted(src: string, purpose: FormulaPurpose, opts?: PlanFormulaOptions) {
  const r = plan(src, purpose, opts);
  if (!r.ok) throw new Error(`${src} was refused for ${purpose}: ${JSON.stringify(r.issues)}`);
  return r.plan;
}

describe('planFormula: the six purposes', () => {
  it('lists the purposes of design 4.4', () => {
    expect([...FORMULA_PURPOSES]).toEqual([
      'computed',
      'default',
      'showWhen',
      'rule',
      'condition',
      'value',
    ]);
  });

  it('computed: allows everything, and money must be rounded', () => {
    const p = accepted('ROUND(quantity * unit_price) + unit_price', 'computed', {
      expect: 'money',
    });
    expect(p.type).toBe('money');
    expect(accepted('COUNT(task) + LEN(customer.name)', 'computed').cross).toBe(true);
    expect(accepted('NOW()', 'computed').volatile).toBe(true);
    expect(issue('quantity * unit_price', 'computed')).toEqual({
      code: 'money_needs_round',
      from: 0,
      to: 21,
    });
  });

  it('default: own fields and volatile; no rollup, no relation; money rounded', () => {
    expect(accepted('IF(quantity > 1, TODAY(), BLANK)', 'default').volatile).toBe(true);
    expect(issue('COUNT(task)', 'default')).toMatchObject({
      code: 'not_allowed_here',
      from: 0,
      to: 11,
    });
    expect(issue('customer.name', 'default')).toMatchObject({
      code: 'not_allowed_here',
      from: 0,
      to: 13,
    });
    expect(issue('unit_price * 2', 'default')).toMatchObject({ code: 'money_needs_round' });
    expect(issue('quantity', 'default', { expect: 'text' })).toMatchObject({ code: 'result_type' });
  });

  it('showWhen: as default without money rounding, and the result is boolean', () => {
    expect(accepted('stage = "won" AND unit_price * 2 > unit_price', 'showWhen').type).toBe(
      'boolean',
    );
    expect(accepted('created_at < NOW()', 'showWhen').volatile).toBe(true);
    expect(issue('title', 'showWhen')).toEqual({ code: 'result_type', from: 0, to: 5 });
    expect(issue('customer.name = "x"', 'showWhen')).toMatchObject({ code: 'not_allowed_here' });
    expect(issue('COUNT(task) > 0', 'showWhen')).toMatchObject({ code: 'not_allowed_here' });
  });

  it('rule: everything, and the result is boolean', () => {
    const p = accepted('COUNT(task WHERE hours > 2) = 0 OR customer.name <> ""', 'rule');
    expect(p.type).toBe('boolean');
    expect(p.needs.map((n) => n.k).sort()).toEqual(['rollup', 'via']);
    expect(issue('quantity + 1', 'rule')).toEqual({ code: 'result_type', from: 0, to: 12 });
  });

  it('condition: own fields, relations, volatile, variables; no rollup; boolean', () => {
    const vars = { old: { record: DEAL }, threshold: 'number' as const };
    const p = accepted(
      'old.stage <> stage AND customer.name <> "" AND quantity > threshold AND NOW() > created_at',
      'condition',
      { vars },
    );
    expect(p.cross).toBe(true);
    expect(p.type).toBe('boolean');
    expect(issue('COUNT(task) > 0', 'condition', { vars })).toMatchObject({
      code: 'not_allowed_here',
      from: 0,
      to: 11,
    });
    expect(issue('quantity', 'condition')).toMatchObject({ code: 'result_type' });
  });

  it('value: as condition with any result; unrounded money is accepted', () => {
    expect(accepted('quantity * unit_price', 'value').type).toBe('money');
    expect(
      accepted('old.title & " " & customer.name', 'value', { vars: { old: { record: DEAL } } })
        .type,
    ).toBe('text');
    expect(accepted('quantity', 'value', { expect: 'number' }).type).toBe('number');
    expect(issue('SUM(task.hours)', 'value')).toMatchObject({ code: 'not_allowed_here' });
  });
});

describe('planFormula: names and text', () => {
  it('a hidden field does not exist', () => {
    const hidden = (_t: string, fieldId: string) => fieldId === 'f-secret';
    expect(accepted('secret + 1', 'value').deps).toEqual(['f-secret']);
    expect(issue('secret + 1', 'value', { hidden })).toEqual({
      code: 'unknown_name',
      from: 0,
      to: 6,
      name: 'secret',
    });
  });

  it('an attachment is not usable', () => {
    expect(issue('ISBLANK(files)', 'value')).toMatchObject({ code: 'not_allowed_here' });
  });

  it('options are named by id or by the labels optionLabels gives', () => {
    const optionLabels = (_t: string, _f: string, id: string) =>
      id === 'won' ? ['Won', 'Gagné'] : [];
    const p = accepted('stage = "Gagné"', 'showWhen', { optionLabels });
    expect(JSON.stringify(p.ast)).toContain('"k":"option","fieldId":"f-stage","id":"won"');
    expect(issue('stage = "Won"', 'showWhen')).toMatchObject({ code: 'unknown_option' });
  });

  it('reports a parse issue', () => {
    expect(issue('quantity +', 'value')).toMatchObject({ code: 'syntax' });
    expect(issue('x'.repeat(4001), 'value')).toMatchObject({ code: 'too_long' });
  });
});
