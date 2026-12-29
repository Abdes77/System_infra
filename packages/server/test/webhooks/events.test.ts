// The events of the outgoing webhooks (design part 9, 2.17, 4.3): the registry (one definition per
// topic, what can be subscribed to, the fan-out's subscriptions, also for an event defined later
// and after the job registry was emptied) and the payload of each event, made by the record store
// of a role that sees the record, one that does not, one with a hidden field, and the rules for a
// deleted record. The topics are an allow-list: one that was not defined here is not offered, not
// taken by `create` or `update`, and never delivered.
import type { ConfigObject } from '@erp/config';
import { type Json, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { jobByName, subscribersOf } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import type { RecordRow, RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import {
  defineWebhookEvent,
  removeWebhookEventForTests,
  WEBHOOKS_FANOUT_JOB,
  type WebhookEventDef,
  webhookEvent,
  webhookEvents,
} from '../../src/webhooks/events.ts';
import { webhookText } from '../../src/webhooks/text.ts';
import { principalOf, type RunPrincipal } from '../../src/workflows/principal.ts';
import { grantFeatures, inChange } from '../inbox/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import {
  newEndpoint,
  refusals,
  type WebhookBench,
  webhookBench,
} from '../procedures/webhooks-support.ts';
import { withoutIds } from '../without-ids.ts';
import { deliveriesOf, jobContext } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const role = (n: number, key: string, rules: unknown): ConfigObject =>
  ({
    id: `0190f300-0000-7000-8000-00000009e0${n}`,
    kind: 'role',
    key: `x_wh_ev_${key}`,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as ConfigObject;

const ROLES = {
  sees: role(11, 'sees', { [DEAL]: { read: { allow: true } } }),
  blind: role(12, 'blind', { [COMPANY]: { read: { allow: true } } }),
  hidden: role(13, 'hidden', {
    [DEAL]: { read: { allow: true }, fields: { [AMOUNT]: 'hidden' } },
  }),
  leads: role(14, 'leads', {
    [DEAL]: {
      read: {
        allow: true,
        when: {
          v: 1,
          root: { op: 'eq', left: { field: STAGE }, right: { value: 'lead' } },
        },
      },
    },
  }),
  linked: role(15, 'linked', {
    [COMPANY]: { read: { allow: true } },
    [DEAL]: {
      read: {
        allow: true,
        when: { v: 1, root: { op: 'empty', arg: { field: 'id' } } },
        via: [{ field: objectOf('field', 'company', DEAL).id }],
      },
    },
  }),
};
type RoleName = keyof typeof ROLES;

const LATE = 'webhooktest.late';
let ws: Workspace;
let admin: RecordStore;
const principals = {} as Record<RoleName, RunPrincipal>;

beforeAll(async () => {
  ws = await crmWorkspace('standard', Object.values(ROLES));
  await grantFeatures(ws.tenantId, ['webhooks.core']);
  admin = (
    await principalOf(
      ws.db,
      { kind: 'user', userId: ws.members.admin.userId, roleId: null },
      'webhook-events-test',
    )
  ).store;
  for (const name of Object.keys(ROLES) as RoleName[]) {
    principals[name] = await principalOf(
      ws.db,
      { kind: 'role', userId: null, roleId: ROLES[name].id },
      'webhook-events-test',
    );
  }
}, 60_000);

afterAll(() => {
  removeWebhookEventForTests(LATE);
  resetJobs();
});

const fanoutTakes = (topic: string) =>
  subscribersOf(topic).some((job) => job.name === WEBHOOKS_FANOUT_JOB);

const lateEvent: WebhookEventDef = {
  topic: LATE,
  feature: 'core',
  labelKey: 'event.record.created',
  subject: () => null,
  payload: async () => ({}),
};

describe('the registry', () => {
  it('holds the four events, each with a feature and a name in the catalog', () => {
    expect(webhookEvents().map((e) => [e.topic, e.feature, e.subscribable !== false])).toEqual([
      ['record.created', 'core', true],
      ['record.updated', 'core', true],
      ['record.deleted', 'core', true],
      ['webhook.test', 'webhooks.core', false],
    ]);
    expect(webhookEvents().map((e) => webhookText(e.labelKey))).toEqual([
      'Record created',
      'Record updated',
      'Record deleted',
      'Test event',
    ]);
    expect(() => webhookText('event.none')).toThrow('no text');
    expect(webhookEvent('record.created')?.topic).toBe('record.created');
    expect(webhookEvent('record.other')).toBeUndefined();
  });

  it('refuses a topic defined twice and one that is not exact', () => {
    const before = webhookEvents().length;
    expect(() => defineWebhookEvent({ ...lateEvent, topic: 'record.created' })).toThrow(
      'already defined',
    );
    expect(() => defineWebhookEvent({ ...lateEvent, topic: 'record.*' })).toThrow('exact');
    expect(() => defineWebhookEvent({ ...lateEvent, topic: '' })).toThrow('exact');
    expect(webhookEvents()).toHaveLength(before);
  });

  it('subscribes the fan-out to what can be subscribed to, later definitions included', () => {
    resetJobs();
    registerServerJobs();
    for (const topic of ['record.created', 'record.updated', 'record.deleted']) {
      expect(fanoutTakes(topic), topic).toBe(true);
    }
    expect(fanoutTakes('webhook.test')).toBe(false);
    expect(fanoutTakes(LATE)).toBe(false);
    defineWebhookEvent(lateEvent);
    expect(fanoutTakes(LATE)).toBe(true);

    resetJobs();
    expect(fanoutTakes('record.created')).toBe(false);
    registerServerJobs();
    registerServerJobs();
    for (const topic of ['record.created', 'record.updated', 'record.deleted', LATE]) {
      expect(subscribersOf(topic).filter((j) => j.name === WEBHOOKS_FANOUT_JOB)).toHaveLength(1);
    }
    expect(fanoutTakes('webhook.test')).toBe(false);
  });
});

const payloadOf = (
  topic: string,
  as: RoleName,
  payload: Json,
  deliveredBefore: () => Promise<boolean> = async () => {
    throw new Error('deliveredBefore was asked');
  },
): Promise<Json | null> => {
  const def = webhookEvent(topic);
  if (!def) throw new Error(`no event ${topic}`);
  return def.payload({
    store: principals[as].store,
    policy: principals[as].policy,
    typeKeyOf: (id) => (id === DEAL ? 'deal' : null),
    deliveredBefore,
    event: { id: newId(), topic, payload },
  });
};
const eventOf = (row: RecordRow): Json => ({ typeId: DEAL, id: row.id, version: row.version });
const newDeal = (stage = 'lead') =>
  admin.create(DEAL, {
    values: { [NAME]: 'Hooked', [STAGE]: stage, [AMOUNT]: { amount: 4200, currency: 'EUR' } },
  });

describe('subject', () => {
  it('is the record a record event names, and null for a payload that names none', () => {
    const id = newId();
    for (const topic of ['record.created', 'record.updated', 'record.deleted']) {
      const subject = (payload: Json) => webhookEvent(topic)?.subject(payload);
      expect(subject({ typeId: DEAL, id, version: 1 })).toEqual({ typeId: DEAL, recordId: id });
      for (const bad of [null, 'x', [], {}, { typeId: DEAL }, { typeId: 'deal', id }]) {
        expect(subject(bad as Json)).toBeNull();
      }
    }
    expect(webhookEvent('webhook.test')?.subject({ endpointId: id, name: 'A' })).toBeNull();
  });
});

describe('the payload of a saved record', () => {
  it.each(['record.created', 'record.updated'])(
    '%s: the record as the role reads it now',
    async (topic) => {
      const row = await newDeal();
      const now = await admin.update(DEAL, row.id, {
        expectedVersion: row.version,
        values: { [NAME]: 'Renamed' },
      });
      // The event is of version 1; the values are those of the delivery's time.
      const data = await payloadOf(topic, 'sees', eventOf(row));
      expect(data).toEqual({
        typeId: DEAL,
        typeKey: 'deal',
        id: row.id,
        version: now.version,
        record: await principals.sees.store.get(DEAL, row.id),
      });
      expect((data as { record: RecordRow }).record.values).toMatchObject({
        [NAME]: 'Renamed',
        [AMOUNT]: { amount: 4200, currency: 'EUR' },
      });

      const partial = (await payloadOf(topic, 'hidden', eventOf(row))) as unknown as {
        record: RecordRow;
      };
      expect(partial.record.values[NAME]).toBe('Renamed');
      expect(JSON.stringify(partial)).not.toContain(AMOUNT);
      expect(withoutIds(JSON.stringify(partial))).not.toContain('4200');

      expect(await payloadOf(topic, 'blind', eventOf(row))).toBeNull();
    },
  );

  it('is null for a record outside the role, one that is gone and a type nobody has', async () => {
    const won = await newDeal('won');
    expect(await payloadOf('record.updated', 'leads', eventOf(won))).toBeNull();
    expect(await payloadOf('record.updated', 'sees', { typeId: DEAL, id: newId() })).toBeNull();
    expect(await payloadOf('record.updated', 'sees', { typeId: newId(), id: won.id })).toBeNull();
    expect(await payloadOf('record.updated', 'sees', {})).toBeNull();
    const store = {
      get: async () => {
        throw new Error('database gone');
      },
    } as unknown as RecordStore;
    // Any other error is not "not visible": it goes to the job, which runs again.
    await expect(
      webhookEvent('record.created')?.payload({
        store,
        policy: principals.sees.policy,
        typeKeyOf: () => 'deal',
        deliveredBefore: async () => true,
        event: { id: newId(), topic: 'record.created', payload: eventOf(won) },
      }),
    ).rejects.toThrow('database gone');
  });
});

describe('the payload of a deleted record', () => {
  let gone: Json;
  let told: Json;
  beforeAll(async () => {
    const row = await newDeal();
    await admin.remove(DEAL, row.id, { expectedVersion: row.version });
    gone = { typeId: DEAL, id: row.id, version: row.version + 1 };
    told = { typeId: DEAL, typeKey: 'deal', id: row.id };
  });

  it('a role without read on the type is told nothing', async () => {
    expect(await payloadOf('record.deleted', 'blind', gone, async () => true)).toBeNull();
  });

  it('a role that reads every record of the type is told which one, by id only', async () => {
    expect(await payloadOf('record.deleted', 'sees', gone)).toEqual(told);
    expect(await payloadOf('record.deleted', 'hidden', gone)).toEqual(told);
  });

  it('a role with a condition or a link rule is told only of a record it received before', async () => {
    for (const as of ['leads', 'linked'] as const) {
      expect(await payloadOf('record.deleted', as, gone, async () => false), as).toBeNull();
      expect(await payloadOf('record.deleted', as, gone, async () => true), as).toEqual(told);
    }
  });

  it('a type that is no longer configured and a payload without a record tell nothing', async () => {
    const other = { typeId: newId(), id: newId(), version: 2 };
    expect(await payloadOf('record.deleted', 'sees', other, async () => true)).toBeNull();
    expect(await payloadOf('record.deleted', 'sees', {}, async () => true)).toBeNull();
  });
});

it('the payload of webhook.test names the endpoint', async () => {
  const endpointId = newId();
  expect(
    await payloadOf('webhook.test', 'blind', { endpointId, name: 'Books', url: 'https://x.test' }),
  ).toEqual({ endpointId, name: 'Books' });
  expect(await payloadOf('webhook.test', 'blind', { endpointId })).toBeNull();
});

describe('the topics are an allow-list', () => {
  const OFFERED = ['record.created', 'record.updated', 'record.deleted'];
  // Events of the outbox that nobody defined with `defineWebhookEvent`. The first two come with
  // part 47 (personal data): they must never leave the workspace.
  const UNDEFINED = [
    'personal.changed',
    'personal.swept',
    'config.published',
    'webhook.pause',
    'webhooktest.undefined',
  ];
  let b: WebhookBench;

  beforeAll(async () => {
    removeWebhookEventForTests(LATE);
    b = await webhookBench();
  }, 60_000);

  afterAll(async () => {
    await b?.close();
  }, 30_000);

  it('webhooks.events offers the defined topics and no other', async () => {
    const { events } = await b.ok<{ events: { topic: string }[] }>('events');
    expect(events.map((e) => e.topic)).toEqual(OFFERED);
    for (const topic of UNDEFINED) {
      expect(webhookEvent(topic), topic).toBeUndefined();
      expect(fanoutTakes(topic), topic).toBe(false);
    }
  });

  it.each(UNDEFINED)('create and update refuse %s, also beside a defined one', async (topic) => {
    const { id } = await b.create();
    for (const events of [[topic], ['record.updated', topic]]) {
      const made = await b.call('create', newEndpoint({ events }));
      expect([made.status, ...refusals(made)]).toEqual([422, 'events unknown_event']);
      const changed = await b.call('update', { id, expectedVersion: 1, events });
      expect([changed.status, ...refusals(changed)]).toEqual([422, 'events unknown_event']);
    }
    const { items } = await b.ok<{ items: { id: string; events: string[] }[] }>('list');
    expect(items.map((i) => [i.id, i.events])).toEqual([[id, ['record.updated']]]);
    await b.clear();
  });

  it('gives no delivery and no call for one, even when the row of an endpoint names it', async () => {
    const recordId = await b.deal('lead');
    await b.clear();
    // No procedure writes such a row: it stands for one that came another way.
    const endpointId = await b.endpoint({ events: [...UNDEFINED, 'record.updated'] });
    const payload = { typeId: DEAL, id: recordId, endpointId };
    const ids = await inChange(b.db, async (tx) => {
      const written: string[] = [];
      for (const topic of UNDEFINED) written.push(await writeEvent(tx, { topic, payload }));
      return written;
    });
    await b.run();
    // The job itself refuses them too, should something subscribe it to more than it takes.
    const job = jobByName(WEBHOOKS_FANOUT_JOB);
    if (!job) throw new Error('webhooks.fanout is not registered');
    for (const [i, topic] of UNDEFINED.entries()) {
      const event = { id: ids[i] as string, topic, payload, createdAt: new Date() };
      await job.handler(jobContext(b.db, job.name, event));
    }
    await b.run();
    expect(await deliveriesOf(b.db)).toEqual([]);
    expect(b.receiver.received).toEqual([]);

    // Control: a defined event reaches the same endpoint.
    await b.updateDeal(recordId);
    await b.run();
    expect(await deliveriesOf(b.db)).toMatchObject([
      { endpointId, topic: 'record.updated', recordId, status: 'delivered' },
    ]);
    expect(b.receiver.received).toHaveLength(1);
  });
});
