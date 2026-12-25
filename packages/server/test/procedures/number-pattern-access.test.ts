// Number patterns over hidden fields (T07D close; permissions.md §3.10, configuration.md §5.8,
// records.md §3.1). A number pattern dated by a `date` field (`autoNumber.dateFieldId`) shows that
// date's year and month in the number, and one counted per a field (`perFieldId`) restarts where
// that field's value changes. For a role from which the date field (or the per field) is hidden,
// the number field is hidden as well, like a computed field over a hidden input: it is absent
// from `records.get` and `records.list` rows, a filter on it is `unknown_field`, the CSV export has
// no column for it and no part of the date, `records.search` does not find the record by the
// number, `records.history` names neither field, and `config.resolved` names neither id. A role
// that sees the date (the control) gets all of these. Both storage settings (the `table` type on
// `rt_sample`). The access is built as the request path builds it (`accessFor`): the policy of the
// held roles made effective, the store bound to it, the resolved configuration; the procedures
// are the server's own, called through `callable`. Nothing is stubbed.

import {
  type ConfigInput,
  type ConfigObject,
  type ConfigStack,
  effectiveConfig,
  type ResolvedConfig,
  resolveConfig,
  rolesOf,
  toSchemaView,
} from '@erp/config';
import { type Actor, getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { buildAccessPolicy } from '@erp/permissions';
import { createRecordStore, type RecordRow, type RecordStore } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config as configProcedures } from '../../src/procedures/config.ts';
import { csvProcedures, parseCsv } from '../../src/procedures/csv.ts';
import { records as recordProcedures } from '../../src/procedures/records.ts';
import { searchProcedures } from '../../src/procedures/search.ts';

const STORAGES = ['json', 'table'] as const;
type Storage = (typeof STORAGES)[number];
const USER = '018f3c00-0000-7000-8000-0000000007d1';
const actor: Actor = { userId: USER, staffId: null, requestId: 'number-pattern-access' };
const FEATURES = ['core', 'records.csv', 'records.search', 'records.history'];
const TEMPLATE = '0190f715-0000-7000-8000-00000000d7a0';
/** The number of the record issued on 2019-07-04, region north: the first of its scope. */
const BY_ISSUED = 'INV-2019-07-0001';
const BY_REGION = 'R-0001';

/** An answer without its ids: a random id may hold the text that is looked for (TADB-F9). */
const withoutIds = (answer: string) =>
  answer.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, 'id');

/** The ids and the configuration stack of one storage setting. */
function worldOf(storage: Storage) {
  const T = newId();
  const f = {
    title: newId(),
    issued: newId(),
    region: newId(),
    byIssued: newId(),
    byRegion: newId(),
  };
  const role = { all: newId(), noDate: newId(), noRegion: newId() };
  const name = (en: string) => ({ en });
  let order = 0;
  const field = (id: string, key: string, body: Record<string, unknown>): ConfigObject =>
    ({
      id,
      kind: 'field',
      key,
      rev: 1,
      body: { typeId: T, name: name(key), order: ++order, ...body },
    }) as ConfigObject;
  const allow = { allow: true };
  const roleOf = (id: string, key: string, fields: Record<string, string>) =>
    ({
      id,
      kind: 'role',
      key,
      rev: 1,
      body: {
        name: name(key),
        grants: {},
        rules: { [T]: { read: allow, create: allow, update: allow, delete: allow, fields } },
      },
    }) as ConfigObject;
  const objects: ConfigObject[] = [
    {
      id: T,
      kind: 'record_type',
      key: `np_${storage}`,
      rev: 1,
      body: {
        name: name('Invoice'),
        pluralName: name('Invoices'),
        storage,
        ...(storage === 'table' ? { table: 'rt_sample' } : {}),
        labelFieldId: f.title,
      },
    } as ConfigObject,
    field(f.title, 'np_title', { type: 'text' }),
    field(f.issued, 'np_issued', { type: 'date' }),
    field(f.region, 'np_region', {
      type: 'choice',
      options: [
        { id: 'north', label: name('North') },
        { id: 'south', label: name('South') },
      ],
    }),
    field(f.byIssued, 'np_by_issued', {
      type: 'text',
      autoNumber: { pattern: 'INV-{YYYY}-{MM}-{seq:4}', dateFieldId: f.issued },
    }),
    field(f.byRegion, 'np_by_region', {
      type: 'text',
      autoNumber: { pattern: 'R-{seq:4}', perFieldId: f.region },
    }),
    roleOf(role.all, 'np_all', {}),
    roleOf(role.noDate, 'np_no_date', { [f.issued]: 'hidden' }),
    roleOf(role.noRegion, 'np_no_region', { [f.region]: 'hidden' }),
  ];
  const stack: ConfigStack = {
    layers: [{ templateId: TEMPLATE, version: 1, doc: { schemaVersion: 2, objects } }],
    doc: { schemaVersion: 2, objects: [] },
  };
  return { T, f, role, stack, schema: toSchemaView(effectiveConfig(stack)) };
}

describe.each(STORAGES)('number patterns over hidden fields on %s storage', (storage) => {
  const { T, f, role, stack, schema } = worldOf(storage);
  const input: ConfigInput = { ...stack, features: FEATURES };
  let tenant: TestTenant;
  let db: TenantDb;
  let recordId = '';

  /** The access the request path builds for the role (`accessFor`). */
  function accessOf(roleId: string) {
    const built = buildAccessPolicy(rolesOf(effectiveConfig(stack), [roleId]), { id: USER });
    const policy = effectivePolicy(built, schema);
    const store: RecordStore = createRecordStore({ db, schema, policy, actor });
    const resolved: ResolvedConfig = resolveConfig(input, [roleId], { id: USER });
    const context = {
      requestId: `number-pattern-${newId()}`,
      scope: 'tenant',
      host: 'np.erp.test',
      tenant: {
        id: tenant.tenantId,
        name: 'Number patterns',
        subdomain: 'np',
        host: 'np.erp.test',
        databaseId: 'unused',
        region: 'unused',
        branding: {},
      },
      user: { id: USER, email: 'person@example.test', name: 'Person' },
      actor,
      headers: new Headers(),
      auth: undefined,
      features: FEATURES,
      limits: {},
      db,
      session: { user: { id: USER } },
      runtime: { features: FEATURES, billing: { stage: 'active' } },
      config: resolved,
      schema,
      policy,
      store,
      configVersion: 1,
      grants: resolved.grants,
    };
    const call = <R>(
      procedure: { callable: (options: never) => (i?: never) => Promise<unknown> },
      i?: unknown,
    ) => procedure.callable({ context } as never)(i as never) as Promise<R>;
    return { policy, call };
  }

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const sys = createRecordStore({ db, schema, policy: systemPolicy(), actor });
    const made = await sys.create(T, {
      values: { [f.title]: 'first', [f.issued]: '2019-07-04', [f.region]: 'north' } as never,
    });
    recordId = made.id;
    expect([made.values[f.byIssued], made.values[f.byRegion]]).toEqual([BY_ISSUED, BY_REGION]);
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  /** For each role: the field it may not see, and the number field hidden with it. */
  const CASES = [
    {
      who: 'the role without the date',
      roleOf: () => role.noDate,
      gone: () => [f.issued, f.byIssued],
    },
    {
      who: 'the role without the per field',
      roleOf: () => role.noRegion,
      gone: () => [f.region, f.byRegion],
    },
  ];

  it.each(CASES)('$who: records.get and records.list carry neither field', async (c) => {
    const person = accessOf(c.roleOf());
    const [hiddenField, numberField] = c.gone();
    expect(person.policy.types[T]?.hidden).toEqual(
      expect.arrayContaining([hiddenField, numberField]),
    );
    const row = await person.call<RecordRow | null>(recordProcedures.get, {
      typeId: T,
      id: recordId,
    });
    expect(row?.values[f.title]).toBe('first');
    const listed = await person.call<{ rows: RecordRow[] }>(recordProcedures.list, { typeId: T });
    const rows = [row, ...listed.rows];
    expect(listed.rows.map((r) => r.id)).toEqual([recordId]);
    for (const r of rows) {
      for (const id of c.gone()) expect(Object.hasOwn(r?.values ?? {}, id), id).toBe(false);
    }
    expect(withoutIds(JSON.stringify(rows))).not.toContain(
      numberField === f.byIssued ? '2019' : BY_REGION,
    );
    // A filter on the number is refused like one on an unknown field.
    const refused = await person
      .call(recordProcedures.list, {
        typeId: T,
        filter: { v: 1, root: { op: 'eq', left: { field: numberField }, right: { value: 'x' } } },
      })
      .then(
        () => 'answered',
        (e: unknown) => e,
      );
    const issues =
      refused instanceof ValidationError
        ? refused.issues.map((i) => i.code)
        : (refused as { data?: { issues?: { code: string }[] } }).data?.issues?.map((i) => i.code);
    expect(issues).toEqual(['unknown_field']);
  });

  it.each(CASES)(
    '$who: the CSV export has no column for the number and no part of it',
    async (c) => {
      const [hiddenField, numberField] = c.gone();
      const { csv } = await accessOf(c.roleOf()).call<{ csv: string }>(csvProcedures.exportCsv, {
        typeId: T,
      });
      const [header = [], ...lines] = parseCsv(csv);
      expect(header).toContain('np_title');
      const keyOf = (id: string) => schema.types[0]?.fields.find((x) => x.id === id)?.key ?? id;
      expect(header).not.toContain(keyOf(hiddenField as string));
      expect(header).not.toContain(keyOf(numberField as string));
      expect(lines.find((l) => l[0] === recordId)?.[header.indexOf('np_title')]).toBe('first');
      expect(withoutIds(csv)).not.toContain(numberField === f.byIssued ? '2019' : BY_REGION);
    },
  );

  it.each(CASES)('$who: records.search does not find the record by its number', async (c) => {
    const person = accessOf(c.roleOf());
    const query = c.gone()[1] === f.byIssued ? BY_ISSUED : BY_REGION;
    const found = await person.call<{ rows: RecordRow[] }>(searchProcedures.search, {
      query,
      typeIds: [T],
    });
    expect(found.rows).toEqual([]);
    // The visible title is found.
    const titled = await person.call<{ rows: RecordRow[] }>(searchProcedures.search, {
      query: 'first',
      typeIds: [T],
    });
    expect(titled.rows.map((r) => r.id)).toEqual([recordId]);
    expect(JSON.stringify(titled)).not.toContain(query);
  });

  it.each(CASES)('$who: records.history and config.resolved name neither field', async (c) => {
    const person = accessOf(c.roleOf());
    const { entries } = await person.call<{ entries: { changes: Record<string, unknown> }[] }>(
      recordProcedures.history,
      { typeId: T, id: recordId },
    );
    expect(entries.length).toBeGreaterThan(0);
    for (const id of c.gone()) {
      expect(entries.some((e) => Object.hasOwn(e.changes, id))).toBe(false);
    }
    const resolved = await person.call<{ config: ResolvedConfig }>(configProcedures.resolved);
    const type = resolved.config.recordTypes.find((t) => t.id === T);
    expect(type?.fields.map((x) => x.id)).toContain(f.title);
    const text = JSON.stringify(resolved);
    for (const id of c.gone()) expect(text, id).not.toContain(id);
  });

  it('control: a role that sees the date and the per field gets both numbers everywhere', async () => {
    const person = accessOf(role.all);
    const row = await person.call<RecordRow | null>(recordProcedures.get, {
      typeId: T,
      id: recordId,
    });
    expect([row?.values[f.byIssued], row?.values[f.byRegion]]).toEqual([BY_ISSUED, BY_REGION]);
    const { csv } = await person.call<{ csv: string }>(csvProcedures.exportCsv, { typeId: T });
    const [header = [], ...lines] = parseCsv(csv);
    const line = lines.find((l) => l[0] === recordId);
    expect(line?.[header.indexOf('np_by_issued')]).toBe(BY_ISSUED);
    expect(line?.[header.indexOf('np_by_region')]).toBe(BY_REGION);
    const found = await person.call<{ rows: RecordRow[] }>(searchProcedures.search, {
      query: BY_ISSUED,
      typeIds: [T],
    });
    expect(found.rows.map((r) => r.id)).toEqual([recordId]);
    const { entries } = await person.call<{ entries: { changes: Record<string, unknown> }[] }>(
      recordProcedures.history,
      { typeId: T, id: recordId },
    );
    expect(entries.some((e) => Object.hasOwn(e.changes, f.byIssued))).toBe(true);
    const resolved = await person.call<{ config: ResolvedConfig }>(configProcedures.resolved);
    const type = resolved.config.recordTypes.find((t) => t.id === T);
    expect(type?.fields.find((x) => x.id === f.byIssued)?.autoNumber).toEqual({
      pattern: 'INV-{YYYY}-{MM}-{seq:4}',
      dateFieldId: f.issued,
    });
  });
});
