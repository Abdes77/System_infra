// A receiver of outgoing webhooks for tests, standing in for the system a workspace sends to: it
// records every request, checks its signature with the secret of the test's endpoints, and answers
// what it is told to, then `200`. The idea and its scripted answers come from the owner's
// customer-support code (THIRD_PARTY.md); the server and the gate are those of
// `@erp/egress/testing`, so a call runs through every check of the product and only the socket
// goes to the local server.
import type { Egress, EgressPolicy, EgressRequest, EgressResponse } from '@erp/egress';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
} from '@erp/egress/testing';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { newWebhookSecret, verifyWebhookSignature } from '../../src/webhooks/sign.ts';

/** The host of an endpoint unless a test names another one. */
export const HOOK_HOST = 'hooks.example.test';
/** Another host of the same receiver. */
export const OTHER_HOST = 'other.example.test';
/** Resolves to a private address. */
export const PRIVATE_HOST = 'inside.example.test';

export interface ReceivedWebhook extends RecordedRequest {
  json: unknown;
  /** Whether a signature of the call is the one of `secret`, and its time is now. */
  verified: boolean;
}

/** A status with an empty body, or a whole reply (`{ hang: true }` never answers). */
export type ScriptedAnswer = number | TestReply;
/** Stands between the job and the gate: calls `send`, or fails as a crash would. */
export type Intercept = (
  req: EgressRequest,
  policy: EgressPolicy,
  send: Egress['request'],
) => Promise<EgressResponse>;

export interface WebhookReceiver {
  /** The secret the calls are checked with. */
  readonly secret: string;
  readonly received: ReceivedWebhook[];
  /** TCP connections accepted so far. */
  readonly connections: number;
  /** The next answers, in order; `200` once they are used up. */
  answerWith(...answers: ScriptedAnswer[]): void;
  /** What runs in place of the gate's request; null: the gate's own. */
  intercept: Intercept | null;
  /** Forgets what was received and scripted. */
  reset(): void;
  /** Closes the server and gives the process its own gate back. */
  close(): Promise<void>;
}

/** Whether one of the signatures of a received call is made with `secret`. */
export const signedWith = (call: RecordedRequest | undefined, secret: string): boolean =>
  call !== undefined &&
  verifyWebhookSignature(secret, call.headers, call.body, Math.floor(Date.now() / 1000));

/** Starts the receiver and makes the process's gate reach it (`setEgressForTests`). */
export async function startWebhookReceiver(): Promise<WebhookReceiver> {
  const secret = newWebhookSecret();
  const received: ReceivedWebhook[] = [];
  const script: ScriptedAnswer[] = [];
  const server = await startTestServer((req) => {
    received.push({ ...req, json: JSON.parse(req.body), verified: signedWith(req, secret) });
    const next = script.shift() ?? 200;
    if (typeof next !== 'number') return next;
    // A redirect names an address of this receiver, so following it would be seen.
    const redirects = next >= 300 && next < 400;
    return redirects
      ? { status: next, headers: { location: `https://${OTHER_HOST}/moved` } }
      : { status: next };
  });
  const target = { address: '127.0.0.1', port: server.port };
  const gate = createTestEgress({
    resolve: {
      [HOOK_HOST]: ['127.0.0.1'],
      [OTHER_HOST]: ['127.0.0.1'],
      [PRIVATE_HOST]: ['10.0.0.5'],
    },
    allowAddresses: ['127.0.0.1'],
    connect: { [HOOK_HOST]: target, [OTHER_HOST]: target, [PRIVATE_HOST]: target },
  });
  const receiver: WebhookReceiver = {
    secret,
    received,
    get connections() {
      return server.connections;
    },
    answerWith: (...answers) => void script.push(...answers),
    intercept: null,
    reset() {
      received.length = 0;
      script.length = 0;
      receiver.intercept = null;
    },
    async close() {
      setEgressForTests(null);
      await server.close();
    },
  };
  setEgressForTests({
    check: gate.check,
    request: (req, policy) =>
      receiver.intercept
        ? receiver.intercept(req, policy, gate.request)
        : gate.request(req, policy),
  });
  return receiver;
}

/** A gate whose sockets are refused: nothing listens on its port. */
export async function refusingGate(): Promise<Egress> {
  const server = await startTestServer(() => ({ status: 200 }));
  await server.close();
  return createTestEgress({
    resolve: { [HOOK_HOST]: ['127.0.0.1'] },
    allowAddresses: ['127.0.0.1'],
    connect: { [HOOK_HOST]: { address: '127.0.0.1', port: server.port } },
  });
}
