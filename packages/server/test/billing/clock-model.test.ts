// The rules of the non-payment clock (docs/DECISIONS.md, "Chain F repairs 24") against a small
// model that shares no code with them (from the independent reading R24). Stripe and the database
// are stand-ins in memory, so many cases run in seconds; the real ones are in `clock.test.ts`.
//   The table: every state of an own subscription, of a second one and of one without a row, with
//   and without a running clock, and every event about each of them: one event, one answer.
//   The histories: random lives of a workspace, their events shuffled, doubled, side by side and
//   with reads that fail; once every event is done the clock runs exactly when something is owed.
// The seeds are fixed. `ERP_SLOW_TESTS=1` runs the whole table and many more histories.
import { describe, expect, it, vi } from 'vitest';
import { onBillingEvent } from '../../src/billing/events.ts';

const SLOW = process.env.ERP_SLOW_TESTS === '1';
/** One case of the table in this many is run, picked by the seed; the histories run whole. */
const ONE_IN = SLOW ? 1 : 16;
const HISTORIES = SLOW ? 6000 : 400;

type Invoice = { id: string; status: string; attempted: boolean; reason?: string; total: number };
type Sub = {
  id: string;
  status: string;
  invoices: Invoice[];
  metadata: Record<string, string>;
  customer: string;
};
type Sent = { id: string; type: string; data: { object: unknown } };

const TENANT = '0198c0de-0000-7000-8000-000000000001';
const SIGNUP = '0198c0de-0000-7000-8000-000000000002';
const NAMED = { tenantId: TENANT };
const RUNS_ON = ['active', 'trialing', 'past_due'];

/** Numbers from 0 to 1, the same ones for the same seed. */
const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

/** Stripe and the database of one workspace, in memory. */
class World {
  subs = new Map<string, Sub>();
  /** The rows of the workspace: the status each was saved with. */
  rows = new Map<string, string>();
  clock: Date | null = null;
  /** What `billing_clock_at` answers: the time of the newest write of the clock (migration 5981). */
  clockAt: Date | null = null;
  /** How often the row of a subscription was written: its token. */
  private writes = new Map<string, number>();
  /** The invoice of a subscription that was paid or voided last. */
  private paidLast = new Map<string, string | null>();
  reads = 0;
  roll: () => number = () => 1;
  failing = 0;
  sideBySide = false;
  private events = new Map<string, 'run' | 'done'>();

  shownSub(sub: Sub) {
    const { id, status, metadata, customer } = sub;
    const items = { data: [{ quantity: 2, price: { lookup_key: null } }] };
    return { id, status, metadata, customer, items, cancel_at_period_end: false };
  }
  shownInvoice(sub: Sub, invoice: Invoice) {
    const { reason, ...rest } = invoice;
    return {
      ...rest,
      customer: sub.customer,
      status_details: reason ? { uncollectible: { reason } } : undefined,
      parent: { subscription_details: { subscription: sub.id, metadata: sub.metadata } },
    };
  }
  private async pause() {
    if (!this.sideBySide) return;
    for (let n = Math.floor(this.roll() * 6); n > 0; n -= 1) await new Promise(setImmediate);
  }
  private async ask<R>(answer: () => R): Promise<R> {
    this.reads += 1;
    await this.pause();
    if (this.roll() < this.failing) throw new Error('no answer');
    const given = structuredClone(answer());
    await this.pause();
    return given;
  }
  private known(id: string): Sub {
    const sub = this.subs.get(id);
    if (!sub) throw new Error(`no subscription ${id}`);
    return sub;
  }

  private runsOn = (): boolean => [...this.rows.values()].some((s) => RUNS_ON.includes(s));
  private token = (id: string): string => String(this.writes.get(id) ?? 0);

  deps() {
    const stripe = {
      subscriptions: { retrieve: (id: string) => this.ask(() => this.shownSub(this.known(id))) },
      invoices: {
        retrieve: (id: string) =>
          this.ask(() => {
            for (const sub of this.subs.values()) {
              const invoice = sub.invoices.find((i) => i.id === id);
              if (invoice) return this.shownInvoice(sub, invoice);
            }
            throw new Error(`no invoice ${id}`);
          }),
        list: (p: { subscription: string; status: string }) =>
          this.ask(() => {
            const sub = this.known(p.subscription);
            const data = sub.invoices.filter((i) => i.status === p.status);
            return { data: data.map((i) => this.shownInvoice(sub, i)), has_more: false };
          }),
      },
    };
    const db = {
      query: async (sql: string, params: unknown[]) => {
        await this.pause();
        const is = (name: string) => sql.includes(`platform_api.${name}(`);
        if (is('auth_subscription_by_stripe_id')) {
          const status = this.rows.get(String(params[0]));
          const row = { id: 'r', reference_id: TENANT, status, stripe_customer_id: 'cus' };
          return status === undefined ? [] : [{ r: row }];
        }
        if (is('billing_subscription_ids')) return [...this.rows.keys()].map((id) => ({ id }));
        if (is('auth_organization_by_customer')) return [{ r: { id: TENANT } }];
        if (is('auth_organization_get')) return [{ r: {} }];
        if (is('auth_subscription_seats')) return this.runsOn() ? [{ seats: 2 }] : [];
        throw new Error(`the stand-in does not know: ${sql}`);
      },
    };
    const platform = {
      billing_event_begin: async (id: string) => {
        const held = this.events.get(id);
        if (held) return held === 'run' ? 'busy' : held;
        this.events.set(id, 'run');
        return 'run';
      },
      billing_event_finish: async (id: string) => {
        this.events.set(id, 'done');
        return true;
      },
      billing_event_release: async (id: string) => this.events.delete(id),
      billing_event_state: async (_: string, id: string | null) => ({
        applied: false,
        token: this.token(id ?? ''),
        paidInvoiceId: this.paidLast.get(id ?? '') ?? null,
      }),
      // Every event here is of the same second, so none is older than another.
      billing_event_older: async () => false,
      billing_event_applied: async (
        _: string,
        { subscriptionId, token }: { subscriptionId: string; token: string | null },
      ) => (token !== null && token !== this.token(subscriptionId) ? 'changed' : 'first'),
      billing_event_done: async (
        id: string,
        _token: string,
        note: { subscriptionId?: string | null; paidInvoiceId?: string | null },
      ) => {
        this.events.set(id, 'done');
        if (note.subscriptionId) this.paidLast.set(note.subscriptionId, note.paidInvoiceId ?? null);
        return true;
      },
      billing_event_failed: async () => {},
      billing_duplicate_open: async () => null,
      billing_duplicate_settle: async () => {},
      billing_subscription_save: async (
        row: { stripe_subscription_id: string; status: string },
        { token }: { token: string },
      ) => {
        await this.pause();
        const id = row.stripe_subscription_id;
        // As one step, like the function: nothing waits from here on.
        if (token !== this.token(id)) return 'changed';
        const was = this.rows.get(id);
        const over = was === 'canceled' || was === 'incomplete_expired';
        if (over && row.status !== was) return 'ended';
        const runs = (status: string) => RUNS_ON.includes(status);
        const beside = [...this.rows].some(([other, status]) => other !== id && runs(status));
        if ((was === undefined || (runs(row.status) && !runs(was))) && beside) return 'second';
        this.rows.set(id, row.status);
        this.writes.set(id, (this.writes.get(id) ?? 0) + 1);
        return 'saved';
      },
      billing_clock_at: async () => {
        await this.pause();
        return this.clockAt;
      },
      billing_clock_save: async (_: string, since: Date | null, seen: Date | null, asOf: Date) => {
        await this.pause();
        if (seen?.getTime() !== this.clockAt?.getTime()) return false;
        this.clockAt = new Date(Math.max(seen?.getTime() ?? 0, asOf.getTime()));
        this.clock = since === null ? null : (this.clock ?? since);
        await this.pause();
        return true;
      },
      tenant_runtime: async () => {
        await this.pause();
        return { pastDueSince: this.clock, status: 'active' };
      },
      billing_current_subscriptions: async () =>
        [...this.rows]
          .filter(([, status]) => RUNS_ON.includes(status))
          .map(([subscriptionId]) => ({ subscriptionId, customerId: 'cus' })),
      // No price here has a line of ours (TOF2S07).
      plan_price_by_stripe: async () => null,
      tenant_price_note: async () => {},
      billing_end_hold: async () => null,
      billing_end_answered: async () => {},
      // No day stands here: the days of an ended workspace are `ended-unpaid.test.ts`.
      workspace_end: async () => ({ endsAt: null, endedAt: null, openUntil: null, goneAt: null }),
      // (Nobody here is on an offer after a plan: its cases are a file of their own, migration 6190.)
      subscription_left_behind: async () => false,
      signup_get: async (id: string) =>
        id === SIGNUP ? { tenantId: TENANT, planKey: 'standard' } : null,
    };
    return { stripe, db, platform } as unknown as Parameters<typeof onBillingEvent>[1];
  }
}

let sent = 0;
const event = (type: string, object: unknown): Sent => {
  sent += 1;
  const data = { object: structuredClone(object) };
  return { id: `evt_${sent}`, type, data, created: 1_800_000_000 } as Sent;
};
const apply = (world: World, e: Sent) =>
  onBillingEvent(e as unknown as Parameters<typeof onBillingEvent>[0], world.deps());

// ---- the model -----------------------------------------------------------------------------------
const owes = (i: Invoice) =>
  i.status === 'open' ? i.attempted : i.status === 'uncollectible' && i.reason !== 'user_forgiven';
const isOver = (s: Sub) => ['canceled', 'incomplete_expired'].includes(s.status);
const neverRan = (s: Sub) => ['incomplete', 'incomplete_expired'].includes(s.status);
const ownOf = (w: World) => [...w.subs.values()].filter((s) => w.rows.has(s.id) && !neverRan(s));
const back = (w: World) =>
  ownOf(w).some((s) => !isOver(s) && s.invoices.some((i) => i.status === 'paid' && i.total > 0));
/** Something is owed: on one that runs, or on one that ended and the workspace has not come back. */
const owed = (w: World) => ownOf(w).some((s) => s.invoices.some(owes) && (!isOver(s) || !back(w)));

/**
 * It came back, paid and left again: the clock of the first debt was cleared by the return, and no
 * event starts it anew by itself (decided). So here the histories take either answer.
 */
const leftAgain = (w: World) => {
  const own = ownOf(w);
  return own.every(
    (s, n) =>
      !s.invoices.some(owes) ||
      (isOver(s) &&
        own.slice(n + 1).some((l) => l.invoices.some((i) => i.status === 'paid' && i.total > 0))),
  );
};

/** Stripe gave up on `sub`, and the workspace runs on another it bought and paid: its status owes nothing. */
const leftBehind = (w: World, sub: Sub) =>
  sub.status === 'unpaid' &&
  ownOf(w).some(
    (s) =>
      s.id !== sub.id &&
      RUNS_ON.includes(s.status) &&
      (s.metadata.tenantId || s.metadata.signupId) &&
      s.invoices.some((i) => i.status === 'paid' && i.total > 0),
  );

/** Whether the clock runs after one event about `sub` (and `invoice`) in a world as it is now. */
function clockAfter(w: World, type: string, sub: Sub, invoice?: Invoice): boolean {
  const runs = w.clock !== null;
  if (!w.rows.has(sub.id)) return runs;
  if (type === 'invoice.payment_failed' && !neverRan(sub)) {
    if (['past_due', 'unpaid'].includes(sub.status) && !leftBehind(w, sub)) return true;
    if (invoice && owes(invoice) && (!isOver(sub) || !back(w))) return true;
  }
  return runs && owed(w);
}
/** Whether an event of this subscription gives it a row. */
const joins = (w: World, sub: Sub) =>
  !w.rows.has(sub.id) &&
  (sub.metadata.tenantId === TENANT || sub.metadata.signupId === SIGNUP) &&
  !isOver(sub) &&
  !neverRan(sub) &&
  ![...w.rows.values()].some((status) => RUNS_ON.includes(status));

// ---- the cases -----------------------------------------------------------------------------------
const INVOICES = {
  paid: { status: 'paid', attempted: true, total: 100 },
  nothing: { status: 'paid', attempted: true, total: 0 },
  tried: { status: 'open', attempted: true, total: 100 },
  untried: { status: 'open', attempted: false, total: 100 },
  void: { status: 'void', attempted: true, total: 100 },
  forgiven: { status: 'uncollectible', attempted: true, total: 100, reason: 'user_forgiven' },
  gaveUp: { status: 'uncollectible', attempted: true, total: 100, reason: 'max_payment_attempts' },
  ended: { status: 'uncollectible', attempted: true, total: 100, reason: 'subscription_canceled' },
  unsaid: { status: 'uncollectible', attempted: true, total: 100 },
} as const;
type Kind = keyof typeof INVOICES;

function make(id: string, status: string, kinds: Kind[], metadata: Record<string, string> = NAMED) {
  const invoices = kinds.map((kind, n) => ({ id: `in_${id}_${n}`, ...INVOICES[kind] }));
  return { id, status, metadata, customer: 'cus', invoices } satisfies Sub;
}

const FIRST_SETS: Kind[][] = [
  ...(Object.keys(INVOICES) as Kind[]).map((kind) => [kind]),
  ['paid', 'tried'],
  ['paid', 'untried'],
  ['tried', 'paid'],
  ['gaveUp', 'paid'],
  ['paid', 'void'],
];
const SECOND_SETS: Kind[][] = [['paid'], ['nothing'], ['tried'], ['void'], ['paid', 'tried']];
const FIRSTS = ['active', 'trialing', 'past_due', 'unpaid', 'paused', 'canceled', 'incomplete'];
const SECONDS = [
  null,
  ...['active', 'past_due', 'canceled'].flatMap((status) =>
    SECOND_SETS.map((kinds) => make('second', status, kinds)),
  ),
];
const STRANGERS = [
  null,
  make('stranger', 'active', ['paid']),
  make('stranger', 'active', ['paid'], { signupId: SIGNUP }),
  make('stranger', 'active', ['paid'], {}),
  make('stranger', 'active', ['tried']),
  make('stranger', 'active', ['void'], {}),
  make('stranger', 'trialing', ['nothing']),
  make('stranger', 'past_due', ['tried'], {}),
  make('stranger', 'past_due', ['tried']),
  make('stranger', 'canceled', ['tried']),
  make('stranger', 'canceled', ['void'], {}),
  make('stranger', 'incomplete', ['tried']),
  make('stranger', 'incomplete_expired', ['void']),
];

/** The events a subscription as it is now can still send, late ones too. */
function* eventsOf(sub: Sub): Generator<{ type: string; invoice?: Invoice }> {
  yield { type: 'customer.subscription.updated' };
  if (sub.status === 'canceled') yield { type: 'customer.subscription.deleted' };
  for (const invoice of sub.invoices) {
    const { status, attempted } = invoice;
    if (attempted) yield { type: 'invoice.payment_failed', invoice };
    if (status === 'paid') yield { type: 'invoice.paid', invoice };
    if (status === 'void') yield { type: 'invoice.voided', invoice };
    if (['uncollectible', 'void', 'paid'].includes(status)) {
      yield { type: 'invoice.marked_uncollectible', invoice };
    }
  }
}

const told = (sub: Sub | null) =>
  sub &&
  `${sub.status} [${sub.invoices.map((i) => [i.status, i.reason, i.attempted ? '' : 'untried', i.total || 'zero'].filter(Boolean).join(' '))}] ${JSON.stringify(sub.metadata)}`;

describe('the rules of the clock against a model of their own', () => {
  it('every event in every state', { timeout: 300_000 }, async () => {
    const pick = random(24);
    const wrong: unknown[] = [];
    let cases = 0;
    let most = 0;
    for (const status of FIRSTS) {
      for (const kinds of FIRST_SETS) {
        for (const second of SECONDS) {
          for (const stranger of STRANGERS) {
            const present = [make('first', status, kinds), second, stranger].filter((s) => !!s);
            for (const sub of present) {
              for (const { type, invoice } of eventsOf(sub)) {
                for (const runs of [true, false]) {
                  if (pick() * ONE_IN >= 1) continue;
                  const w = new World();
                  for (const s of present) {
                    w.subs.set(s.id, s);
                    if (s !== stranger) w.rows.set(s.id, s.status);
                  }
                  w.clock = runs ? new Date(0) : null;
                  const rows = [...w.rows.keys()];
                  if (joins(w, sub)) rows.push(sub.id);
                  const shown = invoice ? w.shownInvoice(sub, invoice) : w.shownSub(sub);
                  await apply(w, event(type, shown));
                  cases += 1;
                  most = Math.max(most, w.reads);
                  const after = w.clock;
                  const kept = [...w.rows.keys()];
                  // The model judges the same world, with the row the event may have made.
                  w.rows = new Map(rows.map((id) => [id, w.subs.get(id)?.status ?? '']));
                  w.clock = runs ? new Date(0) : null;
                  const expected = { clock: clockAfter(w, type, sub, invoice), rows };
                  const found = { clock: after !== null, rows: kept };
                  if (JSON.stringify(found) === JSON.stringify(expected)) continue;
                  wrong.push({ type, of: sub.id, runs, all: present.map(told), expected, found });
                }
              }
            }
          }
        }
      }
    }
    expect(cases).toBeGreaterThan(SLOW ? 100_000 : 5000);
    expect({ wrong: wrong.length, first: wrong.slice(0, 5) }).toEqual({ wrong: 0, first: [] });
    // What one event may ask of Stripe, with three subscriptions and no other run beside it.
    expect(most).toBeLessThanOrEqual(24);
  });

  it('random lives of a workspace: at the end the clock runs exactly when something is owed', {
    timeout: 300_000,
  }, async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const wrong: unknown[] = [];
    for (let seed = 1; seed <= HISTORIES; seed += 1) {
      const { world, log } = await live(seed);
      const found = world.clock !== null;
      if (found !== owed(world) && !(owed(world) && leftAgain(world))) {
        wrong.push({ seed, found, log, all: [...world.subs.values()].map(told) });
      }
    }
    vi.restoreAllMocks();
    expect({ wrong: wrong.length, first: wrong.slice(0, 3) }).toEqual({ wrong: 0, first: [] });
  });
});

/** One random life: things happen at Stripe, their events arrive some time later, each until done. */
async function live(seed: number): Promise<{ world: World; log: string[] }> {
  const roll = random(seed * 7919);
  for (let n = 0; n < 5; n += 1) roll();
  const world = new World();
  Object.assign(world, { roll, sideBySide: seed % 2 === 0, failing: seed % 3 === 0 ? 0.08 : 0 });
  const log: string[] = [];
  const queue: Sent[] = [];
  const ofSub = (type: string, sub: Sub) => queue.push(event(type, world.shownSub(sub)));
  const ofInvoice = (type: string, sub: Sub, invoice: Invoice) =>
    queue.push(event(type, world.shownInvoice(sub, invoice)));
  const any = <T>(of: T[]): T | undefined => of[Math.floor(roll() * of.length)];

  let made = 0;
  const start = (kind: Kind, status: string, metadata: Record<string, string> = NAMED): Sub => {
    made += 1;
    const sub = make(`sub${made}`, status, [kind], metadata);
    world.subs.set(sub.id, sub);
    return sub;
  };
  /** Stripe's status follows the newest invoice that is not void; one with the bank holds it `active`. */
  const follow = (sub: Sub) => {
    if (isOver(sub) || sub.status === 'incomplete') return;
    const last = sub.invoices.filter((i) => i.status !== 'void').at(-1);
    if (last?.attempted && last.status !== 'paid' && last.reason !== 'user_forgiven') return;
    if (sub.status === 'active') return;
    sub.status = 'active';
    ofSub('customer.subscription.updated', sub);
  };
  const deliver = async () => {
    let todo = queue.splice(0).flatMap((e) => (roll() < 0.25 ? [e, e] : [e]));
    todo = todo
      .map((e) => ({ e, at: roll() }))
      .sort((a, b) => a.at - b.at)
      .map(({ e }) => e);
    for (let round = 0; todo.length > 0; round += 1) {
      if (round === 60) throw new Error(`seed ${seed}: an event is never done`);
      const again: Sent[] = [];
      const run = (e: Sent) => apply(world, e).catch(() => again.push(e));
      if (world.sideBySide) await Promise.all(todo.map(run));
      else for (const e of todo) await run(e);
      todo = again;
    }
  };

  const settle = (sub: Sub, invoice: Invoice, to: Partial<Invoice>, type: string) => {
    Object.assign(invoice, { reason: undefined }, to);
    ofInvoice(type, sub, invoice);
    follow(sub);
    log.push(`${invoice.id} ${to.reason ?? to.status}`);
  };
  /** What can happen to `sub` now; each entry as often as it stands here. */
  const happenings = (sub: Sub): (() => void)[] => {
    const can: (() => void)[] = [];
    const debt = any(sub.invoices.filter((i) => ['open', 'uncollectible'].includes(i.status)));
    if (debt && !neverRan(sub)) {
      const pay = () => settle(sub, debt, { status: 'paid' }, 'invoice.paid');
      can.push(pay, pay, () => settle(sub, debt, { status: 'void' }, 'invoice.voided'));
      if (debt.status === 'open') {
        // Stripe gives up by itself only after it tried; staff can forgive before.
        for (const reason of ['user_forgiven', 'max_payment_attempts']) {
          if (reason !== 'user_forgiven' && !debt.attempted) continue;
          const to = { status: 'uncollectible', reason };
          can.push(() => settle(sub, debt, to, 'invoice.marked_uncollectible'));
        }
      }
    }
    if (debt?.status === 'open' && !debt.attempted) {
      // The bank refuses the debit, also after the subscription ended.
      can.push(() => {
        debt.attempted = true;
        if (!isOver(sub)) sub.status = 'past_due';
        ofInvoice('invoice.payment_failed', sub, debt);
        ofSub('customer.subscription.updated', sub);
        log.push(`${debt.id} is refused`);
      });
    }
    if (!isOver(sub) && !neverRan(sub)) {
      const renew = () => {
        const invoice = { id: `in_${sub.id}_${sub.invoices.length}`, ...INVOICES.tried };
        sub.invoices.push(invoice);
        if (roll() < 0.4) return settle(sub, invoice, { status: 'paid' }, 'invoice.paid');
        sub.status = 'past_due';
        ofInvoice('invoice.payment_failed', sub, invoice);
        ofSub('customer.subscription.updated', sub);
        log.push(`${invoice.id} fails`);
      };
      const end = () => {
        sub.status = 'canceled';
        ofSub('customer.subscription.deleted', sub);
        log.push(`${sub.id} ends`);
      };
      can.push(renew, renew, renew, end);
    }
    if (sub.status === 'incomplete') {
      const [invoice] = sub.invoices;
      can.push(() => {
        sub.status = 'incomplete_expired';
        if (invoice) settle(sub, invoice, { status: 'void' }, 'invoice.voided');
        ofSub('customer.subscription.updated', sub);
        log.push(`${sub.id} expires`);
      });
    }
    // A new Checkout is refused while the workspace runs on one.
    const runs = [...world.rows.values()].some((status) => RUNS_ON.includes(status));
    if (queue.length === 0 && !runs) {
      can.push(() => {
        // By card, by a debit that is with the bank for days, or declined.
        const [kind, status, type] = any([
          ['paid', 'active', 'invoice.paid'],
          ['untried', 'active', ''],
          ['tried', 'incomplete', 'invoice.payment_failed'],
        ] as const) ?? ['paid', 'active', 'invoice.paid'];
        const next = start(kind, status);
        const [invoice] = next.invoices;
        if (type && invoice) ofInvoice(type, next, invoice);
        ofSub('customer.subscription.updated', next);
        log.push(`${next.id} starts ${status} ${kind}`);
      });
    }
    return can;
  };

  world.rows.set(start('paid', 'active').id, 'active');
  // One of the same customer that has nothing to do with the workspace.
  if (seed % 5 === 0) start('paid', 'active', {});
  for (let steps = 3 + Math.floor(roll() * 8); steps > 0; steps -= 1) {
    const sub = any([...world.subs.values()]);
    if (sub) any(happenings(sub))?.();
    if (roll() < 0.6) await deliver();
  }
  await deliver();
  return { world, log };
}
