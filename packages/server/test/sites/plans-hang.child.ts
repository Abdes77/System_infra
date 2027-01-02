// The process under test of plans-hang.test.ts, on a database of its own: the site app held to the
// connections of the live one (apps/site/server/index.ts). It makes the owner's site, whose page has
// two sections of different plans, and a site of another company; locks `platform.trial_offers`; and
// while one visitor after the other loads the page with the plans, asks for the other company's site
// with an app that has kept nothing, counts a stranger there through the door, and answers the question
// on visits there. It sends what was answered to the test that started it.
import { platformApi, setDbLimits } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { SiteDoc, SiteSection } from '@erp/site';
import { STAFF_EXAMPLE } from '@erp/site/examples';
import { createSiteApp } from '../../src/sites/app.ts';
import { consentRoutes } from '../../src/sites/consent/routes.ts';
import { countDoor } from '../../src/sites/door/index.ts';
import { registerSites } from '../../src/sites/index.ts';
import { PLANS_REST_MS } from '../../src/sites/plans.ts';
import { siteRoutes } from '../../src/sites/routes.ts';
import { Browser, newStand, type Stand } from './consent/answers-support.ts';
import { ask, example, madeAssets, onlineSite } from './serve-support.ts';
import { platformSql, setFeatures } from './support.ts';

// As the live process has it: two connections to the platform, and 2 s for a statement.
setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2_000 });
registerSites();
process.once('disconnect', () => process.exit(1));

/** How long the visitors come while the table is locked: longer than the plans rest after a failure. */
const HANGS_MS = 8_000;

export interface Answered {
  /** The page with the plans: the cards it showed before the lock and after it, and while it held. */
  before: number;
  after: number;
  plans: { status: number; cards: number; ms: number }[];
  /** The other company's site, and the strangers counted there. */
  other: { status: number; ms: number }[];
  counted: { how: string; ms: number }[];
  /** The ticket of its question on visits, and the yes sent with it: statuses, and the whole time. */
  sent: { ticket: number; status: number; ms: number }[];
}

/** A plan that an offer for the whole plan lets everybody try: both are read from the locked table. */
async function planWithOffer(): Promise<string> {
  const key = `hang_${newId().replaceAll('-', '').slice(-12)}`;
  await platformSql(
    `insert into platform.plans (key, name, public, status) values ($1, 'Hang', true, 'active')`,
    [key],
  );
  const id = newId();
  await platformSql(
    `insert into platform.trial_offers (id, scope, plan_key, days, card_required, family, created_by)
     values ($1::uuid, 'plan', $2, 14, false, $1::uuid, $1::uuid)`,
    [id, key],
  );
  return key;
}

const plans = [await planWithOffer(), await planWithOffer()] as const;
const doc = structuredClone(STAFF_EXAMPLE.doc) as SiteDoc;
const sections = doc.pages.find(({ path }) => path === '/plans')?.sections as SiteSection[];
const first = sections.find(({ part }) => part === 'plans') as SiteSection;
const second = { ...structuredClone(first), id: 'plans-more' };
for (const [at, section] of [first, second].entries()) {
  (section.content as { items: unknown }).items = [{ plan: plans[at], offer: null }];
}
sections.push(second);

const owner = await onlineSite(doc);
await setFeatures(owner.t.tenantId, { 'sites.plans': true, staff: true });
const other = await onlineSite(example('consultancy'));
await setFeatures(other.t.tenantId, { 'sites.tracking': true });
const stand: Stand = {
  ...newStand(),
  // The addresses of the live app, the question's own beside the ticket's.
  app: createSiteApp({ routes: [...siteRoutes(), ...consentRoutes()], assets: madeAssets() }),
};
/** A new visitor of the other company says yes, as the page's script sends it. */
const sayYes = () =>
  timed(async () => {
    const visitor = new Browser(stand, other);
    const place = `version=${other.versionId}&page=home&section=consent`;
    const ticket = await visitor.get(`/_s/ticket?for=consent&${place}`);
    await ticket.arrayBuffer();
    return { ticket: ticket.status, status: (await visitor.send({ what: 'all' })).status };
  });
await countDoor('plans-hang', { window: 3600, max: 1_000 });

const assets = madeAssets();
/** An app that has kept nothing yet. */
const fresh = () => createSiteApp({ routes: [], assets, reportError: () => {} });
async function timed<T extends object>(work: () => Promise<T>): Promise<T & { ms: number }> {
  const began = performance.now();
  const answer = await work();
  return { ...answer, ms: Math.round(performance.now() - began) };
}
const owners = fresh();
const showPlans = () =>
  timed(async () => {
    const answer = await ask(owners, `https://${owner.host}/plans`);
    return { status: answer.status, cards: (await answer.text()).split('?plan=').length - 1 };
  });

const answered: Answered = { before: 0, after: 0, plans: [], other: [], counted: [], sent: [] };
answered.before = (await showPlans()).cards;
await withConn('migrator', 'platform', async (c) => {
  await c.query('begin');
  await c.query('lock table platform.trial_offers in access exclusive mode');
  const until = performance.now() + HANGS_MS;
  /** One after the other, as often as it goes. */
  const again = async (work: () => Promise<unknown>, restMs: number) => {
    while (performance.now() < until) {
      await work();
      await new Promise((resolve) => setTimeout(resolve, restMs));
    }
  };
  await Promise.all([
    again(async () => answered.plans.push(await showPlans()), 20),
    again(async () => {
      const one = await timed(async () => {
        const answer = await ask(fresh(), `https://${other.host}/legal`);
        await answer.arrayBuffer();
        return { status: answer.status };
      });
      answered.other.push(one);
    }, 50),
    again(async () => {
      const one = await timed(() =>
        countDoor('plans-hang', { window: 3600, max: 1_000 }).then(
          () => ({ how: 'counted' }),
          (error: Error) => ({ how: error.name }),
        ),
      );
      answered.counted.push(one);
    }, 50),
    again(async () => answered.sent.push(await sayYes()), 50),
  ]);
  await c.query('rollback');
});
// Nobody is shown a plan before the rest is over.
await new Promise((resolve) => setTimeout(resolve, PLANS_REST_MS));
answered.after = (await showPlans()).cards;
// The pool is whole: nothing that was cancelled kept a connection.
await Promise.all(Array.from({ length: 4 }, () => platformApi().site_switch()));
process.send?.(answered, () => process.exit(0));
