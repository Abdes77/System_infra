// What the tests of the answers (step TWS3S05) share: a site that keeps visits, browsers that hold
// cookies as real ones do and send with or without our script, a table of counters in memory whose
// numbers a test can set, and what the tenant's rows hold afterwards.
import { randomInt } from 'node:crypto';
import { AUDIT_LOG_SOURCE, type Json, OUTBOX_SOURCE } from '@erp/db';
import { ANSWER_COOKIE, VISITOR_COOKIE } from '@erp/site';
import { createSiteApp, type SiteApp } from '../../../src/sites/app.ts';
import { consentRoutes } from '../../../src/sites/consent/routes.ts';
import { type DoorDeps, makeTicket, type TicketPlace } from '../../../src/sites/door/index.ts';
import { proofOf } from '../door/support.ts';
import { example, madeAssets, type Online, onlineSite } from '../serve-support.ts';
import { rowsOf } from '../store-support.ts';
import { setFeatures } from '../support.ts';

/** Local to the tests, not a secret. */
export const KEY = 'tests-only-consent-signing-key-0123456789';

/** A site in two languages (`en`, `sv`) that keeps visits, in a tenant of its own. */
export async function keepingSite(): Promise<Online> {
  const site = await onlineSite(example('consultancy'));
  await setFeatures(site.t.tenantId, { 'sites.tracking': true });
  return site;
}

/**
 * The site app with the three addresses; `clock` moves the door's time, and what is kept with it. A
 * change the database ended for another one is not run again, so that a deadlock is seen.
 */
export function newStand(door: DoorDeps = {}, tries = 1) {
  const clock = { ahead: 0 };
  const now = () => Date.now() + clock.ahead;
  const deps = { ...door, now } satisfies DoorDeps;
  const assets = madeAssets();
  const app = createSiteApp({
    routes: consentRoutes({ assets: () => assets, door: deps, tries }),
    assets,
    now,
    reportError: (error) => {
      throw error;
    },
  });
  return { app, clock, deps };
}
export type Stand = ReturnType<typeof newStand>;

/** The counters in memory. `weight`: for how many a count stands; `rows` may be set by a test. */
export function countsInMemory() {
  const rows = new Map<string, number>();
  const counts = { rows, weight: 1 };
  const ends = Date.now() + 3_000_000;
  const count: NonNullable<DoorDeps['count']> = async (key, { max }) => {
    const now = (rows.get(key) ?? 0) + counts.weight;
    rows.set(key, now);
    const allowed = now <= max;
    return { allowed, count: now, retryAfter: allowed ? null : 3_000, left: 3_000, ends };
  };
  return Object.assign(counts, { count });
}

export const anyAddress = (): string =>
  `10.${randomInt(256)}.${randomInt(256)}.${1 + randomInt(254)}`;

/** The tickets for which `Browser.send` solved a sum; a test empties it. */
export const solved: string[] = [];

interface Nature {
  /** What the hosting network writes; null: nothing. */
  country?: string | null;
  signal?: boolean;
  /** False: forms are sent as a browser without our script sends them. */
  script?: boolean;
  ip?: string;
  host?: string;
}
type Fields = Record<string, string>;
interface Over {
  place?: Partial<TicketPlace>;
  ticket?: string;
  /** The age of a ticket of the script, in ms. */
  age?: number;
  proof?: string;
  headers?: Record<string, string>;
}

/** One browser: it keeps what `Set-Cookie` says and sends it along. */
export class Browser {
  readonly cookies = new Map<string, string>();
  readonly nature: Required<Nature>;
  constructor(
    readonly stand: Stand,
    readonly site: Online,
    nature: Nature = {},
  ) {
    this.nature = {
      country: 'SE',
      signal: false,
      script: true,
      ip: anyAddress(),
      host: site.host,
      ...nature,
    };
  }
  get app(): SiteApp {
    return this.stand.app;
  }
  get answer(): string | undefined {
    return this.cookies.get(ANSWER_COOKIE);
  }
  get token(): string | undefined {
    return this.cookies.get(VISITOR_COOKIE);
  }
  headers(): Record<string, string> {
    const { country, signal, script, ip } = this.nature;
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    return {
      accept: script ? 'application/json' : 'text/html,application/xhtml+xml,*/*;q=0.8',
      'x-forwarded-for': ip,
      ...(country === null ? {} : { 'x-vercel-ip-country': country }),
      ...(signal ? { 'sec-gpc': '1' } : {}),
      ...(cookie === '' ? {} : { cookie }),
    };
  }
  get(path: string, headers: Record<string, string> = {}): Promise<Response> {
    const init = { headers: { ...this.headers(), ...headers }, redirect: 'manual' } as const;
    return Promise.resolve(this.app.fetch(new Request(`https://${this.nature.host}${path}`, init)));
  }
  place(over: Partial<TicketPlace> = {}): TicketPlace {
    return { versionId: this.site.versionId, pageKey: 'home', sectionId: 'consent', ...over };
  }
  ruleFor(what: string | undefined): string {
    if (what === 'unasked') return 'unasked';
    return this.token === undefined ? 'consent' : 'consent-back';
  }
  /** A ticket of the script, fetched `age` ms ago. */
  ticket(rule: string, age = 5_000, place: Partial<TicketPlace> = {}): string {
    const { deps } = this.stand;
    const ref = { ...this.site, tenantId: this.site.t.tenantId, host: this.nature.host };
    const at = deps.now() - age;
    return makeTicket(ref, this.place(place), rule, { ...deps, now: () => at }) ?? '';
  }
  /** The request as it leaves now, with the cookies of now; it may be delivered late or twice. */
  request(fields: Fields, over: Over = {}): Request {
    const place = this.place(over.place);
    const values = new URLSearchParams({ ...fields, _more: '' });
    const own = this.nature.script
      ? this.ticket(this.ruleFor(fields.what), over.age, over.place)
      : undefined;
    const ticket = over.ticket ?? own;
    if (ticket !== undefined) values.set('_ticket', ticket);
    if (over.proof !== undefined) values.set('_proof', over.proof);
    values.set('_version', place.versionId);
    values.set('_page', place.pageKey);
    values.set('_section', place.sectionId);
    const { host } = this.nature;
    const query = fields.what === 'unasked' ? '?for=unasked' : '';
    return new Request(`https://${host}/_s/c${query}`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        ...this.headers(),
        'content-type': 'application/x-www-form-urlencoded',
        origin: `https://${host}`,
        ...over.headers,
      },
      body: values.toString(),
    });
  }
  /** What the server answers; the browser has not seen it yet. */
  deliver(request: Request): Promise<Response> {
    return Promise.resolve(this.app.fetch(request.clone()));
  }
  /** The browser sees the answer: its cookies are kept or ended. */
  see(response: Response): Response {
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';');
      const cut = pair.indexOf('=');
      const name = pair.slice(0, cut);
      if (/; Max-Age=0(;|$)/.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, pair.slice(cut + 1));
    }
    return response;
  }
  /** Sends an answer as the script does, a sum solved when one is wanted. */
  async send(fields: Fields, over: Over = {}): Promise<Response> {
    const ticket = over.ticket ?? this.ticket(this.ruleFor(fields.what), over.age, over.place);
    let response = await this.deliver(this.request(fields, { ...over, ticket }));
    if (response.headers.get('x-door') === 'proof_needed') {
      const { challenge } = (await response.json()) as { challenge: never };
      const proof = await proofOf(challenge);
      solved.push(ticket);
      response = await this.deliver(this.request(fields, { ...over, ticket, proof }));
    }
    return this.see(response);
  }
  /** Sends a form without script, and presses the button of the page that asks once more. */
  async press(fields: Fields, over: Over = {}): Promise<Response> {
    const asked = await this.deliver(this.request(fields, over));
    const ticket = ticketIn(await asked.clone().text());
    if (ticket === null) return this.see(asked);
    this.stand.clock.ahead += 2_100;
    return this.see(await this.deliver(this.request(fields, { ...over, ticket })));
  }
}

/** The ticket of the form of a page, or null. */
export const ticketIn = (html: string): string | null =>
  /name="_ticket" value="([^"]+)"/.exec(html)?.[1] ?? null;

/** What the script is told, with the status. */
export const told = async (response: Response): Promise<[number, unknown]> => [
  response.status,
  await response.json(),
];

export type VisitorRow = {
  id: string;
  token_hash: string;
  basis: string;
  scripted: boolean;
  marketing: boolean;
  landing: string | null;
  referrer_host: string | null;
  country: string | null;
};
export const visitorsAt = ({ t, siteId }: Pick<Online, 't' | 'siteId'>): Promise<VisitorRow[]> =>
  rowsOf<VisitorRow>(
    t,
    `select id::text as id, token_hash, basis, scripted, marketing, landing, referrer_host, country
       from tenant.site_visitors where tenant_id = $1::uuid and site_id = $2::uuid
      order by id`,
    [t.tenantId, siteId],
  );

export type ConsentRow = {
  id: string;
  visitor_id: string | null;
  basis: string;
  statistics: boolean;
  marketing: boolean;
  wording: number;
  language: string;
  country: string | null;
};
export const consentsAt = ({ t, siteId }: Pick<Online, 't' | 'siteId'>): Promise<ConsentRow[]> =>
  rowsOf<ConsentRow>(
    t,
    `select id::text as id, visitor_id::text as visitor_id, basis, statistics, marketing, wording,
            language, country
       from tenant.site_consents where tenant_id = $1::uuid and site_id = $2::uuid
      order by id`,
    [t.tenantId, siteId],
  );

export type Command = { [key: string]: Json };
/** The rows whole, but for the clock. */
export async function tracesAt({ t }: Pick<Online, 't'>) {
  const read = (from: string, order: string) =>
    rowsOf<Command>(t, `select x.* from ${from} x where x.tenant_id = $1::uuid order by ${order}`, [
      t.tenantId,
    ]);
  return {
    audit: await read(AUDIT_LOG_SOURCE, 'x.id'),
    events: await read(OUTBOX_SOURCE, 'x.id'),
    commands: await read('tenant.command_log', 'x.created_at, x.command_id'),
  };
}
