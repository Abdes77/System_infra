// A small first plan, used from the first minute (TOF1S07b; Q42.108; docs/design/part-42.md 4.2): a
// running trial with values of this test's own (two users, 500 records, two kinds of record, no
// outgoing mail, no tokens, three features beside `core`), while the installation only observes. The
// first use works, what the offer leaves out is refused, and after the payment the plan's own
// numbers hold.
import { join } from 'node:path';
import { contract } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { insertRawRecords } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { forgetOfferKinds } from '../../src/limits/offer-kinds.ts';
import { liveRecordsOf } from '../../src/limits/record-count.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { subscribe } from '../billing/subscribed.ts';
import {
  answer,
  crmVersion,
  DEAL,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
} from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import { offerOf, putOn } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const FEATURES = ['records.csv', 'records.comments', 'views.core'];
const OFFER = {
  kinds: ['contact', 'task'],
  limits: {
    'limits.enforce_quotas': 1,
    seats: 2,
    'records.count': 500,
    'email.external': 0,
    'ai.tokens_month': 0,
  },
};
const PLAN_LIMITS = { seats: 7, 'records.count': 501, 'limits.enforce_quotas': 1 };
const CONTACT = objectOf('record_type', 'contact').id;
const LAST_NAME = objectOf('field', 'last_name', CONTACT).id;
const TASK = objectOf('record_type', 'task').id;
const TITLE = objectOf('field', 'title', TASK).id;
const VIEW = newId();
const crm = readTemplate(join(templatesDir, 'crm')) as { id: string };
const actor = { userId: null, staffId: null, requestId: 'small-plan-test' };
const address = () => `${unique('small')}@example.test`;

let tenantId: string;
let host: string;
let session: TestSession;
const api = () => testApp().as(session, host);
const create = (typeId: string, values: object) => api().call('records.create', { typeId, values });

beforeAll(async () => {
  const planKey = await seedPlan(['core', ...FEATURES]);
  await withConn('migrator', 'platform', (c) =>
    c.query('update platform.plans set limits = $2::jsonb where key = $1', [
      planKey,
      JSON.stringify(PLAN_LIMITS),
    ]),
  );
  const owner = address();
  const tenant = await seedTenant({ subdomain: unique('small'), plan: planKey, users: [owner] });
  ({ tenantId, host } = tenant);
  const db = getTenantDb(tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId: crm.id, version: await crmVersion() }],
    doc: {
      schemaVersion: 1,
      objects: [
        {
          id: VIEW,
          kind: 'view',
          key: 'x_small_open',
          rev: 1,
          body: { name: { en: 'Open tasks' }, typeId: TASK, columns: [TITLE] },
        } as unknown as ConfigObject,
      ],
    },
  });
  await setUserRoles(db, actor, tenant.users[owner] as string, [ROLE_IDS.admin]);
  await putOn(tenantId, await offerOf({ ...OFFER, planKey }));
  session = await signInAs(owner, host);
}, 120_000);
afterAll(() => purgeTenant(tenantId), 60_000);

describe('the first use works', () => {
  it('a second user is invited, and a third is refused', async () => {
    const invite = (email: string) =>
      api().call('members.invite', { email, roleIds: [ROLE_IDS.sales] });
    const second = await invite(address());
    expect(second.status, JSON.stringify(second.data)).toBe(200);
    const third = await invite(address());
    expect([third.status, JSON.stringify(third.data)]).toEqual([
      expect.any(Number),
      expect.stringContaining('SEAT_LIMIT'),
    ]);
    expect(third.status).toBeGreaterThanOrEqual(400);
  });

  it('a contact, a task, a comment, a saved view and an export', async () => {
    const contact = await answer<{ id: string }>(create(CONTACT, { [LAST_NAME]: 'Lovelace' }));
    expect(contact.status, JSON.stringify(contact.data)).toBe(200);
    const task = await create(TASK, { [TITLE]: 'Call Ada' });
    expect(task.status, JSON.stringify(task.data)).toBe(200);
    const comment = await api().call('comments.create', {
      typeId: CONTACT,
      recordId: contact.data.id,
      body: 'Prefers the morning',
    });
    expect(comment.status, JSON.stringify(comment.data)).toBe(200);
    const config = await answer<{ config: { views?: { id: string }[] } }>(
      api().call('config.resolved'),
    );
    expect(config.data.config.views?.map((view) => view.id)).toContain(VIEW);
    const exported = await answer<{ csv: string }>(
      api().call('records.exportCsv', { typeId: CONTACT }),
    );
    expect(exported.status, JSON.stringify(exported.data)).toBe(200);
    expect(exported.data.csv).toContain('Lovelace');
  });
});

describe('what the offer leaves out', () => {
  it('a record of another kind is refused', async () => {
    expect((await create(DEAL, { [NAME]: 'Engine', [STAGE]: 'lead' })).status).toBe(403);
  });

  it('every procedure of the AI is not found', async () => {
    const paths = (['ai', 'aiBuilder'] as const).flatMap((group) =>
      Object.keys(contract[group]).map((name) => `${group}.${name}`),
    );
    expect(paths.length).toBeGreaterThan(5);
    const client = api();
    for (const path of paths) expect((await client.call(path, {})).status, path).toBe(404);
  });

  it('the 501st record is refused; after the payment the plan’s own numbers hold', async () => {
    const live = liveRecordsOf(tenantId);
    const items = Array.from({ length: 500 - (await live(501)) }, () => ({ values: {} }));
    await insertRawRecords(getTenantDb(tenantId), CONTACT, items, await publishedSchema(tenantId));
    expect(await live(1_000)).toBe(500);
    const refused = await create(CONTACT, { [LAST_NAME]: 'One too many' });
    expect([refused.status, refused.data]).toMatchObject([
      402,
      { data: { key: 'records.count', used: 500, limit: 500 } },
    ]);

    await subscribe(tenantId);
    forgetOfferKinds(tenantId);
    // The plan has room for one more record, and every kind.
    const deal = await create(DEAL, { [NAME]: 'Engine', [STAGE]: 'lead' });
    expect(deal.status, JSON.stringify(deal.data)).toBe(200);
    const over = await create(CONTACT, { [LAST_NAME]: 'Too many again' });
    expect([over.status, over.data]).toMatchObject([402, { data: { used: 501, limit: 501 } }]);
  });
});
