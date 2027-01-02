// A booking on a website whose process is killed with SIGKILL on the way (track TWS2, step S02): each time
// a process of its own, with the real app and the door's own tables (./book-worker.ts), and then the same
// sending again here. One entry, one booking, one record, one outcome. book.test.ts asks more of these
// places with a change that never comes back. A company of this file only.
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSiteApp } from '../../../src/sites/app.ts';
import { bookingRoutes } from '../../../src/sites/booking/routes.ts';
import { newBookingCookie } from '../../../src/sites/booking/token.ts';
import { registerSites } from '../../../src/sites/register.ts';
import { asMigrator } from '../../schedule/support.ts';
import { env } from '../door/support.ts';
import { siteEntriesOf } from '../entries/form-support.ts';
import { outcomesOf } from '../seams-support.ts';
import { removeSiteNames } from '../support.ts';
import { dieWith, SEAMS, type Seam } from './book-runner.ts';
import {
  type BookingSite,
  bookingCompany,
  bookingSite,
  keyOf,
  offeredTo,
  placed,
  placeOf,
  sendTo,
  somebody,
  ticketFor,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const DAY = 24 * 60 * 60_000;
let at: BookingSite;
let app: ReturnType<typeof createSiteApp>;
beforeAll(async () => {
  registerSites();
  at = await bookingSite(await bookingCompany());
  app = createSiteApp({ routes: bookingRoutes({ door: { env } }) });
}, 60_000);
afterAll(async () => {
  await removeSiteNames();
  if (at) await purgeTenant(at.t.tenantId);
});

/** What there is of one visitor: his entry, hold, record and outcome, as far as each is committed. */
async function of(email: string, cookie: string) {
  const entries = (await siteEntriesOf(at)).filter(
    ({ answers }) => answers?.person.email === email,
  );
  const holds = await asMigrator<{ booking_id: string; state: string; command_id: string }>(
    at.t.tenantId,
    `select booking_id, state, command_id from tenant.schedule_holds
      where tenant_id = $1::uuid and caller_key = $2`,
    [at.t.tenantId, keyOf(at, cookie)],
  );
  const records = await asMigrator<{ id: string }>(
    at.t.tenantId,
    `select r.id from tenant.records_v2 r where r.tenant_id = $1::uuid and to_jsonb(r)::text like $2`,
    [at.t.tenantId, `%${email}%`],
  );
  const ids = holds.map(({ booking_id }) => booking_id);
  const outcomes = (await outcomesOf(at.t)).filter(({ source_id }) => ids.includes(source_id));
  return { entries, holds, records, outcomes };
}

/** What the dead process left: the states of the entry and the hold, and how many of the others. */
const LEFT: Record<Seam, [entries: string[], holds: string[], records: number, outcomes: number]> =
  {
    'in the change of the entry': [[], [], 0, 0],
    'after the entry': [['held'], [], 0, 0],
    'after the time is held': [['held'], ['held'], 0, 0],
    'after the record': [['held'], ['held'], 1, 0],
    'after the booking': [['held'], ['confirmed'], 1, 0],
    'in the last change': [['held'], ['confirmed'], 1, 0],
    'after the last change': [['received'], ['confirmed'], 1, 1],
  };

describe('a process that is killed', { timeout: 60_000 }, () => {
  it.each(SEAMS)('%s: the same sending again makes it one booking', async (killAt) => {
    const nth = SEAMS.indexOf(killAt);
    const cookie = newBookingCookie();
    const now = new Date();
    const [slot = ''] = await offeredTo(at, cookie, new Date(now.getTime() + (3 + nth) * DAY), now);
    const fields = {
      ...placed(placeOf(at)),
      _ticket: ticketFor(at, 'booking', { env }),
      ...somebody(),
      slot,
    };
    const ip = `10.77.0.${nth + 1}`;
    await dieWith({ host: at.host, fields, cookie, ip, killAt });
    const left = await of(fields.email, cookie);
    expect([
      left.entries.map(({ state }) => state),
      left.holds.map(({ state }) => state),
      left.records.length,
      left.outcomes.length,
    ]).toEqual(LEFT[killAt]);

    const send = async () =>
      (await sendTo(app, at, '/_s/book', fields, { cookie, ip })).json() as Promise<{
        state: string;
        booking?: { bookingId: string };
      }>;
    const first = await send();
    expect(first.state).toBe('booked');
    const made = await of(fields.email, cookie);
    const id = first.booking?.bookingId;
    expect(made.entries).toMatchObject([
      { state: 'received', suspect: false, outcome_id: made.outcomes[0]?.id },
    ]);
    expect(made.holds).toEqual([
      { booking_id: id, state: 'confirmed', command_id: made.entries[0]?.id },
    ]);
    expect(made.records).toEqual([{ id }]);
    expect(made.outcomes).toMatchObject([{ record_id: id, state: 'counted', via: 'booking' }]);
    // What was committed before the death is what stands now.
    for (const entry of left.entries) expect(made.entries[0]?.id).toBe(entry.id);
    for (const hold of left.holds) expect(id).toBe(hold.booking_id);
    // Nothing is left to do.
    expect(await send()).toEqual(first);
    expect(await of(fields.email, cookie)).toEqual(made);
  });
});
