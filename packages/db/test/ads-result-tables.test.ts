// The nine tables of advertising results (TADCS03, migration 4160), written inside a tenant
// context: each constraint refuses a bad row and is named by a case here, every state is accepted
// with the columns it has, the unique keys make a second result of one sale impossible, another
// tenant sees and changes nothing, and the Drizzle tables name the same indexes as the catalog.
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import * as schema from '../src/schema/tenant.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant, sameRow, tbl } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const UNIQUE = '23505';
const NOT_NULL = '23502';
const DRIZZLE = {
  ads_results: schema.adsResults,
  ads_result_links: schema.adsResultLinks,
  ads_result_people: schema.adsResultPeople,
  ads_result_looks: schema.adsResultLooks,
  ads_result_denied: schema.adsResultDenied,
  ads_result_settings: schema.adsResultSettings,
  ads_result_targets: schema.adsResultTargets,
  ads_result_ties: schema.adsResultTies,
  ads_result_imports: schema.adsResultImports,
};
type Table = keyof typeof DRIZZLE;
const TABLES = Object.keys(DRIZZLE) as Table[];
const KEYS: Record<Table, string[]> = {
  ads_results: ['tenant_id', 'id'],
  ads_result_links: ['tenant_id', 'result_id', 'role', 'type_id', 'record_id'],
  ads_result_people: ['tenant_id', 'key_hash', 'type_id', 'record_id'],
  ads_result_looks: ['tenant_id', 'type_id', 'record_id', 'kind'],
  ads_result_denied: ['tenant_id', 'key_hash', 'origin_id'],
  ads_result_settings: ['tenant_id'],
  ads_result_targets: ['tenant_id', 'id'],
  ads_result_ties: ['tenant_id', 'target_id', 'ad_group_id'],
  ads_result_imports: ['tenant_id', 'import_id'],
};

const AT = '2030-01-07T12:00:00Z';
const HASH = '0123456789abcdef'.repeat(4);
/** An object of exactly `bytes` bytes as PostgreSQL prints it: `{"text": "..."}`. */
const big = (bytes: number): JsonObject => ({ text: 'x'.repeat(bytes - 12) });
/** A list of exactly `bytes` bytes: `["..."]`. */
const bigList = (bytes: number): string[] => ['x'.repeat(bytes - 4)];

/** The factory's valid row of `table` for `tenant`, with `over` set on it. */
const rowOf = (table: Table, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};
/** 1 for an inserted row, else the SQLSTATE. */
const put = (c: SqlRunner, table: Table, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** `ok` for an inserted row, else the name of the constraint that refused it, or the SQLSTATE. */
const refusal = async (c: SqlRunner, table: Table, row: JsonObject): Promise<string> => {
  const { text, params } = insertSql(table, row);
  await c.query('savepoint refusal');
  try {
    await c.query(text, params);
    return 'ok';
  } catch (e) {
    const { constraint_name, code } = e as { constraint_name?: string; code?: string };
    return constraint_name ?? String(code);
  } finally {
    await c.query('rollback to savepoint refusal');
  }
};

/** A row that went out and whose fate is not known. */
const IN_QUESTION: JsonObject = {
  attempt: 1,
  target_id: newId(),
  sent_external_id: '123-456-7890',
  first_sent_at: AT,
  maybe_taken: AT,
};
const SENDING: JsonObject = {
  ...IN_QUESTION,
  state: 'sending',
  sending_at: AT,
  claim_id: newId(),
  sent_with: { clickId: 'gclid', leadId: false, hashes: true, consent: 'granted' },
};
const CORRECTING: JsonObject = {
  state: 'sent',
  sent_at: AT,
  claim_id: newId(),
  correction: { state: 'sending', valueMinor: 0, number: 1 },
  correction_at: AT,
  correction_sending_at: AT,
};
const ERASED: JsonObject = { state: 'skipped', reason: 'erased', origin_id: null, erased_at: AT };

describe('the checks of the result tables', () => {
  // [table, the constraint that refuses, what is wrong, the values]
  const bad: [Table, string, string, JsonObject][] = [
    ['ads_results', 'event_key_len', 'an empty key', { event_key: '' }],
    ['ads_results', 'event_key_len', 'a key of 101 characters', { event_key: 'k'.repeat(101) }],
    [
      'ads_results',
      'sale_hash_check',
      'a hash of 63 characters',
      { record_id: null, sale_hash: HASH.slice(1) },
    ],
    [
      'ads_results',
      'sale_hash_check',
      'a hash in capitals',
      { record_id: null, sale_hash: HASH.toUpperCase() },
    ],
    ['ads_results', 'sale_hash_alone', 'a hash beside the record id', { sale_hash: HASH }],
    ['ads_results', 'platform_check', 'a platform without results', { platform: 'amazon' }],
    ['ads_results', 'kind_check', 'the kind of a target', { kind: 'both', counts: false }],
    ['ads_results', 'state_check', 'an unknown state', { state: 'corrected' }],
    ['ads_results', 'reason_check', 'a reason in words', { reason: 'Not won' }],
    ['ads_results', 'reason_check', 'an empty reason', { reason: '' }],
    ['ads_results', 'reason_check', 'a reason of 61 characters', { reason: 'r'.repeat(61) }],
    ['ads_results', 'currency_check', 'a currency in small letters', { currency: 'eur' }],
    ['ads_results', 'sent_currency_check', 'a currency of four letters', { sent_currency: 'EURO' }],
    ['ads_results', 'sent_value_check', 'a sent value below 0', { sent_value_minor: -1 }],
    ['ads_results', 'attempt_check', 'an attempt below 0', { attempt: -1 }],
    ['ads_results', 'looks_check', 'looks below 0', { looks: -1 }],
    ['ads_results', 'correction_attempt_check', 'an attempt below 0', { correction_attempt: -1 }],
    ['ads_results', 'batch_size_check', 'a batch of 0', { batch_size: 0 }],
    ['ads_results', 'batch_size_check', 'a batch of 1,001', { batch_size: 1001 }],
    ['ads_results', 'sent_external_id_len', 'an empty account', { sent_external_id: '' }],
    [
      'ads_results',
      'sent_external_id_len',
      '501 characters',
      { sent_external_id: 'a'.repeat(501) },
    ],
    ['ads_results', 'sent_with_check', 'a list', { sent_with: ['gclid'] }],
    ['ads_results', 'sent_with_check', '4,097 bytes', { sent_with: big(4097) }],
    ['ads_results', 'correction_check', 'a text', { correction: 'sent' }],
    ['ads_results', 'correction_check', '4,097 bytes', { correction: big(4097) }],
    ['ads_results', 'error_check', 'a message', { error: 'refused' }],
    ['ads_results', 'error_check', '4,097 bytes', { error: big(4097) }],
    ['ads_results', 'counts_won', 'a customer that is only qualified', { kind: 'qualified' }],
    ['ads_results', 'sending_claimed', 'no sending_at', { ...SENDING, sending_at: null }],
    ['ads_results', 'sending_claimed', 'no claim_id', { ...SENDING, claim_id: null }],
    [
      'ads_results',
      'sending_claimed',
      'no target',
      { ...SENDING, target_id: null, maybe_taken: null },
    ],
    [
      'ads_results',
      'correction_claimed',
      'a correction on its way without itself',
      { ...CORRECTING, correction: null },
    ],
    [
      'ads_results',
      'correction_claimed',
      'a correction on its way without a claim',
      { ...CORRECTING, claim_id: null },
    ],
    [
      'ads_results',
      'maybe_taken_place',
      'in question, never sent',
      { ...IN_QUESTION, first_sent_at: null },
    ],
    ['ads_results', 'maybe_taken_place', 'no target', { ...IN_QUESTION, target_id: null }],
    ['ads_results', 'maybe_taken_place', 'no account', { ...IN_QUESTION, sent_external_id: null }],
    ['ads_results', 'erased_person', 'the person', { ...ERASED, person_ref: newId() }],
    ['ads_results', 'erased_person', 'the origin', { ...ERASED, origin_id: newId() }],
    ['ads_results', 'erased_person', 'who said no', { ...ERASED, denied_by: newId() }],
    ['ads_result_links', 'role_check', 'an unknown role', { role: 'sale' }],
    ['ads_result_people', 'key_hash_check', 'an address', { key_hash: 'person@example.test' }],
    ['ads_result_people', 'key_hash_check', 'a line end behind it', { key_hash: `${HASH}\n` }],
    ['ads_result_looks', 'kind_check', 'an unknown kind', { kind: 'lost' }],
    ['ads_result_looks', 'why_check', 'an unknown cause', { why: 'denied' }],
    ['ads_result_denied', 'key_hash_check', 'a number', { key_hash: '+4930123456' }],
    ['ads_result_settings', 'binding_check', 'a list', { binding: [] }],
    ['ads_result_settings', 'binding_check', '65,537 bytes', { binding: big(65537) }],
    ['ads_result_settings', 'feed_cursor_len', 'an empty cursor', { feed_cursor: '' }],
    ['ads_result_settings', 'feed_cursor_len', '101 characters', { feed_cursor: '9'.repeat(101) }],
    ['ads_result_settings', 'people_cursor_check', 'a text', { people_cursor: 'start' }],
    ['ads_result_settings', 'people_cursor_check', '4,097 bytes', { people_cursor: big(4097) }],
    ['ads_result_settings', 'people_shape_check', 'a list', { people_shape: [] }],
    ['ads_result_settings', 'people_shape_check', '4,097 bytes', { people_shape: big(4097) }],
    ['ads_result_settings', 'pass_cursor_check', 'a number', { pass_cursor: 7 }],
    ['ads_result_settings', 'pass_cursor_check', '4,097 bytes', { pass_cursor: big(4097) }],
    ['ads_result_settings', 'daily_cursor_check', 'a text', { daily_cursor: 'looks' }],
    ['ads_result_settings', 'daily_cursor_check', '4,097 bytes', { daily_cursor: big(4097) }],
    ['ads_result_settings', 'unmatched_check', 'a list', { unmatched: [] }],
    ['ads_result_settings', 'unmatched_check', '65,537 bytes', { unmatched: big(65537) }],
    ['ads_result_settings', 'alarmed_check', 'a list', { alarmed: [] }],
    ['ads_result_settings', 'alarmed_check', '65,537 bytes', { alarmed: big(65537) }],
    ['ads_result_targets', 'kind_check', 'an unknown kind', { kind: 'lead' }],
    ['ads_result_targets', 'number_check', 'a number below 0', { number: -1 }],
    ['ads_result_targets', 'platform_id_len', 'an empty id', { platform_id: '' }],
    ['ads_result_targets', 'platform_id_len', '501 characters', { platform_id: 'p'.repeat(501) }],
    ['ads_result_targets', 'name_len', 'an empty name', { name: '' }],
    ['ads_result_targets', 'name_len', 'a name of 201 characters', { name: 'n'.repeat(201) }],
    ['ads_result_targets', 'state_check', 'an unknown state', { state: 'paused' }],
    ['ads_result_targets', 'choices_check', 'an object', { choices: { id: 'new' } }],
    ['ads_result_targets', 'choices_check', '65,537 bytes', { choices: bigList(65537) }],
    ['ads_result_targets', 'attempt_check', 'an attempt below 0', { attempt: -1 }],
    ['ads_result_targets', 'error_check', 'a message', { error: 'conflict' }],
    ['ads_result_targets', 'error_check', '4,097 bytes', { error: big(4097) }],
    ['ads_result_ties', 'state_check', 'an unknown state', { state: 'ready' }],
    ['ads_result_ties', 'attempt_check', 'an attempt below 0', { attempt: -1 }],
    ['ads_result_ties', 'error_check', 'a message', { error: 'notFound' }],
    ['ads_result_ties', 'error_check', '4,097 bytes', { error: big(4097) }],
    ['ads_result_ties', 'tied_at_check', 'tied at no time', { state: 'tied' }],
  ];
  it.each(bad)('%s_%s refuses %s', async (table, check, _what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) =>
        refusal(c, table, rowOf(table, tenant, over)),
      );
      expect(got, id).toBe(`${table}_${check}`);
    }
  });

  it('are each named by a case above', async () => {
    const named = [...new Set(bad.map(([table, check]) => `${table}_${check}`))].sort();
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select o.conname::text as name from pg_constraint o join pg_class c on c.oid = o.conrelid
             join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relname like 'ads\\_result%' and o.contype = 'c'`,
        ),
      );
      expect(rows.map((r) => r.name).sort(), id).toEqual(named);
    }
  });

  it('accept every value at its limit', async () => {
    const good: [Table, JsonObject][] = [
      // The record's own amount may be below zero (a credit); then no value is sent.
      ['ads_results', { event_key: 'k'.repeat(100), value_minor: -5000, currency: 'EUR' }],
      [
        'ads_results',
        {
          value_minor: 9007199254740991,
          currency: 'JPY',
          sent_value_minor: 0,
          sent_currency: 'EUR',
          reason: 'r'.repeat(60),
          attempt: 32767,
          looks: 32767,
          batch_size: 1000,
          sent_external_id: 'a'.repeat(500),
          sent_with: big(4096),
          correction: big(4096),
          error: big(4096),
        },
      ],
      ['ads_results', { batch_size: 1 }],
      // Codes of the platforms are kept as they come: digits, a slash, capitals.
      ...['5615', '100/33', 'DATE_TOO_EARLY'].map((code): [Table, JsonObject] => [
        'ads_results',
        { error: { class: 'notFound', code, field: null } },
      ]),
      ...['google', 'meta', 'microsoft', 'tiktok', 'linkedin'].map(
        (platform): [Table, JsonObject] => ['ads_results', { platform }],
      ),
      // An origin without an account and without a campaign still gives a row that is counted.
      ['ads_results', { account_id: null, state: 'skipped', reason: 'no_account', ready_at: null }],
      ['ads_results', { kind: 'qualified', counts: false, made_up: true }],
      ...['person', 'lead', 'other'].map((role): [Table, JsonObject] => [
        'ads_result_links',
        { role },
      ]),
      ...['no_address', 'no_lead', 'ambiguous', 'no_origin', 'no_time'].map(
        (why): [Table, JsonObject] => ['ads_result_looks', { why }],
      ),
      ['ads_result_looks', { why: 'no_time', won_at: null, kind: 'qualified' }],
      ...['qualified', 'won', 'both'].map((kind): [Table, JsonObject] => [
        'ads_result_targets',
        { kind, number: 0 },
      ]),
      ['ads_result_targets', { state: 'ready', platform_id: 'p'.repeat(500), made_at: AT }],
      [
        'ads_result_targets',
        {
          state: 'choose',
          ours: false,
          name: 'n'.repeat(200),
          choices: bigList(65536),
          chosen_at: AT,
        },
      ],
      ['ads_result_targets', { state: 'making', missing_since: AT, next_at: AT }],
      ['ads_result_targets', { state: 'gone', error: big(4096) }],
      ['ads_result_ties', { state: 'tying', attempt: 1, sent_at: AT, next_at: AT }],
      ['ads_result_ties', { state: 'tied', tied_at: AT }],
      // Tied once and asked again: the older instant may stay.
      ['ads_result_ties', { state: 'refused', tied_at: AT, next_at: AT, error: big(4096) }],
      ['ads_result_imports', { ended_at: AT }],
    ];
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const out = await inTenant('client', target, tenant, async (c) => {
        const got: string[] = [];
        for (const [table, over] of good) {
          got.push(await refusal(c, table, rowOf(table, tenant, over)));
        }
        const full = {
          binding: big(65536),
          set_by: newId(),
          role_id: newId(),
          started_at: AT,
          feed_cursor: '9'.repeat(100),
          feed_epoch: 2,
          checked_at: AT,
          people_cursor: big(4096),
          people_done: true,
          people_shape: big(4096),
          pass_cursor: big(4096),
          scan_wait_s: 21600,
          daily_at: AT,
          daily_cursor: big(4096),
          unmatched: big(65536),
          alarmed: big(65536),
          version: 2,
          updated_by: newId(),
        };
        got.push(
          await refusal(c, 'ads_result_settings', rowOf('ads_result_settings', tenant, full)),
        );
        return got;
      });
      expect(out, id).toEqual([...good.map(() => 'ok'), 'ok']);
    }
  });

  it('give the defaults: false, 0 or empty', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        const out: Record<string, JsonObject | undefined> = {};
        for (const table of TABLES) {
          const given = rowOf(table, tenant);
          const { text, params } = insertSql(table, given);
          await c.query(text, params);
          const [row] = await c.query<{ r: JsonObject }>(
            `select to_jsonb(t) as r from ${tbl(table)} t`,
          );
          // What the database filled in, nulls left out; the two instants are set in every table.
          const { created_at, updated_at, ...rest } = row?.r ?? {};
          expect([typeof created_at, typeof updated_at], table).toEqual(['string', 'string']);
          out[table] = Object.fromEntries(
            Object.entries(rest).filter(([k, v]) => v !== null && !Object.hasOwn(given, k)),
          );
        }
        return out;
      });
      expect(rows, id).toEqual({
        ads_results: { made_up: false, attempt: 0, looks: 0, correction_attempt: 0 },
        ads_result_links: {},
        ads_result_people: {},
        ads_result_looks: {},
        ads_result_denied: {},
        ads_result_settings: { people_done: false, unmatched: {}, alarmed: {}, version: 1 },
        ads_result_targets: { attempt: 0 },
        ads_result_ties: { attempt: 0 },
        ads_result_imports: {},
      });
    }
  });

  it('refuse a null only where the plan says never', async () => {
    const required: Record<Table, string[]> = {
      ads_results: [
        ...['event_key', 'type_id', 'origin_at', 'platform', 'kind', 'won_at', 'state', 'counts'],
        ...['made_up', 'attempt', 'looks', 'correction_attempt'],
      ],
      ads_result_links: [],
      ads_result_people: ['seen_at'],
      ads_result_looks: ['why', 'next_at', 'until'],
      ads_result_denied: ['said_at'],
      ads_result_settings: ['people_done', 'unmatched', 'alarmed', 'version'],
      ads_result_targets: ['account_id', 'kind', 'number', 'name', 'state', 'ours', 'attempt'],
      ads_result_ties: ['state', 'attempt'],
      ads_result_imports: ['type_id', 'imported_by', 'began_at'],
    };
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const refused = await inTenant('client', target, tenant, async (c) => {
        const out: Record<string, string[]> = {};
        for (const table of TABLES) {
          out[table] = [];
          for (const { name } of getTableConfig(DRIZZLE[table]).columns) {
            const got = await refusal(c, table, rowOf(table, tenant, { [name]: null }));
            if (got !== 'ok') out[table]?.push(got === NOT_NULL ? name : `${name}: ${got}`);
          }
          out[table]?.sort();
        }
        return out;
      });
      const all = Object.fromEntries(
        TABLES.map((t) => [
          t,
          // A row of no tenant is refused by the tenant rule before the column is looked at.
          [...KEYS[t].slice(1), ...required[t], 'created_at', 'updated_at']
            .filter((x, i, a) => a.indexOf(x) === i)
            .concat(`tenant_id: ${DENIED}`)
            .sort(),
        ]),
      );
      expect(refused, id).toEqual(all);
    }
  });
});

describe('the states of a result', () => {
  const end = { ready_at: null };
  const legal: [string, JsonObject][] = [
    ['waiting', { state: 'waiting', reason: 'order' }],
    ['waiting, in question', { ...IN_QUESTION, state: 'waiting', reason: 'account', looks: 3 }],
    ['ready', { state: 'ready' }],
    ['ready, in question', { ...IN_QUESTION, state: 'ready' }],
    ['sending', SENDING],
    ['sent', { ...SENDING, ...end, state: 'sent', sent_at: AT, maybe_taken: null }],
    ['sent, untied', { ...SENDING, ...end, state: 'sent', sent_at: AT, reason: 'untied' }],
    ['sent, changed after it', { state: 'sent', sent_at: AT, reason: 'changed_after_sent' }],
    ['sent, a correction due', { ...CORRECTING, claim_id: null, correction_sending_at: null }],
    ['sent, a correction on its way', CORRECTING],
    ['doubt', { ...IN_QUESTION, state: 'doubt' }],
    ['unsure', { ...IN_QUESTION, ...end, state: 'unsure', reason: 'too_old' }],
    ['refused', { ...end, state: 'refused', error: { class: 'invalid', code: 'bad_time' } }],
    ['skipped, no', { ...end, state: 'skipped', reason: 'denied', denied_by: newId() }],
    // Erased by a lead: the sale is still there and its record id holds the place.
    ['skipped, a lead erased', ERASED],
    ['skipped, the sale erased', { ...ERASED, record_id: null, sale_hash: HASH }],
    [
      'unsure, erased in question',
      { ...IN_QUESTION, ...ERASED, state: 'unsure', record_id: null, sale_hash: 'a'.repeat(64) },
    ],
    [
      'sent, erased',
      { ...ERASED, state: 'sent', sent_at: AT, reason: null, sent_with: { clickId: null } },
    ],
  ];
  it.each(legal)('%s is accepted with the columns it has', async (_what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) =>
        refusal(c, 'ads_results', rowOf('ads_results', tenant, over)),
      );
      expect(got, id).toBe('ok');
    }
  });

  it('are all eight in the cases above', () => {
    expect([...new Set(legal.map(([, over]) => over.state))].sort()).toEqual(
      ['doubt', 'ready', 'refused', 'sending', 'sent', 'skipped', 'unsure', 'waiting'].sort(),
    );
  });

  it('go from a claim back to ready, and from the sale to its hash', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const row = rowOf('ads_results', tenant);
        await put(c, 'ads_results', row);
        const set = (what: string) =>
          countOrCode(
            c,
            `with u as (update tenant.ads_results set ${what} where id = $1::uuid returning 1)
             select count(*)::int as n from u`,
            [row.id],
          );
        const claim = `state = 'sending', sending_at = '${AT}', claim_id = gen_random_uuid(),
          target_id = gen_random_uuid(), sent_external_id = '1', first_sent_at = '${AT}',
          maybe_taken = '${AT}', attempt = attempt + 1`;
        return [
          await set(claim),
          // The second look found another version: nothing went out.
          await set(`state = 'ready', first_sent_at = null, maybe_taken = null, sending_at = null,
                     attempt = attempt - 1`),
          await set(claim),
          // Deleted meanwhile: the record id cannot stay beside the hash.
          await set(`state = 'unsure', reason = 'erased', erased_at = '${AT}', origin_id = null,
                     sale_hash = '${HASH}'`),
          await set(`state = 'unsure', reason = 'erased', erased_at = '${AT}', origin_id = null,
                     record_id = null, sale_hash = '${HASH}'`),
        ];
      });
      expect(got, id).toEqual([1, 1, 1, '23514', 1]);
    }
  });
});

describe('the unique keys of the result tables', () => {
  /** Inserts each row in tenant `a`'s context, then the last one's values in tenant `b`'s. */
  const codesOf = async (table: Table, overs: JsonObject[], other: JsonObject) => {
    const [a, b] = [newTenantId(), newTenantId()];
    const all: (number | string)[][] = [];
    for (const { target } of tenantDatabases()) {
      const got = await inTenant('client', target, a, async (c) => {
        const out: (number | string)[] = [];
        for (const over of overs) out.push(await put(c, table, rowOf(table, a, over)));
        await c.query(`select set_config('app.tenant_id', $1, true)`, [b]);
        out.push(await put(c, table, rowOf(table, b, other)));
        return out;
      });
      all.push(got);
    }
    for (const one of all) expect(one).toEqual(all[0]);
    return all[0];
  };

  it('refuse a second result of one sale and kind, whatever else differs', async () => {
    const sale = { type_id: newId(), record_id: newId() };
    const codes = await codesOf(
      'ads_results',
      [
        sale,
        sale,
        { ...sale, platform: 'meta', state: 'skipped', won_at: '2031-01-01T00:00:00Z' },
        { ...sale, kind: 'qualified', counts: false },
        { ...sale, type_id: newId() },
      ],
      sale,
    );
    expect(codes).toEqual([1, UNIQUE, UNIQUE, 1, 1, 1]);
  });

  it('refuse a second row with one event key', async () => {
    const same = { event_key: newId() };
    expect(await codesOf('ads_results', [same, same, {}], same)).toEqual([1, UNIQUE, 1, 1]);
  });

  it('let rows without a record id stand, and hold a deleted sale by its hash', async () => {
    const type_id = newId();
    const gone = { ...ERASED, type_id, record_id: null };
    const codes = await codesOf(
      'ads_results',
      [
        gone,
        gone,
        { ...gone, sale_hash: HASH },
        { ...gone, sale_hash: HASH },
        // The hash holds the type already: another type id beside it changes nothing.
        { ...gone, sale_hash: HASH, type_id: newId() },
        { ...gone, sale_hash: HASH, kind: 'qualified', counts: false },
        { ...gone, sale_hash: 'b'.repeat(64) },
      ],
      { ...gone, sale_hash: HASH },
    );
    expect(codes).toEqual([1, 1, 1, UNIQUE, UNIQUE, 1, 1, 1]);
  });

  it('let one hash stand for two origins and for two records', async () => {
    const no = { key_hash: HASH, origin_id: newId() };
    expect(await codesOf('ads_result_denied', [no, no, { ...no, origin_id: newId() }], no)).toEqual(
      [1, UNIQUE, 1, 1],
    );
    const lead = { key_hash: HASH, type_id: newId(), record_id: newId() };
    expect(
      await codesOf(
        'ads_result_people',
        [lead, lead, { ...lead, record_id: newId() }, { ...lead, type_id: newId() }],
        lead,
      ),
    ).toEqual([1, UNIQUE, 1, 1, 1]);
  });

  it('refuse a second target of one account, kind and number', async () => {
    const same = { account_id: newId(), kind: 'won', number: 1 };
    const codes = await codesOf(
      'ads_result_targets',
      [
        same,
        { ...same, state: 'gone' },
        { ...same, number: 2 },
        { ...same, kind: 'qualified' },
        { ...same, account_id: newId() },
      ],
      same,
    );
    expect(codes).toEqual([1, UNIQUE, 1, 1, 1, 1]);
  });

  it('refuse the same link, look, tie, import and settings row twice', async () => {
    const link = { result_id: newId(), role: 'lead', type_id: newId(), record_id: newId() };
    expect(
      await codesOf(
        'ads_result_links',
        [
          link,
          link,
          { ...link, role: 'other' },
          { ...link, record_id: newId() },
          { ...link, type_id: newId() },
          { ...link, result_id: newId() },
        ],
        link,
      ),
    ).toEqual([1, UNIQUE, 1, 1, 1, 1, 1]);
    const look = { type_id: newId(), record_id: newId(), kind: 'won' };
    expect(
      await codesOf(
        'ads_result_looks',
        [look, { ...look, why: 'no_lead' }, { ...look, kind: 'qualified' }],
        look,
      ),
    ).toEqual([1, UNIQUE, 1, 1]);
    const tie = { target_id: newId(), ad_group_id: newId() };
    expect(
      await codesOf(
        'ads_result_ties',
        [
          tie,
          { ...tie, state: 'refused' },
          { ...tie, target_id: newId() },
          { ...tie, ad_group_id: newId() },
        ],
        tie,
      ),
    ).toEqual([1, UNIQUE, 1, 1, 1]);
    const file = { import_id: newId() };
    expect(await codesOf('ads_result_imports', [file, file, {}], file)).toEqual([1, UNIQUE, 1, 1]);
    expect(await codesOf('ads_result_settings', [{}, {}], {})).toEqual([1, UNIQUE, 1]);
  });
});

describe('the result tables between tenants', () => {
  it.each<DbRole>(['client', 'admin'])(
    '%s of tenant B sees and changes no row of A',
    async (role) => {
      const [a, b] = [newTenantId(), newTenantId()];
      for (const { id, target } of tenantDatabases()) {
        const got = await inTenant(role, target, a, async (c) => {
          const out: Record<string, (number | string)[]> = {};
          for (const table of TABLES) {
            const row = rowOf(table, a);
            const given = [JSON.stringify(row)];
            const mine = sameRow(table, KEYS[table]);
            const n = (text: string, params: readonly unknown[] = given) =>
              countOrCode(
                c,
                `with x as (${text} returning 1) select count(*)::int as n from x`,
                params,
              );
            const count = () =>
              countOrCode(c, `select count(*)::int as n from ${tbl(table)} t where ${mine}`, given);
            const update = `update ${tbl(table)} t set updated_at = now() where ${mine}`;
            const remove = `delete from ${tbl(table)} t where ${mine}`;
            const as = (tenant: string) =>
              c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
            await as(a);
            const made = await put(c, table, row);
            await as(b);
            const theirs = [
              await count(),
              await n(update),
              await n(remove),
              // A row written into A, and an own row moved there.
              await put(c, table, rowOf(table, a)),
              await put(c, table, rowOf(table, b)),
              await n(`update ${tbl(table)} set tenant_id = $1::uuid`, [a]),
            ];
            await as('');
            const nobody = [await count(), await n(update), await n(remove)];
            await as(a);
            out[table] = [
              made,
              ...theirs,
              ...nobody,
              await count(),
              await n(update),
              await n(remove),
            ];
          }
          return out;
        });
        expect(got, id).toEqual(
          Object.fromEntries(
            TABLES.map((t) => [t, [1, 0, 0, 0, DENIED, 1, DENIED, 0, 0, 0, 1, 1, 1]]),
          ),
        );
      }
    },
  );

  it('give both roles read, insert, update and delete, and nothing else to anybody', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string; role: string; held: string; forced: boolean; policies: number }>(
          `select c.relname::text as name, r.rolname::text as role,
                  (select string_agg(v, ',' order by v)
                     from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES',
                                       'TRIGGER']) v
                    where has_table_privilege(r.oid, c.oid, v)) as held,
                  c.relrowsecurity and c.relforcerowsecurity as forced,
                  (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
             from pg_class c join pg_namespace n on n.oid = c.relnamespace, pg_roles r
            where n.nspname = 'tenant' and c.relkind = 'r' and c.relname like 'ads\\_result%'
              and r.rolname in ('erp_client', 'erp_admin', 'erp_dispatch')`,
        ),
      );
      expect(rows.length, id).toBe(TABLES.length * 3);
      for (const r of rows) {
        expect(r, `${id}: ${r.name}`).toEqual({
          name: r.name,
          role: r.role,
          held: r.role === 'erp_dispatch' ? null : 'DELETE,INSERT,SELECT,UPDATE',
          forced: true,
          policies: 1,
        });
      }
    }
  });
});

describe('the shape of the result tables', () => {
  it('has the keys and indexes of the plan and no foreign key', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string; def: string }>(
          `select indexname::text as name,
                  (case when indexdef like 'CREATE UNIQUE%' then 'unique ' else '' end)
                    || regexp_replace(indexdef, '^.* USING btree ', '') as def
             from pg_indexes where schemaname = 'tenant' and tablename like 'ads\\_result%'`,
        ),
      );
      expect(Object.fromEntries(rows.map((r) => [r.name, r.def])), id).toEqual({
        ...Object.fromEntries(TABLES.map((t) => [`${t}_pkey`, `unique (${KEYS[t].join(', ')})`])),
        ads_results_event_key_key: 'unique (tenant_id, event_key)',
        ads_results_sale_key: 'unique (tenant_id, type_id, record_id, kind)',
        ads_results_sale_hash_idx:
          'unique (tenant_id, sale_hash, kind) WHERE (sale_hash IS NOT NULL)',
        ads_results_due_idx: '(tenant_id, state, ready_at)',
        ads_results_won_idx: '(tenant_id, won_at)',
        ads_results_correction_idx: '(tenant_id, correction_at) WHERE (correction_at IS NOT NULL)',
        ads_result_links_record_idx: '(tenant_id, type_id, record_id)',
        ads_result_people_record_idx: '(tenant_id, type_id, record_id)',
        ads_result_people_seen_idx: '(tenant_id, seen_at)',
        ads_result_looks_next_idx: '(tenant_id, next_at)',
        ads_result_denied_origin_idx: '(tenant_id, origin_id)',
        ads_result_targets_number_key: 'unique (tenant_id, account_id, kind, number)',
        ads_result_ties_due_idx: '(tenant_id, state, next_at)',
        ads_result_imports_type_idx: '(tenant_id, type_id, began_at)',
      });
      const [fk] = await withConn('migrator', target, (c) =>
        c.query(
          `select count(*)::int as n from pg_constraint o join pg_class c on c.oid = o.conrelid
             join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relname like 'ads\\_result%' and o.contype = 'f'`,
        ),
      );
      expect(fk?.n, id).toBe(0);
    }
  });

  // Columns, keys and the names of the checks: `tenant/base-tables.test.ts`, for every table.
  it('is the same in Drizzle: the indexes and the unique constraints', async () => {
    const described = TABLES.flatMap((table) => {
      const t = getTableConfig(DRIZZLE[table]);
      const names = (columns: readonly unknown[]) =>
        columns.map((c) => (c as { name: string }).name).join(',');
      return [
        ...t.indexes.map((i) => [
          i.config.name,
          names(i.config.columns),
          i.config.unique,
          i.config.where !== undefined,
        ]),
        ...t.uniqueConstraints.map((u) => [u.name, names(u.columns), true, false]),
      ];
    }).sort((x, y) => String(x[0]).localeCompare(String(y[0])));
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string; columns: string; uniq: boolean; partial: boolean }>(
          `select x.relname::text as name, i.indisunique as uniq, i.indpred is not null as partial,
                  (select string_agg(a.attname::text, ',' order by k.pos)
                     from unnest(i.indkey::int2[]) with ordinality k(attnum, pos)
                     join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum) as columns
             from pg_index i join pg_class c on c.oid = i.indrelid
             join pg_class x on x.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relname like 'ads\\_result%' and not i.indisprimary`,
        ),
      );
      const real = rows
        .map((r) => [r.name, r.columns, r.uniq, r.partial])
        .sort((x, y) => String(x[0]).localeCompare(String(y[0])));
      expect(described, id).toEqual(real);
    }
  });

  it('is kept by a tenant restore: a result is not sent again, a "no" is not undone', () => {
    expect(TABLES.map((t) => TENANT_TABLES[t])).toEqual(TABLES.map(() => ({ restore: 'keep' })));
  });
});
