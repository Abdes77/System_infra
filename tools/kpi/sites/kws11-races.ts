// KWS11 (./kws11.mjs): a withdrawal against everything that can be written at the same moment, as
// real transactions: one of the two stops behind each of its statements in turn, the other runs
// until it has ended or PostgreSQL says that it waits, and then the first goes on. Both ways round.
// Nothing is run again after a deadlock, and PostgreSQL's own word (40P01) is what counts as one.

import { newId } from '../../../packages/db/src/id.ts';
import { getTenantDb, insertBeacon, type SqlRunner } from '../../../packages/db/src/index.ts';
import {
  type GivenAnswer,
  giveAnswer,
} from '../../../packages/server/src/sites/consent/answers.ts';
import { forgetVisitorsOf } from '../../../packages/server/src/sites/consent/forget.ts';
import {
  changeSiteOutcome,
  recordSiteOutcome,
  recordSiteStep,
} from '../../../packages/server/src/sites/index.ts';
import { foldBeacons } from '../../../packages/server/src/sites/visits/fold.ts';
import { cleanVisits } from '../../../packages/server/src/sites/visits/keep.ts';
import { countOutcome } from '../../../packages/server/src/sites/visits/outcome.ts';
import { newTicket } from '../../../packages/server/test/sites/consent/back-support.ts';
import { addVisit, addVisitor } from '../../../packages/server/test/sites/consent/support.ts';
import { inChange, outcome } from '../../../packages/server/test/sites/seams-support.ts';
import { context } from '../../../packages/server/test/sites/visits/fold-support.ts';
import { endedOrWaits, Party } from './kws11-hold.ts';
import type { Tally } from './kws11-tally.ts';
import {
  hashOf,
  type Lane,
  outcomeOf,
  outcomesOfVisits,
  placesOf,
  refusalProven,
  type Site,
  stepVisitors,
} from './kws11-world.ts';

const DAY = 86_400_000;

/** A visitor with a trace in every table, each found again by an id the measurement made. */
interface Busy {
  id: string;
  token: string;
  click: string;
  landing: string;
  booking: string;
  lead: { typeId: string; recordId: string };
  subject: string;
  /** The sources of the outcomes, and who signed up. */
  sources: string[];
  subjects: string[];
}
let made = 0;

const beacon = (site: Site, { id, landing }: Busy) => ({
  siteId: site.siteId,
  visitorId: id,
  versionId: site.versionId,
  pageKey: 'home',
  at: new Date(),
  events: ['view', 'depth:25'],
  whole: { from: landing, ref: 'www.example.test' },
  cut: { from: '/offer?utm_source=kws11', ref: 'www.example.test' },
});
const outcomeFor = (site: Site, who: Busy, kind: 'lead' | 'booking') => {
  const one = outcome(
    { siteId: site.siteId, versionId: site.versionId, approvalId: '' },
    {
      kind,
      via: kind === 'lead' ? 'form' : 'booking',
      at: new Date().toISOString(),
      visitorId: who.id,
      landingUrl: who.landing,
      consent: 'granted',
    },
  );
  who.sources.push(one.sourceId);
  return one;
};
const signup = (site: Site, who: Busy, subjectId = newId()) => {
  who.subjects.push(subjectId);
  return inChange(site.t, (tx) =>
    recordSiteStep(tx, {
      kind: 'signup',
      sourceId: newId(),
      subjectId,
      at: new Date().toISOString(),
      amount: null,
      siteId: site.siteId,
      visitorId: who.id,
    }),
  );
};

async function busy(site: Site, bare = false): Promise<Busy> {
  made += 1;
  const click = `Click${made}r`;
  const landing = `/offer?utm_source=kws11&gclid=${click}`;
  const visitor = await addVisitor(site.t, site.siteId, { landing });
  const who: Busy = {
    ...visitor,
    click,
    landing,
    booking: '',
    lead: { typeId: '', recordId: '' },
    subject: newId(),
    sources: [],
    subjects: [],
  };
  if (bare) {
    await insertBeacon(getTenantDb(site.t.tenantId), [beacon(site, who)]);
    return who;
  }
  const ago = (ms: number): string => new Date(Date.now() - ms).toISOString();
  await addVisit(site.t, site.siteId, who.id, ago(2 * DAY), landing);
  await addVisit(site.t, site.siteId, who.id, ago(60_000), landing);
  await insertBeacon(getTenantDb(site.t.tenantId), [beacon(site, who)]);
  await inChange(site.t, async (tx) => {
    const lead = outcomeFor(site, who, 'lead');
    who.lead = { typeId: lead.typeId ?? '', recordId: lead.recordId };
    await recordSiteOutcome(tx, lead);
    who.booking = (await recordSiteOutcome(tx, outcomeFor(site, who, 'booking'))).id;
  });
  await signup(site, who, who.subject);
  return who;
}

const give = (site: Site, who: Busy, over: Pick<GivenAnswer, 'what' | 'basis'>) =>
  giveAnswer(
    getTenantDb(site.t.tenantId),
    {
      site: site.ref,
      ticket: newTicket({
        t: site.t,
        siteId: site.siteId,
        versionId: site.versionId,
        approvalId: '',
      }),
      visitor: { id: who.id },
      scripted: true,
      mayAdd: true,
      language: 'en',
      fresh: false,
      from: who.landing,
      ref: null,
      country: 'SE',
      now: new Date(),
      ...over,
    },
    // No net: a deadlock is seen.
    1,
  );
const pass = (site: Site, days: number) =>
  cleanVisits(context(site.t), { now: new Date(Date.now() + days * DAY) });

/** The job that counts an outcome and writes at its visit what it led to. */
const count = (site: Site, id: string) =>
  countOutcome({
    ...context(site.t),
    event: {
      id: newId(),
      topic: 'site.outcome.recorded',
      payload: { id },
      createdAt: new Date(),
    },
  });

export const PARTIES = {
  withdrawal: (site, who) => give(site, who, { what: 'none', basis: 'no' }),
  'only statistics': (site, who) => give(site, who, { what: 'stats', basis: 'yes' }),
  'forgotten on request': (site, who) =>
    inChange(site.t, (tx) => forgetVisitorsOf(tx, who.lead.typeId, who.lead.recordId)),
  'a yes given anew': (site, who) => give(site, who, { what: 'all', basis: 'yes' }),
  'an outcome': (site, who) =>
    inChange(site.t, (tx) => recordSiteOutcome(tx, outcomeFor(site, who, 'lead'))),
  /** Of somebody whose visit is still to be made; then its job, as it runs when the event is there. */
  'the first outcome': async (site, who) => {
    const { id } = await inChange(site.t, (tx) =>
      recordSiteOutcome(tx, outcomeFor(site, who, 'lead')),
    );
    await count(site, id);
  },
  'a lead being set': (site, who) =>
    inChange(site.t, (tx) =>
      changeSiteOutcome(tx, who.booking, { lead: { typeId: newId(), recordId: newId() } }),
    ),
  'the count of an outcome': (site, who) => count(site, who.booking),
  'a signup': (site, who) => signup(site, who),
  'a payment': (site, who) =>
    inChange(site.t, (tx) =>
      recordSiteStep(tx, {
        kind: 'payment',
        sourceId: newId(),
        subjectId: who.subject,
        at: new Date().toISOString(),
        amount: { minor: 49_900, currency: 'SEK' },
      }),
    ),
  'a page view': (site, who) => insertBeacon(getTenantDb(site.t.tenantId), [beacon(site, who)]),
  'the fold': (site) => foldBeacons(context(site.t)),
  'the hourly pass': (site) => pass(site, 1),
  'the pass after 91 days': (site) => pass(site, 91),
  'the pass after 401 days': (site) => pass(site, 401),
} as const satisfies Record<string, (site: Site, who: Busy) => Promise<unknown>>;
export type PartyName = keyof typeof PARTIES;

/** Meets the fold alone, and a visitor with nothing but a page view that waits. */
const FIRST: PartyName = 'the first outcome';
/** These take everything back; the third, what was for advertising. */
const BACK: readonly PartyName[] = ['withdrawal', 'forgotten on request'];
/** The writers that meet each other too: whoever takes the locks in another order is seen here. */
const WRITERS: readonly PartyName[] = [
  'an outcome',
  'the count of an outcome',
  'a signup',
  'a payment',
  'the fold',
  'the pass after 91 days',
  'the pass after 401 days',
];

/** The pairs of a run: the first stops, the second comes by. */
export function pairs(): [PartyName, PartyName][] {
  const all = (Object.keys(PARTIES) as PartyName[]).filter((name) => name !== FIRST);
  const back = [...BACK, 'only statistics'] as PartyName[];
  const beside: [PartyName, PartyName][] = [
    ['the fold', FIRST],
    [FIRST, 'the fold'],
  ];
  return [
    ...beside,
    ...all.flatMap((first) =>
      all
        .filter(
          (second) =>
            back.includes(first) ||
            back.includes(second) ||
            (WRITERS.includes(first) && WRITERS.includes(second)),
        )
        .map((second): [PartyName, PartyName] => [first, second]),
    ),
  ];
}

/** What is left of somebody who took everything back, in every column of every table. */
async function nothingLeft(lane: Lane, site: Site, who: Busy, tally: Tally, where: string) {
  const { tenantId } = site.t;
  const aged = where.includes('401');
  tally.saw('searches');
  for (const { at } of await placesOf(lane, tenantId, [who.id, hashOf(who.token), who.click])) {
    if (at === 'site_consents.visitor_id') continue;
    tally.miss(/^site_(outcomes|steps)\./.test(at) ? 'traces' : 'left', `${where}: ${at}`);
  }
  // Who aged out is nobody who could still refuse.
  if (!aged && !(await refusalProven(lane, site, who.id))) {
    tally.miss('lost', `${where}: no proof of the withdrawal`);
  }
  for (const source of who.sources) {
    const row = await outcomeOf(lane, tenantId, source);
    if (row === undefined) tally.miss('lost', `${where}: an outcome is gone`);
    else if (row.visitor_id !== null || row.landing !== null) {
      tally.miss('traces', `${where}: an outcome has a visitor or a landing`);
    }
    // Nobody is there to take anything back 400 days later: an outcome then keeps what it said.
    if (row?.consent !== 'denied' && !aged) {
      tally.miss('traces', `${where}: an outcome says ${row?.consent}`);
    }
  }
  for (const subject of who.subjects) {
    for (const { visitor, visit } of await stepVisitors(lane, tenantId, subject)) {
      // Of somebody who aged out the visit may stay: it is nobody's by then.
      if (visitor !== null || (visit !== null && !aged)) {
        tally.miss('traces', `${where}: a step has a visitor or a visit`);
      }
    }
  }
}

function judge(party: Party, name: string, where: string, tally: Tally): void {
  if (party.error === undefined) return;
  const { code, message } = party.error as { code?: unknown; message?: unknown };
  if (code === '40P01') tally.miss('deadlocks', `${where}: ${name}, behind "${party.last}"`);
  else tally.miss('broken', `${where}: ${name} failed: ${String(code ?? '')} ${String(message)}`);
}

/** One race; false when the first had ended before it came to that statement. */
async function race(
  lane: Lane,
  watcher: SqlRunner,
  tally: Tally,
  [first, second]: readonly [PartyName, PartyName],
  at: number,
): Promise<boolean> {
  const site = lane.sites.a1;
  const bare = first === FIRST || second === FIRST;
  const who = await busy(site, bare);
  lane.known.add(who.id);
  const where = `${first} held behind statement ${at}, and ${second}`;
  const one = new Party(() => PARTIES[first](site, who), at);
  await Promise.race([one.stopped, one.ended]);
  const stopped = !one.over;
  if (stopped) {
    const two = new Party(() => PARTIES[second](site, who), null);
    const how = await endedOrWaits(watcher, two);
    if (how === 'waits') tally.saw('held');
    one.release();
    await Promise.all([one.ended, two.ended]);
    tally.saw('races');
    judge(two, second, where, tally);
  }
  judge(one, first, where, tally);
  if (bare && stopped) {
    // Whoever of the two comes second sees what the first wrote: the visit says what it led to.
    await PARTIES['the fold'](site);
    const led = await outcomesOfVisits(lane, site, who.id);
    if (led.length !== 1 || led[0] !== 'lead') {
      tally.miss('lost', `${where}: the visit led to ${led[0] ?? 'nothing'}`);
    }
  }
  const taken = stopped && (BACK.includes(first) || BACK.includes(second));
  if (!taken) {
    if (stopped && (first === 'only statistics' || second === 'only statistics')) {
      await cutOnly(lane, site, who, tally, where, first, second);
    }
    await give(site, who, { what: 'none', basis: 'no' });
  }
  await nothingLeft(lane, site, who, tally, where);
  return stopped;
}

/** Only advertising was taken back: no mark of a click is anywhere, and no outcome says granted. */
async function cutOnly(
  lane: Lane,
  site: Site,
  who: Busy,
  tally: Tally,
  where: string,
  ...both: PartyName[]
): Promise<void> {
  // A yes to everything that comes later allows it again.
  if (both.includes('a yes given anew')) return;
  for (const { at } of await placesOf(lane, site.t.tenantId, [who.click])) {
    tally.miss('unallowed', `${where}: ${at} has the whole landing address`);
  }
  for (const source of who.sources) {
    const row = await outcomeOf(lane, site.t.tenantId, source);
    if (row?.consent === 'granted' && !where.includes('401')) {
      tally.miss('traces', `${where}: an outcome says granted`);
    }
  }
}

/** Every statement of the first of each pair, one after the other. */
export async function races(
  lane: Lane,
  watcher: SqlRunner,
  tally: Tally,
  next: () => [PartyName, PartyName] | undefined,
): Promise<void> {
  for (let pair = next(); pair !== undefined; pair = next()) {
    for (let at = 1; await race(lane, watcher, tally, pair, at); at += 1);
  }
}
