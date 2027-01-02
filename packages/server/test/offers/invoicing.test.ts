// Invoicing of a company whose offer leaves out its kinds of record (TOF1S07a; docs/design/part-42.md
// 4.4): posting, crediting and paying write through the system's own store, so the question before them
// is the caller's. The administrator may do none of it while the offer names other kinds, and all of it
// without one.
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import {
  documentMaker,
  type InvoicingWorkspace,
  invoicingWorkspace,
  memberOf,
  post,
  SEK,
  sql,
  storedInvoice,
  TYPES,
  templateRole,
  valuesOf,
} from '../invoicing/support.ts';
import { onKinds, putOn } from './support.ts';

let w: InvoicingWorkspace;
let tenantId = '';
/** A posted invoice, and a draft with its line. */
let posted = '';
let waiting = { id: '', line: '' };

beforeAll(async () => {
  w = await invoicingWorkspace();
  tenantId = w.ws.tenantId;
  const admin = await memberOf(w, templateRole('admin'));
  const to = documentMaker(w, admin);
  const header = { legal_entity: await to.sweden(), buyer_name: 'Kim Berg' };
  posted = (await to.draft(header)).id;
  expect((await post(admin, { id: posted })).refused).toBeNull();
  const { id, lines } = await to.draft(header);
  waiting = { id, line: String(lines[0]) };
}, 120_000);
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
});

/** Each call as the administrator through the whole request path, in an order that can succeed. */
async function calls(): Promise<Record<string, number>> {
  const client = testApp().as(w.ws.members.admin.session, w.ws.host);
  const lineRow = await sql<{ version: number }>(
    tenantId,
    'select version from tenant.rt_invoice_line where id = $1::uuid',
    [waiting.line],
  );
  const line = {
    typeId: TYPES.line,
    id: waiting.line,
    expectedVersion: Number(lineRow[0]?.version),
    values: valuesOf('line', { quantity: 2 }),
  };
  const said: Record<string, number> = {};
  said.line = (await client.call('records.update', line)).status;
  const { version } = await storedInvoice(tenantId, waiting.id);
  const posting = { id: waiting.id, commandId: newId(), expectedVersion: Number(version) };
  said.post = (await client.call('invoicing.documents.post', posting)).status;
  const payment = {
    documentId: posted,
    paidOn: '2026-06-20',
    amount: SEK(5_000),
    method: 'bank',
    commandId: newId(),
  };
  said.pay = (await client.call('invoicing.payments.record', payment)).status;
  const credit = { id: posted, commandId: newId() };
  said.credit = (await client.call('invoicing.documents.credit', credit)).status;
  return said;
}

/** Everything the calls could have written, as text. */
async function stored(): Promise<unknown> {
  return sql(
    tenantId,
    `select (select jsonb_agg(to_jsonb(r) order by r.id) from tenant.rt_invoice r) as invoices,
            (select jsonb_agg(to_jsonb(r) order by r.id) from tenant.rt_invoice_line r) as lines,
            (select jsonb_agg(to_jsonb(r) order by r.id) from tenant.rt_invoice_tax r) as taxes,
            (select jsonb_agg(to_jsonb(r) order by r.id) from tenant.invoicing_payments r) as payments,
            (select count(*)::int from tenant.outbox) as events`,
  );
}

describe('invoicing on an offer that leaves out its kinds', () => {
  it('refuses the administrator each way of writing and writes nothing; without the offer each goes through', async () => {
    await onKinds(tenantId, ['contact', 'task']);
    const before = await stored();
    expect(await calls()).toEqual({ line: 403, post: 403, pay: 403, credit: 403 });
    expect(await stored()).toEqual(before);

    await putOn(tenantId, null);
    expect(await calls()).toEqual({ line: 200, post: 200, pay: 200, credit: 200 });
  });
});
