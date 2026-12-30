/**
 * Every alarm of the money reaches a person (review of the TADY merge, finding 3): the start of a
 * process registers who hears it, each code is counted for the fleet alerts, and what stands is
 * answered to the staff page. The alerts themselves: packages/server-admin/test/fleet/funds-rules.test.ts.
 */
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type FundsAlarm,
  type FundsAlarmCode,
  fundsAlarm,
  setFundsAlarm,
} from '../../../src/advertising/funds/alarm.ts';
import { ensureInvoice } from '../../../src/advertising/funds/invoice.ts';
import { startFundsPort } from '../../../src/advertising/funds/port.ts';
import { fundsOverview } from '../../../src/advertising/funds/staff.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import { agreedTenant, claimedCharge, type FundsRig, fundsRig, START } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const NOBODY = '00000000-0000-0000-0000-000000000000';
const CODES: Record<FundsAlarmCode, true> = {
  invoice_mismatch: true,
  paid_without_money: true,
  refund_failed: true,
  dispute: true,
  fee_missing: true,
  share_open: true,
};

let rig: FundsRig;
let lines: unknown[][];
beforeAll(async () => {
  rig = await fundsRig();
});
beforeEach(() => {
  lines = [];
  vi.spyOn(console, 'error').mockImplementation((...line) => {
    lines.push(line);
  });
  setFundsAlarm(null);
  startFundsPort();
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rig.setClock(START);
});
afterAll(async () => {
  setFundsAlarm(null);
  await rig.close();
});

const counted = async (tenantId: string) =>
  (await withConn('migrator', 'platform', (c) =>
    c.query(
      `select code, sum(count)::int as count from platform.ads_alarms
        where platform = 'stripe' and tenant_id = $1::uuid group by code order by code`,
      [tenantId],
    ),
  )) as { code: string; count: number }[];

async function invoiced() {
  const tenant = await agreedTenant(rig);
  const charge = await claimedCharge(tenant, rig.now());
  const { id } = (await ensureInvoice(tenant.db, charge, rig.deps())) as Stripe.Invoice;
  const atStripe = rig.mock.state.invoices.get(id) as { total_excluding_tax: number };
  return { ...tenant, charge, id, atStripe };
}

describe('funds alarms: who is told', () => {
  it('counts every code for its tenant once a process has started, and logs the ids', async () => {
    const { tenantId } = await rig.tenant();
    for (const code of Object.keys(CODES) as FundsAlarmCode[]) {
      await fundsAlarm({ code, tenantId, invoiceId: 'in_1' });
    }
    await fundsAlarm({ code: 'dispute', tenantId, disputeId: 'dp_2' });
    expect(await counted(tenantId)).toEqual(
      Object.keys(CODES)
        .sort()
        .map((code) => ({ code, count: code === 'dispute' ? 2 : 1 })),
    );
    expect(lines).toHaveLength(7);
    expect(lines.at(-1)).toEqual([
      'advertising.funds.alarm',
      { code: 'dispute', tenantId, disputeId: 'dp_2' },
    ]);
  });

  it('a fault of an invoice: counted once however often it is read, shown while it stands', async () => {
    const { db, tenantId, id, atStripe } = await invoiced();
    expect((await fundsOverview(db, rig.deps())).alarms).toEqual([]);
    const right = atStripe.total_excluding_tax;
    atStripe.total_excluding_tax = right - 1;
    for (const _ of [1, 2, 3]) await syncInvoice(id, rig.deps());
    expect(await counted(tenantId)).toEqual([{ code: 'invoice_mismatch', count: 1 }]);
    expect((await fundsOverview(db, rig.deps())).alarms).toEqual([
      { code: 'invoice_mismatch', invoiceId: id },
    ]);
    atStripe.total_excluding_tax = right;
    await syncInvoice(id, rig.deps());
    expect((await fundsOverview(db, rig.deps())).alarms).toEqual([]);
  });

  it('an invoice that leads to no tenant is counted under the nil id', async () => {
    const before = (await counted(NOBODY)).find(({ code }) => code === 'invoice_mismatch');
    await fundsAlarm({ code: 'invoice_mismatch', tenantId: null, invoiceId: 'in_stranger' });
    const after = (await counted(NOBODY)).find(({ code }) => code === 'invoice_mismatch');
    // Another file may meet a stranger at the same time.
    expect(after?.count ?? 0).toBeGreaterThan(before?.count ?? 0);
  });

  it('a listener that is there already stays, however often a process starts', async () => {
    const heard: FundsAlarm[] = [];
    setFundsAlarm((alarm) => {
      heard.push(alarm);
    });
    startFundsPort();
    const alarm: FundsAlarm = { code: 'fee_missing', tenantId: newId() };
    await fundsAlarm(alarm);
    expect(heard).toEqual([alarm]);
  });

  it('never throws, and says so in the log, when the count cannot be written', async () => {
    const { tenantId } = await rig.tenant();
    // Refused by the check of the table: no code of ours.
    const alarm = { code: 'nothing_we_know', tenantId } as unknown as FundsAlarm;
    await expect(fundsAlarm(alarm)).resolves.toBeUndefined();
    expect(await counted(tenantId)).toEqual([]);
    expect(lines[0]).toEqual(['advertising.funds.alarm', alarm]);
    expect(lines[1]?.slice(0, 2)).toEqual([
      'advertising.funds.alarm_not_counted',
      { code: 'nothing_we_know', tenantId },
    ]);
  });

  it('reports one tenant and cause once in ten minutes, with the code alone', async () => {
    const { tenantId } = await rig.tenant();
    const sent: string[] = [];
    vi.stubEnv('SENTRY_DSN', 'https://key@reports.example.test/7');
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
      if (!String(url).startsWith('https://reports.example.test/')) return real(url, init);
      sent.push(String(init?.body));
      return new Response(null, { status: 200 });
    });
    for (const invoiceId of ['in_1', 'in_2']) {
      await fundsAlarm({ code: 'refund_failed', tenantId, invoiceId });
    }
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('advertising.funds: refund_failed');
    expect(sent[0]).not.toMatch(/in_1|in_2/);
    expect(await counted(tenantId)).toEqual([{ code: 'refund_failed', count: 2 }]);
  });
});
