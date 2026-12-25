// The daily look over a platform's list, what the accounts need, TikTok's trades and the invoice
// lines (TADMS05b, autobuild/SPEC.md Q41.1202, Q41.1261, Q41.1262): platform migration 4123, its
// functions called as erp_client in a scratch database of its own; every test starts with empty
// tables. Time is `p_run_at` and `p_now`, given and moved; nothing sleeps.
import { readFileSync } from 'node:fs';
import type postgres from 'postgres';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { managedCase } from '../../server/test/advertising/managed/attacks/cases.ts';
import type { AdsTrade, PlatformApi } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from './dated/scratch.ts';

const CHECK = '23514';
const NULL_REFUSED = '22004';
const NOW = '2027-03-01T10:00:00.000Z';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** An instant `ms` after NOW. */
const at = (ms: number): string => new Date(Date.parse(NOW) + ms).toISOString();

type Row = Record<string, unknown>;
const scratch = scratchDatabases('erp_ads_look_');
let db: ScratchDb;
let owner: postgres.Sql;
let client: postgres.Sql;
let api: PlatformApi;
const sql = async (text: string, params: unknown[] = []): Promise<Row[]> => [
  ...(await owner.unsafe(text, params as never[])),
];

beforeAll(async () => {
  db = await scratch.createMigrated();
  owner = db.connect('migrator');
  client = db.connect('client');
  api = platformApi('client', db.env);
  await sql(
    `insert into platform.databases (id, region) values ('main', 'eu') on conflict do nothing`,
  );
  await sql(
    `insert into platform.plans (key, name) values ('look', 'Look') on conflict do nothing`,
  );
}, SCRATCH_TIMEOUT_MS);
beforeEach(async () => {
  for (const table of ['ads_slots', 'ads_tasks', 'ads_invoice_lines', 'ads_managed_settings']) {
    await sql(`delete from platform.${table}`);
  }
});

const tenant = async (status = 'active'): Promise<string> => {
  const id = newId();
  await sql(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
     values ($1, 'Look', $2, $3, 'eu', 'main', 'look')`,
    [id, `s${id.replaceAll('-', '').slice(-16)}`, status],
  );
  return id;
};
/** Writes a row of `platform.<table>` as it stands, as staff may. */
const insert = (table: string, row: Row) => {
  const cols = Object.keys(row).join(', ');
  return sql(
    `insert into platform.${table} (${cols})
     select ${cols} from jsonb_populate_record(null::platform.${table}, $1::text::jsonb)`,
    [JSON.stringify(row)],
  );
};
/** A slot at google; what is not given is an account in use, its place taken 3 days before NOW. */
const slot = async (over: Row): Promise<void> => {
  const base: Row = { id: newId(), platform: 'google', state: 'used', taken_at: at(-3 * DAY) };
  if (over.tenant_id) Object.assign(base, { asked_at: base.taken_at, seen_at: base.taken_at });
  await insert('ads_slots', { ...base, ...over });
};
/** An instant as `to_jsonb` prints it, as ISO text. */
const iso = (v: unknown): string | null => (v === null ? null : new Date(String(v)).toISOString());
/** The slot of this account, its instants as ISO text. */
const look = async (externalId: string) => {
  const [found] = await sql(
    'select to_jsonb(x) as r from platform.ads_slots x where x.external_id = $1',
    [externalId],
  );
  const r = found?.r as Row;
  return {
    listed: iso(r.listed_at),
    missing: iso(r.missing_since),
    ended: iso(r.ended_at),
    due: iso(r.watch_due_at),
  };
};
const slots = () => sql('select to_jsonb(x) as r from platform.ads_slots x order by x.id');
/** Every task, by subject: state, count, tenant and the rest that the look decides. */
const tasks = () =>
  sql(
    `select x.subject, x.state, x.count, x.tenant_id, x.platform, x."for", x.code, x.params, x.answer
       from platform.ads_tasks x order by x.subject, x.opened_at`,
  );
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: { code?: unknown }) => String(e.code ?? e),
  );

/** A line as it was put in before it could have a fee, a reason or a version. */
const line: Row = {
  platform: 'google',
  month: '2027-02',
  external_id: '1111111111',
  invoiced_minor: 0,
  tax_minor: 0,
  currency: 'EUR',
  set_by: newId(),
};
const OPTIONAL = [
  'tenant_id',
  'account_id',
  'surcharge_minor',
  'counted_minor',
  'ledger_minor',
  'unexplained_minor',
  'why',
  'ok',
  'compared_at',
  'accepted_by',
  'accepted_at',
  'accepted_note',
  'version',
];
const COMPARED: Row = { ok: false, compared_at: NOW };
const ACCEPTED: Row = { accepted_by: newId(), accepted_at: NOW };

describe('the table and the rights', () => {
  it('the six functions are definer with pg_temp last, granted by name; the invoice lines are closed to erp_client and open to erp_admin', async () => {
    const functions = await sql(
      `select p.proname::text as name, p.prosecdef as definer,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), true) as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api'
          and p.proname in ('ads_unknown_accounts', 'ads_look_note', 'ads_look_end',
            'ads_need_put', 'ads_need_sum', 'ads_trades_put') order by 1`,
    );
    expect(functions).toHaveLength(6);
    for (const f of functions) {
      expect(f, String(f.name)).toMatchObject({
        definer: true,
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: true,
        public: false,
      });
    }
    const admin = db.connect('admin');
    const columns = await sql(
      `select column_name::text as name,
              has_column_privilege('erp_client', 'platform.ads_invoice_lines', column_name::text,
                'select, insert, update, references') as granted
         from information_schema.columns
        where table_schema = 'platform' and table_name = 'ads_invoice_lines' order by 1`,
    );
    expect(columns.map((c) => c.name)).toEqual(Object.keys(line).concat(OPTIONAL).sort());
    // The role is refused at the schema already; a right on one column would only show here.
    expect(columns.filter((c) => c.granted)).toEqual([]);
    for (const { name } of columns) {
      const text = `select ${name} from platform.ads_invoice_lines`;
      expect(await failure(client.unsafe(text)), text).toBe('42501');
      expect(await failure(admin.unsafe(text)), text).toBe('resolved');
    }
    for (const text of [
      'select 1 from platform.ads_invoice_lines',
      `insert into platform.ads_invoice_lines (platform) values ('google')`,
      'update platform.ads_invoice_lines set tax_minor = 0',
      'delete from platform.ads_invoice_lines',
    ]) {
      expect(await failure(client.unsafe(text)), text).toBe('42501');
    }
    for (const text of [
      'select 1 from platform.ads_invoice_lines',
      'update platform.ads_invoice_lines set tax_minor = 0',
      'delete from platform.ads_invoice_lines',
    ]) {
      expect(await failure(admin.unsafe(text)), text).toBe('resolved');
    }
  });

  it.each<[string, Row]>([
    ['ads_invoice_lines_platform_check', { platform: 'other' }],
    ['ads_invoice_lines_month_check', { month: '2027-13' }],
    ['ads_invoice_lines_month_check', { month: '2027-00' }],
    ['ads_invoice_lines_month_check', { month: '2027-2' }],
    ['ads_invoice_lines_month_check', { month: '2027-02-01' }],
    ['ads_invoice_lines_month_check', { month: '2027-02\n' }],
    ['ads_invoice_lines_external_id_check', { external_id: '' }],
    ['ads_invoice_lines_external_id_check', { external_id: '11 11' }],
    ['ads_invoice_lines_account_check', { account_id: newId() }],
    ['ads_invoice_lines_invoiced_minor_check', { invoiced_minor: -1 }],
    ['ads_invoice_lines_tax_minor_check', { tax_minor: -1 }],
    ['ads_invoice_lines_currency_check', { currency: 'eur' }],
    ['ads_invoice_lines_currency_check', { currency: 'EURO' }],
    ['ads_invoice_lines_compared_check', { ok: true }],
    ['ads_invoice_lines_compared_check', { compared_at: NOW }],
    ['ads_invoice_lines_compared_check', { ledger_minor: 5 }],
    ['ads_invoice_lines_compared_check', { counted_minor: 0 }],
    ['ads_invoice_lines_compared_check', { unexplained_minor: -1 }],
    ['ads_invoice_lines_compared_check', { why: ['ledger'] }],
    ['ads_invoice_lines_surcharge_check', { invoiced_minor: 105, surcharge_minor: -1 }],
    ['ads_invoice_lines_surcharge_check', { invoiced_minor: 105, surcharge_minor: 106 }],
    ['ads_invoice_lines_why_check', { ...COMPARED, why: ['more', 'Not a code'] }],
    ['ads_invoice_lines_why_check', { ...COMPARED, why: ['more less'] }],
    ['ads_invoice_lines_why_check', { ...COMPARED, why: ['more\n'] }],
    ['ads_invoice_lines_why_check', { ...COMPARED, why: [''] }],
    ['ads_invoice_lines_why_check', { ...COMPARED, why: [null] }],
    ['ads_invoice_lines_why_check', { ...COMPARED, why: [['more'], ['less']] }],
    ['ads_invoice_lines_why_check', { ...COMPARED, why: [`m${'x'.repeat(40)}`] }],
    ['ads_invoice_lines_why_check', { ...COMPARED, why: Array(21).fill('more') }],
    ['ads_invoice_lines_accepted_check', { accepted_by: newId() }],
    ['ads_invoice_lines_accepted_check', { accepted_at: NOW }],
    ['ads_invoice_lines_accepted_check', { accepted_by: newId(), accepted_at: 'infinity' }],
    ['ads_invoice_lines_accepted_check', { accepted_note: 'x' }],
    ['ads_invoice_lines_accepted_check', { ...COMPARED, accepted_note: 'x' }],
    ['ads_invoice_lines_accepted_note_length', { ...ACCEPTED, accepted_note: '' }],
    ['ads_invoice_lines_accepted_note_length', { ...ACCEPTED, accepted_note: 'x'.repeat(501) }],
    ['ads_invoice_lines_version_check', { version: 0 }],
  ])('%s refuses %j', async (constraint, row) => {
    await expect(insert('ads_invoice_lines', { ...line, ...row })).rejects.toMatchObject({
      code: CHECK,
      constraint_name: constraint,
    });
  });

  it('there is one line per platform, month and account, compared or not yet', async () => {
    const tenantId = await tenant();
    await insert('ads_invoice_lines', line);
    await insert('ads_invoice_lines', {
      ...line,
      month: '2027-03',
      tenant_id: tenantId,
      account_id: newId(),
      ledger_minor: -5,
      ok: false,
      compared_at: NOW,
    });
    await insert('ads_invoice_lines', { ...line, platform: 'meta' });
    await expect(insert('ads_invoice_lines', { ...line, currency: 'USD' })).rejects.toMatchObject({
      code: '23505',
    });
    await expect(
      insert('ads_invoice_lines', { ...line, month: '2027-04', tenant_id: newId() }),
    ).rejects.toMatchObject({ code: '23503' });
  });
});

describe('a line and its verdict', () => {
  const read = async (month: string) => {
    const [row] = await sql(
      `select surcharge_minor, counted_minor, ledger_minor, unexplained_minor, why, accepted_by,
              accepted_at, accepted_note, version from platform.ads_invoice_lines where month = $1`,
      [month],
    );
    return { ...row, accepted_at: iso(row?.accepted_at ?? null) };
  };

  it('an old line has no fee, no verdict, nobody who accepted it, and version 1', async () => {
    await insert('ads_invoice_lines', line);
    expect(await read('2027-02')).toEqual({
      surcharge_minor: null,
      counted_minor: null,
      ledger_minor: null,
      unexplained_minor: null,
      why: [],
      accepted_by: null,
      accepted_at: null,
      accepted_note: null,
      version: 1,
    });
  });

  it('holds what was counted beside what was booked, the fee, the reasons and who accepted it', async () => {
    const accepted_by = newId();
    const verdict = {
      surcharge_minor: 500,
      counted_minor: 10_000,
      ledger_minor: 9_000,
      unexplained_minor: -300,
      why: ['ledger', 'surcharge_unexpected', `m${'x'.repeat(39)}`],
      accepted_by,
      accepted_at: NOW,
      accepted_note: 'é'.repeat(500),
      version: 7,
    };
    await insert('ads_invoice_lines', { ...line, invoiced_minor: 10_500, ...COMPARED, ...verdict });
    expect(await read('2027-02')).toEqual({
      ...verdict,
      surcharge_minor: '500',
      counted_minor: '10000',
      ledger_minor: '9000',
      unexplained_minor: '-300',
    });
    const others: Row[] = [
      // All of it is the fee; nothing could be compared, which is a verdict too.
      {
        month: '2027-03',
        invoiced_minor: 5,
        surcharge_minor: 5,
        ...COMPARED,
        why: ['not_counted'],
      },
      // Corrections of the platform or of ours below 0; as many reasons as there may be.
      {
        month: '2027-04',
        ...COMPARED,
        counted_minor: -5,
        ledger_minor: -5,
        why: Array(20).fill('a'),
      },
      // Put in and not compared yet: the fee is on the invoice, and a rate may be accepted at once.
      { month: '2027-05', invoiced_minor: 5, surcharge_minor: 0, accepted_by, accepted_at: NOW },
      { month: '2027-06', ok: true, compared_at: NOW, why: [] },
    ];
    for (const over of others) await insert('ads_invoice_lines', { ...line, ...over });
  });
});

describe('the platforms with a managed way', () => {
  it('are the five of the checks, and a wrong name does not compile (src/ads-platform.type-cases.ts)', async () => {
    // Vitest does not check types: `pnpm typecheck` refuses the cases, and this looks that they stand.
    const file = readFileSync(
      new URL('../src/ads-platform.type-cases.ts', import.meta.url),
      'utf8',
    );
    const named = [...file.matchAll(/^ {2}\| '(ads_[a-z_]+)'/gm)].map((m) => m[1]);
    const taking = await sql(
      `select p.proname::text as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and 'p_platform' = any(p.proargnames)
          and p.proname ~ '^ads_(slot|slots|task|need|look|unknown|watch)_' order by 1`,
    );
    expect(named).toEqual(taking.map((f) => f.name));
    expect(file.match(/^ *\/\/ @ts-expect-error/gm)).toHaveLength(3);
    const [check] = await sql(
      `select pg_get_constraintdef(oid) as def from pg_constraint
        where conname = 'ads_invoice_lines_platform_check'`,
    );
    const five = [...String(check?.def).matchAll(/'([a-z]+)'/g)].map((m) => `'${m[1]}'`).join(', ');
    expect(file).toContain(`= [${five}]`);
  });
});

describe('ads_unknown_accounts', () => {
  it('answers those of the given ids that no slot of the platform has, each once, whatever became of the slot', async () => {
    const tenantId = await tenant();
    const before = { freed_at: NOW, closed_at: NOW };
    await slot({ external_id: 'used', tenant_id: tenantId });
    await slot({ external_id: 'freed', tenant_id: tenantId, state: 'freed', ...before });
    await slot({ external_id: 'held', tenant_id: await tenant(), state: 'held' });
    await slot({ external_id: 'nobody' });
    await slot({ external_id: 'elsewhere', platform: 'meta' });
    const ids = ['used', 'freed', 'held', 'nobody', 'elsewhere', 'x', 'x', tenantId, 'Used'];
    const unknown = await api.ads_unknown_accounts('google', ids);
    expect(unknown.sort()).toEqual(['Used', 'elsewhere', 'x', tenantId].sort());
    expect(await api.ads_unknown_accounts('google', [])).toEqual([]);
    const raw = 'select * from platform_api.ads_unknown_accounts($1::text, $2::text[])';
    expect([...(await client.unsafe(raw, ['google', '{NULL,x,used}']))]).toEqual([
      { external_id: 'x' },
    ]);
  });

  it('takes 500 ids and refuses 501, null and an unknown platform; ads_look_note likewise', async () => {
    const ids = Array.from({ length: 501 }, (_, i) => `a${i}`);
    expect(await api.ads_unknown_accounts('google', ids.slice(1))).toHaveLength(500);
    await api.ads_look_note('google', NOW, ids.slice(1));
    expect(await failure(api.ads_unknown_accounts('google', ids))).toBe(CHECK);
    expect(await failure(api.ads_look_note('google', NOW, ids))).toBe(CHECK);
    expect(await failure(api.ads_unknown_accounts('other', ['a']))).toBe(CHECK);
    for (const text of [
      `ads_unknown_accounts(null, '{a}')`,
      `ads_unknown_accounts('google', null)`,
      `ads_look_note(null, now(), '{a}')`,
      `ads_look_note('google', null, '{a}')`,
      `ads_look_note('google', now(), null)`,
      `ads_look_end(null, now())`,
      `ads_look_end('google', null)`,
      `ads_need_put('google', gen_random_uuid(), null, now())`,
      `ads_need_put('google', gen_random_uuid(), 1, null)`,
      `ads_trades_put(null, now())`,
      `ads_trades_put('[]', null)`,
    ]) {
      expect(await failure(client.unsafe(`select platform_api.${text}`)), text).toBe(NULL_REFUSED);
    }
  });
});

describe('the look', () => {
  it('stamps the listed slots of its platform; one not listed and older than 48 hours gives one account_gone, a younger one and one in doubt none', async () => {
    const [a, b, young, other] = [await tenant(), await tenant(), await tenant(), await tenant()];
    await slot({ external_id: 'here', tenant_id: a });
    await slot({ external_id: 'gone', tenant_id: b });
    await slot({ external_id: 'young', tenant_id: young, taken_at: at(-2 * DAY) });
    await slot({ external_id: null });
    await slot({ external_id: 'ours' });
    await slot({ external_id: 'meta', platform: 'meta', tenant_id: other });
    await slot({ external_id: null, tenant_id: other, state: 'held' });
    await api.ads_look_note('google', NOW, ['here', 'meta', 'unknown']);
    expect((await look('here')).listed).toBe(NOW);
    expect((await look('meta')).listed).toBeNull();

    // `used` counts every slot in that state, the one in doubt too; the held one is none.
    expect(await api.ads_look_end('google', NOW)).toEqual({ gone: 2, used: 5 });
    const task = { state: 'open', count: 1, platform: 'google', for: 'staff', params: {} };
    const gone = [
      { ...task, code: 'account_gone', subject: 'gone', tenant_id: b, answer: null },
      { ...task, code: 'account_gone', subject: 'ours', tenant_id: null, answer: null },
    ];
    expect(await tasks()).toEqual(gone);
    expect(await look('young')).toMatchObject({ listed: null, missing: NOW });
    expect(await look('here')).toMatchObject({ listed: NOW, missing: null });
    expect(await look('meta')).toMatchObject({ listed: null, missing: null });
    const doubt = await sql(
      'select missing_since from platform.ads_slots where external_id is null and tenant_id is null',
    );
    expect(doubt).toEqual([{ missing_since: null }]);

    // A minute later the younger one is older than 48 hours, and the others are asked for again.
    expect(await api.ads_look_end('google', at(60_000))).toEqual({ gone: 4, used: 5 });
    expect((await tasks()).map((x) => [x.subject, x.count])).toEqual([
      ['gone', 2],
      ['here', 1],
      ['ours', 2],
      ['young', 1],
    ]);
  });

  it('missing_since is set by the first complete look without the account, kept by the next, cleared when it is listed; then the task ends by itself', async () => {
    const t = await tenant();
    await slot({ external_id: 'acc', tenant_id: t });
    await api.ads_look_note('google', NOW, ['acc']);
    expect(await api.ads_look_end('google', NOW)).toEqual({ gone: 0, used: 1 });
    expect((await look('acc')).missing).toBeNull();
    for (const day of [1, 2]) {
      expect(await api.ads_look_end('google', at(day * DAY))).toEqual({ gone: 1, used: 1 });
      expect(await look('acc')).toMatchObject({ listed: NOW, missing: at(DAY) });
    }
    expect(await tasks()).toMatchObject([{ subject: 'acc', state: 'open', count: 2 }]);
    // Another task about the account, and one of another platform, are not the look's.
    await api.ads_task_put('google', t, 'staff', 'close_by_hand', null, 'acc', NOW);
    await api.ads_task_put('meta', t, 'staff', 'account_gone', null, 'acc', NOW);

    await api.ads_look_note('google', at(3 * DAY), ['acc']);
    expect(await look('acc')).toMatchObject({ listed: at(3 * DAY), missing: null });
    expect(await api.ads_look_end('google', at(3 * DAY))).toEqual({ gone: 0, used: 1 });
    const states = await sql(
      `select platform, code, state, answer, done_at from platform.ads_tasks order by 1, 2`,
    );
    expect(states).toMatchObject([
      { code: 'account_gone', platform: 'google', state: 'done', answer: null },
      { code: 'close_by_hand', platform: 'google', state: 'open' },
      { code: 'account_gone', platform: 'meta', state: 'open' },
    ]);
    expect(iso(states[0]?.done_at)).toBe(at(3 * DAY));
  });

  it('a closed account that is missing is noted without a task; its open account_gone ends; an instant is never moved back', async () => {
    const t = await tenant();
    await slot({ external_id: 'closed', closed_at: NOW });
    await slot({
      external_id: 'freed',
      tenant_id: t,
      state: 'freed',
      freed_at: NOW,
      closed_at: NOW,
    });
    await slot({ external_id: 'ended', closed_at: NOW, ended_at: NOW });
    await slot({ external_id: 'open', tenant_id: t });
    expect(await api.ads_look_end('google', NOW)).toEqual({ gone: 1, used: 3 });
    for (const id of ['closed', 'freed', 'ended', 'open']) {
      expect((await look(id)).missing, id).toBe(NOW);
    }
    // The tenant gives the account back before the next look.
    await api.ads_slot_free('google', t, at(HOUR));
    expect(await api.ads_look_end('google', at(DAY))).toEqual({ gone: 0, used: 2 });
    expect(await tasks()).toMatchObject([{ subject: 'open', tenant_id: t, state: 'done' }]);
    expect((await look('open')).missing).toBe(NOW);

    // A page of an older look that comes late moves nothing back.
    await api.ads_look_note('google', at(2 * DAY), ['open']);
    await api.ads_look_note('google', at(DAY), ['open']);
    expect((await look('open')).listed).toBe(at(2 * DAY));
  });

  it('a page of an older look that comes after the end of a newer one does not bring an account back; one of the same look does', async () => {
    const watch = { closed_at: at(-9 * DAY), watch_since: at(-9 * DAY), watch_due_at: at(DAY) };
    await slot({ external_id: 'open', tenant_id: await tenant() });
    await slot({ external_id: 'ended', ...watch, missing_since: NOW, ended_at: at(HOUR) });
    expect(await api.ads_look_end('google', NOW)).toEqual({ gone: 1, used: 2 });
    await api.ads_look_note('google', at(-HOUR), ['open', 'ended']);
    expect(await look('open')).toMatchObject({ listed: at(-HOUR), missing: NOW });
    const stays = { missing: NOW, ended: at(HOUR), due: at(DAY) };
    expect(await look('ended')).toEqual({ listed: at(-HOUR), ...stays });
    await api.ads_look_note('google', NOW, ['open', 'ended']);
    expect(await look('open')).toMatchObject({ listed: NOW, missing: null });
    expect(await look('ended')).toEqual({ listed: NOW, missing: null, ended: null, due: null });
  });

  it('an account whose watch had ended and that is listed again is watched at once; one still watched keeps its time', async () => {
    const watch = { closed_at: at(-9 * DAY), watch_since: at(-9 * DAY), watch_due_at: at(DAY) };
    await slot({ external_id: 'ended', ...watch, missing_since: at(-3 * DAY), ended_at: NOW });
    await slot({ external_id: 'watched', ...watch, missing_since: at(-DAY) });
    await api.ads_look_note('google', at(HOUR), ['ended', 'watched']);
    const listed = { listed: at(HOUR), missing: null, ended: null };
    expect(await look('ended')).toEqual({ ...listed, due: null });
    expect(await look('watched')).toEqual({ ...listed, due: at(DAY) });
  });

  it('two looks that end at once count every account once each and make one task', async () => {
    const owners = await Promise.all(Array.from({ length: 5 }, () => tenant()));
    for (const [i, t] of owners.entries()) await slot({ external_id: `acc${i}`, tenant_id: t });
    const second = platformApi('client', db.env);
    const ends = await Promise.all([
      api.ads_look_end('google', NOW),
      second.ads_look_end('google', NOW),
      second.ads_look_note('google', NOW, ['acc4', 'acc0']),
    ]);
    const last = await api.ads_look_end('google', NOW);
    expect(last).toEqual({ gone: 3, used: 5 });
    for (const e of ends.slice(0, 2)) expect(e).toMatchObject({ used: 5 });
    const open = (await tasks()).filter((x) => x.subject !== 'acc0' && x.subject !== 'acc4');
    expect(open.map((x) => [x.subject, x.tenant_id, x.count])).toEqual(
      [1, 2, 3].map((i) => [`acc${i}`, owners[i], 3]),
    );
  });

  it('an account that is recorded while the end waits for a tenant is not of this look; one whose tenant is closed is', async () => {
    const [held, late] = [await tenant(), await tenant()];
    await slot({ external_id: 'gone', tenant_id: held });
    // Held for 3 days: by its age alone it would be gone.
    await slot({ external_id: null, tenant_id: late, state: 'held' });
    const [me] = await client.unsafe('select pg_backend_pid() as pid');
    await owner
      .begin(async (tx) => {
        await tx.unsafe('select 1 from platform.tenants where id = $1::uuid for update', [held]);
        const end = client.unsafe(
          `select * from platform_api.ads_look_end('google', $1::timestamptz)`,
          [NOW],
        );
        const answer = end.then((rows) => [...rows]);
        await expect
          .poll(async () => [
            ...(await tx.unsafe('select 1 as n from pg_locks where pid = $1 and not granted', [
              me?.pid,
            ])),
          ])
          .toEqual([{ n: 1 }]);
        expect(await api.ads_slot_used('google', late, 'late', null, null, null, NOW)).toBe(true);
        await tx.unsafe(`update platform.tenants set status = 'closed' where id = $1::uuid`, [
          held,
        ]);
        return { answer };
      })
      .then(async ({ answer }) => expect(await answer).toEqual([{ gone: 1, used: 2 }]));
    expect((await look('late')).missing).toBeNull();
    expect((await look('gone')).missing).toBe(NOW);
    expect((await tasks()).map((x) => [x.subject, x.tenant_id])).toEqual([['gone', held]]);
    // The next look counts it like every other.
    expect(await api.ads_look_end('google', at(DAY))).toEqual({ gone: 2, used: 2 });
  });

  it('M7-9: the functions of the daily look tell nothing about others', async () => {
    const attack = managedCase('M7-9');
    expect(attack.step).toBe('TADMS05b');
    const [t1, t2] = [await tenant(), await tenant()];
    await slot({ external_id: '1111111111', tenant_id: t1 });
    await slot({ external_id: '2222222222', tenant_id: t2 });
    const before = await slots();
    const ask = async (platform: string, ids: string[]) => [
      ...(await client.unsafe(
        'select * from platform_api.ads_unknown_accounts($1::text, $2::text[])',
        [platform, `{${ids.join(',')}}`],
      )),
    ];
    expect(await ask('google', ['1111111111', '2222222222', '4444444444'])).toEqual([
      { external_id: '4444444444' },
    ]);
    expect(await ask('microsoft', ['1111111111'])).toEqual([{ external_id: '1111111111' }]);
    const note = 'select * from platform_api.ads_look_note($1::text, $2::timestamptz, $3::text[])';
    expect([...(await client.unsafe(note, ['microsoft', NOW, '{1111111111}']))]).toEqual([
      { ads_look_note: '' },
    ]);
    const end = 'select * from platform_api.ads_look_end($1::text, $2::timestamptz)';
    expect([...(await client.unsafe(end, ['microsoft', NOW]))]).toEqual([{ gone: 0, used: 0 }]);
    expect(await slots()).toEqual(before);
    expect(await tasks()).toEqual([]);
    const many = Array.from({ length: 501 }, (_, i) => String(1111111111 + i));
    expect(await failure(ask('google', many))).toBe(CHECK);

    // At their own platform, too: two numbers and no id, though both accounts are gone.
    expect([...(await client.unsafe(end, ['google', NOW]))]).toEqual([{ gone: 2, used: 2 }]);
  });
});

// Two connections, one of them in a transaction that it keeps open until the other is seen waiting for
// it; nothing sleeps.
describe('the look beside another call', () => {
  type Conn = Pick<postgres.Sql, 'unsafe'>;
  const END = `select * from platform_api.ads_look_end('google', '${NOW}')`;
  let other: postgres.Sql;
  beforeAll(() => {
    other = db.connect('client');
  });
  const settled = (p: Promise<Iterable<Row>>): Promise<Row[] | string> =>
    p.then(
      (rows) => [...rows],
      (e: postgres.PostgresError) => `${e.code} ${e.message}`,
    );
  const pidOf = async (c: Conn): Promise<number> =>
    Number((await c.unsafe('select pg_backend_pid() as pid'))[0]?.pid);
  /** Until the connection `who` waits for `whom`. */
  const waits = (who: number, whom: number) =>
    expect
      .poll(async () => (await sql('select pg_blocking_pids($1) as p', [who]))[0]?.p)
      .toContain(whom);
  /** Both answers: `first` runs in a transaction that is committed once `second` waits for it. */
  const inOrder = async (first: string, second: string) => {
    const [a, b] = [await pidOf(client), await pidOf(other)];
    const { answer, pending } = await client.begin(async (tx) => {
      const answer = [...(await tx.unsafe(first))] as Row[];
      const pending = settled(other.unsafe(second));
      await waits(b, a);
      return { answer, pending };
    });
    return [answer, await pending];
  };

  const one = [['acc', 'open', 1]];
  // Per call by the same tenant, whose account no list has: what the look answers after it, and what
  // is left when the look comes first and when it comes last.
  it.each([
    {
      name: 'ads_slot_take',
      call: (t: string) => `ads_slot_take('google', '${t}', false, '${NOW}')`,
      answer: 'taken',
      gone: 1,
      first: { state: 'used', tasks: one },
      last: { state: 'used', tasks: one },
    },
    {
      name: 'ads_slot_free',
      call: (t: string) => `ads_slot_free('google', '${t}', '${NOW}')`,
      answer: '',
      gone: 0,
      // The next look ends the task.
      first: { state: 'freed', tasks: one },
      last: { state: 'freed', tasks: [] },
    },
    {
      name: 'ads_task_put',
      call: (t: string) =>
        `ads_task_put('google', '${t}', 'staff', 'account_gone', null, 'acc', '${NOW}')`,
      answer: '',
      gone: 1,
      first: { state: 'used', tasks: [['acc', 'open', 2]] },
      last: { state: 'used', tasks: [['acc', 'open', 2]] },
    },
  ])('$name of the same tenant, each of the two first: the second waits, none fails', async (c) => {
    for (const lookFirst of [true, false]) {
      for (const table of ['ads_slots', 'ads_tasks']) await sql(`delete from platform.${table}`);
      const t = await tenant();
      await slot({ external_id: 'acc', tenant_id: t });
      const call = `select platform_api.${c.call(t)} as a`;
      const answers = lookFirst ? await inOrder(END, call) : await inOrder(call, END);
      const [ofLook, ofCall] = lookFirst ? answers : [answers[1], answers[0]];
      expect(ofCall).toEqual([{ a: c.answer }]);
      const gone = lookFirst ? 1 : c.gone;
      expect(ofLook).toEqual([{ gone, used: !lookFirst && c.name === 'ads_slot_free' ? 0 : 1 }]);
      const want = lookFirst ? c.first : c.last;
      expect((await look('acc')).missing).toBe(NOW);
      expect(await sql('select state, tenant_id from platform.ads_slots')).toEqual([
        { state: want.state, tenant_id: t },
      ]);
      expect((await tasks()).map((x) => [x.subject, x.state, x.count])).toEqual(want.tasks);
    }
  });

  it('a page that waits while an account is recorded does not lock that one after the others: no deadlock with the end of a look', async () => {
    const [low, high] = ['00000000-0000-7000-8000-000000000001', newId()];
    const [a, late] = [await tenant(), await tenant()];
    await slot({ id: high, external_id: 'first', tenant_id: a });
    await slot({ id: low, external_id: null, tenant_id: late, state: 'held' });
    const [page, end] = [await pidOf(client), await pidOf(other)];
    const { noted, ended } = await owner.begin(async (tx) => {
      const me = await pidOf(tx);
      await tx.unsafe('select 1 from platform.ads_slots where id = $1::uuid for update', [high]);
      const noted = settled(
        client.unsafe(`select platform_api.ads_look_note('google', '${NOW}', '{first,late}') as a`),
      );
      await expect
        .poll(async () => (await tx.unsafe('select pg_blocking_pids($1) as p', [page]))[0]?.p)
        .toContain(me);
      expect(await api.ads_slot_used('google', late, 'late', null, null, null, NOW)).toBe(true);
      // It has the new account and waits for the other behind the page.
      const ended = settled(other.unsafe(END));
      await expect
        .poll(async () => (await tx.unsafe('select pg_blocking_pids($1) as p', [end]))[0]?.p)
        .not.toEqual([]);
      return { noted, ended };
    });
    expect(await noted).toEqual([{ a: '' }]);
    expect(await ended).toEqual([{ gone: 1, used: 2 }]);
    // The next look notes the one that was recorded meanwhile.
    expect((await look('first')).listed).toBe(NOW);
    expect((await look('late')).listed).toBeNull();
  });

  it('two looks that end the same tasks lock them in one order, whatever plan each has', async () => {
    const t = await tenant();
    // By id 1, 2, 3; written, and in the order of the index, the other way round for one of the two.
    const put = (n: number, subject: string, opened: string) =>
      sql(
        `insert into platform.ads_tasks
           (id, tenant_id, platform, "for", code, subject, opened_at, last_at)
         values ($1::uuid, $2::uuid, 'google', 'staff', 'account_gone', $3, $4, $4)`,
        [`00000000-0000-7000-8000-00000000000${n}`, t, subject, opened],
      );
    await put(1, 'c', at(-DAY));
    await put(2, 'b', at(-2 * DAY));
    await put(3, 'a', at(-3 * DAY));
    // One reads the table as it was written, the other by an index.
    const plan = (c: Conn, off: string[]) =>
      c.unsafe(
        ['seqscan', 'indexscan', 'bitmapscan']
          .map((x) => `set enable_${x} = ${off.includes(x) ? 'off' : 'on'}`)
          .join('; '),
      );
    await plan(client, ['indexscan', 'bitmapscan']);
    await plan(other, ['seqscan', 'bitmapscan']);
    try {
      const { ends } = await owner.begin(async (tx) => {
        await tx.unsafe(`select 1 from platform.ads_tasks where subject = 'b' for update`);
        const ends: Promise<Row[] | string>[] = [];
        for (const c of [client, other]) {
          const pid = await pidOf(c);
          ends.push(settled(c.unsafe(END)));
          await expect
            .poll(async () => (await tx.unsafe('select pg_blocking_pids($1) as p', [pid]))[0]?.p)
            .not.toEqual([]);
        }
        return { ends };
      });
      expect(await Promise.all(ends)).toEqual([[{ gone: 0, used: 0 }], [{ gone: 0, used: 0 }]]);
    } finally {
      for (const c of [client, other]) await plan(c, []);
    }
    expect((await tasks()).map((x) => x.state)).toEqual(['done', 'done', 'done']);
  });
});

describe('what the accounts need', () => {
  it('writes the need of the tenant’s own account and sums a platform, without the other platforms and closed accounts', async () => {
    const [t1, t2, t3] = [await tenant(), await tenant(), await tenant('closed')];
    await slot({ external_id: 'a', platform: 'tiktok', tenant_id: t1 });
    await slot({ external_id: 'b', platform: 'tiktok', tenant_id: t2 });
    await slot({ external_id: 'c', platform: 'tiktok', tenant_id: t3 });
    await slot({ external_id: 'd', platform: 'meta', tenant_id: t1 });
    await slot({ external_id: null, platform: 'linkedin', tenant_id: t1, state: 'held' });
    expect(await api.ads_need_sum('tiktok')).toBe(0);
    await api.ads_need_put('tiktok', t1, 500, NOW);
    await api.ads_need_put('tiktok', t1, 700, at(HOUR));
    await api.ads_need_put('tiktok', t2, 3_000_000_000, NOW);
    await api.ads_need_put('tiktok', t3, 90, NOW);
    await api.ads_need_put('meta', t1, 11, NOW);
    // No account there: nothing is written.
    await api.ads_need_put('linkedin', t1, 13, NOW);
    await api.ads_need_put('microsoft', t1, 13, NOW);
    await api.ads_need_put('tiktok', newId(), 13, NOW);
    const needs = await sql(
      `select platform, external_id, need_minor, need_at from platform.ads_slots order by 1, 2`,
    );
    expect(needs.map((x) => [x.external_id, x.need_minor])).toEqual([
      [null, null],
      ['d', '11'],
      ['a', '700'],
      ['b', '3000000000'],
      ['c', '90'],
    ]);
    expect(iso(needs[2]?.need_at)).toBe(at(HOUR));
    expect(await api.ads_need_sum('tiktok')).toBe(3_000_000_700);
    expect(await api.ads_need_sum('meta')).toBe(11);
    expect(await api.ads_need_sum('linkedin')).toBe(0);

    await api.ads_slot_free('tiktok', t2, NOW);
    expect(await api.ads_need_sum('tiktok')).toBe(700);
    await sql(`update platform.ads_slots set closed_at = $1 where external_id = 'a'`, [NOW]);
    expect(await api.ads_need_sum('tiktok')).toBe(0);
  });

  it('refuses a need below 0 or beyond a safe integer in the same words with and without an account, and never prints the row', async () => {
    const [has, none] = [await tenant(), await tenant()];
    await slot({ external_id: 'secret', platform: 'tiktok', tenant_id: has });
    const before = await slots();
    for (const minor of ['-1', '9007199254740992', '9223372036854775807']) {
      const errors: unknown[] = [];
      for (const t of [has, none, newId()]) {
        const error = await client
          .unsafe(
            `select platform_api.ads_need_put('tiktok', $1::uuid, $2::int8, $3::timestamptz)`,
            [t, minor, NOW],
          )
          .then(
            () => null,
            (e: postgres.PostgresError) => e,
          );
        errors.push([error?.code, error?.message, error?.detail, error?.table_name]);
      }
      const refused = [CHECK, 'ads_need_put: minor is out of range', undefined, undefined];
      expect(errors, minor).toEqual([refused, refused, refused]);
    }
    expect(await slots()).toEqual(before);
  });

  it('the sum leaves out a tenant that only its billing calls closed, as the look at closed accounts does', async () => {
    // Of the two `closed` the trial of the first is over; that of the second is over no more: staff
    // brought it back, and `billing_advance` has not run since.
    const over = new Date(Date.now() - 40 * DAY).toISOString();
    const runs = new Date(Date.now() + 9 * DAY).toISOString();
    const cases = [
      ['closed', over],
      ['closed', runs],
      ['shut', null],
      ['active', null],
    ];
    for (const [i, [state, trial_ends_at]] of cases.entries()) {
      const t = await tenant();
      await slot({ external_id: `need-${i}`, platform: 'tiktok', tenant_id: t });
      await insert('tenant_billing', { tenant_id: t, state, trial_ends_at });
      await api.ads_need_put('tiktok', t, 10 ** i, NOW);
    }
    expect(await api.ads_need_sum('tiktok')).toBe(1_110);
  });

  it('the sum is a safe integer whatever single accounts said: one of them cannot make it fail', async () => {
    for (const id of ['a', 'b']) {
      const t = await tenant();
      await slot({ external_id: id, platform: 'tiktok', tenant_id: t });
      await api.ads_need_put('tiktok', t, Number.MAX_SAFE_INTEGER, NOW);
    }
    expect(await api.ads_need_sum('tiktok')).toBe(Number.MAX_SAFE_INTEGER);
    // As staff may have written it.
    await sql(`update platform.ads_slots set need_minor = 9223372036854775807`);
    expect(await api.ads_need_sum('tiktok')).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe('ads_trades_put', () => {
  const settings = () =>
    sql('select key, value, version, set_by from platform.ads_managed_settings order by key');
  const trades: AdsTrade[] = [
    { id: '290000', name: 'Food & drink', parentId: null },
    { id: '290101', name: 'Restaurants', parentId: '290000' },
  ];

  it('writes the whole list into its one key, in place of the one before, and no other', async () => {
    await insert('ads_managed_settings', { key: 'tiktokTrades', value: { cafe: '1' }, version: 3 });
    await api.ads_trades_put(trades, NOW);
    expect(await api.ads_managed_setting('tiktokTradeList')).toEqual(trades);
    await api.ads_trades_put(trades.slice(1), at(7 * DAY));
    expect(await settings()).toEqual([
      { key: 'tiktokTradeList', value: trades.slice(1), version: 2, set_by: null },
      { key: 'tiktokTrades', value: { cafe: '1' }, version: 3, set_by: null },
    ]);
  });

  it('refuses what is no array, an entry of another shape and more than 256 KiB, and keeps the list that stands', async () => {
    await api.ads_trades_put(trades, NOW);
    const before = await settings();
    const [first] = trades as [AdsTrade];
    const wrong: unknown[] = [
      {},
      { 0: first },
      'x',
      7,
      null,
      [null],
      ['x'],
      [[first]],
      [first, { ...first, id: 290101 }],
      [{ ...first, name: null }],
      [{ ...first, parentId: 1 }],
      [{ id: '1', name: 'x' }],
      [{ ...first, tenantId: 'x' }],
    ];
    for (const list of wrong) {
      expect(await failure(api.ads_trades_put(list as never, NOW)), JSON.stringify(list)).toBe(
        CHECK,
      );
    }
    // `[{"id": "1", "name": "…", "parentId": null}]` as jsonb prints it, one byte per letter.
    const list = (size: number): AdsTrade[] => {
      const empty = '[{"id": "1", "name": "", "parentId": null}]'.length;
      return [{ id: '1', name: 'x'.repeat(size - empty), parentId: null }];
    };
    // Refused before the table's own check, whose error would print the row.
    const error = await api.ads_trades_put(list(262_145), NOW).then(
      () => null,
      (e: postgres.PostgresError) => e,
    );
    expect([error?.code, error?.message, error?.detail, error?.table_name]).toEqual([
      CHECK,
      'ads_trades_put: the list is longer than 256 KiB',
      undefined,
      undefined,
    ]);
    expect(await settings()).toEqual(before);
    await api.ads_trades_put(list(262_144), NOW);
    const [size] = await sql(
      'select octet_length(value::text)::int as n from platform.ads_managed_settings',
    );
    expect(size).toEqual({ n: 262_144 });
  });
});
