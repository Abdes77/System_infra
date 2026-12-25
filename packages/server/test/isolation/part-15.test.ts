// K1, part 15 (docs/design/part-15.md section 5, as changed by R1 and R7). Case 1: the three tax
// tables of the tenant database (migrations 1500 to 1502) have row factories, and the table-driven
// suite of isolation/tables.test.ts, which reads the catalog, lists them. Cases 2 to 4 run on one
// world, both tenants' entities in Sweden with the shipped pack applied: settings and registrations
// in A with B's ids (2), a VAT number both tenants check (3), and the tax applier run for both at
// once (4, on an entity of its own per tenant). They may run in any order.
import './faults.ts';
import { readFileSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type PackApplier, packAppliers, usePackAppliersForTests } from '../../src/packs/index.ts';
import { testApp } from '../../src/testing.ts';
import { callAs } from './api.ts';
import { tenantRows } from './registry.ts';
import {
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  refresh,
  type Tenant,
  type World,
} from './world.ts';

describe('part 15: the tax tables of the tenant database', () => {
  const TAX_TABLES = ['tax_entity_settings', 'tax_registrations', 'tax_vat_checks'];

  it('part 15 case 1: the three tax tables have row factories, so isolation/tables.test.ts covers them', async () => {
    const tenantId = newId();
    for (const table of TAX_TABLES) {
      expect(typeof tenantRows[table], `the row factory of ${table}`).toBe('function');
      expect(tenantRows[table]?.(tenantId).row.tenant_id, table).toBe(tenantId);
    }
    // The suite reads the catalog (it lists every table of schema tenant that has a factory),
    // so the guard is that the catalog holds the tables and each is protected for it to apply.
    const catalog = await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select c.relname::text as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname = any($1::text[])
          order by c.relname`,
        [TAX_TABLES],
      ),
    );
    expect(catalog).toEqual(TAX_TABLES.map((name) => ({ name, rls: true, forced: true })));
    const suite = readFileSync(new URL('./tables.test.ts', import.meta.url), 'utf8');
    expect(suite).toContain("n.nspname = 'tenant'");
    expect(suite).toContain('tenantRows[name]');
  });
});

describe('part 15: the tax setup of two tenants', () => {
  const app = testApp();
  let w: World;
  beforeAll(async () => {
    w = await createWorld(app);
    await Promise.all(
      [w.a, w.b].map(async (side) => {
        await refresh(side);
        const { entityId: id, entityVersion: expectedVersion } = side.ids;
        const patch = { country: 'SE' };
        await answered(side, 'money.entities.update', { id, expectedVersion, patch });
        await answered(side, 'money.packs.apply', { legalEntityId: id });
      }),
    );
  }, 180_000);
  afterEach(() => usePackAppliersForTests(null));

  const as = (side: Tenant, path: string, input?: unknown) =>
    callAs(app, { host: side.ids.host, cookie: side.owner.cookie }, path, input);
  const answered = async <T>(side: Tenant, path: string, input?: unknown): Promise<T> => {
    const answer = await as(side, path, input);
    expect(answer.status, `${path} ${JSON.stringify(answer.data)}`).toBe(200);
    return answer.data as T;
  };

  it("part 15 case 2: the settings and registrations procedures in A with B's ids are the NOT_FOUND of an unknown id, and B's rows stay the same", async () => {
    const before = await fingerprint(w.b);
    const byEntity: [string, object][] = [
      ['finance.tax.codes.list', {}],
      ['finance.tax.settings.get', {}],
      // B's settings are at version 1 (its apply wrote them), so this one would be a valid change.
      ['finance.tax.settings.set', { expectedVersion: 1, offeredCodes: [] }],
      ['finance.tax.settings.set', { expectedVersion: 0, exemptionOptions: ['no such one'] }],
      ['finance.tax.registrations.list', {}],
      [
        'finance.tax.registrations.create',
        { country: 'DE', scheme: 'vat', vatNumber: 'DE123456788', validFrom: '2026-01-01' },
      ],
      // The key of B's own registration: a conflict would tell A that B has it.
      [
        'finance.tax.registrations.create',
        { country: 'SE', scheme: 'vat', vatNumber: 'SE556677889901', validFrom: '2026-01-01' },
      ],
      ['finance.vat.check', { vatNumber: 'DE123456788' }],
    ];
    const byRegistration: [string, object][] = [
      [
        'finance.tax.registrations.update',
        { expectedVersion: 1, patch: { validTo: '2030-12-31' } },
      ],
      ['finance.tax.registrations.update', { expectedVersion: 7, patch: {} }],
      ['finance.tax.registrations.remove', {}],
    ];
    for (const [member, idOfB, calls] of [
      ['legalEntityId', w.b.ids.entityId, byEntity],
      ['id', w.b.ids.taxRegistrationId, byRegistration],
    ] as const) {
      for (const [path, more] of calls) {
        const at = `${path} ${JSON.stringify(more)}`;
        const unknown = await as(w.a, path, { [member]: newId(), ...more });
        expect(unknown.status, at).toBe(404);
        expect((unknown.data as { code?: string }).code, at).toBe('NOT_FOUND');
        for (const id of [idOfB, idOfB.toUpperCase()]) {
          expect(await as(w.a, path, { [member]: id, ...more }), at).toEqual(unknown);
        }
      }
    }
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

    // The control: with its own ids A is answered its own, and that changes nothing of B either.
    const { entityId: legalEntityId, taxRegistrationId: id } = w.a.ids;
    const own = [
      await answered(w.a, 'finance.tax.settings.get', { legalEntityId }),
      await answered(w.a, 'finance.tax.registrations.list', { legalEntityId }),
      await answered(w.a, 'finance.tax.registrations.update', {
        id,
        expectedVersion: 1,
        patch: { validTo: '2030-12-31' },
      }),
    ];
    expect(own).toMatchObject([
      { legalEntityId, version: 1 },
      { registrations: [{ id, legalEntityId, vatNumber: w.a.sentinel }] },
      { id, legalEntityId, version: 2 },
    ]);
    expect(leaksOf(own, w.b), 'B in the answers').toEqual([]);
    const ofB = await answered<{ registrations: { id: string }[] }>(
      w.b,
      'finance.tax.registrations.list',
      { legalEntityId: w.b.ids.entityId },
    );
    expect(ofB.registrations.map((r) => r.id)).toEqual([w.b.ids.taxRegistrationId]);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it("part 15 case 3: a number B checked is asked again by finance.vat.check in A, which stores a row of A's own, and finance.vat.history in A lists none of B's", async () => {
    interface Check {
      status: string;
      name: string;
    }
    const vatNumber = 'FR12345678902';
    const checksOf = (side: Tenant) =>
      asTableOwner(
        side.ids.tenantId,
        `select tenant_id::text as tenant, id::text as id, name from tenant.tax_vat_checks
          where country = 'FR'`,
      );
    await answered(w.b, 'finance.vat.check', { vatNumber });
    // The fixture answers every tenant alike, so B's evidence is marked with B's sentinel.
    await asTableOwner(
      w.b.ids.tenantId,
      `update tenant.tax_vat_checks
          set name = $1, address = $1, request_identifier = $1 where country = 'FR'`,
      [w.b.sentinel],
    );
    // The control: B itself is answered from that row, without asking again.
    const again = await answered<Check>(w.b, 'finance.vat.check', { vatNumber });
    expect(again.name).toBe(w.b.sentinel);
    const [rowOfB, ...more] = await checksOf(w.b);
    expect(more).toEqual([]);
    const before = await fingerprint(w.b);

    expect(await answered(w.a, 'finance.vat.history', { vatNumber })).toEqual({ checks: [] });
    const check = await answered<Check>(w.a, 'finance.vat.check', { vatNumber });
    expect(check.status).toBe('valid');
    expect(check.name).toMatch(/^Fixture FR /);
    const history = await answered<{ checks: Check[] }>(w.a, 'finance.vat.history', { vatNumber });
    expect(history).toEqual({ checks: [check] });
    expect(leaksOf([check, history], w.b), 'B in the answers').toEqual([]);
    expect(JSON.stringify([check, history])).not.toContain(String(rowOfB?.id));

    const rowsOfA = await checksOf(w.a);
    expect(rowsOfA).toEqual([
      { tenant: w.a.ids.tenantId, id: expect.any(String), name: check.name },
    ]);
    expect(rowsOfA[0]?.id).not.toBe(rowOfB?.id);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it("part 15 case 4: the tax applier run for A and B at the same time writes its caller's row only, and nothing when a later applier throws", async () => {
    const sides = [w.a, w.b];
    const ids = await Promise.all(
      sides.map(async (side) => {
        const made = await answered<{ id: string }>(side, 'money.entities.create', {
          code: 'K1TAX',
          name: 'k1 tax applier',
          baseCurrency: 'SEK',
          country: 'SE',
        });
        return made.id;
      }),
    );
    const tax = packAppliers().find((applier) => applier.part === 'tax') as PackApplier;
    expect(tax, 'the tax applier is registered').toBeDefined();
    /** An applier that ends only when it runs for both tenants: both transactions are open. */
    const together = (part: string): PackApplier => {
      let inside = 0;
      let bothIn = () => {};
      const both = new Promise<void>((resolve) => {
        bothIn = resolve;
      });
      return {
        part,
        apply: async () => {
          inside += 1;
          if (inside === sides.length) bothIn();
          await both;
        },
      };
    };
    const applyBoth = () =>
      Promise.all(sides.map((side, i) => as(side, 'money.packs.apply', { legalEntityId: ids[i] })));
    /** Every settings row a tenant holds. */
    const settingsIn = (side: Tenant) =>
      asTableOwner(
        side.ids.tenantId,
        `select tenant_id::text as tenant, legal_entity_id::text as entity, pack_id as pack,
                version, updated_by::text as by
           from tenant.tax_entity_settings order by legal_entity_id`,
      );

    // The tax applier has written for both when the last one throws: all of it is rolled back.
    let written = 0;
    const before = await Promise.all(sides.map(fingerprint));
    usePackAppliersForTests([
      together('k1_before'),
      tax,
      {
        part: 'k1_after',
        apply: async (tx, _ctx, entity) => {
          const rows = await tx.query(
            'select 1 as one from tenant.tax_entity_settings where legal_entity_id = $1::uuid',
            [entity.id],
          );
          written += rows.length;
          throw new Error('k1: the last applier throws');
        },
      },
    ]);
    expect((await applyBoth()).map((answer) => answer.status)).toEqual([500, 500]);
    expect(written, 'the tax applier wrote for both before').toBe(sides.length);
    const after = await Promise.all(sides.map(fingerprint));
    for (const i of sides.keys()) {
      expect(changed(before[i] ?? {}, after[i] ?? {}), 'what a failed apply left').toEqual([]);
    }

    const held = await Promise.all(sides.map(settingsIn));
    usePackAppliersForTests([together('k1_before'), tax, together('k1_after')]);
    const answers = await applyBoth();
    for (const [i, side] of sides.entries()) {
      const { tenantId, ownerId } = side.ids;
      expect(answers[i]?.status, JSON.stringify(answers[i]?.data)).toBe(200);
      expect(answers[i]?.data).toMatchObject({ legalEntityId: ids[i] });
      expect(await settingsIn(side)).toEqual([
        ...(held[i] ?? []),
        { tenant: tenantId, entity: ids[i], pack: 'se', version: 1, by: ownerId },
      ]);
      const events = await asTableOwner(
        tenantId,
        `select payload ->> 'id' as id from tenant.outbox
          where topic = 'finance.tax.changed' and payload ->> 'id' = any($1::text[])`,
        [ids],
      );
      expect(events).toEqual([{ id: ids[i] }]);
    }
  });
});
