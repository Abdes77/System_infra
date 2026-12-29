// The mail about a paused webhook (design part 9, 2.19; contract section 7, "Pause alert"): one
// per administrator of the workspace and pause, whatever made the pause, also in a trial; a retry
// of the event sends no second copy. The mail names the endpoint, its host and the reason, never
// the path of the address, a secret or anything of a record.
import { OUTBOX_SOURCE, type OutboxDelivery, type OutboxHandler } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { registerOutboxHandlers } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type EmailMessage, readFakeInboxSince, sendEmail } from '../../src/adapters/email.ts';
import { outboxHandlers } from '../../src/cron.ts';
import { dropTenant, messageRows, setLimits } from '../email/tenant-support.ts';
import { DEAL, NAME, ROLE_IDS, STAGE } from '../procedures/support.ts';
import {
  clearEndpoints,
  type DeliverBench,
  deliverBench,
  eventsOf,
  patchRow,
  queueDelivery,
  runDirectly,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

// The send to these addresses fails once, as a provider that does not answer would.
const failing = vi.hoisted(() => new Set<string>());
// The provider refuses these for good, each time.
const refused = vi.hoisted(() => ({ addresses: new Set<string>(), times: 0 }));
vi.mock('../../src/adapters/email.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/email.ts')>();
  return {
    ...real,
    sendEmail: (message: EmailMessage) => {
      if (refused.addresses.has(message.to)) {
        refused.times += 1;
        return Promise.reject(new real.EmailSendError('injected', false, 'invalid_to'));
      }
      return failing.delete(message.to)
        ? Promise.reject(new real.EmailSendError('injected', true, 'network_error'))
        : real.sendEmail(message);
    },
  };
});

const RECORD_NAME = 'Deal-name-that-no-mail-may-hold';
const PATH = 'path-token-9f2c';

const alertHandler = outboxHandlers['webhook.pause'] as OutboxHandler;

/** Only mail written since is read: the inbox holds that of all the run's files. */
const since = Date.now();
let b: DeliverBench;
let recordId: string;
/** The addresses of the two administrators, and of the three other members. */
let admins: string[];
let others: string[];

beforeAll(async () => {
  b = await deliverBench();
  registerOutboxHandlers({ 'webhook.pause': alertHandler });
  const { members, mover } = b.ws;
  const actor = { userId: null, staffId: null, requestId: newId() };
  await setUserRoles(b.db, actor, members.sales.userId, [ROLE_IDS.admin]);
  admins = [members.admin.email, members.sales.email];
  others = [members.viewer.email, members.limited.email, mover.email];
  // The whole file runs in a trial: no external mail leaves this workspace.
  await setLimits(b.ws.tenantId, { 'email.external': 0 });
  recordId = (await b.deals.create(DEAL, { values: { [NAME]: RECORD_NAME, [STAGE]: 'lead' } })).id;
  await b.run();
}, 90_000);

afterEach(async () => {
  failing.clear();
  refused.addresses.clear();
  b.receiver.reset();
  await clearEndpoints(b.db);
});

afterAll(async () => {
  const tenantId = b?.ws.tenantId;
  await b?.close();
  await dropTenant(tenantId);
}, 60_000);

/** An endpoint whose address has a path of its own. */
async function endpoint(name: string, input: Parameters<DeliverBench['endpoint']>[0] = {}) {
  const id = await b.endpoint({ name, ...input });
  await patchRow(b.db, 'webhook_endpoints', id, `url = 'https://hooks.example.test/${PATH}'`);
  return id;
}

/** The mails about the endpoint `name` to one address. */
const mailsTo = async (address: string, name: string) =>
  (await readFakeInboxSince(address, since)).filter((m) => m.text.includes(`"${name}"`));
const countFor = async (addresses: string[], name: string) =>
  Promise.all(addresses.map(async (a) => (await mailsTo(a, name)).length));

/** Ten deliveries of the endpoint that each make their last call and fail. */
async function failTen(endpointId: string) {
  b.receiver.answerWith(...Array<number>(10).fill(500));
  for (let i = 0; i < 10; i += 1) {
    await queueDelivery(b.db, { endpointId, typeId: DEAL, recordId, attempts: 6 });
  }
  return b.run();
}

/** The outbox event of the endpoint's pause, as the handler gets it. */
async function pauseEvent(endpointId: string): Promise<OutboxDelivery> {
  const [row] = await b.db.read((tx) =>
    tx.query<{ id: string; payload: OutboxDelivery['payload'] }>(
      `select o.id::text as id, o.payload from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.topic = 'webhook.pause'
          and o.payload->>'endpointId' = $2`,
      [tx.tenantId, endpointId],
    ),
  );
  if (!row) throw new Error(`no pause event of ${endpointId}`);
  return { ...row, tenantId: b.ws.tenantId, topic: 'webhook.pause', attempts: 1 };
}
const handle = (event: OutboxDelivery) => alertHandler(event);

describe('a pause after ten failures', () => {
  it('mails each administrator once, in a trial too, and no other member', async () => {
    // The control of the trial: external mail of this workspace is held.
    const external = await sendEmail({
      to: `outside-${newId()}@example.test`,
      subject: 'x',
      html: 'x',
      text: 'x',
      tenant: { id: b.ws.tenantId, audience: 'external', kind: 'workflow' },
    });
    expect(external.status).toBe('held');

    const endpointId = await endpoint('Stock sync');
    await failTen(endpointId);
    expect(await countFor(admins, 'Stock sync')).toEqual([1, 1]);
    expect(await countFor(others, 'Stock sync')).toEqual([0, 0, 0]);

    const rows = (await messageRows(b.ws.tenantId)).filter((r) => r.ref_id === endpointId);
    expect(rows).toHaveLength(2);
    const event = await pauseEvent(endpointId);
    for (const [at, userId] of [b.ws.members.admin, b.ws.members.sales]
      .map((m) => m.userId)
      .entries()) {
      expect(rows.find((r) => r.recipient === admins[at])).toMatchObject({
        kind: 'webhook.alert',
        audience: 'member',
        ref_kind: 'webhook',
        status: 'sent',
        idempotency_key: `webhook.pause:${event.id}:${userId}`,
      });
    }

    const [mail] = await mailsTo(admins[0] as string, 'Stock sync');
    const all = `${mail?.subject}\n${mail?.html}\n${mail?.text}`;
    expect(mail?.text).toContain('hooks.example.test');
    expect(mail?.text).toContain('deliveries in a row failed');
    expect(mail?.text).toContain('then resume the webhook');
    for (const secret of [PATH, b.receiver.secret, 'whsec_', RECORD_NAME, recordId]) {
      expect(all).not.toContain(secret);
    }
    expect(all).not.toContain('href=');

    // The event again, as a retry of the outbox gives it: no second copy.
    await handle(event);
    await handle(event);
    expect(await countFor(admins, 'Stock sync')).toEqual([1, 1]);
  });

  it('tries every administrator; the retry sends only what did not go out', async () => {
    const endpointId = await endpoint('Ledger');
    failing.add(admins[0] as string);
    // The job fails on the first administrator, still mails the second, and is run again.
    const ran = await failTen(endpointId);
    expect(ran.filter((r) => r.job === 'on.webhook.pause').map((r) => r.outcome)).toEqual([
      'failed',
      'done',
    ]);
    expect(await countFor(admins, 'Ledger')).toEqual([1, 1]);
    const event = await pauseEvent(endpointId);
    failing.add(admins[1] as string);
    await expect(handle(event)).rejects.toThrow('1 of 2 emails failed');
    expect(await countFor(admins, 'Ledger')).toEqual([1, 1]);
  });
});

describe('an administrator whose address the provider refuses for good', () => {
  it('gets no mail and keeps the others from none; the event is over', async () => {
    const id = await endpoint('Refused');
    refused.addresses.add(admins[0] as string);
    const ran = await failTen(id);
    expect(ran.filter((r) => r.job === 'on.webhook.pause').map((r) => r.outcome)).toEqual(['done']);
    expect(refused.times).toBe(1);
    expect(await countFor(admins, 'Refused')).toEqual([0, 1]);
  });
});

describe('a pause for a role that is gone', () => {
  it('several deliveries that find it at the same time give one mail per administrator', async () => {
    const endpointId = await endpoint('Orphaned', { roleId: newId() });
    const jobs = [];
    for (let i = 0; i < 4; i += 1) {
      jobs.push(await queueDelivery(b.db, { endpointId, typeId: DEAL, recordId }));
    }
    await Promise.all(jobs.map((j) => runDirectly(b.db, j.jobId, { deliveryId: j.id })));
    await b.run();
    expect(await eventsOf(b.db, 'webhook.pause', endpointId)).toEqual([
      { endpointId, reason: 'role_gone' },
    ]);
    expect(await countFor(admins, 'Orphaned')).toEqual([1, 1]);
    expect(await countFor(others, 'Orphaned')).toEqual([0, 0, 0]);
    const [mail] = await mailsTo(admins[1] as string, 'Orphaned');
    expect(mail?.text).toContain('the role this webhook reads data with no longer exists');
    expect(mail?.text).toContain('restore that role');
    expect(mail?.text).not.toContain(PATH);
    expect(b.receiver.received).toEqual([]);
  });
});

describe('an event with nothing to tell', () => {
  it('sends nothing for an endpoint removed meanwhile, and refuses a broken payload', async () => {
    const before = (await messageRows(b.ws.tenantId)).length;
    const event = { id: newId(), tenantId: b.ws.tenantId, topic: 'webhook.pause', attempts: 1 };
    await handle({ ...event, payload: { endpointId: newId(), reason: 'failing' } });
    await expect(handle({ ...event, payload: { endpointId: newId() } })).rejects.toThrow(
      'names no endpoint and reason',
    );
    await expect(handle({ ...event, payload: { reason: 'failing' } })).rejects.toThrow(
      'names no endpoint and reason',
    );
    expect(await messageRows(b.ws.tenantId)).toHaveLength(before);
  });
});
