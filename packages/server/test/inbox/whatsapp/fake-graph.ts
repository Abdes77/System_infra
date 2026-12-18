// A stand-in for graph.facebook.com and Meta's media host (TINB2S04), answering the calls of the
// WhatsApp channel the way the documentation shows. Ported from the owner's repository
// (`packages/channels/whatsapp/src/testing/fake-graph.ts`, see THIRD_PARTY.md); test code only.
// Changed: the source's fake was a `fetch`; here it is the handler of the egress package's local
// HTTPS test server (`startTestServer`), which the real outgoing-call gate reaches through
// `connect`, so every call the adapter makes goes through the connector, the gate and its
// secret injection. Not ported: the Embedded Signup paths (`/oauth/access_token`, `register`,
// `subscribed_apps`) and the template writes (not ported code).
//
// `graphTransport` runs the `whatsapp_cloud` connector's operations through such a gate without a
// database, with `callConnector`'s result shape, for the adapter's own tests; the send job's tests
// use the real `callConnector`.
import type { JsonObject } from '@erp/config';
import type { Egress } from '@erp/egress';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import type { ConnectorCallResult } from '../../../src/connectors/call.ts';
import {
  type ConnectorDef,
  policyFor,
  WHATSAPP_MEDIA_HOST,
  whatsappCloud,
} from '../../../src/connectors/index.ts';
import {
  type ConnectorTransport,
  connectorTransportFrom,
} from '../../../src/inbox/channels/connector-transport.ts';
import { GRAPH_HOST } from '../../../src/inbox/meta/graph.ts';
import { FIXTURE_PHONE_NUMBER_ID, FIXTURE_WABA_ID } from './fixtures.ts';

export interface FakeGraphCall {
  readonly method: string;
  /** The path without the version: "/106540352242922/messages". */
  readonly path: string;
  readonly query: Record<string, string>;
  readonly token: string | null;
  readonly idempotencyKey: string | null;
  readonly json: unknown;
  /** True when the fake answered with an error (`failNext`). */
  readonly failed: boolean;
}

export interface FakeTemplate {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  components: unknown[];
}

export interface FakeGraph {
  /** The handler of the local test server. */
  readonly handle: (req: RecordedRequest) => TestReply;
  readonly calls: FakeGraphCall[];
  /** Templates the fake business account holds. */
  readonly templates: FakeTemplate[];
  /** Phone numbers of the fake business account. */
  readonly phoneNumbers: {
    id: string;
    display_phone_number: string;
    verified_name: string;
    quality_rating?: string;
  }[];
  /** The next call whose path matches (and method, if given) answers with this Graph error. */
  failNext(
    match: RegExp,
    error: { code: number; status?: number; details?: string; method?: string },
  ): void;
  /** Calls to `/{phone}/messages` that sent a message (not read receipts). */
  sent(): Record<string, unknown>[];
  /** Read receipts and typing indicators. */
  receipts(): Record<string, unknown>[];
}

const json = (body: unknown, status = 200): TestReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export function createFakeGraph(options: { readonly mediaBytes?: Uint8Array } = {}): FakeGraph {
  const calls: FakeGraphCall[] = [];
  const failures: {
    match: RegExp;
    method?: string;
    code: number;
    status: number;
    details?: string;
  }[] = [];
  const templates: FakeTemplate[] = [];
  const phoneNumbers = [
    {
      id: FIXTURE_PHONE_NUMBER_ID,
      display_phone_number: '+1 555-078-3881',
      verified_name: 'Summit Roofing',
      quality_rating: 'GREEN',
    },
  ];
  let sentCount = 0;
  const mediaBytes = options.mediaBytes ?? new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

  const handle = (req: RecordedRequest): TestReply => {
    const isGraph = /^\/v\d+\.\d+\//.test(req.path);
    const path = isGraph ? req.path.replace(/^\/v\d+\.\d+/, '') : req.path;
    const parsed = req.body.length > 0 ? (JSON.parse(req.body) as unknown) : null;
    const method = req.method;
    const failure = failures.findIndex(
      (item) => item.match.test(path) && (item.method === undefined || item.method === method),
    );
    const auth = req.headers.authorization;
    calls.push({
      method,
      path,
      query: req.query,
      token: auth?.replace(/^Bearer /, '') ?? null,
      idempotencyKey: req.headers['idempotency-key'] ?? null,
      json: parsed,
      failed: failure >= 0,
    });
    if (failure >= 0) {
      const [item] = failures.splice(failure, 1);
      return json(
        {
          error: {
            message: `(#${item?.code}) Test failure`,
            type: 'OAuthException',
            code: item?.code,
            error_data: { messaging_product: 'whatsapp', details: item?.details ?? 'Test failure' },
            fbtrace_id: 'FAKE',
          },
        },
        item?.status,
      );
    }

    if (!isGraph && path.startsWith('/whatsapp_business/attachments')) {
      return {
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
        body: mediaBytes.slice(),
      };
    }
    if (/^\/\d+\/messages$/.test(path) && method === 'POST') {
      const payload = parsed as Record<string, unknown>;
      if (payload.status === 'read') return json({ success: true });
      sentCount += 1;
      const input = String(payload.to ?? payload.recipient);
      return json({
        messaging_product: 'whatsapp',
        contacts: [{ input, wa_id: input.replace('+', '') }],
        messages: [{ id: `wamid.SENT-${sentCount}` }],
      });
    }
    if (/^\/\d+\/phone_numbers$/.test(path)) {
      return json({ data: phoneNumbers, paging: { cursors: { before: 'a', after: 'b' } } });
    }
    if (/^\/\d+\/message_templates$/.test(path) && method === 'GET') {
      return json({ data: templates, paging: { cursors: { before: 'a', after: 'b' } } });
    }
    const single = /^\/(\d+)$/.exec(path);
    if (single !== null) {
      const id = single[1] as string;
      const number = phoneNumbers.find((item) => item.id === id);
      if (number !== undefined) {
        return json({ ...number, quality_rating: 'GREEN', code_verification_status: 'VERIFIED' });
      }
      if (id === FIXTURE_WABA_ID) return json({ id, name: 'Summit Roofing' });
      // A media id.
      return json({
        messaging_product: 'whatsapp',
        url: `https://${WHATSAPP_MEDIA_HOST}/whatsapp_business/attachments/?mid=${id}`,
        mime_type: 'image/jpeg',
        sha256: 'abc',
        file_size: mediaBytes.byteLength,
        id,
      });
    }
    return json(
      { error: { message: `Unknown path ${path}`, code: 100, type: 'GraphMethodException' } },
      400,
    );
  };

  const posted = () =>
    calls
      .filter((call) => call.path.endsWith('/messages') && call.method === 'POST' && !call.failed)
      .map((call) => call.json as Record<string, unknown>);

  return {
    handle,
    calls,
    templates,
    phoneNumbers,
    failNext(match, error) {
      failures.push({
        match,
        code: error.code,
        status: error.status ?? 400,
        ...(error.details === undefined ? {} : { details: error.details }),
        ...(error.method === undefined ? {} : { method: error.method }),
      });
    },
    sent: () => posted().filter((body) => body.status !== 'read'),
    receipts: () => posted().filter((body) => body.status === 'read'),
  };
}

export interface FakeGraphServer {
  readonly graph: FakeGraph;
  readonly server: TestServer;
  /** The outgoing-call gate that reaches Meta's hosts on this server. */
  readonly gate: Egress;
  /** Starts again with a fresh fake (its calls and failures), on the same server. */
  reset(options?: { readonly mediaBytes?: Uint8Array }): FakeGraph;
  close(): Promise<void>;
}

/** The fake on a local HTTPS server, and a gate whose Meta hosts go to it. */
export async function startFakeGraph(): Promise<FakeGraphServer> {
  let graph = createFakeGraph();
  const server = await startTestServer((req) => graph.handle(req));
  const hosts = [GRAPH_HOST, WHATSAPP_MEDIA_HOST];
  const target = { address: '127.0.0.1', port: server.port };
  const gate = createTestEgress({
    resolve: Object.fromEntries(hosts.map((h) => [h, ['127.0.0.1']])),
    allowAddresses: ['127.0.0.1'],
    connect: Object.fromEntries(hosts.map((h) => [h, target])),
  });
  return {
    get graph() {
      return graph;
    },
    server,
    gate,
    reset(options) {
      graph = createFakeGraph(options);
      return graph;
    },
    close: () => server.close(),
  };
}

/**
 * A transport that runs the operations of `connector` (default `whatsapp_cloud`; the Messenger and
 * Instagram tests pass `meta_messaging`, TINB2S05) through `gate` with `settings` and `secrets`,
 * answering as `callConnector` does (`http_<status>` and the detail the operation reads for an
 * error answer, the gate's code when no answer came), without a database.
 */
export function graphTransport(
  gate: Egress,
  settings: JsonObject,
  secrets: Record<string, string>,
  connector: ConnectorDef = whatsappCloud,
): ConnectorTransport {
  return connectorTransportFrom(
    '11111111-1111-4111-8111-111111111111',
    async (key, input, idem) => {
      const op = connector.operations.find((o) => o.key === key);
      if (op === undefined)
        return { ok: false, code: 'unknown_operation', ms: 0, transient: false };
      const { policy: extra, ...req } = op.build({ host: GRAPH_HOST, settings }, input);
      const derived = connector.deriveSecrets?.(secrets) ?? {};
      let res: Awaited<ReturnType<Egress['request']>>;
      try {
        res = await gate.request(
          {
            ...req,
            headers: { ...(req.headers ?? {}), 'idempotency-key': idem },
            secrets: { ...secrets, ...derived },
          },
          { ...policyFor(connector, settings), ...extra },
        );
      } catch (error) {
        const code = (error as { code?: string }).code ?? 'egress_failed';
        return {
          ok: false,
          code,
          ms: 0,
          transient: ['timeout', 'connect_failed', 'dns_failed'].includes(code),
        };
      }
      if (res.status >= 400) {
        const detail = op.readError?.(res) ?? null;
        const result: ConnectorCallResult = {
          ok: false,
          code: `http_${res.status}`,
          status: res.status,
          ms: res.ms,
          transient: res.status === 429 || res.status >= 500,
          ...(detail === null ? {} : { detail }),
        };
        return result;
      }
      return { ok: true, status: res.status, output: op.read(res), ms: res.ms };
    },
  );
}
