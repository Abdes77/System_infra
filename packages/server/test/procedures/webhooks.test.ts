// `webhooks.*` (docs/design/part-09.md 4.3, step T09ES04): each procedure's answer, audit entry
// and refusals; who may do what (the grant, a fresh sign-in, all rights of the endpoint's role, no
// support session); the secret, which only `create` and `rotateSecret` answer; the limit. The test
// event, the deliveries and what starts them again are in webhooks-deliveries.test.ts.
import { applyDraftOps, getDraft } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSupportSession } from '../../src/auth/index.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../inbox/support.ts';
import { redeemedSupportHandoff } from '../notifications/support.ts';
import { pageOp } from '../permissions/support.ts';
import { HOOK_HOST, OTHER_HOST, signedWith } from '../webhooks/receiver.ts';
import { addEndpoint, endpointOf, eventsOf, patchRow } from '../webhooks/support.ts';
import { DEAL, NAME, ROLE_IDS } from './support.ts';
import {
  addRows,
  auditOf,
  BEYOND,
  CLERK_ROLE,
  newEndpoint,
  ownerRows,
  PATH_TOKEN,
  refusals,
  roleWith,
  setSignInAge,
  type WebhookBench,
  WIDE_CLERK,
  webhookBench,
} from './webhooks-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const NAMES = [
  'events',
  'list',
  'create',
  'update',
  'rotateSecret',
  'remove',
  'test',
  'deliveries',
  'redeliver',
  'resume',
];
let b: WebhookBench;
let recordId: string;

beforeAll(async () => {
  b = await webhookBench();
  recordId = await b.deal('lead');
}, 60_000);

afterEach(async () => {
  await b.clear();
});

afterAll(async () => {
  await b?.close();
}, 30_000);

interface Item {
  id: string;
  name: string;
  url: string;
  events: string[];
  typeIds: string[] | null;
  role: { id: string; name: Record<string, string> | null };
  status: string;
  pausedReason: string | null;
  version: number;
  deliveries7d: { delivered: number; failed: number };
}
/** What the case about previews reads of `config.resolved`. */
interface Resolved {
  pages: { id: string }[];
  heldRoleIds: string[];
}
const listed = async (id: string): Promise<Item | undefined> =>
  (await b.ok<{ items: Item[] }>('list')).items.find((i) => i.id === id);
const actions = async (id: string) => (await auditOf(b.db, id)).map((a) => a.action);

describe('endpoints', () => {
  it('events: what a workspace can ask for, without the test event', async () => {
    expect(await b.ok('events')).toEqual({
      events: [
        { topic: 'record.created', label: 'Record created' },
        { topic: 'record.updated', label: 'Record updated' },
        { topic: 'record.deleted', label: 'Record deleted' },
      ],
    });
  });

  it('create, update, list, remove: the answers, one audit entry and event each', async () => {
    const input = newEndpoint({ name: '  Orders  ', typeIds: [DEAL, DEAL] });
    const made = await b.ok('create', input);
    expect(made).toEqual({ id: input.id, secret: expect.stringMatching(/^whsec_[\w+/]{43}=$/) });
    const item = {
      id: input.id,
      name: 'Orders',
      url: input.url,
      events: ['record.updated'],
      typeIds: [DEAL],
      role: { id: input.roleId, name: { en: 'none' } },
      status: 'active',
      pausedReason: null,
      consecutiveFailures: 0,
      version: 1,
      deliveries7d: { delivered: 0, failed: 0 },
    };
    expect(await b.ok('list')).toEqual({ items: [item], limit: 10 });

    // Every address is kept as the URL parser writes it.
    const change = {
      name: 'Moved',
      url: 'HTTPS://Other.Example.test/new',
      events: ['record.created', 'record.deleted'],
      typeIds: null,
    };
    expect(await b.ok('update', { id: input.id, expectedVersion: 1, ...change })).toEqual({
      version: 2,
    });
    const url = `https://${OTHER_HOST}/new`;
    expect(await listed(input.id)).toEqual({ ...item, ...change, url, version: 2 });
    await addRows(b.db, input.id, { status: 'delivered', count: 2 });
    await addRows(b.db, input.id, { status: 'failed' });
    await addRows(b.db, input.id, { status: 'failed', hours: 8 * 24 });
    await patchRow(b.db, 'webhook_endpoints', input.id, `role_id = '${newId()}'`);
    expect(await listed(input.id)).toMatchObject({
      deliveries7d: { delivered: 2, failed: 1 },
      role: { name: null },
    });

    expect(await b.ok('remove', { id: input.id })).toEqual({ ok: true });
    expect(await listed(input.id)).toBeUndefined();
    const endpointId = input.id;
    expect(await auditOf(b.db, endpointId)).toEqual([
      {
        action: 'webhook.create',
        detail: {
          endpointId,
          host: HOOK_HOST,
          events: ['record.updated'],
          typeIds: [DEAL],
          roleId: input.roleId,
        },
      },
      {
        action: 'webhook.update',
        detail: {
          endpointId,
          changed: ['name', 'url', 'events', 'typeIds'],
          host: OTHER_HOST,
          events: change.events,
          typeIds: null,
        },
      },
      { action: 'webhook.remove', detail: { endpointId } },
    ]);
    for (const topic of ['webhook.create', 'webhook.update', 'webhook.remove']) {
      expect(await eventsOf(b.db, topic, endpointId), topic).toEqual([{ endpointId }]);
    }
    // Its deliveries are still there, so the id would hand them to another endpoint.
    expect(refusals(await b.call('create', newEndpoint({ id: endpointId })))).toEqual([
      'id id_taken',
    ]);
  });

  it('create refuses what is not allowed, each with its code, and writes nothing', async () => {
    const { id } = await b.create();
    const cases: [Record<string, unknown>, string[], string?][] = [
      [{ url: 'http://hooks.example.test/in' }, ['url invalid_url'], 'scheme'],
      [{ url: 'https://me:pw@hooks.example.test/in' }, ['url invalid_url'], 'credentials_in_url'],
      [{ url: 'https://10.0.0.1/in' }, ['url invalid_url'], 'ip_literal'],
      [{ url: 'https://hooks.example.test:8443/in' }, ['url invalid_url'], 'port'],
      [{ url: 'https://intern.local/in' }, ['url invalid_url'], 'host_blocked'],
      [{ url: 'https://*.example.test/in' }, ['url invalid_url'], 'host_not_allowed'],
      [{ url: 'no address' }, ['url invalid_url'], 'host_not_allowed'],
      [{ url: `https://${b.ws.host}/api` }, ['url invalid_url'], 'self_host'],
      [{ url: `https://${HOOK_HOST}/?k={{secret:x}}` }, ['url invalid_url'], 'host_not_allowed'],
      [{ url: `https://${HOOK_HOST}/?k={{sec\tret:x}}` }, ['url invalid_url'], 'host_not_allowed'],
      [
        { url: `https://${HOOK_HOST}/${' '.repeat(900)}x` },
        ['url invalid_url'],
        'host_not_allowed',
      ],
      [{ events: ['record.updated', 'webhook.test'] }, ['events unknown_event'], 'webhook.test'],
      [{ events: ['record.sold'] }, ['events unknown_event'], 'record.sold'],
      [{ typeIds: [DEAL, NAME] }, ['typeIds unknown_type'], NAME],
      [{ roleId: DEAL }, ['roleId role_not_found']],
      [{ id }, ['id id_taken']],
      [
        { url: 'http://x.test', events: ['x'], typeIds: [NAME], roleId: DEAL },
        [
          'url invalid_url',
          'events unknown_event',
          'typeIds unknown_type',
          'roleId role_not_found',
        ],
      ],
    ];
    for (const [over, expected, message] of cases) {
      const res = await b.call('create', newEndpoint(over));
      expect(res.status, JSON.stringify(over)).toBe(422);
      expect(refusals(res), JSON.stringify(over)).toEqual(expected);
      const [issue] = (res.data.data as { issues: { message?: string }[] }).issues;
      if (message) expect(issue?.message, JSON.stringify(over)).toBe(message);
    }
    for (const over of [{ name: ' ' }, { name: 'a\u0000b' }, { events: [] }, { typeIds: [] }]) {
      expect((await b.call('create', newEndpoint(over))).status, JSON.stringify(over)).toBe(400);
    }
    expect((await b.ok<{ items: Item[] }>('list')).items).toHaveLength(1);
  });

  it('without the master keys of the secrets nothing is made or rotated', async () => {
    const { id } = await b.create();
    const keys = process.env.TENANT_SECRETS_KEYS;
    delete process.env.TENANT_SECRETS_KEYS;
    try {
      for (const res of [
        await b.call('create', newEndpoint()),
        await b.call('rotateSecret', { id }),
      ]) {
        expect(refusals(res)).toEqual(['secret secrets_unavailable']);
      }
    } finally {
      process.env.TENANT_SECRETS_KEYS = keys;
    }
    expect(await actions(id)).toEqual(['webhook.create']);
  });

  it('update refuses an outdated version, an unknown id and what is not allowed', async () => {
    const { id } = await b.create();
    await b.ok('update', { id, expectedVersion: 1, name: 'Two' });
    const stale = await b.call('update', { id, expectedVersion: 1, name: 'Three' });
    expect([stale.status, ...refusals(stale)]).toEqual([409, 'CONFLICT version']);
    // Two at the same moment: the second finds the version of the first.
    const both = await Promise.all(
      ['A', 'B'].map((name) => b.call('update', { id, expectedVersion: 2, name })),
    );
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const url = `https://${b.ws.host}/in`;
    const res = await b.call('update', { id, expectedVersion: 3, url, events: ['x'] });
    expect(refusals(res)).toEqual(['url invalid_url', 'events unknown_event']);
    for (const [name, input] of [
      ['update', { id: newId(), expectedVersion: 1, name: 'No' }],
      ['rotateSecret', { id: newId() }],
      ['remove', { id: newId() }],
      ['test', { id: newId() }],
      ['resume', { id: newId() }],
      ['deliveries', { endpointId: newId() }],
      ['redeliver', { deliveryId: newId() }],
    ] as const) {
      expect((await b.call(name, input)).status, name).toBe(404);
    }
    expect(await listed(id)).toMatchObject({ version: 3, url: newEndpoint().url });
  });

  it('counts active and paused endpoints against the limit, two at the same moment too', async () => {
    for (let i = 0; i < 9; i += 1) {
      await addEndpoint(b.db, { status: i === 0 ? 'paused' : 'active' });
    }
    const off = await addEndpoint(b.db, { status: 'disabled', roleId: roleWith('none') });
    const both = await Promise.all([1, 2].map(() => b.call('create', newEndpoint())));
    expect(both.map((r) => r.status).sort()).toEqual([200, 422]);
    const refused = both.find((r) => r.status === 422);
    expect(refused && refusals(refused)).toEqual(['id too_many_endpoints']);
    const enable = { id: off, expectedVersion: 1, status: 'active' };
    expect(refusals(await b.call('update', enable))).toEqual(['id too_many_endpoints']);
    expect(await endpointOf(b.db, off)).toMatchObject({ status: 'disabled' });
    const made = both.find((r) => r.status === 200);
    await b.ok('remove', { id: made?.data.id });
    await b.ok('update', enable);
  });
});

describe('the secret', () => {
  const boxOf = (id: string) =>
    ownerRows(
      b.db,
      `select secret_box, previous_until > clock_timestamp() + interval '1439 minutes' as from_now,
              previous_until <= clock_timestamp() + interval '24 hours' as at_most
         from tenant.webhook_endpoints where tenant_id = $1::uuid and id = $2::uuid`,
      [id],
    );

  it('both sign for 24 hours after a rotation, an older one no longer', async () => {
    const { id, secret: first } = await b.create();
    const { secret: second } = await b.ok<{ secret: string }>('rotateSecret', { id });
    const answer = await b.ok('rotateSecret', { id });
    const third = answer.secret as string;
    expect(Object.keys(answer)).toEqual(['secret']);
    expect(new Set([first, second, third]).size).toBe(3);
    expect(await boxOf(id)).toMatchObject([{ from_now: true, at_most: true }]);
    const signers = async () => {
      b.receiver.reset();
      await b.updateDeal(recordId);
      await b.run();
      const [got] = b.receiver.received;
      return [first, second, third].map((s) => signedWith(got, s));
    };
    expect(await signers()).toEqual([false, true, true]);
    await patchRow(b.db, 'webhook_endpoints', id, 'previous_until = clock_timestamp()');
    expect(await signers()).toEqual([false, false, true]);

    // Nothing but the two answers holds a secret, and only the row and `list` the address.
    const shown = JSON.stringify([
      await b.ok('list'),
      await b.ok('deliveries', { endpointId: id }),
    ]);
    const kept = JSON.stringify([
      await boxOf(id),
      await auditOf(b.db),
      await ownerRows(
        b.db,
        `select payload from tenant.outbox where tenant_id = $1::uuid
         union all select payload from tenant.outbox_v2 where tenant_id = $1::uuid`,
      ),
    ]);
    for (const secret of [first, second, third, 'whsec_']) {
      expect(shown).not.toContain(secret);
      expect(kept).not.toContain(secret);
    }
    expect(kept).not.toContain(PATH_TOKEN);
    expect(await actions(id)).toEqual(['webhook.create', 'webhook.rotate', 'webhook.rotate']);
  });
});

describe('who may', () => {
  /** A valid input of every procedure for an endpoint, in the order of `NAMES`. */
  const inputs = (id: string, deliveryId: string): Record<string, unknown> => ({
    events: undefined,
    list: undefined,
    create: newEndpoint(),
    update: { id, expectedVersion: 1, name: 'Changed' },
    rotateSecret: { id },
    remove: { id },
    test: { id },
    deliveries: { endpointId: id },
    redeliver: { deliveryId },
    resume: { id },
  });

  it('nobody without the grant (FORBIDDEN) or without the key (NOT_FOUND)', async () => {
    const id = await addEndpoint(b.db);
    const all = inputs(id, newId());
    expect(Object.keys(all)).toEqual(NAMES);
    const email = `${unique('o')}@webhooks.test`;
    const off = await seedTenant({
      subdomain: unique('hookoff'),
      plan: 'standard',
      users: [email],
    });
    const session = await signInAs(email, off.host);
    const plain = testApp().as(session, off.host);
    for (const name of NAMES) {
      const res = await b.call(name, all[name], 'viewer');
      expect([name, res.status, res.data.code]).toEqual([name, 403, 'FORBIDDEN']);
      expect((await plain.call(`webhooks.${name}`, all[name])).status, name).toBe(404);
    }
    expect(await actions(id)).toEqual([]);
  });

  it('with a sign-in older than 15 minutes: neither a secret, an address nor a status', async () => {
    const { id } = await b.create();
    const paused = await addEndpoint(b.db, { status: 'paused', roleId: roleWith('none') });
    const calls: [string, Record<string, unknown>][] = [
      ['create', newEndpoint()],
      ['rotateSecret', { id }],
      ['resume', { id: paused }],
      ['update', { id, expectedVersion: 2, url: `https://${OTHER_HOST}/in` }],
      ['update', { id, expectedVersion: 3, status: 'disabled' }],
      ['update', { id, expectedVersion: 4, status: 'active' }],
    ];
    await setSignInAge(b.sessions.admin, 16);
    try {
      for (const [name, input] of calls) {
        const res = await b.call(name, input);
        expect([res.status, ...refusals(res)], name).toEqual([403, 'SIGNIN_REQUIRED fresh']);
      }
      // What sends nothing elsewhere needs none.
      await b.ok('update', {
        id,
        expectedVersion: 1,
        name: 'Old sign-in',
        events: ['record.created'],
      });
    } finally {
      await setSignInAge(b.sessions.admin, 0);
    }
    expect(await actions(id)).toEqual(['webhook.create', 'webhook.update']);
    for (const [name, input] of calls) await b.ok(name, input);
  });

  it.each(BEYOND)(
    'a role that exceeds the caller by a %s: not made, pointed elsewhere, widened or started',
    async (what) => {
      const roleId = roleWith(what);
      const id = await addEndpoint(b.db, { roleId });
      const paused = await addEndpoint(b.db, { roleId, status: 'paused' });
      const url = `https://${OTHER_HOST}/mine`;
      const wider: [string, Record<string, unknown>][] = [
        ['create', newEndpoint({ roleId })],
        ['update', { id, expectedVersion: 1, url }],
        ['update', { id, expectedVersion: 1, events: ['record.deleted'] }],
        ['update', { id, expectedVersion: 1, typeIds: null }],
        ['update', { id, expectedVersion: 1, status: 'active' }],
        ['resume', { id: paused }],
        // With the secret one signs calls of one's own to the receiver.
        ['rotateSecret', { id }],
      ];
      for (const [name, input] of wider) {
        const res = await b.call(name, input, 'clerk');
        expect(res.status, name).toBe(422);
        expect(refusals(res), name).toEqual(['roleId run_as_exceeds']);
        const [issue] = (res.data.data as { issues: { message: string }[] }).issues;
        const kinds = { field: 'hidden', action: 'action', grant: 'grant', condition: 'hidden' };
        const found = JSON.parse(issue?.message ?? '[]') as { kind: string }[];
        expect(found.map((f) => f.kind)).toContain(kinds[what]);
      }
      expect(await auditOf(b.db, id)).toEqual([]);
      expect(await endpointOf(b.db, paused)).toMatchObject({ status: 'paused' });
      // Naming it and stopping it stay possible; starting it again does not.
      for (const [expectedVersion, change] of [
        [1, { name: 'Renamed' }],
        [2, { status: 'disabled' }],
      ] as const) {
        const res = await b.call('update', { id, expectedVersion, ...change }, 'clerk');
        expect(res.status, JSON.stringify(res.data)).toBe(200);
      }
      const start = { id, expectedVersion: 3, status: 'active' };
      expect(refusals(await b.call('update', start, 'clerk'))).toEqual(['roleId run_as_exceeds']);
      await b.ok('update', start);
      // A role the clerk holds all of.
      const own = await b.call<{ id: string }>('create', newEndpoint(), 'clerk');
      expect(own.status).toBe(200);
      expect((await b.call('rotateSecret', { id: own.data.id }, 'clerk')).status).toBe(200);
    },
  );

  it('a draft or a preview as another role gives no more', async () => {
    const actor = { userId: b.ws.members.sales.userId, staffId: null, requestId: 'webhooks-test' };
    const roleId = roleWith('field');
    const pageId = newId();
    const { rev } = (await getDraft(b.db)) ?? { rev: 0 };
    // In the draft the clerk may do everything, and the endpoint's role nothing.
    await applyDraftOps(b.db, actor, {
      expectedRev: rev,
      ops: [
        { op: 'update', id: CLERK_ROLE, body: WIDE_CLERK },
        { op: 'update', id: roleId, body: { name: { en: 'field' }, grants: {}, rules: {} } },
        pageOp(pageId, 'x_webhook_page'),
      ] as never,
    });
    const id = await addEndpoint(b.db, { roleId });
    const paused = await addEndpoint(b.db, { roleId, status: 'paused' });
    const url = `https://${OTHER_HOST}/mine`;
    const live = { 'x-config-preview': 'live' };
    const asAdmin = { ...live, 'x-config-preview-roles': ROLE_IDS.admin };
    // The previews are honoured: they draw the draft's page, and the one as a role holds it.
    expect(await clerkConfig({})).toEqual({ drawn: false, held: [CLERK_ROLE] });
    for (const [headers, held] of [
      [{ 'x-config-preview': '1' }, CLERK_ROLE],
      [live, CLERK_ROLE],
      [asAdmin, ROLE_IDS.admin],
    ] as const) {
      expect(await clerkConfig(headers)).toEqual({ drawn: true, held: [held] });
      for (const [name, input] of [
        ['create', newEndpoint({ roleId })],
        ['update', { id, expectedVersion: 1, url }],
        ['resume', { id: paused }],
      ] as const) {
        const res = await b.call(name, input, 'clerk', headers);
        expect(refusals(res), `${name} ${JSON.stringify(headers)}`).toEqual([
          'roleId run_as_exceeds',
        ]);
      }
    }
    expect([...(await auditOf(b.db, id)), ...(await auditOf(b.db, paused))]).toEqual([]);

    /** Whether the clerk's configuration has the draft's page, and the roles it is drawn for. */
    async function clerkConfig(headers: Record<string, string>) {
      const { host } = b.ws;
      const res = await testApp().fetch(
        new Request(`https://${host}/api/rpc/config/resolved`, {
          method: 'POST',
          headers: {
            origin: `https://${host}`,
            'content-type': 'application/json',
            cookie: b.sessions.clerk.cookie,
            ...headers,
          },
          body: '{}',
        }),
      );
      expect(res.status).toBe(200);
      const { config } = ((await res.json()) as { json: { config: Resolved } }).json;
      return { drawn: config.pages.some((p) => p.id === pageId), held: config.heldRoleIds };
    }
  });

  it('no support session makes, changes, rotates or starts an endpoint', async () => {
    const { userId } = b.ws.members.admin;
    const handoff = await redeemedSupportHandoff(userId, b.ws.tenantId);
    const { setCookie } = await createSupportSession(
      userId,
      b.ws.tenantId,
      handoff.id,
      handoff.staffId,
    );
    const support = { cookie: setCookie.split(';')[0] as string };
    const id = await addEndpoint(b.db, { status: 'paused', roleId: roleWith('none') });
    const all = inputs(id, newId());
    for (const name of ['create', 'update', 'rotateSecret', 'resume']) {
      const res = await b.call(name, all[name], support);
      expect([name, res.status, res.data.code]).toEqual([name, 403, 'FORBIDDEN']);
      expect(JSON.stringify(res.data)).not.toContain('whsec_');
    }
    // Before any other check: also for an endpoint there is not.
    expect((await b.call('update', inputs(newId(), newId()).update, support)).status).toBe(403);
    expect(await auditOf(b.db, id)).toEqual([]);
    expect(await auditOf(b.db, (all.create as { id: string }).id)).toEqual([]);
    const items = await b.call<{ items: Item[] }>('list', undefined, support);
    expect(items.data.items).toMatchObject([{ id, status: 'paused', version: 1 }]);
  });
});
