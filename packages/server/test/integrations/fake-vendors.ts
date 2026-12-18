// Fake vendor APIs for the integration tests (docs/design/part-37.md M2). The machinery of the
// owner's `packages/integrations/src/testing/fake-crms.ts` (https://github.com/Abdes77/customer-
// support branch claude/autobuild, owner's own code, see THIRD_PARTY.md): objects kept per vendor,
// `requestsTo`, `failNext` with status, body and `retry-after`, `seedExisting` and `setOffline`.
// Rebuilt on the platform's own test gate instead of an injected `fetch`: one local HTTPS server
// (`startTestServer`) whose handler routes by the `host` header, reached through the real gate
// (`createTestEgress` with `connect` for each vendor host, as `../connectors/support.ts` does),
// installed with `setEgressForTests`. The request log is `TestServer.requests`, filtered: no
// second log. Vendor routes (`ROUTES`) come with the vendors (TINTS05 to TINTS07); a test may add
// routes of its own vendor.
import type { JsonObject } from '@erp/config';
import type { Actor, TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { createConnection, getConnector, updateConnection } from '../../src/connectors/index.ts';

export type Body = Record<string, unknown>;

/** What a vendor route reaches of its fake: the objects it keeps and fresh ids. */
export interface VendorState {
  /** The objects of one kind (`contacts`, `deals`), by id; kept until `reset`. */
  objects(kind: string): Map<string, Body>;
  /** A fresh id, unique in the fake, after `prefix`. */
  nextId(prefix?: string): string;
}

/** Answers one request to a vendor host. */
export type VendorRoute = (req: RecordedRequest, vendor: VendorState) => TestReply;

// ---------- HubSpot (TINTS05) ----------
// Ported from the HubSpot part of the source's `testing/fake-crms.ts` (`hubspotRoute`): the
// account call, the contact search (one `EQ` filter, the first hit and the total), the create
// that answers `409` "Contact already exists. Existing ID: <n>" for an email it has, and the
// update that answers `404` for an id it does not have. Deals are new: search, create and update
// on the same pattern. Objects are kept as `{ properties }` under the kinds `contacts` and `deals`
// (`seedExisting(HUBSPOT_FAKE_HOST, 'contacts', { properties: { email } })`). Not ported: the
// OAuth token answer and notes.

export const HUBSPOT_FAKE_HOST = 'api.hubapi.com';
/** The portal id the fake's account call answers with. */
export const HUBSPOT_FAKE_PORTAL = 4242;

const propsOf = (object: Body | undefined): Body =>
  object?.properties !== null && typeof object?.properties === 'object'
    ? (object.properties as Body)
    : {};

const hubspotRoute: VendorRoute = (req, vendor) => {
  // HubSpot refuses a call without a bearer token as the source's fake answered for a bad one.
  if (!/^Bearer \S+$/.test(req.headers.authorization ?? '')) {
    return json(401, {
      status: 'error',
      message: 'Authentication credentials not found.',
      category: 'INVALID_AUTHENTICATION',
    });
  }
  const path = req.path;
  const body = bodyOf(req) ?? {};
  if (req.method === 'GET' && path === '/account-info/v3/details') {
    return json(200, {
      portalId: HUBSPOT_FAKE_PORTAL,
      accountType: 'STANDARD',
      timeZone: 'US/Central',
    });
  }
  const search = /^\/crm\/v3\/objects\/(contacts|deals)\/search$/.exec(path);
  if (req.method === 'POST' && search !== null) {
    const groups = Array.isArray(body.filterGroups) ? (body.filterGroups as Body[]) : [];
    const filters = Array.isArray(groups[0]?.filters) ? (groups[0]?.filters as Body[]) : [];
    const filter = filters[0] ?? {};
    const found = [...vendor.objects(search[1] ?? '').entries()].filter(
      ([, object]) => propsOf(object)[String(filter.propertyName)] === filter.value,
    );
    const limit = typeof body.limit === 'number' ? body.limit : 10;
    return json(200, {
      total: found.length,
      results: found.slice(0, limit).map(([id, object]) => ({ id, ...object })),
    });
  }
  const kind = /^\/crm\/v3\/objects\/(contacts|deals)$/.exec(path)?.[1];
  if (req.method === 'POST' && kind !== undefined) {
    const props = propsOf(body);
    const objects = vendor.objects(kind);
    if (kind === 'contacts' && props.email !== undefined) {
      const clash = [...objects.entries()].find(([, c]) => propsOf(c).email === props.email);
      if (clash !== undefined) {
        return json(409, {
          status: 'error',
          message: `Contact already exists. Existing ID: ${clash[0]}`,
          category: 'CONFLICT',
        });
      }
    }
    const id = vendor.nextId();
    objects.set(id, { properties: props });
    return json(201, { id, properties: props, createdAt: '2026-11-12T15:00:00Z', archived: false });
  }
  const one = /^\/crm\/v3\/objects\/(contacts|deals)\/(\d+)$/.exec(path);
  if (req.method === 'PATCH' && one !== null) {
    const existing = vendor.objects(one[1] ?? '').get(one[2] ?? '');
    if (existing === undefined) {
      return json(404, { status: 'error', message: 'resource not found' });
    }
    existing.properties = { ...propsOf(existing), ...propsOf(body) };
    return json(200, { id: one[2], ...existing });
  }
  return json(404, { status: 'error', message: `No route ${req.method} ${path}` });
};

// ---------- GoHighLevel (TINTS06) ----------
// Ported from the GoHighLevel part of the source's `testing/fake-crms.ts` (`ghlRoute`): the
// location call, the contact upsert (matches on email or phone, answers `new`), the create of a
// contact at `/contacts/` (never matches), the contact update with its `404`, the opportunity
// create, and the opportunity search by contact and pipeline. Opportunity update (`404` for an
// id it does not have) and the `status` filter of the search are new. Objects are kept as the
// body that wrote them under the kinds `contacts` and `opportunities`
// (`seedExisting(GOHIGHLEVEL_FAKE_HOST, 'contacts', { email })`). Not ported: the OAuth token
// answer and notes.

export const GOHIGHLEVEL_FAKE_HOST = 'services.leadconnectorhq.com';
/** The location the fake's location call knows. */
export const GOHIGHLEVEL_FAKE_LOCATION = 'loc_123';

const ghlRoute: VendorRoute = (req, vendor) => {
  // HighLevel refuses a call without a bearer token.
  if (!/^Bearer \S+$/.test(req.headers.authorization ?? '')) {
    return json(401, { statusCode: 401, message: 'Invalid token: access token is invalid' });
  }
  const path = req.path;
  const body = bodyOf(req) ?? {};
  const contacts = vendor.objects('contacts');
  const opportunities = vendor.objects('opportunities');
  const location = /^\/locations\/([^/]+)$/.exec(path);
  if (req.method === 'GET' && location !== null) {
    const id = decodeURIComponent(location[1] ?? '');
    return id === GOHIGHLEVEL_FAKE_LOCATION
      ? json(200, { location: { id, name: 'Summit Roofing' } })
      : json(404, { statusCode: 404, message: 'Location not found' });
  }
  if (req.method === 'POST' && (path === '/contacts/upsert' || path === '/contacts/')) {
    const match =
      path === '/contacts/upsert' && body.createNewIfDuplicateAllowed !== true
        ? [...contacts.entries()].find(
            ([, c]) =>
              (body.email !== undefined && c.email === body.email) ||
              (body.phone !== undefined && c.phone === body.phone),
          )
        : undefined;
    if (match !== undefined) {
      Object.assign(match[1], body);
      return json(200, { new: false, contact: { id: match[0], ...match[1] }, traceId: 't-1' });
    }
    const id = vendor.nextId('ghl_');
    contacts.set(id, { ...body });
    return json(201, { new: true, contact: { id, ...body }, traceId: 't-2' });
  }
  const contact = /^\/contacts\/([^/]+)$/.exec(path);
  if (req.method === 'PUT' && contact !== null) {
    const existing = contacts.get(decodeURIComponent(contact[1] ?? ''));
    if (existing === undefined) return json(404, { message: 'Contact not found' });
    Object.assign(existing, body);
    return json(200, { succeded: true, contact: { id: contact[1], ...existing } });
  }
  if (req.method === 'POST' && path === '/opportunities/') {
    const id = vendor.nextId('opp_');
    opportunities.set(id, { ...body });
    return json(201, { opportunity: { id, ...body } });
  }
  const opportunity = /^\/opportunities\/([^/]+)$/.exec(path);
  if (req.method === 'PUT' && opportunity !== null && opportunity[1] !== 'search') {
    const existing = opportunities.get(decodeURIComponent(opportunity[1] ?? ''));
    if (existing === undefined) return json(404, { message: 'Opportunity not found' });
    Object.assign(existing, body);
    return json(200, { opportunity: { id: opportunity[1], ...existing } });
  }
  if (req.method === 'GET' && path === '/opportunities/search') {
    const q = req.query;
    const found = [...opportunities.entries()].filter(
      ([, item]) =>
        item.locationId === q.location_id &&
        item.contactId === q.contact_id &&
        item.pipelineId === q.pipeline_id &&
        (q.status === undefined || q.status === 'all' || item.status === q.status),
    );
    return json(200, {
      opportunities: found.map(([id, item]) => ({ id, ...item })),
      meta: { total: found.length },
    });
  }
  return json(404, { message: `No route ${req.method} ${path}` });
};

// ---------- Housecall Pro (TINTS07) ----------
// Ported from the Housecall Pro part of the source's `testing/fake-crms.ts` (`hcpRoute`): the
// company call, the customer search, the create (its addresses get ids), the update with its
// `404`, the lead create (open) and the lead list for a customer, newest first. Changed: the
// search is loose as Housecall Pro's `q` is (a customer whose email, number or name holds the
// text matches, up to `page_size`), leads carry `created_at`, and a call without a `Token` header
// answers `401`. Objects are kept as the body that wrote them under the kinds `customers` and
// `leads` (`seedExisting(HOUSECALL_PRO_FAKE_HOST, 'customers', { email })`).

export const HOUSECALL_PRO_FAKE_HOST = 'api.housecallpro.com';

const hcpRoute: VendorRoute = (req, vendor) => {
  // Housecall Pro refuses a call without an API key.
  if (!/^Token \S+$/.test(req.headers.authorization ?? '')) {
    return json(401, { error: { message: 'Invalid API key' } });
  }
  const path = req.path;
  const body = bodyOf(req) ?? {};
  const customers = vendor.objects('customers');
  const leads = vendor.objects('leads');
  if (req.method === 'GET' && path === '/company') {
    return json(200, {
      id: 'cmp_1',
      name: 'Summit Roofing',
      support_email: 'office@summit.example',
    });
  }
  if (req.method === 'GET' && path === '/customers') {
    const q = (req.query.q ?? '').toLowerCase();
    const size = Number(req.query.page_size ?? 10);
    const found = [...customers.entries()].filter(
      ([, customer]) =>
        q !== '' &&
        [
          customer.email,
          customer.mobile_number,
          customer.home_number,
          customer.work_number,
          customer.first_name,
          customer.last_name,
        ].some((v) => typeof v === 'string' && v.toLowerCase().includes(q)),
    );
    return json(200, {
      page: 1,
      page_size: size,
      total_pages: 1,
      total_items: found.length,
      customers: found.slice(0, size).map(([id, customer]) => ({ id, ...customer })),
    });
  }
  if (req.method === 'POST' && path === '/customers') {
    const id = vendor.nextId('cus_');
    const addresses = (Array.isArray(body.addresses) ? (body.addresses as Body[]) : []).map(
      (address) => ({ id: vendor.nextId('adr_'), ...address }),
    );
    customers.set(id, { ...body, addresses });
    return json(201, { id, ...body, addresses });
  }
  const customer = /^\/customers\/([^/]+)$/.exec(path);
  if (req.method === 'PUT' && customer !== null) {
    const existing = customers.get(decodeURIComponent(customer[1] ?? ''));
    if (existing === undefined) return json(404, { error: { message: 'Customer not found' } });
    Object.assign(existing, body);
    return json(200, { id: customer[1], ...existing });
  }
  if (req.method === 'POST' && path === '/leads') {
    const id = vendor.nextId('lea_');
    leads.set(id, { ...body, status: 'open', created_at: new Date().toISOString() });
    return json(201, { id, ...body, status: 'open' });
  }
  if (req.method === 'GET' && path === '/leads') {
    const customerId = req.query.customer_id;
    const found = [...leads.entries()]
      .filter(([, lead]) => customerId === undefined || lead.customer_id === customerId)
      .sort(([, a], [, b]) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
    return json(200, {
      page: 1,
      page_size: 10,
      total_pages: 1,
      total_items: found.length,
      leads: found.slice(0, 10).map(([id, lead]) => ({
        id,
        status: lead.status,
        lead_source: lead.lead_source,
        created_at: lead.created_at,
        customer: { id: lead.customer_id },
      })),
    });
  }
  return json(404, { error: { message: `No route ${req.method} ${path}` } });
};

/** The vendors' routes by host. TINTS05 to TINTS07 add one entry (or a few) each. */
const ROUTES: Record<string, VendorRoute> = {
  [HUBSPOT_FAKE_HOST]: hubspotRoute,
  [GOHIGHLEVEL_FAKE_HOST]: ghlRoute,
  [HOUSECALL_PRO_FAKE_HOST]: hcpRoute,
};

export interface CannedFailure {
  status: number;
  /** JSON-encoded unless it is a string. */
  body?: unknown;
  headers?: Record<string, string>;
  /** The `retry-after` header: seconds or an HTTP date. */
  retryAfter?: number | string;
}

export interface FakeVendors {
  server: TestServer;
  /** The requests to `host` whose path matches, from `server.requests`. */
  requestsTo(host: string, pathPattern?: RegExp): RecordedRequest[];
  /** The next request to `host` matching `pathPattern` (and `method`) answers with this. */
  failNext(host: string, pathPattern: RegExp, failure: CannedFailure, method?: string): void;
  /** Seeds an object the vendor already has; returns its id. */
  seedExisting(host: string, kind: string, object: Body, prefix?: string): string;
  /** The objects one vendor keeps of a kind. */
  objects(host: string, kind: string): Map<string, Body>;
  /**
   * Makes every vendor unreachable (the gate's `connect_failed`, a passing failure) or reachable
   * again. An unreachable vendor receives nothing, so nothing is recorded.
   */
  setOffline(offline: boolean): void;
  /** Forgets requests, canned failures and objects, and goes online. */
  reset(): void;
  /** Uninstalls the gate and stops the server. */
  close(): Promise<void>;
}

/** A JSON answer. */
export function json(
  status: number,
  body?: unknown,
  headers: Record<string, string> = {},
): TestReply {
  return {
    status,
    headers: { 'content-type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  };
}

/** The body of a request: JSON, a form as an object, else null. */
export function bodyOf(req: RecordedRequest): Body | null {
  if (req.body === '') return null;
  if ((req.headers['content-type'] ?? '').includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(req.body));
  }
  try {
    const parsed = JSON.parse(req.body) as unknown;
    return parsed !== null && typeof parsed === 'object' ? (parsed as Body) : null;
  } catch {
    return null;
  }
}

/** The host a request was sent to, from its `host` header, without a port. */
export const hostOfRequest = (req: RecordedRequest): string =>
  (req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();

/**
 * Starts the fake for the vendors of `ROUTES` and the `extra` routes of a test, and installs the
 * gate that reaches it. `close()` uninstalls the gate.
 */
export async function startFakeVendors(
  extra: Record<string, VendorRoute> = {},
): Promise<FakeVendors> {
  const routes: Record<string, VendorRoute> = { ...ROUTES, ...extra };
  const hosts = Object.keys(routes);
  const failures: {
    host: string;
    pattern: RegExp;
    method: string | null;
    failure: CannedFailure;
  }[] = [];
  const stores = new Map<string, Map<string, Map<string, Body>>>();
  let counter = 1000;
  const nextId = (prefix = '') => {
    counter += 1;
    return `${prefix}${counter}`;
  };
  const objects = (host: string, kind: string): Map<string, Body> => {
    let vendor = stores.get(host);
    if (vendor === undefined) {
      vendor = new Map();
      stores.set(host, vendor);
    }
    let kept = vendor.get(kind);
    if (kept === undefined) {
      kept = new Map();
      vendor.set(kind, kept);
    }
    return kept;
  };

  const server = await startTestServer((req) => {
    const host = hostOfRequest(req);
    const index = failures.findIndex(
      (f) => f.host === host && f.pattern.test(req.path) && (f.method ?? req.method) === req.method,
    );
    if (index >= 0) {
      const [{ failure }] = failures.splice(index, 1) as [{ failure: CannedFailure }];
      const headers = { ...failure.headers };
      if (failure.retryAfter !== undefined) headers['retry-after'] = String(failure.retryAfter);
      return json(failure.status, failure.body, headers);
    }
    const route = routes[host];
    if (route === undefined) return json(404, { message: 'no fake for this host' });
    return route(req, { objects: (kind) => objects(host, kind), nextId });
  });
  // A port nothing listens on: where an offline vendor's calls go.
  const spare = await startTestServer(() => ({ status: 200 }));
  const closedPort = spare.port;
  await spare.close();

  const install = (port: number) =>
    setEgressForTests(
      createTestEgress({
        resolve: Object.fromEntries(hosts.map((h) => [h, ['127.0.0.1']])),
        allowAddresses: ['127.0.0.1'],
        connect: Object.fromEntries(hosts.map((h) => [h, { address: '127.0.0.1', port }])),
      }),
    );
  install(server.port);

  return {
    server,
    requestsTo: (host, pattern) =>
      server.requests.filter(
        (req) => hostOfRequest(req) === host && (pattern === undefined || pattern.test(req.path)),
      ),
    failNext(host, pattern, failure, method) {
      failures.push({ host, pattern, method: method ?? null, failure });
    },
    seedExisting(host, kind, object, prefix = '') {
      const id = nextId(prefix);
      objects(host, kind).set(id, { ...object });
      return id;
    },
    objects,
    setOffline(offline) {
      install(offline ? closedPort : server.port);
    },
    reset() {
      server.requests.length = 0;
      failures.length = 0;
      stores.clear();
      install(server.port);
    },
    async close() {
      setEgressForTests(null);
      await server.close();
    },
  };
}

export interface NewConnection {
  connector: string;
  settings?: JsonObject;
  secrets?: Record<string, string>;
  status?: 'active' | 'disabled';
}

/**
 * Adds a connection of a tenant through the connector store (`createConnection`, which validates
 * it, seals its box and writes through `commitChange`), disabled after with `updateConnection`
 * when asked. Returns its id.
 */
export async function addConnection(
  db: TenantDb,
  actor: Actor,
  input: NewConnection,
): Promise<string> {
  const def = getConnector(input.connector);
  if (def === undefined) throw new Error(`no connector ${input.connector}`);
  const id = newId();
  const created = await createConnection(
    db,
    actor,
    {
      id,
      key: `c_${id.replaceAll('-', '').slice(-12)}`,
      name: 'Test connection',
      connector: input.connector,
      settings: input.settings ?? {},
      ...(input.secrets === undefined ? {} : { secrets: input.secrets }),
    },
    { features: [def.feature] },
  );
  if (input.status === 'disabled') {
    await updateConnection(db, actor, { id, expectedVersion: created.version, status: 'disabled' });
  }
  return id;
}
