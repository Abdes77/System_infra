// The portal sign-in by emailed code (T20AS08, docs/design/part-20.md 2.5, 4.2, 5.2): the start.
// An invited or active portal user of the host's tenant gets one code row (only its hash stored),
// one audit row and one outbox row, and the code by email; an unknown or disabled address gets
// nothing; every answer is `200 { challengeId }` and never comes before the floor. The limits per
// user and per tenant hold under concurrent requests, and a portal switched off in another
// process (the app's cache still on) issues nothing. Tenants of this file only; audit and outbox
// rows are read as the migrator; the fake inbox only through `readFakeInboxSince`.
import { createHash } from 'node:crypto';
import { AUDIT_LOG_SOURCE, getTenantDb, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  createTestTenant,
  purgeTenant,
  setTenantWorkWaitMs,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { rateKey } from '../../src/limits/rate.ts';
import { createPortalApp } from '../../src/portal/app.ts';
import { portalDomain } from '../../src/portal/domain.ts';
import {
  newPortalCode,
  PORTAL_CODE_TRIES,
  PORTAL_CODE_TTL_S,
  PORTAL_CODES_PER_HOUR,
  PORTAL_START_MIN_MS,
  PORTAL_TENANT_CODES_PER_HOUR,
  portalCodeHash,
  startSignIn,
} from '../../src/portal/signin.ts';
import { portalApp, seedPortalUser } from '../../src/testing.ts';
import { holdPlace, setLimits, stillBuckets } from './limits-support.ts';

// Undone after each case, so the file shares its worker with other files.
afterEach(() => {
  setTenantWorkWaitMs(null);
  vi.restoreAllMocks();
});

const START = '/api/portal/signin/start';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CODE = /\b(\d{6})\b/;
const DAY = 86_400_000;

const tenants: TestTenant[] = [];
let main: TestTenant;
let full: TestTenant;
let race: TestTenant;
let off: TestTenant;
let shut: TestTenant;
let switched: TestTenant;

/** One statement on the tenant's database as the migrator, inside the tenant's setting. */
async function tsql<R extends Record<string, unknown>>(
  t: TestTenant,
  text: string,
  params: unknown[] = [],
): Promise<R[]> {
  return withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const rows = await c.query<R>(text, params);
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

const platformSql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Inserts `n` code rows of a user in one statement, made `ageMinutes` ago. */
async function insertCodes(
  t: TestTenant,
  portalUserId: string,
  n: number,
  ageMinutes = 1,
): Promise<string[]> {
  const ids = Array.from({ length: n }, () => newId());
  await tsql(
    t,
    `insert into tenant.portal_codes (tenant_id, id, portal_user_id, code_hash, created_at, expires_at)
     select $1::uuid, id, $2::uuid, 'seeded', now() - make_interval(mins => $3),
            now() - make_interval(mins => $3) + interval '10 minutes'
       from unnest($4::uuid[]) as id`,
    [t.tenantId, portalUserId, ageMinutes, ids],
  );
  return ids;
}

type CodeRow = { id: string; code_hash: string; ttl: number; attempts: number; used_at: unknown };
const codeRows = (t: TestTenant, portalUserId: string) =>
  tsql<CodeRow>(
    t,
    `select id, code_hash, extract(epoch from expires_at - created_at)::int as ttl, attempts, used_at
       from tenant.portal_codes where tenant_id = $1::uuid and portal_user_id = $2::uuid
      order by created_at, id`,
    [t.tenantId, portalUserId],
  );
const tenantCodeCount = async (t: TestTenant): Promise<number> =>
  (
    await tsql<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.portal_codes
        where tenant_id = $1::uuid and created_at > now() - interval '60 minutes'`,
      [t.tenantId],
    )
  )[0]?.n ?? -1;

type AuditRow = {
  action: string;
  object_kind: string;
  object_id: string;
  detail: unknown;
  actor_user_id: string | null;
  actor_staff_id: string | null;
  request_id: string;
};
const audits = (t: TestTenant) =>
  tsql<AuditRow>(
    t,
    `select action, object_kind, object_id::text, detail, actor_user_id::text,
            actor_staff_id::text, request_id
       from ${AUDIT_LOG_SOURCE} a where tenant_id = $1::uuid and action like 'portal.%' order by at`,
    [t.tenantId],
  );
const outbox = (t: TestTenant) =>
  tsql<{ topic: string; payload: unknown }>(
    t,
    `select topic, payload from ${OUTBOX_SOURCE} o
      where tenant_id = $1::uuid and topic like 'portal.%' order by created_at`,
    [t.tenantId],
  );
const writes = async (t: TestTenant) => ({
  codes: await tenantCodeCount(t),
  audits: (await audits(t)).length,
  outbox: (await outbox(t)).length,
});

const hostOf = (t: TestTenant): string => `${t.subdomain}.${portalDomain()}`;
let n = 0;
/** An address unique to this run. */
const address = (tag: string): string => `portal-${tag}-${++n}-${newId().slice(-8)}@example.test`;

async function tenant(): Promise<TestTenant> {
  const t = await createTestTenant();
  tenants.push(t);
  return t;
}

/** The floor's waits of `floored`; its `sleep` resolves at once. */
const waits: number[] = [];
const app = portalApp();
const floored = portalApp({
  startMinMs: PORTAL_START_MIN_MS,
  sleep: async (ms) => void waits.push(ms),
});

const start = (t: TestTenant, email: unknown, on = app) =>
  on.as(null, hostOf(t)).post(START, { email });
const raw = (t: TestTenant, body: string, on = app) =>
  on.fetch(
    new Request(`https://${hostOf(t)}${START}`, {
      method: 'POST',
      headers: { origin: `https://${hostOf(t)}`, 'content-type': 'application/json' },
      body,
    }),
  );

/** The code of the message to `to` since `since` whose code matches the row's hash. */
async function mailedCode(to: string, since: number, row: CodeRow): Promise<string | undefined> {
  for (const mail of await readFakeInboxSince(to, since)) {
    const code = mail.subject.match(CODE)?.[1];
    if (code && createHash('sha256').update(`${row.id}:${code}`).digest('hex') === row.code_hash)
      return code;
  }
  return undefined;
}

let filler: string;
beforeAll(async () => {
  [main, full, race, off, shut, switched] = await Promise.all([
    tenant(),
    tenant(),
    tenant(),
    tenant(),
    tenant(),
    tenant(),
  ]);
  await Promise.all(
    [main, full, race, off, shut, switched].map((t) =>
      seedPortalUser({ tenantId: t.tenantId, email: address('seed') }),
    ),
  );
  await tsql(
    main,
    `update tenant.portal_settings set title = $2::jsonb where tenant_id = $1::uuid`,
    [main.tenantId, JSON.stringify({ en: 'Help desk', fr: 'Aide' })],
  );
  await tsql(off, `update tenant.portal_settings set enabled = false where tenant_id = $1::uuid`, [
    off.tenantId,
  ]);
  await platformSql(
    `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
     values ($1::uuid, $2, now())
     on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
    [shut.tenantId, new Date(Date.now() - 31 * DAY)],
  );
  ({ portalUserId: filler } = await seedPortalUser({
    tenantId: full.tenantId,
    email: address('filler'),
  }));
});

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

describe('signin start', () => {
  it('start: the constants of design 4.2', () => {
    expect(PORTAL_CODE_TTL_S).toBe(600);
    expect(PORTAL_CODE_TRIES).toBe(5);
    expect(PORTAL_CODES_PER_HOUR).toBe(5);
    expect(PORTAL_TENANT_CODES_PER_HOUR).toBe(200);
    expect(PORTAL_START_MIN_MS).toBe(800);
  });

  it('start: a code is six zero-padded digits drawn over the whole range, stored as the hex SHA-256 of challenge and code', () => {
    const codes = Array.from({ length: 2000 }, () => newPortalCode());
    for (const code of codes) expect(code).toMatch(/^\d{6}$/);
    // A leading zero is kept (one code in ten starts with 0) and draws do not repeat a few values.
    expect(codes.some((c) => c.startsWith('0'))).toBe(true);
    expect(new Set(codes).size).toBeGreaterThan(1900);
    const id = newId();
    expect(portalCodeHash(id, '012345')).toBe(
      createHash('sha256').update(`${id}:012345`).digest('hex'),
    );
    expect(portalCodeHash(id, '012345')).not.toBe(portalCodeHash(newId(), '012345'));
  });

  it.each(['invited', 'active'] as const)(
    'start: an %s user gets one hashed code valid 10 minutes, one audit and one outbox row, and the email',
    async (status) => {
      const email = address(status);
      const { portalUserId } = await seedPortalUser({ tenantId: main.tenantId, email, status });
      const before = await writes(main);
      const since = Date.now();
      const res = await start(main, email);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { challengeId: string };
      expect(Object.keys(body)).toEqual(['challengeId']);

      const rows = await codeRows(main, portalUserId);
      expect(rows).toHaveLength(1);
      const [row] = rows as [CodeRow];
      expect(row.id).toBe(body.challengeId);
      expect(row.ttl).toBe(600);
      expect(row.attempts).toBe(0);
      expect(row.used_at).toBeNull();
      expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/);
      const code = await mailedCode(email, since, row);
      expect(code).toMatch(/^\d{6}$/);
      expect(row.code_hash).not.toContain(code);
      const [mail] = await readFakeInboxSince(email, since);
      expect(mail?.subject).toContain('Help desk');

      const audit = (await audits(main)).filter((a) => a.object_id === portalUserId);
      expect(audit).toEqual([
        {
          action: 'portal.signin.code',
          object_kind: 'portal_user',
          object_id: portalUserId,
          detail: { portalUserId },
          actor_user_id: null,
          actor_staff_id: null,
          request_id: expect.stringMatching(/^p-/),
        },
      ]);
      const events = (await outbox(main)).filter(
        (e) => (e.payload as { portalUserId?: string }).portalUserId === portalUserId,
      );
      expect(events).toEqual([{ topic: 'portal.signin.code_issued', payload: { portalUserId } }]);
      expect(JSON.stringify([audit, events])).not.toContain('@');
      expect(await writes(main)).toEqual({
        codes: before.codes + 1,
        audits: before.audits + 1,
        outbox: before.outbox + 1,
      });
      const [user] = await tsql<{ status: string }>(
        main,
        'select status from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid',
        [main.tenantId, portalUserId],
      );
      expect(user?.status).toBe(status);
    },
  );

  it('start: unknown and disabled addresses get no code, audit, outbox row or email', async () => {
    const unknown = address('unknown');
    const disabled = address('disabled');
    const { portalUserId } = await seedPortalUser({
      tenantId: main.tenantId,
      email: disabled,
      status: 'disabled',
    });
    const before = await writes(main);
    const since = Date.now();
    for (const email of [unknown, disabled]) {
      const res = await start(main, email);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { challengeId: string };
      expect(Object.keys(body)).toEqual(['challengeId']);
      expect(body.challengeId).toMatch(UUID);
    }
    expect(await codeRows(main, portalUserId)).toEqual([]);
    expect(await writes(main)).toEqual(before);
    expect(await readFakeInboxSince(unknown, since)).toEqual([]);
    expect(await readFakeInboxSince(disabled, since)).toEqual([]);
  });

  it('start: known, unknown, disabled and throttled answer alike, log nothing and none before the floor', async () => {
    const known = address('floor-known');
    const disabled = address('floor-disabled');
    const throttled = address('floor-throttled');
    await seedPortalUser({ tenantId: main.tenantId, email: known });
    await seedPortalUser({ tenantId: main.tenantId, email: disabled, status: 'disabled' });
    const { portalUserId: spent } = await seedPortalUser({
      tenantId: main.tenantId,
      email: throttled,
    });
    await insertCodes(main, spent, PORTAL_CODES_PER_HOUR);
    // Nothing a log reader could tell the four apart by (T20AS15).
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    const answers: { status: number; keys: string[]; id: string; headers: string[] }[] = [];
    for (const email of [known, address('floor-unknown'), disabled, throttled]) {
      waits.length = 0;
      const began = performance.now();
      const res = await start(main, email, floored);
      const elapsed = performance.now() - began;
      const body = (await res.json()) as { challengeId: string };
      answers.push({
        status: res.status,
        keys: Object.keys(body),
        id: body.challengeId,
        headers: [...res.headers.keys()].sort(),
      });
      // One wait, of what was left of the floor when the work was done.
      expect(waits).toHaveLength(1);
      const [wait] = waits as [number];
      expect(wait).toBeGreaterThan(0);
      expect(wait).toBeLessThanOrEqual(PORTAL_START_MIN_MS);
      expect(wait).toBeGreaterThanOrEqual(PORTAL_START_MIN_MS - elapsed);
    }
    for (const a of answers) {
      expect(a.status).toBe(200);
      expect(a.keys).toEqual(['challengeId']);
      expect(a.id).toMatch(UUID);
      expect(a.headers).toEqual(answers[0]?.headers);
    }
    expect(new Set(answers.map((a) => a.id)).size).toBe(4);
    for (const spy of logged) expect(spy).not.toHaveBeenCalled();
    expect(await codeRows(main, spent)).toHaveLength(PORTAL_CODES_PER_HOUR);
  });

  it("start: createPortalApp's default floor of 800 ms holds on the real clock", async () => {
    const real = createPortalApp({ usage: async () => {} });
    const began = performance.now();
    const res = await real.fetch(
      new Request(`https://${hostOf(main)}${START}`, {
        method: 'POST',
        headers: { origin: `https://${hostOf(main)}`, 'content-type': 'application/json' },
        body: JSON.stringify({ email: address('real-clock') }),
      }),
    );
    const elapsed = performance.now() - began;
    expect(res.status).toBe(200);
    expect(elapsed).toBeGreaterThanOrEqual(PORTAL_START_MIN_MS);
  });

  it('start: the address is trimmed and lower-cased', async () => {
    const { portalUserId } = await seedPortalUser({
      tenantId: main.tenantId,
      email: 'bob@example.test',
    });
    const since = Date.now();
    const res = await start(main, '  Bob@Example.TEST ');
    expect(res.status).toBe(200);
    const { challengeId } = (await res.json()) as { challengeId: string };
    const rows = await codeRows(main, portalUserId);
    expect(rows.map((r) => r.id)).toEqual([challengeId]);
    expect(await mailedCode('bob@example.test', since, rows[0] as CodeRow)).toMatch(/^\d{6}$/);
  });

  it('start: the sixth code of a user in an hour is refused, with the same answer', async () => {
    const email = address('sixth');
    const { portalUserId } = await seedPortalUser({ tenantId: main.tenantId, email });
    for (let i = 0; i < PORTAL_CODES_PER_HOUR; i += 1) {
      expect((await start(main, email)).status).toBe(200);
    }
    expect(await codeRows(main, portalUserId)).toHaveLength(5);
    const before = await writes(main);
    const since = Date.now();
    const res = await start(main, email);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { challengeId: string };
    expect(Object.keys(body)).toEqual(['challengeId']);
    expect(body.challengeId).toMatch(UUID);
    expect(await codeRows(main, portalUserId)).toHaveLength(5);
    expect(await writes(main)).toEqual(before);
    expect(await readFakeInboxSince(email, since)).toEqual([]);
  });

  it("start: the tenant's 201st code in an hour is refused", async () => {
    await insertCodes(full, filler, PORTAL_TENANT_CODES_PER_HOUR);
    const email = address('tenant-limit');
    const { portalUserId } = await seedPortalUser({ tenantId: full.tenantId, email });
    const before = await writes(full);
    expect(before.codes).toBe(200);
    const since = Date.now();
    const res = await start(full, email);
    expect(res.status).toBe(200);
    expect(Object.keys((await res.json()) as object)).toEqual(['challengeId']);
    expect(await codeRows(full, portalUserId)).toEqual([]);
    expect(await writes(full)).toEqual(before);
    expect(await readFakeInboxSince(email, since)).toEqual([]);
  });

  it('start: two concurrent starts of a user at four codes issue one more at most', async () => {
    const email = address('concurrent');
    const { portalUserId } = await seedPortalUser({ tenantId: main.tenantId, email });
    await insertCodes(main, portalUserId, PORTAL_CODES_PER_HOUR - 1);
    const since = Date.now();
    const answers = await Promise.all([start(main, email), start(main, email)]);
    expect(answers.map((r) => r.status)).toEqual([200, 200]);
    expect(await codeRows(main, portalUserId)).toHaveLength(PORTAL_CODES_PER_HOUR);
    expect(await readFakeInboxSince(email, since)).toHaveLength(1);
    const audit = (await audits(main)).filter((a) => a.object_id === portalUserId);
    expect(audit).toHaveLength(1);
  });

  it('start: concurrent starts of two users at 199 tenant codes issue one at most', async () => {
    const { portalUserId: seeded } = await seedPortalUser({
      tenantId: race.tenantId,
      email: address('race-filler'),
    });
    await insertCodes(race, seeded, PORTAL_TENANT_CODES_PER_HOUR - 1);
    const a = address('race-a');
    const b = address('race-b');
    await seedPortalUser({ tenantId: race.tenantId, email: a });
    await seedPortalUser({ tenantId: race.tenantId, email: b });
    const since = Date.now();
    const answers = await Promise.all([start(race, a), start(race, b)]);
    expect(answers.map((r) => r.status)).toEqual([200, 200]);
    expect(await tenantCodeCount(race)).toBe(PORTAL_TENANT_CODES_PER_HOUR);
    const mails = [
      ...(await readFakeInboxSince(a, since)),
      ...(await readFakeInboxSince(b, since)),
    ];
    expect(mails).toHaveLength(1);
    expect((await audits(race)).length).toBe(1);
  });

  it("start: a portal switched off while the app's cache says on issues nothing", async () => {
    const email = address('switched');
    const { portalUserId } = await seedPortalUser({ tenantId: switched.tenantId, email });
    // The app reads (and caches) the settings row: the portal is on.
    expect((await app.as(null, hostOf(switched)).get('/api/portal/bootstrap')).status).toBe(200);
    // Another process switches it off; this process's cache is not dropped.
    await tsql(
      switched,
      `update tenant.portal_settings set enabled = false where tenant_id = $1::uuid`,
      [switched.tenantId],
    );
    const before = await writes(switched);
    const since = Date.now();
    const res = await start(switched, email);
    expect(res.status).toBe(200);
    expect(Object.keys((await res.json()) as object)).toEqual(['challengeId']);
    expect(await codeRows(switched, portalUserId)).toEqual([]);
    expect(await writes(switched)).toEqual(before);
    expect(await readFakeInboxSince(email, since)).toEqual([]);
  });

  it("start: a user's codes older than 24 hours are deleted at the next issue", async () => {
    const email = address('old');
    const { portalUserId } = await seedPortalUser({ tenantId: main.tenantId, email });
    const [old] = await insertCodes(main, portalUserId, 1, 25 * 60);
    const [recent] = await insertCodes(main, portalUserId, 1, 23 * 60);
    const other = address('old-other');
    const { portalUserId: otherId } = await seedPortalUser({
      tenantId: main.tenantId,
      email: other,
    });
    const [othersOld] = await insertCodes(main, otherId, 1, 25 * 60);
    const res = await start(main, email);
    const { challengeId } = (await res.json()) as { challengeId: string };
    const ids = (await codeRows(main, portalUserId)).map((r) => r.id);
    expect(ids).not.toContain(old);
    expect(ids.sort()).toEqual([recent, challengeId].sort());
    expect((await codeRows(main, otherId)).map((r) => r.id)).toEqual([othersOld]);
  });

  it('start: malformed bodies answer 400 at once and write nothing', async () => {
    const before = await writes(main);
    waits.length = 0;
    const bodies = [
      'not json',
      '',
      'null',
      '[]',
      '"a@example.test"',
      '{}',
      JSON.stringify({ email: 5 }),
      JSON.stringify({ email: null }),
      JSON.stringify({ email: `${'a'.repeat(242)}@example.test` }),
    ];
    for (const body of bodies) {
      const res = await raw(main, body, floored);
      expect(res.status, body).toBe(400);
      expect(await res.json()).toEqual({ code: 'BAD_REQUEST' });
    }
    expect(waits).toEqual([]);
    expect(await writes(main)).toEqual(before);
  });

  it('start: a portal that is off answers 404', async () => {
    const res = await start(off, address('off'));
    expect(res.status).toBe(404);
  });

  it('start: a shut workspace answers 402', async () => {
    const res = await start(shut, address('shut'));
    expect(res.status).toBe(402);
    expect(((await res.json()) as { json: { code: string } }).json.code).toBe('TENANT_LOCKED');
  });

  it('start: a failed send is logged without the address or the code and changes nothing in the answer', async () => {
    const email = address('send-fails');
    const { portalUserId } = await seedPortalUser({ tenantId: main.tenantId, email });
    const logged: string[] = [];
    vi.spyOn(console, 'error').mockImplementation(
      (line: unknown) => void logged.push(String(line)),
    );
    let sent: { to: string; code: string; portalName: string } | undefined;
    const result = await startSignIn({
      tenant: {
        id: main.tenantId,
        name: 'Main',
        subdomain: main.subdomain,
        host: hostOf(main),
        databaseId: main.databaseId,
        region: 'eu',
        branding: {},
      },
      db: getTenantDb(main.tenantId),
      requestId: 'p-send-fails',
      email,
      network: null,
      minMs: 0,
      sleep: async () => {},
      send: async (input) => {
        sent = input;
        throw new Error(`provider refused ${input.to} for ${input.code}`);
      },
    });
    const rows = await codeRows(main, portalUserId);
    expect(rows.map((r) => r.id)).toEqual([result.challengeId]);
    expect(sent?.to).toBe(email);
    expect(sent?.portalName).toBe('Help desk');
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain('portal: sign-in code not sent');
    expect(logged[0]).not.toContain(email);
    expect(logged[0]).not.toContain(sent?.code);
  });
});

// ---------- the verify (T20AS09, design 2.5 rule 4, 2.7) ----------

const VERIFY = '/api/portal/signin/verify';
/** The code every planted row expects. */
const RIGHT = '246810';
const WRONG = '135790';

/** A code row of a user planted as the migrator; its hash expects `RIGHT`. */
async function plant(
  t: TestTenant,
  portalUserId: string,
  opts: { attempts?: number; used?: boolean; expired?: boolean } = {},
): Promise<string> {
  const id = newId();
  await tsql(
    t,
    `insert into tenant.portal_codes
       (tenant_id, id, portal_user_id, code_hash, expires_at, attempts, used_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4,
             now() + case when $5::boolean then interval '-1 minute' else interval '10 minutes' end,
             $6::int, case when $7::boolean then now() end)`,
    [
      t.tenantId,
      id,
      portalUserId,
      createHash('sha256').update(`${id}:${RIGHT}`).digest('hex'),
      opts.expired === true,
      opts.attempts ?? 0,
      opts.used === true,
    ],
  );
  return id;
}

const verify = (t: TestTenant, body: unknown, host = hostOf(t)) =>
  app.as(null, host).post(VERIFY, body);

const attemptsOf = async (t: TestTenant, id: string): Promise<number> =>
  (
    await tsql<{ attempts: number }>(
      t,
      'select attempts from tenant.portal_codes where tenant_id = $1::uuid and id = $2::uuid',
      [t.tenantId, id],
    )
  )[0]?.attempts ?? -1;

const sessionsOf = (t: TestTenant, portalUserId?: string) =>
  tsql<{ id: string; portal_user_id: string }>(
    t,
    `select id, portal_user_id::text from tenant.portal_sessions
      where tenant_id = $1::uuid and ($2::uuid is null or portal_user_id = $2::uuid)`,
    [t.tenantId, portalUserId ?? null],
  );

type UserRow = {
  status: string;
  activated_at: Date | null;
  last_signin_at: Date | null;
  version: number;
};
const userOf = async (t: TestTenant, id: string): Promise<UserRow | undefined> =>
  (
    await tsql<UserRow>(
      t,
      `select status, activated_at, last_signin_at, version from tenant.portal_users
        where tenant_id = $1::uuid and id = $2::uuid`,
      [t.tenantId, id],
    )
  )[0];

const auditsOf = async (t: TestTenant, portalUserId: string) =>
  (await audits(t)).filter((a) => a.object_id === portalUserId);
const outboxOf = async (t: TestTenant, portalUserId: string) =>
  (await outbox(t)).filter(
    (e) => (e.payload as { portalUserId?: string }).portalUserId === portalUserId,
  );
const counts = async (t: TestTenant) => ({
  audits: (await audits(t)).length,
  outbox: (await outbox(t)).length,
});

async function expectCodeInvalid(res: Response): Promise<void> {
  expect(res.status).toBe(400);
  expect(res.headers.getSetCookie()).toEqual([]);
  const body = (await res.json()) as { code: string; message: string };
  expect(Object.keys(body).sort()).toEqual(['code', 'message']);
  expect(body.code).toBe('CODE_INVALID');
  expect(body.message.length).toBeGreaterThan(0);
}

/** The code a real start mailed to `email`, with its challenge. */
async function startFor(t: TestTenant, email: string): Promise<{ id: string; code: string }> {
  const since = Date.now();
  const res = await start(t, email);
  const { challengeId } = (await res.json()) as { challengeId: string };
  const code = (await readFakeInboxSince(email, since)).at(-1)?.subject.match(CODE)?.[1];
  if (!code) throw new Error('no code mailed');
  return { id: challengeId, code };
}

/**
 * Runs `verifying` while a migrator transaction of `t` holds `lock`; once the verify waits for that
 * transaction, the transaction runs `then` and commits. The answer of the verify.
 */
async function whileVerifyWaits(
  t: TestTenant,
  lock: [string, unknown[]],
  then: [string, unknown[]][],
  verifying: () => Promise<Response>,
): Promise<Response> {
  return withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    let pending: Promise<Response> | undefined;
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      await c.query(lock[0], lock[1]);
      pending = verifying();
      pending.catch(() => {});
      await waitForBlocked(t, me?.pid ?? -1);
      for (const [text, params] of then) await c.query(text, params);
      await c.query('commit');
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
    return pending;
  });
}

/** Resolves once a backend waits for a lock that the backend `pid` holds. */
async function waitForBlocked(t: TestTenant, pid: number): Promise<void> {
  await withConn('migrator', t.target, async (c) => {
    for (let i = 0; i < 300; i += 1) {
      const [row] = await c.query<{ n: number }>(
        'select count(*)::int as n from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
        [pid],
      );
      if ((row?.n ?? 0) > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('the verify never waited for the transaction');
  });
}

describe('signin verify', () => {
  let other: TestTenant;
  let vOff: TestTenant;
  /** A portal switched off by a transaction that a verify waits for. */
  let vLocked: TestTenant;
  beforeAll(async () => {
    [other, vOff, vLocked] = await Promise.all([tenant(), tenant(), tenant()]);
    await Promise.all(
      [other, vOff, vLocked].map((t) =>
        seedPortalUser({ tenantId: t.tenantId, email: address('seed') }),
      ),
    );
  });

  it('verify: the right code answers 200 with the cookie, uses the code and makes the user active once', async () => {
    const { portalUserId } = await seedPortalUser({
      tenantId: main.tenantId,
      email: address('right'),
    });
    const id = await plant(main, portalUserId);
    const res = await verify(main, { challengeId: id, code: RIGHT });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.getSetCookie()).toHaveLength(1);
    expect(res.headers.getSetCookie()[0]).toMatch(/^__Host-erp_portal=[A-Za-z0-9_-]{43};/);

    const [code] = await tsql<{ attempts: number; used_at: Date | null }>(
      main,
      'select attempts, used_at from tenant.portal_codes where tenant_id = $1::uuid and id = $2::uuid',
      [main.tenantId, id],
    );
    expect(code?.attempts).toBe(1);
    expect(code?.used_at).not.toBeNull();
    expect(await sessionsOf(main, portalUserId)).toHaveLength(1);
    const first = await userOf(main, portalUserId);
    expect(first?.status).toBe('active');
    expect(first?.activated_at).not.toBeNull();
    expect(first?.last_signin_at).not.toBeNull();
    expect(first?.version).toBe(2);
    expect(await auditsOf(main, portalUserId)).toEqual([
      {
        action: 'portal.signin.verify',
        object_kind: 'portal_user',
        object_id: portalUserId,
        detail: { portalUserId, ok: true },
        actor_user_id: null,
        actor_staff_id: null,
        request_id: expect.stringMatching(/^p-/),
      },
    ]);
    expect(await outboxOf(main, portalUserId)).toEqual([
      { topic: 'portal.signin.verified', payload: { portalUserId } },
    ]);

    // A second sign-in keeps `activated_at` and moves `last_signin_at`.
    const again = await plant(main, portalUserId);
    expect((await verify(main, { challengeId: again, code: RIGHT, remember: false })).status).toBe(
      200,
    );
    const second = await userOf(main, portalUserId);
    expect(second?.activated_at).toEqual(first?.activated_at);
    expect(second?.last_signin_at?.getTime() ?? 0).toBeGreaterThanOrEqual(
      first?.last_signin_at?.getTime() ?? Number.POSITIVE_INFINITY,
    );
    expect(second?.version).toBe(3);
    expect(await sessionsOf(main, portalUserId)).toHaveLength(2);
  });

  it('verify: five wrong codes then the right one: refused, attempts 5, no session', async () => {
    const { portalUserId } = await seedPortalUser({
      tenantId: main.tenantId,
      email: address('five'),
    });
    const id = await plant(main, portalUserId);
    for (let i = 0; i < PORTAL_CODE_TRIES; i += 1) {
      await expectCodeInvalid(await verify(main, { challengeId: id, code: WRONG }));
    }
    expect(await attemptsOf(main, id)).toBe(5);
    await expectCodeInvalid(await verify(main, { challengeId: id, code: RIGHT }));
    expect(await attemptsOf(main, id)).toBe(5);
    expect(await sessionsOf(main, portalUserId)).toEqual([]);
    expect((await userOf(main, portalUserId))?.status).toBe('invited');
    const audit = await auditsOf(main, portalUserId);
    expect(audit.map((a) => a.detail)).toEqual(
      Array.from({ length: 5 }, () => ({ portalUserId, ok: false })),
    );
    expect(await outboxOf(main, portalUserId)).toHaveLength(5);
  });

  it("verify: a wrong code's attempt is committed, with its audit and outbox row", async () => {
    const { portalUserId } = await seedPortalUser({
      tenantId: main.tenantId,
      email: address('wrong'),
    });
    const id = await plant(main, portalUserId);
    const before = await counts(main);
    await expectCodeInvalid(await verify(main, { challengeId: id, code: WRONG }));
    expect(await attemptsOf(main, id)).toBe(1);
    expect(await counts(main)).toEqual({ audits: before.audits + 1, outbox: before.outbox + 1 });
    expect((await auditsOf(main, portalUserId)).map((a) => [a.action, a.detail])).toEqual([
      ['portal.signin.verify', { portalUserId, ok: false }],
    ]);
    expect(await outboxOf(main, portalUserId)).toEqual([
      { topic: 'portal.signin.verified', payload: { portalUserId } },
    ]);
    expect(await sessionsOf(main, portalUserId)).toEqual([]);
    // The code still works.
    expect((await verify(main, { challengeId: id, code: RIGHT })).status).toBe(200);
  });

  it('verify: after five attempts, and for a used and an expired code, a further verify writes nothing', async () => {
    const { portalUserId } = await seedPortalUser({
      tenantId: main.tenantId,
      email: address('spent'),
    });
    const spent = await plant(main, portalUserId, { attempts: 5 });
    const used = await plant(main, portalUserId, { used: true });
    const expired = await plant(main, portalUserId, { expired: true });
    const before = await counts(main);
    for (const id of [spent, used, expired]) {
      await expectCodeInvalid(await verify(main, { challengeId: id, code: RIGHT }));
      await expectCodeInvalid(await verify(main, { challengeId: id, code: WRONG }));
    }
    expect(await counts(main)).toEqual(before);
    expect(await attemptsOf(main, spent)).toBe(5);
    expect(await attemptsOf(main, used)).toBe(0);
    expect(await attemptsOf(main, expired)).toBe(0);
    expect(await sessionsOf(main, portalUserId)).toEqual([]);
  });

  it('verify: two concurrent verifies of one right code: one 200 and one session row', async () => {
    const { portalUserId } = await seedPortalUser({
      tenantId: main.tenantId,
      email: address('twice'),
    });
    const id = await plant(main, portalUserId);
    const answers = await Promise.all([
      verify(main, { challengeId: id, code: RIGHT }),
      verify(main, { challengeId: id, code: RIGHT }),
    ]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(await sessionsOf(main, portalUserId)).toHaveLength(1);
    expect(await attemptsOf(main, id)).toBe(1);
    expect((await auditsOf(main, portalUserId)).map((a) => a.detail)).toEqual([
      { portalUserId, ok: true },
    ]);
  });

  it("verify: a challenge of tenant B on A's portal host is refused, no session in either", async () => {
    const { portalUserId } = await seedPortalUser({
      tenantId: other.tenantId,
      email: address('tenant-b'),
    });
    const id = await plant(other, portalUserId);
    const before = { main: await counts(main), other: await counts(other) };
    const mainSessions = (await sessionsOf(main)).length;
    await expectCodeInvalid(await verify(main, { challengeId: id, code: RIGHT }));
    expect(await attemptsOf(other, id)).toBe(0);
    expect(await sessionsOf(other)).toEqual([]);
    expect((await sessionsOf(main)).length).toBe(mainSessions);
    expect({ main: await counts(main), other: await counts(other) }).toEqual(before);
  });

  it('verify: the challenge of user X never signs in Y', async () => {
    const x = await seedPortalUser({ tenantId: main.tenantId, email: address('x') });
    const y = await seedPortalUser({ tenantId: main.tenantId, email: address('y') });
    const id = await plant(main, x.portalUserId);
    expect((await verify(main, { challengeId: id, code: RIGHT })).status).toBe(200);
    expect((await sessionsOf(main, x.portalUserId)).length).toBe(1);
    expect(await sessionsOf(main, y.portalUserId)).toEqual([]);
    expect((await userOf(main, y.portalUserId))?.status).toBe('invited');
    expect(await auditsOf(main, y.portalUserId)).toEqual([]);
  });

  it('verify: a user disabled between start and verify is refused', async () => {
    const email = address('disabled-later');
    const { portalUserId } = await seedPortalUser({ tenantId: main.tenantId, email });
    const { id, code } = await startFor(main, email);
    await tsql(
      main,
      `update tenant.portal_users set status = 'disabled' where tenant_id = $1::uuid and id = $2::uuid`,
      [main.tenantId, portalUserId],
    );
    await expectCodeInvalid(await verify(main, { challengeId: id, code }));
    expect(await sessionsOf(main, portalUserId)).toEqual([]);
    expect((await userOf(main, portalUserId))?.status).toBe('disabled');
    expect(await attemptsOf(main, id)).toBe(1);
  });

  it("verify: a portal switched off by SQL while the app's cache says on: refused, no session", async () => {
    const email = address('switched-verify');
    const { portalUserId } = await seedPortalUser({ tenantId: vOff.tenantId, email });
    const { id, code } = await startFor(vOff, email);
    await tsql(
      vOff,
      `update tenant.portal_settings set enabled = false where tenant_id = $1::uuid`,
      [vOff.tenantId],
    );
    await expectCodeInvalid(await verify(vOff, { challengeId: id, code }));
    expect(await sessionsOf(vOff)).toEqual([]);
    expect(await attemptsOf(vOff, id)).toBe(1);
    expect((await userOf(vOff, portalUserId))?.status).toBe('invited');
  });

  it('verify: malformed bodies and unknown challenges answer CODE_INVALID at once and write nothing', async () => {
    const { portalUserId } = await seedPortalUser({
      tenantId: main.tenantId,
      email: address('malformed'),
    });
    const id = await plant(main, portalUserId);
    const before = await counts(main);
    const bodies: unknown[] = [
      {},
      { challengeId: 'not-a-uuid', code: RIGHT },
      { challengeId: id, code: '24681' },
      { challengeId: id, code: '2468100' },
      { challengeId: id, code: 246810 },
      { challengeId: id, code: ' 246810' },
      { challengeId: id, code: RIGHT, remember: 'yes' },
      { challengeId: id, code: RIGHT, remember: null },
      { challengeId: newId(), code: RIGHT },
      [id, RIGHT],
      null,
    ];
    for (const body of bodies) await expectCodeInvalid(await verify(main, body));
    for (const text of ['not json', '']) {
      await expectCodeInvalid(
        await app.fetch(
          new Request(`https://${hostOf(main)}${VERIFY}`, {
            method: 'POST',
            headers: { origin: `https://${hostOf(main)}`, 'content-type': 'application/json' },
            body: text,
          }),
        ),
      );
    }
    expect(await attemptsOf(main, id)).toBe(0);
    expect(await counts(main)).toEqual(before);
    expect(await sessionsOf(main, portalUserId)).toEqual([]);
  });

  it('verify: an unknown challenge, a wrong code and the right code all wait out the floor; a non-object body does not', async () => {
    // The start answers an unknown address with a fresh id that has no code row: without the
    // floor, a verify of that id answered sooner than one of a real challenge (T20AS15).
    const res = await start(main, address('floor-verify-unknown'));
    const { challengeId: unknown } = (await res.json()) as { challengeId: string };
    const { portalUserId } = await seedPortalUser({
      tenantId: main.tenantId,
      email: address('floor-verify'),
    });
    const wrong = await plant(main, portalUserId);
    const right = await plant(main, portalUserId);
    const cases: [string, unknown, number][] = [
      ['unknown', { challengeId: unknown, code: RIGHT }, 400],
      ['wrong', { challengeId: wrong, code: WRONG }, 400],
      ['malformed', { challengeId: 'x', code: RIGHT }, 400],
      ['right', { challengeId: right, code: RIGHT }, 200],
    ];
    for (const [what, body, status] of cases) {
      waits.length = 0;
      const began = performance.now();
      const answer = await floored.as(null, hostOf(main)).post(VERIFY, body);
      const elapsed = performance.now() - began;
      expect([what, answer.status]).toEqual([what, status]);
      expect([what, waits.length]).toEqual([what, 1]);
      const [wait] = waits as [number];
      expect(wait).toBeGreaterThan(0);
      expect(wait).toBeLessThanOrEqual(PORTAL_START_MIN_MS);
      expect(wait).toBeGreaterThanOrEqual(PORTAL_START_MIN_MS - elapsed);
    }
    waits.length = 0;
    const raw = await floored.fetch(
      new Request(`https://${hostOf(main)}${VERIFY}`, {
        method: 'POST',
        headers: { origin: `https://${hostOf(main)}`, 'content-type': 'application/json' },
        body: '[1]',
      }),
    );
    await expectCodeInvalid(raw);
    expect(waits).toEqual([]);
  });

  it('verify: six concurrent wrong codes count five tries, one audit row each, no session', async () => {
    const { portalUserId } = await seedPortalUser({
      tenantId: main.tenantId,
      email: address('six-wrong'),
    });
    const id = await plant(main, portalUserId);
    const answers = await Promise.all(
      Array.from({ length: PORTAL_CODE_TRIES + 1 }, () =>
        verify(main, { challengeId: id, code: WRONG }),
      ),
    );
    for (const answer of answers) await expectCodeInvalid(answer);
    expect(await attemptsOf(main, id)).toBe(PORTAL_CODE_TRIES);
    expect((await auditsOf(main, portalUserId)).map((a) => a.detail)).toEqual(
      Array.from({ length: PORTAL_CODE_TRIES }, () => ({ portalUserId, ok: false })),
    );
    expect(await sessionsOf(main, portalUserId)).toEqual([]);
    await expectCodeInvalid(await verify(main, { challengeId: id, code: RIGHT }));
  });

  it('verify: a user disabled by a transaction the verify waits for: refused, no deadlock, nothing written', async () => {
    const email = address('disabled-racing');
    const { portalUserId } = await seedPortalUser({ tenantId: main.tenantId, email });
    const id = await plant(main, portalUserId);
    const user = [main.tenantId, portalUserId];
    // As `portalUsers.disable` does: the user's row, then their sessions and codes.
    const answer = await whileVerifyWaits(
      main,
      [
        'select 1 from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid for update',
        user,
      ],
      [
        [
          `update tenant.portal_users set status = 'disabled'
            where tenant_id = $1::uuid and id = $2::uuid`,
          user,
        ],
        [
          'delete from tenant.portal_sessions where tenant_id = $1::uuid and portal_user_id = $2::uuid',
          user,
        ],
        [
          'delete from tenant.portal_codes where tenant_id = $1::uuid and portal_user_id = $2::uuid',
          user,
        ],
      ],
      () => verify(main, { challengeId: id, code: RIGHT }),
    );
    await expectCodeInvalid(answer);
    expect(await sessionsOf(main, portalUserId)).toEqual([]);
    expect(await auditsOf(main, portalUserId)).toEqual([]);
    expect((await userOf(main, portalUserId))?.status).toBe('disabled');
  });

  it('verify: a portal switched off by a transaction the verify waits for: refused, no deadlock, nothing written', async () => {
    const email = address('off-racing');
    const { portalUserId } = await seedPortalUser({ tenantId: vLocked.tenantId, email });
    const id = await plant(vLocked, portalUserId);
    const tenantOnly = [vLocked.tenantId];
    // The app's cache says on: the gate lets the verify through, as in another process.
    expect((await verify(vLocked, { challengeId: newId(), code: RIGHT })).status).toBe(400);
    // As `portalSettings.set` with `enabled: false` does: the settings row, then every session
    // and code of the tenant.
    const answer = await whileVerifyWaits(
      vLocked,
      ['update tenant.portal_settings set enabled = false where tenant_id = $1::uuid', tenantOnly],
      [
        ['delete from tenant.portal_sessions where tenant_id = $1::uuid', tenantOnly],
        ['delete from tenant.portal_codes where tenant_id = $1::uuid', tenantOnly],
      ],
      () => verify(vLocked, { challengeId: id, code: RIGHT }),
    );
    await expectCodeInvalid(answer);
    expect(await sessionsOf(vLocked)).toEqual([]);
    expect(await auditsOf(vLocked, portalUserId)).toEqual([]);
    expect((await userOf(vLocked, portalUserId))?.status).toBe('invited');
  });

  it('verify: a portal that is off answers 404', async () => {
    expect((await verify(off, { challengeId: newId(), code: RIGHT })).status).toBe(404);
  });

  it('verify: no audit detail or outbox payload holds an address', async () => {
    const all = [main, other, vOff];
    for (const t of all) {
      expect(JSON.stringify(await audits(t))).not.toContain('@');
      expect(JSON.stringify(await outbox(t))).not.toContain('@');
    }
  });
});

// ---------- the attacks of T20CS03 (docs/THREAT_MODEL.md, "Portal fair use") ----------

describe('attacks on the sign-in throttles', () => {
  it('T20C attack 7: every spelling of one address shares its 5 codes, and no other spelling finds anybody', async () => {
    const t = await tenant();
    const tag = newId().slice(-8);
    // Letters with another spelling each: k (the Kelvin sign), i (dotted capital), e with an accent.
    const own = `kiki.andr\u00e9.${tag}@example.test`;
    const { portalUserId } = await seedPortalUser({ tenantId: t.tenantId, email: own });
    const neighbour = `kiki.andre.${tag}@example.test`;
    const { portalUserId: other } = await seedPortalUser({
      tenantId: t.tenantId,
      email: neighbour,
    });
    const since = Date.now();

    // While the count is still free: none of these is the address, so none gets or uses a code.
    const foreign = [
      own.normalize('NFD'),
      own.replace('kiki', '\uff4biki'),
      own.replace('@', '\uff20'),
      own.replace('kiki', 'k\u0130ki'),
      own.replace('kiki', 'k\u0131k\u0131'),
      own.replace('kiki', 'ki\u200bki'),
      own.replace('kiki', 'ki ki'),
      `\u200b${own}`,
      `<${own}>`,
      `${own},${neighbour}`,
      `${own}.`,
    ];
    for (const email of foreign) {
      expect((await start(t, email)).status, JSON.stringify(email)).toBe(200);
    }
    expect(await tenantCodeCount(t)).toBe(0);

    // Each of these is the address.
    const spellings = (email: string): string[] => [
      email.toUpperCase(),
      ` ${email} `,
      `\t${email}\r\n`,
      `\u00a0${email}\u3000`,
      `\ufeff${email}\u2028`,
      email.replace('kiki', '\u212ai\u212ai'),
      `\u2003${email.toUpperCase()}\n`,
      email,
    ];
    // One after another each finds the user, until five codes are out (two users, so that every
    // spelling is asked while its user still has some left).
    for (const [email, userId, asked] of [
      [own, portalUserId, spellings(own)],
      [neighbour, other, spellings(neighbour).reverse()],
    ] as const) {
      for (const [i, sent] of asked.entries()) {
        const res = await start(t, sent);
        expect(res.status).toBe(200);
        expect(Object.keys((await res.json()) as object)).toEqual(['challengeId']);
        const rows = await codeRows(t, userId);
        expect(rows.length, JSON.stringify(sent)).toBe(Math.min(i + 1, PORTAL_CODES_PER_HOUR));
      }
      // Every code went to the address as the row holds it.
      expect(await readFakeInboxSince(email, since)).toHaveLength(PORTAL_CODES_PER_HOUR);
    }
    // All at once they get no more.
    const third = `kiki.third.${tag}@example.test`;
    const { portalUserId: last } = await seedPortalUser({ tenantId: t.tenantId, email: third });
    await Promise.all(spellings(third).map((sent) => start(t, sent)));
    expect(await codeRows(t, last)).toHaveLength(PORTAL_CODES_PER_HOUR);
    expect(await tenantCodeCount(t)).toBe(3 * PORTAL_CODES_PER_HOUR);
  });

  it('T20C attack 8: an address the database cannot hold is nobody, answered like any unknown one', async () => {
    const email = address('unstorable');
    await seedPortalUser({ tenantId: main.tenantId, email });
    const before = await writes(main);
    const report = vi.fn();
    const strict = portalApp({
      startMinMs: 60_000,
      sleep: async (ms) => void waits.push(ms),
      reportError: report,
    });
    for (const sent of [`${email}\u0000`, `\u0000${email}`, `\ud800${email}`, '\u0000']) {
      waits.length = 0;
      const res = await start(main, sent, strict);
      expect(res.status, JSON.stringify(sent)).toBe(200);
      expect(Object.keys((await res.json()) as object)).toEqual(['challengeId']);
      expect(waits).toHaveLength(1);
    }
    expect(report).not.toHaveBeenCalled();
    expect(await writes(main)).toEqual(before);
  });

  it("T20C attack 9: the tenant's 200 codes an hour stay counted when the code rows are deleted", async () => {
    const t = await tenant();
    const email = address('deleted');
    const { portalUserId } = await seedPortalUser({ tenantId: t.tenantId, email });
    // What 199 codes of this hour leave once their users were disabled, removed or given another
    // address, and codes of an earlier hour, which no longer count.
    const issued = (minutes: number, n: number) =>
      tsql(
        t,
        `insert into tenant.outbox_v2 (tenant_id, id, topic, payload, created_at, processed_at)
         select $1::uuid, id, 'portal.signin.code_issued', $2::jsonb,
                now() - make_interval(mins => $3), now()
           from unnest($4::uuid[]) as id`,
        [
          t.tenantId,
          JSON.stringify({ portalUserId: newId() }),
          minutes,
          Array.from({ length: n }, () => newId()),
        ],
      );
    await issued(61, 5);
    await issued(5, PORTAL_TENANT_CODES_PER_HOUR - 1);
    expect((await start(t, email)).status).toBe(200);
    expect(await codeRows(t, portalUserId)).toHaveLength(1);
    const since = Date.now();
    expect((await start(t, email)).status).toBe(200);
    expect(await codeRows(t, portalUserId)).toHaveLength(1);
    expect(await readFakeInboxSince(email, since)).toEqual([]);
  });
});

describe('attacks on what a challenge id tells', () => {
  it('T20C attack 23: a challenge id is made before anything is known of the address, so its time tells nobody from a portal user', async () => {
    const t = await tenant();
    const known = address('id-known');
    const disabled = address('id-disabled');
    const spent = address('id-spent');
    await seedPortalUser({ tenantId: t.tenantId, email: known });
    await seedPortalUser({ tenantId: t.tenantId, email: disabled, status: 'disabled' });
    const { portalUserId } = await seedPortalUser({ tenantId: t.tenantId, email: spent });
    await insertCodes(t, portalUserId, PORTAL_CODES_PER_HOUR);
    const cases = [known, address('id-unknown'), disabled, spent];

    // Ids are in the order they were made, and hold their time: one made after the floor tells it
    // to a visitor, who reads the start of the request in the `x-request-id` of the same answer.
    const floor: string[] = [];
    const on = portalApp({ startMinMs: 60_000, sleep: async () => void floor.push(newId()) });
    for (const email of [...cases, `${known}\u0000`]) {
      floor.length = 0;
      const res = await start(t, email, on);
      expect(res.status, email).toBe(200);
      const { challengeId } = (await res.json()) as { challengeId: string };
      const requestId = (res.headers.get('x-request-id') as string).slice('p-'.length);
      expect([requestId, challengeId, ...floor].sort(), email).toEqual([
        requestId,
        challengeId,
        ...floor,
      ]);
      expect(floor, email).toHaveLength(1);
    }

    // Made before the first read as well, so not even the time of the work of a known one is told.
    // The start is one write transaction for every address, and reads nothing outside it; the
    // tenant's hosting lock, held here as a move holds it, stops it before its first read.
    const db = getTenantDb(t.tenantId);
    // That write takes the tenant from the handle as it opens: once for one transaction.
    const opened: string[] = [];
    Object.defineProperty(db, 'tenantId', {
      get: () => {
        opened.push(newId());
        return t.tenantId;
      },
    });
    const read = vi.spyOn(db, 'read');
    for (const email of cases) {
      opened.length = 0;
      let starting: ReturnType<typeof startSignIn> | undefined;
      let beforeReads = '';
      await withConn('migrator', t.target, async (c) => {
        await c.query('begin');
        try {
          await c.query(
            `select pg_advisory_xact_lock(hashtextextended('erp:hosting:' || $1::uuid::text, 0))`,
            [t.tenantId],
          );
          starting = startSignIn({
            tenant: {
              id: t.tenantId,
              name: 'Ids',
              subdomain: t.subdomain,
              host: hostOf(t),
              databaseId: t.databaseId,
              region: 'eu',
              branding: {},
            },
            db,
            requestId: 'p-challenge-ids',
            email,
            network: null,
            minMs: 0,
            sleep: async () => {},
            send: async () => {},
          });
          // Still waiting for the lock, so nothing of the tenant was read for this address yet.
          await vi.waitFor(
            async () => {
              const [row] = await c.query<{ n: number }>(
                `select count(*)::int as n from pg_locks
                  where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))
                    -- not an index built concurrently by another file: it waits for all
                    and locktype <> 'virtualxid'`,
              );
              expect(row?.n, email).toBe(1);
            },
            { timeout: 3000, interval: 10 },
          );
          beforeReads = newId();
        } finally {
          await c.query('rollback');
        }
      });
      const { challengeId } = (await starting) as { challengeId: string };
      expect(challengeId < beforeReads, email).toBe(true);
      // One write transaction for every address, and the id older than its opening.
      expect(opened, email).toHaveLength(1);
      expect(challengeId < (opened[0] as string), email).toBe(true);
    }
    expect(read).not.toHaveBeenCalled();
    // The known address really got its codes, under the ids answered.
    expect(await tenantCodeCount(t)).toBe(PORTAL_CODES_PER_HOUR + 2);
  });
});

describe('attacks on what a busy tenant answers', () => {
  /** What a visitor sees of an answer. */
  const seen = async (res: Response) => ({
    status: res.status,
    headers: [...res.headers.keys()].sort(),
    keys: Object.keys((await res.json()) as object),
  });

  /** The answers of `whileBusy`; `refused` is the index of the request of the pair that was. */
  interface Busy {
    refused: 0 | 1;
    answer: Response;
    unknown: Response;
    /** The other request of the pair, once the row was free. */
    admitted: Response;
  }

  /**
   * A tenant with one database place, and requests sent at once while another transaction holds its
   * settings row: the unknown one is done with the place at once, then one of the `pair`, which have
   * something to write, takes the place and waits for the row, and the other finds the tenant busy.
   */
  async function whileBusy(
    t: TestTenant,
    on: ReturnType<typeof portalApp>,
    send: () => { unknown: Promise<Response>; pair: [Promise<Response>, Promise<Response>] },
  ): Promise<Busy> {
    await setLimits(t.tenantId, { 'limits.enforce': 1, 'db.concurrent': 1 });
    expect((await on.as(null, hostOf(t)).get('/api/portal/bootstrap')).status).toBe(200);
    setTenantWorkWaitMs(400);
    return withConn('migrator', t.target, async (c) => {
      let sent: ReturnType<typeof send>;
      let first: { refused: 0 | 1; answer: Response };
      let unknown: Response;
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
        await c.query(
          'select 1 from tenant.portal_settings where tenant_id = $1::uuid for update',
          [t.tenantId],
        );
        sent = send();
        const [zero, one] = sent.pair;
        first = await Promise.race([
          zero.then((answer) => ({ refused: 0 as const, answer })),
          one.then((answer) => ({ refused: 1 as const, answer })),
        ]);
        unknown = await sent.unknown;
      } finally {
        await c.query('rollback');
      }
      const admitted = await sent.pair[first.refused === 0 ? 1 : 0];
      return { ...first, unknown, admitted };
    });
  }

  it('with every database place taken, each start answers 200 and each verify CODE_INVALID after the floor, whoever is asked for, and nothing is written', async () => {
    const t = await tenant();
    const email = address('busy-all');
    const { portalUserId } = await seedPortalUser({ tenantId: t.tenantId, email });
    const challengeId = await plant(t, portalUserId);
    await setLimits(t.tenantId, { 'limits.enforce': 1, 'db.concurrent': 1 });
    const report = vi.fn();
    const on = portalApp({
      startMinMs: 60_000,
      sleep: async (ms) => void waits.push(ms),
      reportError: report,
    });
    const client = on.as(null, hostOf(t));
    expect((await client.get('/api/portal/bootstrap')).status).toBe(200);
    const before = await writes(t);
    setTenantWorkWaitMs(50);
    const held = await holdPlace(t.tenantId);
    waits.length = 0;
    const starts = [];
    for (const sent of [email, address('busy-nobody'), `${email}\u0000`]) {
      starts.push(await seen(await start(t, sent, on)));
    }
    const verifies = [];
    for (const id of [challengeId, newId()]) {
      const res = await client.post(VERIFY, { challengeId: id, code: RIGHT });
      verifies.push({ text: await res.clone().text(), ...(await seen(res)) });
    }
    await held.release();
    expect(starts.map((a) => a.status)).toEqual([200, 200, 200]);
    for (const a of starts) expect(a).toEqual(starts[0]);
    expect(verifies.map((a) => a.status)).toEqual([400, 400]);
    expect(verifies[1]).toEqual(verifies[0]);
    expect(waits).toHaveLength(5);
    expect(report).not.toHaveBeenCalled();
    expect(await writes(t)).toEqual(before);
    expect(await attemptsOf(t, challengeId)).toBe(0);
  });

  it('T20C attack 10: a start refused by the database cap after it found its user answers as for an unknown address', async () => {
    const t = await tenant();
    const emails = [address('busy'), address('busy')] as const;
    const ids: string[] = [];
    for (const email of emails) {
      ids.push((await seedPortalUser({ tenantId: t.tenantId, email })).portalUserId);
    }
    const on = portalApp({
      startMinMs: 60_000,
      sleep: async (ms) => void waits.push(ms),
    });
    waits.length = 0;
    const { refused, answer, unknown, admitted } = await whileBusy(t, on, () => ({
      unknown: start(t, address('busy-unknown'), on),
      pair: [start(t, emails[0], on), start(t, emails[1], on)],
    }));
    const nobody = await seen(unknown);
    expect(nobody.status).toBe(200);
    expect(await seen(answer)).toEqual(nobody);
    // All waited for the floor; the refused one wrote nothing, the other its code.
    expect(waits).toHaveLength(3);
    expect(admitted.status).toBe(200);
    expect(await codeRows(t, ids[refused] as string)).toEqual([]);
    expect(await codeRows(t, ids[1 - refused] as string)).toHaveLength(1);
  });

  it('T20C attack 11: a verify refused by the database cap after it found its challenge answers as for an invented one, and its code still works', async () => {
    const t = await tenant();
    const challenges: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const { portalUserId } = await seedPortalUser({
        tenantId: t.tenantId,
        email: address('busy'),
      });
      challenges.push(await plant(t, portalUserId));
    }
    const on = portalApp();
    const verifyOn = (challengeId: string | undefined) =>
      on.as(null, hostOf(t)).post(VERIFY, { challengeId, code: RIGHT });
    const { refused, answer, unknown, admitted } = await whileBusy(t, on, () => ({
      unknown: verifyOn(newId()),
      pair: [verifyOn(challenges[0]), verifyOn(challenges[1])],
    }));
    const text = await answer.clone().text();
    expect(await unknown.clone().text()).toBe(text);
    const invented = await seen(unknown);
    expect(invented.status).toBe(400);
    expect(await seen(answer)).toEqual(invented);
    expect(admitted.status).toBe(200);
    // The refused try was not counted: the same code signs its user in afterwards.
    expect(await attemptsOf(t, challenges[refused] as string)).toBe(0);
    setTenantWorkWaitMs(null);
    expect((await verifyOn(challenges[refused])).status).toBe(200);
  });

  it('T20C attacks 10 and 11: the cap refuses every sender alike, one nobody knows included: one answer per route, after the wait and the floor', async () => {
    const t = await tenant();
    const seed = async (tag: string, status?: 'disabled') => {
      const email = address(tag);
      const { portalUserId } = await seedPortalUser({
        tenantId: t.tenantId,
        email,
        ...(status ? { status } : {}),
      });
      return { email, portalUserId };
    };
    const known = await seed('cap-known');
    const disabled = await seed('cap-disabled', 'disabled');
    const throttled = await seed('cap-throttled');
    await insertCodes(t, throttled.portalUserId, PORTAL_CODES_PER_HOUR);
    const challenge = await plant(t, (await seed('cap-challenge')).portalUserId);

    const { store, hits } = stillBuckets();
    const report = vi.fn();
    const on = portalApp({
      reportError: report,
      startMinMs: PORTAL_START_MIN_MS,
      sleep: async (ms) => void waits.push(ms),
      rateStore: store,
    });
    await setLimits(t.tenantId, { 'limits.enforce': 1, 'db.concurrent': 1 });
    // The gate reads the limits and the settings, which the app then keeps.
    expect((await on.as(null, hostOf(t)).get('/api/portal/bootstrap')).status).toBe(200);
    const PLACE_WAIT_MS = 100;
    setTenantWorkWaitMs(PLACE_WAIT_MS);

    /** Everything a client sees but its request id; the fresh id of a start as `<id>`. */
    const answerOf = async (res: Response) => {
      const headers = [...res.headers.entries()].filter(([name]) => name !== 'x-request-id');
      const body = (await res.json()) as Record<string, unknown>;
      if (UUID.test(String(body.challengeId))) body.challengeId = '<id>';
      return { status: res.status, headers: headers.sort(), body };
    };
    const state = async () => ({
      ...(await writes(t)),
      tries: await attemptsOf(t, challenge),
      sessions: (await sessionsOf(t)).length,
    });
    const routes: [string, { status: number; body: unknown }, [string, unknown][]][] = [
      [
        START,
        { status: 200, body: { challengeId: '<id>' } },
        [
          ['unknown address', { email: address('cap-unknown') }],
          ['known address', { email: known.email }],
          ['disabled address', { email: disabled.email }],
          ['address over its limit', { email: throttled.email }],
          ['address the database cannot hold', { email: `nul\u0000${known.email}` }],
        ],
      ],
      [
        VERIFY,
        { status: 400, body: { code: 'CODE_INVALID', message: expect.any(String) } },
        [
          ['invented challenge', { challengeId: newId(), code: RIGHT }],
          ['real challenge, right code', { challengeId: challenge, code: RIGHT }],
          ['real challenge, wrong code', { challengeId: challenge, code: WRONG }],
        ],
      ],
    ];
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const before = await state();
    const since = Date.now();
    const place = await holdPlace(t.tenantId);
    try {
      for (const [path, expected, senders] of routes) {
        const answers: [string, unknown][] = [];
        for (const [what, body] of senders) {
          waits.length = 0;
          hits.length = 0;
          const began = performance.now();
          const res = await on.as(null, hostOf(t)).post(path, body);
          const elapsed = performance.now() - began;
          answers.push([what, await answerOf(res)]);
          expect([what, waits.length, hits]).toEqual([what, 1, [rateKey(t.tenantId)]]);
          // It waited for a place, which nobody gave back, and then for what was left of the floor.
          const [wait] = waits as [number];
          expect(wait, what).toBeLessThan(PORTAL_START_MIN_MS - PLACE_WAIT_MS / 2);
          expect(wait, what).toBeGreaterThanOrEqual(PORTAL_START_MIN_MS - elapsed);
        }
        const [, first] = answers[0] as [string, unknown];
        expect(first).toMatchObject(expected);
        expect(answers).toEqual(answers.map(([what]) => [what, first]));
      }
    } finally {
      await place.release();
    }
    expect(report).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(await state()).toEqual(before);
    expect(await readFakeInboxSince(known.email, since)).toEqual([]);
    // The refused tries were not counted, the right code among them: it still signs its user in.
    const later = await on
      .as(null, hostOf(t))
      .post(VERIFY, { challengeId: challenge, code: RIGHT });
    expect(later.status).toBe(200);
  });
});
