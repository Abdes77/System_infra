// TOF2S06: the child process of `tools/kpi/plans-price.mjs`. Started as `node --import tsx
// tools/kpi/plans-worker.ts <json>` with the connection URLs of the measurement's own database and a
// fake inbox. `{signups, changes, lanes}`: starts the Stripe stand-in (the rig of
// packages/server/test/billing/support.ts), makes one plan whose price is a line of ours, then lets
// `signups` visitors ask for the terms and start, `lanes` at a time, through the app's own procedures.
// For `changes` of them it puts another price in use between the two. A third has no offer, a third a
// trial with a card; the last third a trial without one: it proves its address, gets its workspace, and
// pays by `billing.checkout` only when everybody has started and its trial is over.
//
// Prints `PLANS_ROWS {"rows":[...],"changes":n}`: per signup what its page said last (`shown`, as
// `signup.terms` answered it) and what the payment page at the stand-in asks for (`charged`), read from
// the stand-in and not from our tables.
import { randomInt } from 'node:crypto';
import type { PlanPrice } from '../../packages/db/src/index.ts';
import { platformApi } from '../../packages/db/src/index.ts';
import { withConn } from '../../packages/db/src/testing.ts';
import { readFakeInboxSince } from '../../packages/server/src/adapters/email.ts';
import { findOrCreateUser } from '../../packages/server/src/auth/index.ts';
import { signInAs, testApp } from '../../packages/server/src/testing.ts';
import { linedPlan } from '../../packages/server/test/billing/price-lines.ts';
import { billingRig, ensureStandardPlan } from '../../packages/server/test/billing/support.ts';
import {
  APP_HOST,
  DOMAIN,
  ensureCrmTemplate,
  unique,
} from '../../packages/server/test/signup/support.ts';

interface Price {
  amount: number;
  currency: string;
  interval: string;
  tax: string;
}
interface Terms {
  offer: { id: string; days: number | null } | null;
  price: Price | null;
  total: number | null;
}
/** `signup.start`: what it gave, or why it refused. */
interface Started {
  signupId: string;
  checkoutUrl?: string;
  data?: { issues?: { code: string }[] };
}
type Kind = 'none' | 'card' | 'cardless';
export interface Row {
  kind: Kind;
  /** The price was changed between its first terms and its start. */
  between: boolean;
  /** How often `signup.start` answered `terms_changed`. */
  changed: number;
  shown: (Price & { total: number }) | null;
  charged: (Price & { total: number }) | null;
}

const KINDS: readonly Kind[] = ['none', 'card', 'cardless'];
const SEATS = 2;
/** Every visitor comes from an address of their own, as the limits of sign-in and of trials (0643) count. */
const addressOf = (index: number): string =>
  `198.18.${Math.floor(index / 250)}.${(index % 250) + 1}`;

async function main(config: { signups: number; changes: number; lanes: number }): Promise<void> {
  const rig = await billingRig();
  process.env.STRIPE_SECRET_KEY = '';
  process.env.STRIPE_MOCK_URL = rig.mock.url;
  try {
    await ensureStandardPlan();
    await ensureCrmTemplate();
    const plan = await linedPlan(rig, 'kof3');
    const amounts = Array.from({ length: config.changes + 1 }, (_, i) => 900 + i * 37);
    const lines: PlanPrice[] = [];
    for (const amountMinor of amounts) lines.push(await plan.ready({ amountMinor }));
    await plan.use(lines[0] as PlanPrice);
    const codes = { card: unique('kofcard'), cardless: unique('kofless') };
    for (const kind of ['card', 'cardless'] as const) {
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.trial_offers
             (id, scope, code, plan_key, days, card_required, created_by)
           values (gen_random_uuid(), 'campaign', $1, $2, 14, $3, gen_random_uuid())`,
          [codes[kind], plan.key, kind === 'card'],
        ),
      );
    }
    const app = testApp();
    let changes = 0;
    const changePrice = async () => {
      changes += 1;
      await plan.use(lines[changes] as PlanPrice);
    };
    /** What the payment page behind an address asks for, as the stand-in has it. */
    const chargedAt = (url: string): Row['charged'] => {
      const session = rig.mock.state.sessions.get(url.split('/').at(-1) as string) as unknown as {
        _line_items: { price: string; quantity: number }[];
      };
      const [item, ...more] = session._line_items;
      const price = rig.mock.state.prices.get(item?.price as string);
      if (!item || !price || more.length > 0) return null;
      return {
        amount: price.unit_amount as number,
        currency: price.currency,
        interval: price.recurring?.interval as string,
        tax: price.tax_behavior as string,
        total: (price.unit_amount as number) * item.quantity,
      };
    };

    /** One visitor until they pay or have their trial; a trial answers how it pays later. */
    const visit = async (index: number): Promise<{ row: Row; later?: () => Promise<void> }> => {
      const kind = KINDS[index % KINDS.length] as Kind;
      const email = `${unique('kof3')}@example.test`;
      await findOrCreateUser(email);
      // Everything they send carries their address, as the host forwards it.
      const from = {
        ...app,
        fetch: async (request: Request) => {
          const headers = new Headers(request.headers);
          headers.set('x-forwarded-for', addressOf(index));
          return app.fetch(new Request(request, { headers }));
        },
      };
      const session = await signInAs(email, APP_HOST, from);
      const call = async <T>(procedure: string, input: unknown) => {
        const res = await from.fetch(
          new Request(`https://${APP_HOST}/api/rpc/${procedure.split('.').join('/')}`, {
            method: 'POST',
            headers: {
              origin: `https://${APP_HOST}`,
              cookie: session.cookie,
              'content-type': 'application/json',
            },
            body: JSON.stringify({ json: input }),
          }),
        );
        return { status: res.status, data: JSON.parse(await res.text()).json as T };
      };
      const asked = {
        planKey: plan.key,
        seats: SEATS,
        ...(kind === 'none' ? {} : { offer: codes[kind] }),
      };
      const between = index % Math.floor(config.signups / config.changes) === 5;
      const row: Row = { kind, between, changed: 0, shown: null, charged: null };
      const subdomain = unique('k');
      const since = Date.now();
      let started: Started | undefined;
      // Another visitor's change can fall between the terms and the start as well: read them again.
      for (let round = 0; !started; round += 1) {
        if (round > config.changes) throw new Error(`signup ${index} found no stable terms`);
        const said = await call<Terms>('signup.terms', asked);
        if (said.status !== 200) throw new Error(`signup.terms answered ${said.status}`);
        const { offer, price, total } = said.data;
        row.shown = price && { ...price, total: total as number };
        if (between && round === 0) await changePrice();
        const res = await call<Started>('signup.start', {
          ...asked,
          workspaceName: 'KOF3 Ltd',
          subdomain,
          seen: {
            offerId: offer?.id ?? null,
            days: offer?.days ?? null,
            amount: price?.amount ?? null,
            currency: price?.currency ?? null,
            interval: price?.interval ?? null,
            tax: price?.tax ?? null,
          },
        });
        if (res.status === 200) started = res.data;
        else if (res.data?.data?.issues?.[0]?.code === 'terms_changed') row.changed += 1;
        else throw new Error(`signup.start answered ${res.status}`);
      }
      const { signupId, checkoutUrl } = started;
      if (checkoutUrl) {
        row.charged = chargedAt(checkoutUrl);
        return { row };
      }
      const mail = (await readFakeInboxSince(email, since)).at(-1);
      const code = mail?.subject.match(/\b(\d{6})\b/)?.[1];
      const verified = await call<{ ok?: boolean }>('signup.verify', { signupId, code });
      const tenantId = (await platformApi().signup_get(signupId))?.tenantId;
      if (!verified.data?.ok || !tenantId) throw new Error(`the trial ${index} did not begin`);
      return {
        row,
        later: async () => {
          await withConn('migrator', 'platform', (c) =>
            c.query(
              `update platform.tenant_billing set trial_ends_at = now() - interval '1 hour'
                where tenant_id = $1::uuid`,
              [tenantId],
            ),
          );
          const host = `${subdomain}.${DOMAIN}`;
          const owner = app.as(await signInAs(email, host, from), host);
          const res = await owner.call('billing.checkout', { planKey: plan.key, seats: SEATS });
          if (res.status !== 200) throw new Error(`billing.checkout answered ${res.status}`);
          row.charged = chargedAt((res.data as { url: string }).url);
        },
      };
    };

    /** Runs the work, `lanes` at a time. */
    const inLanes = async (work: (() => Promise<void>)[]) => {
      const queue = [...work];
      await Promise.all(
        Array.from({ length: config.lanes }, async () => {
          for (let next = queue.shift(); next; next = queue.shift()) await next();
        }),
      );
    };
    const rows: Row[] = [];
    const later: (() => Promise<void>)[] = [];
    await inLanes(
      Array.from({ length: config.signups }, (_, index) => async () => {
        const visited = await visit(index);
        rows.push(visited.row);
        if (visited.later) later.push(visited.later);
      }),
    );
    // In no order: who began first does not pay first.
    later.sort(() => randomInt(3) - 1);
    await inLanes(later);
    console.log(`PLANS_ROWS ${JSON.stringify({ rows, changes })}`);
  } finally {
    await rig.close();
  }
}

await main(JSON.parse(process.argv[2] ?? '{}'));
process.exit(0);
