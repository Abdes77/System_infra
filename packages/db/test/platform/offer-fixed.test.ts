// Migration platform/4202 (TOF1S06b): what a version of an offer gives never changes, whoever writes. The
// statements run as the owner of the table. Every column of `trial_offers` is named here as fixed, free or
// neither, so a column that is added has to be decided. The one change of `limits` that 5984 and
// `pnpm db:repair-5984` make is let through, as those two make it. The database is this file's own, because
// the repair goes over every row.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { authDb } from '../../src/index.ts';
import { newTenantId as uuid } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

const repo = join(import.meta.dirname, '..', '..', '..', '..');
const dbs = scratchDatabases('erp_offerfixed_');
let db: ScratchDb;

const GUARDS = {
  'email.external': 0,
  'ai.tokens_month': 200_000,
  'storage.bytes': 1_073_741_824,
  'rate.key': 60,
};
const PLAN = 'fixed';
const OTHER = 'fixed_other';
/** A finished price line of `OTHER`. */
const PRICE = uuid();

const sql = (text: string, params: unknown[] = []) =>
  authDb('migrator', db.env).query(text, params);

/** The statement of 5984 for the offers, as the migration has it. */
const REPAIR = readFileSync(
  new URL('../../migrations/platform/5984_trial_limits_repair.sql', import.meta.url),
  'utf8',
)
  .replace(/^--.*$/gm, '')
  .split(';')
  .find((text) => text.includes('update platform.trial_offers')) as string;

interface Row {
  status?: 'draft' | 'active' | 'ended';
  /** The value of the column `limits`; a text is stored as one JSON string. */
  limits?: unknown;
  family?: string;
  offered?: boolean;
}
async function offer(row: Row = {}): Promise<string> {
  const id = uuid();
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, features_off, limits, status, family, offered,
        title, created_by)
     values ($1::uuid, 'campaign', $2, $3, 14, false, '{domains.custom}', $4::text::jsonb, $5,
             $6::uuid, $7, '{"en":"Title"}', $1::uuid)`,
    [
      id,
      `fixed-${id.slice(-12)}`,
      PLAN,
      JSON.stringify(row.limits ?? { seats: 3 }),
      row.status ?? 'active',
      row.family ?? '00000000-0000-0000-0000-000000000000',
      row.offered ?? true,
    ],
  );
  return id;
}
const read = async (id: string): Promise<Record<string, unknown>> => {
  const [row] = await sql(
    'select to_jsonb(o) as row from platform.trial_offers o where id = $1::uuid',
    [id],
  );
  return row?.row as Record<string, unknown>;
};
/** `ok`, or the message and the detail of the refusal. */
const change = (id: string, set: string, params: unknown[] = []): Promise<string> =>
  sql(`update platform.trial_offers set ${set} where id = $1::uuid`, [id, ...params]).then(
    () => 'ok',
    (error: { message: string; detail?: string; code?: string }) =>
      `${error.code} ${error.message} ${error.detail}`,
  );
const refused = (column: string): string => `23514 OFFER_VERSION_FIXED ${column}`;

/** What a version gives, each with another value; the scope goes with the two columns it asks for. */
const FIXED: Record<string, string> = {
  scope: `scope = 'plan', code = null`,
  plan_key: `plan_key = '${OTHER}'`,
  code: `code = 'another-code'`,
  email: `email = 'someone@example.test'`,
  family: 'family = gen_random_uuid()',
  days: 'days = 15',
  card_required: 'card_required = true',
  features_off: `features_off = '{}'`,
  limits: `limits = '{"seats":4}'`,
  record_types: `record_types = '{note}'`,
  next_family: 'next_family = gen_random_uuid()',
  per_person: 'per_person = 2',
  title: `title = '{"en":"Other"}'`,
  description: `description = '{"en":"Text"}'`,
  created_by: 'created_by = gen_random_uuid()',
  // By a trigger of its own (4240, TOF3S04), with the same refusal.
  price_id: `price_id = '${PRICE}'`,
};
const FREE: Record<string, string> = {
  status: `status = 'ended'`,
  offered: 'offered = false',
  valid_until: `valid_until = '2099-01-01T00:00:00Z'`,
  max_uses: 'max_uses = 9',
  uses: 'uses = uses + 1',
};

beforeAll(async () => {
  db = await dbs.createMigrated();
  await sql('insert into platform.plans (key, name) values ($1, $1), ($2, $2)', [PLAN, OTHER]);
  await sql(
    `select platform_api.plan_price_add(
       $1::uuid, $2, 'us', false, 'EUR', 900, 'month', 'exclusive', null)`,
    [PRICE, OTHER],
  );
  await sql('select platform_api.plan_price_ready($1::uuid, $2)', [PRICE, `price_${PRICE}`]);
}, SCRATCH_TIMEOUT_MS);

describe('a version that is not a draft', () => {
  it('every column of the table is fixed or free, but its id and the time it was made', async () => {
    const columns = await sql(
      `select column_name::text as name from information_schema.columns
        where table_schema = 'platform' and table_name = 'trial_offers'`,
    );
    expect(columns.map((c) => c.name).sort()).toEqual(
      [...Object.keys(FIXED), ...Object.keys(FREE), 'id', 'created_at'].sort(),
    );
  });

  it.each(['active', 'ended'] as const)(
    'an %s one: each fixed column is refused by its name and nothing is written',
    async (status) => {
      const id = await offer({ status });
      const before = await read(id);
      for (const [column, set] of Object.entries(FIXED)) {
        expect(await change(id, set), column).toBe(refused(column));
      }
      expect(await change(id, `status = 'draft'`)).toBe(refused('status'));
      // Beside a column that may change too.
      expect(await change(id, 'uses = uses + 1, days = 15')).toBe(refused('days'));
      expect(await read(id)).toEqual(before);
    },
  );

  it('a column that gets the value it has is no change', async () => {
    const id = await offer();
    expect(await change(id, `days = 14, limits = '{ "seats": 3 }', code = code`)).toBe('ok');
  });

  it('each free column changes, an ended one is opened again, and the row can be deleted', async () => {
    const id = await offer();
    const before = await read(id);
    for (const [column, set] of Object.entries(FREE)) {
      expect(await change(id, set), column).toBe('ok');
      expect((await read(id))[column], column).not.toEqual(before[column]);
    }
    expect(await change(id, `status = 'active'`)).toBe('ok');
    await sql('delete from platform.trial_offers where id = $1::uuid', [id]);
    expect(await read(id)).toBeUndefined();
  });

  it('the numbers go on over a family: to the older version too', async () => {
    const old = await offer({ offered: false });
    const now = await offer({ family: old });
    expect(await change(now, `uses = 4, max_uses = 9, status = 'ended'`)).toBe('ok');
    expect(await read(old)).toMatchObject({ uses: 4, max_uses: 9, status: 'ended' });
  });
});

describe('a draft', () => {
  it('changes in everything but its family, and once it is published in nothing that is fixed', async () => {
    const id = await offer({ status: 'draft' });
    const before = await read(id);
    const { family, ...others } = FIXED;
    expect(await change(id, family as string)).toBe(refused('family'));
    // An address goes with its scope, and a campaign with its code.
    const draft = { ...others, email: `scope = 'prospect', code = null, ${FIXED.email}` };
    for (const [column, set] of Object.entries(draft)) {
      expect(await change(id, set), column).toBe('ok');
      expect((await read(id))[column], column).not.toEqual(before[column]);
      if (column !== 'scope' && column !== 'email') continue;
      const back = `scope = 'campaign', code = 'fixed-draft', email = null`;
      expect(await change(id, back), column).toBe('ok');
    }
    const stored = await read(id);
    expect(await change(id, `status = 'active'`)).toBe('ok');
    expect(await read(id)).toEqual({ ...stored, status: 'active' });
    for (const [column, set] of Object.entries({ ...FIXED, days: 'days = 16' })) {
      // The values of `FIXED` are stored now, so each gets another one.
      const other: Record<string, string> = {
        plan_key: `plan_key = '${PLAN}'`,
        code: `code = 'a-third-code'`,
        card_required: 'card_required = false',
        features_off: `features_off = '{ai.chat}'`,
        limits: `limits = '{"seats":5}'`,
        record_types: 'record_types = null',
        per_person: 'per_person = 3',
        title: 'title = null',
        description: 'description = null',
        price_id: 'price_id = null',
      };
      expect(await change(id, other[column] ?? set), column).toBe(refused(column));
    }
  });

  it.each(['active', 'ended'])(
    'the statement that makes it %s changes nothing that is fixed',
    async (to) => {
      const id = await offer({ status: 'draft' });
      for (const [column, set] of Object.entries(FIXED)) {
        expect(await change(id, `${set}, status = '${to}'`), column).toBe(refused(column));
      }
      expect((await read(id)).status).toBe('draft');
    },
  );
});

describe('the repair of limits that are one JSON string (5984)', () => {
  /** What the repair makes of each text, written out. */
  const TEXTS: [string, Record<string, number>, Record<string, number>][] = [
    ['one limit', { 'records.count': 7 }, { ...GUARDS, 'records.count': 7 }],
    [
      'with zeros, of keys 5984 names and of others',
      { 'records.count': 0, 'rate.key': 0, seats: 0, 'email.external': 0 },
      { ...GUARDS, seats: 0 },
    ],
    [
      'without a limit against abuse',
      { 'ai.tokens_month': 5, 'storage.bytes': 6, 'rate.key': 7 },
      { 'email.external': 0, 'ai.tokens_month': 5, 'storage.bytes': 6, 'rate.key': 7 },
    ],
    ['empty', {}, GUARDS],
  ];

  it.each(TEXTS)('the statement of 5984 puts it right: %s', async (_name, typed, repaired) => {
    for (const status of ['active', 'ended'] as const) {
      const id = await offer({ limits: JSON.stringify(typed), status });
      expect(await read(id)).toMatchObject({ limits: JSON.stringify(typed) });
      await sql(`${REPAIR} and id = $1::uuid`, [id]);
      expect((await read(id)).limits).toEqual(repaired);
      // Once: what was put right is a version as any other.
      expect(await change(id, `limits = '{}'`)).toBe(refused('limits'));
    }
  });

  it('a zero of every key that 5984 names is taken out, and the trigger knows the same keys', async () => {
    const keys = [...(REPAIR.match(/array\[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map(
      (found) => found[1] as string,
    );
    expect(keys.length).toBeGreaterThan(20);
    const typed = Object.fromEntries([...keys, 'seats'].map((key) => [key, 0]));
    const id = await offer({ limits: JSON.stringify(typed) });
    await sql(`${REPAIR} and id = $1::uuid`, [id]);
    expect((await read(id)).limits).toEqual({ ...GUARDS, seats: 0 });
  });

  it('`pnpm db:repair-5984` puts them all right', async () => {
    const rows = [];
    for (const [, typed, repaired] of TEXTS) {
      rows.push([await offer({ limits: JSON.stringify(typed) }), repaired] as const);
    }
    const run = spawnSync('pnpm', ['--silent', 'db:repair-5984'], {
      cwd: repo,
      env: { ...process.env, ...db.env },
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(run.status, `${run.stdout}${run.stderr}`).toBe(0);
    expect(run.stdout).toContain(`repaired 0 plan(s) and ${rows.length} offer(s)`);
    for (const [id, repaired] of rows) expect((await read(id)).limits).toEqual(repaired);
  }, 60_000);

  it('any other change of such a string is refused, the plain object too, and one beside the repair', async () => {
    const typed = { 'records.count': 7, 'rate.key': 0 };
    const id = await offer({ limits: JSON.stringify(typed) });
    for (const other of [
      typed,
      { ...GUARDS, ...typed },
      { ...GUARDS, 'records.count': 8 },
      GUARDS,
      JSON.stringify({ ...GUARDS, 'records.count': 7 }),
    ]) {
      expect(await change(id, 'limits = $2::text::jsonb', [JSON.stringify(other)])).toBe(
        refused('limits'),
      );
    }
    const right = JSON.stringify({ ...GUARDS, 'records.count': 7 });
    expect(await change(id, 'limits = $2::text::jsonb, days = 15', [right])).toBe(refused('days'));
    expect(await change(id, 'limits = $2::text::jsonb', [right])).toBe('ok');
  });

  it('a string that holds no object has no repair', async () => {
    for (const text of ['none', '[1]', '7', '']) {
      const id = await offer({ limits: text });
      expect(await change(id, 'limits = $2::text::jsonb', [JSON.stringify(GUARDS)]), text).toBe(
        refused('limits'),
      );
    }
  });
});
