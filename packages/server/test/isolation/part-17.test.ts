// K1, part 17 (docs/design/part-17.md section 5; step T17OS02, which T17OS14 adds to): purchase
// orders and goods receipts of another tenant. Case 1: the four tables have row factories and are in
// the catalog with row security, so isolation/tables.test.ts covers them. Case 4, the half of the
// database: as the client role in A, a line that names a document of B is refused like one that
// names nothing. Case 5: with the setting of the system's writes on, B's order lines are not there
// for A, and a line of A's own placed order keeps the rule of 1700.
//
// Set up once: two light tenants, whose rows are written as the client role by the steps of the
// system (packages/db/test/documents/purchasing-support.ts); no template and no record store. Each
// case makes its own documents, so the cases pass in any order.
import './faults.ts';
import type { SqlRunner, TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  closedPurchase,
  draftPurchase,
  LINES,
  lineRow,
  PURCHASE_TABLES,
  type PurchaseDocument,
} from '../../../db/test/documents/purchasing-support.ts';
import {
  documentWrite,
  must,
  newEntity,
  OK,
  outcome,
  put,
  putOutcome,
} from '../../../db/test/documents/support.ts';
import { tenantRows } from './registry.ts';
import { changed, fingerprint, type Tenant } from './world.ts';

const PARENT = 'DOCUMENT_PARENT';
const DENIED = '42501';

describe('part 17: the purchasing tables', () => {
  it('part 17 case 1: the four tables have row factories and are in the catalog, so isolation/tables.test.ts covers them', async () => {
    const tenantId = newId();
    for (const table of PURCHASE_TABLES) {
      const made = tenantRows[table]?.(tenantId);
      expect(made?.row.tenant_id, `the row factory of ${table}`).toBe(tenantId);
      for (const parent of made?.parents ?? []) expect(parent.row.tenant_id).toBe(tenantId);
    }
    // The suite makes its cases of the tables the catalog lists: `tenant table <name>: …`.
    const catalog = await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select c.relname::text as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname = any($1::text[])
          order by c.relname`,
        [[...PURCHASE_TABLES]],
      ),
    );
    expect(catalog).toEqual(PURCHASE_TABLES.map((name) => ({ name, rls: true, forced: true })));
  });
});

describe('part 17: purchase orders and receipts of another tenant', () => {
  let a: TestTenant;
  let b: TestTenant;
  const made: string[] = [];
  beforeAll(async () => {
    [a, b] = await Promise.all([createTestTenant(), createTestTenant()]);
    made.push(a.tenantId, b.tenantId);
  }, 60_000);
  afterAll(async () => {
    for (const id of made.splice(0)) await purgeTenant(id);
  }, 60_000);

  /** As the client role in a tenant, committed on request. */
  const asClient = <T>(t: TestTenant, fn: (c: SqlRunner) => Promise<T>, commit = false) =>
    inTenant('client', t.target, t.tenantId, fn, commit);
  /** Everything B holds, as text per table. */
  const holdingsOfB = () =>
    fingerprint({ ids: { tenantId: b.tenantId, ownerId: newId() } } as Tenant);

  it.each([
    ['a receipt line', 'rt_purchase_receipt'],
    ['an order line', 'rt_purchase_order'],
  ] as [string, PurchaseDocument][])(
    'part 17 case 4: as the client role in A, %s naming a document of B is DOCUMENT_PARENT, as an unknown id is',
    async (_what, document) => {
      const { table, column } = LINES[document];
      const ofB = await asClient(
        b,
        async (c) => {
          const entity = await newEntity(c, b.tenantId);
          return [
            await draftPurchase(c, document, b.tenantId),
            (await closedPurchase(c, document, b.tenantId, entity)).document,
            (await closedPurchase(c, document, b.tenantId, entity, 'reversed')).document,
          ];
        },
        true,
      );
      const before = await holdingsOfB();
      // Kept, so that a change of B would be there to be seen.
      const got = await asClient(
        a,
        async (c) => {
          const mine = await draftPurchase(c, document, a.tenantId);
          const own = lineRow(document, a.tenantId, mine);
          const move = `update tenant.${table} set ${column} = $2::uuid where id = $1::uuid`;
          const out: Record<string, string[]> = {};
          for (const on of [false, true]) {
            await documentWrite(c, on);
            // The control: a line of A's own draft is taken and may be written.
            const line = { ...own, id: newId() };
            expect(await putOutcome(c, table, line)).toBe(OK);
            await must(c, move, [line.id, mine]);
            const inserts: string[] = [];
            const updates: string[] = [];
            for (const id of [...ofB, newId()]) {
              inserts.push(await putOutcome(c, table, lineRow(document, a.tenantId, id)));
              updates.push(await outcome(c, move, [line.id, id]));
            }
            out[`inserts ${on}`] = inserts;
            out[`moves ${on}`] = updates;
          }
          return out;
        },
        true,
      );
      const refused = [PARENT, PARENT, PARENT, PARENT];
      expect(got).toEqual({
        'inserts false': refused,
        'moves false': refused,
        'inserts true': refused,
        'moves true': refused,
      });
      expect(changed(before, await holdingsOfB()), 'what of tenant B changed').toEqual([]);
    },
  );

  it("part 17 case 5: with the setting on, B's order lines are not there for the client role in A, and a line of A's own placed order keeps its rule", async () => {
    const LINE = 'rt_purchase_order_line';
    const own = await asClient(
      a,
      async (c) =>
        closedPurchase(c, 'rt_purchase_order', a.tenantId, await newEntity(c, a.tenantId)),
      true,
    );
    // B has a line of a draft, one of a placed order, and one under the id of A's own line.
    const ofB = await asClient(
      b,
      async (c) => {
        const entity = await newEntity(c, b.tenantId);
        const draft = await draftPurchase(c, 'rt_purchase_order', b.tenantId);
        const line = lineRow('rt_purchase_order', b.tenantId, draft);
        await put(c, LINE, line);
        const twin = await closedPurchase(c, 'rt_purchase_order', b.tenantId, entity, 'posted', {
          document: { id: own.document },
          line: { id: own.line },
        });
        const placed = await closedPurchase(c, 'rt_purchase_order', b.tenantId, entity);
        return { ids: [String(line.id), placed.line], twin: twin.line };
      },
      true,
    );
    expect(ofB.twin).toBe(own.line);
    const before = await holdingsOfB();

    await asClient(
      a,
      async (c) => {
        await documentWrite(c, true);
        const count = async (text: string, params: unknown[]) =>
          (await c.query(`${text} returning id`, params)).length;
        for (const id of [...ofB.ids, newId()]) {
          expect(await c.query(`select id from tenant.${LINE} where id = $1::uuid`, [id])).toEqual(
            [],
          );
          const receive = `update tenant.${LINE} set received_quantity = 7 where id = $1::uuid`;
          expect(await count(receive, [id])).toBe(0);
          // No line is deleted at all, so nothing tells a line of B from an unknown id.
          const gone = `delete from tenant.${LINE} where id = $1::uuid`;
          expect(await outcome(c, gone, [id])).toBe(DENIED);
        }
        const rows = await c.query<{ t: string }>(
          `select tenant_id::text as t from tenant.${LINE}`,
        );
        expect(new Set(rows.map((r) => r.t))).toEqual(new Set([a.tenantId]));

        // A's own placed line, under an id that B has too.
        const set = (what: string) => `update tenant.${LINE} set ${what} where id = $1::uuid`;
        expect(await count(set('received_quantity = 3'), [own.line])).toBe(1);
        expect(await outcome(c, set(`description = 'x'`), [own.line])).toBe('DOCUMENT_POSTED');
        expect(await outcome(c, set('net_amount = 1'), [own.line])).toBe('DOCUMENT_POSTED');
        await documentWrite(c, false);
        expect(await outcome(c, set('received_quantity = 4'), [own.line])).toBe(
          'DOCUMENT_SYSTEM_COLUMN',
        );
      },
      true,
    );
    expect(changed(before, await holdingsOfB()), 'what of tenant B changed').toEqual([]);
  });
});
