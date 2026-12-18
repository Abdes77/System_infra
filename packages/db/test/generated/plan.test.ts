// TS10AS04: plans and names of generated tables (design part 33, 2.2 to 2.4). Pure.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  COLUMN_KINDS,
  fieldColumn,
  GENERATED_TABLE_PATTERN,
  GeneratedPlanError,
  generatedTableName,
  parseTypeTablePlan,
  planHash,
  typeTablePlanSchema,
} from '../../src/index.ts';

const TENANT = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const TENANT_2 = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';
const TYPE = '0190a1b2-c3d4-7e5f-8a9b-1c1d2e3f4a5b';

function field(n: number): string {
  return `0190a1b2-c3d4-7e5f-8a9b-${n.toString(16).padStart(12, '0')}`;
}
function column(n: number, kind = 'text', over: Record<string, unknown> = {}) {
  return { fieldId: field(n), kind, text: false, indexed: false, ...over };
}
function plan(columns: unknown[] = [column(1)], over: Record<string, unknown> = {}) {
  return { v: 1, typeId: TYPE, columns, ...over };
}
function refused(input: unknown): GeneratedPlanError {
  try {
    parseTypeTablePlan(input);
  } catch (error) {
    expect(error).toBeInstanceOf(GeneratedPlanError);
    return error as GeneratedPlanError;
  }
  throw new Error('plan was accepted');
}

describe('parseTypeTablePlan', () => {
  it('accepts a plan of each kind', () => {
    const columns = COLUMN_KINDS.map((kind, i) => column(i + 1, kind, { indexed: i % 2 === 0 }));
    expect(parseTypeTablePlan(plan(columns)).columns).toHaveLength(8);
    expect(parseTypeTablePlan(plan([column(1, 'text', { text: true, indexed: true })])).v).toBe(1);
    expect(typeTablePlanSchema.safeParse(plan([])).success).toBe(true);
  });

  it('refuses a version other than 1', () => {
    expect(refused(plan([column(1)], { v: 2 })).code).toBe('generated_plan_invalid');
  });

  it('refuses upper-case and malformed ids', () => {
    refused(plan([column(1)], { typeId: TYPE.toUpperCase() }));
    refused(plan([column(1, 'text', { fieldId: field(1).toUpperCase() })]));
    refused(plan([column(1)], { typeId: `${TYPE}0` }));
    refused(plan([column(1)], { typeId: `x${TYPE}` }));
    refused(plan([column(1, 'text', { fieldId: 'not-a-uuid' })]));
    refused(plan([column(1)], { typeId: `${TYPE}\n` }));
  });

  it('refuses a duplicate field id', () => {
    refused(plan([column(1), column(2), column(1, 'numeric')]));
  });

  it('allows 400 columns and refuses 401', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => column(i + 1));
    expect(parseTypeTablePlan(plan(many(400))).columns).toHaveLength(400);
    refused(plan(many(401)));
  });

  it('refuses an unknown kind', () => {
    refused(plan([column(1, 'varchar')]));
    refused(plan([column(1, 'TEXT')]));
  });

  it('allows text: true only with kind text', () => {
    for (const kind of COLUMN_KINDS) {
      const input = plan([column(1, kind, { text: true })]);
      if (kind === 'text') expect(parseTypeTablePlan(input).columns[0]?.text).toBe(true);
      else refused(input);
    }
  });

  it('refuses an extra member at top level and in a column', () => {
    refused(plan([column(1)], { extra: 1 }));
    refused(plan([column(1, 'text', { name: 'x' })]));
  });

  it('refuses a non-boolean flag, a missing member and a non-object', () => {
    refused(plan([column(1, 'text', { indexed: 'true' })]));
    refused(plan([column(1, 'text', { text: 1 })]));
    refused(plan([{ fieldId: field(1), kind: 'text', indexed: false }]));
    refused(null);
    refused('plan');
    refused({ v: 1, typeId: TYPE });
  });

  it('refuses a string with a quote or semicolon where an id belongs, without echoing it', () => {
    const evil = `${TYPE}"; drop table x; --`;
    const error = refused(plan([column(1)], { typeId: evil }));
    expect(error.message).not.toContain('drop');
    const evilField = `x'; select 1; --`;
    const error2 = refused(plan([column(1, 'text', { fieldId: evilField })]));
    expect(error2.message).not.toContain('select');
    const error3 = refused(plan([column(1, 'text', { 'a"b;c': 1 })]));
    expect(error3.message).not.toContain('a"b');
  });
});

describe('generatedTableName', () => {
  it('has 45 characters, matches the pattern and is stable', () => {
    const name = generatedTableName(TENANT, TYPE);
    expect(name).toHaveLength(45);
    expect(GENERATED_TABLE_PATTERN.test(name)).toBe(true);
    expect(generatedTableName(TENANT, TYPE)).toBe(name);
  });

  it('differs for the same type id under two tenants', () => {
    expect(generatedTableName(TENANT, TYPE)).not.toBe(generatedTableName(TENANT_2, TYPE));
  });

  it('is rt_m_ and the first 40 hex digits of sha256 of "<tenant>:<type>"', () => {
    const digest = createHash('sha256').update(`${TENANT}:${TYPE}`).digest('hex');
    expect(generatedTableName(TENANT, TYPE)).toBe(`rt_m_${digest.slice(0, 40)}`);
    expect(generatedTableName(TENANT, TYPE)).toBe('rt_m_2c9676a584e59f02ac1535efefa3be0addca954a');
  });

  it('refuses ids that are not lower-case uuids', () => {
    for (const bad of [TENANT.toUpperCase(), '', 'x', `${TENANT} `, `${TENANT}'`]) {
      expect(() => generatedTableName(bad, TYPE)).toThrow(GeneratedPlanError);
      expect(() => generatedTableName(TENANT, bad)).toThrow(GeneratedPlanError);
    }
  });
});

describe('fieldColumn', () => {
  it('gives f_ and the 32 hex digits (34 characters)', () => {
    const name = fieldColumn(field(1));
    expect(name).toHaveLength(34);
    expect(name).toBe(`f_${field(1).replaceAll('-', '')}`);
    expect(/^f_[0-9a-f]{32}$/.test(name)).toBe(true);
  });

  it('refuses a malformed id', () => {
    expect(() => fieldColumn(field(1).toUpperCase())).toThrow(GeneratedPlanError);
    expect(() => fieldColumn('a; drop')).toThrow(GeneratedPlanError);
  });
});

describe('planHash', () => {
  it('is the sha256 of the canonical JSON and ignores the key order of the input', () => {
    const input = parseTypeTablePlan(plan([column(1), column(2, 'money', { indexed: true })]));
    const canonical = JSON.stringify({
      v: 1,
      typeId: TYPE,
      columns: [
        { fieldId: field(1), kind: 'text', text: false, indexed: false },
        { fieldId: field(2), kind: 'money', text: false, indexed: true },
      ],
    });
    expect(planHash(input)).toBe(createHash('sha256').update(canonical).digest('hex'));
    const shuffled = parseTypeTablePlan({
      columns: [
        { indexed: false, text: false, kind: 'text', fieldId: field(1) },
        { indexed: true, text: false, kind: 'money', fieldId: field(2) },
      ],
      typeId: TYPE,
      v: 1,
    });
    expect(planHash(shuffled)).toBe(planHash(input));
  });

  it('changes when a column changes and refuses a bad plan', () => {
    const a = parseTypeTablePlan(plan([column(1)]));
    const b = parseTypeTablePlan(plan([column(1, 'text', { indexed: true })]));
    expect(planHash(a)).not.toBe(planHash(b));
    expect(() => planHash({ v: 2 } as never)).toThrow(GeneratedPlanError);
  });
});
