/**
 * Where the parts of advertising money meet (TADYS14b): what one module writes and another read
 * differently, and the two helpers that the deletion and the job share.
 */
import { getTenantDb } from '@erp/db';
import { closeConnections, createTestTenant, grantTenantFeature } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bookEntry, ledgerOf, readState } from '../../../src/advertising/funds/book.ts';
import { chargeOf, saveCharge, versionOf } from '../../../src/advertising/funds/charges.ts';
import { settleFundsForDeletion } from '../../../src/advertising/funds/deletion.ts';
import { FUNDS_FEATURE, inLanes, sliceOf } from '../../../src/advertising/funds/deps.ts';
import { runCloseout } from '../../../src/advertising/funds/job.ts';
import { ledgerView, MARKERS, stateFor } from '../../../src/advertising/funds/ledger.ts';
import { setBudget } from '../../../src/advertising/funds/set-budget.ts';
import { hasShare } from '../../../src/advertising/funds/share.ts';
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import type { LedgerEntry } from '../../../src/advertising/funds/types.ts';
import { closeTenant } from '../../request-path/support.ts';
import {
  agreedTenant,
  change,
  type FundsRig,
  fund,
  fundsRig,
  jobContext,
  ledgerRows,
  payCharge,
  receivedOf,
  START,
  switchOff,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: FundsRig;
beforeAll(async () => {
  rig = await fundsRig();
});
afterEach(() => rig.setClock(START));
afterAll(() => rig.close());

const entry = (
  sourceKey: string,
  kind: LedgerEntry['kind'],
  mediaMinor: number,
  currency: string,
) => ({
  sourceKey,
  kind,
  mediaMinor,
  feeMinor: 0,
  taxMinor: 0,
  currency,
  accountId: null,
  day: null,
  chargeId: null,
  note: null,
});

describe('funds seams: a marker is no money', () => {
  it('it leaves the currency of the ledger open: by the rules and in the database', async () => {
    const markers = MARKERS.map((key) =>
      entry(`${key}:2026-12-10`, key === 'share_open' ? 'shared' : 'adjusted', 0, 'EUR'),
    );
    const gift = entry('adjust:1', 'adjusted', 500, 'USD');
    expect(markers).toHaveLength(4);
    expect(stateFor(markers, gift).currency).toBeNull();
    expect(ledgerView(markers).currency).toBeNull();
    expect(ledgerView([...markers, gift])).toMatchObject({ leftMinor: 500, currency: 'USD' });
    // A row of 0 that is a booking counts: a day on which nothing was spent.
    const idle = { ...entry('spent:a:2026-12-09:1', 'spent', 0, 'EUR'), accountId: 'a' };
    expect(stateFor([idle], gift).currency).toBe('EUR');

    const db = getTenantDb((await createTestTenant()).tenantId);
    await change(db, async (tx) => {
      for (const marker of markers) await bookEntry(tx, marker);
      expect(await readState(tx, gift)).toEqual(stateFor(markers, gift));
      expect(await bookEntry(tx, gift)).toEqual([gift]);
    });
    expect(await db.read(ledgerOf)).toEqual(ledgerView([...markers, gift]));
  });

  it('a tenant that never paid, whose key went and came back, can begin in another currency', async () => {
    const tenant = await agreedTenant(rig);
    const { db, tenantId } = tenant;
    // Collection had begun, and the closing job noted that the key went, in euro.
    await switchOff(tenant);
    await runCloseout(jobContext(db), rig.deps());
    expect(await ledgerRows(db)).toEqual([
      ['adjusted', `key_off:${START.toISOString()}`, 0, 0, 0, null],
    ]);
    await grantTenantFeature(tenantId, FUNDS_FEATURE);
    const usd = { budgetMinor: 100_000, currency: 'USD' };
    expect(await setBudget(db, tenant.actor(), usd, rig.deps())).toMatchObject({
      ok: true,
      paid: true,
    });
    expect((await receivedOf(db))[0]).toBe(70_968);
  });

  it('that staff were told of lead finding is no use of the budget by it', async () => {
    const db = getTenantDb((await createTestTenant()).tenantId);
    const has = () => db.read((tx) => hasShare(tx, false));
    await change(db, (tx) => bookEntry(tx, entry('share_open:2026-12-10', 'shared', 0, 'EUR')));
    expect(await has()).toBe(false);
    await change(db, (tx) => bookEntry(tx, entry('finder:2026-12-10:1', 'shared', 0, 'EUR')));
    expect(await has()).toBe(true);
  });
});

describe('funds seams: when an invoice was read', () => {
  it('another invoice of the same charge does not count as the one the charge holds', async () => {
    const tenant = await rig.tenant();
    const { db, tenantId, customer } = tenant;
    await fund(db, { renew: true, agreedBudgetMinor: 100_000 });
    const { chargeId, invoiceId } = await payCharge(rig, tenant, 100_000);
    const metadata = { kind: 'advertising_funds', tenantId, chargeId };
    const other = await rig.stripe.invoices.create({ customer, currency: 'eur', metadata });
    await rig.advance(3_600);
    const syncedAt = async () => (await db.read((tx) => chargeOf(tx, chargeId))).syncedAt;
    const version = () => db.read((tx) => versionOf(tx, chargeId));
    const before = await version();
    await syncInvoice(other.id, rig.deps());
    expect(await syncedAt()).toEqual(START);
    // And still a sync that runs beside it sees that it was here.
    expect(await version()).not.toBe(before);
    await syncInvoice(invoiceId, rig.deps());
    expect(await syncedAt()).toEqual(rig.now());
  });

  it('one that is gone at Stripe counts as read, so a deletion does not wait for it for ever', async () => {
    const tenant = await rig.tenant();
    const { db, tenantId } = tenant;
    const { chargeId } = await payCharge(rig, tenant, 100_000);
    await change(db, (tx) =>
      saveCharge(tx, chargeId, { state: 'void', nextAt: null, stripeInvoiceId: 'in_gone' }),
    );
    await change(db, (tx) => bookEntry(tx, { ...entry('spent:a:1', 'spent', -100_000, 'EUR') }));
    await fund(db, { renew: false, stoppedAt: new Date('2026-10-01T00:00:00Z') });
    await closeTenant(tenantId);
    await rig.advance(7_200);
    await settleFundsForDeletion(tenantId, rig.deps());
    expect((await db.read((tx) => chargeOf(tx, chargeId))).syncedAt).toEqual(rig.now());
  });
});

describe('funds seams: a few at once, for a time', () => {
  it('at most so many at once, nothing new after the time, and it says whether all is done', async () => {
    let time = 0;
    let under = 0;
    let most = 0;
    const done: number[] = [];
    const work = async (item: number) => {
      under += 1;
      most = Math.max(most, under);
      await new Promise((resolve) => setImmediate(resolve));
      time += 10;
      done.push(item);
      under -= 1;
    };
    const items = Array.from({ length: 10 }, (_, n) => n);
    expect(await inLanes(items, 3, work)).toBe(true);
    expect(done.toSorted((a, b) => a - b)).toEqual(items);
    expect(most).toBe(3);

    done.length = 0;
    const goesOn = sliceOf({ ticks: () => time }, 40);
    expect(await inLanes(items, 3, work, goesOn)).toBe(false);
    expect(done).toHaveLength(6);
    expect(await inLanes([], 3, work, goesOn)).toBe(true);
  });

  it('an error: what is under way ends first, nothing new begins, and it is thrown', async () => {
    const begun: number[] = [];
    const ended: number[] = [];
    const work = async (item: number) => {
      begun.push(item);
      if (item === 1) throw new RangeError('one');
      await new Promise((resolve) => setImmediate(resolve));
      ended.push(item);
    };
    await expect(inLanes([1, 2, 3, 4, 5, 6], 3, work)).rejects.toThrow(RangeError);
    expect(begun).toEqual([1, 2, 3]);
    expect(ended).toEqual([2, 3]);
  });
});
