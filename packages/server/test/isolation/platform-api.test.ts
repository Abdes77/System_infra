// K1, the platform functions: every function of schema `platform_api` that `erp_client` may
// execute (from the catalog), called as erp_client with ids of tenant B in place of A's, among
// them B's member, invitation and subscription ids. The registry
// (packages/server/test/isolation-inputs/platform-api.ts) gives each argument and the ids to swap;
// a function without an entry fails. A swapped call answers nothing of B, or refuses, unless the
// contract has the function trust that id (tenancy.md §3); nothing of B changes either way.
// A function erp_client may not execute has no entry; `branding_set` (F-02) has its own case.
// A function that takes no argument (`design_default`) can be given no id of B: its entry is
// `args: []`, and its case calls it as erp_client, which must succeed (so the function really
// takes no argument), answer nothing of B and change nothing of B.
import './faults.ts';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import type { PlatformArg } from '../isolation-inputs/types.ts';
import { platformInputs } from './registry.ts';
import { changed, createWorld, fingerprint, leaksOf, type World } from './world.ts';

const signatures = await withConn('migrator', 'platform', (c) =>
  c.query<{ name: string; nargs: number }>(
    `select p.proname::text as name, p.pronargs::int as nargs
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'platform_api'
        and has_function_privilege('erp_client', p.oid, 'EXECUTE') order by 1, 2`,
  ),
);
const catalog = signatures.map((r) => String(r.name));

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
    // An entry without arguments has its own case below.
    const swapless = Object.entries(platformInputs)
      .filter(([, e]) => e.args.length > 0 && !e.args.some((a) => (a.swap ?? []).length > 0))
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
    if (entry.args.length === 0) {
      it(`platform function ${name}: takes no argument, answers nothing of B and changes nothing of B`, async () => {
        // Every form of it in the catalog takes no argument: an entry `args: []` cannot hide a
        // function whose arguments all have defaults (TDSNS10).
        expect(
          signatures.filter((s) => s.name === name).map((s) => s.nargs),
          'the argument counts of its forms in the catalog',
        ).toEqual(signatures.filter((s) => s.name === name).map(() => 0));
        const answer = await callAsClient(name, [], []);
        expect(answer.code, 'the call without arguments succeeds').toBeNull();
        expect(leaksOf(answer.rows, w.b), JSON.stringify(answer)).toEqual([]);
        expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
      });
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
