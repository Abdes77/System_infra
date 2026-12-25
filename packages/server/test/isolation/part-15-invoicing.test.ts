// K1, part 15, invoicing (docs/design/part-15.md section 5). Case 8 (settings): in A,
// `invoicing.settings.get` and `.set` with B's legal entity id get the answer of a random id, B's
// settings row stays as it was and A gets no row; a page of B named in A's own settings is refused
// like a random one. One world, built once for the file; later steps of T15I add their cases to it.
// The cases of the other tracks of part 15 are in their own files.
import './faults.ts';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { callAs } from './api.ts';
import { changed, createWorld, fingerprint, leaksOf, type Tenant, type World } from './world.ts';

const app = testApp();
let w: World;
beforeAll(async () => {
  w = await createWorld(app);
  for (const t of [w.a, w.b]) await overrideFeatures(t.ids.tenantId, { 'invoicing.core': true });
}, 180_000);

/** A call as the owner of `t` on its own host. */
const as = (t: Tenant, path: string, input?: unknown) =>
  callAs(app, { host: t.ids.host, cookie: t.owner.cookie }, path, input);

/** The invoicing settings rows of a tenant as the migrator reads them in it. */
const settingsRows = (t: Tenant): Promise<Record<string, unknown>[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.ids.tenantId]);
    const rows = await c.query(
      `select legal_entity_id::text as entity, x::text as row from tenant.invoicing_settings x
        order by legal_entity_id`,
    );
    await c.query('commit');
    return rows;
  });

/** The version of an entity's settings as its own tenant's owner reads it. */
const versionOf = async (t: Tenant): Promise<number> => {
  const res = await as(t, 'invoicing.settings.get', { legalEntityId: t.ids.entityId });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { version: number }).version;
};

describe('part 15: the invoicing settings with ids of another tenant', () => {
  beforeAll(async () => {
    // B has settings that show in any answer that holds them.
    const res = await as(w.b, 'invoicing.settings.set', {
      legalEntityId: w.b.ids.entityId,
      expectedVersion: await versionOf(w.b),
      patch: {
        paymentTermsDays: 77,
        accounts: [{ kind: 'bankgiro', account: '5050-1055' }],
        footer: { en: `${w.b.sentinel} footer` },
      },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  });

  it("part 15 case 8 (settings): get and set in A with B's entity id answer as for a random id, and B's row is unchanged", async () => {
    const before = await fingerprint(w.b);
    const rowsOfB = await settingsRows(w.b);
    expect(rowsOfB.map((r) => r.entity)).toEqual([w.b.ids.entityId]);
    const rowsOfA = await settingsRows(w.a);

    const patch = { paymentTermsDays: 1, footer: { en: 'k1 taken over' } };
    const stored = await versionOf(w.b);
    const calls: [string, Record<string, unknown>][] = [
      ['invoicing.settings.get', {}],
      ['invoicing.settings.set', { patch }],
      ['invoicing.settings.set', { patch, expectedVersion: 0 }],
      ['invoicing.settings.set', { patch, expectedVersion: stored }],
      // Neither a patch that changes nothing nor one the rules refuse tells the two apart.
      ['invoicing.settings.set', { patch: {}, expectedVersion: stored }],
      ['invoicing.settings.set', { patch: { paymentTermsDays: 999 }, expectedVersion: stored }],
    ];
    for (const [path, rest] of calls) {
      const shown = `${path} ${JSON.stringify(rest)}`;
      const withB = await as(w.a, path, { legalEntityId: w.b.ids.entityId, ...rest });
      expect(withB.status, shown).toBe(404);
      expect((withB.data as { code?: string }).code, shown).toBe('NOT_FOUND');
      expect(leaksOf(withB.data, w.b), shown).toEqual([]);
      const random = await as(w.a, path, { legalEntityId: newId(), ...rest });
      expect(withB, shown).toEqual(random);
    }

    expect(await settingsRows(w.b), "B's settings").toEqual(rowsOfB);
    expect(await settingsRows(w.a), "A's settings").toEqual(rowsOfA);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

    // The control: the same calls with A's own entity are answered and hold nothing of B.
    const own = await as(w.a, 'invoicing.settings.set', {
      legalEntityId: w.a.ids.entityId,
      expectedVersion: await versionOf(w.a),
      patch,
    });
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    expect(own.data).toMatchObject({ legalEntityId: w.a.ids.entityId, ...patch });
    expect(leaksOf(own.data, w.b)).toEqual([]);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it("part 15 case 8 (settings): a page of B in A's own settings is refused like a random one", async () => {
    const before = await fingerprint(w.b);
    const set = async (pageId: string) =>
      as(w.a, 'invoicing.settings.set', {
        legalEntityId: w.a.ids.entityId,
        expectedVersion: await versionOf(w.a),
        patch: { printPageId: pageId, emailPageId: pageId },
      });
    const withB = await set(w.b.ids.pageId);
    expect(withB.status, JSON.stringify(withB.data)).toBe(422);
    expect((withB.data as { data?: { issues?: unknown } }).data?.issues).toEqual([
      { path: 'patch.printPageId', code: 'unknown_page' },
      { path: 'patch.emailPageId', code: 'unknown_page' },
    ]);
    expect(leaksOf(withB.data, w.b)).toEqual([]);
    expect(withB).toEqual(await set(newId()));
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    // The control: a page of A's own is taken.
    const own = await set(w.a.ids.pageId);
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    expect(own.data).toMatchObject({ printPageId: w.a.ids.pageId, emailPageId: w.a.ids.pageId });
  });
});
