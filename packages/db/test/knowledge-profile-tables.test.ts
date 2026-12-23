// The tables of the business profile (TWS5S03, migrations 4541 and 4542), written as erp_client
// inside a tenant context: the factory row and the defaults, each check at and past its limit, one
// profile per tenant and each picture once per tenant. That no other tenant's row is in reach is
// proven for every tenant table by the frozen contract tests.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newTenantId, tenantDatabases } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const PROFILE = 'knowledge_profile';
const IMAGES = 'knowledge_images';

const rowOf = (table: string, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};
const code = (c: Parameters<typeof countOrCode>[0], table: string, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** An object whose text in the database has `octets` octets: `{"a": "…"}` with two-octet letters. */
const fieldsOf = (octets: number): JsonObject => {
  const text = octets - '{"a": ""}'.length;
  return { a: 'é'.repeat(Math.floor(text / 2)) + 'x'.repeat(text % 2) };
};

describe('the tables of the business profile', () => {
  it('take the factory rows and give the defaults', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const done = [
          await code(c, PROFILE, rowOf(PROFILE, tenant)),
          await code(c, IMAGES, rowOf(IMAGES, tenant)),
        ];
        const [profile] = await c.query(
          `select fields, version, updated_by, updated_at is not null as at from tenant.${PROFILE}`,
        );
        const [image] = await c.query(
          `select hidden, version, alt, created_by, updated_by from tenant.${IMAGES}`,
        );
        return { done, profile, image };
      });
      expect(got, id).toEqual({
        done: [1, 1],
        profile: { fields: {}, version: 1, updated_by: null, at: true },
        image: { hidden: false, version: 1, alt: null, created_by: null, updated_by: null },
      });
    }
  });

  const bad: [string, string, JsonObject][] = [
    [PROFILE, 'fields that are a list', { fields: [] }],
    [PROFILE, 'fields that are a text', { fields: 'x' }],
    [PROFILE, 'fields of 65,537 octets', { fields: fieldsOf(65_537) }],
    [PROFILE, 'version 0', { version: 0 }],
    [IMAGES, 'an unknown source', { source: 'public' }],
    [IMAGES, 'a page_url of 301 characters', { page_url: 'p'.repeat(301) }],
    [IMAGES, 'an empty object_key', { object_key: '' }],
    [IMAGES, 'an object_key of 301 characters', { object_key: 'o'.repeat(301) }],
    [IMAGES, 'a sha256 of 63 characters', { sha256: 'a'.repeat(63) }],
    [IMAGES, 'a sha256 in upper case', { sha256: 'A'.repeat(64) }],
    [IMAGES, 'a sha256 that is not hex', { sha256: 'g'.repeat(64) }],
    [IMAGES, 'a width of 0', { width: 0 }],
    [IMAGES, 'a width of 20,001', { width: 20_001 }],
    [IMAGES, 'a height of 0', { height: 0 }],
    [IMAGES, 'a height of 20,001', { height: 20_001 }],
    [IMAGES, 'an empty role', { role: '' }],
    [IMAGES, 'a role with upper case', { role: 'Logo' }],
    [IMAGES, 'a role that starts with _', { role: '_logo' }],
    [IMAGES, 'a role of 33 characters', { role: 'r'.repeat(33) }],
    [IMAGES, 'an alt of 301 characters', { alt: 'a'.repeat(301) }],
    [IMAGES, 'version 0', { version: 0 }],
  ];
  it.each(bad)('%s refuses %s', async (table, _what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) =>
        code(c, table, rowOf(table, tenant, over)),
      );
      expect(got, id).toBe(CHECK);
    }
  });

  it.each(['source', 'object_key', 'sha256', 'width', 'height', 'role', 'hidden'])(
    'knowledge_images refuses a row without %s',
    async (column) => {
      const tenant = newTenantId();
      for (const { id, target } of tenantDatabases()) {
        const got = await inTenant('client', target, tenant, (c) =>
          code(c, IMAGES, rowOf(IMAGES, tenant, { [column]: null })),
        );
        expect(got, id).toBe(NOT_NULL);
      }
    },
  );

  it('accept every value at its limit', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => [
        await code(c, PROFILE, rowOf(PROFILE, tenant, { fields: fieldsOf(65_536) })),
        await code(
          c,
          IMAGES,
          rowOf(IMAGES, tenant, {
            page_url: 'é'.repeat(300),
            object_key: 'o'.repeat(300),
            width: 20_000,
            height: 20_000,
            role: 'r'.repeat(32),
            alt: 'é'.repeat(300),
          }),
        ),
        await code(
          c,
          IMAGES,
          rowOf(IMAGES, tenant, { source: 'file', page_url: null, width: 1, height: 1, role: 'r' }),
        ),
      ]);
      expect(got, id).toEqual([1, 1, 1]);
    }
  });

  it('hold one profile per tenant and each picture once per tenant', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const same = { sha256: 'a'.repeat(64) };
    for (const { id, target } of tenantDatabases()) {
      const own = await inTenant('client', target, a, async (c) => [
        await code(c, PROFILE, rowOf(PROFILE, a)),
        await code(c, PROFILE, rowOf(PROFILE, a)),
        await code(c, IMAGES, rowOf(IMAGES, a, same)),
        await code(c, IMAGES, rowOf(IMAGES, a, same)),
      ]);
      const theirs = await inTenant('client', target, b, async (c) => [
        await code(c, PROFILE, rowOf(PROFILE, b)),
        await code(c, IMAGES, rowOf(IMAGES, b, same)),
      ]);
      expect([own, theirs], id).toEqual([
        [1, UNIQUE, 1, UNIQUE],
        [1, 1],
      ]);
    }
  });
});
