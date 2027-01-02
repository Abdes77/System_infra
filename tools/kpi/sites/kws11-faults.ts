// KWS11 (./kws11.mjs): the faults that are planted to see whether the measurement notices, each in
// a copy that one child loads (./kws11-plant.ts).
import type { Count } from './kws11-tally.ts';

/** Words that stand once in a file, and what stands there instead. */
export interface Edit {
  file: string;
  from: string;
  to: string;
}
/** What a child measures. */
export type Part = 'visits' | 'orders' | 'races';
export interface Fault {
  key: string;
  what: string;
  /** What has to find it: one of these counts is above 0. */
  found: readonly Count[];
  part: Part;
  /** The orders, or the pairs of a race as `<first> / <second>`; not for visits. */
  only?: readonly string[];
  edits: readonly Edit[];
}

const SITES = 'packages/server/src/sites';
const ANSWERS = `${SITES}/consent/answers.ts`;
const BACK = `${SITES}/consent/back.ts`;
const HERE = `${SITES}/consent/here.ts`;
const LAWS = `${SITES}/consent/laws.ts`;
const ROUTES = `${SITES}/consent/routes.ts`;
const VISITORS = `${SITES}/consent/visitors.ts`;
const OUTCOMES = `${SITES}/outcomes.ts`;
const VISITS_ROUTE = `${SITES}/visits/route.ts`;
const FOLD = `${SITES}/visits/fold.ts`;
const STEPS = `${SITES}/visits/steps.ts`;
const COUNTING = `${SITES}/visits/outcome.ts`;
const BEACONS = 'packages/db/src/site-beacons.ts';
const WORDS = 'packages/site/src/words.ts';
const CLIENT = 'packages/site/src/client/consent.ts';

/** The end of what a ticket is claimed for. */
const DIGEST = '{ticket.digest}`';

export const FAULTS: readonly Fault[] = [
  {
    key: 'readable-cookie',
    what: 'whether somebody said yes is read from the cookie a script can write',
    found: ['unallowed'],
    part: 'orders',
    only: ['moved'],
    edits: [
      {
        file: VISITORS,
        from: "if (basis === 'not_asked' && (await asksHere(request, site)))",
        to: "if (basis === 'not_asked' && !(request.headers.get('cookie') ?? '').includes('.yes') && (await asksHere(request, site)))",
      },
    ],
  },
  {
    key: 'laws-turned-round',
    what: 'only the countries that are listed as asking ask',
    found: ['notAsked'],
    part: 'visits',
    edits: [
      {
        file: LAWS,
        from: 'return country === null || !Object.hasOwn(NOT_ASKED, country);',
        to: 'return country !== null && Object.hasOwn(ASKS, country);',
      },
    ],
  },
  {
    key: 'own-domain',
    what: 'on a domain of the company nobody is asked',
    found: ['notAsked'],
    part: 'visits',
    edits: [
      { file: HERE, from: 'return ownDomain && !(await isDirect(site));', to: 'return false;' },
    ],
  },
  {
    key: 'fold-without-lock',
    what: 'the fold reads the visitors without holding them',
    found: ['lost'],
    part: 'races',
    only: ['the fold / the first outcome'],
    edits: [
      {
        file: FOLD,
        from: 'order by site_visitors.id for share`',
        to: 'order by site_visitors.id`',
      },
    ],
  },
  {
    key: 'beacon-from-the-copy',
    what: 'a page view is written as the reader remembers the visitor',
    found: ['left'],
    part: 'races',
    only: ['withdrawal / a page view'],
    edits: [
      {
        file: BEACONS,
        from: 'select v.tenant_id, r.id, v.site_id, v.id, r.version_id',
        to: 'select $1::uuid, r.id, r.site_id, r.visitor_id, r.version_id',
      },
      {
        file: BEACONS,
        from: 'case when v.marketing then coalesce(r.whole, r.cut) else r.cut end',
        to: 'coalesce(r.whole, r.cut)',
      },
      {
        file: BEACONS,
        from: `    join tenant.site_visitors v
      on v.tenant_id = $1::uuid and v.site_id = r.site_id and v.id = r.visitor_id
   order by v.id
     for share of v
`,
        to: '',
      },
    ],
  },
  {
    key: 'landing-left',
    what: 'an outcome keeps its landing address after the withdrawal',
    found: ['traces'],
    part: 'visits',
    edits: [
      {
        file: OUTCOMES,
        from: "update tenant.site_outcomes o set consent = 'denied', landing = null, visitor_id = null",
        to: "update tenant.site_outcomes o set consent = 'denied', visitor_id = null",
      },
    ],
  },
  {
    key: 'address-with-statistics',
    what: 'the whole address of the page is kept of somebody who allowed statistics alone',
    found: ['unallowed'],
    part: 'orders',
    only: ['moreThanAllowed'],
    edits: [
      {
        file: ANSWERS,
        from: 'return marketing && whole.length',
        to: 'return (marketing || whole !== "") && whole.length',
      },
    ],
  },
  {
    key: 'gone-and-not-told',
    what: 'a browser whose visitor is gone is not told',
    found: ['last'],
    part: 'orders',
    only: ['lateRefusal'],
    edits: [
      {
        file: VISITS_ROUTE,
        from: "if (who.state === 'gone') return gone();",
        to: "if (who.state === 'gone') return taken();",
      },
    ],
  },
  {
    key: 'visitor-in-audit',
    what: 'the audit row and the event of an answer name the visitor',
    found: ['logs'],
    part: 'visits',
    edits: [
      {
        file: ANSWERS,
        from: '({ consentId, what: answer.what, basis })',
        to: '({ consentId, what: answer.what, basis, visitorId: known?.id ?? null })',
      },
    ],
  },
  {
    key: 'visitor-in-command-log',
    what: 'the claim of a ticket names the visitor',
    found: ['logs', 'left'],
    part: 'visits',
    edits: [
      {
        file: ANSWERS,
        from: DIGEST,
        to: "{[ticket.digest, visitor?.id].join(':')}`",
      },
    ],
  },
  {
    key: 'landing-in-event',
    what: 'the event of an answer holds the address of the page',
    found: ['logs'],
    part: 'visits',
    edits: [
      {
        file: ANSWERS,
        from: 'payload: { siteId, ...detailOf(answer) }',
        to: 'payload: { siteId, from: input.from, ...detailOf(answer) }',
      },
    ],
  },
  {
    key: 'token-changed',
    what: 'a second answer gives the browser another token',
    found: ['lost'],
    part: 'visits',
    edits: [
      {
        file: ANSWERS,
        from: 'const token = yes !== null && visitor === null ? visitorToken',
        to: 'const token = yes !== null ? visitorToken',
      },
    ],
  },
  {
    key: 'claim-without-words',
    what: 'a ticket is claimed without the words that came with it',
    found: ['last'],
    part: 'orders',
    only: ['oneForm'],
    edits: [{ file: ANSWERS, from: DIGEST, to: "{'any'}`" }],
  },
  {
    key: 'yes-before-signal',
    what: 'a yes from before the signal goes on',
    found: ['unallowed'],
    part: 'orders',
    only: ['signalled'],
    edits: [
      {
        file: WORDS,
        from: "if (holds && (!signal || a?.basis === 'over')) return 'track';",
        to: "if (holds) return 'track';",
      },
      {
        file: CLIENT,
        from: "return signal && (answer?.basis === 'yes' || answer?.basis === 'unasked');",
        to: 'return answer === null && signal;',
      },
    ],
  },
  {
    key: 'second-cookie',
    what: 'an answer sets one more cookie',
    found: ['cookies'],
    part: 'visits',
    edits: [
      {
        file: ROUTES,
        from: '  set(ANSWER_COOKIE, writeAnswer(answer),',
        to: "  set('__Host-vs_seen', '1', YES_SECONDS, false);\n  set(ANSWER_COOKIE, writeAnswer(answer),",
      },
    ],
  },
  {
    key: 'outcomes-locked-first',
    what: 'a withdrawal takes the outcomes before the visitor',
    found: ['deadlocks'],
    part: 'races',
    only: ['withdrawal / the count of an outcome', 'the count of an outcome / withdrawal'],
    edits: [
      {
        file: ANSWERS,
        from: 'known = await rowOf(tx, siteId, whom, true);',
        to: 'known = await rowOf(tx, siteId, whom, false);',
      },
      {
        file: BACK,
        from: '  const [visitor] = await tx.query<{ landing: string | null }>(',
        to: '  await outcomeLeadsOf(tx, { siteId, visitorId });\n  const [visitor] = await tx.query<{ landing: string | null }>(',
      },
    ],
  },
  {
    key: 'count-locks-outcome-first',
    what: 'the job that counts an outcome takes the outcome before the visitor',
    found: ['deadlocks'],
    part: 'races',
    only: ['withdrawal / the count of an outcome', 'the count of an outcome / withdrawal'],
    edits: [
      {
        file: COUNTING,
        from: '  if (visitor_id !== null) {\n',
        to: '  if (visitor_id !== null) {\n    await tx.query(OUTCOME + " for update", [tx.tenantId, id]);\n',
      },
    ],
  },
  {
    key: 'signal-unheard',
    what: 'the server goes on with a yes although the browser signals a refusal',
    found: ['unallowed'],
    part: 'orders',
    only: ['heardByServer'],
    edits: [
      {
        file: VISITORS,
        from: "  if (refusesBySignal(request) && basis !== 'yes_over_signal') return { state: 'none' };\n",
        to: '',
      },
    ],
  },
  {
    key: 'signal-leaves-cookie',
    what: 'a refusal by signal leaves the cookie of the visitor in the browser',
    found: ['last'],
    part: 'orders',
    only: ['signalled'],
    edits: [
      {
        file: ROUTES,
        from: "return withCookies(json({ do: holds ? 'track' : 'quiet' }), answer, token);",
        // The first of the two cookies is the answer.
        to: "{ const to = withCookies(json({ do: holds ? 'track' : 'quiet' }), answer, token); if (signal && answer.what === 'none') to.headers.set('Set-Cookie', to.headers.getSetCookie()[0] ?? ''); return to; }",
      },
    ],
  },
  {
    key: 'signal-turns-refusal',
    what: 'the field "signal" turns a refusal into a yes',
    found: ['last', 'unallowed'],
    part: 'orders',
    only: ['refusalWithSignal'],
    edits: [
      {
        file: ROUTES,
        from: "    const basis = basisOf(wish, refusesBySignal(request), only(body, 'signal') === '1');",
        to: "    if (only(body, 'signal') === '1' && wish === 'none') wish = 'all';\n    const basis = basisOf(wish, refusesBySignal(request), only(body, 'signal') === '1');",
      },
    ],
  },
  {
    key: 'asked-a-day-early',
    what: 'who refused is asked again a day too early',
    found: ['early'],
    part: 'orders',
    only: ['calendar'],
    edits: [{ file: WORDS, from: 'const REFUSAL_DAYS = 183;', to: 'const REFUSAL_DAYS = 182;' }],
  },
  {
    key: 'ticket-at-once',
    what: 'the script fetches a ticket when it shows the question',
    found: ['before'],
    part: 'visits',
    edits: [
      {
        file: CLIENT,
        from: '    section.hidden = false;\n',
        to: '    section.hidden = false;\n    clientOf(doorNow()).touch();\n',
      },
    ],
  },
  {
    key: 'tells-before-where',
    what: 'who was not asked is told of before "where" answered',
    found: ['unallowed'],
    part: 'orders',
    only: ['moved'],
    edits: [
      {
        file: CLIENT,
        from: "if (now !== 'track' || (answer?.basis === 'unasked' && here !== 'track')) return null;",
        to: "if (now !== 'track') return null;",
      },
    ],
  },
  {
    key: 'step-keeps-visitor',
    what: 'the steps after the site are left out of a withdrawal',
    found: ['traces'],
    part: 'races',
    only: ['withdrawal / a payment'],
    edits: [{ file: STEPS, from: '  if (!all) return;\n', to: '  if (all || !all) return;\n' }],
  },
  {
    key: 'page-views-left',
    what: 'a withdrawal leaves the page views that wait',
    found: ['left'],
    part: 'visits',
    edits: [
      {
        file: BACK,
        from: '    await tx.query(`delete from tenant.site_beacons where ',
        to: '    if (!all) await tx.query(`delete from tenant.site_beacons where ',
      },
    ],
  },
  {
    key: 'outcome-believes-caller',
    what: 'an outcome is written with what its caller knew of the visitor',
    found: ['traces'],
    part: 'races',
    only: ['withdrawal / an outcome'],
    edits: [
      {
        file: OUTCOMES,
        from: 'const trace: VisitorTrace = await visitorNow(tx, siteId, {',
        to: 'const trace: VisitorTrace = (<T,>(given: T): T => (void visitorNow, given))({',
      },
    ],
  },
  {
    key: 'late-yes-makes-visitor',
    what: 'a yes that comes after the withdrawal makes a new visitor',
    found: ['left'],
    part: 'orders',
    only: ['late'],
    edits: [
      {
        file: ROUTES,
        from: '    if (visitor === null && !refusal && tokenOf(request) !== null) {',
        to: '    if (visitor === null && !refusal && tokenOf(request) === "") {',
      },
    ],
  },
];
