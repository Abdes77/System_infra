// The test of day 29 (Q41.2304). A profile with a text of its own in every member is read by the real
// jobs, through the real gate, the queue and the runner. On day 27 its texts stand in the tables of
// `PROFILE_COPIES` and nowhere else; on day 29, after the daily job, no table of the tenant and no table
// of another schema (the queue, the failures) holds one, and none was ever written to the output. The
// clock is the test's. `hours` holds no words of anybody: it is looked at in the row.
import { commitChange, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { defineJob, enqueueJob, type JobContext } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  BUSINESS_PROFILE_CLEAN_JOB,
  cleanBusinessProfile,
} from '../../../src/advertising/business-profile/clean-job.ts';
import { PROFILE_COPIES } from '../../../src/advertising/business-profile/copies.ts';
import {
  BUSINESS_PROFILE_JOB,
  readBusinessProfile,
} from '../../../src/advertising/business-profile/read-job.ts';
import { googleBusiness } from '../../../src/connectors/index.ts';
import { captureOutput, otherSchemas, tenantRows } from '../../connectors/leak-support.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import {
  connectBusinessProfile,
  type FakeGoogle,
  type FakePerson,
  startFakeGoogle,
} from './fake-google.ts';
import {
  actor,
  columnsOf,
  contextOf,
  type ProfileTenant,
  profileTenant,
  putRow,
  setConnectedAt,
} from './support.ts';

const DAY = 86_400_000;
/** Day 0: the profile is read or listed. */
const READ = Date.parse('2027-03-01T09:00:00.000Z');
/** What every planted text begins with; in lower case, as the scan of the other schemas reads. */
const ROOT = `z29${newId().replaceAll('-', '').slice(-8)}`;
const CANARY = `canary-${ROOT}`;

let google: FakeGoogle;
let time = READ;
const clock = () => new Date(time);
const consoleLines: string[] = [];
const streamWrites: string[] = [];
/** While true, what a reading run writes is larger than a check of the table allows. */
let refused = false;
/** The errors of PostgreSQL that this caused. */
const refusals: { code?: string; parameters?: unknown }[] = [];

// --- A profile with a text of its own in every member ---

const MEMBERS = [
  'title',
  'category1',
  'category2',
  'country',
  'region',
  'city',
  'postal',
  'street',
  'area',
  'phone',
  'website',
  'service1',
  'text1',
  'service2',
  'text2',
  'about',
  'language',
];
const textsOf = (mark: string) => MEMBERS.map((member) => `${mark}-${member}`);

function profileOf(mark: string, id: number) {
  const t = (member: string) => {
    if (!MEMBERS.includes(member)) throw new Error(`${member} is not looked for`);
    return `${mark}-${member}`;
  };
  return {
    name: `locations/${id}`,
    title: t('title'),
    languageCode: t('language'),
    phoneNumbers: { primaryPhone: t('phone') },
    categories: {
      primaryCategory: {
        displayName: t('category1'),
        serviceTypes: [{ serviceTypeId: 'job_type_id:one', displayName: t('service1') }],
      },
      additionalCategories: [{ displayName: t('category2') }],
    },
    storefrontAddress: {
      regionCode: t('country'),
      administrativeArea: t('region'),
      locality: t('city'),
      postalCode: t('postal'),
      addressLines: [t('street')],
    },
    websiteUri: `https://shop.example/${t('website')}`,
    regularHours: {
      periods: [
        {
          openDay: 'MONDAY',
          openTime: { hours: 8 },
          closeDay: 'MONDAY',
          closeTime: { hours: 17 },
        },
      ],
    },
    serviceArea: { places: { placeInfos: [{ placeName: t('area') }] } },
    profile: { description: t('about') },
    serviceItems: [
      { structuredServiceItem: { serviceTypeId: 'job_type_id:one', description: t('text1') } },
      {
        freeFormServiceItem: { label: { displayName: t('service2'), description: t('text2') } },
      },
    ],
    metadata: { hasVoiceOfMerchant: true },
  };
}

const personOf = (...profiles: ReturnType<typeof profileOf>[]): FakePerson => ({
  accounts: [{ name: 'accounts/1' }],
  locations: { 1: profiles },
  facts: {},
});

// --- The jobs ---

/** `ctx.commit` whose facts are padded over the size that the table allows. */
const tooLarge =
  (ctx: JobContext): JobContext['commit'] =>
  (change) =>
    ctx.commit({
      ...change,
      async apply(tx) {
        const query = (text: string, params: unknown[] = []) =>
          tx
            .query(
              text,
              params.map((value) =>
                typeof value === 'string' && value.startsWith('{')
                  ? JSON.stringify({ ...JSON.parse(value), zzzzzzzzzzzz: 'x'.repeat(40_000) })
                  : value,
              ),
            )
            .catch((error) => {
              refusals.push(error);
              throw error;
            });
        return change.apply({ tenantId: tx.tenantId, query } as unknown as TenantWriteTx);
      },
    });

/** Queues the job at `at` and runs what is ready through the runner; the outcomes of the job. */
async function runQueued(t: ProfileTenant, job: string, at: number): Promise<string[]> {
  time = at;
  await commitChange(t.db, {
    actor,
    action: 'test.queued',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => enqueueJob(tx, job, {}),
    audit: () => ({}),
    events: () => [{ topic: 'test.queued', payload: {} }],
  });
  const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
  return ran.filter((r) => r.job === job).map((r) => r.outcome);
}
const read = (t: ProfileTenant, at = READ) => runQueued(t, BUSINESS_PROFILE_JOB, at);

// --- The states, each in a tenant of its own ---

interface Planted extends ProfileTenant {
  mark: string;
}
const keyOff = (t: ProfileTenant) =>
  overrideFeatures(t.tenantId, { 'advertising.business_profile': false });

/** A new row, signed in long before, and the person who signed in. */
async function start(mark: string, person: FakePerson): Promise<Planted> {
  const t = await profileTenant();
  const { connectionId } = await connectBusinessProfile(t.db, actor, google, { person });
  await setConnectedAt(t.tenantId, connectionId, new Date(READ - 30 * DAY).toISOString());
  await putRow(t.tenantId, connectionId, { state: 'listing' });
  google.clear();
  return { ...t, mark };
}
async function ready(mark: string): Promise<Planted & { person: FakePerson }> {
  const person = personOf(profileOf(mark, 1));
  const t = await start(mark, person);
  expect(await read(t)).toEqual(['done']);
  expect(await columnsOf(t.tenantId)).toMatchObject({ state: 'ready', read_at: clockText(READ) });
  return { ...t, person };
}
const clockText = (at: number) => new Date(at).toISOString();

interface State {
  name: string;
  /** The state on day 27, and what the daily job makes of it on day 29. */
  is: string;
  becomes: { state: string; error_code: string | null };
  /** The texts that stand in the row. */
  texts: (mark: string) => string[];
  plant: (mark: string) => Promise<Planted>;
}
const listTexts = (mark: string) => [`${mark}-title`, `${mark}-city`];
const EXPIRED = { state: 'failed', error_code: 'expired' };

const STATES: State[] = [
  { name: 'ready', is: 'ready', becomes: EXPIRED, texts: textsOf, plant: ready },
  {
    name: 'ready, with the key off',
    is: 'ready',
    becomes: EXPIRED,
    texts: textsOf,
    async plant(mark) {
      const t = await ready(mark);
      await keyOff(t);
      return t;
    },
  },
  {
    name: 'failed',
    is: 'failed',
    becomes: { state: 'failed', error_code: 'http_400' },
    texts: textsOf,
    async plant(mark) {
      const t = await ready(mark);
      google.next({ operation: 'get_location', answer: 'error-400' });
      expect(await read(t, READ + 8 * DAY)).toEqual(['done']);
      return t;
    },
  },
  {
    name: 'choose',
    is: 'choose',
    becomes: { state: 'listing', error_code: null },
    texts: (mark) => [...listTexts(mark), ...listTexts(`${mark}-other`)],
    async plant(mark) {
      const t = await start(mark, personOf(profileOf(mark, 1), profileOf(`${mark}-other`, 2)));
      expect(await read(t)).toEqual(['done']);
      return t;
    },
  },
  {
    name: 'listing with a cursor, with the key off',
    is: 'listing',
    becomes: { state: 'listing', error_code: null },
    texts: (mark) => [...listTexts(mark), `${mark}-page`],
    async plant(mark) {
      const profile = profileOf(mark, 1);
      const t = await start(mark, personOf(profile));
      google.next({
        operation: 'list_locations',
        status: 200,
        body: { locations: [profile], nextPageToken: `${mark}-page` },
      });
      // The slice is over after the first page. Not through the queue: the continuation would go on.
      google.onRequest = () => {
        time += 1_100;
      };
      time = READ;
      const ctx = contextOf(t, (change) => commitChange(t.db, change));
      expect(await readBusinessProfile(ctx, clock)).toEqual({ again: { afterSeconds: 1 } });
      google.onRequest = null;
      await keyOff(t);
      expect((await columnsOf(t.tenantId))?.candidates?.cursor).toMatchObject({
        token: `${mark}-page`,
      });
      return t;
    },
  },
  {
    name: 'ready, after a run whose write a check of the table refused',
    is: 'ready',
    becomes: EXPIRED,
    texts: textsOf,
    async plant(mark) {
      const t = await ready(mark);
      t.person.locations = { 1: [profileOf(`${mark}-new`, 1)] };
      refused = true;
      const outcomes = await read(t, READ + 8 * DAY).finally(() => {
        refused = false;
      });
      // Every attempt failed, the last one for good.
      expect(outcomes.length).toBeGreaterThan(0);
      expect(new Set(outcomes)).toEqual(new Set(['failed']));
      // The error of the driver did quote the texts.
      expect(refusals.map((error) => error.code)).toEqual(outcomes.map(() => '23514'));
      expect(JSON.stringify(refusals[0]?.parameters)).toContain(`${mark}-new-title`);
      const failures = await withConn('migrator', 'tenant', (c) =>
        c.query(
          'select to_jsonb(f)::text as text from jobs.failures f where tenant_id = $1::uuid',
          [t.tenantId],
        ),
      );
      expect(failures).toHaveLength(1);
      expect(String(failures[0]?.text)).toContain('23514');
      return t;
    },
  },
];

const planted = new Map<string, Planted>();
const at = (name: string) => planted.get(name) as Planted;

beforeAll(async () => {
  captureOutput({ canary: CANARY, consoleLines, streamWrites });
  google = await startFakeGoogle();
  google.vendor.stubClientEnv(googleBusiness);
  setEgressForTests(google.vendor.gate);
  resetJobs();
  defineJob({
    name: BUSINESS_PROFILE_JOB,
    queue: 'bulk',
    feature: 'advertising.business_profile',
    handler: (ctx) => readBusinessProfile(refused ? { ...ctx, commit: tooLarge(ctx) } : ctx, clock),
  });
  defineJob({
    name: BUSINESS_PROFILE_CLEAN_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: (ctx) => cleanBusinessProfile(ctx, clock),
  });
  for (const [i, state] of STATES.entries()) {
    planted.set(state.name, await state.plant(`${ROOT}-${i}`));
  }
}, 180_000);

afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeJobsHarness();
  resetJobs();
  setEgressForTests(null);
  await google?.close();
});

describe.each(STATES)('$name', ({ name, is, becomes, texts }) => {
  it('on day 27 every text is there, in the known copies and in no other table', async () => {
    const t = at(name);
    expect(await runQueued(t, BUSINESS_PROFILE_CLEAN_JOB, READ + 27 * DAY)).toEqual(['done']);
    expect((await columnsOf(t.tenantId))?.state).toBe(is);
    const rows = await tenantRows(t.tenantId);
    // A new entry of the list turns this red until a text is planted in its table.
    for (const { table } of PROFILE_COPIES) {
      const text = rows.find((row) => row.table === table)?.text ?? '';
      for (const planted of texts(t.mark)) expect(text, table).toContain(`${planted}"`);
    }
    expect(rows.filter((row) => row.text.includes(ROOT)).map((row) => row.table)).toEqual(
      PROFILE_COPIES.map((copy) => copy.table),
    );
  });

  it('on day 29 no table of the tenant holds a text', async () => {
    const t = at(name);
    expect(await runQueued(t, BUSINESS_PROFILE_CLEAN_JOB, READ + 29 * DAY)).toEqual(['done']);
    expect(await columnsOf(t.tenantId)).toMatchObject({
      ...becomes,
      facts: null,
      candidates: null,
    });
    const rows = await tenantRows(t.tenantId);
    // The scan reads the tenant's rows: the row itself, the audit rows and the events are there.
    for (const table of ['ads_business_profiles', 'integration_connections']) {
      expect(rows.find((row) => row.table === table)?.rows, table).toBe(1);
    }
    expect(rows.filter((row) => /^(audit_log|outbox)/.test(row.table) && row.rows > 0)).not.toEqual(
      [],
    );
    expect(rows.filter((row) => row.text.includes(ROOT)).map((row) => row.table)).toEqual([]);
  });
});

describe('outside the tenant', () => {
  it('no table of another schema and no line of the output holds a text', async () => {
    const failed = at('ready, after a run whose write a check of the table refused').tenantId;
    const scanned = await otherSchemas([ROOT], [failed]);
    expect(scanned.flatMap((t) => t.suspects.map(() => t.table))).toEqual([]);
    // The scan read the queue, the failures and the platform: each knows the tenant.
    const known = scanned.filter((t) => t.control > 0).map((t) => t.table);
    for (const part of [' jobs.failures', ' pgboss_t_', ' platform.tenants']) {
      expect(
        known.some((table) => table.includes(part)),
        part,
      ).toBe(true);
    }

    console.error(CANARY);
    process.stdout.write(`${CANARY}\n`);
    process.stderr.write(`${CANARY}\n`);
    const output = [...consoleLines, ...streamWrites];
    expect(output.filter((line) => line.includes(CANARY)).length).toBeGreaterThanOrEqual(3);
    // The failed run did write its line.
    expect(output.some((line) => line.includes('job.failed') && line.includes(failed))).toBe(true);
    expect(output.filter((line) => line.replaceAll(CANARY, '').includes(ROOT))).toEqual([]);
  }, 120_000);
});
