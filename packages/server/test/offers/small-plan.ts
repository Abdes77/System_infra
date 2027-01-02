// The small first plan of these suites (TOF1S07b; Q42.108; docs/design/part-42.md 4.2) and what a company
// on it may do: two users, 500 records, two kinds of record, no outgoing mail, no tokens, three features
// beside `core`, while the installation only observes. One suite puts it on a trial
// (small-plan.test.ts), one on an offer without an end (no-end-limits.test.ts); both go through the
// same cases, so neither has an amount or a kind more than the other.
import { contract } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { insertRawRecords } from '@erp/records/testing';
import { describe, expect, it } from 'vitest';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { forgetOfferKinds } from '../../src/limits/offer-kinds.ts';
import { liveRecordsOf } from '../../src/limits/record-count.ts';
import { type TestSession, testApp } from '../../src/testing.ts';
import { answer, DEAL, NAME, objectOf, ROLE_IDS, STAGE } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

export const SMALL_FEATURES = ['records.csv', 'records.comments', 'views.core'];
export const SMALL_OFFER = {
  kinds: ['contact', 'task'],
  limits: {
    'limits.enforce_quotas': 1,
    seats: 2,
    'records.count': 500,
    'email.external': 0,
    'ai.tokens_month': 0,
  },
};
/** The plan's own limits: one record more, and more users. */
export const SMALL_PLAN_LIMITS = { seats: 7, 'records.count': 501, 'limits.enforce_quotas': 1 };

export const CONTACT = objectOf('record_type', 'contact').id;
export const LAST_NAME = objectOf('field', 'last_name', CONTACT).id;
const TASK = objectOf('record_type', 'task').id;
const TITLE = objectOf('field', 'title', TASK).id;
const VIEW = newId();
/** A view of the company's own, which its configuration has to hold. */
export const SMALL_VIEW = {
  id: VIEW,
  kind: 'view',
  key: 'x_small_open',
  rev: 1,
  body: { name: { en: 'Open tasks' }, typeId: TASK, columns: [TITLE] },
} as unknown as ConfigObject;

/** The company of a suite, with the session of its administrator. */
export interface SmallCompany {
  tenantId: string;
  host: string;
  session: TestSession;
}
const address = () => `${unique('small')}@example.test`;

/**
 * The cases, in order: the first use, what the offer leaves out, the last record, and `pay`, after which
 * the plan's own numbers hold. `company` is asked in each case, once the suite has made it.
 */
export function smallPlanCases(company: () => SmallCompany, pay: () => Promise<void>): void {
  /** As the next request that reads the company's state anew. */
  const api = () => testApp().as(company().session, company().host);
  const create = (typeId: string, values: object) =>
    api().call('records.create', { typeId, values });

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
      const { tenantId } = company();
      const live = liveRecordsOf(tenantId);
      const items = Array.from({ length: 500 - (await live(501)) }, () => ({ values: {} }));
      const schema = await publishedSchema(tenantId);
      await insertRawRecords(getTenantDb(tenantId), CONTACT, items, schema);
      expect(await live(1_000)).toBe(500);
      const refused = await create(CONTACT, { [LAST_NAME]: 'One too many' });
      expect([refused.status, refused.data]).toMatchObject([
        402,
        { data: { key: 'records.count', used: 500, limit: 500 } },
      ]);

      await pay();
      forgetOfferKinds(tenantId);
      // The plan has room for one more record, and every kind.
      const deal = await create(DEAL, { [NAME]: 'Engine', [STAGE]: 'lead' });
      expect(deal.status, JSON.stringify(deal.data)).toBe(200);
      const over = await create(CONTACT, { [LAST_NAME]: 'Too many again' });
      expect([over.status, over.data]).toMatchObject([402, { data: { used: 501, limit: 501 } }]);
    });
  });
}
