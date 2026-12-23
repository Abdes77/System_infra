// The tables of leads and origins (TADIS03, Q41.1602 and Q41.1603): `tenant.ads_lead_receipts`,
// `ads_lead_scopes`, `ads_lead_forms` and `ads_lead_reads` (4150), `record_origins` and
// `ads_lead_days` (4151), written as erp_client inside a tenant context. Each check refuses a bad
// value by its own name, and no check is left without a case; what a platform can really send is
// taken; each unique index holds per tenant; tenant B sees and changes nothing of tenant A.
import { randomBytes } from 'node:crypto';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import {
  adsLeadDays,
  adsLeadForms,
  adsLeadReads,
  adsLeadReceipts,
  adsLeadScopes,
  recordOrigins,
} from '../src/schema/tenant.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { DENIED, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const UNIQUE = '23505';
const NOT_NULL = '23502';
const TABLES = [
  'ads_lead_days',
  'ads_lead_forms',
  'ads_lead_reads',
  'ads_lead_receipts',
  'ads_lead_scopes',
  'record_origins',
];
const PLATFORMS = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'];

/** The factory's valid row of `table` for `tenant`, with `over` set on it. */
const rowOf = (table: string, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};

/** Inserts in a savepoint: 'ok', else the violated check's name or the SQLSTATE. */
async function insert(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, row);
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'ok';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    const { code, constraint_name } = e as { code?: string; constraint_name?: string };
    return code === '23514' ? String(constraint_name) : String(code ?? e);
  }
}

/** Inserts rows of one table in one tenant's context, in every tenant database, rolled back. */
async function each(
  table: string,
  tenant: string,
  overs: JsonObject[],
  expected: string[],
): Promise<void> {
  for (const { id, target } of tenantDatabases()) {
    const got = await inTenant('client', target, tenant, async (c) => {
      const out: string[] = [];
      for (const over of overs) out.push(await insert(c, table, rowOf(table, tenant, over)));
      return out;
    });
    expect(got, id).toEqual(expected);
  }
}

/** A JSON object whose text in PostgreSQL has exactly `bytes` bytes (`{"text": "..."}`). */
const sized = (bytes: number): JsonObject => ({ text: 'x'.repeat(bytes - 12) });
/** An array whose text in PostgreSQL has exactly `bytes` bytes (`["..."]`). */
const sizedList = (bytes: number): string[] => ['x'.repeat(bytes - 4)];
const KIB = 1024;

// [table, what is wrong, the bad values, the check that refuses them].
const BAD: [string, string, JsonObject, string][] = [
  ...TABLES.map((t): [string, string, JsonObject, string] => [
    t,
    'an unknown platform',
    { platform: 'snapchat' },
    `${t}_platform_check`,
  ]),
  ['ads_lead_receipts', 'an empty scope_id', { scope_id: '' }, 'ads_lead_receipts_scope_id_len'],
  [
    'ads_lead_receipts',
    'a scope_id of 501 characters',
    { scope_id: '1'.repeat(501) },
    'ads_lead_receipts_scope_id_len',
  ],
  [
    'ads_lead_receipts',
    'a form_id of 501 characters',
    { form_id: '1'.repeat(501) },
    'ads_lead_receipts_form_id_len',
  ],
  [
    'ads_lead_receipts',
    'an empty lead id',
    { external_lead_id: '' },
    'ads_lead_receipts_external_lead_id_len',
  ],
  [
    'ads_lead_receipts',
    'a lead id of 201 characters',
    { external_lead_id: '1'.repeat(201) },
    'ads_lead_receipts_external_lead_id_len',
  ],
  [
    'ads_lead_receipts',
    'a submission_key of 41 characters',
    { submission_key: '1'.repeat(41) },
    'ads_lead_receipts_submission_key_len',
  ],
  [
    'ads_lead_receipts',
    'external_ids that are no object',
    { external_ids: [] },
    'ads_lead_receipts_external_ids_check',
  ],
  [
    'ads_lead_receipts',
    'external_ids over 64 KiB',
    { external_ids: sized(64 * KIB + 1) },
    'ads_lead_receipts_external_ids_check',
  ],
  [
    'ads_lead_receipts',
    'a click_id of 1,001 characters',
    { click_id: 'c'.repeat(1001) },
    'ads_lead_receipts_click_id_len',
  ],
  ['ads_lead_receipts', 'an unknown state', { state: 'lost' }, 'ads_lead_receipts_state_check'],
  [
    'ads_lead_receipts',
    'a wait_reason that is no code',
    { wait_reason: 'No role' },
    'ads_lead_receipts_wait_reason_check',
  ],
  [
    'ads_lead_receipts',
    'an error_code of 61 characters',
    { error_code: 'e'.repeat(61) },
    'ads_lead_receipts_error_code_check',
  ],
  [
    'ads_lead_receipts',
    'an error_code with a newline at its end',
    { error_code: 'clock\n' },
    'ads_lead_receipts_error_code_check',
  ],
  [
    'ads_lead_receipts',
    'a fields_box that is no object',
    { fields_box: 'open text' },
    'ads_lead_receipts_fields_box_check',
  ],
  [
    'ads_lead_receipts',
    'a fields_box over 1 MiB',
    { fields_box: sized(1024 * KIB + 1) },
    'ads_lead_receipts_fields_box_check',
  ],
  [
    'ads_lead_receipts',
    'a left_box that is no object',
    { left_box: [] },
    'ads_lead_receipts_left_box_check',
  ],
  [
    'ads_lead_receipts',
    'a left_box over 1 MiB',
    { left_box: sized(1024 * KIB + 1) },
    'ads_lead_receipts_left_box_check',
  ],
  [
    'ads_lead_receipts',
    'eleven person_keys',
    { person_keys: Array.from({ length: 11 }, () => 'a'.repeat(64)) },
    'ads_lead_receipts_person_keys_check',
  ],
  [
    'ads_lead_receipts',
    'person_keys over 4 KiB',
    { person_keys: ['a'.repeat(4 * KIB)] },
    'ads_lead_receipts_person_keys_check',
  ],
  ['ads_lead_receipts', 'attempts below 0', { attempts: -1 }, 'ads_lead_receipts_attempts_check'],
  ['ads_lead_scopes', 'an empty scope_id', { scope_id: '' }, 'ads_lead_scopes_scope_id_len'],
  [
    'ads_lead_scopes',
    'a scope_id of 501 characters',
    { scope_id: '1'.repeat(501) },
    'ads_lead_scopes_scope_id_len',
  ],
  [
    'ads_lead_scopes',
    'expected that is no array',
    { expected: {} },
    'ads_lead_scopes_expected_check',
  ],
  [
    'ads_lead_scopes',
    'expected over 128 KiB',
    { expected: sizedList(128 * KIB + 1) },
    'ads_lead_scopes_expected_check',
  ],
  [
    'ads_lead_scopes',
    'alarmed that is no object',
    { alarmed: [] },
    'ads_lead_scopes_alarmed_check',
  ],
  [
    'ads_lead_scopes',
    'alarmed over 4 KiB',
    { alarmed: sized(4 * KIB + 1) },
    'ads_lead_scopes_alarmed_check',
  ],
  ['ads_lead_forms', 'an empty scope_id', { scope_id: '' }, 'ads_lead_forms_scope_id_len'],
  ['ads_lead_forms', 'an empty external_id', { external_id: '' }, 'ads_lead_forms_external_id_len'],
  [
    'ads_lead_forms',
    'an external_id of 501 characters',
    { external_id: '1'.repeat(501) },
    'ads_lead_forms_external_id_len',
  ],
  [
    'ads_lead_forms',
    'a name of 201 characters',
    { name: 'n'.repeat(201) },
    'ads_lead_forms_name_len',
  ],
  ['ads_lead_forms', 'an empty marker', { marker: '' }, 'ads_lead_forms_marker_len'],
  [
    'ads_lead_forms',
    'a plan_key of 201 characters',
    { plan_key: 'k'.repeat(201) },
    'ads_lead_forms_plan_key_len',
  ],
  ['ads_lead_forms', 'not_taken below 0', { not_taken: -1 }, 'ads_lead_forms_not_taken_check'],
  [
    'ads_lead_forms',
    'a hook_hash that is no SHA-256',
    { hook_hash: 'a'.repeat(63) },
    'ads_lead_forms_hook_hash_check',
  ],
  [
    'ads_lead_forms',
    'a hook_box that is no object',
    { hook_box: 'key' },
    'ads_lead_forms_hook_box_check',
  ],
  [
    'ads_lead_forms',
    'a hook_box over 64 KiB',
    { hook_box: sized(64 * KIB + 1) },
    'ads_lead_forms_hook_box_check',
  ],
  ['ads_lead_reads', 'an empty scope_id', { scope_id: '' }, 'ads_lead_reads_scope_id_len'],
  [
    'ads_lead_reads',
    'a form_id of 501 characters',
    { form_id: '1'.repeat(501) },
    'ads_lead_reads_form_id_len',
  ],
  [
    'ads_lead_reads',
    'a cursor of 16,385 characters',
    { cursor: 'c'.repeat(16_385) },
    'ads_lead_reads_cursor_len',
  ],
  ['ads_lead_reads', 'skipped that is no array', { skipped: {} }, 'ads_lead_reads_skipped_check'],
  [
    'ads_lead_reads',
    'skipped over 128 KiB',
    { skipped: sizedList(128 * KIB + 1) },
    'ads_lead_reads_skipped_check',
  ],
  ['ads_lead_reads', 'a narrow that is no object', { narrow: [] }, 'ads_lead_reads_narrow_check'],
  [
    'ads_lead_reads',
    'a narrow over 4 KiB',
    { narrow: sized(4 * KIB + 1) },
    'ads_lead_reads_narrow_check',
  ],
  ['ads_lead_reads', 'failures below 0', { failures: -1 }, 'ads_lead_reads_failures_check'],
  [
    'ads_lead_reads',
    'a last_error that is no code',
    { last_error: 'HTTP 500' },
    'ads_lead_reads_last_error_check',
  ],
  [
    'record_origins',
    'a source that is no key',
    { source: 'Ad form' },
    'record_origins_source_check',
  ],
  [
    'record_origins',
    'a source of 41 characters',
    { source: 's'.repeat(41) },
    'record_origins_source_check',
  ],
  ['record_origins', 'an empty source_key', { source_key: '' }, 'record_origins_source_key_len'],
  [
    'record_origins',
    'a source_key of 201 characters',
    { source_key: 'k'.repeat(201) },
    'record_origins_source_key_len',
  ],
  [
    'record_origins',
    'external_ids over 64 KiB',
    { external_ids: sized(64 * KIB + 1) },
    'record_origins_external_ids_check',
  ],
  [
    'record_origins',
    'a platform_lead_id of 201 characters',
    { platform_lead_id: '1'.repeat(201) },
    'record_origins_platform_lead_id_len',
  ],
  [
    'record_origins',
    'click_ids that are no object',
    { click_ids: [] },
    'record_origins_click_ids_check',
  ],
  [
    'record_origins',
    'click_ids over 64 KiB',
    { click_ids: sized(64 * KIB + 1) },
    'record_origins_click_ids_check',
  ],
  ['record_origins', 'an utm that is no object', { utm: 'email' }, 'record_origins_utm_check'],
  [
    'record_origins',
    'an utm over 64 KiB',
    { utm: sized(64 * KIB + 1) },
    'record_origins_utm_check',
  ],
  [
    'record_origins',
    'a landing of 501 characters',
    { landing: 'l'.repeat(501) },
    'record_origins_landing_len',
  ],
  [
    'record_origins',
    'a referrer_host of 256 characters',
    { referrer_host: 'h'.repeat(256) },
    'record_origins_referrer_host_len',
  ],
  [
    'record_origins',
    'a country in small letters',
    { country: 'nl' },
    'record_origins_country_check',
  ],
  ['record_origins', 'a country of one letter', { country: 'N' }, 'record_origins_country_check'],
  ['record_origins', 'an unknown consent', { consent: 'yes' }, 'record_origins_consent_check'],
  ...['account_key', 'campaign_key', 'ad_group_key', 'ad_key'].map(
    (key): [string, string, JsonObject, string] => [
      'ads_lead_days',
      `${key} of 101 characters`,
      { [key]: 'k'.repeat(101) },
      'ads_lead_days_keys_len',
    ],
  ),
  ['ads_lead_days', 'leads below 0', { leads: -1 }, 'ads_lead_days_leads_check'],
];

describe('the checks of the tables of leads and origins', () => {
  it.each(BAD)('%s refuses %s', async (table, _what, over, check) => {
    await each(table, newTenantId(), [over], [check]);
  });

  it('are all tried above', async () => {
    const tried = [...new Set(BAD.map(([, , , check]) => check))].sort();
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select o.conname::text as name from pg_constraint o
            where o.contype = 'c' and o.conrelid = any ($1::regclass[]) order by 1`,
          [TABLES.map((t) => `tenant.${t}`)],
        ),
      );
      expect(rows.map((r) => r.name).sort(), id).toEqual(tried);
    }
  });

  it('refuse a receipt without a submission_key: nobody may forget it', async () => {
    await each('ads_lead_receipts', newTenantId(), [{ submission_key: null }], [NOT_NULL]);
    const tenant = newTenantId();
    const { submission_key: _left, ...row } = rowOf('ads_lead_receipts', tenant);
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) =>
        insert(c, 'ads_lead_receipts', row),
      );
      expect(got, id).toBe(NOT_NULL);
    }
  });

  it('take every value the design names, and each at its limit', async () => {
    const good: Record<string, JsonObject[]> = {
      ads_lead_receipts: [
        ...PLATFORMS.map((platform) => ({ platform })),
        ...['new', 'writing', 'done', 'waiting', 'test', 'refused', 'expired'].map((state) => ({
          state,
        })),
        ...['unbound', 'role', 'billing', 'required', 'form'].map((wait_reason) => ({
          state: 'waiting',
          wait_reason,
        })),
        {
          scope_id: '1'.repeat(500),
          form_id: '2'.repeat(500),
          external_lead_id: '3'.repeat(200),
          submission_key: '1893960000000',
          external_ids: sized(64 * KIB),
          click_id: 'c'.repeat(1000),
          fields_box: sized(1024 * KIB),
          left_box: sized(1024 * KIB),
          person_keys: ['a'.repeat(64), 'b'.repeat(64)],
          error_code: 'e'.repeat(60),
        },
        // At its end a receipt is emptied.
        { state: 'done', fields_box: null, person_keys: null, click_id: null },
      ],
      ads_lead_scopes: [
        ...PLATFORMS.map((platform) => ({ platform })),
        // 1,000 bells of ids as long as platforms make them.
        {
          expected: Array.from({ length: 1000 }, (_, i) => ({
            id: String(10n ** 19n + BigInt(i)),
            at: '2030-01-07T09:00:00.000Z',
          })),
        },
        { expected: sizedList(128 * KIB), alarmed: sized(4 * KIB) },
      ],
      ads_lead_forms: [
        ...PLATFORMS.map((platform) => ({ platform })),
        {
          external_id: '1'.repeat(500),
          name: '\u{1F600}'.repeat(200),
          marker: 'm'.repeat(200),
          plan_key: 'k'.repeat(200),
          hook_hash: '0123456789abcdef'.repeat(4),
          hook_box: sized(64 * KIB),
        },
      ],
      ads_lead_reads: [
        ...PLATFORMS.map((platform) => ({ platform, form_id: '' })),
        {
          form_id: '1'.repeat(500),
          cursor: 'c'.repeat(16_384),
          skipped: sizedList(128 * KIB),
          narrow: sized(4 * KIB),
          last_error: 'rate',
        },
      ],
      record_origins: [
        { platform: null },
        ...PLATFORMS.map((platform) => ({ platform })),
        ...['granted', 'denied', 'unknown'].map((consent) => ({ consent })),
        {
          source: 's'.repeat(40),
          source_key: 'k'.repeat(200),
          platform_lead_id: '1'.repeat(200),
          external_ids: sized(64 * KIB),
          click_ids: sized(64 * KIB),
          utm: sized(64 * KIB),
          landing: 'l'.repeat(500),
          referrer_host: 'h'.repeat(255),
          country: 'NL',
        },
      ],
      ads_lead_days: [
        ...PLATFORMS.map((platform) => ({ platform, account_key: '' })),
        {
          account_key: 'a'.repeat(100),
          campaign_key: 'c'.repeat(100),
          ad_group_key: 'g'.repeat(100),
          ad_key: 'd'.repeat(100),
          leads: 0,
        },
      ],
    };
    expect(Object.keys(good).sort()).toEqual(TABLES);
    for (const [table, overs] of Object.entries(good)) {
      const taken = overs.map(() => 'ok');
      await each(table, newTenantId(), overs, taken);
    }
  });

  it('take a sealed box of 50 full fields, also in the longest spelling', async () => {
    // As the secret box seals: a map of names to texts as JSON, encrypted (as many bytes), base64.
    const box = (character: string): JsonObject => {
      const fields = Array.from({ length: 50 }, () => ({
        name: character.repeat(200),
        value: character.repeat(2000),
      }));
      const open = JSON.stringify({ fields: JSON.stringify(fields) });
      const data = randomBytes(Buffer.byteLength(open)).toString('base64');
      return { v: 1, kid: 'k1', iv: 'a'.repeat(16), tag: 'b'.repeat(24), data };
    };
    const [emoji, half] = [box('\u{1F600}'), box('\uD83D')];
    expect(String(emoji.data).length).toBeGreaterThan(570 * KIB);
    // Half a character is written as `\\ud83d` in JSON inside JSON: seven bytes, the most there is.
    expect(String(half.data).length).toBeGreaterThan(1000 * KIB);
    await each(
      'ads_lead_receipts',
      newTenantId(),
      [
        { fields_box: emoji, left_box: emoji },
        { fields_box: half, left_box: half },
      ],
      ['ok', 'ok'],
    );
  });

  it('a scope without a form keeps when its forms were last listed, null until then', async () => {
    const tenant = newTenantId();
    const never = rowOf('ads_lead_scopes', tenant);
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        expect(await insert(c, 'ads_lead_scopes', never), id).toBe('ok');
        const read = async () =>
          (await c.query('select forms_listed_at as at from tenant.ads_lead_scopes'))[0]?.at;
        const before = await read();
        await c.query(
          `update tenant.ads_lead_scopes set forms_listed_at = '2030-01-07T09:00:00Z'
            where scope_id = $1`,
          [never.scope_id],
        );
        const forms = await c.query('select 1 from tenant.ads_lead_forms');
        return { before, after: await read(), forms: forms.length };
      });
      expect(got, id).toEqual({ before: null, after: new Date('2030-01-07T09:00:00Z'), forms: 0 });
    }
  });

  it('give the defaults of the design', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        const out: Record<string, unknown> = {};
        for (const t of TABLES) {
          const given = rowOf(t, tenant);
          const { text, params } = insertSql(t, given);
          await c.query(text, params);
          const [row] = await c.query(`select * from tenant.${t}`);
          const { created_at, updated_at, ...rest } = row ?? {};
          expect([created_at, updated_at], t).toEqual([expect.any(Date), expect.any(Date)]);
          out[t] = Object.fromEntries(
            Object.entries(rest).filter(([k, v]) => !Object.hasOwn(given, k) && v !== null),
          );
        }
        return out;
      });
      // Every other column that is not given is null.
      expect(rows, id).toEqual({
        ads_lead_receipts: { external_ids: {}, state: 'new', attempts: 0 },
        ads_lead_scopes: { expected: [], alarmed: {} },
        ads_lead_forms: { name: '', ours: false, active: true, reading: false, not_taken: 0 },
        ads_lead_reads: { skipped: [], failures: 0 },
        record_origins: { is_first: false, external_ids: {}, click_ids: {}, utm: {} },
        ads_lead_days: {},
      });
    }
  });
});

describe('the unique indexes of the tables of leads and origins', () => {
  /** `overs` in tenant A, one after the other, then the first of them in tenant B: taken. */
  const both = async (table: string, overs: JsonObject[], expected: string[]) => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, a, async (c) => {
        const out: string[] = [];
        for (const over of overs) out.push(await insert(c, table, rowOf(table, a, over)));
        await c.query(`select set_config('app.tenant_id', $1, true)`, [b]);
        out.push(await insert(c, table, rowOf(table, b, overs[0])));
        return out;
      });
      expect(got, id).toEqual([...expected, 'ok']);
    }
  };

  it('a lead comes once per platform, Page or account, id and submission', async () => {
    const lead = { platform: 'meta', scope_id: '1001', external_lead_id: '7' };
    await both(
      'ads_lead_receipts',
      [
        lead,
        lead,
        // Read again by another account of ours, or in another form: still the same lead.
        { ...lead, account_id: newId(), form_id: '2002', state: 'expired' },
        // The same id in two Pages, and at another platform.
        { ...lead, scope_id: '1002' },
        { ...lead, platform: 'google' },
      ],
      ['ok', UNIQUE, UNIQUE, 'ok', 'ok'],
    );
  });

  it('a lead id of LinkedIn that comes again with another instant is a second lead', async () => {
    const lead = { platform: 'linkedin', scope_id: '5001', external_lead_id: 'urn:li:lead:7' };
    await both(
      'ads_lead_receipts',
      [
        { ...lead, submission_key: '1893960000000' },
        { ...lead, submission_key: '1893960000000' },
        { ...lead, submission_key: '1893960000001' },
      ],
      ['ok', UNIQUE, 'ok'],
    );
  });

  it('a form has one row per platform and id; forms without an id stand beside each other', async () => {
    const form = { platform: 'meta', external_id: '2001', marker: null };
    await both(
      'ads_lead_forms',
      [
        form,
        { ...form, account_id: newId(), scope_id: '1002' },
        { ...form, platform: 'google' },
        { ...form, external_id: null },
        { ...form, external_id: null },
      ],
      ['ok', UNIQUE, 'ok', 'ok', 'ok'],
    );
  });

  it('a marker stands once per account; forms without one stand beside each other', async () => {
    const form = { account_id: newId(), external_id: null, marker: 'm-1' };
    await both(
      'ads_lead_forms',
      [
        form,
        form,
        { ...form, account_id: newId() },
        { ...form, marker: null },
        { ...form, marker: null },
      ],
      ['ok', UNIQUE, 'ok', 'ok', 'ok'],
    );
  });

  it('a Page has one scope, and one read per form', async () => {
    const scope = { platform: 'meta', scope_id: '1001' };
    await both(
      'ads_lead_scopes',
      [scope, { ...scope, account_id: newId() }, { ...scope, platform: 'google' }],
      ['ok', UNIQUE, 'ok'],
    );
    await both(
      'ads_lead_reads',
      [
        { ...scope, form_id: '' },
        { ...scope, form_id: '' },
        { ...scope, form_id: '2001' },
      ],
      ['ok', UNIQUE, 'ok'],
    );
  });

  it('an arrival is written once per record, source and key, and one per record is the first', async () => {
    const record = { type_id: newId(), record_id: newId() };
    const arrival = { ...record, source: 'ad_form', source_key: 'a' };
    await both(
      'record_origins',
      [
        arrival,
        arrival,
        { ...arrival, source: 'website' },
        { ...arrival, source_key: 'b', is_first: true },
        { ...arrival, source_key: 'c', is_first: true },
        { ...arrival, source_key: 'c' },
        { ...arrival, record_id: newId(), is_first: true },
      ],
      ['ok', UNIQUE, 'ok', 'ok', UNIQUE, 'ok', 'ok'],
    );
  });

  it('a day has one count per account and advertisement', async () => {
    const day = { day: '2030-01-07', account_key: 'a', campaign_key: 'c' };
    await both(
      'ads_lead_days',
      [day, day, { ...day, ad_key: 'd' }, { ...day, day: '2030-01-08' }],
      ['ok', UNIQUE, 'ok', 'ok'],
    );
  });

  it('have the keys and indexes of the design, and no table has a foreign key', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename = any ($1::text[])`,
          [TABLES],
        ),
      );
      const defs = Object.fromEntries(
        rows.map((r) => [
          r.name,
          r.def.replace(/^CREATE (UNIQUE )?INDEX .* USING btree /, (_m, u) => (u ? 'unique ' : '')),
        ]),
      );
      expect(defs, id).toEqual({
        ads_lead_receipts_pkey: 'unique (tenant_id, id)',
        ads_lead_receipts_lead_idx:
          'unique (tenant_id, platform, scope_id, external_lead_id, submission_key)',
        ads_lead_receipts_state_idx: '(tenant_id, state, seen_at)',
        ads_lead_receipts_record_idx: '(tenant_id, type_id, record_id)',
        ads_lead_scopes_pkey: 'unique (tenant_id, platform, scope_id)',
        ads_lead_forms_pkey: 'unique (tenant_id, id)',
        ads_lead_forms_external_idx:
          'unique (tenant_id, platform, external_id) WHERE (external_id IS NOT NULL)',
        ads_lead_forms_marker_idx:
          'unique (tenant_id, account_id, marker) WHERE (marker IS NOT NULL)',
        ads_lead_reads_pkey: 'unique (tenant_id, platform, scope_id, form_id)',
        record_origins_pkey: 'unique (tenant_id, id)',
        record_origins_source_idx: 'unique (tenant_id, type_id, record_id, source, source_key)',
        record_origins_first_idx: 'unique (tenant_id, type_id, record_id) WHERE is_first',
        record_origins_ad_idx: '(tenant_id, ad_id)',
        record_origins_platform_idx: '(tenant_id, platform, at)',
        ads_lead_days_pkey:
          'unique (tenant_id, day, platform, account_key, campaign_key, ad_group_key, ad_key)',
      });
      const fks = await withConn('migrator', target, (c) =>
        c.query(
          `select conname from pg_constraint where contype = 'f' and conrelid = any ($1::regclass[])`,
          [TABLES.map((t) => `tenant.${t}`)],
        ),
      );
      expect(fks, id).toEqual([]);
      // The Drizzle tables name the same indexes, whole or partial (base-tables.test.ts compares
      // columns, keys and checks).
      const described = [
        adsLeadReceipts,
        adsLeadScopes,
        adsLeadForms,
        adsLeadReads,
        recordOrigins,
        adsLeadDays,
      ].flatMap((t) =>
        getTableConfig(t).indexes.map(({ config }) => {
          const columns = config.columns.map((c) => ('name' in c ? c.name : '?')).join(', ');
          const partial = config.where === undefined ? '' : ' partial';
          return [config.name, `${config.unique ? 'unique ' : ''}(${columns})${partial}`];
        }),
      );
      expect(Object.fromEntries(described), id).toEqual(
        Object.fromEntries(
          Object.entries(defs)
            .filter(([name]) => !name.endsWith('_pkey'))
            .map(([name, def]) => [name, def.replace(/ WHERE .*$/, ' partial')]),
        ),
      );
    }
  });
});

describe('isolation of the tables of leads and origins', () => {
  const ROLES: DbRole[] = ['client', 'admin'];

  it('both roles read and write rows of a tenant, and hold nothing more', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ role: string; table: string; held: string }>(
          `select r as role, t as table,
                  (select string_agg(v, ' ' order by v)
                     from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE',
                                       'REFERENCES', 'TRIGGER']) v
                    where has_table_privilege(r, 'tenant.' || t, v)) as held
             from unnest(array['erp_client', 'erp_admin', 'erp_dispatch']) r,
                  unnest($1::text[]) t`,
          [TABLES],
        ),
      );
      expect(rows, id).toHaveLength(3 * TABLES.length);
      for (const r of rows) {
        expect(r.held, `${id}: ${r.role} on ${r.table}`).toBe(
          r.role === 'erp_dispatch' ? null : 'DELETE INSERT SELECT UPDATE',
        );
      }
    }
  });

  it.each(ROLES)('as %s, tenant B sees and changes nothing of tenant A', async (role) => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      /** The rows of tenant A as text, seen by the tenant itself. */
      const mine = () =>
        inTenant('client', target, a, async (c) => {
          const out: Record<string, string[]> = {};
          for (const t of TABLES) {
            const rows = await c.query<{ r: string }>(`select x::text as r from tenant.${t} x`);
            out[t] = rows.map((r) => r.r);
          }
          return out;
        });
      try {
        await inTenant(
          role,
          target,
          a,
          async (c) => {
            for (const t of TABLES) expect(await insert(c, t, rowOf(t, a)), t).toBe('ok');
          },
          true,
        );
        const before = await mine();
        for (const t of TABLES) expect(before[t], t).toHaveLength(1);
        // Committed, so that a change that did reach a row of tenant A would stay. Without a tenant
        // nothing is seen either.
        for (const tenant of [b, null]) {
          await inTenant(
            role,
            target,
            tenant,
            async (c) => {
              for (const t of TABLES) {
                const label = `${id}: ${t}`;
                const n = async (text: string, params: unknown[] = []) =>
                  (await c.query(text, params)).length;
                expect(await n(`select 1 from tenant.${t}`), label).toBe(0);
                expect(
                  await n(`select 1 from tenant.${t} where tenant_id = $1::uuid`, [a]),
                  label,
                ).toBe(0);
                expect(
                  await n(`update tenant.${t} set updated_at = 'epoch' returning 1`),
                  label,
                ).toBe(0);
                expect(await n(`delete from tenant.${t} returning 1`), label).toBe(0);
                // A row with another tenant's id is refused, not stored.
                expect(await insert(c, t, rowOf(t, a)), label).toBe(DENIED);
              }
            },
            true,
          );
        }
        expect(await mine(), id).toEqual(before);
        // A row cannot be given to another tenant.
        for (const t of TABLES) {
          const moved = await inTenant(role, target, a, (c) =>
            c.query(`update tenant.${t} set tenant_id = $1::uuid`, [b]).then(
              () => 'moved',
              (e: { code?: string }) => String(e.code),
            ),
          ).catch((e: { code?: string }) => String(e.code));
          expect(moved, `${id}: ${t}`).toBe(DENIED);
        }
      } finally {
        await inTenant(
          'migrator',
          target,
          a,
          (c) => c.query('select tenant_fn.purge_tenant($1::uuid)', [a]),
          true,
        );
      }
      for (const [t, rows] of Object.entries(await mine())) {
        expect(rows, `${id}: ${t} after the purge`).toEqual([]);
      }
    }
  });
});
