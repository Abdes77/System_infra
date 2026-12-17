// K1, the platform functions: every function of schema `platform_api` that `erp_client` may
// execute (from the catalog), called as erp_client with ids of tenant B in place of A's, among
// them B's member, invitation and subscription ids. The registry
// (packages/server/test/isolation-inputs/platform-api.ts) gives each argument and the ids to swap;
// a function without an entry fails. A swapped call answers nothing of B, or refuses, unless the
// contract has the function trust that id (tenancy.md §3); nothing of B changes either way.
// A function erp_client may not execute has no entry; `branding_set` (F-02) has its own case.
// A function that takes no id and answers data of no tenant (`ACROSS_TENANTS`) has an entry that
// swaps nothing and its own case below.
import './faults.ts';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { ACROSS_TENANTS } from '../isolation-inputs/platform-api.ts';
import type { PlatformArg } from '../isolation-inputs/types.ts';
import { platformInputs } from './registry.ts';
import { changed, createWorld, fingerprint, leaksOf, type World } from './world.ts';

const catalog = (
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `select p.proname::text as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api'
          and has_function_privilege('erp_client', p.oid, 'EXECUTE') order by 1`,
    ),
  )
).map((r) => String(r.name));

let w: World;
let before: Record<string, string>;
beforeAll(async () => {
  w = await createWorld(testApp());
  before = await fingerprint(w.b);
}, 180_000);

/** A jsonb argument as JSON text; a `uuid[]` argument as an array literal (`{a,b}`). */
const encode = (arg: PlatformArg, value: unknown): unknown => {
  if (arg.type === 'jsonb' && value !== null) return JSON.stringify(value);
  if (arg.type === 'uuid[]' && Array.isArray(value)) return `{${value.join(',')}}`;
  return value;
};

/** The rows the call answers as erp_client, or the SQLSTATE it is refused with. */
async function callAsClient(name: string, args: PlatformArg[], values: unknown[]) {
  const params = args.map((a, i) => `$${i + 1}::${a.type}`).join(', ');
  return withConn('client', 'platform', (c) =>
    c
      .query(
        `select * from platform_api.${name}(${params})`,
        values.map((v, i) => encode(args[i] as PlatformArg, v)),
      )
      .then(
        (rows) => ({ rows, code: null as string | null }),
        (e: { code?: string }) => ({ rows: [], code: String(e.code ?? e) }),
      ),
  );
}

describe('the platform functions, as erp_client', () => {
  it('reads the functions from the catalog, and the registry names no other', () => {
    expect(catalog.length).toBeGreaterThan(10);
    expect(Object.keys(platformInputs).filter((n) => !catalog.includes(n))).toEqual([]);
    // An entry that swaps no id would make no case: the function would be covered in name only.
    // The functions that take no id at all are pinned by name and each has its own case below.
    expect(Object.keys(ACROSS_TENANTS)).toEqual(['plans_public']);
    const swapless = Object.entries(platformInputs)
      .filter(([n]) => !Object.hasOwn(ACROSS_TENANTS, n))
      .filter(([, e]) => !e.args.some((a) => (a.swap ?? []).length > 0))
      .map(([n]) => n);
    expect(swapless, 'functions whose entry swaps no id of B').toEqual([]);
  });

  for (const name of catalog) {
    const entry = platformInputs[name];
    if (!entry) {
      it(`platform function ${name}: has an entry in packages/server/test/isolation-inputs/platform-api.ts`, () => {
        expect.fail(`no isolation input for platform_api.${name}`);
      });
      continue;
    }
    entry.args.forEach((arg, index) => {
      for (const kind of arg.swap ?? []) {
        it(`platform function ${name}: argument ${index + 1} is B's ${kind} in place of A's ${arg.id}`, async () => {
          if (!arg.id) throw new Error(`argument ${index + 1} of ${name} swaps but names no id`);
          const swapped = w.b.ids[kind];
          const ids = { ...w.a.ids, [arg.id]: swapped };
          const values = entry.args.map((a, i) => (i === index ? a.value(ids) : a.value(w.a.ids)));
          expect(JSON.stringify(values[index]), 'the argument carries the swapped id').toContain(
            String(swapped),
          );
          const answer = await callAsClient(name, entry.args, values);
          if (!entry.trusted?.includes(kind)) {
            expect(leaksOf(answer.rows, w.b, [String(swapped)]), JSON.stringify(answer)).toEqual(
              [],
            );
          }
          expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
        });
      }
    });
  }

  // ACROSS_TENANTS: `plans_public` (migration 0641) takes no id. As erp_client it answers the
  // active public plans, each row exactly the plan columns, and no id of A or B; nothing of B
  // changes.
  it('platform function plans_public: answers plan data only, no id of either tenant', async () => {
    expect(catalog, 'erp_client may execute it').toContain('plans_public');
    expect(platformInputs.plans_public?.args).toEqual([]);
    const answer = await callAsClient('plans_public', [], []);
    expect(answer.code).toBeNull();
    const columns = 'description features key limits name seat_max seat_min sort';
    for (const row of answer.rows) expect(Object.keys(row).sort().join(' ')).toBe(columns);
    // Every plan it answers is active and public; the world's own plan is neither.
    const keys = answer.rows.map((r) => String(r.key));
    const hidden = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select key from platform.plans
          where key = any($1::text[]) and not (status = 'active' and public)`,
        [keys],
      ),
    );
    expect(hidden).toEqual([]);
    expect(keys).not.toContain('isolation');
    expect(leaksOf(answer.rows, w.b, [])).toEqual([]);
    expect(leaksOf(answer.rows, w.a, [])).toEqual([]);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // F-02 (tenancy.md §1.4, migration 0102): `branding_set` is granted to erp_admin only, so the
  // catalog above does not list it and the registry has no entry. The refusal is pinned here.
  it("platform function branding_set: erp_client with B's tenantId is refused with 42501, B's branding stays", async () => {
    expect(catalog, 'erp_client may not execute it').not.toContain('branding_set');
    expect(Object.keys(platformInputs)).not.toContain('branding_set');
    const brandingOfB = async (): Promise<unknown> =>
      (
        await withConn('migrator', 'platform', (c) =>
          c.query('select branding from platform.tenants where id = $1::uuid', [w.b.ids.tenantId]),
        )
      )[0]?.branding;
    const was = await brandingOfB();
    expect(was, 'the world set a logo for B (as erp_admin)').toEqual({
      logoFileId: w.b.ids.fileId,
    });
    const args: PlatformArg[] = [
      { type: 'uuid', value: (t) => t.tenantId },
      { type: 'jsonb', value: () => ({ colors: { primary: '#123456' } }) },
    ];
    const answer = await callAsClient(
      'branding_set',
      args,
      args.map((a) => a.value(w.b.ids)),
    );
    expect(answer).toEqual({ rows: [], code: '42501' });
    expect(await brandingOfB()).toEqual(was);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });
});
