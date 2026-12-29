// TWS9S08, TWS9S15: the child processes of `node tools/kpi/payments.mjs`, which bundles this file
// once (`start` is called by the bundle) and starts each child as `node <bundle> <mode> <json>`,
// with an IPC channel and the connection URLs of the measurement's own database. A child ends when
// the harness is gone. Modes:
//
//   standin  the stand-in for Stripe, without its limit on refunds. Every other child gets a way in
//            of its own (`door`), so each request is known by the process that sent it: `asked`
//            holds them all, with what the books said when it was answered, and an armed kill
//            (`arm`) takes the process whose request is at the stand-in's `received` or `done`.
//            One look can be held back (`hold`, `letGo`) or refused (`refuse`). Events go to the
//            harness, which delivers them.
//   tenants  {"count":n,"first":1}: the tenants, each with an owner, the feature and an account.
//   app      the real client app behind a port. Three paths beside it: `/kpi/start` (the change of
//            a module that starts a payment), `/kpi/accept` (the member's decision about a sum that
//            differs; no procedure offers it yet) and `/kpi/sign-in`. The header `x-kpi-kill` ends the
//            process in the handler of the purpose, before the commit (`handler`), or when the app
//            has answered 200 and nothing has left the process (`committed`).
//   worker   the real job worker, started when the harness says `go`. `arm` ends it in the same two
//            places; it tells the harness which jobs of payments it runs. `schedule` claims the
//            due schedules at once, as its own loop does every 10 seconds.
//
// A process that ends itself writes `KP_KILL <kind> <history>` first. Nothing here changes what the
// product does; the purpose `kpi.effect` writes each effect in the transaction of the state.
import { AsyncLocalStorage } from 'node:async_hooks';
import { subscribe } from 'node:diagnostics_channel';
import { writeSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { flushCompileCache } from 'node:module';
import {
  type AddressInfo,
  connect as connectTo,
  createServer as createDoor,
  type Socket,
} from 'node:net';
import type { ConfigObject } from '../../packages/config/src/index.ts';
import { commitVersion } from '../../packages/config/src/server/index.ts';
import { newId } from '../../packages/db/src/id.ts';
import {
  assertSafeDbRole,
  commitChange,
  getTenantDb,
  setTransactionLimitMs,
  TenantBusyError,
  type TenantWriteTx,
  ValidationError,
  writeEvent,
} from '../../packages/db/src/index.ts';
import { assertDispatchConfigured, openQueue, type Queue } from '../../packages/db/src/queue.ts';
import { jobByName, runSchedules, startWorker } from '../../packages/jobs/src/index.ts';
import { setUserRoles } from '../../packages/permissions/src/server/index.ts';
import { registerServerJobs } from '../../packages/server/src/jobs/index.ts';
import {
  type AcceptPaymentInput,
  acceptPayment,
  definePaymentPurpose,
  PAYMENTS_DAILY_JOB,
  PAYMENTS_LOOK_JOB,
  PAYMENTS_REFUND_JOB,
  PAYMENTS_TELL_JOB,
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
  const { id: paymentId, receivedMinor, dispute } = p;
  const payload = { paymentId, kind, amountMinor, receivedMinor, dispute };
  await writeEvent(tx, { topic: PURPOSE, payload });
  const doom = doomed.getStore() ?? armed;
  if (doom?.kind === 'handler') await end(doom);
}

function definePurpose(): void {
  definePaymentPurpose({
    key: PURPOSE,
    paid: (tx, p) => effect(tx, p, 'paid', p.amountMinor),
    waiting: (tx, p) => effect(tx, p, 'waiting', p.amountMinor),
    expired: (tx, p) => effect(tx, p, 'expired', p.amountMinor),
    refunded: (tx, p, amountMinor) => effect(tx, p, 'refunded', amountMinor),
    disputed: (tx, p) => effect(tx, p, 'disputed', p.amountMinor),
    differs: (tx, p) => effect(tx, p, 'differs', p.amountMinor),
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
  /** `refunds.list`: what was given back by hand, and by anybody, as the answer says it. */
  handMinor: number | null;
  backMinor: number | null;
  /** `disputes.list`: the states of the disputes in the answer. */
  disputes: string[] | null;
}
/** One look at a payment that is held back when its last answer is made. */
interface Hold {
  reached: (held: boolean) => void;
  /** One look alone is held: when its process was killed, the next one passes. */
  isUsed: boolean;
  isHeld: boolean;
  go: Promise<void>;
  letGo: () => void;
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
  /** The refunds that failed after they were made. */
  const failures: { id: string; intent: string; at: number }[] = [];
  /** The payments whose payer chose a method that pays later. */
  const later: string[] = [];
  /** What the books said of a payment from `at` on. */
  const ledger: { intent: string; at: number; backMinor: number; disputes: string[] }[] = [];
  let arms: Arm[] = [];
  const holds = new Map<string, Hold>();
  /** Sessions whose next reading is refused. */
  const refusals = new Set<string>();
  /** Payments whose refunds get no answer. */
  const deaf = new Set<string>();

  const refundsOf = (intent: string | null) =>
    [...connect.state.refunds.values()]
      .map((r) => r.object)
      .filter((r) => r.payment_intent === intent);
  const isLive = (r: { status: string }) => r.status !== 'failed' && r.status !== 'canceled';
  const sumOf = (list: { status: string; amount: number }[]) =>
    list.filter(isLive).reduce((sum, r) => sum + r.amount, 0);
  const disputesOf = (intent: string | null): string[] =>
    [...connect.state.disputes.values()]
      .map((d) => d.object)
      .filter((d) => d.payment_intent === intent)
      .map((d) => d.status);
  /** Writes down what the books say of a payment now; answers the time. */
  const note = (intent: string): number => {
    const at = Date.now();
    const backMinor = sumOf(refundsOf(intent));
    ledger.push({ intent, at, backMinor, disputes: disputesOf(intent) });
    return at;
  };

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
        backMinor: null,
        disputes: null,
      };
      asked.push(request.asked);
      if (op === 'sessions.read' && refusals.delete(request.asked.id as string)) {
        throw Object.assign(new Error('The stand-in was told to refuse this'), { status: 400 });
      }
      if (op === 'refunds.create' && deaf.has(request.asked.paymentRef as string)) {
        throw Object.assign(new Error('The stand-in was told not to answer'), { status: 503 });
      }
      if (makes) making += 1;
    }
    const one = request.asked as Asked;
    if (phase === 'done') {
      one.doneAt = Date.now();
      if (makes) making -= 1;
      if (op === 'refunds.list') {
        const all = refundsOf(one.intent);
        one.handMinor = sumOf(all.filter((r) => !r.metadata.erp_refund));
        one.backMinor = sumOf(all);
      }
      if (op === 'refunds.create') note(one.intent as string);
      if (op === 'disputes.list') {
        one.disputes = disputesOf(one.intent);
        // The answer is made: what happens from now on is not in it.
        const hold = holds.get(one.intent as string);
        if (hold && !hold.isUsed) {
          Object.assign(hold, { isUsed: true, isHeld: true });
          hold.reached(true);
          await Promise.race([hold.go, gone(way.from)]);
          hold.isHeld = false;
        }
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

  const madeAll = async () => {
    const until = Date.now() + 30_000;
    while (making > 0) {
      if (Date.now() > until) throw new Error('requests stay under way');
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  };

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
      await madeAll();
      connect.forgetKeys();
    },
    /** Waits until whatever is being made is made, and its events are sent. */
    made: async () => {
      await madeAll();
      await connect.idle();
    },
    hand: async (intent: string, amountMinor: number) => {
      // The books change before the first wait, so this is the time of the change.
      const made = connect.refundByHand(intent, amountMinor);
      const at = note(intent);
      const { id } = await made;
      hands.push({ id, intent, amountMinor, at });
    },
    paySession: async (id: string, how: { async?: boolean }) => {
      const session = await connect.paySession(id, how);
      if (how.async) later.push(session.payment_intent);
      return session;
    },
    openDispute: async (intent: string) => {
      const opened = connect.openDispute(intent);
      note(intent);
      return await opened;
    },
    closeDispute: async (id: string, outcome: string) => {
      const closed = connect.closeDispute(id, outcome);
      const intent = connect.state.disputes.get(id)?.object.payment_intent;
      if (intent) note(intent);
      return await closed;
    },
    /** A bank returns the last refund that lives, of ours or one by hand; null: there is none. */
    failRefund: async (intent: string, whose: 'ours' | 'hand') => {
      const refund = refundsOf(intent)
        .filter((r) => isLive(r) && (whose === 'ours') === Boolean(r.metadata.erp_refund))
        .at(-1);
      if (refund === undefined) return null;
      const failed = connect.setRefund(refund.id, 'failed');
      failures.push({ id: refund.id, intent, at: note(intent) });
      await failed;
      return { id: refund.id, amountMinor: refund.amount };
    },
    /** Holds back the next look at a payment; answers whether one came within ten seconds. */
    hold: (intent: string) =>
      new Promise<boolean>((reached) => {
        let letGo = () => {};
        const go = new Promise<void>((resolve) => {
          letGo = resolve;
        });
        holds.set(intent, { reached, isUsed: false, isHeld: false, go, letGo });
        setTimeout(() => reached(false), 10_000).unref();
      }),
    /** Answers whether the look was still held. */
    letGo: (intent: string) => {
      const hold = holds.get(intent);
      holds.delete(intent);
      hold?.letGo();
      return hold?.isHeld === true;
    },
    /** The next look at a session is refused. */
    refuse: (sessionId: string) => {
      refusals.add(sessionId);
    },
    /** Refunds of a payment get a 503, or are made again. */
    refuseRefunds: (paymentId: string, isDeaf: boolean) => {
      if (isDeaf) deaf.add(paymentId);
      else deaf.delete(paymentId);
    },
    /** Answers whether it was; else it is not refused any more. */
    wasRefused: (sessionId: string) => !refusals.delete(sessionId),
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
    report: () => ({ books: connect.books(), asked, hands, failures, later, ledger }),
  } as Handlers);
  tell({ ready: { port: mock.port } });
}

// ---------- tenants ----------

async function tenants({ count, first = 1 }: { count: number; first?: number }): Promise<void> {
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
  for (let n = first; n < first + count; n += 1) {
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
    const accountId = await giveAccount(rig, tenantId);
    made.push({ tenantId, host, email, userId: users[email], accountId });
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

/** What the procedure of a module answers when a member accepts a sum that differs. */
async function accept(tenantId: string, userId: string, input: AcceptPaymentInput) {
  const actor = { userId, staffId: null, requestId: newId() };
  try {
    const { state } = await acceptPayment(getTenantDb(tenantId), actor, input);
    return Response.json({ state });
  } catch (error) {
    if (error instanceof TenantBusyError) return Response.json({}, { status: 503 });
    if (!(error instanceof ValidationError)) throw error;
    return Response.json({ codes: error.issues.map((i) => i.code) }, { status: 400 });
  }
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
    if (req.url === '/kpi/accept') {
      const { tenantId, userId, input } = JSON.parse(body.toString());
      return accept(tenantId, userId, input);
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
  /** The runs of the queue this process has in hand, by their ids. */
  const running = new Set<string>();
  for (const name of [
    PAYMENTS_LOOK_JOB,
    PAYMENTS_REFUND_JOB,
    PAYMENTS_DAILY_JOB,
    PAYMENTS_TELL_JOB,
  ]) {
    const job = jobByName(name);
    if (job === undefined) throw new Error(`no job ${name}`);
    const { handler } = job;
    job.handler = async (ctx) => {
      const id = ctx.actor.requestId.replace(/^job:/, '');
      running.add(id);
      tell({ running: [...running] });
      try {
        return await handler({
          ...ctx,
          async commit(change) {
            const result = await ctx.commit(change);
            if (armed?.kind === 'committed' && name !== PAYMENTS_TELL_JOB) await end(armed);
            return result;
          },
        });
      } finally {
        running.delete(id);
        tell({ running: [...running] });
      }
    };
  }
  let queue: Promise<Queue> | null = null;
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
        // How often it looks for runs whose worker is gone; the harness makes those old enough.
        superviseIntervalSeconds: 1,
        // The other schedules of the product have nothing to do with money.
        scheduleNames: [PAYMENTS_DAILY_JOB],
      });
    },
    schedule: async () => {
      queue ??= openQueue({});
      await runSchedules(await queue, { scheduleNames: [PAYMENTS_DAILY_JOB] });
    },
  } as Handlers);
  tell({ ready: {} });
}

export async function start(): Promise<void> {
  process.on('disconnect', () => process.exit(0));
  const mode = process.argv[2] ?? '';
  const modes: Record<string, (config: never) => Promise<void>> = { standin, tenants, app, worker };
  try {
    const run = modes[mode];
    if (run === undefined) throw new Error('no such mode');
    await run(JSON.parse(process.argv[3] ?? '{}') as never);
    // The next child starts faster with what this one compiled; a killed one writes nothing.
    flushCompileCache();
  } catch (error) {
    console.error(
      `payments-worker ${mode}: ${error instanceof Error ? (error.stack ?? error.message) : error}`,
    );
    process.exit(1);
  }
}
