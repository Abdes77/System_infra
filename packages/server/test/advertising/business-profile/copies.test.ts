// Q41.2304 point 2: every table that can hold words of a profile is in the one list of `copies.ts`, or
// an exception with its reason. The tables come from the catalog, so a new one cannot be forgotten.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import {
  COPY_EXCEPTIONS,
  PROFILE_COPIES,
} from '../../../src/advertising/business-profile/copies.ts';

const SOURCE = resolve(import.meta.dirname, '../../../src/advertising');
/** The port through which the planner gets words of a profile. */
const PORT = resolve(SOURCE, 'planner/brief-source.ts');
/** Track TADA's tables: they hold no word of a profile only while the port does not exist. */
const PLANNER_TABLES = ['ads_briefs', 'ads_planner_state'];
const POINT = 'Q41.2304 point 2 (autobuild/SPEC.md): nothing of a profile is older than 28 days';

/** What is wrong with the two lists, for these tables of the catalog. */
function problems(
  tables: readonly string[],
  copies: readonly string[],
  exceptions: readonly { table: string; reason: string }[],
  portExists: boolean,
): string[] {
  const excepted = exceptions.map((e) => e.table);
  return [
    ...tables
      .filter((table) => !copies.includes(table) && !excepted.includes(table))
      .map((table) => `tenant.${table} is in neither PROFILE_COPIES nor COPY_EXCEPTIONS. ${POINT}`),
    ...exceptions
      .filter((e) => portExists && PLANNER_TABLES.includes(e.table))
      .map((e) => `tenant.${e.table} gets words of a profile now: no exception. ${POINT}`),
    ...exceptions
      .filter((e) => e.reason.trim().length < 10)
      .map((e) => `tenant.${e.table} is an exception without a reason. ${POINT}`),
    ...excepted
      .filter((table) => copies.includes(table))
      .map((table) => `tenant.${table} is in both lists. ${POINT}`),
    ...copies
      .filter((table) => !tables.includes(table))
      .map((table) => `tenant.${table} does not exist. ${POINT}`),
  ];
}

const copies = PROFILE_COPIES.map((copy) => copy.table);

describe('the list of copies', () => {
  it('covers every table `tenant.ads_*` of the catalog', async () => {
    const rows = await withConn('migrator', 'tenant', (c) =>
      c.query<{ name: string }>(
        `select c.relname::text as name
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname like 'ads\\_%'
          order by 1`,
      ),
    );
    const tables = rows.map((row) => row.name);
    expect(tables).toContain('ads_business_profiles');
    expect(problems(tables, copies, COPY_EXCEPTIONS, existsSync(PORT))).toEqual([]);
    if (!PLANNER_TABLES.every((table) => copies.includes(table))) {
      console.log('planner copies: not covered, waits for TADA');
    }
  });

  it('names a table that is forgotten, and a planner table that is still an exception', () => {
    const reason = 'no word of a profile gets there yet';
    const found = problems(['ads_x', 'ads_briefs'], [], [{ table: 'ads_briefs', reason }], true);
    expect(found).toHaveLength(2);
    expect(found[0]).toContain('tenant.ads_x is in neither');
    expect(found[1]).toContain('tenant.ads_briefs gets words');
    for (const text of found) expect(text).toContain('Q41.2304 point 2');
    expect(problems(['ads_briefs'], [], [{ table: 'ads_briefs', reason }], false)).toEqual([]);
    expect(problems(['ads_y'], [], [{ table: 'ads_y', reason: '' }], false)).toHaveLength(1);
  });
});

describe('what server-admin loads', () => {
  it('reaches only the list and the data access, not the connectors or the gate', () => {
    const seen = new Set<string>();
    const packages = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const [, from = ''] of readFileSync(file, 'utf8').matchAll(/from '([^']+)'/g)) {
        if (from.startsWith('.')) visit(resolve(dirname(file), from));
        else packages.add(from);
      }
    };
    visit(resolve(SOURCE, 'business-profile/index.ts'));
    expect([...seen].map((file) => relative(SOURCE, file)).sort()).toEqual([
      'business-profile/copies.ts',
      'business-profile/forget.ts',
      'business-profile/index.ts',
    ]);
    expect([...packages]).toEqual(['@erp/db']);
  });
});
