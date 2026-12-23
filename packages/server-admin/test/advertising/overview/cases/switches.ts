// Track TADO: what each switch does and refuses, worked out by hand from Q41.1920, Q41.1921 and
// Q41.1923 to Q41.1925 before TADO changed the functions. No expected value is computed here.
//
// How to read a case:
// - `input` has the words of the functions (`seal` and `unseal` are two commands; the procedure
//   says `on`). A command has no seen value: no person saw a page, it reads the present one.
// - Times are PostgreSQL's text in UTC, with microseconds. `NOW` is the time the row was written,
//   `STAFF` the id of who called. `columns` are the values that changed, `updated_at` with them.
// - `tenants` stands in the answer where the procedure's answer has it; how many tenants were woken
//   is in `audit.woken` for every command.
// - A route in `routes` is one account: two accounts at a platform are two routes.
// - `VALIDATION` has the refused member of the input as its reason.
import type { PlatformRow, SwitchCase } from './types.ts';

type Tenant = SwitchCase['before']['tenants'][number];
type Expect = SwitchCase['expect'];
type Column = Expect['columns'][number];

const tenant = (name: string, over: Partial<Tenant> = {}): Tenant => ({
  tenant: name,
  active: true,
  routes: [{ platform: 'google', kind: 'live' }],
  worstUsdCents: null,
  connectedBudgetUsdCents: null,
  ...over,
});

const SMALL = tenant('small', { worstUsdCents: 10_000 });
const LARGE = tenant('large', { worstUsdCents: 900_000 });
const META = tenant('meta', {
  routes: [{ platform: 'meta', kind: 'live' }],
  worstUsdCents: 300_000,
});
/**
 * Most money first: at Google `large`, `small`; on any platform `large`, `meta`, `small`. They
 * stand here in another order, so that the order of the rows does not pass for the rank.
 */
const TENANTS = [SMALL, META, LARGE];

const SEEN = '2026-06-17 08:00:00.123456+00';
/** One microsecond before `SEEN`: the same time in milliseconds. */
const OLDER = '2026-06-17 08:00:00.123455+00';
/** `SEEN` as a page shows it that lost the microseconds. */
const CUT = '2026-06-17 08:00:00.123+00';
const LATER = '2026-06-17 11:30:00.5+00';
const REASON = 'Ads of the wrong account';
const EARLIER_REASON = 'The first reason';
const EARLIER_STAFF = '0190f200-0000-7000-8000-00000000c601';

const stopped = (platform: string, at = SEEN): PlatformRow => ({
  platform,
  stopped_at: at,
  stopped_by: EARLIER_STAFF,
  reason: EARLIER_REASON,
  updated_at: at,
});

/** `columns` of one row, with the `updated_at` every write sets. */
const wrote = (platform: string, values: Record<string, Column['value']>): Column[] => [
  ...Object.entries(values).map(([column, value]) => ({ platform, column, value })),
  { platform, column: 'updated_at', value: 'NOW' },
];
const STOP = { stopped_at: 'NOW', stopped_by: 'STAFF', reason: REASON };
const NO_STOP = { stopped_at: null, stopped_by: null, reason: null };
const NO_BREAKER = { breaker_until: null, breaker_reason: null };

const refused = (code: 'CONFLICT' | 'VALIDATION', reason: string, count?: number): Expect => ({
  answer: null,
  refusal: count === undefined ? { code, reason } : { code, reason, count },
  columns: [],
  wakes: [],
  audit: null,
});
/** Killed before the commit: no stop, no wake, no audit row. */
const NOTHING: Expect = { answer: null, refusal: null, columns: [], wakes: [], audit: null };

const STOPS: SwitchCase[] = [
  // One row, and the tenants with a live route there, most money first; `meta` is elsewhere.
  {
    name: 'stop google by command',
    via: 'command',
    command: 'stop',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 2 },
      refusal: null,
      columns: wrote('google', STOP),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  // The same function: nothing differs.
  {
    name: 'stop google by procedure',
    via: 'procedure',
    command: 'stop',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 2 },
      refusal: null,
      columns: wrote('google', STOP),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  // `all` is one row of its own; a live route on any platform wakes.
  {
    name: 'stop all by command',
    via: 'command',
    command: 'stop',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'all', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 3 },
      refusal: null,
      columns: wrote('all', STOP),
      wakes: ['large', 'meta', 'small'],
      audit: { target: 'all', reason: REASON, woken: 3 },
    },
  },
  {
    name: 'stop all by procedure',
    via: 'procedure',
    command: 'stop',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'all', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 3 },
      refusal: null,
      columns: wrote('all', STOP),
      wakes: ['large', 'meta', 'small'],
      audit: { target: 'all', reason: REASON, woken: 3 },
    },
  },
  // Already stopped: the first time, person and reason stay, `updated_at` too; it wakes again and
  // the second call has its own audit row.
  {
    name: 'stop google by command, twice',
    via: 'command',
    command: 'stop',
    before: { platforms: [stopped('google')], tenants: TENANTS },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 2 },
      refusal: null,
      columns: [],
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  {
    name: 'stop google by procedure, twice',
    via: 'procedure',
    command: 'stop',
    before: { platforms: [stopped('google')], tenants: TENANTS },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 2 },
      refusal: null,
      columns: [],
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  {
    name: 'stop all by procedure, twice',
    via: 'procedure',
    command: 'stop',
    before: { platforms: [stopped('all')], tenants: TENANTS },
    input: { platform: 'all', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 3 },
      refusal: null,
      columns: [],
      wakes: ['large', 'meta', 'small'],
      audit: { target: 'all', reason: REASON, woken: 3 },
    },
  },
  {
    name: 'stop all by command, twice',
    via: 'command',
    command: 'stop',
    before: { platforms: [stopped('all')], tenants: TENANTS },
    input: { platform: 'all', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 3 },
      refusal: null,
      columns: [],
      wakes: ['large', 'meta', 'small'],
      audit: { target: 'all', reason: REASON, woken: 3 },
    },
  },
  // A stop of all is another row: Google gets its own, which outlives the end of the other.
  {
    name: 'stop google while all is stopped',
    via: 'procedure',
    command: 'stop',
    before: { platforms: [stopped('all')], tenants: TENANTS },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 2 },
      refusal: null,
      columns: wrote('google', STOP),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  {
    name: 'stop all while google is stopped',
    via: 'procedure',
    command: 'stop',
    before: { platforms: [stopped('google')], tenants: TENANTS },
    input: { platform: 'all', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 3 },
      refusal: null,
      columns: wrote('all', STOP),
      wakes: ['large', 'meta', 'small'],
      audit: { target: 'all', reason: REASON, woken: 3 },
    },
  },
  // Rank: neither number known first (nobody can say it is small); then the higher of exposure and
  // the budget of a connected account: 900,000; 700,000 (its exposure is only 20,000); 500,000 (no
  // exposure row); 480,000 (450,000 beside it is not added); 10,000; a known 0 last, because 0 is
  // not "not known".
  {
    name: 'whom a stop of google wakes, and in which order',
    via: 'procedure',
    command: 'stop',
    before: {
      platforms: [],
      tenants: [
        tenant('nothing at stake', { worstUsdCents: 0 }),
        SMALL,
        tenant('connected only', { connectedBudgetUsdCents: 500_000 }),
        tenant('both', { worstUsdCents: 20_000, connectedBudgetUsdCents: 700_000 }),
        tenant('both alike', { worstUsdCents: 450_000, connectedBudgetUsdCents: 480_000 }),
        LARGE,
        tenant('not known'),
      ],
    },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 7 },
      refusal: null,
      columns: wrote('google', STOP),
      wakes: [
        'not known',
        'large',
        'both',
        'connected only',
        'both alike',
        'small',
        'nothing at stake',
      ],
      audit: { target: 'google', reason: REASON, woken: 7 },
    },
  },
  // Not woken: a closed tenant (no job of it runs), one whose only account there is released or
  // closed by force (no live route), one that is only on another platform, one without a route.
  {
    name: 'whom a stop of google does not wake',
    via: 'command',
    command: 'stop',
    before: {
      platforms: [],
      tenants: [
        tenant('closed', { active: false, worstUsdCents: 9_000_000 }),
        tenant('released', {
          routes: [{ platform: 'google', kind: 'released' }],
          worstUsdCents: 8_000_000,
        }),
        tenant('kept closed', {
          routes: [{ platform: 'google', kind: 'kept_closed' }],
          worstUsdCents: 7_000_000,
        }),
        META,
        tenant('no route', { routes: [], worstUsdCents: 6_000_000 }),
        SMALL,
      ],
    },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 1 },
      refusal: null,
      columns: wrote('google', STOP),
      wakes: ['small'],
      audit: { target: 'google', reason: REASON, woken: 1 },
    },
  },
  // For all: one live route anywhere is enough, however many others are released, and a tenant with
  // several live routes is woken once.
  {
    name: 'whom a stop of all wakes',
    via: 'procedure',
    command: 'stop',
    before: {
      platforms: [],
      tenants: [
        tenant('two platforms', {
          routes: [
            { platform: 'google', kind: 'live' },
            { platform: 'meta', kind: 'live' },
            { platform: 'meta', kind: 'live' },
          ],
          worstUsdCents: 40_000,
        }),
        tenant('one left', {
          routes: [
            { platform: 'google', kind: 'released' },
            { platform: 'meta', kind: 'kept_closed' },
            { platform: 'linkedin', kind: 'live' },
          ],
          worstUsdCents: 50_000,
        }),
        tenant('closed', { active: false, worstUsdCents: 9_000_000 }),
        tenant('none left', {
          routes: [
            { platform: 'google', kind: 'released' },
            { platform: 'meta', kind: 'kept_closed' },
          ],
          worstUsdCents: 8_000_000,
        }),
      ],
    },
    input: { platform: 'all', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 2 },
      refusal: null,
      columns: wrote('all', STOP),
      wakes: ['one left', 'two platforms'],
      audit: { target: 'all', reason: REASON, woken: 2 },
    },
  },
  // Nobody to wake is no reason not to stop: the next campaign must meet the stop.
  {
    name: 'stop a platform nobody uses',
    via: 'procedure',
    command: 'stop',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'tiktok', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 0 },
      refusal: null,
      columns: wrote('tiktok', STOP),
      wakes: [],
      audit: { target: 'tiktok', reason: REASON, woken: 0 },
    },
  },
  // The connection ended before the commit: a stop without wakes, or wakes without it, cannot exist.
  {
    name: 'stop all, killed before the commit',
    via: 'procedure',
    command: 'stop',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'all', reason: REASON },
    killed: 'before_commit',
    expect: NOTHING,
  },
  // Killed after it: nobody got the answer, everything stands. The retry is "twice".
  {
    name: 'stop all, killed after the commit',
    via: 'procedure',
    command: 'stop',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'all', reason: REASON },
    killed: 'after_commit',
    expect: {
      answer: null,
      refusal: null,
      columns: wrote('all', STOP),
      wakes: ['large', 'meta', 'small'],
      audit: { target: 'all', reason: REASON, woken: 3 },
    },
  },
  // The command keeps the six of TADS; the row `amazon` exists.
  {
    name: 'stop amazon by command',
    via: 'command',
    command: 'stop',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'amazon', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 0 },
      refusal: null,
      columns: wrote('amazon', STOP),
      wakes: [],
      audit: { target: 'amazon', reason: REASON, woken: 0 },
    },
  },
  // The contract takes the five and `all`.
  {
    name: 'stop amazon by procedure',
    via: 'procedure',
    command: 'stop',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'amazon', reason: REASON },
    killed: null,
    expect: refused('VALIDATION', 'platform'),
  },
  // The contracts want 3 to 500 characters.
  {
    name: 'stop with a reason of 2 characters by procedure',
    via: 'procedure',
    command: 'stop',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'google', reason: 'no' },
    killed: null,
    expect: refused('VALIDATION', 'reason'),
  },
  {
    name: 'stop with a reason of 3 characters by procedure',
    via: 'procedure',
    command: 'stop',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'google', reason: 'bug' },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 2 },
      refusal: null,
      columns: wrote('google', { stopped_at: 'NOW', stopped_by: 'STAFF', reason: 'bug' }),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: 'bug', woken: 2 },
    },
  },
  {
    name: 'stop with a reason of 501 characters by procedure',
    via: 'procedure',
    command: 'stop',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'google', reason: 'a'.repeat(501) },
    killed: null,
    expect: refused('VALIDATION', 'reason'),
  },
];

const STARTS: SwitchCase[] = [
  // The three of the stop are cleared; every tenant with a live route is woken, so that it goes on.
  {
    name: 'start google by command',
    via: 'command',
    command: 'start',
    before: { platforms: [stopped('google')], tenants: TENANTS },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 2 },
      refusal: null,
      columns: wrote('google', NO_STOP),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  {
    name: 'start google by procedure',
    via: 'procedure',
    command: 'start',
    before: { platforms: [stopped('google')], tenants: TENANTS },
    input: { platform: 'google', stoppedAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 2 },
      refusal: null,
      columns: wrote('google', NO_STOP),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  {
    name: 'start all by command',
    via: 'command',
    command: 'start',
    before: { platforms: [stopped('all')], tenants: TENANTS },
    input: { platform: 'all', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 3 },
      refusal: null,
      columns: wrote('all', NO_STOP),
      wakes: ['large', 'meta', 'small'],
      audit: { target: 'all', reason: REASON, woken: 3 },
    },
  },
  // It ends this one stop: Google's own stays.
  {
    name: 'start all by procedure while google has its own stop',
    via: 'procedure',
    command: 'start',
    before: { platforms: [stopped('all'), stopped('google', LATER)], tenants: TENANTS },
    input: { platform: 'all', stoppedAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 3 },
      refusal: null,
      columns: wrote('all', NO_STOP),
      wakes: ['large', 'meta', 'small'],
      audit: { target: 'all', reason: REASON, woken: 3 },
    },
  },
  // Google's is ended; the stop of all, the seal and the breaker stay, and so does a smaller switch.
  {
    name: 'start google while all is stopped, google sealed and its breaker open',
    via: 'procedure',
    command: 'start',
    before: {
      platforms: [
        stopped('all', LATER),
        {
          ...stopped('google'),
          sealed_at: OLDER,
          breaker_until: 'infinity',
          breaker_reason: 'wrong_account',
          leads_off_at: OLDER,
        },
      ],
      tenants: TENANTS,
    },
    input: { platform: 'google', stoppedAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 2 },
      refusal: null,
      columns: wrote('google', NO_STOP),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  // Nothing stands any more: nothing to end, nothing to go on with, so nobody is woken.
  {
    name: 'start google by command, twice',
    via: 'command',
    command: 'start',
    before: { platforms: [{ platform: 'google', updated_at: LATER }], tenants: TENANTS },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 0 },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  // The retry of a start whose answer was lost: what it wanted is so, hence no refusal.
  {
    name: 'start google by procedure, twice',
    via: 'procedure',
    command: 'start',
    before: { platforms: [{ platform: 'google', updated_at: LATER }], tenants: TENANTS },
    input: { platform: 'google', stoppedAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 0 },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  // Google's own stop is no stop of all: nothing of `all` is left to end.
  {
    name: 'start all by command, twice',
    via: 'command',
    command: 'start',
    before: {
      platforms: [{ platform: 'all', updated_at: LATER }, stopped('google')],
      tenants: TENANTS,
    },
    input: { platform: 'all', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 0 },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'all', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'start all by procedure, twice',
    via: 'procedure',
    command: 'start',
    before: {
      platforms: [{ platform: 'all', updated_at: LATER }, stopped('google')],
      tenants: TENANTS,
    },
    input: { platform: 'all', stoppedAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 0 },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'all', reason: REASON, woken: 0 },
    },
  },
  // Another stop came since the page was read: it stays.
  {
    name: 'start google with the time of an older stop',
    via: 'procedure',
    command: 'start',
    before: { platforms: [stopped('google', LATER)], tenants: TENANTS },
    input: { platform: 'google', stoppedAt: SEEN, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  // One microsecond apart is another stop.
  {
    name: 'start google with a time one microsecond older',
    via: 'procedure',
    command: 'start',
    before: { platforms: [stopped('google')], tenants: TENANTS },
    input: { platform: 'google', stoppedAt: OLDER, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  // A time that went through milliseconds is not the time the person saw.
  {
    name: 'start google with a time cut to milliseconds',
    via: 'procedure',
    command: 'start',
    before: { platforms: [stopped('google')], tenants: TENANTS },
    input: { platform: 'google', stoppedAt: CUT, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  // The page showed the stop of all; Google's has another time.
  {
    name: 'start all with the time of the stop of google',
    via: 'procedure',
    command: 'start',
    before: { platforms: [stopped('all', LATER), stopped('google')], tenants: TENANTS },
    input: { platform: 'all', stoppedAt: SEEN, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  {
    name: 'start google, killed before the commit',
    via: 'procedure',
    command: 'start',
    before: { platforms: [stopped('google')], tenants: TENANTS },
    input: { platform: 'google', stoppedAt: SEEN, reason: REASON },
    killed: 'before_commit',
    expect: NOTHING,
  },
  {
    name: 'start google, killed after the commit',
    via: 'procedure',
    command: 'start',
    before: { platforms: [stopped('google')], tenants: TENANTS },
    input: { platform: 'google', stoppedAt: SEEN, reason: REASON },
    killed: 'after_commit',
    expect: {
      answer: null,
      refusal: null,
      columns: wrote('google', NO_STOP),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  {
    name: 'start amazon by procedure',
    via: 'procedure',
    command: 'start',
    before: { platforms: [stopped('amazon')], tenants: TENANTS },
    input: { platform: 'amazon', stoppedAt: SEEN, reason: REASON },
    killed: null,
    expect: refused('VALIDATION', 'platform'),
  },
];

const NOBODY_LIVE = [
  tenant('released', { routes: [{ platform: 'google', kind: 'released' }] }),
  tenant('kept closed', { routes: [{ platform: 'google', kind: 'kept_closed' }] }),
];
/** Nothing live at Google; `meta` has a live route elsewhere. */
const NOT_LIVE = [...NOBODY_LIVE, META];

const SEALS: SwitchCase[] = [
  // No live route at Google, so no second word is needed. A seal wakes nobody: nothing may be sent.
  {
    name: 'seal google by command, nothing live there',
    via: 'command',
    command: 'seal',
    before: { platforms: [], tenants: NOT_LIVE },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 0 },
      refusal: null,
      columns: wrote('google', { sealed_at: 'NOW' }),
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'seal google by procedure, nothing live there',
    via: 'procedure',
    command: 'seal',
    before: { platforms: [], tenants: NOT_LIVE },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 0 },
      refusal: null,
      columns: wrote('google', { sealed_at: 'NOW' }),
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'seal all by procedure, nothing live anywhere',
    via: 'procedure',
    command: 'seal',
    before: { platforms: [], tenants: NOBODY_LIVE },
    input: { platform: 'all', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 0 },
      refusal: null,
      columns: wrote('all', { sealed_at: 'NOW' }),
      wakes: [],
      audit: { target: 'all', reason: REASON, woken: 0 },
    },
  },
  // `small` and `large` have a live account there; a sealed platform cannot be paused.
  {
    name: 'seal google by command with live routes',
    via: 'command',
    command: 'seal',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'still_running', 2),
  },
  // The number is that of routes, not of tenants: two of one tenant and one of a closed tenant,
  // whose campaigns nobody can pause after the seal either. Released and kept closed do not count.
  {
    name: 'seal google by procedure with live routes',
    via: 'procedure',
    command: 'seal',
    before: {
      platforms: [],
      tenants: [
        ...NOT_LIVE,
        tenant('two accounts', {
          routes: [
            { platform: 'google', kind: 'live' },
            { platform: 'google', kind: 'live' },
          ],
        }),
        tenant('closed', { active: false }),
      ],
    },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'still_running', 3),
  },
  // For all, live routes of every platform.
  {
    name: 'seal all by procedure with live routes',
    via: 'procedure',
    command: 'seal',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'all', reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'still_running', 3),
  },
  // Said, but no: the same as not said.
  {
    name: 'seal google with live routes and whileRunning false',
    via: 'procedure',
    command: 'seal',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'google', whileRunning: false, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'still_running', 2),
  },
  // A stop that stands does not replace the second word: its pauses may not be out yet.
  {
    name: 'seal google with live routes while it is stopped',
    via: 'procedure',
    command: 'seal',
    before: { platforms: [stopped('google')], tenants: TENANTS },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'still_running', 2),
  },
  {
    name: 'seal google by command while running',
    via: 'command',
    command: 'seal',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'google', whileRunning: true, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 0 },
      refusal: null,
      columns: wrote('google', { sealed_at: 'NOW' }),
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'seal all by command while running',
    via: 'command',
    command: 'seal',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'all', whileRunning: true, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 0 },
      refusal: null,
      columns: wrote('all', { sealed_at: 'NOW' }),
      wakes: [],
      audit: { target: 'all', reason: REASON, woken: 0 },
    },
  },
  // The stop beside it keeps its three columns.
  {
    name: 'seal google by procedure while running and stopped',
    via: 'procedure',
    command: 'seal',
    before: { platforms: [stopped('google')], tenants: TENANTS },
    input: { platform: 'google', whileRunning: true, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 0 },
      refusal: null,
      columns: wrote('google', { sealed_at: 'NOW' }),
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  // Already sealed: the first time stays, because `unseal` names it.
  {
    name: 'seal google by command, twice',
    via: 'command',
    command: 'seal',
    before: {
      platforms: [{ platform: 'google', sealed_at: SEEN, updated_at: SEEN }],
      tenants: NOT_LIVE,
    },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 0 },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'seal google by procedure while running, twice',
    via: 'procedure',
    command: 'seal',
    before: {
      platforms: [{ platform: 'google', sealed_at: SEEN, updated_at: SEEN }],
      tenants: TENANTS,
    },
    input: { platform: 'google', whileRunning: true, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 0 },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'seal all by command while running, twice',
    via: 'command',
    command: 'seal',
    before: {
      platforms: [{ platform: 'all', sealed_at: SEEN, updated_at: SEEN }],
      tenants: TENANTS,
    },
    input: { platform: 'all', whileRunning: true, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 0 },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'all', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'seal all by procedure while running, twice',
    via: 'procedure',
    command: 'seal',
    before: {
      platforms: [{ platform: 'all', sealed_at: SEEN, updated_at: SEEN }],
      tenants: TENANTS,
    },
    input: { platform: 'all', whileRunning: true, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 0 },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'all', reason: REASON, woken: 0 },
    },
  },
  // The retry of a seal over nothing live, and an account came since: what it wanted is so, hence no
  // `still_running`.
  {
    name: 'seal google by procedure with live routes, twice, whileRunning not said',
    via: 'procedure',
    command: 'seal',
    before: {
      platforms: [{ platform: 'google', sealed_at: SEEN, updated_at: SEEN }],
      tenants: TENANTS,
    },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 0 },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'seal google, killed before the commit',
    via: 'procedure',
    command: 'seal',
    before: { platforms: [], tenants: NOT_LIVE },
    input: { platform: 'google', reason: REASON },
    killed: 'before_commit',
    expect: NOTHING,
  },
  {
    name: 'seal google, killed after the commit',
    via: 'procedure',
    command: 'seal',
    before: { platforms: [], tenants: NOT_LIVE },
    input: { platform: 'google', reason: REASON },
    killed: 'after_commit',
    expect: {
      answer: null,
      refusal: null,
      columns: wrote('google', { sealed_at: 'NOW' }),
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'seal amazon by procedure',
    via: 'procedure',
    command: 'seal',
    before: { platforms: [], tenants: TENANTS },
    input: { platform: 'amazon', reason: REASON },
    killed: null,
    expect: refused('VALIDATION', 'platform'),
  },
];

const SEALED: PlatformRow = { platform: 'google', sealed_at: SEEN, updated_at: SEEN };
const ALL_SEALED: PlatformRow = { platform: 'all', sealed_at: SEEN, updated_at: SEEN };

const UNSEALS: SwitchCase[] = [
  // What could not be sent may go out again: the tenants there are woken.
  {
    name: 'unseal google by command',
    via: 'command',
    command: 'unseal',
    before: { platforms: [SEALED], tenants: TENANTS },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 2 },
      refusal: null,
      columns: wrote('google', { sealed_at: null }),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  // A stop that stands stays; its pauses are what goes out first.
  {
    name: 'unseal google by procedure while it is stopped',
    via: 'procedure',
    command: 'unseal',
    before: { platforms: [{ ...stopped('google', OLDER), sealed_at: SEEN }], tenants: TENANTS },
    input: { platform: 'google', sealedAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 2 },
      refusal: null,
      columns: wrote('google', { sealed_at: null }),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  // Google's own seal stays.
  {
    name: 'unseal all by procedure while google has its own seal',
    via: 'procedure',
    command: 'unseal',
    before: { platforms: [ALL_SEALED, SEALED], tenants: TENANTS },
    input: { platform: 'all', sealedAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 3 },
      refusal: null,
      columns: wrote('all', { sealed_at: null }),
      wakes: ['large', 'meta', 'small'],
      audit: { target: 'all', reason: REASON, woken: 3 },
    },
  },
  {
    name: 'unseal google by command, twice',
    via: 'command',
    command: 'unseal',
    before: { platforms: [{ platform: 'google', updated_at: LATER }], tenants: TENANTS },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 0 },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'unseal google by procedure, twice',
    via: 'procedure',
    command: 'unseal',
    before: { platforms: [{ platform: 'google', updated_at: LATER }], tenants: TENANTS },
    input: { platform: 'google', sealedAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 0 },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'unseal all by command',
    via: 'command',
    command: 'unseal',
    before: { platforms: [ALL_SEALED], tenants: TENANTS },
    input: { platform: 'all', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true, tenants: 3 },
      refusal: null,
      columns: wrote('all', { sealed_at: null }),
      wakes: ['large', 'meta', 'small'],
      audit: { target: 'all', reason: REASON, woken: 3 },
    },
  },
  {
    name: 'unseal all by command, twice',
    via: 'command',
    command: 'unseal',
    before: { platforms: [{ platform: 'all', updated_at: LATER }, SEALED], tenants: TENANTS },
    input: { platform: 'all', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 0 },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'all', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'unseal all by procedure, twice',
    via: 'procedure',
    command: 'unseal',
    before: { platforms: [{ platform: 'all', updated_at: LATER }, SEALED], tenants: TENANTS },
    input: { platform: 'all', sealedAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false, tenants: 0 },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'all', reason: REASON, woken: 0 },
    },
  },
  // Sealed again since, one microsecond apart in the text.
  {
    name: 'unseal google with the time of an older seal',
    via: 'procedure',
    command: 'unseal',
    before: { platforms: [SEALED], tenants: TENANTS },
    input: { platform: 'google', sealedAt: OLDER, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  {
    name: 'unseal google, killed before the commit',
    via: 'procedure',
    command: 'unseal',
    before: { platforms: [SEALED], tenants: TENANTS },
    input: { platform: 'google', sealedAt: SEEN, reason: REASON },
    killed: 'before_commit',
    expect: NOTHING,
  },
  {
    name: 'unseal google, killed after the commit',
    via: 'procedure',
    command: 'unseal',
    before: { platforms: [SEALED], tenants: TENANTS },
    input: { platform: 'google', sealedAt: SEEN, reason: REASON },
    killed: 'after_commit',
    expect: {
      answer: null,
      refusal: null,
      columns: wrote('google', { sealed_at: null }),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  {
    name: 'unseal amazon by procedure',
    via: 'procedure',
    command: 'unseal',
    before: {
      platforms: [{ platform: 'amazon', sealed_at: SEEN, updated_at: SEEN }],
      tenants: TENANTS,
    },
    input: { platform: 'amazon', sealedAt: SEEN, reason: REASON },
    killed: null,
    expect: refused('VALIDATION', 'platform'),
  },
];

/** Open until a time. */
const TIMED: PlatformRow = {
  platform: 'google',
  breaker_until: LATER,
  breaker_reason: 'failures',
  updated_at: SEEN,
};
/** Open until staff close it: the page shows `breakerUntil` null, and `seenAt`. */
const FOR_EVER: PlatformRow = {
  platform: 'google',
  breaker_until: 'infinity',
  breaker_reason: 'wrong_account',
  updated_at: SEEN,
};

const BREAKERS: SwitchCase[] = [
  // Both columns go, and the tenants there go on.
  {
    name: 'close the breaker of google by command',
    via: 'command',
    command: 'close-breaker',
    before: { platforms: [TIMED], tenants: TENANTS },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true },
      refusal: null,
      columns: wrote('google', NO_BREAKER),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  {
    name: 'close the breaker of google by procedure',
    via: 'procedure',
    command: 'close-breaker',
    before: { platforms: [TIMED], tenants: TENANTS },
    input: { platform: 'google', breakerUntil: LATER, seenAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true },
      refusal: null,
      columns: wrote('google', NO_BREAKER),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  {
    name: 'close a breaker that is open for ever by command',
    via: 'command',
    command: 'close-breaker',
    before: { platforms: [FOR_EVER], tenants: TENANTS },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true },
      refusal: null,
      columns: wrote('google', NO_BREAKER),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  // `infinity` in the row is null on the page; the row was not written since.
  {
    name: 'close a breaker that is open for ever by procedure',
    via: 'procedure',
    command: 'close-breaker',
    before: { platforms: [FOR_EVER], tenants: TENANTS },
    input: { platform: 'google', breakerUntil: null, seenAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true },
      refusal: null,
      columns: wrote('google', NO_BREAKER),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  // The row `all` has a breaker of its own; Google's stays open.
  {
    name: 'close the breaker of all by procedure while that of google is open',
    via: 'procedure',
    command: 'close-breaker',
    before: { platforms: [{ ...FOR_EVER, platform: 'all' }, TIMED], tenants: TENANTS },
    input: { platform: 'all', breakerUntil: null, seenAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true },
      refusal: null,
      columns: wrote('all', NO_BREAKER),
      wakes: ['large', 'meta', 'small'],
      audit: { target: 'all', reason: REASON, woken: 3 },
    },
  },
  // Tripped again since: the same null on the page, another time of writing.
  {
    name: 'close a breaker for ever that was tripped again since',
    via: 'procedure',
    command: 'close-breaker',
    before: { platforms: [FOR_EVER], tenants: TENANTS },
    input: { platform: 'google', breakerUntil: null, seenAt: OLDER, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  {
    name: 'close a breaker with an older end',
    via: 'procedure',
    command: 'close-breaker',
    before: { platforms: [TIMED], tenants: TENANTS },
    input: {
      platform: 'google',
      breakerUntil: '2026-06-17 11:30:00.499999+00',
      seenAt: SEEN,
      reason: REASON,
    },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  // It opened until a time, and since then for ever: the heavier one must not go unseen.
  {
    name: 'close a timed breaker that is open for ever by now',
    via: 'procedure',
    command: 'close-breaker',
    before: { platforms: [FOR_EVER], tenants: TENANTS },
    input: { platform: 'google', breakerUntil: LATER, seenAt: SEEN, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  {
    name: 'close a breaker for ever that is a timed one by now',
    via: 'procedure',
    command: 'close-breaker',
    before: { platforms: [TIMED], tenants: TENANTS },
    input: { platform: 'google', breakerUntil: null, seenAt: SEEN, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  // A breaker with an end is named by it alone; the row was written since for something else, here
  // a stop, which stays.
  {
    name: 'close a timed breaker whose row was written since',
    via: 'procedure',
    command: 'close-breaker',
    before: {
      platforms: [{ ...stopped('google', SEEN), breaker_until: LATER, breaker_reason: 'failures' }],
      tenants: TENANTS,
    },
    input: { platform: 'google', breakerUntil: LATER, seenAt: OLDER, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true },
      refusal: null,
      columns: wrote('google', NO_BREAKER),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  {
    name: 'close the breaker of google by command, twice',
    via: 'command',
    command: 'close-breaker',
    before: { platforms: [{ platform: 'google', updated_at: LATER }], tenants: TENANTS },
    input: { platform: 'google', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'close the breaker of google by procedure, twice',
    via: 'procedure',
    command: 'close-breaker',
    before: { platforms: [{ platform: 'google', updated_at: LATER }], tenants: TENANTS },
    input: { platform: 'google', breakerUntil: LATER, seenAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  // Null on the page meant "for ever", null in the row means "closed": nothing left to do, although
  // the closing itself has moved `updated_at`.
  {
    name: 'close a breaker for ever by procedure, twice',
    via: 'procedure',
    command: 'close-breaker',
    before: { platforms: [{ platform: 'google', updated_at: LATER }], tenants: TENANTS },
    input: { platform: 'google', breakerUntil: null, seenAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'google', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'close the breaker of all by command',
    via: 'command',
    command: 'close-breaker',
    before: { platforms: [{ ...TIMED, platform: 'all' }], tenants: TENANTS },
    input: { platform: 'all', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: true },
      refusal: null,
      columns: wrote('all', NO_BREAKER),
      wakes: ['large', 'meta', 'small'],
      audit: { target: 'all', reason: REASON, woken: 3 },
    },
  },
  {
    name: 'close the breaker of all by command, twice',
    via: 'command',
    command: 'close-breaker',
    before: { platforms: [{ platform: 'all', updated_at: LATER }, TIMED], tenants: TENANTS },
    input: { platform: 'all', reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'all', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'close the breaker of all by procedure, twice',
    via: 'procedure',
    command: 'close-breaker',
    before: { platforms: [{ platform: 'all', updated_at: LATER }, TIMED], tenants: TENANTS },
    input: { platform: 'all', breakerUntil: LATER, seenAt: SEEN, reason: REASON },
    killed: null,
    expect: {
      answer: { changed: false },
      refusal: null,
      columns: [],
      wakes: [],
      audit: { target: 'all', reason: REASON, woken: 0 },
    },
  },
  {
    name: 'close the breaker of google, killed before the commit',
    via: 'procedure',
    command: 'close-breaker',
    before: { platforms: [FOR_EVER], tenants: TENANTS },
    input: { platform: 'google', breakerUntil: null, seenAt: SEEN, reason: REASON },
    killed: 'before_commit',
    expect: NOTHING,
  },
  {
    name: 'close the breaker of google, killed after the commit',
    via: 'procedure',
    command: 'close-breaker',
    before: { platforms: [FOR_EVER], tenants: TENANTS },
    input: { platform: 'google', breakerUntil: null, seenAt: SEEN, reason: REASON },
    killed: 'after_commit',
    expect: {
      answer: null,
      refusal: null,
      columns: wrote('google', NO_BREAKER),
      wakes: ['large', 'small'],
      audit: { target: 'google', reason: REASON, woken: 2 },
    },
  },
  {
    name: 'close the breaker of amazon by procedure',
    via: 'procedure',
    command: 'close-breaker',
    before: { platforms: [{ ...FOR_EVER, platform: 'amazon' }], tenants: TENANTS },
    input: { platform: 'amazon', breakerUntil: null, seenAt: SEEN, reason: REASON },
    killed: null,
    expect: refused('VALIDATION', 'platform'),
  },
];

/** The ceiling stands in the row `all`; what is claimed now is 10,000 + 300,000 + 900,000 cents. */
const ceiling = (cents: number | null): SwitchCase['before'] => ({
  platforms: [{ platform: 'all', exposure_max_usd_cents: cents, updated_at: SEEN }],
  tenants: TENANTS,
});
/** A ceiling that was set. It wakes nobody: changes that wait try again within 30 minutes. */
const set = (cents: number | null): Expect => ({
  answer: { changed: true },
  refusal: null,
  columns: wrote('all', { exposure_max_usd_cents: cents }),
  wakes: [],
  audit: { target: 'all', reason: REASON, woken: 0 },
});
const SAME: Expect = {
  answer: { changed: false },
  refusal: null,
  columns: [],
  wakes: [],
  audit: { target: 'all', reason: REASON, woken: 0 },
};

const CEILINGS: SwitchCase[] = [
  // The command passes `confirmLarge` itself: a first value needs no second word there.
  {
    name: 'a first ceiling by command',
    via: 'command',
    command: 'exposure',
    before: ceiling(null),
    input: { maxUsdCents: 5_000_000, reason: REASON },
    killed: null,
    expect: set(5_000_000),
  },
  {
    name: 'ten times the ceiling by command',
    via: 'command',
    command: 'exposure',
    before: ceiling(2_000_000),
    input: { maxUsdCents: 20_000_000, reason: REASON },
    killed: null,
    expect: set(20_000_000),
  },
  {
    name: 'the ceiling by command, twice',
    via: 'command',
    command: 'exposure',
    before: ceiling(5_000_000),
    input: { maxUsdCents: 5_000_000, reason: REASON },
    killed: null,
    expect: SAME,
  },
  // Exactly twice is not "more than twice".
  {
    name: 'exactly twice the ceiling by procedure',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(2_000_000),
    input: { maxUsdCents: 4_000_000, fromUsdCents: 2_000_000, reason: REASON },
    killed: null,
    expect: set(4_000_000),
  },
  {
    name: 'twice the ceiling and one cent',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(2_000_000),
    input: { maxUsdCents: 4_000_001, fromUsdCents: 2_000_000, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'large_change'),
  },
  {
    name: 'twice the ceiling and one cent, confirmLarge false',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(2_000_000),
    input: {
      maxUsdCents: 4_000_001,
      fromUsdCents: 2_000_000,
      confirmLarge: false,
      reason: REASON,
    },
    killed: null,
    expect: refused('CONFLICT', 'large_change'),
  },
  {
    name: 'twice the ceiling and one cent, confirmed',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(2_000_000),
    input: {
      maxUsdCents: 4_000_001,
      fromUsdCents: 2_000_000,
      confirmLarge: true,
      reason: REASON,
    },
    killed: null,
    expect: set(4_000_001),
  },
  // Null is no ceiling to take twice of: any first value, also a small one.
  {
    name: 'a first ceiling by procedure',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(null),
    input: { maxUsdCents: 100, fromUsdCents: null, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'large_change'),
  },
  {
    name: 'a first ceiling by procedure, confirmed',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(null),
    input: { maxUsdCents: 100, fromUsdCents: null, confirmLarge: true, reason: REASON },
    killed: null,
    expect: set(100),
  },
  // Twice 0 is 0: one cent is more.
  {
    name: 'one cent after a ceiling of 0',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(0),
    input: { maxUsdCents: 1, fromUsdCents: 0, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'large_change'),
  },
  {
    name: 'a lower ceiling',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(4_000_000),
    input: { maxUsdCents: 2_000_000, fromUsdCents: 4_000_000, reason: REASON },
    killed: null,
    expect: set(2_000_000),
  },
  // 1,210,000 cents are claimed. A lower ceiling is taken all the same: nothing running is stopped,
  // every further raise waits.
  {
    name: 'a lower ceiling below the present sum',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(4_000_000),
    input: { maxUsdCents: 1_000_000, fromUsdCents: 4_000_000, reason: REASON },
    killed: null,
    expect: set(1_000_000),
  },
  {
    name: 'a ceiling of 0',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(4_000_000),
    input: { maxUsdCents: 0, fromUsdCents: 4_000_000, reason: REASON },
    killed: null,
    expect: set(0),
  },
  // Null means no managed spending for anybody: the lowest of all, so no second word.
  {
    name: 'the ceiling taken away',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(4_000_000),
    input: { maxUsdCents: null, fromUsdCents: 4_000_000, reason: REASON },
    killed: null,
    expect: set(null),
  },
  // The person saw the value that stands and sets it once more.
  {
    name: 'the same ceiling by procedure',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(4_000_000),
    input: { maxUsdCents: 4_000_000, fromUsdCents: 4_000_000, reason: REASON },
    killed: null,
    expect: SAME,
  },
  // The retry of a lost answer: the value seen is not the one that stands, and Q41.1923 refuses
  // that without an exception. Nothing changes a second time.
  {
    name: 'the ceiling by procedure, twice with the value first seen',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(4_000_000),
    input: { maxUsdCents: 4_000_000, fromUsdCents: 2_000_000, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  // Somebody lowered it since; what is not large against the value seen is five times this one.
  {
    name: 'an old value seen, lowered since',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(1_000_000),
    input: { maxUsdCents: 5_000_000, fromUsdCents: 4_000_000, confirmLarge: true, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  {
    name: 'a value seen, taken away since',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(null),
    input: { maxUsdCents: 5_000_000, fromUsdCents: 4_000_000, confirmLarge: true, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  {
    name: 'no ceiling seen, one set since',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(4_000_000),
    input: { maxUsdCents: 5_000_000, fromUsdCents: null, confirmLarge: true, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  // No ceiling and a ceiling of 0 are two values, though neither lets anything be spent.
  {
    name: 'a ceiling of 0 seen, none by now',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(null),
    input: { maxUsdCents: 5_000_000, fromUsdCents: 0, confirmLarge: true, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  // From 0 to 10,000,000,000 cents, whole.
  {
    name: 'the highest ceiling',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(4_000_000),
    input: {
      maxUsdCents: 10_000_000_000,
      fromUsdCents: 4_000_000,
      confirmLarge: true,
      reason: REASON,
    },
    killed: null,
    expect: set(10_000_000_000),
  },
  {
    name: 'one cent above the highest ceiling',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(4_000_000),
    input: {
      maxUsdCents: 10_000_000_001,
      fromUsdCents: 4_000_000,
      confirmLarge: true,
      reason: REASON,
    },
    killed: null,
    expect: refused('VALIDATION', 'maxUsdCents'),
  },
  {
    name: 'a ceiling below 0',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(4_000_000),
    input: { maxUsdCents: -1, fromUsdCents: 4_000_000, reason: REASON },
    killed: null,
    expect: refused('VALIDATION', 'maxUsdCents'),
  },
  {
    name: 'a ceiling with half a cent',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(4_000_000),
    input: { maxUsdCents: 100.5, fromUsdCents: 4_000_000, reason: REASON },
    killed: null,
    expect: refused('VALIDATION', 'maxUsdCents'),
  },
  {
    name: 'the ceiling, killed before the commit',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(4_000_000),
    input: { maxUsdCents: 2_000_000, fromUsdCents: 4_000_000, reason: REASON },
    killed: 'before_commit',
    expect: NOTHING,
  },
  {
    name: 'the ceiling, killed after the commit',
    via: 'procedure',
    command: 'exposure',
    before: ceiling(4_000_000),
    input: { maxUsdCents: 2_000_000, fromUsdCents: 4_000_000, reason: REASON },
    killed: 'after_commit',
    expect: { ...set(2_000_000), answer: null },
  },
];

/** A smaller switch was turned: one column and `updated_at`; it wakes nobody. */
const turned = (platform: string, column: string, value: 'NOW' | null): Expect => ({
  answer: { changed: true },
  refusal: null,
  columns: wrote(platform, { [column]: value }),
  wakes: [],
  audit: { target: platform, reason: REASON, woken: 0 },
});
const unturned = (platform: string): Expect => ({
  answer: { changed: false },
  refusal: null,
  columns: [],
  wakes: [],
  audit: { target: platform, reason: REASON, woken: 0 },
});
const LEADS_OFF: PlatformRow = { platform: 'google', leads_off_at: SEEN, updated_at: SEEN };
const LEADS_ON: PlatformRow = { platform: 'google', updated_at: LATER };

const SMALLER: SwitchCase[] = [
  {
    name: 'leads of google off by command',
    via: 'command',
    command: 'set-switch',
    before: { platforms: [], tenants: TENANTS },
    input: { what: 'leads', platform: 'google', off: true, reason: REASON },
    killed: null,
    expect: turned('google', 'leads_off_at', 'NOW'),
  },
  {
    name: 'leads of google off by procedure',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [], tenants: TENANTS },
    input: { what: 'leads', platform: 'google', off: true, reason: REASON },
    killed: null,
    expect: turned('google', 'leads_off_at', 'NOW'),
  },
  // Leads and results have a row for each platform and one for all; the rows do not touch each other.
  {
    name: 'leads of all off while those of google are off',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [LEADS_OFF], tenants: TENANTS },
    input: { what: 'leads', platform: 'all', off: true, reason: REASON },
    killed: null,
    expect: turned('all', 'leads_off_at', 'NOW'),
  },
  {
    name: 'results of meta off',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [], tenants: TENANTS },
    input: { what: 'results', platform: 'meta', off: true, reason: REASON },
    killed: null,
    expect: turned('meta', 'results_off_at', 'NOW'),
  },
  {
    name: 'results of all off by command',
    via: 'command',
    command: 'set-switch',
    before: { platforms: [], tenants: TENANTS },
    input: { what: 'results', platform: 'all', off: true, reason: REASON },
    killed: null,
    expect: turned('all', 'results_off_at', 'NOW'),
  },
  // Events and public stand in the row `all` alone.
  {
    name: 'events off',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [], tenants: TENANTS },
    input: { what: 'events', platform: 'all', off: true, reason: REASON },
    killed: null,
    expect: turned('all', 'events_off_at', 'NOW'),
  },
  {
    name: 'public off',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [], tenants: TENANTS },
    input: { what: 'public', platform: 'all', off: true, reason: REASON },
    killed: null,
    expect: turned('all', 'public_off_at', 'NOW'),
  },
  // Off already: the first time stays, because switching on names it.
  {
    name: 'leads of google off by command, twice',
    via: 'command',
    command: 'set-switch',
    before: { platforms: [LEADS_OFF], tenants: TENANTS },
    input: { what: 'leads', platform: 'google', off: true, reason: REASON },
    killed: null,
    expect: unturned('google'),
  },
  {
    name: 'leads of google off by procedure, twice',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [LEADS_OFF], tenants: TENANTS },
    input: { what: 'leads', platform: 'google', off: true, reason: REASON },
    killed: null,
    expect: unturned('google'),
  },
  {
    name: 'leads of google on again by command',
    via: 'command',
    command: 'set-switch',
    before: { platforms: [LEADS_OFF], tenants: TENANTS },
    input: { what: 'leads', platform: 'google', off: false, reason: REASON },
    killed: null,
    expect: turned('google', 'leads_off_at', null),
  },
  {
    name: 'leads of google on again by procedure',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [LEADS_OFF], tenants: TENANTS },
    input: { what: 'leads', platform: 'google', off: false, offAt: SEEN, reason: REASON },
    killed: null,
    expect: turned('google', 'leads_off_at', null),
  },
  // Of four switches in one row only the named one goes back on.
  {
    name: 'public on again while the other three are off',
    via: 'procedure',
    command: 'set-switch',
    before: {
      platforms: [
        {
          platform: 'all',
          leads_off_at: OLDER,
          events_off_at: OLDER,
          public_off_at: SEEN,
          results_off_at: OLDER,
          updated_at: SEEN,
        },
      ],
      tenants: TENANTS,
    },
    input: { what: 'public', platform: 'all', off: false, offAt: SEEN, reason: REASON },
    killed: null,
    expect: turned('all', 'public_off_at', null),
  },
  {
    name: 'leads of google on again by command, twice',
    via: 'command',
    command: 'set-switch',
    before: { platforms: [LEADS_ON], tenants: TENANTS },
    input: { what: 'leads', platform: 'google', off: false, reason: REASON },
    killed: null,
    expect: unturned('google'),
  },
  {
    name: 'leads of google on again by procedure, twice',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [LEADS_ON], tenants: TENANTS },
    input: { what: 'leads', platform: 'google', off: false, offAt: SEEN, reason: REASON },
    killed: null,
    expect: unturned('google'),
  },
  {
    name: 'leads of all off by command, twice',
    via: 'command',
    command: 'set-switch',
    before: { platforms: [{ ...LEADS_OFF, platform: 'all' }], tenants: TENANTS },
    input: { what: 'leads', platform: 'all', off: true, reason: REASON },
    killed: null,
    expect: unturned('all'),
  },
  {
    name: 'leads of all on again by procedure, twice',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [{ ...LEADS_ON, platform: 'all' }], tenants: TENANTS },
    input: { what: 'leads', platform: 'all', off: false, offAt: SEEN, reason: REASON },
    killed: null,
    expect: unturned('all'),
  },
  // Switched on and off again since the page was read.
  {
    name: 'leads of google on again with an older time',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [LEADS_OFF], tenants: TENANTS },
    input: { what: 'leads', platform: 'google', off: false, offAt: OLDER, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  // The time of the switch beside it does not end this one.
  {
    name: 'events on again with the time of public',
    via: 'procedure',
    command: 'set-switch',
    before: {
      platforms: [
        { platform: 'all', events_off_at: LATER, public_off_at: SEEN, updated_at: LATER },
      ],
      tenants: TENANTS,
    },
    input: { what: 'events', platform: 'all', off: false, offAt: SEEN, reason: REASON },
    killed: null,
    expect: refused('CONFLICT', 'stale'),
  },
  {
    name: 'leads of google off, killed before the commit',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [], tenants: TENANTS },
    input: { what: 'leads', platform: 'google', off: true, reason: REASON },
    killed: 'before_commit',
    expect: NOTHING,
  },
  {
    name: 'leads of google off, killed after the commit',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [], tenants: TENANTS },
    input: { what: 'leads', platform: 'google', off: true, reason: REASON },
    killed: 'after_commit',
    expect: { ...turned('google', 'leads_off_at', 'NOW'), answer: null },
  },
  // Events and public have no switch for one platform: refused, not turned for all.
  {
    name: 'events of google off',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [], tenants: TENANTS },
    input: { what: 'events', platform: 'google', off: true, reason: REASON },
    killed: null,
    expect: refused('VALIDATION', 'platform'),
  },
  {
    name: 'public of meta off',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [], tenants: TENANTS },
    input: { what: 'public', platform: 'meta', off: true, reason: REASON },
    killed: null,
    expect: refused('VALIDATION', 'platform'),
  },
  {
    name: 'leads of amazon off by procedure',
    via: 'procedure',
    command: 'set-switch',
    before: { platforms: [], tenants: TENANTS },
    input: { what: 'leads', platform: 'amazon', off: true, reason: REASON },
    killed: null,
    expect: refused('VALIDATION', 'platform'),
  },
];

export const SWITCH_CASES: readonly SwitchCase[] = [
  ...STOPS,
  ...STARTS,
  ...SEALS,
  ...UNSEALS,
  ...BREAKERS,
  ...CEILINGS,
  ...SMALLER,
];
