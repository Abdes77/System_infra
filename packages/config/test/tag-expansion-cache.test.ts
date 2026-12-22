// T12DS02a (docs/design/part-12.md 2.12; Q12.36): `loadAccess` expands the tag rules of the held
// roles once per loaded stack and role set (`roleExpansionStats`), so nothing slows down per
// request. Two calls for the same tenant, version and roles compute once; another role set, a new
// version or another tenant computes again, and never gets another's roles; a preview is its own
// stack and never reads a published entry. Each tenant is made once. T12DS11 measures K3 with it.
import type { RoleCache } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ConfigDoc } from '../src/index.ts';
import {
  applyDraftOps,
  type DraftOp,
  getDraft,
  loadAccess,
  type PreviewOptions,
  publish,
  resetLoaderCaches,
  roleExpansionStats,
} from '../src/server/index.ts';
import { purgeTenants, type Tenant, tenantWith, userActor } from './contract/helpers.ts';

const id = (n: number): string => `0190f913-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const NAME = id(11);
const SALARY = id(12);
const NOTE = id(13);
const CLERK = id(21);
const OTHER = id(22);
const U1 = id(31);
const U2 = id(32);
const U3 = id(33);
const en = (text: string) => ({ en: text });

const field = (fieldId: string, key: string, order: number, tags?: string[]) => ({
  id: fieldId,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId: TYPE, name: en(key), order, type: 'text', ...(tags ? { tags } : {}) },
});
const role = (roleId: string, key: string, tagRules: Record<string, string>) => ({
  id: roleId,
  kind: 'role',
  key,
  rev: 1,
  body: { name: en(key), grants: {}, rules: { [TYPE]: { read: { allow: true } } }, tagRules },
});
/** A tenant whose clerk hides the fields tagged `hide`; the salary and the note carry it. */
const docWith = (salaryTag: string, noteTag: string): ConfigDoc =>
  ({
    schemaVersion: 2,
    objects: [
      {
        id: TYPE,
        kind: 'record_type',
        key: 'x_staff',
        rev: 1,
        body: { name: en('Staff'), pluralName: en('Staff'), storage: 'json' },
      },
      field(NAME, 'x_name', 1),
      field(SALARY, 'x_salary', 2, [salaryTag]),
      field(NOTE, 'x_note', 3, [noteTag]),
      role(CLERK, 'x_clerk', { hide: 'hidden' }),
      role(OTHER, 'x_other', { hide: 'readonly' }),
    ],
  }) as unknown as ConfigDoc;

const table: Record<string, string[]> = { [U1]: [CLERK], [U2]: [CLERK], [U3]: [CLERK, OTHER] };
const roles: RoleCache = {
  get: async (_db, userId) => [...(table[userId] ?? [])],
  clear: () => undefined,
};
let a: Tenant;
let b: Tenant;
const ask = (t: Tenant, user: string, preview?: PreviewOptions) =>
  loadAccess({ tenantId: t.tenantId, user: { id: user }, features: [], roles, preview });
const hiddenOf = async (t: Tenant, user: string, preview?: PreviewOptions) =>
  [...((await ask(t, user, preview)).policy.types[TYPE]?.hidden ?? [])].sort();

beforeAll(async () => {
  // Tenant A hides the salary from the clerk, tenant B the note: same role ids, other schemas.
  a = await tenantWith(docWith('hide', 'keep'), [], 2);
  b = await tenantWith(docWith('keep', 'hide'), [], 2);
});
beforeEach(() => resetLoaderCaches());
afterAll(async () => {
  resetLoaderCaches();
  await purgeTenants();
});

describe('the expansion of tag rules in loadAccess', () => {
  it('two calls for the same tenant, version and roles compute once', async () => {
    expect(await hiddenOf(a, U1)).toEqual([SALARY]);
    expect(roleExpansionStats()).toEqual({ expanded: 1, hits: 0 });
    // Another user with the same roles, and the first again: the kept roles.
    expect(await hiddenOf(a, U2)).toEqual([SALARY]);
    expect(await hiddenOf(a, U1)).toEqual([SALARY]);
    expect(roleExpansionStats()).toEqual({ expanded: 1, hits: 2 });
  });

  it('another role set computes again', async () => {
    await ask(a, U1);
    await ask(a, U3);
    expect(roleExpansionStats()).toEqual({ expanded: 2, hits: 0 });
    await ask(a, U3);
    expect(roleExpansionStats()).toEqual({ expanded: 2, hits: 1 });
  });

  it('another tenant computes again and never gets the roles of the first', async () => {
    expect(await hiddenOf(a, U1)).toEqual([SALARY]);
    expect(await hiddenOf(b, U1)).toEqual([NOTE]);
    expect(roleExpansionStats()).toEqual({ expanded: 2, hits: 0 });
    expect(await hiddenOf(a, U1)).toEqual([SALARY]);
    expect(await hiddenOf(b, U1)).toEqual([NOTE]);
    expect(roleExpansionStats()).toEqual({ expanded: 2, hits: 2 });
  });

  it('a preview never reuses a published entry, and a new version computes again', async () => {
    expect(await hiddenOf(a, U1)).toEqual([SALARY]);
    // A draft that moves the tag from the salary to the note.
    const draft = await getDraft(a.db);
    if (!draft) throw new Error('not provisioned');
    const moved = docWith('keep', 'hide').objects.filter(
      (o) => o.id === SALARY || o.id === NOTE,
    ) as { id: string; body: unknown }[];
    const ops = moved.map((o) => ({ op: 'update', id: o.id, body: o.body })) as DraftOp[];
    const after = await applyDraftOps(a.db, userActor, { expectedRev: draft.rev, ops });
    const preview: PreviewOptions = { stack: 'full', readOnly: true };
    // The note by the draft's tags; the salary by the published ones, whose role set (kept) bounds
    // the preview (configuration.md §8.3).
    expect(await hiddenOf(a, U1, preview)).toEqual([SALARY, NOTE]);
    expect(roleExpansionStats()).toEqual({ expanded: 2, hits: 1 });
    // Each preview is a stack of its own; the published entry stays as it was.
    expect(await hiddenOf(a, U1, preview)).toEqual([SALARY, NOTE]);
    expect(await hiddenOf(a, U1)).toEqual([SALARY]);
    expect(roleExpansionStats()).toEqual({ expanded: 3, hits: 3 });

    await publish(a.db, userActor, { baseVersion: after.baseVersion, expectedRev: after.rev });
    expect(await hiddenOf(a, U1)).toEqual([NOTE]);
    expect(roleExpansionStats()).toEqual({ expanded: 4, hits: 3 });
    expect(await hiddenOf(a, U1)).toEqual([NOTE]);
    expect(roleExpansionStats()).toEqual({ expanded: 4, hits: 4 });
  });

  it('keeps at most 500 role sets per stack, the least recently used going first', async () => {
    // Ids that name no role still make a role set of their own: the bound holds for any input.
    const sets = Array.from({ length: 501 }, (_, i) => [CLERK, id(1000 + i)]);
    const many: RoleCache = {
      get: async (_db, userId) => sets[Number(userId.slice(-4))] ?? [],
      clear: () => undefined,
    };
    const user = (i: number) => id(i);
    const run = (i: number) =>
      loadAccess({ tenantId: a.tenantId, user: { id: user(i) }, features: [], roles: many });
    for (let i = 0; i < 501; i += 1) await run(i);
    expect(roleExpansionStats()).toEqual({ expanded: 501, hits: 0 });
    await run(500);
    expect(roleExpansionStats()).toEqual({ expanded: 501, hits: 1 });
    await run(0);
    expect(roleExpansionStats()).toEqual({ expanded: 502, hits: 1 });
  });
});
