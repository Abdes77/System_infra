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
import { VISITOR_COOKIE } from '@erp/site';
import { consentRoutes } from '../../../src/sites/consent/routes.ts';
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
import { REPORTS_PER_HOUR, sendReport } from '../../../src/sites/report.ts';
import type { LiveSite, OpenSite, SiteRoute } from '../../../src/sites/serve.ts';
import { addVisitor } from '../consent/support.ts';
import { example, onlineSite, putVersion } from '../serve-support.ts';
import { docOf, rowsOf } from '../store-support.ts';
import { platformSql, siteStatement, tenantSql } from '../support.ts';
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
 * The answer to the question on visits (track TWS3), at a live site of its own; its effect is the row
 * of the proof. `known`: every sending comes from a browser that has a visitor, each address one of
 * its own, because a visitor may change the answer 20 times an hour and no more.
 */
const answer = (name: string, what: string, known = false): DoorDriver => ({
  rule: DOOR_RULES.find((line) => line.name === name) as DoorRule,
  async open() {
    const t = await createTestTenant();
    const { tenantId } = t;
    const siteId = newId();
    await tenantSql(t, 'client', [siteStatement(tenantId, siteId)]);
    const { versionId, approvalId } = await putVersion(t, siteId, docOf(1));
    const ref = newSite({ tenantId, siteId });
    const site: LiveSite = {
      ...ref,
      kind: 'subdomain',
      mainHost: ref.host,
      mode: 'open',
      features: new Set(['sites.core', 'sites.tracking']),
      status: 'live',
      versionId,
      approvalId,
      sha256: '',
    };
    const visitors = new Map<string, ReturnType<typeof addVisitor>>();
    const visitorAt = (address: string) => {
      const there = visitors.get(address) ?? addVisitor(t, siteId);
      visitors.set(address, there);
      return there;
    };
    // Where the laws of the sender's country want nobody asked.
    const route = consentRoutes({ asks: async () => false }).find(
      ({ method }) => method === 'POST',
    );
    return {
      site: ref,
      place: { versionId, pageKey: 'home', sectionId: 'consent' },
      async send(request) {
        const headers = new Headers(request.headers);
        if (known) {
          const { token } = await visitorAt(headers.get('x-forwarded-for') ?? '');
          headers.set('cookie', `${VISITOR_COOKIE}=${token}`);
        }
        const address = `https://${ref.host}/_s/c${what === 'unasked' ? '?for=unasked' : ''}`;
        const body = `${await request.text()}&what=${what}`;
        const sent = new Request(address, { method: 'POST', headers, body });
        return (route as SiteRoute).handle(sent, site, {});
      },
      effects: async () => {
        const [row] = await rowsOf<{ n: number }>(
          t,
          `select count(*)::int as n from tenant.site_consents
            where tenant_id = $1::uuid and site_id = $2::uuid`,
          [tenantId, siteId],
        );
        return row?.n ?? 0;
      },
      close: () => purgeTenant(tenantId),
    };
  },
});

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
  answer('consent', 'all'),
  answer('consent-back', 'all', true),
  report,
  answer('unasked', 'unasked'),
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
