// What the independent review at the closing of T09E asked and no test answered. One workspace:
//
// 1. An endpoint whose role has tag rules (design part 12, 2.12). A role may hide every field
//    that carries a tag, by `tagRules` or by `tags` on a type rule, and main expands those rules
//    with the published schema. Both sides of an endpoint must judge the role as it is applied:
//    the call (what the receiver is sent) and the delegation check (who may have an endpoint act
//    as the role). A field tagged later is hidden from the next call, the endpoint untouched.
// 2. The person who made an endpoint loses the grant `manageMembers`. An endpoint is bound to a
//    role, not to its maker (design part 9, 2.21: "given like a key"): the maker reaches it
//    through no procedure any more, as soon as the request path reads their roles again
//    (permissions.md 7.5: at most 30 seconds in a process that had them cached; the app of that
//    case caches nothing), and the endpoint goes on sending what its role may see until an
//    administrator stops it.
// 3. A delivery in flight while the workspace's database is read-only for a move
//    (`TenantMovingError` of `@erp/db`, never retried by the database layer). The job has no
//    handling of its own for it: the runner queues it again after 30 seconds, which uses no
//    attempt of the job (TS6DS07e). Refused at the claim: no call, no attempt used. Refused when
//    the answer is saved: the call was made, its answer is lost, and the next run waits for the
//    time the claim set, then calls once more with the same `webhook-id`. Refused for long: the
//    delivery stays queued without a call, and the cleanup leaves it alone. Had its job failed for
//    good, the cleanup would end it as `stuck`, and a person can send it again.
// 4. A delivery row that names a topic nobody defined with `defineWebhookEvent` (`personal.changed`
//    and `personal.swept` of part 47 among them), with its event still in the outbox and a record
//    its role reads: the job ends it without a call. The fan-out and the procedures refuse such
//    a topic already (../webhooks/events.test.ts); this is the last place it could leave from.
// 5. The workspace's own host in another spelling (upper case, a dot at its end): refused as the
//    plain one is, when an endpoint is made and when it is moved.
//
// This file is outside the folder of the acceptance suite `webhooks` on purpose
// (docs/DECISIONS.md, "T09E closing review").
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import {
  failEvent,
  registerPreCommitCheck,
  TenantMovingError,
  writeEvent,
  writePointer,
} from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { webhooksCleanupRun } from '../../src/jobs/webhooks-cleanup.ts';
import { type TestSession, testApp } from '../../src/testing.ts';
import { WEBHOOKS_DELIVER_JOB } from '../../src/webhooks/deliver.ts';
import { redeliver } from '../../src/webhooks/store.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { grantFeatures, inChange } from '../inbox/support.ts';
import { HOOK_HOST, OTHER_HOST } from '../webhooks/receiver.ts';
import {
  addEndpoint,
  clearEndpoints,
  type DeliverBench,
  deliverBench,
  deliveriesOf,
  endpointOf,
  jobContext,
  makeDue,
  newDelivery,
  outcomesOf,
  patchRow,
  queueDelivery,
} from '../webhooks/support.ts';
import { withoutIds } from '../without-ids.ts';
import { DEAL, NAME, STAGE } from './support.ts';
import { auditOf, newEndpoint, ownerRows, refusals } from './webhooks-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const HOUR = 3_600_000;
const id = (n: number) => `0190f300-0000-7000-8000-0000009e41${String(n).padStart(2, '0')}`;
/** Tagged `financial`. */
const MARGIN = id(1);
/** Computed from the margin: it carries the margin's tag without having one of its own. */
const DOUBLE = id(2);
/** Without a tag until a case gives it one. */
const BONUS = id(3);

const en = (text: string) => ({ en: text });
const read = { allow: true };
const number = (fieldId: string, key: string, order: number, more: Record<string, unknown> = {}) =>
  ({
    id: fieldId,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: DEAL, type: 'number', name: en(key), order, ...more },
  }) as unknown as ConfigObject;
const role = (roleId: string, key: string, body: Record<string, unknown>) =>
  ({
    id: roleId,
    kind: 'role',
    key,
    rev: 1,
    body: { name: en(key), grants: {}, rules: { [DEAL]: { read } }, ...body },
  }) as unknown as ConfigObject;

const hideFinancial = { tagRules: { financial: 'hidden' } };
/** The caller: manages the members and reads every deal, never a financial field. */
const TAGGED_ADMIN = id(10);
/** Endpoint roles that hide the financial fields: for the whole role, and on the type's rule. */
const BY_ROLE_TAG = id(11);
const BY_TYPE_TAG = id(12);
/** Endpoint roles that show them: locked only, and without any rule about them. */
const LOCKED = id(13);
const OPEN = id(14);

const objects = [
  number(MARGIN, 'x_hook_margin', 900, { tags: ['financial'] }),
  number(DOUBLE, 'x_hook_double', 910, { computed: { formula: 'x_hook_margin * 2' } }),
  number(BONUS, 'x_hook_bonus', 920),
  role(TAGGED_ADMIN, 'x_hook_tagged_admin', { grants: { manageMembers: true }, ...hideFinancial }),
  role(BY_ROLE_TAG, 'x_hook_by_role_tag', hideFinancial),
  role(BY_TYPE_TAG, 'x_hook_by_type_tag', {
    rules: { [DEAL]: { read, tags: { financial: 'hidden' } } },
  }),
  role(LOCKED, 'x_hook_locked', { tagRules: { financial: 'readonly' } }),
  role(OPEN, 'x_hook_open', {}),
];

interface Sent {
  data: { id: string; record: { values: Record<string, unknown> } };
}
interface Answer {
  status: number;
  data: Record<string, unknown>;
}

let b: DeliverBench;
let recordId: string;
let stopCheck: (() => void) | null = null;

const actor = () => ({
  userId: b.ws.members.admin.userId,
  staffId: null,
  requestId: 'webhooks-closing-test',
});
/** The administrator's record store on the configuration as it is published now. */
const deals = async () =>
  (await principalOf(b.db, { kind: 'user', userId: actor().userId, roleId: null }, 'closing-test'))
    .store;
const call = async (session: TestSession, name: string, input: unknown): Promise<Answer> =>
  (await testApp().as(session, b.ws.host).call(`webhooks.${name}`, input)) as Answer;
/** The template's administrator: every right on deals, every field. */
const owner = () => b.ws.members.admin.session;
/** Holds `TAGGED_ADMIN` only. */
const tagged = () => b.ws.members.sales.session;
const setTaggedRoles = (roleIds: string[]) =>
  setUserRoles(b.db, actor(), b.ws.members.sales.userId, roleIds);
/** An endpoint of the role, whose calls go to a path of its own. */
const endpointFor = (roleId: string, path: string) =>
  newEndpoint({ roleId, url: `https://${HOOK_HOST}/in/${path}` });
/** Changes the deal and runs the jobs. */
async function changeDeal(): Promise<void> {
  const store = await deals();
  const row = await store.get(DEAL, recordId);
  await store.update(DEAL, recordId, {
    expectedVersion: row?.version as number,
    values: { [NAME]: `Tagged ${row?.version}` },
  });
  await b.run();
}
/** Changes the deal, and answers what each path was then sent of the record. */
async function sentAfterChange(): Promise<Map<string, string[]>> {
  b.receiver.reset();
  await changeDeal();
  return new Map(
    b.receiver.received.map((r) => {
      const { data } = r.json as Sent;
      expect(data.id).toBe(recordId);
      return [r.path.split('/').at(-1) as string, Object.keys(data.record.values)];
    }),
  );
}

beforeAll(async () => {
  b = await deliverBench(objects);
  await grantFeatures(b.ws.tenantId, ['records.formulas']);
  await setTaggedRoles([TAGGED_ADMIN]);
  const row = await (await deals()).create(DEAL, {
    values: { [NAME]: 'Tagged', [STAGE]: 'lead', [MARGIN]: 4321, [BONUS]: 77 },
  });
  recordId = row.id;
  await b.run();
}, 60_000);

afterEach(async () => {
  stopCheck?.();
  stopCheck = null;
  b.receiver.reset();
  await clearEndpoints(b.db);
  await ownerRows(b.db, 'delete from tenant.webhook_deliveries where tenant_id = $1::uuid');
});

afterAll(async () => {
  await b?.close();
}, 30_000);

describe('the call of an endpoint whose role has tag rules', () => {
  it('holds no field the tag rule hides, nor one computed from it; a role without the rule gets both', async () => {
    // The record has the values: the administrator reads them.
    const seen = await (await deals()).get(DEAL, recordId);
    expect(seen?.values).toMatchObject({ [MARGIN]: 4321, [DOUBLE]: 8642, [BONUS]: 77 });
    for (const [roleId, path] of [
      [BY_ROLE_TAG, 'role-tag'],
      [BY_TYPE_TAG, 'type-tag'],
      [LOCKED, 'locked'],
      [OPEN, 'open'],
    ] as const) {
      const made = await call(owner(), 'create', endpointFor(roleId, path));
      expect(made.status, `${path} ${JSON.stringify(made.data)}`).toBe(200);
    }
    const sent = await sentAfterChange();
    expect([...sent.keys()].sort()).toEqual(['locked', 'open', 'role-tag', 'type-tag']);
    for (const hidden of ['role-tag', 'type-tag']) {
      expect(sent.get(hidden), hidden).toEqual(expect.arrayContaining([NAME, BONUS]));
      expect(sent.get(hidden), hidden).not.toContain(MARGIN);
      expect(sent.get(hidden), hidden).not.toContain(DOUBLE);
    }
    // `readonly` locks a field, it does not hide it.
    for (const shown of ['locked', 'open']) {
      expect(sent.get(shown), shown).toEqual(expect.arrayContaining([NAME, MARGIN, DOUBLE, BONUS]));
    }
    // Nothing of the hidden values in any byte of the calls to the two hiding endpoints.
    for (const r of b.receiver.received) {
      if (!/(role|type)-tag$/.test(r.path)) continue;
      expect(withoutIds(r.body)).not.toContain('4321');
      expect(withoutIds(r.body)).not.toContain('8642');
      expect(r.body).not.toContain(MARGIN);
      expect(r.body).not.toContain(DOUBLE);
    }
  });

  it('loses a field at the next call once the field is given the tag, the endpoint untouched', async () => {
    const made = await call(owner(), 'create', endpointFor(BY_ROLE_TAG, 'later'));
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    expect((await sentAfterChange()).get('later')).toContain(BONUS);

    const tag = async (tags: string[] | undefined) => {
      const { rev } = (await getDraft(b.db)) ?? { rev: 0 };
      const body = { ...(number(BONUS, 'x_hook_bonus', 920, tags ? { tags } : {}).body as object) };
      await applyDraftOps(b.db, actor(), {
        expectedRev: rev,
        ops: [{ op: 'update', id: BONUS, body }] as never,
      });
      const draft = await getDraft(b.db);
      if (!draft) throw new Error('no draft');
      await publish(b.db, actor(), { baseVersion: draft.baseVersion, expectedRev: draft.rev });
    };
    await tag(['financial']);
    try {
      const after = (await sentAfterChange()).get('later');
      expect(after).toContain(NAME);
      expect(after).not.toContain(BONUS);
      expect(after).not.toContain(MARGIN);
      expect(b.receiver.received.at(-1)?.body).not.toContain(BONUS);
    } finally {
      await tag(undefined);
    }
    expect((await sentAfterChange()).get('later')).toContain(BONUS);
  });
});

describe('who may have an endpoint act as a role with tag rules', () => {
  const issuesOf = (res: Answer): { kind: string; typeId?: string; fieldId?: string }[] => {
    const [issue] = ((res.data.data as { issues?: { message?: string }[] })?.issues ?? []) as {
      message?: string;
    }[];
    return JSON.parse(issue?.message ?? '[]');
  };

  it('a caller the tag hides the fields from: a role that hides them too, by either kind of rule', async () => {
    for (const [roleId, path] of [
      [BY_ROLE_TAG, 'mine-role'],
      [BY_TYPE_TAG, 'mine-type'],
    ] as const) {
      const made = await call(tagged(), 'create', endpointFor(roleId, path));
      expect(made.status, `${path} ${JSON.stringify(made.data)}`).toBe(200);
      const endpointId = (made.data as { id: string }).id;
      const moved = await call(tagged(), 'update', {
        id: endpointId,
        expectedVersion: 1,
        url: `https://${OTHER_HOST}/in/${path}`,
      });
      expect(moved.status, `${path} ${JSON.stringify(moved.data)}`).toBe(200);
    }
    // What they made sends them nothing they cannot read.
    const sent = await sentAfterChange();
    expect([...sent.keys()].sort()).toEqual(['mine-role', 'mine-type']);
    for (const fields of sent.values()) {
      expect(fields).not.toContain(MARGIN);
      expect(fields).not.toContain(DOUBLE);
    }
  });

  it.each([
    ['shows them', OPEN],
    ['only locks them', LOCKED],
  ] as const)(
    'a caller the tag hides the fields from: not a role that %s, made, pointed elsewhere or started',
    async (_what, roleId) => {
      const active = await addEndpoint(b.db, { roleId });
      const paused = await addEndpoint(b.db, { roleId, status: 'paused' });
      const refused: [string, Record<string, unknown>][] = [
        ['create', endpointFor(roleId, 'theirs')],
        ['update', { id: active, expectedVersion: 1, url: `https://${OTHER_HOST}/mine` }],
        ['update', { id: active, expectedVersion: 1, events: ['record.created'] }],
        ['update', { id: active, expectedVersion: 1, typeIds: [DEAL] }],
        ['update', { id: active, expectedVersion: 1, status: 'active' }],
        ['resume', { id: paused }],
      ];
      for (const [name, input] of refused) {
        const res = await call(tagged(), name, input);
        expect([res.status, ...refusals(res)], name).toEqual([422, 'roleId run_as_exceeds']);
        // What the role shows beyond the caller: the tagged field and the one computed from it.
        const hidden = issuesOf(res)
          .filter((i) => i.kind === 'hidden' && i.typeId === DEAL)
          .map((i) => i.fieldId);
        expect(hidden, name).toEqual(expect.arrayContaining([MARGIN, DOUBLE]));
        expect(hidden, name).not.toContain(BONUS);
      }
      expect([...(await auditOf(b.db, active)), ...(await auditOf(b.db, paused))]).toEqual([]);
      expect(await endpointOf(b.db, paused)).toMatchObject({ status: 'paused' });
      const rows = await ownerRows(
        b.db,
        'select 1 from tenant.webhook_endpoints where tenant_id = $1::uuid',
      );
      expect(rows).toHaveLength(2);
      // The administrator, who reads the fields, may.
      const made = await call(owner(), 'create', endpointFor(roleId, 'owners'));
      expect(made.status, JSON.stringify(made.data)).toBe(200);
    },
  );
});

describe('the person who made an endpoint and lost the grant manageMembers', () => {
  it('reaches it through no procedure any more, and the endpoint sends on as its role', async () => {
    const made = await call(tagged(), 'create', endpointFor(BY_ROLE_TAG, 'maker'));
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const endpointId = (made.data as { id: string }).id;
    await changeDeal();
    expect(b.receiver.received).toHaveLength(1);
    const [delivery] = (await deliveriesOf(b.db)).filter((d) => d.endpointId === endpointId);
    expect(delivery).toMatchObject({ status: 'delivered' });

    await setTaggedRoles([]);
    try {
      const uncached = testApp({ roles: createRoleCache({ ttlMs: 0 }) }).as(tagged(), b.ws.host);
      const inputs: Record<string, unknown> = {
        events: undefined,
        list: undefined,
        create: endpointFor(BY_ROLE_TAG, 'another'),
        update: { id: endpointId, expectedVersion: 1, name: 'Still mine' },
        rotateSecret: { id: endpointId },
        remove: { id: endpointId },
        test: { id: endpointId },
        deliveries: { endpointId },
        redeliver: { deliveryId: delivery?.id },
        resume: { id: endpointId },
      };
      for (const [name, input] of Object.entries(inputs)) {
        const res = await uncached.call(`webhooks.${name}`, input);
        const code = (res.data as { code?: string } | null)?.code;
        expect([name, res.status, code]).toEqual([name, 403, 'FORBIDDEN']);
        expect(JSON.stringify(res.data), name).not.toContain('whsec_');
      }
      const [row] = await ownerRows(
        b.db,
        `select name, version, status from tenant.webhook_endpoints
          where tenant_id = $1::uuid and id = $2::uuid`,
        [endpointId],
      );
      expect(row).toEqual({ name: 'Orders', version: 1, status: 'active' });

      // The endpoint is its role's, not its maker's: the next change is sent, as the role sees it.
      await changeDeal();
      expect(b.receiver.received).toHaveLength(2);
      const last = b.receiver.received.at(-1)?.json as Sent | undefined;
      const fields = Object.keys(last?.data.record.values ?? {});
      expect(fields).toContain(NAME);
      expect(fields).not.toContain(MARGIN);
      // An administrator stops it; nothing is sent after that.
      const stopped = await call(owner(), 'update', {
        id: endpointId,
        expectedVersion: 1,
        status: 'disabled',
      });
      expect(stopped.status, JSON.stringify(stopped.data)).toBe(200);
      await changeDeal();
      expect(b.receiver.received).toHaveLength(2);
    } finally {
      await setTaggedRoles([TAGGED_ADMIN]);
    }
  });
});

describe('a workspace whose database is read-only for a move', () => {
  /** Refuses the commits of `action` as a database that is being moved does, `times` times. */
  function moving(action: string, times: number): { refused: number } {
    const seen = { refused: 0 };
    stopCheck = registerPreCommitCheck(async (change, tx) => {
      if (change.action !== action || seen.refused >= times) return;
      seen.refused += 1;
      throw new TenantMovingError(tx.tenantId, 'main');
    });
    return seen;
  }

  /** A pointer to the job as it is, so that it runs now and not when its wait is over. */
  const runAgain = async (jobId: string): Promise<string[]> => {
    await inChange(b.db, (tx) =>
      writePointer(tx, { outboxId: jobId, topic: `job.${WEBHOOKS_DELIVER_JOB}` }),
    );
    return outcomesOf(await b.run(), jobId);
  };

  it('when the call is claimed: the run waits, no call is made and no attempt is used', async () => {
    const d = await newDelivery(b);
    const seen = moving('webhook.claim', 1);
    expect(outcomesOf(await b.run(), d.jobId)).toEqual(['again']);
    expect(seen.refused).toBe(1);
    expect(b.receiver.received).toEqual([]);
    expect(await b.delivery(d.id)).toMatchObject({ status: 'queued', attempts: 0 });
    // The one call is that of the run after the move.
    expect(await runAgain(d.jobId)).toEqual(['done']);
    expect(b.receiver.received).toHaveLength(1);
    expect(await b.delivery(d.id)).toMatchObject({ status: 'delivered', attempts: 1 });
  });

  it('when the answer is saved: the answer is lost, and the next run calls once more, not before its time', async () => {
    const d = await newDelivery(b);
    const seen = moving('webhook.deliver', 1);
    // The run is refused with the call made; the run after it waits for the time the claim set.
    expect(outcomesOf(await b.run(), d.jobId)).toEqual(['again']);
    expect(await runAgain(d.jobId)).toEqual(['again']);
    expect(seen.refused).toBe(1);
    expect(b.receiver.received).toHaveLength(1);
    const waiting = await b.delivery(d.id);
    expect(waiting).toMatchObject({
      status: 'queued',
      attempts: 1,
      outboxId: d.jobId,
      lastStatus: null,
      deliveredAt: null,
    });
    expect(waiting.nextAt?.getTime()).toBeGreaterThan(Date.now() + 30_000);
    expect(await endpointOf(b.db, d.endpointId)).toMatchObject({ status: 'active', failures: 0 });

    await makeDue(b.db, d.id);
    await b.run();
    expect(b.receiver.received).toHaveLength(2);
    // The same event: a receiver that keeps the ids it has seen takes it once.
    expect(b.receiver.received.map((r) => r.headers['webhook-id'])).toEqual([d.eventId, d.eventId]);
    expect(b.receiver.received.every((r) => r.verified)).toBe(true);
    expect(await b.delivery(d.id)).toMatchObject({
      status: 'delivered',
      attempts: 2,
      lastStatus: 200,
    });
  });

  it('for as long as it lasts: no call and no attempt; the cleanup leaves it alone while its job waits', async () => {
    const d = await newDelivery(b);
    const seen = moving('webhook.claim', Number.POSITIVE_INFINITY);
    const outcomes = outcomesOf(await b.run(), d.jobId);
    // More runs than the queue gives a job that fails.
    while (outcomes.length < 7) outcomes.push(...(await runAgain(d.jobId)));
    expect(new Set(outcomes)).toEqual(new Set(['again']));
    expect(seen.refused).toBe(outcomes.length);
    stopCheck?.();
    stopCheck = null;
    expect(b.receiver.received).toEqual([]);
    expect(await b.delivery(d.id)).toMatchObject({ status: 'queued', attempts: 0 });

    // The job still waits, so the cleanup leaves the delivery alone however old it is. Only of a job
    // that failed for good the delivery is stuck.
    const tomorrow = new Date(Date.now() + 25 * HOUR);
    const cleanup = () =>
      webhooksCleanupRun(jobContext(b.db, 'webhooks.cleanup'), { now: tomorrow });
    await cleanup();
    expect(await b.delivery(d.id)).toMatchObject({ status: 'queued', lastCode: null });
    await failEvent(b.db, d.jobId);
    await cleanup();
    expect(await b.delivery(d.id)).toMatchObject({ status: 'expired', lastCode: 'stuck' });
    await redeliver(b.db, actor(), d.id);
    await b.run();
    expect(b.receiver.received).toHaveLength(1);
    expect(await b.delivery(d.id)).toMatchObject({ status: 'delivered', attempts: 1 });
  });
});

describe('a delivery row that names a topic nobody defined', () => {
  it.each(['personal.changed', 'personal.swept', 'record.archived'])(
    '%s: ends without a call, its event in the outbox and its record readable',
    async (topic) => {
      // The role of the endpoint reads the record, and the event names it as a record event does.
      const endpointId = await b.endpoint({ events: [topic, 'record.updated'] });
      const eventId = await inChange(b.db, (tx) =>
        writeEvent(tx, {
          topic,
          payload: { typeId: DEAL, id: recordId, values: { secret: 4321 } },
        }),
      );
      await b.run();
      expect(await deliveriesOf(b.db)).toEqual([]);
      // No job of the product writes this row: it stands for one that came another way.
      const queued = await queueDelivery(b.db, { endpointId, topic, typeId: DEAL, recordId });
      await patchRow(b.db, 'webhook_deliveries', queued.id, `event_id = '${eventId}'`);
      expect(outcomesOf(await b.run(), queued.jobId)).toEqual(['done']);
      expect(b.receiver.received).toEqual([]);
      expect(await b.delivery(queued.id)).toMatchObject({
        status: 'expired',
        lastCode: 'event_gone',
        attempts: 0,
      });
      // Control: the same endpoint and record, with a defined topic, are sent.
      const sent = await queueDelivery(b.db, { endpointId, typeId: DEAL, recordId });
      await b.run();
      expect(await b.delivery(sent.id)).toMatchObject({ status: 'delivered', attempts: 1 });
      expect(b.receiver.received).toMatchObject([{ json: { type: 'record.updated' } }]);
    },
  );
});

describe('the own host of the workspace in another spelling', () => {
  it('is refused as the plain one is, at create and at update', async () => {
    const made = await call(owner(), 'create', endpointFor(OPEN, 'plain'));
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const endpointId = (made.data as { id: string }).id;
    const { host } = b.ws;
    for (const spelled of [host, host.toUpperCase(), `${host}.`, `${host.toUpperCase()}.`]) {
      const url = `https://${spelled}/api/rpc/records/create`;
      for (const res of [
        await call(owner(), 'create', newEndpoint({ roleId: OPEN, url })),
        await call(owner(), 'update', { id: endpointId, expectedVersion: 1, url }),
      ]) {
        expect([res.status, ...refusals(res)], spelled).toEqual([422, 'url invalid_url']);
        const [issue] = (res.data.data as { issues: { message?: string }[] }).issues;
        expect(issue?.message, spelled).toBe('self_host');
      }
    }
    const rows = await ownerRows(
      b.db,
      'select host, version from tenant.webhook_endpoints where tenant_id = $1::uuid',
    );
    expect(rows).toEqual([{ host: HOOK_HOST, version: 1 }]);
  });
});
