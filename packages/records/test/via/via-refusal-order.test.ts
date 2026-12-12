// The order of refusals of a save under link rules (step T12CS05 review; permissions.md §4.2,
// §4.3 step 4; records.md §6.8). The new row is tested once its link rows are written, and still
// before the unique keys and the files: `not_unique` and `unknown_file` are raised only after the
// permission checks, so a caller who may not save the row gets `ForbiddenError` and learns
// nothing about the values other records hold. On both storage settings.
import {
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  AccessPolicy,
  AccessRule,
  FieldDef,
  RecordStore,
  SchemaView,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { publishUnique } from '../unique/fixture.ts';
import {
  byId,
  eq,
  errorOf,
  FALSE,
  f,
  other,
  rule,
  STORAGES,
  storeOf,
  typeIn,
  viaSchema,
} from './support.ts';

const FILES = { json: newId(), table: newId() };

/** The link-rule schema with `unique` on `email` and an `attachment` field `files` on each type. */
const orderSchema = (): SchemaView => ({
  types: viaSchema().types.map((t) => {
    const files: FieldDef = { id: FILES[t.storage], key: 'files', type: 'attachment' };
    const fields = t.fields.map((x) => (x.key === 'email' ? { ...x, unique: true } : x));
    return { ...t, fields: [...fields, files] };
  }),
});

/** The codes of a `ValidationError`, or what else was thrown. */
const codesOf = (e: unknown): unknown =>
  e instanceof ValidationError ? e.issues.map((i) => i.code) : e;

describe.each(STORAGES)('the order of refusals under link rules, %s storage', (storage) => {
  const schema = orderSchema();
  const contact = typeIn(schema, storage);
  const account = typeIn(schema, other(storage));
  let tenant: TestTenant;
  let db: TenantDb;
  let sys: RecordStore;
  let user: RecordStore;
  /** A1 is readable (`boolean` true), A2 is not. */
  let A1: string;
  let A2: string;
  const TAKEN = 'taken@example.test';

  const branches: AccessRule = {
    allow: true,
    when: FALSE,
    via: [{ field: f(contact, 'account') }, { field: f(contact, 'accounts') }],
  };
  const policy: AccessPolicy = {
    types: {
      [contact.id]: rule({ read: { allow: true }, create: branches, update: branches }),
      [account.id]: rule({ read: { allow: true, when: eq(f(account, 'boolean'), true) } }),
    },
  };
  const values = (over: Record<string, unknown>) => byId(contact, { text: 'Contact', ...over });

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    await publishUnique(db, schema);
    sys = storeOf(db, schema, systemPolicy());
    user = storeOf(db, schema, policy);
    A1 = (await sys.create(account.id, { values: byId(account, { text: 'A1', boolean: true }) }))
      .id;
    A2 = (await sys.create(account.id, { values: byId(account, { text: 'A2', boolean: false }) }))
      .id;
    await sys.create(contact.id, { values: values({ account: A1, email: TAKEN }) });
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('create: a row the rule refuses is ForbiddenError, also with a value another record holds', async () => {
    // Allowed by the rule, the taken value is what refuses the save.
    expect(
      codesOf(
        await errorOf(() =>
          user.create(contact.id, { values: values({ account: A1, email: TAKEN }) }),
        ),
      ),
    ).toEqual(['not_unique']);
    for (const link of [{ account: A2 }, { accounts: [A2] }, {}]) {
      expect(
        await errorOf(() => user.create(contact.id, { values: values({ ...link, email: TAKEN }) })),
      ).toBeInstanceOf(ForbiddenError);
    }
  });

  it('create: a row the rule refuses is ForbiddenError, also with a file that cannot be claimed', async () => {
    const files = [newId()];
    expect(
      codesOf(
        await errorOf(() => user.create(contact.id, { values: values({ account: A1, files }) })),
      ),
    ).toEqual(['unknown_file']);
    for (const link of [{ account: A2 }, { accounts: [A2] }]) {
      expect(
        await errorOf(() => user.create(contact.id, { values: values({ ...link, files }) })),
      ).toBeInstanceOf(ForbiddenError);
    }
  });

  it('update: a new row the rule refuses is ForbiddenError before not_unique and unknown_file', async () => {
    const one = await sys.create(contact.id, { values: values({ account: A1 }) });
    const many = await sys.create(contact.id, { values: values({ accounts: [A1] }) });
    const patch = (over: Record<string, unknown>) => ({
      expectedVersion: 1,
      values: byId(contact, over),
    });
    expect(
      codesOf(await errorOf(() => user.update(contact.id, one.id, patch({ email: TAKEN })))),
    ).toEqual(['not_unique']);
    expect(
      codesOf(await errorOf(() => user.update(contact.id, one.id, patch({ files: [newId()] })))),
    ).toEqual(['unknown_file']);
    expect(
      await errorOf(() => user.update(contact.id, one.id, patch({ account: A2, email: TAKEN }))),
    ).toBeInstanceOf(ForbiddenError);
    expect(
      await errorOf(() =>
        user.update(contact.id, many.id, patch({ accounts: [A2], email: TAKEN })),
      ),
    ).toBeInstanceOf(ForbiddenError);
    expect(
      await errorOf(() =>
        user.update(contact.id, many.id, patch({ accounts: [A2], files: [newId()] })),
      ),
    ).toBeInstanceOf(ForbiddenError);
    // Nothing of the refused saves stays.
    expect((await sys.get(contact.id, one.id))?.version).toBe(1);
    expect((await sys.get(contact.id, many.id))?.values[f(contact, 'accounts')]).toEqual([A1]);
  });
});
