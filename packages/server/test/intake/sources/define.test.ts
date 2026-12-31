// defineIntakeSource: every refusal names the source and leaves nothing registered; the registry;
// SOURCE_LIMITS (V4, V7, V11); and typed values of the shapes V1, V6 and V8 add.
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { type ConnectorDef, defineConnector } from '../../../src/connectors/registry.ts';
import {
  type CallOutcome,
  defineIntakeSource,
  getIntakeSource,
  type IntakeSource,
  intakeSources,
  type Paged,
  type ReadState,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceField,
  type SourcePage,
} from '../../../src/intake/sources/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const connector = (key: string, operations: string[]): ConnectorDef =>
  defineConnector({
    key,
    feature: 'connectors.http',
    nameKey: `connectors:${key}.name`,
    hosts: { fixed: ['vendor.example.com'] },
    settings: [],
    secrets: [],
    operations: operations.map((name) => ({
      key: name,
      labelKey: `connectors:${key}.${name}`,
      input: [],
      output: [],
      build: () => ({ method: 'GET' as const, url: 'https://vendor.example.com/' }),
      read: () => ({}),
    })),
  });

connector('define_a', ['import_objects', 'import_page', 'write_row']);
connector('define_b', ['import_objects']);
connector('define_c', ['import_objects', 'import_page']);
connector('define_d', ['import_objects', 'import_page']);

const source = (over: Partial<IntakeSource> = {}): IntakeSource => ({
  key: 'probe',
  feature: 'connectors.http',
  connectors: ['define_a'],
  kind: 'crm',
  operations: ['import_objects', 'import_page'],
  params: [],
  pace: { minIntervalMs: 0, pageSize: 100, maxCalls: 1, timeoutMs: 10_000 },
  account: async () => ({ ok: true, value: { id: '7', label: null } }),
  objects: async () => ({ ok: true, value: { items: [], cursor: null } }),
  fields: async () => ({ ok: true, value: { items: [], cursor: null } }),
  read: async () => ({ ok: false, code: 'not_found' }),
  ...over,
});
const pace = (over: Partial<IntakeSource['pace']>) =>
  source({ pace: { ...source().pace, ...over } });

/** Refused with the key and `why` in the message, and not registered. */
function refused(bad: IntakeSource, why: string): void {
  const before = intakeSources();
  expect(() => defineIntakeSource(bad)).toThrow(TypeError);
  expect(() => defineIntakeSource(bad)).toThrow(String(bad.key));
  expect(() => defineIntakeSource(bad)).toThrow(why);
  expect(intakeSources()).toEqual(before);
}

describe('defineIntakeSource', () => {
  it.each(['', 'Probe', '1probe', 'pro-be', 'pro be', 'probe\n', `p${'x'.repeat(40)}`])(
    'refuses the malformed key %j',
    (key) => refused(source({ key }), 'is not a valid key'),
  );

  it('refuses an unknown feature and an unknown or missing connector', () => {
    refused(source({ feature: 'intake.nothing' as never }), 'unknown feature key intake.nothing');
    refused(source({ connectors: ['define_a', 'define_x'] }), 'unknown connector define_x');
    refused(source({ connectors: [] }), 'names no connector');
  });

  it('refuses an operation that is not import_*, or that one of its connectors lacks', () => {
    refused(source({ operations: ['import_page', 'write_row'] }), 'lists write_row');
    for (const operation of ['import_', 'import', 'IMPORT_page', 'ximport_page', 'import_page ']) {
      refused(source({ operations: [operation] }), 'which is not import_*');
    }
    refused(source({ operations: ['import_users'] }), 'the connector define_a lacks');
    refused(source({ connectors: ['define_a', 'define_b'] }), 'the connector define_b lacks');
  });

  it.each([
    ['pageSize', 0],
    ['pageSize', 1_001],
    ['pageSize', 1.5],
    ['pageSize', Number.NaN],
    ['maxCalls', 0],
    ['maxCalls', 5],
    ['minIntervalMs', -1],
    ['minIntervalMs', 60_001],
    ['timeoutMs', 0],
    ['timeoutMs', 15_001],
    ['timeoutMs', undefined],
  ])('refuses pace.%s of %s', (name, value) => {
    refused(pace({ [name]: value }), `pace.${name} is not`);
  });

  it('V4: refuses maxCalls times timeoutMs above 12,000', () => {
    refused(pace({ maxCalls: 1, timeoutMs: 12_001 }), 'maxCalls times pace.timeoutMs');
    refused(pace({ maxCalls: 4, timeoutMs: 3_001 }), 'maxCalls times pace.timeoutMs');
  });

  it('registers sources at the edges of the pace, in order, and finds them by key', () => {
    // `index.ts` registers the built-in sources, so the list need not start empty.
    const builtIn = intakeSources();
    const first = source({
      key: `f${'x'.repeat(39)}`,
      connectors: ['define_a', 'define_c'],
      pace: { minIntervalMs: 60_000, pageSize: 1_000, maxCalls: 4, timeoutMs: 3_000 },
    });
    const second = source({
      key: 'second',
      connectors: ['define_b'],
      operations: ['import_objects'],
      pace: { minIntervalMs: 0, pageSize: 1, maxCalls: 1, timeoutMs: 12_000 },
    });
    expect(defineIntakeSource(first)).toBe(first);
    expect(defineIntakeSource(second)).toBe(second);
    expect(intakeSources()).toEqual([...builtIn, first, second]);
    expect(getIntakeSource('second')).toBe(second);
    expect(getIntakeSource('third')).toBeUndefined();
    expect(getIntakeSource('constructor')).toBeUndefined();
  });

  it('refuses a repeated key', () => {
    refused(source({ key: 'second', connectors: ['define_d'] }), 'is a repeated key');
  });

  it('V11: refuses a connector that already belongs to another source', () => {
    refused(
      source({ key: 'third', connectors: ['define_d', 'define_c'] }),
      `names the connector define_c of the source f${'x'.repeat(39)}`,
    );
  });

  it('holds every limit in SOURCE_LIMITS (V4, V7, V11)', () => {
    expect(SOURCE_LIMITS).toEqual({
      pageRows: 1_000,
      columns: 500,
      fields: 500,
      objectKeyChars: 200,
      cursorChars: 65_536,
      markChars: 65_536,
      cellChars: 100_000,
      answerBytes: 4_194_304,
      objectRows: 250_000,
      objectBytes: 524_288_000,
      waitMs: 86_400_000,
      maxCalls: 4,
      minIntervalMs: 60_000,
      timeoutMs: 15_000,
      pageMs: 12_000,
      sliceMs: 15_000,
    });
  });

  it('V1, V6, V8: a source sees the status, answers the account and gives notices', async () => {
    const page: SourcePage = {
      table: { name: 'rows', columns: ['id'], rows: [['1']] },
      ids: ['1'],
      changedAt: [null],
      cursor: null,
      notices: [{ code: 'left_out', object: 'rows', column: 'id', count: 2 }],
    };
    const fields: Paged<SourceField> = {
      items: [],
      cursor: null,
      notices: [{ code: 'x', count: 1 }],
    };
    const reading = source({
      account: async (ctx) => {
        const answer = await ctx.call('import_objects', {});
        return answer.ok ? { ok: true, value: { id: null, label: null } } : answer;
      },
      fields: async () => ({ ok: true, value: fields }),
      read: async (ctx, q) => {
        const answer: CallOutcome = await ctx.call('import_page', { cursor: q.cursor });
        if (answer.ok) return { ok: true, value: page };
        const expired = q.cursor !== null && answer.status === 400;
        return { ok: false, code: expired ? 'cursor_expired' : answer.code };
      },
    });
    const ctx = (outcome: CallOutcome): SourceContext => ({
      call: async () => outcome,
      connector: 'define_a',
      now: new Date('2026-01-01T00:00:00Z'),
    });
    const q = { cursor: 'c', params: {}, object: 'rows', fields: [], size: 10, since: null };
    const failed = ctx({ ok: false, code: 'refused', status: 400 });
    expect(await reading.read(failed, q)).toEqual({ ok: false, code: 'cursor_expired' });
    expect(await reading.read(failed, { ...q, cursor: null })).toEqual({
      ok: false,
      code: 'refused',
    });
    const ok = ctx({ ok: true, value: {} });
    expect(await reading.account(ok)).toEqual({ ok: true, value: { id: null, label: null } });
    expect(await reading.read(ok, q)).toEqual({ ok: true, value: page });
  });

  it('ReadState survives JSON unchanged', () => {
    const state: ReadState = {
      cursor: 'c',
      done: false,
      mark: null,
      notBefore: '2026-01-01T00:00:30.000Z',
      size: 50,
      rows: 100,
      bytes: 2_000,
      cutCells: 1,
      emptyPages: 0,
      refusals: { tries: 2, firstRefusedAt: '2026-01-01T00:00:00.000Z', timeouts: 1 },
    };
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  });
});
