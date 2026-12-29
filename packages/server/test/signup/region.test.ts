// Signing up in a region (docs/design/part-31.md 2.16 and 4.4, Q31.45): `signup.regions` names the
// regions this deployment can offer, `signup.start` refuses any other before a signup exists and
// stores the chosen one before a code or a Checkout does. The file has a database of its own
// (`regionScratch`), so `na` can be open and every signup counted is one made here. `na` has an
// accepting database, a registry row nothing can connect to: where a tenant lands is
// packages/db/test/regions/placement.test.ts's, and a finished workspace there TS7BS12's; here
// only the stored region counts.
import { randomInt } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type RegionScratch,
  regionScratch,
  SCRATCH_TIMEOUT_MS,
} from '../../../db/test/regions/scratch.ts';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import {
  APP_HOST,
  ensureCrmTemplate,
  ensureStandardPlan,
  payCheckout,
  type SignupRig,
  signupRig,
  unique,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** A plan whose offer is a trial without a card, and one whose trial asks for a card. */
const CARDLESS = 'region_cardless';
const WITH_CARD = 'region_card';
const CLOSED = { path: 'region', code: 'region_closed' };

let db: RegionScratch;
let rig: SignupRig;
let session: TestSession;

beforeAll(async () => {
  db = await regionScratch();
  for (const [name, value] of Object.entries(db.stub)) vi.stubEnv(name, value);
  vi.stubEnv('FAKE_INBOX_DIR', mkdtempSync(join(tmpdir(), 'erp-inbox-region-')));
  await ensureStandardPlan();
  await ensureCrmTemplate();
  rig = await signupRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  for (const [plan, card] of [
    [CARDLESS, false],
    [WITH_CARD, true],
  ] as const) {
    await db.sql('insert into platform.plans (key, name, public) values ($1, $1, true)', [plan]);
    await db.sql(
      `insert into platform.plan_features (plan_key, feature_key)
       select $1, f.feature_key from platform.plan_features f where f.plan_key = 'standard'`,
      [plan],
    );
    await db.sql(
      `insert into platform.trial_offers (id, scope, plan_key, days, card_required, created_by)
       values (gen_random_uuid(), 'plan', $1, 14, $2, gen_random_uuid())`,
      [plan, card],
    );
  }
  session = (await visitor()).session;
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await rig?.close();
  vi.unstubAllEnvs();
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  // Nothing of the machine's own settings reaches a case; without a token the mock hosting answers.
  for (const name of [
    'APP_REGION',
    'HOSTING_API_TOKEN',
    'HOSTING_PROJECT_ID',
    'HOSTING_PROJECT_ID_NA',
  ]) {
    vi.stubEnv(name, undefined);
  }
  await open('eu');
  await databaseOfNa({ state: 'active', acceptsNew: true });
});

/** Exactly these regions are open. */
const open = (...ids: string[]) =>
  db.sql('update platform.regions set open = (id = any($1::text[]))', [`{${ids.join(',')}}`]);

/** The one database of `na` is there with this state and acceptance, or not at all (null). */
async function databaseOfNa(as: { state: string; acceptsNew: boolean } | null): Promise<void> {
  if (!as) {
    // A row with tenants cannot be deleted, so those of earlier cases are moved away first.
    await db.sql(`update platform.tenants set database_id = 'main' where database_id = 'na1'`);
    await db.sql(`delete from platform.databases where id = 'na1'`);
    return;
  }
  await db.sql(
    `insert into platform.databases (id, region, state, accepts_new) values ('na1', 'na', $1, $2)
     on conflict (id) do update
       set kind = 'shared', state = excluded.state, accepts_new = excluded.accepts_new`,
    [as.state, as.acceptsNew],
  );
}

async function visitor(): Promise<{ email: string; session: TestSession }> {
  const email = `${unique('region')}@example.test`;
  await findOrCreateUser(email);
  return { email, session: await signInAs(email, APP_HOST) };
}

const regions = (who: TestSession | null = session) =>
  testApp().as(who, APP_HOST).call('signup.regions');
const start = (input: Record<string, unknown>, who: TestSession | null = session) =>
  testApp()
    .as(who, APP_HOST)
    .call('signup.start', { workspaceName: 'Region Ltd', subdomain: unique('r'), ...input });

const signups = async (): Promise<number> =>
  Number((await db.sql<{ n: string }>('select count(*) as n from platform.signups'))[0]?.n);
const rowOf = async (signupId: string) =>
  (
    await db.sql<{ region: string; status: string }>(
      'select region, status from platform.signups where id = $1::uuid',
      [signupId],
    )
  )[0];

/** `signup.start` succeeds with a Checkout; the row of the signup it made. */
async function started(input: Record<string, unknown>) {
  const res = await start(input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const { signupId, checkoutUrl } = res.data as { signupId: string; checkoutUrl: string };
  expect(checkoutUrl).toContain('/checkout/');
  return { signupId, checkoutUrl, row: await rowOf(signupId) };
}

/** `signup.start` answers these issues and leaves neither a signup nor a Checkout. */
async function refused(input: Record<string, unknown>, issues: object[] = [CLOSED]) {
  const before = [await signups(), rig.mock.state.sessions.size];
  const res = await start(input);
  expect(res.status, JSON.stringify(res.data)).toBe(422);
  expect(res.data).toMatchObject({ code: 'VALIDATION' });
  expect((res.data as { data: unknown }).data).toEqual({ issues });
  expect([await signups(), rig.mock.state.sessions.size]).toEqual(before);
}

describe('signup.regions', () => {
  it('names the one open region, then both, the default first; ids and nothing else', async () => {
    expect((await regions()).data).toEqual({ regions: [{ id: 'eu', default: true }] });
    // `ca` is served by another region: marked open, it is still no choice.
    await open('eu', 'na', 'ca');
    const res = await regions();
    expect(res.status).toBe(200);
    expect(res.data).toEqual({
      regions: [
        { id: 'eu', default: true },
        { id: 'na', default: false },
      ],
    });
  });

  it('is refused to a signed-out visitor, as signup.start is', async () => {
    await open('eu', 'na');
    const before = await signups();
    for (const res of [await regions(null), await start({ region: 'na' }, null)]) {
      expect(res.status).toBe(401);
      expect(res.data).toMatchObject({ code: 'UNAUTHENTICATED' });
    }
    expect(await signups()).toBe(before);
  });
});

describe('an open region without a hosting project', () => {
  it('counts as closed in both calls and is logged once; eu stays; with its project it is back', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await open('eu', 'na');
      vi.stubEnv('HOSTING_API_TOKEN', 'region-test-token');
      for (let i = 0; i < 2; i++) {
        expect((await regions()).data).toEqual({ regions: [{ id: 'eu', default: true }] });
        await refused({ region: 'na' });
      }
      // The control plane's region has no project id here either.
      expect((await started({ region: 'eu' })).row?.region).toBe('eu');
      const lines = warn.mock.calls.map(String).filter((l) => l.startsWith('regions.'));
      expect(lines).toEqual(['regions.hosting_missing {"region":"na"}']);

      vi.stubEnv('HOSTING_PROJECT_ID_NA', 'prj_region_test_na');
      expect((await regions()).data).toMatchObject({ regions: [{ id: 'eu' }, { id: 'na' }] });
      expect((await started({ region: 'na' })).row?.region).toBe('na');
    } finally {
      warn.mockRestore();
    }
  });
});

describe('an open region without a database that takes new tenants', () => {
  it('none, closed, draining, dedicated or an unreadable registry: closed in both calls and logged once; eu stays; with one it is back', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const readable = (yes: boolean) =>
      db.sql(
        `${yes ? 'grant' : 'revoke'} execute on function platform_api.databases_list()
         ${yes ? 'to' : 'from'} erp_client`,
      );
    const left = async () => {
      expect((await regions()).data).toEqual({ regions: [{ id: 'eu', default: true }] });
      await refused({ region: 'na' });
      expect((await started({ region: 'eu' })).row?.region).toBe('eu');
    };
    try {
      await open('eu', 'na');
      for (const as of [
        null,
        { state: 'active', acceptsNew: false },
        { state: 'draining', acceptsNew: true },
      ]) {
        await databaseOfNa(as);
        await left();
      }
      // One customer's own database takes no other workspace.
      await databaseOfNa({ state: 'active', acceptsNew: true });
      await db.sql(`update platform.databases set kind = 'dedicated' where id = 'na1'`);
      await left();
      await databaseOfNa({ state: 'active', acceptsNew: true });
      await readable(false);
      await left();
      const lines = warn.mock.calls.map(String).filter((l) => l.startsWith('regions.'));
      expect(lines).toEqual(['regions.no_database {"region":"na"}']);

      await readable(true);
      expect((await regions()).data).toMatchObject({ regions: [{ id: 'eu' }, { id: 'na' }] });
      expect((await started({ region: 'na' })).row?.region).toBe('na');
    } finally {
      await readable(true);
      warn.mockRestore();
    }
  });
});

describe('signup.start with a region', () => {
  it('stores eu when the region is absent, and asks nothing about regions then', async () => {
    // With no region open a call that asked would be refused.
    await open();
    expect((await started({})).row).toEqual({ region: 'eu', status: 'started' });
    await refused({ region: 'eu' });
  });

  it('stores the open region it is given, whatever its case, and keeps it once paid', async () => {
    await open('eu', 'na');
    expect((await started({ region: 'eu' })).row?.region).toBe('eu');
    expect((await started({ region: ' EU ' })).row?.region).toBe('eu');
    expect((await started({ region: 'NA' })).row?.region).toBe('na');
    const { signupId, checkoutUrl, row } = await started({ region: 'na' });
    expect(row).toEqual({ region: 'na', status: 'started' });
    await payCheckout(rig.mock, checkoutUrl);
    expect(await rowOf(signupId)).toEqual({ region: 'na', status: 'provisioned' });
  });

  it('refuses a closed, an unknown and an empty region, and ca, before a signup exists', async () => {
    await refused({ region: 'na' });
    await open('eu', 'na', 'ca');
    for (const region of ['ca', 'CA', 'zz', '', "na'"]) await refused({ region });
  });

  it('names the region among the other issues', async () => {
    await refused({ region: 'na', subdomain: 'a', seats: 0 }, [
      { path: 'subdomain', code: 'invalid' },
      { path: 'seats', code: 'out_of_range' },
      CLOSED,
    ]);
  });

  it('stores it for a trial with a card too', async () => {
    await open('eu', 'na');
    await registerPrice(WITH_CARD);
    const { row } = await started({ region: 'na', planKey: WITH_CARD });
    expect(row?.region).toBe('na');
  });

  it('a card-less trial with na: stored before the code is mailed, and kept by the trial', async () => {
    await open('eu', 'na');
    const who = await visitor();
    const since = Date.now();
    const res = await start({ region: 'na', planKey: CARDLESS }, who.session);
    expect(res.data).toMatchObject({ verify: true, trial: { cardRequired: false } });
    const { signupId } = res.data as { signupId: string };
    expect(await rowOf(signupId)).toEqual({ region: 'na', status: 'started' });
    const mail = (await readFakeInboxSince(who.email, since)).at(-1);
    const code = mail?.subject.match(/\b(\d{6})\b/)?.[1];
    const verified = await testApp().fetch(
      new Request(`https://${APP_HOST}/api/rpc/signup/verify`, {
        method: 'POST',
        headers: {
          origin: `https://${APP_HOST}`,
          cookie: who.session.cookie,
          'content-type': 'application/json',
          'x-forwarded-for': `198.19.${randomInt(0, 256)}.${randomInt(1, 255)}`,
        },
        body: JSON.stringify({ json: { signupId, code } }),
      }),
    );
    expect(await verified.json()).toMatchObject({ json: { ok: true } });
    expect(await rowOf(signupId)).toEqual({ region: 'na', status: 'provisioned' });
  });
});

describe('a region that cannot be stored any more', () => {
  /** While `fn` runs, `body` (plpgsql) runs in the database at `when` of a signup. */
  async function during(when: string, body: string, fn: () => Promise<void>): Promise<void> {
    await db.sql(
      `create function platform.region_test() returns trigger language plpgsql as $$
       begin ${body} return new; end $$`,
    );
    await db.sql(
      `create trigger region_test ${when} on platform.signups
       for each row execute function platform.region_test()`,
    );
    try {
      await fn();
    } finally {
      await db.sql('drop function platform.region_test() cascade');
    }
  }
  /** `signup.start` in `na` mails no code and makes no Checkout; its answer. */
  async function nothingToPay(planKey?: string) {
    const who = await visitor();
    const [since, sessions] = [Date.now(), rig.mock.state.sessions.size];
    const res = await start({ region: 'na', ...(planKey ? { planKey } : {}) }, who.session);
    expect(rig.mock.state.sessions.size).toBe(sessions);
    expect(await readFakeInboxSince(who.email, since)).toEqual([]);
    const rows = await db.sql('select status from platform.signups where email = $1', [who.email]);
    expect(rows).toEqual([{ status: 'started' }]);
    const funnel = await db.sql(
      `select 1 from platform.funnel_events e join platform.signups s on s.id = e.signup_id
        where s.email = $1`,
      [who.email],
    );
    expect(funnel).toEqual([]);
    return res;
  }

  it('closed between the two calls: the same VALIDATION, no funnel event, no code, no Checkout', async () => {
    const close = `update platform.regions set open = false where id = 'na';`;
    await during('after insert', close, async () => {
      for (const plan of [undefined, CARDLESS]) {
        await open('eu', 'na');
        const res = await nothingToPay(plan);
        expect(res.status).toBe(422);
        expect(res.data).toMatchObject({ code: 'VALIDATION', data: { issues: [CLOSED] } });
      }
    });
  });

  it('any other failure fails the call, and nobody can pay', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await open('eu', 'na');
      const fail = `raise exception 'region test failure';`;
      await during('before update of region', fail, async () => {
        const res = await nothingToPay();
        expect(res.status).toBe(500);
        expect(JSON.stringify(res.data)).not.toContain('region test failure');
      });
    } finally {
      error.mockRestore();
    }
  });
});

/** The price of a plan at the Stripe stand-in, for its Checkout. */
async function registerPrice(plan: string): Promise<void> {
  const res = await fetch(`${rig.mock.url}/mock/prices`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ lookup_key: plan, unit_amount: 1500 }),
  });
  expect(res.status).toBe(200);
}
