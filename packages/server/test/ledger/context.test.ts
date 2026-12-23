import { describe, expect, it } from 'vitest';
import { LedgerNotInstalled, ledgerTypes, requireLedgerTypes } from '../../src/ledger/context.ts';
import { ledgerSchema, REQUIRED } from './support.ts';

const without = (typeKey: string, fieldKey: string) => {
  const schema = ledgerSchema();
  const type = schema.types.find((t) => t.key === typeKey);
  if (!type) throw new Error('no type');
  type.fields = type.fields.filter((f) => f.key !== fieldKey);
  return schema;
};

const changed = (typeKey: string, change: object) => {
  const schema = ledgerSchema();
  schema.types = schema.types.map((t) => (t.key === typeKey ? { ...t, ...change } : t));
  return schema;
};

const dropped = (typeKey: string) => {
  const schema = ledgerSchema();
  schema.types = schema.types.filter((t) => t.key !== typeKey);
  return schema;
};

describe('ledger types by key', () => {
  it('finds the five types and their field ids by key', () => {
    const schema = ledgerSchema();
    const types = ledgerTypes(schema);
    expect(types).not.toBeNull();
    const line = schema.types.find((t) => t.key === 'ledger_line');
    expect(types?.line.type).toBe(line);
    expect(types?.line.f.debit).toBe(line?.fields.find((f) => f.key === 'debit')?.id);
    expect(types?.account.f.sru_code).toBeDefined();
    expect(types?.costCenter?.type.key).toBe('ledger_cost_center');
    expect(types?.project?.type.key).toBe('ledger_project');
    expect(requireLedgerTypes(schema)).toEqual(types);
  });

  const cases = Object.entries(REQUIRED).flatMap(([typeKey, keys]) =>
    keys.map((key) => [typeKey, key] as const),
  );
  it.each(cases)('%s without %s is not installed', (typeKey, key) => {
    expect(ledgerTypes(without(typeKey, key))).toBeNull();
  });

  it.each([
    ['ledger_account', 'sru_code'],
    ['ledger_account', 'tax_code'],
    ['ledger_account', 'note'],
    ['ledger_entry', 'reference'],
    ['ledger_line', 'amount_currency'],
    ['ledger_cost_center', 'code'],
  ])('%s without the optional %s is installed', (typeKey, key) => {
    expect(ledgerTypes(without(typeKey, key))).not.toBeNull();
  });

  it.each(['ledger_account', 'ledger_entry', 'ledger_line'])('needs the type %s', (key) => {
    expect(ledgerTypes(dropped(key))).toBeNull();
    expect(ledgerTypes(changed(key, { storage: 'json', table: undefined }))).toBeNull();
    expect(ledgerTypes(changed(key, { table: 'rt_other' }))).toBeNull();
  });

  it('answers null for an absent dimension type or one on another storage', () => {
    expect(ledgerTypes(dropped('ledger_cost_center'))?.costCenter).toBeNull();
    expect(
      ledgerTypes(changed('ledger_project', { storage: 'table', table: 'rt_x' }))?.project,
    ).toBeNull();
  });

  it('requireLedgerTypes answers NOT_FOUND with the reason ledger_not_installed', () => {
    let error: unknown;
    try {
      requireLedgerTypes({ types: [] });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(LedgerNotInstalled);
    expect(error).toMatchObject({ code: 'NOT_FOUND', reason: 'ledger_not_installed' });
  });
});
