// `trials.offers.figures` (TOF3S01, Q42.302): signups, workspaces and paying companies of every version
// of an offer and of the offer as a whole. Each number is counted once more here, from the rows, one
// company at a time and not by a grouped statement.
import type { OfferFigures } from '@erp/api-contract-admin';
import type { SqlRunner } from '@erp/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { offerFigures, runningTrials } from '../../src/auth/trial-figures.ts';
import { adminTestApp, signInStaff, staffApp } from '../../src/testing.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
} from '../staff-roles/scratch.ts';
import { type FiguresData, figuresData, uuid } from './figures-support.ts';

let scratch: ScratchPlatform;
let data: FiguresData;
let spring: string;
let springNow: string;
let card: string;
let free: string;
let unused: string;

beforeAll(async () => {
  scratch = createScratchPlatform('figures');
  data = figuresData(scratch);
  await data.base();
  spring = await data.offer({ offered: false });
  springNow = await data.offer({ family: spring });
  card = await data.offer({ card: true });
  free = await data.offer({ days: null });
  unused = await data.offer({ status: 'draft' });

  /** A company that signed up on a version and began there. */
  const began = async (offer: string, status?: string, withCard = false) => {
    const id = await data.company({ offer, trialEnds: withCard ? null : 48 });
    await data.signup(offer, id, 'provisioned');
    await data.used(offer, id, withCard);
    if (status) await data.subscription(id, { status });
    return id;
  };
  await began(spring);
  await began(spring, 'active');
  await began(spring, 'canceled');
  await began(springNow, 'past_due');
  await began(springNow, 'incomplete');
  await began(card, 'trialing', true);
  await began(card, 'unpaid', true);
  // Two subscriptions of one company are one paying company.
  const twice = await began(card, 'active', true);
  await data.subscription(twice, { status: 'past_due' });
  // Went on from one offer to another: counts at both, and once in a family it used twice.
  const both = await began(spring, 'active');
  await data.used(free, both);
  await data.used(springNow, both);
  // A closed company exists; of a deleted one only the use remains.
  const closed = await began(free);
  await data.sql(`update platform.tenants set status = 'closed' where id = $1::uuid`, [closed]);
  await data.used(free, uuid());
  // Its trial was refused, or it never came further: signups, and no workspace.
  await data.signup(springNow);
  await data.signup(spring, null, 'trial');
  await data.used(spring, null);
  await data.signup(null);
  const bought = await data.company();
  await data.signup(springNow, bought, 'provisioned');
  await data.subscription(bought, { status: 'active' });
}, SCRATCH_TIMEOUT_MS);
afterAll(() => scratch?.drop(), SCRATCH_TIMEOUT_MS);

const of = (offers: OfferFigures[], family: string) => offers.find((o) => o.family === family);

describe('trials.offers.figures', () => {
  it('the numbers of this history, by version and for the offer', async () => {
    const offers = await offerFigures(undefined, data.admin);
    expect(of(offers, spring)).toEqual({
      family: spring,
      versions: [
        { id: spring, signups: 5, workspaces: 4, paying: 2 },
        { id: springNow, signups: 4, workspaces: 3, paying: 2 },
      ],
      // Seven uses are six companies, four payments are three.
      all: { signups: 9, workspaces: 6, paying: 3 },
      held: 0,
      waiting: 0,
    });
    expect(of(offers, card)?.all).toEqual({ signups: 3, workspaces: 3, paying: 1 });
    expect(of(offers, free)?.all).toEqual({ signups: 1, workspaces: 2, paying: 1 });
    expect(of(offers, unused)).toEqual({
      family: unused,
      versions: [{ id: unused, signups: 0, workspaces: 0, paying: 0 }],
      all: { signups: 0, workspaces: 0, paying: 0 },
      held: 0,
      waiting: 0,
    });
  });

  it('the places that are held and the paid signups that wait, as the database counts them', async () => {
    /** An offer with a limit: an older version with a card, one without, and the one of now. */
    const family = await data.offer({ card: true, offered: false, maxUses: 20 });
    const bare = await data.offer({ family, offered: false, maxUses: 20 });
    const now = await data.offer({ family, card: true, maxUses: 20 });
    const endless = await data.offer({ card: true });
    for (const version of [family, now, bare, endless]) {
      // Held, run out, never held, and paid: also one that held none.
      await data.signup(version, null, 'started', 1);
      await data.signup(version, null, 'started', -1);
      await data.signup(version);
      await data.signup(version, null, 'paid');
      await data.signup(version, null, 'paid', -1);
      await data.signup(version, null, 'trial', 1);
      await data.signup(version, await data.company(), 'provisioned', 1);
    }
    await data.signup(now, null, 'started', 1);
    const offers = await offerFigures([family, endless], data.admin);
    // Of both versions with a card together; the one without holds nothing.
    expect(of(offers, family)).toMatchObject({ held: 3, waiting: 4, all: { signups: 22 } });
    // Without a limit nobody takes a place.
    expect(of(offers, endless)).toMatchObject({ held: 0, waiting: 0, all: { signups: 7 } });
    const [left] = await data.sql<{ places: string | number }>(
      'select platform.offer_places_left($1::uuid, null, null) as places',
      [family],
    );
    expect(20 - Number(left?.places)).toBe(3 + 4);
    // Numbers only: nothing that leads to a signup or a person.
    expect(Object.keys(of(offers, family) ?? {}).sort()).toEqual([
      'all',
      'family',
      'held',
      'versions',
      'waiting',
    ]);
    expect(JSON.stringify(offers)).not.toMatch(/@|example/);
  });

  it('equals a count of the rows, one by one', async () => {
    const versions = await data.sql<{ id: string; family: string }>(
      'select id::text as id, family::text as family from platform.trial_offers',
    );
    const signups = await data.sql<{ offer: string | null }>(
      'select trial_offer_id::text as offer from platform.signups',
    );
    const uses = await data.sql<{ offer: string; tenant: string | null }>(
      'select offer_id::text as offer, tenant_id::text as tenant from platform.trial_uses',
    );
    const companies = new Set(
      (await data.sql<{ id: string }>('select id::text as id from platform.tenants')).map(
        (r) => r.id,
      ),
    );
    const subscriptions = await data.sql<{ tenant: string; status: string }>(
      'select reference_id::text as tenant, status from auth.subscription',
    );
    const pays = (tenant: string) =>
      subscriptions.some((s) => s.tenant === tenant && ['active', 'past_due'].includes(s.status));
    const count = (ids: string[]) => {
      const tenants = new Set<string>();
      for (const u of uses) {
        if (ids.includes(u.offer) && u.tenant && companies.has(u.tenant)) tenants.add(u.tenant);
      }
      return {
        signups: signups.filter((s) => s.offer && ids.includes(s.offer)).length,
        workspaces: tenants.size,
        paying: [...tenants].filter(pays).length,
      };
    };
    const offers = await offerFigures(undefined, data.admin);
    expect(offers.flatMap((o) => o.versions.map((v) => v.id)).sort()).toEqual(
      versions.map((v) => v.id).sort(),
    );
    for (const offer of offers) {
      for (const { id, ...figures } of offer.versions) expect(figures, id).toEqual(count([id]));
      expect(offer.all, offer.family).toEqual(
        count(versions.filter((v) => v.family === offer.family).map((v) => v.id)),
      );
    }
  });

  it('only the families asked for; one that is unknown or no id is left out', async () => {
    const all = await offerFigures(undefined, data.admin);
    const some = await offerFigures([card, uuid(), 'spring', spring, card], data.admin);
    expect(some).toEqual(all.filter((o) => [card, spring].includes(o.family)));
    expect(some).toHaveLength(2);
    // A later version is no family of its own.
    expect(await offerFigures([springNow], data.admin)).toEqual([]);
    expect(await offerFigures([], data.admin)).toEqual([]);
  });

  it('the statements can read the indexes of migrations 4241', async () => {
    const plan: string[] = [];
    await data.admin.transaction(async (tx) => {
      // Few rows are stored here, so the whole table would be read whatever index there is.
      await tx.query('set local enable_seqscan = off');
      await tx.query('set local enable_mergejoin = off');
      const explain: SqlRunner = {
        query: async (text, params) => {
          const rows = await tx.query<{ 'QUERY PLAN': string }>(`explain ${text}`, params);
          plan.push(...rows.map((row) => row['QUERY PLAN']));
          return [];
        },
      };
      await offerFigures([spring], explain);
      await runningTrials({}, explain);
    });
    for (const index of [
      'trial_uses_offer_id_tenant_id_idx',
      'signups_trial_offer_id_idx',
      'tenant_billing_trial_ends_at_idx',
    ]) {
      expect(plan.join('\n')).toContain(index);
    }
  });

  it('support reads it; nobody signed in does, nor staff without tenants.read', async () => {
    const support = await signInStaff('support');
    const res = await staffApp().call(
      'trials.offers.figures',
      { families: [uuid()] },
      support.cookie,
    );
    expect(res).toMatchObject({ status: 200, data: { offers: [] } });
    const none = adminTestApp({
      session: { staffId: uuid(), roleKey: 'nothing', secondFactor: true },
    });
    for (const name of ['trials.running', 'trials.offers.figures']) {
      expect((await none.call(name, {})).status, name).toBe(403);
      expect((await adminTestApp({ session: null }).call(name, {})).status, name).toBe(401);
    }
  });
});
