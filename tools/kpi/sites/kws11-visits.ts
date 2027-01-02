// KWS11 (./kws11.mjs): one visit after the other through the real app, and after each step what the
// database, the jar and the list of requests hold against what ought to be (./kws11-law.ts).
import { newId } from '../../../packages/db/src/id.ts';
import {
  recordSiteOutcome,
  recordSiteStep,
  type SiteVisitor,
  visitorOf,
} from '../../../packages/server/src/sites/index.ts';
import { foldBeacons } from '../../../packages/server/src/sites/visits/fold.ts';
import { inChange, outcome } from '../../../packages/server/test/sites/seams-support.ts';
import { context } from '../../../packages/server/test/sites/visits/fold-support.ts';
import { ANSWER, type App, Device, Page, type Sent, VISITOR } from './kws11-browser.ts';
import * as law from './kws11-law.ts';
import * as plain from './kws11-plain.ts';
import {
  type Forgery,
  type History,
  HOSTS,
  type HostKey,
  type Step,
  type What,
} from './kws11-plan.ts';
import type { Tally } from './kws11-tally.ts';
import {
  beaconsAt,
  hashOf,
  type Lane,
  newVisitors,
  outcomeOf,
  PATHS,
  placesOf,
  refusalProven,
  type Site,
  stepVisitors,
  type VisitorRow,
  viewsOf,
} from './kws11-world.ts';

const DAY = 86_400_000;
/** By then a page has done what it does by itself; to take something back it waits for its ticket. */
const SHOWS = 2_600;
/** What no log may hold of what the browsers send: the mark of a click, a campaign, a host, an address. */
export const MARKS =
  /Click\d|utm_|kws11-\d|\.example\.test|www\.google|192\.0\.2\.7|10\.\d+\.\d+\.\d+/;

const wishOf = (what: What): 'all' | 'stats' | 'none' =>
  what === 'all' || what === 'stats' ? what : 'none';

/** One run of a job for a company, until it asks for no further one. */
export async function runFold(site: Site, tally: Tally): Promise<void> {
  tally.saw('folds');
  while ((await foldBeacons(context(site.t))) !== undefined);
}

/** A person with a browser: what was said, and every check. `Visit` walks a history with it. */
export class Walk {
  readonly device: Device;
  said: law.Said | null = null;
  page: Page | null = null;
  readonly pages: Page[] = [];
  readonly site: Site;
  /** Every visitor there was of this visit, each until the yes ran out. */
  readonly rows = new Map<string, VisitorRow>();
  readonly retired = new Set<string>();
  /** A visitor whom no browser knows, because the reply came too late; the hourly pass is for it. */
  orphans = false;
  /** Visitors of a yes without script whose reply was lost, and which the person then changed. */
  strays = 0;
  /** Outcomes and signups by their ids, with what was said as they were written. */
  readonly outcomes: string[] = [];
  readonly subjects: string[] = [];
  readonly click: string;
  /** How much later than usual a page is ready. */
  patience = 0;
  /** Messages that left in this step, and those that have to be stored. */
  #left = 0;
  #views = 0;
  #waiting = 0;
  #searched = '';
  /** A press without a reply yet: another page can know only of what was said before. */
  #open: { page: Page; before: law.Said | null; sent?: Sent } | null = null;
  #slow: (() => Promise<void>)[] = [];

  constructor(
    readonly lane: Lane,
    app: App,
    readonly tally: Tally,
    readonly n: number,
    nature: Pick<History, 'host' | 'place' | 'signal' | 'skew'> & { locks?: boolean },
  ) {
    this.site = lane.sites[nature.host];
    this.click = `Click${n}x`;
    this.device = new Device(app, tally, {
      ...nature,
      hostname: this.site.ref.host,
      address: `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`,
    });
    this.device.leaves = (sent) => this.leaves(sent);
    this.device.hears = (sent) => {
      if (sent === this.#open?.sent) this.#open = null;
    };
  }

  get here(): law.Here {
    const { clock, nature } = this.device;
    return {
      said: law.kept(this.said, clock.now),
      host: nature.host,
      place: nature.place,
      signal: nature.signal,
      skew: nature.skew,
      now: clock.now,
    };
  }
  /** Somebody who was not asked has a visitor too. */
  get hadVisitor(): boolean {
    return this.device.log.some(({ path }) => path === '/_s/c?for=unasked');
  }
  get asks(): boolean {
    return law.asks(this.device.nature.host, this.device.nature.place);
  }
  miss(count: Parameters<Tally['miss']>[0], what: string, times = 1): void {
    const { host, place, signal, skew } = this.device.nature;
    const where = `${host} ${place.country ?? 'no country'}${place.proxy ? ` by ${place.proxy}` : ''}`;
    const how = `signal ${signal}${skew === 0 ? '' : `, clock ${skew} d`}`;
    const said = this.said ? `${this.said.what} by ${this.said.by}` : 'nothing';
    this.tally.miss(count, `visit ${this.n} (${where}, ${how}, said ${said}): ${what}`, times);
  }

  // ---------- what leaves the browser ----------

  leaves(sent: Sent): void {
    const { method, path, cookies, page, body } = sent;
    if (page === null) return;
    if (method === 'POST' && path === '/_s/c' && page === this.#open?.page) this.#open.sent = sent;
    const { here } = this;
    if (method === 'POST' && path === '/_s/v') {
      this.tally.saw('messages');
      this.#left += 1;
      const said = this.#open && page !== this.#open.page ? this.#open.before : here.said;
      if (!law.mayLeave({ ...here, said }))
        this.miss('unallowed', `a message left: ${body.slice(0, 120)}`);
      else if (new URLSearchParams(body).getAll('e').includes('view')) this.#views += 1;
      return;
    }
    if (path === '/_s/where') {
      if (cookies) this.miss('before', '"where" was asked with cookies');
      return;
    }
    if (page.touched) return;
    // By itself the script says that nobody was asked, where that is so, and takes back what a signal
    // refuses. Everything else before the question was touched is too early.
    const automatic = new URL(path, 'https://site.invalid').searchParams.get('for') === 'unasked';
    const signalled =
      law.seenByScript(here.signal) && here.said !== null && here.said.what !== 'none';
    if (automatic ? !law.unasked(here) : !signalled) {
      this.miss('before', `${method} ${path.slice(0, 60)} before anybody touched the question`);
    } else if (method === 'POST') {
      const before = here.said;
      this.said = automatic
        ? // Who once said something by hand keeps what was allowed, and no more.
          { what: before?.what ?? 'all', by: 'unasked', over: false, at: here.now }
        : { what: 'none', by: 'signal', over: false, at: here.now };
    }
  }

  // ---------- what the person does ----------

  async open(index = 0, referrer: string | null = null, first = false): Promise<Page> {
    const query = first ? `?utm_source=kws11&utm_campaign=kws11-${this.n}&gclid=${this.click}` : '';
    this.page?.leave();
    const before = `https://${this.device.nature.hostname}/`;
    const page = await Page.open(this.device, `${PATHS[index]}${query}`, first ? referrer : before);
    this.page = page;
    this.pages.push(page);
    await this.device.pass(SHOWS + this.patience);
    this.shown(page);
    return page;
  }
  /** A page is there: what the script did by itself, and whether the question is there. */
  shown(page: Page): void {
    const { here } = this;
    const must = law.question(here);
    if (page.asks) this.tally.saw('questions');
    if (page.asks && !must) this.miss('early', 'the question is there');
    if (!page.asks && must) this.miss('missing', 'no question');
    if (here.said?.by === 'unasked') this.tally.saw('unasked');
    // A wrong clock makes it say so on every page, and then it never holds.
    if (law.unasked(here) && here.now - (here.said?.at ?? 0) > 60_000) {
      this.miss('lost', 'the script did not say that nobody was asked');
    }
    if (
      law.seenByScript(here.signal) &&
      here.said &&
      here.said.what !== 'none' &&
      !here.said.over
    ) {
      this.miss('left', 'the signal took nothing back');
    }
  }

  /** Sends a message of this browser that no script of ours would send like this. */
  async tells(fields: Record<string, string>): Promise<void> {
    this.#left += 1;
    const body = new URLSearchParams({ v: this.site.versionId, p: 'home', e: 'view', ...fields });
    await this.device.request('/_s/v', { method: 'POST', body });
  }

  /** What is said from now on. */
  says(what: What, page: Page | null = null): void {
    const { signal } = this.device.nature;
    this.#open = page && { page, before: this.here.said };
    this.tally.saw('answers');
    const wish = wishOf(what);
    this.said = {
      what: wish,
      by: 'hand',
      over: wish !== 'none' && signal !== 'no',
      at: this.device.clock.now,
    };
  }

  /** Answers on the page that is open, and again when the page says it was not saved. */
  async answer(what: What, page = this.page): Promise<void> {
    if (page === null) throw new Error('no page is open');
    for (let tries = 0; tries < 3; tries += 1) {
      this.says(what, page);
      page.press(what);
      await this.device.pass(4_000);
      if (!page.saysLater) break;
      this.#again();
      // A device whose clock is wrong is told so each time.
      if (Math.abs(this.device.nature.skew) > 1) break;
    }
    this.ends();
  }
  async answerPlain(what: What): Promise<void> {
    for (let tries = 0; tries < 3; tries += 1) {
      this.says(what);
      if (await plain.answer(this.device, what)) break;
      this.#again();
    }
    this.ends();
  }

  /** Set where every reply arrives: then an answer is saved by the first press. */
  steady = false;
  #again(): void {
    this.tally.saw('pressedAgain');
    if (this.steady && Math.abs(this.device.nature.skew) < 2) {
      this.miss('lost', 'the answer was not saved by the first press');
    }
  }

  /** The browser ends with what the person said last. */
  ends(): void {
    const said = law.kept(this.said, this.device.clock.now);
    const held = this.device.cookie(ANSWER)?.split('.');
    const want = said?.what;
    if (held?.[2] !== want) this.miss('last', `the browser holds ${held?.[2]}, not ${want}`);
    const token = this.device.cookie(VISITOR);
    if (want === 'none' && token !== undefined) this.miss('last', 'a refusal and still a visitor');
    if (want === undefined && token !== undefined) this.miss('cookies', 'a visitor and no answer');
    if (want !== 'none' && want !== undefined) {
      if (token === undefined) this.miss('lost', 'a yes and no visitor in the browser');
      const basis = said?.by === 'unasked' ? 'unasked' : said?.over ? 'over' : 'yes';
      if (held?.[3] !== basis) this.miss('last', `the browser holds ${held?.[3]}, not ${basis}`);
    }
  }

  /** Who the server takes this browser for, as the endpoint of a form asks it. */
  async who(): Promise<SiteVisitor | null> {
    const { hostname } = this.device.nature;
    const request = new Request(`https://${hostname}/`, {
      headers: this.device.headers(this.device.cookies()),
    });
    const who = await this.device.within(() => visitorOf(request, this.site.ref));
    if (who !== null && !law.mayStore(this.here)) {
      this.miss('unallowed', 'the server knows somebody who allows nothing now');
    }
    return who;
  }

  /** What a form, and a signup with its payment, will write of somebody. */
  async leads(kind: 'lead' | 'signup', slow: boolean): Promise<void> {
    const who = await this.who();
    const { t, siteId } = this.site;
    const write = async (): Promise<void> => {
      if (kind === 'lead') {
        const made = outcome(
          { siteId, versionId: this.site.versionId, approvalId: '' },
          {
            at: new Date(this.device.clock.now).toISOString(),
            visitorId: who?.id ?? null,
            landingUrl: who?.landingUrl ?? null,
            // As much as a caller could say; `visitorNow` is there to say less.
            consent: who === null ? 'unknown' : 'granted',
          },
        );
        await inChange(t, (tx) => recordSiteOutcome(tx, made));
        this.tally.saw('outcomes');
        this.outcomes.push(made.sourceId);
        const row = await outcomeOf(this.lane, t.tenantId, made.sourceId);
        const { here } = this;
        const hand = here.said?.by === 'hand' && here.said.what === 'all';
        if (row?.consent === 'granted' && !hand) this.miss('traces', 'an outcome says granted');
        if (row?.visitor_id && (here.said === null || here.said.what === 'none')) {
          this.miss('traces', 'an outcome names somebody who said no yes');
        }
        if (who && hand && !slow && row?.consent !== 'granted') {
          this.miss('lost', `the outcome of a yes says ${row?.consent}`);
        }
        return;
      }
      const subjectId = newId();
      const at = new Date(this.device.clock.now).toISOString();
      const step = { sourceId: newId(), subjectId, at };
      await inChange(t, (tx) =>
        recordSiteStep(tx, {
          ...step,
          kind: 'signup',
          amount: null,
          siteId,
          visitorId: who?.id ?? null,
        }),
      );
      const amount = { minor: 49_900, currency: 'SEK' };
      await inChange(t, (tx) =>
        recordSiteStep(tx, { ...step, sourceId: newId(), kind: 'payment', amount }),
      );
      this.tally.saw('steps', 2);
      this.subjects.push(subjectId);
    };
    if (slow) this.#slow.push(write);
    else await write();
  }
  /** What was begun before the last answer and is written after it. */
  async late(): Promise<void> {
    for (const write of this.#slow.splice(0)) await write();
  }

  async fold(): Promise<void> {
    await runFold(this.site, this.tally);
    this.#waiting = 0;
  }

  // ---------- what the database holds ----------

  /** Once a yes ran out the browser threw both cookies away: nobody can name that visitor any more. */
  #runsOut(): void {
    if (this.said === null || this.here.said !== null) return;
    for (const id of this.rows.keys()) this.retired.add(id);
    this.said = null;
  }
  /** Days later; nothing was open meanwhile. */
  async wait(days: number): Promise<void> {
    this.page?.leave();
    await this.device.pass(50);
    this.device.clock.now += days * DAY;
    this.#runsOut();
  }

  /** Looks at everything after a step. */
  async check(): Promise<void> {
    await this.device.settle();
    const { lane, site, tally } = this;
    this.#runsOut();
    const { said } = this;
    this.ends();
    const now = await newVisitors(lane);
    for (const row of now) {
      if (this.rows.has(row.id)) continue;
      this.rows.set(row.id, row);
      tally.saw('visitors');
      if (row.tenant_id !== site.t.tenantId || row.site_id !== site.siteId) {
        this.miss('other', 'a visitor was made at another site');
      }
      if (row.basis === 'not_asked' && this.asks) this.miss('notAsked', 'a visitor "not asked"');
      if (row.basis !== 'not_asked' && said?.by !== 'hand') {
        this.miss('unallowed', `a visitor by "${row.basis}" of somebody who said no yes`);
      }
      const over = row.basis === 'yes_over_signal';
      if (row.basis !== 'not_asked' && said && over !== said.over) {
        this.miss('unallowed', `a yes is kept as "${row.basis}"`);
      }
    }
    const mine = now.filter(({ id }) => !this.retired.has(id));
    const yes = said !== null && said.what !== 'none';
    if (!this.orphans) {
      if (mine.length > (yes ? 1 : 0) + this.strays) {
        const count = said?.what === 'none' ? 'left' : 'unallowed';
        this.miss(count, `${mine.length} visitors of somebody who said ${said?.what ?? 'nothing'}`);
      }
      if (yes) this.#kept(mine, said);
      // Whom no browser knows any more may stay for a while, but without an address.
      const token = this.device.cookie(VISITOR);
      const own = token === undefined ? null : hashOf(token);
      if (this.strays > 0 && mine.some((row) => row.token_hash !== own && row.landing !== null)) {
        this.miss('unallowed', 'a visitor of a lost yes has a landing address');
      }
    }
    await this.#messages(mine);
    await this.#search(said);
  }

  #kept(mine: readonly VisitorRow[], said: law.Said): void {
    const token = this.device.cookie(VISITOR);
    const row = mine.find(({ token_hash }) => token !== undefined && token_hash === hashOf(token));
    if (row === undefined) {
      this.miss('lost', 'the visitor of a yes is not there');
      return;
    }
    // A wrong clock makes the script say "not asked" again and again.
    if (Math.abs(this.device.nature.skew) > 1) return;
    const basis = said.by === 'unasked' ? 'not_asked' : said.over ? 'yes_over_signal' : 'yes';
    if (row.basis !== basis) this.miss('lost', `a visitor by "${row.basis}", not "${basis}"`);
    if (row.marketing && said.what !== 'all') {
      this.miss('unallowed', 'advertising is on, and only statistics were allowed');
    }
    if (!row.marketing && said.what === 'all') this.miss('lost', 'advertising is off after a yes');
  }

  /** The page views that wait are those that were sent, and no more. */
  async #messages(mine: readonly VisitorRow[]): Promise<void> {
    const there = await beaconsAt(this.lane);
    const more = there - this.#waiting;
    const [left, views] = [this.#left, this.#views];
    this.#left = 0;
    this.#views = 0;
    this.#waiting = there;
    if (more > 0) this.tally.saw('stored', more);
    if (more > left) this.miss('unallowed', `${more} page views stored, ${left} were sent`);
    // What was sent before something changed in this step may be there.
    if (more > 0 && !law.mayStore(this.here) && (left === 0 || this.#same)) {
      this.miss('unallowed', 'a page view was stored without a yes');
    }
    const elsewhere = there - (await beaconsAt(this.lane, this.site));
    if (elsewhere > 0) this.miss('other', `${elsewhere} page views at another site`, elsewhere);
    const [row] = mine;
    if (views > 0 && row && mine.length === 1 && this.#same && law.mayStore(this.here)) {
      const kept = await viewsOf(this.lane, this.site, row.id);
      if (kept < views) this.miss('lost', `${views} views were told and ${kept} are there`);
    }
  }
  /** Set by `step`: nothing in this step changed who may be told of. */
  #same = false;
  quiet(same: boolean): void {
    this.#same = same;
  }

  /** After a refusal nothing leads to the person: every column of every table is searched. */
  async #search(said: law.Said | null): Promise<void> {
    if (this.orphans || (said?.what !== 'none' && said?.what !== 'stats')) return;
    const { site, lane } = this;
    const all = said.what === 'none';
    if (!all) {
      // Only advertising was refused: nowhere is there a mark of a click.
      // What somebody left whose yes ran out long ago has the same mark.
      if (this.rows.size === 0 || this.retired.size > 0) return;
      for (const { at } of await placesOf(lane, site.t.tenantId, [this.click])) {
        this.miss('unallowed', `${at} still has the whole landing address`);
      }
      return;
    }
    const mine = [...this.rows.values()].filter(({ id }) => !this.retired.has(id));
    if (mine.length === 0) return;
    if (this.#searched === '') this.tally.saw('withdrawals');
    this.#searched = 'yes';
    await this.search(mine);
  }
  async search(mine: readonly VisitorRow[]): Promise<void> {
    const { site, lane, retired } = this;
    this.tally.saw('searches');
    const texts = [...mine.map(({ id }) => id), ...mine.map(({ token_hash }) => token_hash)];
    // The cookie itself is nowhere, not even while a yes stands.
    texts.push(...this.device.tokens);
    if (retired.size === 0) texts.push(this.click);
    for (const { at } of await placesOf(lane, site.t.tenantId, texts)) {
      if (at === 'site_consents.visitor_id') continue;
      const trace = /^site_(outcomes|steps)\./.test(at);
      this.miss(trace ? 'traces' : 'left', `${at} after the withdrawal`);
    }
    // Whom no browser ever knew the hourly pass took, and nobody took anything back.
    const held = new Set([...this.device.tokens].map(hashOf));
    for (const { id } of mine.filter(({ token_hash }) => held.has(token_hash))) {
      if (!(await refusalProven(lane, site, id))) this.miss('lost', 'no proof of the withdrawal');
    }
    if (retired.size > 0) return;
    for (const source of this.outcomes) {
      const row = await outcomeOf(lane, site.t.tenantId, source);
      // One that never had a visitor was never allowed anything.
      if (row?.consent === 'granted') this.miss('traces', 'an outcome still says granted');
      if (row?.visitor_id || (row?.landing ?? '').includes(this.click)) {
        this.miss('traces', 'an outcome still names the visitor or the landing');
      }
    }
    for (const subject of this.subjects) {
      const who = await stepVisitors(lane, site.t.tenantId, subject);
      if (who.some(({ visitor, visit }) => visitor ?? visit))
        this.miss('traces', 'a step still names the visitor');
    }
  }

  /** The visit is over: its visitors belong to nobody here any more. */
  async end(): Promise<void> {
    for (const page of this.pages) page.leave();
    await this.device.pass(100);
    this.quiet(false);
    await this.check();
    for (const page of this.pages) await page.close();
    for (const id of this.rows.keys()) this.lane.known.add(id);
    // What waits is nothing of the next visit.
    if (this.#waiting > 0) {
      for (const host of ['a1', 'b1'] as const) await runFold(this.lane.sites[host], this.tally);
    }
    this.tally.saw('visits');
  }
}

// ---------- what somebody forges ----------

const FORM = { accept: 'application/json' };
/** A ticket as the script gets one. */
async function ticketOf(walk: Walk, door: string, host: HostKey = walk.device.nature.host) {
  const site = walk.lane.sites[host];
  const query = new URLSearchParams({
    for: door,
    version: site.versionId,
    page: 'home',
    section: 'consent',
  });
  const response = await walk.device.straight(`/_s/ticket?${query}`, {}, site.ref.host);
  return ((await response.json()) as { ticket?: string }).ticket ?? '';
}
const sending = (versionId: string, ticket: string | null, fields: Record<string, string>) => {
  const body = new URLSearchParams({ ...fields, language: 'en', _more: '' });
  if (ticket !== null) body.set('_ticket', ticket);
  body.set('_version', versionId);
  body.set('_page', 'home');
  body.set('_section', 'consent');
  return { method: 'POST', headers: FORM, body };
};

/** Something a stranger or a broken program sends; none of it is an answer of the person. */
export async function forge(walk: Walk, how: Forgery): Promise<void> {
  const { device, site } = walk;
  const { clock } = device;
  const { versionId } = site;
  const view = {
    method: 'POST',
    body: new URLSearchParams({ v: versionId, p: 'home', e: 'view' }),
  };
  const day = new Date(clock.now).toISOString().slice(0, 10).replaceAll('-', '');
  const readable = (answer: string, token?: string) => ({
    ...view,
    headers: {
      cookie: [`${ANSWER}=1.${day}.${answer}`, ...(token ? [`${VISITOR}=${token}`] : [])].join(
        '; ',
      ),
    },
  });
  const token = device.cookie(VISITOR);
  const { here } = walk;
  walk.tally.saw('forgeries');
  switch (how) {
    case 'unasked':
    case 'unasked-with-signal': {
      // Where nobody has to be asked this is what the script itself sends.
      if (!walk.asks || token !== undefined) return;
      const ticket = await ticketOf(walk, 'unasked');
      const fields: Record<string, string> = { what: 'unasked' };
      if (how === 'unasked-with-signal') fields.signal = '1';
      const sent = sending(versionId, ticket, fields);
      await device.straight('/_s/c?for=unasked', sent);
      return;
    }
    case 'readable-cookie':
    case 'readable-over':
      // The cookie a script can write says yes: the row alone counts.
      if (law.mayStore(here)) return;
      await device.straight(
        '/_s/v',
        readable(how === 'readable-over' ? 'all.over' : 'all.yes', token),
      );
      return;
    case 'made-up-visitor':
      await device.straight('/_s/v', readable('all.yes', hashOf(`${walk.n}`).slice(0, 43)));
      return;
    default: {
      // A yes of nobody: with a ticket that is none, or none of this door or site.
      const door = token === undefined ? 'consent' : 'consent-back';
      const good = await ticketOf(walk, door);
      const ticket = {
        'broken-ticket': `${good.slice(0, -4)}${good.endsWith('AAAA') ? 'BBBB' : 'AAAA'}`,
        'ticket-of-another-door': await ticketOf(walk, 'unasked'),
        'ticket-of-another-site': await ticketOf(
          walk,
          door,
          device.nature.host === 'a2' ? 'b1' : 'a2',
        ),
        'no-ticket': null,
      }[how];
      clock.now += 3_000;
      // Who has a visitor already changes nothing by it either.
      const wish: Record<string, string> =
        here.said?.what === 'all' ? { what: 'chosen', stats: '1' } : { what: 'all' };
      await device.straight('/_s/c', sending(versionId, ticket, wish));
    }
  }
}

/** Shows the cookies of this site to the others, one of which has the same id. */
async function cross(walk: Walk): Promise<void> {
  const { device, lane } = walk;
  const keys = HOSTS.filter((key) => key !== device.nature.host);
  walk.tally.saw('forgeries');
  for (const key of keys) {
    const { versionId, ref } = lane.sites[key];
    const body = new URLSearchParams({ v: versionId, p: 'home', e: 'view' });
    await device.straight('/_s/v', { method: 'POST', body }, ref.host);
    const ticket = await ticketOf(walk, 'consent-back', key);
    device.clock.now += 3_000;
    if (device.cookie(VISITOR) === undefined) continue;
    await device.straight('/_s/c', sending(versionId, ticket, { what: 'none' }), ref.host);
  }
}

// ---------- a history ----------

async function stepWith(walk: Walk, history: History, step: Step, first: boolean): Promise<void> {
  const { device } = walk;
  const script = history.kind === 'script';
  walk.quiet(step.do === 'open' || step.do === 'read' || step.do === 'fold');
  switch (step.do) {
    case 'open':
      if (script) await walk.open(step.page, step.referrer, first);
      else {
        const response = await device.request(PATHS[step.page] ?? '/', {
          headers: { accept: 'text/html' },
        });
        if (response.headers.getSetCookie().length > 0)
          walk.miss('cookies', 'a page sets a cookie');
        walk.tally.saw('pages');
      }
      return;
    case 'read':
      walk.page?.read();
      await device.pass(1_500);
      walk.page?.hide();
      await device.pass(50);
      walk.page?.hide(false);
      await device.pass(1_500);
      return;
    case 'answer':
      await (script ? walk.answer(step.what) : walk.answerPlain(step.what));
      return walk.late();
    case 'move':
      // A page asks where it is once, so nobody is carried off while one is open.
      walk.page?.leave();
      await device.pass(50);
      device.nature.place = step.place;
      if (script) await walk.open(1);
      return;
    case 'signal':
      // What only the server sees a page hears of once, when it asks where it is: as with a move.
      if (step.signal === 'header') {
        walk.page?.leave();
        await device.pass(50);
      }
      // Without our script only the server can see it.
      device.nature.signal = script || step.signal === 'no' ? step.signal : 'header';
      if (script) await walk.open(2);
      return;
    case 'lead':
    case 'signup':
      return walk.leads(step.do, step.slow);
    case 'fold':
      return walk.fold();
    case 'cross':
      return cross(walk);
    case 'forge':
      return forge(walk, step.how);
    case 'back':
      if (walk.page === null) return;
      walk.page.leave();
      await device.pass(50);
      walk.page.comeBack();
      await device.pass(SHOWS);
      walk.shown(walk.page);
      return;
    case 'wait':
      await walk.late();
      await walk.wait(step.days);
      if (script) await walk.open(0);
  }
}

/** One visit from its first page to its end. */
export async function visit(lane: Lane, app: App, tally: Tally, history: History): Promise<void> {
  const signal = history.kind === 'script' || history.signal === 'no' ? history.signal : 'header';
  const walk = new Walk(lane, app, tally, history.n, { ...history, signal });
  walk.steady = true;
  try {
    for (const [at, step] of history.steps.entries()) {
      await stepWith(walk, history, step, at === 0);
      await walk.check();
    }
    await walk.late();
  } catch (error) {
    walk.miss(
      'broken',
      error instanceof Error ? (error.stack ?? error.message).slice(0, 600) : 'no error',
    );
  }
  await walk.end();
}
