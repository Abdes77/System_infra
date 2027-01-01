// The child process of KOF4 (tools/kpi/plans-trials.mjs, which makes the database and judges the result):
// stores the companies, offers, uses, signups and subscriptions, then times the two staff procedures
// through `createAdminApp`, one call after another. Prints `KOF4_RESULT {json}`, and with
// KOF4_EXPLAIN=1 the indexes the statements read.
import { performance } from 'node:perf_hooks';
import { authDb } from '../../packages/db/src/index.ts';
import { createAdminApp } from '../../packages/server-admin/src/app.ts';

const { companies, offers, calls } = JSON.parse(process.argv[2] ?? '{}') as {
  companies: number;
  offers: number;
  calls: number;
};
const migrator = authDb('migrator');
const run = (text: string, params: unknown[] = []) => migrator.query(text, params);

// Ids a row can be found by: a letter for the kind, then the number.
const id = (kind: string, n: string) =>
  `('${kind}0000000-0000-7000-8000-' || lpad(to_hex(${n}), 12, '0'))::uuid`;

async function seed(): Promise<void> {
  await run(`insert into platform.plans (key, name) values ('kof4', 'KOF4')`);
  await run(
    `insert into platform.databases (id, region, note, accepts_new) values ('main', 'eu', 'kof4', true)
     on conflict (id) do update set accepts_new = true, state = 'active'`,
  );
  // Two versions of every offer: the older one is its family, the newer one is offered.
  for (const version of [0, 1]) {
    await run(
      `insert into platform.trial_offers
         (id, scope, code, plan_key, days, card_required, family, offered, created_by, max_uses)
       select ${id('a', `n * 2 + ${version}`)}, 'campaign', 'kof4-code-' || n, 'kof4', 14, n % 2 = 1,
              ${id('a', 'n * 2')}, ${version === 1}, ${id('a', '0')}, 1000
         from generate_series(0, $1::int - 1) n`,
      [offers],
    );
  }
  // Numbers below `companies` are on trials, half of them with a card; the others pay.
  const all = [companies * 2];
  await run(
    `insert into platform.tenants (id, subdomain, name, plan_key, database_id)
     select ${id('b', 'n')}, 'kof4-' || n, 'Company ' || n, 'kof4', 'main' from generate_series(0, $1::int - 1) n`,
    all,
  );
  await run(
    `insert into auth.organization (id, name, slug, created_at)
     select ${id('b', 'n')}, 'Company ' || n, 'kof4-' || n, now() from generate_series(0, $1::int - 1) n`,
    all,
  );
  const offerOf = id('a', `n % ${offers * 2}`);
  await run(
    `insert into platform.tenant_billing (tenant_id, trial_offer_id, trial_ends_at)
     select ${id('b', 'n')}, ${offerOf},
            case when n < $2::int and n % 2 = 0 then now() + (n % 13 + 1) * interval '1 day' end
       from generate_series(0, $1::int - 1) n
     on conflict (tenant_id) do update
        set trial_offer_id = excluded.trial_offer_id, trial_ends_at = excluded.trial_ends_at`,
    [companies * 2, companies],
  );
  await run(
    `insert into auth.subscription (id, plan, reference_id, status, period_start, trial_end)
     select ${id('c', 'n')}, 'kof4', ${id('b', 'n')},
            case when n < $2::int then 'trialing' else 'active' end, now() - interval '1 day',
            now() + (n % 13 + 1) * interval '1 day'
       from generate_series(0, $1::int - 1) n where n >= $2::int or n % 2 = 1`,
    [companies * 2, companies],
  );
  await run(
    `insert into platform.trial_uses (id, offer_id, email_hash, card_required, tenant_id)
     select ${id('d', 'n')}, ${offerOf}, 'kof4-' || n, n % 2 = 1, ${id('b', 'n')}
       from generate_series(0, $1::int - 1) n`,
    all,
  );
  await run(
    `insert into platform.signups
       (id, email, company_name, subdomain, plan_key, seats, status, tenant_id, trial_offer_id)
     select ${id('e', 'n')}, 'kof4-' || n || '@example.test', 'Company ' || n, 'kof4-' || n, 'kof4', 1,
            'provisioned', ${id('b', 'n')}, ${offerOf}
       from generate_series(0, $1::int - 1) n`,
    all,
  );
  // And as many again as a tenth of them that hold a place: an open payment page, or paid a moment ago.
  await run(
    `insert into platform.signups
       (id, email, company_name, subdomain, plan_key, seats, status, trial_offer_id, offer_held_until)
     select ${id('f', 'n')}, 'kof4-open-' || n || '@example.test', 'Open ' || n, 'kof4-open-' || n,
            'kof4', 1, case when n % 10 = 0 then 'paid' else 'started' end, ${offerOf},
            now() + interval '100 minutes'
       from generate_series(0, $1::int / 10 - 1) n`,
    all,
  );
  await run('analyze');
}

const app = createAdminApp({
  getStaffSession: () => ({
    staffId: '0190f200-0000-7000-8000-00000000c0f4',
    roleKey: 'owner',
    secondFactor: true as const,
  }),
});
async function call<T>(path: string, input: unknown): Promise<T> {
  const res = await app.fetch(
    new Request(`https://admin.localhost/api/rpc/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: input }),
    }),
  );
  const body = (await res.json()) as { json?: unknown };
  if (res.status !== 200)
    throw new Error(`${path} answered ${res.status}: ${JSON.stringify(body)}`);
  return body.json as T;
}
async function timed(path: string, input: unknown): Promise<number[]> {
  for (let i = 0; i < 10; i++) await call(path, input);
  const times: number[] = [];
  for (let i = 0; i < calls; i++) {
    const from = performance.now();
    await call(path, input);
    times.push(performance.now() - from);
  }
  return times;
}

interface Page {
  trials: { tenantId: string }[];
  next: string | null;
}
interface Figures {
  offers: { all: { signups: number; workspaces: number; paying: number } }[];
}

await seed();
const seen = new Set<string>();
let pages = 0;
let lastInput: { cursor?: string } = {};
for (let next: string | null = ''; next !== null; ) {
  lastInput = next === '' ? {} : { cursor: next };
  const page: Page = await call<Page>('trials/running', lastInput);
  for (const trial of page.trials) seen.add(trial.tenantId);
  pages += 1;
  next = page.next;
}
const { offers: figures } = await call<Figures>('trials/offers/figures', {});
const sum = (key: 'workspaces' | 'paying') => figures.reduce((n, offer) => n + offer.all[key], 0);

const result = {
  first: await timed('trials/running', {}),
  last: await timed('trials/running', lastInput),
  figures: await timed('trials/offers/figures', {}),
  trials: seen.size,
  pages,
  offers: figures.length,
  totals: { workspaces: sum('workspaces'), paying: sum('paying') },
};
if (process.env.KOF4_EXPLAIN === '1') {
  // The figures of one offer, as well as the calls above. A connection that idles hands in the counts of
  // its last statements after ten seconds.
  await call('trials/offers/figures', { families: ['a0000000-0000-7000-8000-000000000000'] });
  await new Promise((resolve) => setTimeout(resolve, 11_000));
  await run('select 1');
  const used = await run(
    `select relname, indexrelname, idx_scan::int as scans from pg_stat_user_indexes
      where idx_scan > 0 and relname in ('tenant_billing', 'trial_uses', 'signups', 'trial_offers')`,
  );
  console.log(`PLAN ${JSON.stringify(used)}`);
}
console.log(`KOF4_RESULT ${JSON.stringify(result)}`);
process.exit(0);
