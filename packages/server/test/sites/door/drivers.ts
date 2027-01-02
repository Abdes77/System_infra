// One driver for every endpoint of the door, by the name of its rule: how a test sends to the real
// endpoint and counts what came of it. rules.test.ts and KWS9 send through all of them the same
// ticket twice, at once and to every other endpoint. The track that builds an endpoint adds its
// line to `DOOR_RULES` and its driver here; a line without one is a failure (`driverIssues`).
//
// The two samples are what the head of `sites/door/index.ts` asks of an endpoint, once for each
// `usedBy`.
import { isDeepStrictEqual } from 'node:util';
import {
  AUDIT_LOG_SOURCE,
  type Change,
  claimCommand,
  commitChange,
  completeCommand,
  getTenantDb,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { createSiteApp } from '../../../src/sites/app.ts';
import { TIMES_A_DAY } from '../../../src/sites/booking/ceilings.ts';
import { bookingRoutes } from '../../../src/sites/booking/routes.ts';
import { newBookingCookie } from '../../../src/sites/booking/token.ts';
import {
  askAgain,
  CALLER_KEEPS,
  DOOR_RULES,
  type DoorDeps,
  type DoorRule,
  doorRefusal,
  openDoor,
  type SiteRef,
  type Ticket,
  type TicketPlace,
} from '../../../src/sites/door/index.ts';
import { formRoutes } from '../../../src/sites/entries/form.ts';
import { REPORTS_PER_HOUR, sendReport } from '../../../src/sites/report.ts';
import type { OpenSite } from '../../../src/sites/serve.ts';
import {
  type BookingSite,
  bookFor,
  bookingCompany,
  bookingSite,
  bookingsIn,
  offeredTo,
  placeOf,
  refOf,
  sendTo,
  setPerDay,
  somebody,
  visitorsOffered,
} from '../booking/support.ts';
import { example, onlineSite } from '../serve-support.ts';
import { rowsOf } from '../store-support.ts';
import { platformSql, setFeatures } from '../support.ts';
import { newPlace, newSite } from './support.ts';

export interface OpenDriver {
  site: SiteRef;
  /** A place its tickets may name. */
  place: TicketPlace;
  /**
   * Sends to the endpoint itself, which signs with `SITES_SIGNING_KEY` of the environment. The
   * form has the field `message`; a driver whose endpoint wants more adds it.
   */
  send(request: Request): Promise<Response>;
  /** How often the endpoint's effect was done or noted since `open`, from its rows. */
  effects(): Promise<number>;
  close(): Promise<void>;
}
export interface DoorDriver {
  /** The line of `DOOR_RULES`. */
  rule: DoorRule;
  /**
   * How often the endpoint does its thing for one site in an hour, where it has a limit of its own
   * behind the door: a sending above it is refused, and a repeat counts again.
   */
  perHour?: number;
  /** Opens a site of its own. */
  open(): Promise<OpenDriver>;
}

const roomy = {
  perAddress: { window: 600, max: 100 },
  perSite: { window: 600, max: 10_000 },
  proofAfter: 10_000,
};
const sampleDoor: DoorRule = { name: 'sample-door', ...roomy, usedBy: 'door' };
const sampleCaller: DoorRule = { name: 'sample-caller', ...roomy, usedBy: 'caller' };

/** What the claim of a ticket names: only a `caller` tells other words from the first ones. */
const OBJECT = {
  door: (site: SiteRef, _ticket: Ticket) => site.siteId,
  caller: (site: SiteRef, ticket: Ticket) => `${site.siteId}:${ticket.digest}`,
};
/** Was noted before; the transaction of this one rolls back. */
class Noted extends Error {}

/**
 * Notes the sending of `ticket` in the tenant, once for each `ticket.command`; false when it was
 * noted before. A `caller` gets `key_reused` for other words.
 */
export async function noteOnce(site: SiteRef, rule: DoorRule, ticket: Ticket): Promise<boolean> {
  const id = newId();
  const actor = { userId: null, staffId: null, requestId: `door-driver-${id}` };
  const { command } = ticket;
  const action = `test.${rule.name}`;
  const object = { kind: 'test.sending', id: OBJECT[rule.usedBy](site, ticket) };
  const change: Change<void> = {
    actor,
    action,
    object: { kind: 'test.sending', id },
    authorize: async (tx) => {
      const claim = await claimCommand(tx, { commandId: command, actor, action, object });
      if (claim.replay) throw new Noted();
    },
    validate: async () => {},
    apply: (tx) => completeCommand(tx, command, { typeId: site.siteId, id, version: 1 }),
    audit: () => ({}),
    events: () => [{ topic: 'doordriver.noted', payload: { id } }],
  };
  try {
    await commitChange(getTenantDb(site.tenantId), change);
    return true;
  } catch (error) {
    if (error instanceof Noted) return false;
    throw error;
  }
}

/** How many sendings `noteOnce` noted for this rule at this site: its audit rows, in either log table. */
export function notedAt(site: SiteRef, rule: DoorRule): Promise<number> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [site.tenantId]);
    const [row] = await c.query<{ n: number }>(
      `select count(*)::int as n from ${AUDIT_LOG_SOURCE} a
        join tenant.command_log l on l.tenant_id = a.tenant_id
         and l.result->>'id' = a.object_id
       where a.action = $1 and l.result->>'typeId' = $2`,
      [`test.${rule.name}`, site.siteId],
    );
    await c.query('rollback');
    return row?.n ?? 0;
  });
}

/** An endpoint as the head of `sites/door/index.ts` asks for it, for either `usedBy`. */
export async function sampleEndpoint(
  request: Request,
  site: SiteRef,
  rule: DoorRule,
  deps: DoorDeps,
): Promise<Response> {
  const sent = await openDoor(request, site, rule, deps);
  if (!sent.ok) return doorRefusal(sent);
  try {
    await noteOnce(site, rule, sent.ticket);
  } catch (error) {
    if (error instanceof ValidationError && error.issues.some((i) => i.code === 'key_reused')) {
      return doorRefusal(askAgain(site, sent, deps));
    }
    throw error;
  }
  return Response.json({ sent: true });
}

const sample = (rule: DoorRule): DoorDriver => ({
  rule,
  async open() {
    const { tenantId } = await createTestTenant();
    const site = newSite({ tenantId });
    return {
      site,
      place: newPlace(),
      send: (request) => sampleEndpoint(request, site, rule, driverLists()),
      effects: () => notedAt(site, rule),
      close: () => purgeTenant(tenantId),
    };
  },
});

/**
 * The form of a website (TWS8): the real route in the real app, on the contact page of an example.
 * Who sends has a name and an e-mail address beside the `message`; its entries are counted.
 */
const formDriver: DoorDriver = {
  rule: DOOR_RULES.find(({ name }) => name === 'form') as DoorRule,
  async open() {
    const { t, siteId, versionId, host } = await onlineSite(example('consultancy'));
    const { tenantId } = t;
    await setFeatures(tenantId, { 'sites.forms': true });
    const app = createSiteApp({ routes: formRoutes() });
    return {
      site: { tenantId, siteId, host },
      place: { versionId, pageKey: 'contact', sectionId: 'contact-form' },
      async send(request) {
        const body = `${await request.text()}&name=Alva+Exempel&email=alva%40home.example.test`;
        const { method, headers } = request;
        return app.fetch(new Request(`https://${host}/_s/form`, { method, headers, body }));
      },
      async effects() {
        const [row] = await rowsOf<{ n: number }>(
          t,
          `select count(*)::int as n from tenant.site_entries
            where tenant_id = $1::uuid and site_id = $2::uuid`,
          [tenantId, siteId],
        );
        return row?.n ?? 0;
      },
      async close() {
        // Only its own name: others of this process may still be open.
        await platformSql('delete from platform.site_domains where tenant_id = $1::uuid', [
          tenantId,
        ]);
        await purgeTenant(tenantId);
      },
    };
  },
};

/** The browser of a person: what it holds since it asked for times, and the booking it has. */
interface Browser {
  cookie: string;
  bookingId?: string;
  /** What he typed to book a time. */
  typed?: Record<string, string>;
}
/** What a ticket, and every one the door gives in its place after a use, is meant to do once. */
const commandOf = (ticket: string): string => {
  try {
    return JSON.parse(Buffer.from(ticket.split('.')[1] ?? '', 'base64url').toString())[2];
  } catch {
    return newId();
  }
};

/**
 * The addresses of a booking on a website (TWS2): the real routes in the real app, for a company that
 * always has times. Each ticket is pressed in a browser of its own, which sends again with the cookie it
 * had the first time. `ready` is what has to be there before a browser can send.
 */
const bookingDriver = (
  name: 'booking' | 'booking-times' | 'booking-cancel',
  ready: (at: BookingSite, nth: number) => Promise<Browser>,
  effects: (at: BookingSite) => Promise<number>,
  perHour?: number,
): DoorDriver => ({
  rule: DOOR_RULES.find((rule) => rule.name === name) as DoorRule,
  ...(perHour === undefined ? {} : { perHour }),
  async open() {
    const at = await bookingSite(await bookingCompany({ open: '00:00', close: '23:30' }));
    const { tenantId } = at.t;
    const app = createSiteApp({ routes: bookingRoutes() });
    const browsers = new Map<string, Promise<Browser>>();
    return {
      site: refOf(at),
      place: placeOf(at),
      async send(request) {
        const fields = Object.fromEntries(new URLSearchParams(await request.text()));
        const command = commandOf(fields._ticket ?? '');
        const browser = browsers.get(command) ?? ready(at, browsers.size);
        browsers.set(command, browser);
        const { cookie, bookingId, typed } = await browser;
        const path = `/_s/${name.replace('-', '/').replace('booking', 'book')}`;
        const sent = {
          ...fields,
          ...typed,
          ...(bookingId === undefined ? {} : { booking: bookingId }),
        };
        return sendTo(app, at, path, sent, {
          cookie,
          headers: Object.fromEntries(request.headers),
        });
      },
      effects: () => effects(at),
      async close() {
        // Only its own name: others of this process may still be open.
        await platformSql('delete from platform.site_domains where tenant_id = $1::uuid', [
          tenantId,
        ]);
        await purgeTenant(tenantId);
      },
    };
  },
});
const HALF_HOUR = 30 * 60_000;
const bookingTimes = bookingDriver(
  'booking-times',
  async () => ({ cookie: newBookingCookie() }),
  (at) => visitorsOffered(at.t.tenantId),
  TIMES_A_DAY.site,
);
const bookingCancel = bookingDriver(
  'booking-cancel',
  async (at, nth) => {
    const cookie = newBookingCookie();
    const now = new Date();
    // Each from half an hour later on, so that nobody asks for the time of another.
    const from = new Date(now.getTime() + 24 * 60 * 60_000 + nth * HALF_HOUR);
    return { cookie, bookingId: await bookFor(at, cookie, from, now) };
  },
  (at) => bookingsIn(at.t.tenantId, 'cancelled'),
);
/** The most bookings a day that a company can set. */
const BOOKINGS = 500;
const booking = bookingDriver(
  'booking',
  async (at, nth) => {
    if (nth === 0) await setPerDay(at.t.tenantId, BOOKINGS);
    const cookie = newBookingCookie();
    const now = new Date();
    const from = new Date(now.getTime() + 24 * 60 * 60_000 + nth * HALF_HOUR);
    const [slot = ''] = await offeredTo(at, cookie, from, now);
    return { cookie, typed: { ...somebody(), slot } };
  },
  (at) => bookingsIn(at.t.tenantId, 'confirmed'),
  BOOKINGS,
);

/** "Report this site" (`sites/report.ts`), for a site that is online. */
const report: DoorDriver = {
  rule: {
    name: 'report',
    perAddress: { window: 3600, max: 10 },
    perSite: { window: 3600, max: 500 },
    proofAfter: 30,
    usedBy: 'door',
  },
  perHour: REPORTS_PER_HOUR.max,
  async open() {
    const online = await onlineSite(example('craftsman'));
    const { tenantId } = online.t;
    const { siteId, host, versionId } = online;
    const site: OpenSite = {
      ...{ tenantId, siteId, host, mainHost: host, kind: 'subdomain', status: 'live' },
      ...{ mode: 'open', features: new Set<string>() },
    };
    return {
      site: { tenantId, siteId, host },
      place: { versionId, pageKey: 'home', sectionId: 'report' },
      async send(request) {
        const body = new URLSearchParams(await request.text());
        body.set('text', body.get('message') ?? '');
        body.set('reason', 'fraud');
        const { headers } = request;
        const address = `https://${host}/_s/report?lang=sv`;
        return sendReport(new Request(address, { method: 'POST', headers, body }), site);
      },
      effects: () =>
        withConn('admin', 'platform', async (c) => {
          const [row] = await c.query<{ n: number }>(
            `select count(*)::int as n from platform.site_reports
              where tenant_id = $1::uuid and site_id = $2::uuid`,
            [tenantId, siteId],
          );
          return row?.n ?? 0;
        }),
      async close() {
        await withConn('admin', 'platform', (c) =>
          c.query('delete from platform.site_reports where tenant_id = $1::uuid', [tenantId]),
        );
        // Its own name only: others may be open, and a report of a site without one is not stored.
        await platformSql('delete from platform.site_domains where tenant_id = $1::uuid', [
          tenantId,
        ]);
        await purgeTenant(tenantId);
      },
    };
  },
};

/** Every driver, the samples first. */
export const DRIVERS: readonly DoorDriver[] = [
  sample(sampleDoor),
  sample(sampleCaller),
  booking,
  bookingCancel,
  bookingTimes,
  formDriver,
  report,
];

/** The lines of the door's own lists and those of the samples, for the tickets of a test. */
export function driverLists(): Pick<DoorDeps, 'rules' | 'keeps'> {
  return {
    rules: [...DOOR_RULES, sampleDoor, sampleCaller],
    keeps: { ...CALLER_KEEPS, [sampleCaller.name]: 'command_log' },
  };
}

/** What is wrong with the drivers of `rules`: one text for each line without one, or not its own. */
export function driverIssues(
  rules: readonly DoorRule[] = DOOR_RULES,
  drivers: readonly DoorDriver[] = DRIVERS,
): string[] {
  const issues: string[] = [];
  for (const line of rules) {
    const own = drivers.filter(({ rule }) => rule.name === line.name);
    if (own.length === 0) issues.push(`"${line.name}": no driver in drivers.ts`);
    if (own.length > 1) issues.push(`"${line.name}": ${own.length} drivers`);
    if (own.some(({ rule }) => !isDeepStrictEqual(rule, line))) {
      issues.push(`"${line.name}": the rule of its driver is not the line in DOOR_RULES`);
    }
  }
  return issues;
}
