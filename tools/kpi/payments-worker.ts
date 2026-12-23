// TWS9S08: the child processes of `node tools/kpi/payments.mjs`. Always started as
// `node --import tsx tools/kpi/payments-worker.ts <mode> <json>` (never through the `tsx` command,
// whose wrapper process would take a SIGKILL meant for the worker), with an IPC channel and the
// connection URLs of the measurement's own database. A child ends when the harness is gone. Modes:
//
//   standin  the stand-in for Stripe, without its limit on refunds. Every other child gets a way in
//            of its own (`door`), so each request is known by the process that sent it: `asked`
//            holds them all, and an armed kill (`arm`) takes the process whose request is at the
//            stand-in's `received` or `done`. Events go to the harness, which delivers them.
//   tenants  {"count":n}: the tenants, each with an owner, the feature and an account.
//   app      the real client app behind a port. Two paths beside it: `/kpi/start` (the change of a
//            module that starts a payment) and `/kpi/sign-in`. The header `x-kpi-kill` ends the
//            process in the handler of the purpose, before the commit (`handler`), or when the app
//            has answered 200 and nothing has left the process (`committed`).
//   worker   the real job worker, started when the harness says `go`. `arm` ends it in the same two
//            places; it tells the harness when it starts and ends a job of payments.
//
// A process that ends itself writes `KP_KILL <kind> <history>` first. Nothing here changes what the
// product does; the purpose `kpi.effect` writes each effect in the transaction of the state.
import { AsyncLocalStorage } from 'node:async_hooks';
import { subscribe } from 'node:diagnostics_channel';
import { writeSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import {
  type AddressInfo,
  connect as connectTo,
  createServer as createDoor,
  type Socket,
} from 'node:net';
import { pathToFileURL } from 'node:url';
import type { ConfigObject } from '../../packages/config/src/index.ts';
import { commitVersion } from '../../packages/config/src/server/index.ts';
import { newId } from '../../packages/db/src/id.ts';
import {
  assertSafeDbRole,
  commitChange,
  getTenantDb,
  setTransactionLimitMs,
  type TenantWriteTx,
  writeEvent,
} from '../../packages/db/src/index.ts';
import { assertDispatchConfigured } from '../../packages/db/src/queue.ts';
import { jobByName, startWorker } from '../../packages/jobs/src/index.ts';
import { setUserRoles } from '../../packages/permissions/src/server/index.ts';
import { registerServerJobs } from '../../packages/server/src/jobs/index.ts';
import {
  definePaymentPurpose,
  PAYMENTS_DAILY_JOB,
  PAYMENTS_LOOK_JOB,
  PAYMENTS_REFUND_JOB,
  type PaymentRow,
  type PreparePaymentInput,
  preparePayment,
} from '../../packages/server/src/tenant-payments/index.ts';
import { setPaymentSeamsForTests } from '../../packages/server/src/tenant-payments/seams.ts';
import { seedTenant, signInAs, testApp } from '../../packages/server/src/testing.ts';
import {
  giveAccount,
  type PaymentsRig,
  prepared,
  setPayments,
  testSeams,
} from '../../packages/server/test/tenant-payments/support.ts';
import { parseForm, startStripeMock } from '../stripe-mock/server.mjs';

/** The purpose of the measured payments, and the topic of its effects. */
export const PURPOSE = 'kpi.effect';

const tell = (message: unknown): void => {
  process.send?.(message);
};

type Handlers = Record<string, (...args: never[]) => unknown>;
/** Answers the calls of the harness: `{ id, name, args }` with `{ id, result }` or `{ id, error }`. */
function serve(handlers: Handlers): void {
  process.on('message', async (call: { id: number; name: string; args: never[] }) => {
    try {
      const handler = handlers[call.name];
      if (handler === undefined) throw new Error(`no call ${call.name}`);
      tell({ id: call.id, result: (await handler(...call.args)) ?? null });
    } catch (error) {
      tell({ id: call.id, error: error instanceof Error ? error.message : String(error) });
    }
  });
}

// ---------- kills and the purpose ----------

interface Doom {
  kind: 'handler' | 'committed';
  history: number | null;
}
/** The kill a request of the harness carries. */
const doomed = new AsyncLocalStorage<Doom | null>();
/** The kill the harness armed in a worker, for the next job that gets there. */
let armed: Doom | null = null;

/** Ends this process; the line is written before the signal, because nothing is after it. */
function end({ kind, history }: Doom): Promise<void> {
  writeSync(1, `KP_KILL ${kind} ${history ?? '-'}\n`);
  process.kill(process.pid, 'SIGKILL');
  // Not left after the signal: the event loop does not turn again.
  return new Promise((resolve) => setTimeout(resolve, 5_000));
}

async function effect(tx: TenantWriteTx, p: PaymentRow, kind: string, amountMinor: number) {
  await writeEvent(tx, { topic: PURPOSE, payload: { paymentId: p.id, kind, amountMinor } });
  const doom = doomed.getStore() ?? armed;
  if (doom?.kind === 'handler') await end(doom);
}

function definePurpose(): void {
  definePaymentPurpose({
    key: PURPOSE,
    paid: (tx, p) => effect(tx, p, 'paid', p.amountMinor),
    waiting: async () => {},
    expired: (tx, p) => effect(tx, p, 'expired', p.amountMinor),
    refunded: (tx, p, amountMinor) => effect(tx, p, 'refunded', amountMinor),
    disputed: async () => {},
    differs: async () => {},
  });
}

// ---------- standin ----------

/** One request of a child, as the stand-in had it. Ids only. */
interface Asked {
  pid: number;
  op: string;
  /** The account it named; null for a call about an account. */
  account: string | null;
  /** The id in the path. */
  id: string | null;
  intent: string | null;
  paymentRef: string | null;
  refundRef: string | null;
  at: number;
  doneAt: number | null;
  /** `refunds.list`: what was given back by hand, as the answer says it. */
  handMinor: number | null;
}
interface Arm {
  kind: string;
  op: string;
  phase: 'received' | 'done';
  paymentId: string;
  history: number;
}

type Params = {
  payment_intent?: string;
  client_reference_id?: string;
  metadata?: Record<string, string>;
};

async function standin(): Promise<void> {
  const mock = await startStripeMock({
    port: 0,
    connect: {
      enforceRefundLimit: false,
      deliver: async (payload: string) => {
        tell({ event: payload });
        return { status: 200 };
      },
    },
  });
  const { connect } = mock;
  const asked: Asked[] = [];
  const hands: { id: string; intent: string; amountMinor: number; at: number }[] = [];
  let arms: Arm[] = [];

  // Which child is at the other end of a connection: its door joins the two and knows both.
  interface Way {
    door: { pid: number | null };
    from: Socket;
  }
  const ways = new Map<number, Way>();
  async function makeDoor(): Promise<{ port: number; door: Way['door'] }> {
    const door = { pid: null };
    const server = createDoor((from) => {
      const to = connectTo(mock.port, '127.0.0.1');
      let port = 0;
      to.once('connect', () => {
        port = to.localPort as number;
        ways.set(port, { door, from });
        from.pipe(to);
        to.pipe(from);
      });
      for (const [one, other] of [
        [from, to],
        [to, from],
      ] as const) {
        one.on('error', () => other.destroy());
        one.on('close', () => other.destroy());
      }
      to.on('close', () => ways.delete(port));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { port: (server.address() as AddressInfo).port, door };
  }
  const doors = new Map<number, Way['door']>();

  // The hooks of the stand-in do not say whose request they are about; the request itself is
  // carried to them by the context it was received in.
  const requests = new AsyncLocalStorage<{ req: IncomingMessage; body: Buffer[]; asked?: Asked }>();
  subscribe('http.server.request.start', (message) => {
    const { request: req } = message as { request: IncomingMessage };
    const body: Buffer[] = [];
    req.on('data', (chunk: Buffer) => body.push(chunk));
    requests.enterWith({ req, body });
  });
  const gone = (socket: Socket) =>
    socket.destroyed ? undefined : new Promise((resolve) => socket.once('close', resolve));
  /** Requests that make something, from their arrival to the end of their work. */
  let making = 0;

  connect.onRequest(async ({ op, phase }) => {
    const request = requests.getStore();
    if (request === undefined) throw new Error('a request without its context');
    const { req, body } = request;
    const way = ways.get(req.socket.remotePort as number);
    // Without a door it is the harness's own, in the place of an account's owner.
    if (way === undefined) return;
    const { pid } = way.door;
    if (pid === null) throw new Error('a request of a child nobody named');
    const makes = op === 'sessions.create' || op === 'refunds.create';
    if (phase === 'received') {
      const url = new URL(req.url ?? '/', mock.url);
      const text = req.method === 'GET' ? url.search.slice(1) : Buffer.concat(body).toString();
      const params = (url.pathname.startsWith('/v2/') ? {} : parseForm(text)) as Params;
      request.asked = {
        pid,
        op,
        account: (req.headers['stripe-account'] as string | undefined) ?? null,
        id: op.endsWith('.read') ? (url.pathname.split('/').at(-1) as string) : null,
        intent: params.payment_intent ?? null,
        paymentRef: params.client_reference_id ?? params.metadata?.erp_payment ?? null,
        refundRef: params.metadata?.erp_refund ?? null,
        at: Date.now(),
        doneAt: null,
        handMinor: null,
      };
      asked.push(request.asked);
      if (makes) making += 1;
    }
    const one = request.asked as Asked;
    if (phase === 'done') {
      one.doneAt = Date.now();
      if (makes) making -= 1;
      if (op === 'refunds.list') {
        one.handMinor = [...connect.state.refunds.values()]
          .map((r) => r.object)
          .filter((r) => r.payment_intent === one.intent && !r.metadata.erp_refund)
          .reduce((sum, r) => sum + (r.status === 'failed' ? 0 : r.amount), 0);
      }
    }
    const arm = arms.find(
      (a) => a.op === op && a.phase === phase && a.paymentId === one.paymentRef,
    );
    if (arm === undefined) return;
    arms = arms.filter((a) => a !== arm);
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      return; // It had ended before.
    }
    tell({ killed: { pid, kind: arm.kind, history: arm.history } });
    // The stand-in goes on when the process is gone.
    await gone(way.from);
  });

  serve({
    ...(connect as unknown as Handlers),
    door: async () => {
      const { port, door } = await makeDoor();
      doors.set(port, door);
      return port;
    },
    own: (port: number, pid: number) => {
      (doors.get(port) as Way['door']).pid = pid;
    },
    arm: (arm: Arm) => {
      arms.push(arm);
    },
    disarm: () => {
      arms = [];
    },
    /** As Stripe after a day: nothing that makes something is under way then. */
    forget: async () => {
      const until = Date.now() + 30_000;
      while (making > 0) {
        if (Date.now() > until) throw new Error('requests stay under way');
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      connect.forgetKeys();
    },
    hand: async (intent: string, amountMinor: number) => {
      const { id } = await connect.refundByHand(intent, amountMinor);
      hands.push({ id, intent, amountMinor, at: Date.now() });
    },
    /** The owner of another account makes a session there that names our payment, and it is paid. */
    decoy: async (d: {
      account: string;
      paymentId: string;
      amountMinor: number;
      currency: string;
    }) => {
      const form = new URLSearchParams({
        mode: 'payment',
        client_reference_id: d.paymentId,
        'metadata[erp_payment]': d.paymentId,
        'payment_intent_data[metadata][erp_payment]': d.paymentId,
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': d.currency.toLowerCase(),
        'line_items[0][price_data][unit_amount]': String(d.amountMinor),
        'line_items[0][price_data][product_data][name]': 'Decoy',
        success_url: 'https://shop.example.test/thanks',
      });
      const res = await fetch(`${mock.url}/v1/checkout/sessions`, {
        method: 'POST',
        headers: { authorization: 'Bearer sk_test_decoy', 'stripe-account': d.account },
        body: form,
      });
      const session = (await res.json()) as { id?: string };
      if (!session.id) throw new Error(`the decoy was refused: ${res.status}`);
      const paid = await connect.paySession(session.id);
      return { sessionId: session.id, intentId: paid.payment_intent };
    },
    report: () => ({ books: connect.books(), asked, hands }),
  } as Handlers);
  tell({ ready: { port: mock.port } });
}

// ---------- tenants ----------

async function tenants({ count }: { count: number }): Promise<void> {
  const control = async (id: string, change: object) => {
    const res = await fetch(`${process.env.STRIPE_MOCK_URL}/mock/connect/set-account`, {
      method: 'POST',
      body: JSON.stringify({ id, ...change }),
    });
    if (!res.ok) throw new Error(`set-account answered ${res.status}`);
  };
  const rig = { mock: { connect: { setAccount: control } } } as unknown as PaymentsRig;
  const actor = { userId: null, staffId: null, requestId: 'payments-kpi' };
  const made = [];
  for (let n = 1; n <= count; n += 1) {
    const email = `owner${n}@payments-kpi.test`;
    const { tenantId, host, users } = await seedTenant({
      subdomain: `pay${n}`,
      plan: 'payments_kpi',
      users: [email],
    });
    const role = { id: newId(), kind: 'role', key: 'x_owner', rev: 1 };
    const body = { name: { en: 'Owner' }, grants: { customize: true }, rules: {} };
    await commitVersion(getTenantDb(tenantId), actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [],
      doc: { schemaVersion: 1, objects: [{ ...role, body } as ConfigObject] },
    });
    await setUserRoles(getTenantDb(tenantId), actor, users[email] as string, [role.id]);
    await setPayments(tenantId, true);
    made.push({ tenantId, host, email, accountId: await giveAccount(rig, tenantId) });
  }
  tell({ ready: { tenants: made } });
}

// ---------- app ----------

/** Starts a payment as a module does: inside a change of its own. */
function startPayment(tenantId: string, input: PreparePaymentInput) {
  return commitChange(getTenantDb(tenantId), {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'kpi.order',
    object: { kind: 'kpi', id: input.commandId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => preparePayment(tx, input),
    audit: () => ({}),
    events: () => [{ topic: 'kpi.ordered', payload: {} }],
  });
}

async function app(): Promise<void> {
  definePurpose();
  setPaymentSeamsForTests(testSeams);
  const client = testApp();

  async function answer(req: IncomingMessage, body: Buffer): Promise<Response> {
    if (req.url === '/kpi/start') {
      const { tenantId, input } = JSON.parse(body.toString());
      return Response.json(prepared(await startPayment(tenantId, input)));
    }
    if (req.url === '/kpi/sign-in') {
      const { email, host } = JSON.parse(body.toString());
      return Response.json({ cookie: (await signInAs(email, host)).cookie });
    }
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      const own = name === 'x-kpi-kill' || name === 'connection' || name === 'host';
      if (!own && typeof value === 'string') headers.set(name, value);
    }
    return client.fetch(
      new Request(`https://${req.headers.host}${req.url}`, {
        method: req.method ?? 'GET',
        headers,
        ...(body.length > 0 ? { body: new Uint8Array(body) } : {}),
      }),
    );
  }

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const [kind, history] = String(req.headers['x-kpi-kill'] ?? '').split(':');
    const doom = kind ? ({ kind, history: Number(history) } as Doom) : null;
    try {
      const response = await doomed.run(doom, () => answer(req, Buffer.concat(chunks)));
      const text = await response.text();
      if (doom?.kind === 'committed' && response.status === 200) await end(doom);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(text);
    } catch (error) {
      console.error(`payments-worker app: ${error instanceof Error ? error.stack : error}`);
      res.writeHead(599);
      res.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  tell({ ready: { port: (server.address() as AddressInfo).port } });
}

// ---------- worker ----------

async function worker(): Promise<void> {
  setTransactionLimitMs(30_000); // a worker's transaction limit, as `pnpm worker`
  await assertSafeDbRole('client');
  assertDispatchConfigured();
  definePurpose();
  registerServerJobs();
  let busy = 0;
  for (const name of [PAYMENTS_LOOK_JOB, PAYMENTS_REFUND_JOB, PAYMENTS_DAILY_JOB]) {
    const job = jobByName(name);
    if (job === undefined) throw new Error(`no job ${name}`);
    const { handler } = job;
    job.handler = async (ctx) => {
      busy += 1;
      tell({ busy });
      try {
        return await handler({
          ...ctx,
          async commit(change) {
            const result = await ctx.commit(change);
            if (armed?.kind === 'committed') await end(armed);
            return result;
          },
        });
      } finally {
        busy -= 1;
        tell({ busy });
      }
    };
  }
  serve({
    arm: (doom: Doom | null) => {
      armed = doom;
    },
    go: async () => {
      await startWorker({
        role: 'client',
        kind: 'worker',
        queues: ['interactive', 'automation', 'bulk', 'pdf'],
        dispatch: true,
        build: null,
        // The other schedules of the product have nothing to do with money.
        scheduleNames: [PAYMENTS_DAILY_JOB],
      });
    },
  } as Handlers);
  tell({ ready: {} });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.on('disconnect', () => process.exit(0));
  const mode = process.argv[2] ?? '';
  const modes: Record<string, (config: never) => Promise<void>> = { standin, tenants, app, worker };
  try {
    const run = modes[mode];
    if (run === undefined) throw new Error('no such mode');
    await run(JSON.parse(process.argv[3] ?? '{}') as never);
  } catch (error) {
    console.error(
      `payments-worker ${mode}: ${error instanceof Error ? (error.stack ?? error.message) : error}`,
    );
    process.exit(1);
  }
}
