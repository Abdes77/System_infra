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
import { type Actor, commitChange, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { boxOwner, getConnector, hostOf, sealSecrets } from '../../src/connectors/index.ts';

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

/** The vendors' routes by host. TINTS05 to TINTS07 add one entry (or a few) each. */
const ROUTES: Record<string, VendorRoute> = {};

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
 * Inserts a connection of a tenant through `commitChange`, with its box sealed for the owner the
 * store seals for (`boxOwner`), as `../connectors/call.test.ts` does. Returns its id.
 */
export function addConnection(db: TenantDb, actor: Actor, input: NewConnection): Promise<string> {
  const id = newId();
  const settings = input.settings ?? {};
  const secrets = input.secrets ?? {};
  const def = getConnector(input.connector);
  if (def === undefined) throw new Error(`no connector ${input.connector}`);
  const host = hostOf(def, settings);
  const names = Object.keys(secrets);
  return commitChange(db, {
    actor,
    action: 'connection.create',
    object: { kind: 'connection', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const owner = boxOwner({ id, connector: input.connector, host, settings });
      const box = names.length === 0 ? null : sealSecrets(tx.tenantId, owner, secrets);
      await tx.query(
        `insert into tenant.integration_connections
           (tenant_id, id, key, name, connector, host, settings, secret_box, secret_names, status)
         values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::text[], $10)`,
        [
          tx.tenantId,
          id,
          `c_${id.replaceAll('-', '').slice(-12)}`,
          'Test connection',
          input.connector,
          host,
          JSON.stringify(settings),
          box === null ? null : JSON.stringify(box),
          names,
          input.status ?? 'active',
        ],
      );
      return id;
    },
    audit: () => ({}),
    events: () => [{ topic: 'connection.create', payload: { connectionId: id } }],
  });
}
