// TOF3S03b: the child process of `tools/kpi/plans-places.mjs`. Started as `node --import tsx
// tools/kpi/plans-places.ts {"rounds":20,"people":50}` with the connection URLs of the measurement's own
// database and a fake inbox. Each round has an offer with one place. Half of the people sign up on its
// version without a card and read their code; then staff offer a version with a card, and at one moment
// those prove their address and the other half start on that version. Every payment page is then paid.
//
// Prints `KOF5_RESULT {"rounds":[{card, cardless, refused, uses}]}`: who got a page with the trial, who has a
// trial without a card, who was told that the offer is gone, and how often the offer says it was used.
import { newId } from '../../packages/db/src/id.ts';
import { platformApi } from '../../packages/db/src/index.ts';
import { withConn } from '../../packages/db/src/testing.ts';
import { readFakeInboxSince } from '../../packages/server/src/adapters/email.ts';
import { findOrCreateUser } from '../../packages/server/src/auth/index.ts';
import { signInAs, testApp } from '../../packages/server/src/testing.ts';
import { linedPlan } from '../../packages/server/test/billing/price-lines.ts';
import { billingRig, ensureStandardPlan } from '../../packages/server/test/billing/support.ts';
import {
  APP_HOST,
  ensureCrmTemplate,
  payCheckout,
  unique,
} from '../../packages/server/test/signup/support.ts';

interface Round {
  card: number;
  cardless: number;
  refused: number;
  uses: number;
}
interface Answer {
  status: number;
  data: {
    signupId?: string;
    checkoutUrl?: string;
    trial?: object;
    offer?: { id: string; days: number } | null;
    price?: { amount: number; currency: string; interval: string; tax: string };
    ok?: boolean;
    data?: { issues?: { code: string }[] };
  };
}

/**
 * A start with a card has far more to do before it takes a place than a code that is proven, so it would lose
 * every time. In every second round those with a code come over the time in which the pages are made.
 */
const later = (n: number, apart: boolean): Promise<unknown> =>
  new Promise((go) => setTimeout(go, apart ? 150 + n * 30 : 0));

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

async function main(config: { rounds: number; people: number }): Promise<void> {
  const rig = await billingRig();
  process.env.STRIPE_SECRET_KEY = '';
  process.env.STRIPE_MOCK_URL = rig.mock.url;
  try {
    await ensureStandardPlan();
    await ensureCrmTemplate();
    const plan = await linedPlan(rig, 'kof5');
    await plan.sell({ amountMinor: 900 });
    const app = testApp();
    let people = 0;
    /** A person with a client address of their own, signed in. */
    const person = async () => {
      people += 1;
      const ip = `198.18.${Math.floor(people / 250)}.${(people % 250) + 1}`;
      const email = `${unique('kof5')}@example.test`;
      await findOrCreateUser(email);
      const from = {
        ...app,
        fetch: async (request: Request) => {
          const headers = new Headers(request.headers);
          headers.set('x-forwarded-for', ip);
          return app.fetch(new Request(request, { headers }));
        },
      };
      const { cookie } = await signInAs(email, APP_HOST, from);
      const call = async (procedure: string, input: unknown): Promise<Answer> => {
        const res = await from.fetch(
          new Request(`https://${APP_HOST}/api/rpc/${procedure.split('.').join('/')}`, {
            method: 'POST',
            headers: {
              origin: `https://${APP_HOST}`,
              cookie,
              'content-type': 'application/json',
            },
            body: JSON.stringify({ json: input }),
          }),
        );
        return { status: res.status, data: JSON.parse(await res.text()).json };
      };
      const start = (code: string, more: object = {}) =>
        call('signup.start', {
          planKey: plan.key,
          offer: code,
          seats: 1,
          workspaceName: 'KOF5 Ltd',
          subdomain: unique('k'),
          ...more,
        });
      return { email, call, start };
    };
    type Person = Awaited<ReturnType<typeof person>>;
    const half = config.people / 2;
    const withCard: Person[] = [];
    for (let n = 0; n < half; n += 1) withCard.push(await person());

    const rounds: Round[] = [];
    for (let round = 0; round < config.rounds; round += 1) {
      const code = unique('kof5');
      const [free, paid] = [newId(), newId()];
      const version = (id: string, card: boolean, offered: boolean) =>
        sql(
          `insert into platform.trial_offers
             (id, scope, code, plan_key, days, card_required, max_uses, family, offered, created_by)
           values ($1::uuid, 'campaign', $2, $3, 14, $4, 1, $5::uuid, $6, $1::uuid)`,
          [id, code, plan.key, card, card ? free : id, offered],
        );
      await version(free, false, true);
      const proving: (() => Promise<Answer>)[] = [];
      for (let n = 0; n < half; n += 1) {
        const one = await person();
        const since = Date.now();
        const { status, data } = await one.start(code);
        if (status !== 200) throw new Error(`a start without a card answered ${status}`);
        const mail = (await readFakeInboxSince(one.email, since)).at(-1);
        const input = { signupId: data.signupId, code: mail?.subject.match(/\b(\d{6})\b/)?.[1] };
        proving.push(async () => {
          const answer = await one.call('signup.verify', input);
          return { ...answer, data: { ...answer.data, signupId: data.signupId } };
        });
      }
      await version(paid, true, false);
      await sql(
        'update platform.trial_offers set offered = (id = $1::uuid) where family = $2::uuid',
        [paid, free],
      );
      // Read by one more person each round, so that nobody reaches the limit of tries with a code.
      const terms = await (await person()).call('signup.terms', {
        planKey: plan.key,
        offer: code,
        seats: 1,
      });
      const { offer, price } = terms.data;
      if (offer?.id !== paid) throw new Error('the version with a card is not the one offered');
      const seen = { offerId: offer.id, days: offer.days, ...price };
      const [proved, pages] = await Promise.all([
        Promise.all(proving.map((prove, n) => later(n, round % 2 === 1).then(prove))),
        Promise.all(withCard.map((one) => one.start(code, { seen }))),
      ]);
      const now: Round = { card: 0, cardless: 0, refused: 0, uses: 0 };
      for (const { status, data } of proved) {
        if (status !== 200 || !data.ok) throw new Error(`a code answered ${status}`);
        const signup = await platformApi().signup_get(data.signupId as string);
        if (signup?.status === 'started') now.refused += 1;
        else now.cardless += 1;
      }
      for (const { status, data } of pages) {
        if (status === 200 && data.checkoutUrl && data.trial) {
          now.card += 1;
          await payCheckout(rig.mock, data.checkoutUrl);
        } else if (data.data?.issues?.[0]?.code === 'terms_changed') now.refused += 1;
        else throw new Error(`a start with a card answered ${status} ${JSON.stringify(data)}`);
      }
      const [row] = await sql(
        'select max(uses)::int as uses from platform.trial_offers where family = $1::uuid',
        [free],
      );
      now.uses = row?.uses as number;
      rounds.push(now);
    }
    console.log(`KOF5_RESULT ${JSON.stringify({ rounds })}`);
  } finally {
    await rig.close();
  }
}

await main(JSON.parse(process.argv[2] ?? '{}'));
process.exit(0);
