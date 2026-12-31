// Helpers of the cases of TLFCS21: releases with index files in a folder of their own, the tables of
// the catalogue held for one case, and staff members who call the procedures.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { holdFinderCatalogue } from '../../../db/test/finder-catalogue.ts';
import { adminTestApp } from '../../src/testing.ts';

export const REASON = 'The new month is complete';

export interface GivenRelease {
  release: string;
  state: 'ready' | 'active' | 'old';
  /** As the import notes them. */
  countries: Record<string, { places: number; index?: string | null }>;
}

export const indexKey = (release: string, country: string): string =>
  `p/finder/places/${release}/${country}/index.json.gz`;

/** Writes the index of a release for each country, with no place in it; the row the import would note. */
export function writeRelease(
  dir: string,
  release: string,
  state: GivenRelease['state'],
  countries: string[],
): GivenRelease {
  const noted: GivenRelease['countries'] = {};
  for (const country of countries) {
    const lists = ['categories', 'counts', 'squares', 'regionParts', 'postalParts', 'cityParts'];
    const index = Object.fromEntries(lists.map((list) => [list, []]));
    const bytes = gzipSync(JSON.stringify({ v: 1, release, country, places: 0, ...index }));
    const path = join(dir, indexKey(release, country));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
    noted[country] = { places: 0, index: createHash('sha256').update(bytes).digest('hex') };
  }
  return { release, state, countries: noted };
}

export interface Scene {
  /** The migrator, outside any transaction. */
  c: SqlRunner;
  active(): Promise<string | null>;
  /** Everything the three tables hold, as text. */
  image(): Promise<string>;
  /** Every change, oldest first. */
  changes(): Promise<Record<string, unknown>[]>;
}

/** `fn` with these releases, no change and no removal committed; then all is put back. */
export async function scene(
  given: readonly GivenRelease[],
  fn: (s: Scene) => Promise<void>,
): Promise<void> {
  const hold = await holdFinderCatalogue();
  try {
    await withConn('migrator', 'platform', async (c) => {
      for (const table of ['finder_catalogues', 'finder_changes', 'finder_removals'])
        await c.query(`delete from platform.${table}`);
      for (const { release, state, countries } of given) {
        await c.query(
          `insert into platform.finder_catalogues
             (release, source, state, places, countries, imported_at, activated_at)
           values ($1::text, 'overture', $2::text, 3, $3::jsonb, now(),
                   case when $2::text <> 'ready' then '2026-02-01T00:00:00Z'::timestamptz end)`,
          [release, state, JSON.stringify(countries)],
        );
      }
      await fn({
        c,
        async active() {
          const [row] = await c.query('select platform_api.finder_catalogue_active() as release');
          return row?.release as string | null;
        },
        async image() {
          const all: unknown[] = [];
          for (const table of ['finder_catalogues', 'finder_changes', 'finder_removals'])
            all.push(await c.query(`select to_jsonb(t) as r from platform.${table} t order by 1`));
          return JSON.stringify(all);
        },
        changes: () =>
          c.query(
            `select id, kind, subject, before, after, reason, by, undo_of
               from platform.finder_changes order by created_at, id`,
          ),
      });
    });
  } finally {
    await hold.release();
  }
}

/** A new staff member; without `permissions` those of the role in `staff.roles`, as in use. */
export function person(roleKey: string, permissions?: readonly string[]) {
  const staffId = newId();
  const app = adminTestApp({
    session: { staffId, roleKey, secondFactor: true },
    ...(permissions ? { rolePermissions: () => permissions } : {}),
  });
  return {
    staffId,
    call: app.call,
    /** The staff audit rows of this person, oldest first. */
    audit: () =>
      withConn('migrator', 'platform', (c) =>
        c.query<{ action: string; target: string | null; detail: Record<string, unknown> }>(
          `select action, target, detail from platform.staff_audit
            where staff_id = $1::uuid order by at, id`,
          [staffId],
        ),
      ),
  };
}
export type Person = ReturnType<typeof person>;

export const invalid = (path: string, code: string) => ({
  status: 422,
  data: { code: 'VALIDATION', data: { issues: [{ path, code }] } },
});
export const conflict = (reason: string) => ({
  status: 409,
  data: { code: 'CONFLICT', data: { reason } },
});
export const FORBIDDEN = { status: 403, data: { code: 'FORBIDDEN' } };
export const UNAUTHENTICATED = { status: 401, data: { code: 'UNAUTHENTICATED' } };
