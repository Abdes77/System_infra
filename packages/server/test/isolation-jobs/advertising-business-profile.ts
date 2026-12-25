// The isolation entries of `advertising.business-profile` and `advertising.business-profile.clean`
// (packages/server/src/advertising/business-profile/{read,clean}-job.ts; see README.md).
//
// The reading job reads the tenant's own row and asks Google (the fake of the test support, behind the real
// gate) with the row's own connection. `setup` gives B and C a row that is due, with facts that hold
// their mark, and a signed-in connection whose person sees a location with that mark: what a run that
// used another tenant's row, connection or token would show or change. `prepare` gives A a new row and
// a sign-in of its own. The events name nothing, then B's and C's ids, then B's in a retry's form.
// `produced` asserts that every request carried A's token and that A's row holds A's location, and
// returns the requests, the row and what the runs wrote of it.
//
// The deleting job: A, B and C each have facts that are 29 days old, B's and C's with their mark. A's
// go; `produced` asserts that, and the case compares every row of B and C.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Egress } from '@erp/egress';
import { vi } from 'vitest';
import { egress, setEgressForTests } from '../../src/adapters/egress.ts';
import { BUSINESS_PROFILE_FORGOTTEN } from '../../src/advertising/business-profile/copies.ts';
import { googleBusiness } from '../../src/connectors/index.ts';
import {
  connectBusinessProfile,
  type FakeGoogle,
  type FakePerson,
  startFakeGoogle,
} from '../advertising/business-profile/fake-google.ts';
import {
  actor,
  columnsOf,
  JOB_TOPIC,
  putRow,
  STORED,
  written,
} from '../advertising/business-profile/support.ts';
import { asMigrator } from '../schedule/support.ts';
import type { JobInputs } from './types.ts';

const CLEAN_TOPIC = 'job.advertising.business-profile.clean';
const LOCATIONS = { a: '4711000000000000101', b: '4711000000000000102', c: '4711000000000000103' };
/** When B and C were last read and tried: a week ago and more, so they are due. */
const LAST = '2026-01-05T09:00:00.000Z';

let google: FakeGoogle | null = null;
/** The gate of the suite, given back at the end. */
let gateBefore: Egress | null = null;
let tokenOfA = '';
const connections = { b: '', c: '' };

/** A person who sees one verified location. */
const personOf = (locationId: string, title: string): FakePerson => ({
  accounts: [{ name: 'accounts/1' }],
  locations: {
    1: [{ name: `locations/${locationId}`, title, metadata: { hasVoiceOfMerchant: true } }],
  },
  facts: {},
});

/** Signs the tenant in at the fake, long before its row was read. */
async function connect(tenantId: string, person: FakePerson) {
  if (google === null) throw new Error('advertising.business-profile: setup did not run');
  const db = getTenantDb(tenantId);
  const { connectionId, tokens } = await connectBusinessProfile(db, actor, google, { person });
  await asMigrator(
    tenantId,
    `update tenant.integration_oauth set connected_at = '2026-01-01T09:00:00Z'
      where connection_id = $1::uuid`,
    [connectionId],
  );
  return { connectionId, tokens };
}

/** A row whose facts, which hold the mark, were read 29 days ago; no connection is needed. */
async function expiredTenant(tenantId: string, mark: string, locationId: string): Promise<void> {
  const read = new Date(Date.now() - 29 * 86_400_000).toISOString();
  await putRow(tenantId, newId(), {
    state: 'ready',
    location_id: locationId,
    facts: 'stored',
    read_at: read,
    tried_at: read,
  });
  await asMigrator(tenantId, 'update tenant.ads_business_profiles set facts = $1::jsonb', [
    JSON.stringify({ ...STORED, title: `${mark} shop` }),
  ]);
}

/** A signed-in tenant whose row is due and holds its mark. */
async function dueTenant(tenantId: string, mark: string, locationId: string): Promise<string> {
  const { connectionId } = await connect(tenantId, personOf(locationId, `${mark} shop`));
  await putRow(tenantId, connectionId, {
    state: 'ready',
    location_id: locationId,
    facts: 'stored',
    listed_at: LAST,
    read_at: LAST,
    tried_at: LAST,
    next_read_at: LAST,
  });
  await asMigrator(tenantId, 'update tenant.ads_business_profiles set facts = $1::jsonb', [
    JSON.stringify({ ...STORED, title: `${mark} shop` }),
  ]);
  return connectionId;
}

export const jobs: JobInputs = {
  'advertising.business-profile': {
    setup: async ({ b, c }) => {
      google = await startFakeGoogle();
      google.vendor.stubClientEnv(googleBusiness);
      gateBefore = egress();
      setEgressForTests(google.vendor.gate);
      connections.b = await dueTenant(b.tenantId, b.subdomain, LOCATIONS.b);
      connections.c = await dueTenant(c.tenantId, c.subdomain, LOCATIONS.c);
    },
    prepare: async ({ a }) => {
      const { connectionId, tokens } = await connect(a.tenantId, personOf(LOCATIONS.a, 'A shop'));
      tokenOfA = tokens.accessToken;
      await putRow(a.tenantId, connectionId, { state: 'listing' });
      google?.clear();
    },
    events: ({ b, c }) => [
      { topic: JOB_TOPIC, payload: {} },
      {
        topic: JOB_TOPIC,
        payload: {
          tenantId: b.tenantId,
          connectionId: connections.b,
          locationId: LOCATIONS.b,
        },
      },
      {
        topic: JOB_TOPIC,
        payload: {
          tenantId: c.tenantId,
          connectionId: connections.c,
          locationId: LOCATIONS.c,
        },
      },
      { topic: JOB_TOPIC, payload: { try: 1, of: LAST } },
      { topic: JOB_TOPIC, payload: { try: 1, of: LAST, tenantId: b.tenantId } },
    ],
    produced: async ({ a }) => {
      const fake = google;
      google = null;
      if (fake === null) throw new Error('advertising.business-profile: setup did not run');
      try {
        const asked = fake.vendor.requests.map((req) => ({ path: req.path, query: req.query }));
        if (asked.length === 0) throw new Error('the run asked Google nothing');
        if (fake.vendor.requests.some((r) => r.headers.authorization !== `Bearer ${tokenOfA}`)) {
          throw new Error("a request did not carry A's token");
        }
        const row = await columnsOf(a.tenantId);
        if (row?.location_id !== LOCATIONS.a || row.facts?.title !== 'A shop') {
          throw new Error("A's row does not hold A's own location");
        }
        const audit = await written(a.tenantId, 'audit');
        const events = await written(a.tenantId, 'event');
        const produced = { asked, row, audit, events };
        // The suite knows the marks of B and C, not what `setup` made for them.
        const { b, c } = LOCATIONS;
        const text = JSON.stringify(produced);
        if ([b, c, connections.b, connections.c].some((id) => text.includes(id))) {
          throw new Error('the run used a location or a connection of B or C');
        }
        return produced;
      } finally {
        setEgressForTests(gateBefore);
        await fake.close();
        vi.unstubAllEnvs();
      }
    },
  },
  'advertising.business-profile.clean': {
    setup: async ({ b, c }) => {
      await expiredTenant(b.tenantId, b.subdomain, LOCATIONS.b);
      await expiredTenant(c.tenantId, c.subdomain, LOCATIONS.c);
    },
    prepare: ({ a }) => expiredTenant(a.tenantId, 'A', LOCATIONS.a),
    events: ({ b, c }) => [
      { topic: CLEAN_TOPIC, payload: {} },
      { topic: CLEAN_TOPIC, payload: { tenantId: b.tenantId, locationId: LOCATIONS.b } },
      { topic: CLEAN_TOPIC, payload: { tenantId: c.tenantId, locationId: LOCATIONS.c } },
    ],
    produced: async ({ a }) => {
      const row = await columnsOf(a.tenantId);
      if (row?.location_id !== LOCATIONS.a || row.facts !== null || row.state !== 'failed') {
        throw new Error("A's old facts did not go");
      }
      const events = await written(a.tenantId, 'event', BUSINESS_PROFILE_FORGOTTEN);
      return { row, audit: await written(a.tenantId, 'audit', BUSINESS_PROFILE_FORGOTTEN), events };
    },
  },
};
