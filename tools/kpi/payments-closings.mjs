// The second part of KWS20 (track TWS9-F1; `measure` of ./payments.mjs runs it after the reading of the
// first): what becomes of the money of a workspace that is closed, opened again or deleted between any two
// steps of a payment. The processes, the stand-in and the kills are those of the first part, with two
// staff processes (./payments-staff.ts) for the closing, the deletion and the cancel, all by the real
// procedures and the real lifecycle tick.
//
//  1. Each history has a tenant of its own and one payment (`closingPlanOf`). Its steps are a page, the
//     money, two refunds of ours, one by hand and a dispute; `closed`, `opened` and `deleted` are the gaps
//     between them where that happens, half of the time together with the step that follows. In most
//     nobody here knows at first what became of the first refund (`CUTS`): the process that sends it is
//     killed, or the stand-in gives no answer. Events are lost or come. Deletions are killed at any moment.
//  2. The daily job, while all payments are young; then the clock of each tenant moves, two hours at a time,
//     until its refunds are settled and its deletion has ended (`settle`).
//  3. A deletion takes the rows with it, so triggers of this database alone keep a copy of each row of
//     payments that is deleted, as it was then (`KEEP_SQL`), and the reading has both.
//
// `closingsOf` reads it: `refundsLost` is a refund that was asked for and that nobody will ever make or
// call off: `asked` when its row was deleted or when the run ended, `done` or answered with 200 without
// money. The other counts are those of `readingOf`.

export const LOST = 'refundsLost';
/** The histories of a recording run. */
export const CLOSINGS = 60;
/** A deletion that has not ended after so many turns never does. */
const TURNS = 30;
const HOUR = 3_600_000;
const AT_ONCE = 6;

export const FORMS = [
  'workspace closed',
  'workspace opened again',
  'workspace deleted',
  'workspace deleted after it was opened again',
  'workspace opened again while its deletion was asked for',
  'workspace deleted, staff cancel the refund',
  'workspace deleted, the access was taken away',
];

/** What becomes of the request for the first refund. */
export const CUTS = ['refund.received', 'refused', 'refund.done', null];

/** What has to happen in a recording run. */
export const CLOSING_HAPPENINGS = [
  ...FORMS,
  'closed with a refund nobody knew the end of',
  'closed at once with a step',
  'opened with a refund nobody knew the end of',
  'a refund sent before its process was killed',
  'a refund made while the workspace was closed',
  'an event worked off while the workspace was closed',
  'a deletion that waited for a refund',
  'a deletion killed',
  'a deletion done',
  'a deletion that ended because the workspace was opened',
  'a refund cancelled by staff',
  'staff asked to look for themselves',
];

/** The plan of history `i`; `random` is that of ./payments.mjs. Pure. */
export function closingPlanOf(random, seed, i) {
  const rng = random(seed, i, 45);
  const chance = (p) => rng() < p;
  const form = FORMS[i % FORMS.length];
  const isCancelled = form.endsWith('staff cancel the refund');
  const isGone = form.endsWith('the access was taken away');
  // Every form meets a first refund whose sender was killed when the stand-in had just got it or had
  // made it (money leaves both times), one the stand-in does not take, and one that is simply made.
  let cut = CUTS[Math.floor(i / FORMS.length) % CUTS.length];
  if (isCancelled) cut = 'refused';
  if (isGone && cut === null) cut = 'refused';
  const isLate = chance(0.25);
  const steps = ['money', ...(isLate ? ['settled'] : []), 'refund', 'refund'];
  if (chance(0.6)) steps.splice(steps.length - (chance(0.5) ? 1 : 0), 0, 'hand');
  if (chance(0.4)) steps.push('dispute');
  const first = steps.indexOf('refund') + 1;
  // A gap is named by the step before it; the last one is after all steps.
  const needsRefund = isCancelled || isGone;
  const between = (low, high) => low + Math.floor(rng() * (high - low + 1));
  const closed = between(needsRefund || chance(0.75) ? first : 1, steps.length);
  const gaps = [{ at: closed, what: 'close' }];
  const add = (what) => gaps.push({ at: between(gaps.at(-1).at, steps.length), what });
  if (form.includes('opened again')) {
    if (form.endsWith('asked for')) add('delete');
    add('open');
  }
  if (form.includes('deleted after')) add('close');
  if (form.startsWith('workspace deleted')) add('delete');
  if (isGone) gaps.splice(1, 0, { at: closed, what: 'revoke' });
  const amountMinor = (20 + Math.floor(rng() * 400)) * 100;
  return {
    form,
    steps,
    gaps: gaps.map((gap) => ({ ...gap, atOnce: gap.what !== 'revoke' && chance(0.5) })),
    cut,
    isCancelled,
    isGone,
    amountMinor,
    currency: ['SEK', 'EUR', 'USD'][Math.floor(rng() * 3)],
    /** Together never more than came in, so that no refund is refused for its amount. */
    refunds: [amountMinor * 0.4, amountMinor * 0.2],
    handMinor: amountMinor * 0.2,
    /** What becomes of its events, in their order. */
    lost: Array.from({ length: 12 }, () => chance(0.35)),
    /** The deletion is killed so many times, each after so many milliseconds. */
    kills: chance(0.6) ? Array.from({ length: between(1, 2) }, () => rng() * 400) : [],
  };
}

const isLive = (refund) => refund.status !== 'failed' && refund.status !== 'canceled';

/**
 * The reading. `run` is what `readingOf` takes, for the tenants of the closings, whose `rows` hold the
 * deleted ones too; `histories`: `{ tenantId, isDeleted, isGone, isCancelled, ended }`, `ended` false for one whose
 * deletion or refunds came to no end. Answers `{ value, found }` with the counts of both. Pure.
 *
 * A deletion does not wait for a payment whose end is not known yet, nor for an event under way. So of a
 * deleted workspace the state of the payment is not judged, but each of its refunds is.
 */
export function closingsOf(readingOf, run, histories) {
  const { found } = readingOf(run);
  const byTenant = new Map(histories.map((h) => [h.tenantId, h]));
  const tenantOf = new Map(run.rows.payments.map((p) => [p.id, p.tenantId]));
  for (const count of ['paidWithoutEffect', 'wrongState']) {
    found[count] = found[count].filter(
      ({ paymentId }) => !byTenant.get(tenantOf.get(paymentId))?.isDeleted,
    );
  }
  found[LOST] ??= [];
  const add = (count, what, paymentId) => found[count].push({ what, paymentId });
  const intents = new Set(run.books.disputes.map(({ object }) => object.payment_intent));
  const disputed = new Set(
    run.rows.payments.filter((p) => intents.has(p.intentId)).map((p) => p.id),
  );
  const commands = new Set(run.rows.refunds.map((r) => r.commandId));
  for (const call of run.calls) {
    if (call.status === 200 && !commands.has(call.commandId)) {
      add(LOST, 'a refund was promised and has no row', call.paymentId);
    }
  }
  for (const row of run.rows.refunds) {
    const { isDeleted, isGone, isCancelled } = byTenant.get(row.tenantId) ?? {};
    const alive = run.books.refunds.filter(
      ({ object }) => object.metadata.erp_refund === row.id && isLive(object),
    ).length;
    const wrong = (what) => add(LOST, what, row.paymentId);
    if (alive > 1) add('refundedBeyond', `one refund made ${alive} times`, row.paymentId);
    // Nobody can find out here what became of one whose account is gone; staff ended it all the same.
    if (isGone && row.errorCode === 'cancelled_by_staff') continue;
    if (row.state === 'asked') wrong(isDeleted ? 'deleted while it was asked for' : 'still asked');
    else if (row.state === 'done' && alive === 0) wrong('done, and no money went back');
    else if (row.state === 'failed' && alive > 0) {
      add(isDeleted ? LOST : 'wrongState', 'failed, and its money went back', row.paymentId);
    } else if (row.errorCode === 'charge_disputed' && disputed.has(row.paymentId)) {
      // The provider gives nothing back beside a dispute; the admins are told so.
    } else if (row.state === 'failed' && row.errorCode !== 'cancelled_by_staff') {
      wrong(`failed with ${row.errorCode}, and nothing refused it`);
    } else if (row.errorCode === 'cancelled_by_staff' && alive === 0 && !isCancelled) {
      wrong('cancelled, and staff did not ask for that');
    }
  }
  for (const h of histories) {
    if (!h.ended) add(LOST, `the workspace came to no end: ${h.form}`, h.paymentId ?? null);
  }
  const value = Object.fromEntries(
    Object.entries(found).map(([name, list]) => [name, list.length]),
  );
  return { value, found };
}

const KEPT = ['payments', 'payment_refunds', 'payment_events', 'outbox', 'outbox_v2'];
const KEPT_LOGS = ['audit_log', 'audit_log_v2'];

/** The copies of deleted rows, and a view of each table with them. Of the measurement's database alone. */
const KEEP_SQL = `
create schema kpi;
create table kpi.gone (name text not null, body jsonb not null);
create function kpi.keep() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  insert into kpi.gone (name, body) values (tg_argv[0], to_jsonb(old));
  return null;
end $$;
${[...KEPT, ...KEPT_LOGS]
  .map(
    (name) => `
create trigger kpi_keep after delete on tenant.${name} for each row execute function kpi.keep('${name}');
create view kpi.${name} as
  select * from tenant.${name}
  union all
  select (jsonb_populate_record(null::tenant.${name}, body)).* from kpi.gone where name = '${name}';`,
  )
  .join('')}`;

/** \`tenant.<table>\` of a query as its view with the deleted rows. */
export const withGone = (text) => text.replace(/\btenant\.(?=[a-z])/g, 'kpi.');

/** The histories of the closings. `kit`: what ./payments.mjs has for them. */
export class Closings {
  constructor(kit) {
    Object.assign(this, kit);
    this.seen = Object.fromEntries(CLOSING_HAPPENINGS.map((name) => [name, 0]));
    this.calls = [];
    this.lost = 0;
    this.byAccount = new Map();
    this.all = this.tenants.map((tenant, index) => {
      const plan = closingPlanOf(this.random, this.seed, index);
      const h = {
        ...{ index, tenant, plan, paymentId: null, session: null, intent: null, arrived: 0 },
        ...{ chain: Promise.resolve(), isClosed: false, isAsked: false, ended: false },
        ...{ kills: [...plan.kills], waited: false },
      };
      this.byAccount.set(tenant.accountId, h);
      return h;
    });
  }

  see(name) {
    if (!(name in this.seen)) throw new Error(`no happening "${name}"`);
    this.seen[name] += 1;
  }

  /** Whether an event is of one of these tenants; it meets its fate then. */
  takes(payload) {
    const event = JSON.parse(payload);
    const h = this.byAccount.get(event.account);
    if (h === undefined) return false;
    const isOfAccount = event.type.startsWith('account.');
    const isLost = !isOfAccount && (h.plan.lost[h.arrived] ?? false);
    h.arrived += 1;
    if (isLost) this.lost += 1;
    else h.chain = h.chain.then(() => this.deliver(h, event)).catch(this.broken);
    return true;
  }

  async deliver(h, event) {
    for (let n = 0; n < 6; n += 1) {
      const wasClosed = h.isClosed;
      const answer = await this.request({ ...this.eventRequest(event) });
      if (answer?.status === 200) {
        if (wasClosed && !event.type.startsWith('account.') && (await this.isStored(h, event.id))) {
          this.see('an event worked off while the workspace was closed');
        }
        return;
      }
      if (answer !== null && answer.status !== 500) {
        throw new Error(`the hook answered ${answer.status} to ${event.type}`);
      }
      await this.sleep(100);
    }
  }

  async isStored(h, eventId) {
    const rows = await this.sql`select 1 from kpi.payment_events
                                 where tenant_id = ${h.tenant.tenantId}::uuid and event_id = ${eventId}`;
    return rows.length > 0;
  }

  /** A request to any app; null when its process was killed under it. */
  async request(call) {
    const [child] = await this.fleet.apps(1);
    const answer = await this.ask(child, call);
    return answer === null ? null : { ...answer, pid: child.pid };
  }

  async insist(call) {
    for (let n = 0; n < 10; n += 1) {
      const answer = await this.request(call);
      if (answer !== null) return answer;
      await this.sleep(50);
    }
    throw new Error(`${call.path}: ten processes were killed under it`);
  }

  /** A call to a staff process; null when it was killed under it, after `killAfter` ms if given. */
  async staff(name, args, killAfter = null) {
    const alive = () => this.fleet.live.staff.filter((c) => c.reason === null && !c.ended);
    await this.until('a staff process', () => alive().length > 0, 120_000, 20);
    const list = alive();
    const child = list[Math.floor(Math.random() * list.length)];
    let open = true;
    if (killAfter !== null) {
      setTimeout(() => {
        if (open && child.kill({ kind: 'deletion', history: null })) this.see('a deletion killed');
      }, killAfter);
    }
    try {
      return await child.call(name, ...args);
    } catch (error) {
      if (child.reason !== null || child.ended) return null;
      throw error;
    } finally {
      open = false;
    }
  }

  // ---- the steps ----

  async signIn(h) {
    const { email, host } = h.tenant;
    const answer = await this.insist({
      path: '/kpi/sign-in',
      body: JSON.stringify({ email, host }),
    });
    if (answer.status === 200) h.cookie = JSON.parse(answer.text).cookie;
    // It may be closed again at this moment; then no refund can be asked for either.
  }

  async begin(h) {
    const { plan, tenant } = h;
    await this.signIn(h);
    if (!h.cookie) throw new Error('an owner could not sign in');
    const input = {
      ...{ purpose: this.purpose, referenceId: `closing-${h.index}` },
      ...{ commandId: crypto.randomUUID(), currency: plan.currency },
      lines: [{ name: 'Things', quantity: 1, unitMinor: plan.amountMinor, kind: 'item' }],
      ...{ email: 'payer@example.test', automaticTax: false },
      successUrl: 'https://shop.example.test/thanks',
      cancelUrl: 'https://shop.example.test/basket',
    };
    const body = JSON.stringify({ tenantId: tenant.tenantId, input });
    const started = await this.insist({ path: '/kpi/start', body });
    if (started.status !== 200) throw new Error(`/kpi/start answered ${started.status}`);
    const { paymentId, payUrl } = JSON.parse(started.text);
    h.paymentId = paymentId;
    const { host, pathname: path } = new URL(payUrl);
    for (let n = 0; h.session === null; n += 1) {
      if (n === 10) throw new Error(`closing ${h.index}: no page after ten openings`);
      const opened = await this.insist({ method: 'GET', host, path });
      h.session = /\/connect\/checkout\/(\w+)$/.exec(opened.headers.location ?? '')?.[1] ?? null;
    }
  }

  async money(h) {
    const isLate = h.plan.steps.includes('settled');
    const session = await this.standin.call('paySession', h.session, { async: isLate });
    h.intent = session.payment_intent;
  }

  settled(h) {
    return this.standin.call('settleAsync', h.session, 'paid');
  }

  async refund(h) {
    const n = h.refunds ?? 0;
    h.refunds = n + 1;
    // A member can only give back what is known here: a lost event is made up for by hand.
    if (!h.isClosed) await this.knowMoney(h);
    const input = { paymentId: h.paymentId, commandId: crypto.randomUUID() };
    input.amountMinor = h.plan.refunds[n];
    const { cut } = h.plan;
    if (n === 0 && cut === 'refused') await this.standin.call('refuseRefunds', h.paymentId, true);
    else if (n === 0 && cut !== null) {
      const arm = { kind: cut, op: 'refunds.create', phase: cut.split('.')[1], history: h.index };
      await this.standin.call('arm', { ...arm, paymentId: h.paymentId });
    }
    const { host } = h.tenant;
    const from = Date.now();
    const [child] = await this.fleet.apps(1);
    const answer = await this.ask(child, {
      ...{ host, path: '/api/rpc/payments/refund', body: JSON.stringify({ json: input }) },
      headers: {
        origin: `https://${host}`,
        cookie: h.cookie,
        'content-type': 'application/json',
      },
    });
    const status = answer?.status ?? null;
    this.calls.push({ ...input, pid: child.pid, from, until: Date.now(), status });
    if (n === 0 && cut === 'refund.done' && status === null) {
      this.see('a refund sent before its process was killed');
    }
  }

  /** The look the payment is due for anyway comes now, so that the refund is not refused. */
  async knowMoney(h) {
    if (h.intent === null) return;
    await h.chain;
    const known = async () => {
      const [row] = await this.sql`select received_minor from tenant.payments
                                    where id = ${h.paymentId}::uuid`;
      return row === undefined || Number(row.received_minor) > 0 || h.isClosed;
    };
    if (await known()) return;
    if (h.plan.steps.includes('settled') && !h.isSettled) return;
    await this.clock(h, HOUR * 3);
    await this.until('the money of a closing', known, 60_000, 100);
  }

  hand(h) {
    return this.standin.call('hand', h.intent, h.plan.handMinor);
  }

  dispute(h) {
    return this.standin.call('openDispute', h.intent);
  }

  // ---- the gaps ----

  /** The ids of its refunds nobody knows the end of. */
  async asked(h) {
    const rows = await this.sql`select id from tenant.payment_refunds
                                 where tenant_id = ${h.tenant.tenantId}::uuid and state = 'asked'`;
    return rows.map((r) => r.id);
  }

  async close(h) {
    let answer = null;
    while (answer === null) {
      answer = await this.staff('call', ['tenants.close', { tenantId: h.tenant.tenantId }]);
    }
    if (answer.status !== 200) throw new Error(`tenants.close answered ${answer.status}`);
    h.isClosed = true;
    const open = await this.asked(h);
    h.openAtClosing = open.length > 0 ? open : null;
    if (h.openAtClosing) this.see('closed with a refund nobody knew the end of');
  }

  /** No procedure opens a closed workspace again; staff do it in the database (docs/RUNBOOK.md). */
  async open(h) {
    const { tenantId } = h.tenant;
    if ((await this.asked(h)).length > 0) this.see('opened with a refund nobody knew the end of');
    await this.sql`update platform.tenants set status = 'active', closed_at = null
                    where id = ${tenantId}::uuid`;
    h.isClosed = false;
    const [there] = await this.sql`select 1 from platform.tenants where id = ${tenantId}::uuid`;
    if (there) await this.signIn(h);
  }

  /** The stand-in takes its refunds again. */
  allow(h) {
    return this.standin.call('refuseRefunds', h.paymentId, false);
  }

  async revoke(h) {
    await this.standin.call('revokeAccess', h.tenant.accountId);
    await h.chain;
  }

  operation(h) {
    return this.sql`select id, state, error_code as code, progress->>'waitingFor' as waits
                      from platform.tenant_operations
                     where tenant_id = ${h.tenant.tenantId}::uuid and kind = 'delete'
                     order by created_at desc, id desc limit 1`.then(([row]) => row ?? null);
  }

  async delete(h) {
    const { tenantId, host } = h.tenant;
    const input = { tenantId, confirmSubdomain: host.split('.')[0] };
    h.isAsked = true;
    for (let n = 0; n < 5; n += 1) {
      const answer = await this.staff('call', ['tenants.delete', input], h.kills.shift() ?? null);
      if (answer !== null && ![200, 409].includes(answer.status)) {
        throw new Error(`tenants.delete answered ${answer.status} ${JSON.stringify(answer.data)}`);
      }
      const operation = await this.operation(h);
      if (operation?.waits === 'refunds' && !h.waited) {
        h.waited = true;
        this.see('a deletion that waited for a refund');
      }
      if (operation !== null) return;
    }
    throw new Error('a deletion nobody could ask for');
  }

  async go(h) {
    const { plan } = h;
    await this.begin(h);
    for (let n = 0; n <= plan.steps.length; n += 1) {
      const step = plan.steps[n];
      const gaps = plan.gaps.filter((gap) => gap.at === n);
      const next = async () => {
        if (step === undefined) return;
        await this[step](h);
        if (step === 'settled') h.isSettled = true;
      };
      const together = gaps.length > 0 && gaps.at(-1).atOnce && step !== undefined;
      for (const gap of together ? gaps.slice(0, -1) : gaps) await this[gap.what](h);
      if (together) {
        this.see('closed at once with a step');
        await Promise.all([this[gaps.at(-1).what](h), next()]);
      } else await next();
    }
    this.see(plan.form);
    if (plan.isCancelled) {
      const [refundId] = await this.asked(h);
      // For half of them its job sends it at this very moment.
      const isRace = Math.floor(h.index / FORMS.length) % 2 === 1;
      const send = () => this.allow(h).then(() => this.clock(h, 2 * HOUR));
      if (refundId) await Promise.all([this.cancel(h, refundId), isRace ? send() : null]);
    }
    if (plan.cut === 'refused') await this.allow(h);
  }

  // ---- the end ----

  /** The clock of one tenant moves by `ms`. */
  clock(h, ms) {
    const { tenantId } = h.tenant;
    return this.sql.begin(async (tx) => {
      const by = tx`make_interval(secs => ${ms / 1000}::float8)`;
      const mine = tx`tenant_id = ${tenantId}::uuid`;
      await tx`update tenant.payments
                  set created_at = created_at - ${by}, pay_until = pay_until - ${by},
                      look_at = look_at - ${by}, looked_at = looked_at - ${by},
                      merged_look_at = merged_look_at - ${by}, refunded_at = refunded_at - ${by}
                where ${mine}`;
      await tx`update tenant.payment_refunds
                  set created_at = created_at - ${by}, updated_at = updated_at - ${by}
                where ${mine}`;
      for (const table of ['tenant.outbox', 'tenant.outbox_v2']) {
        await tx`update ${tx(table)} set available_at = available_at - ${by}
                  where ${mine} and topic like 'job.payments.%' and processed_at is null`;
      }
      await tx`update jobs.due set run_at = run_at - ${by}
                where ${mine} and topic like 'job.payments.%'`;
      await tx`update platform.tenant_operations set not_before = not_before - ${by}
                where ${mine} and kind = 'delete' and state = 'queued'`;
    });
  }

  /** Nothing of the tenant's payments is due or under way any more. */
  async idle(h) {
    const { tenantId } = h.tenant;
    let quiet = 0;
    const isQuiet = async () => {
      await this.underWay();
      const [{ n }] = await this.sql`
        select (select count(*) from jobs.due where tenant_id = ${tenantId}::uuid
                 and topic like 'job.payments.%' and (run_at <= now() or tries > 0))::int
             + (select count(*) from pgboss.job where data->>'tenantId' = ${tenantId}
                 and data->>'job' like 'payments.%'
                 and state in ('created', 'retry', 'active'))::int as n`;
      quiet = n === 0 ? quiet + 1 : 0;
      return quiet >= 2;
    };
    await this.until(`closing ${h.index}: the end of its jobs`, isQuiet, 180_000, 200);
  }

  async cancel(h, refundId) {
    const input = { tenantId: h.tenant.tenantId, refundId, reason: 'KWS20' };
    const call = async (more = {}) => {
      let answer = null;
      while (answer === null) {
        answer = await this.staff('call', ['payments.refunds.cancel', { ...input, ...more }]);
      }
      return answer;
    };
    let answer = await call();
    if (answer.status === 409 && answer.data?.data?.reason === 'provider_unasked') {
      this.see('staff asked to look for themselves');
      // Only the owner of the account can look now. Whatever they find, no one can store it here.
      answer = await call({ withoutProvider: true });
    }
    if (answer.status !== 200 && answer.status !== 409) {
      throw new Error(`payments.refunds.cancel answered ${answer.status}`);
    }
    if (answer.data?.outcome === 'cancelled') this.see('a refund cancelled by staff');
  }

  async settle(h) {
    const { plan, tenant } = h;
    for (let turn = 0; turn < TURNS; turn += 1) {
      await h.chain;
      // The lease of a process that was killed ends; no slice of this tenant is under way here.
      await this.sql`update platform.tenant_operations set lease_until = now() - interval '1 second'
                      where tenant_id = ${tenant.tenantId}::uuid and lease_until > now()`;
      const open = await this.asked(h);
      const operation = await this.operation(h);
      const isOver = operation === null || !['queued', 'running'].includes(operation.state);
      if (open.length === 0 && isOver) {
        h.isDeleted = operation?.state === 'done';
        if (h.isDeleted) this.see('a deletion done');
        if (operation?.code === 'not_closed') {
          this.see('a deletion that ended because the workspace was opened');
        }
        if (h.isClosed && h.openAtClosing) {
          const settled = await this.sql`select 1 from kpi.payment_refunds
                                          where id = any(${h.openAtClosing}::uuid[]) and state = 'done'`;
          if (settled.length > 0) this.see('a refund made while the workspace was closed');
        }
        h.ended = !h.isAsked || h.isDeleted || operation?.code === 'not_closed';
        return;
      }
      await this.clock(h, 2 * HOUR);
      await this.idle(h);
      if (plan.isGone && turn > 0) for (const id of open) await this.cancel(h, id);
      if (!isOver) await this.staff('tick', [[tenant.tenantId]], h.kills.shift() ?? null);
    }
  }

  async run() {
    await this.sql.unsafe(KEEP_SQL);
    await this.pool(this.all, AT_ONCE, (h) => this.go(h));
    await Promise.all(this.all.map((h) => h.chain));
    this.log(`${this.all.length} workspaces were closed, opened or deleted between two steps`);
    await this.sql`update tenant.payments set looked_at = looked_at - interval '1 day'
                    where tenant_id = any(${this.all.map((h) => h.tenant.tenantId)}::uuid[])`;
    await this.daily();
    await this.pool(this.all, AT_ONCE, (h) => this.settle(h));
    await this.standin.call('idle');
    await Promise.all(this.all.map((h) => h.chain));
  }

  /** What was never met, as `shortfalls` says it. */
  never() {
    return CLOSING_HAPPENINGS.filter((name) => this.seen[name] === 0);
  }

  histories() {
    return this.all.map((h) => ({
      ...{ tenantId: h.tenant.tenantId, paymentId: h.paymentId, form: h.plan.form },
      ...{ isDeleted: h.isDeleted === true, isGone: h.plan.isGone, ended: h.ended },
      isCancelled: h.plan.isCancelled,
    }));
  }
}
