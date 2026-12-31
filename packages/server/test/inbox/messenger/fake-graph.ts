// A stand-in for graph.facebook.com (TINB2S05), answering the calls of the Messenger and
// Instagram channels the way the documentation shows: the Send API on `/{page-id}/messages`
// (messages and sender actions) and the User Profile API (`GET /{psid|igsid}?fields=…`). Ported
// from the owner's repository (`packages/channels/messenger-instagram/src/testing/fake-graph.ts`,
// see THIRD_PARTY.md); test code only. Changed as TINB2S04's WhatsApp fake: the source's `fetch`
// fake is the handler of the egress package's local HTTPS test server, which the real
// outgoing-call gate reaches through `connect`, so every call goes through the `meta_messaging`
// connector, the gate and its secret injection; the call records the idempotency key. Not ported:
// Facebook Login (`/oauth/access_token`, `/me/accounts`, `subscribed_apps`; OAuth is out of
// scope), attachment uploads and the CDN download (TINB2S08b). New: the profile answers.
//
// `metaTransport` runs the connector's operations through the gate without a database (the
// WhatsApp fake's `graphTransport`, with the `meta_messaging` connector).
import type { Egress } from '@erp/egress';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import { metaMessaging } from '../../../src/connectors/index.ts';
import type { ConnectorTransport } from '../../../src/inbox/channels/connector-transport.ts';
import { GRAPH_HOST } from '../../../src/inbox/meta/graph.ts';
import { graphTransport } from '../whatsapp/fake-graph.ts';
import { FIXTURE_IGSID, FIXTURE_PSID } from './fixtures.ts';

export interface FakeGraphCall {
  readonly method: string;
  /** The path without the version: "/682498171943165/messages". */
  readonly path: string;
  readonly query: Record<string, string>;
  readonly token: string | null;
  readonly idempotencyKey: string | null;
  readonly json: unknown;
  /** True when the fake answered with an error (`failNext`). */
  readonly failed: boolean;
}

export interface FakeMetaGraph {
  /** The handler of the local test server. */
  readonly handle: (req: RecordedRequest) => TestReply;
  readonly calls: FakeGraphCall[];
  /** The people the User Profile API knows, by their PSID or IGSID. */
  readonly profiles: Map<string, { name?: string; username?: string }>;
  /** The next call whose path matches (and method, if given) answers with this Graph error. */
  failNext(
    match: RegExp,
    error: { code: number; subcode?: number; status?: number; method?: string },
  ): void;
  /** Send API calls that sent a message (not sender actions). */
  sent(): Record<string, unknown>[];
  /** Sender actions (typing, mark_seen). */
  actions(): Record<string, unknown>[];
  /** Calls of the User Profile API. */
  profileCalls(): FakeGraphCall[];
}

const json = (body: unknown, status = 200): TestReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export function createFakeMetaGraph(): FakeMetaGraph {
  const calls: FakeGraphCall[] = [];
  const failures: {
    match: RegExp;
    method?: string;
    code: number;
    subcode?: number;
    status: number;
  }[] = [];
  const profiles = new Map<string, { name?: string; username?: string }>([
    [FIXTURE_PSID, { name: 'Sheena Nelson' }],
    [FIXTURE_IGSID, { name: 'Sheena', username: 'sheena.roofs' }],
  ]);
  let sentCount = 0;

  const handle = (req: RecordedRequest): TestReply => {
    const path = req.path.replace(/^\/v\d+\.\d+/, '');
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
            ...(item?.subcode === undefined ? {} : { error_subcode: item.subcode }),
            fbtrace_id: 'FAKE',
          },
        },
        item?.status,
      );
    }
    if (/^\/\d+\/messages$/.test(path) && method === 'POST') {
      const payload = parsed as Record<string, unknown>;
      const recipient = (payload.recipient as { id: string }).id;
      if (payload.sender_action !== undefined) return json({ recipient_id: recipient });
      sentCount += 1;
      return json({ recipient_id: recipient, message_id: `m_SENT-${sentCount}` });
    }
    const single = /^\/(\d+)$/.exec(path);
    if (single !== null && method === 'GET') {
      const id = single[1] as string;
      const profile = profiles.get(id);
      if (profile !== undefined) return json({ id, ...profile });
    }
    return json(
      { error: { message: `Unknown path ${path}`, code: 100, type: 'GraphMethodException' } },
      400,
    );
  };

  const messageCalls = () =>
    calls
      .filter((call) => call.path.endsWith('/messages') && call.method === 'POST' && !call.failed)
      .map((call) => call.json as Record<string, unknown>);

  return {
    handle,
    calls,
    profiles,
    failNext(match, error) {
      failures.push({
        match,
        code: error.code,
        status: error.status ?? 400,
        ...(error.subcode === undefined ? {} : { subcode: error.subcode }),
        ...(error.method === undefined ? {} : { method: error.method }),
      });
    },
    sent: () => messageCalls().filter((body) => body.sender_action === undefined),
    actions: () => messageCalls().filter((body) => body.sender_action !== undefined),
    profileCalls: () => calls.filter((call) => /^\/\d+$/.test(call.path) && call.method === 'GET'),
  };
}

export interface FakeMetaGraphServer {
  readonly graph: FakeMetaGraph;
  readonly server: TestServer;
  /** The outgoing-call gate that reaches the Graph API on this server. */
  readonly gate: Egress;
  /** Starts again with a fresh fake (its calls, profiles and failures), on the same server. */
  reset(): FakeMetaGraph;
  close(): Promise<void>;
}

/** The fake on a local HTTPS server, and a gate whose Graph host goes to it. */
export async function startFakeMetaGraph(): Promise<FakeMetaGraphServer> {
  let graph = createFakeMetaGraph();
  const server = await startTestServer((req) => graph.handle(req));
  const gate = createTestEgress({
    resolve: { [GRAPH_HOST]: ['127.0.0.1'] },
    allowAddresses: ['127.0.0.1'],
    connect: { [GRAPH_HOST]: { address: '127.0.0.1', port: server.port } },
  });
  return {
    get graph() {
      return graph;
    },
    server,
    gate,
    reset() {
      graph = createFakeMetaGraph();
      return graph;
    },
    close: () => server.close(),
  };
}

/** A transport running the `meta_messaging` connector's operations for the Page `pageId`. */
export function metaTransport(
  gate: Egress,
  pageId: string,
  token: string,
  instagramAccountId?: string,
): ConnectorTransport {
  return graphTransport(
    gate,
    { pageId, ...(instagramAccountId === undefined ? {} : { instagramAccountId }) },
    { pageAccessToken: token },
    metaMessaging,
  );
}
