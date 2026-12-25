// The table "States" (autobuild/steps/TADQ-common.md, section 3) as pure functions: every case of
// `cases/states.json` for step TADQS05, and the rules that have none. `read-job.test.ts` runs the
// same cases through the job, the gate and the database.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BusinessProfileFacts } from '../../../src/advertising/business-profile/facts.ts';
import {
  ANOTHER_SIGN_IN,
  addPage,
  type Candidate,
  dueAt,
  failed,
  type Listing,
  listed,
  listingOf,
  nextPage,
  type Outcome,
  type Page,
  type ProfileRow,
  paused,
  type ReadLocation,
  read,
  retryOf,
  signedInAgain,
  startsAt,
} from '../../../src/advertising/business-profile/states.ts';
import { ConnectorInputError, googleBusiness } from '../../../src/connectors/index.ts';
import {
  answerById,
  type ProfileRow as CaseRow,
  casesOf,
  type GivenAnswer,
  type RunExpectation,
  type StateCase,
} from './cases/cases.ts';
import { answered, expectRow, outputOf, STORED } from './support.ts';

const NOW = new Date('2027-03-01T09:00:00.000Z');
const minutes = (n: number, from = NOW) => new Date(from.getTime() + n * 60_000);
const LOCATION = '4711000000000000001';

const base: ProfileRow = {
  tenantId: '0190f200-0000-7000-8000-0000000004a1',
  connectionId: '0190f200-0000-7000-8000-0000000004a2',
  locationId: LOCATION,
  state: 'ready',
  candidates: null,
  more: false,
  listedAt: minutes(-20_000),
  facts: STORED,
  readAt: minutes(-10_080),
  nextReadAt: minutes(-10),
  askedAt: null,
  triedAt: minutes(-10_080),
  missingAt: null,
  errorCode: null,
  version: 1,
  createdAt: '2027-02-01 09:00:00.123456+00',
};
const rowOf = (over: Partial<ProfileRow>): ProfileRow => ({ ...base, ...over });
const newRow = rowOf({
  locationId: null,
  state: 'listing',
  listedAt: null,
  facts: null,
  readAt: null,
  nextReadAt: null,
  askedAt: NOW,
  triedAt: null,
});

// --- The cases ---

const date = (at: string | null) => (at === null ? null : new Date(at));
const iso = (at: Date | null) => at?.toISOString() ?? null;

const fromCase = (row: CaseRow): ProfileRow => ({
  ...base,
  locationId: row.location_id,
  state: row.state,
  candidates: row.candidates,
  more: row.more,
  listedAt: date(row.listed_at),
  facts: row.facts === null ? null : STORED,
  readAt: date(row.read_at),
  nextReadAt: date(row.next_read_at),
  askedAt: date(row.asked_at),
  triedAt: date(row.tried_at),
  missingAt: date(row.missing_at),
  errorCode: row.error_code,
});
const toCase = (row: ProfileRow) => ({
  location_id: row.locationId,
  state: row.state,
  candidates: row.candidates,
  more: row.more,
  listed_at: iso(row.listedAt),
  facts: row.facts,
  read_at: iso(row.readAt),
  next_read_at: iso(row.nextReadAt),
  asked_at: iso(row.askedAt),
  tried_at: iso(row.triedAt),
  missing_at: iso(row.missingAt),
  error_code: row.errorCode,
});

type Result =
  | { ok: true; output: unknown }
  | { ok: false; code: string; transient: boolean; detail?: { reason?: unknown } };

/** What `callConnector` makes of the answer of a case. */
function resultOf(answer: GivenAnswer): Result {
  if ('code' in answer)
    return { ok: false, code: answer.code, transient: answer.transient === true };
  const { status, body } = answered(answer) as { status: number; body: unknown };
  if (status >= 400) {
    const bytes = new Uint8Array(Buffer.from(JSON.stringify(body)));
    const call = { method: 'GET', host: 'x', path: '/' } as const;
    const op = googleBusiness.operations.find((o) => o.key === answer.operation);
    const detail = op?.readError?.({ status, headers: {}, body: bytes, ms: 1, call });
    const transient = status === 429 || status >= 500;
    return { ok: false, code: `http_${status}`, transient, ...(detail ? { detail } : {}) };
  }
  try {
    return { ok: true, output: outputOf(answer.operation, body) };
  } catch (error) {
    if (!(error instanceof ConnectorInputError)) throw error;
    return { ok: false, code: 'invalid_answer', transient: false };
  }
}

interface Ran {
  row: ProfileRow;
  requests: number;
  writes: number;
  outcome: Outcome;
}

/** One run without a database: the functions of `states.ts` in the order the job calls them. */
function run(
  start: ProfileRow,
  c: Pick<StateCase, 'connected_at' | 'now' | 'answers' | 'payload' | 'takes_seconds'>,
): Ran {
  const connectedAt = date(c.connected_at);
  const started = new Date(c.now);
  let now = started;
  const ran: Ran = { row: start, requests: 0, writes: 0, outcome: { set: null } };
  const write = (outcome: Outcome) => {
    ran.outcome = outcome;
    if (outcome.set === null) return;
    ran.writes += 1;
    ran.row = { ...ran.row, ...outcome.set };
  };
  if (signedInAgain(start, connectedAt)) {
    write(ANOTHER_SIGN_IN);
  } else {
    const at = startsAt(start, retryOf(c.payload), started);
    if (at === null) return ran;
    if (at > started) {
      ran.outcome = { set: null, again: (at.getTime() - started.getTime()) / 1_000 };
      return ran;
    }
  }
  const answers = [...c.answers];
  let listing: Listing | null = null;
  for (;;) {
    const over: Outcome | null = listing && listed(listing, now);
    if (over !== null) {
      write(over);
      if (over.again !== 0) return ran;
      listing = null;
    }
    if (now.getTime() - started.getTime() > 2_000) {
      write(listing ? paused(listing) : { set: null, again: 1 });
      return ran;
    }
    const list: Listing = listing ?? listingOf(ran.row);
    const answer = answers.shift();
    if (answer === undefined) throw new Error('the run asks for more than the case answers');
    const operation = ran.row.locationId ? 'get_location' : nextPage(list.cursor)?.operation;
    expect(operation).toBe(answer.operation);
    if (!('sent' in answer) || answer.sent) ran.requests += 1;
    const began = now;
    now = new Date(now.getTime() + (c.takes_seconds ?? 0) * 1_000);
    const result = resultOf(answer);
    if (!result.ok) {
      write(failed(ran.row, result, retryOf(c.payload), now));
      return ran;
    }
    if (ran.row.locationId !== null) {
      write(read(ran.row, result.output as ReadLocation, began, now));
      return ran;
    }
    listing = addPage(list, result.output as Page, began);
  }
}

function expectRun(
  before: ProfileRow,
  ran: Ran,
  c: { now: string; answers: GivenAnswer[]; expect: RunExpectation },
): void {
  const { requests, again, row, unchanged, only } = c.expect;
  expect(ran.requests).toBe(requests);
  if (unchanged) expect(ran.writes).toBe(0);
  if (only) {
    const settled = toCase(before);
    expect(toCase(ran.row)).toEqual({
      ...settled,
      ...Object.fromEntries(only.map((name) => [name, toCase(ran.row)[name]])),
    });
  }
  if (row) {
    const last = c.answers.map(answered).at(-1);
    const isRead = row.facts === 'read';
    const facts = isRead ? outputOf('get_location', last?.body).facts : null;
    expectRow(toCase(ran.row), row, facts as BusinessProfileFacts | null);
  }
  if (again === undefined) return;
  const { retry } = ran.outcome;
  if (again?.by === 'retry') {
    expect(ran.outcome.again).toBeUndefined();
    expect(retry).toEqual({ at: minutes(again.minutes, new Date(c.now)), payload: again.payload });
  } else {
    expect(retry).toBeUndefined();
    expect(ran.outcome.again).toBe(again ? again.minutes * 60 + (again.seconds ?? 0) : undefined);
  }
}

describe('the cases of the table', () => {
  for (const c of casesOf('TADQS05').filter((one) => 'line' in one)) {
    it(`${c.line} [${c.id}] ${c.title}`, () => {
      const before = fromCase(c.row);
      const ran = run(before, c);
      expectRun(before, ran, c);
      if (c.then === undefined) return;
      const payload = c.then.by === 'again' ? c.payload : undefined;
      const next = { connected_at: c.connected_at, ...c.then, ...(payload ? { payload } : {}) };
      expectRun(ran.row, run(ran.row, next), next);
    });
  }
});

// --- Rules without a case ---

describe('when a try is due', () => {
  it('a row that is owed one, at once; `choose` and `lost` never', () => {
    expect(dueAt(rowOf({ triedAt: null, nextReadAt: minutes(9_000) }), NOW)).toEqual(NOW);
    for (const state of ['choose', 'lost'] as const) {
      expect(dueAt(rowOf({ state, triedAt: null }), NOW)).toBeNull();
      expect(dueAt(rowOf({ state, askedAt: NOW }), NOW)).toBeNull();
    }
  });

  it('the 60th minute after a try is the first at which another is due, to the millisecond', () => {
    const row = rowOf({ askedAt: NOW, triedAt: minutes(-60) });
    expect(dueAt(row, NOW)).toEqual(NOW);
    const tried = new Date(minutes(-60).getTime() + 1);
    expect(dueAt({ ...row, triedAt: tried }, NOW)).toEqual(new Date(NOW.getTime() + 1));
  });

  it('a request that the last try has answered is no longer one', () => {
    const row = rowOf({ askedAt: minutes(-90), triedAt: minutes(-80), nextReadAt: minutes(9_000) });
    expect(dueAt(row, NOW)).toBeNull();
    expect(dueAt({ ...row, askedAt: minutes(-79) }, NOW)).toEqual(minutes(-20));
  });

  it('exactly 24 hours ahead is within the day', () => {
    expect(dueAt(rowOf({ nextReadAt: minutes(1_440) }), NOW)).toEqual(minutes(1_440));
    expect(dueAt(rowOf({ nextReadAt: null }), NOW)).toBeNull();
  });

  it('a failed listing counts as come, whatever `next_read_at` holds', () => {
    const row = rowOf({ ...newRow, askedAt: null, triedAt: minutes(-61), nextReadAt: null });
    expect(dueAt(row, NOW)).toEqual(minutes(-1));
    expect(dueAt({ ...row, nextReadAt: minutes(9_000) }, NOW)).toEqual(minutes(-1));
  });

  it('the second read of R4: 60 minutes after the miss, whatever else the row says', () => {
    const row = rowOf({
      missingAt: minutes(-30),
      triedAt: minutes(-10),
      nextReadAt: minutes(9_000),
    });
    expect(dueAt(row, NOW)).toEqual(minutes(30));
    expect(dueAt({ ...row, askedAt: NOW }, NOW)).toEqual(minutes(30));
    // Made, and answered with something that passes: the hour and the other times count again.
    const made = rowOf({ ...row, missingAt: minutes(-80), triedAt: minutes(-20) });
    expect(dueAt(made, NOW)).toBeNull();
  });
});

describe('a retry', () => {
  const of = minutes(-5).toISOString();
  it('of any other form counts as none', () => {
    expect(retryOf({ try: 2, of })).toEqual({ try: 2, of });
    for (const payload of [
      undefined,
      null,
      {},
      [],
      'x',
      { try: 0, of },
      { try: 4, of },
      { try: '1', of },
      { try: 1 },
      { try: 1, of: 'never' },
      { try: 1, of: 5 },
      { try: 1, of, tenantId: base.tenantId },
    ]) {
      expect(retryOf(payload)).toBeNull();
    }
  });

  it('starts at once for the try of the row, and not for another', () => {
    const row = rowOf({ triedAt: minutes(-5), nextReadAt: minutes(9_000) });
    expect(startsAt(row, { try: 1, of }, NOW)).toEqual(NOW);
    const older = { try: 1, of: minutes(-6).toISOString() } as const;
    expect(startsAt(row, older, NOW)).toBeNull();
    // Also when the row could begin a try of its own: that is another run's.
    expect(startsAt({ ...row, nextReadAt: minutes(-1) }, older, NOW)).toBeNull();
  });

  it('goes on with what it left open: a listing, and the second read of R4', () => {
    const payload = { try: 1, of } as const;
    expect(startsAt(newRow, payload, NOW)).toEqual(NOW);
    const missed = rowOf({ missingAt: minutes(-60), triedAt: minutes(-60) });
    expect(startsAt(missed, payload, NOW)).toEqual(NOW);
  });

  it('comes 5, 30 and 120 minutes after the attempt before it, always `of` the first failure', () => {
    let row = rowOf({ nextReadAt: minutes(9_000) });
    let payload = null as ReturnType<typeof retryOf>;
    let end = NOW;
    const wait = { code: 'http_503', transient: true };
    for (const [i, after] of [5, 30, 120].entries()) {
      const { set, retry } = failed(row, wait, payload, end);
      expect(set).toEqual(i === 0 ? { triedAt: NOW } : null);
      expect(retry).toEqual({
        at: minutes(after, end),
        payload: { try: i + 1, of: NOW.toISOString() },
      });
      row = { ...row, ...set };
      payload = retry?.payload ?? null;
      // The attempt itself takes 7 minutes here, so it shows from where the next is counted.
      end = minutes(after + 7, end);
    }
    // There is no fourth, and the next daily run finds the read come.
    expect(failed(row, wait, payload, end)).toEqual({ set: { nextReadAt: NOW }, code: 'http_503' });
    const come = rowOf({ triedAt: NOW, nextReadAt: minutes(-1) });
    expect(failed(come, wait, payload, end)).toEqual({ set: null, code: 'http_503' });
  });

  it('a failure of a newer try begins with the first retry again', () => {
    const old = { try: 3, of: minutes(-300).toISOString() } as const;
    const { set, retry } = failed(newRow, { code: 'timeout', transient: true }, old, NOW);
    expect(set).toEqual({ triedAt: NOW });
    expect(retry?.payload).toEqual({ try: 1, of: NOW.toISOString() });
  });
});

describe('another sign-in', () => {
  it('only one later than both the list and the read, and only when there was one of them', () => {
    const at = (listed: number | null, readAt: number | null) => ({
      listedAt: listed === null ? null : minutes(listed),
      readAt: readAt === null ? null : minutes(readAt),
    });
    expect(signedInAgain(at(-10, -5), minutes(-4))).toBe(true);
    expect(signedInAgain(at(-10, -5), minutes(-5))).toBe(false);
    expect(signedInAgain(at(-10, -5), minutes(-6))).toBe(false);
    expect(signedInAgain(at(-10, null), minutes(-9))).toBe(true);
    expect(signedInAgain(at(null, -10), minutes(-9))).toBe(true);
    expect(signedInAgain(at(null, null), NOW)).toBe(false);
    expect(signedInAgain(at(-10, -5), null)).toBe(false);
  });
});

describe('listing', () => {
  const place = (id: number, verified = false): Candidate => ({
    id: String(id),
    title: `Shop ${id}`,
    city: null,
    verified,
  });
  /** A listing over pages, each the answer to what the one before asks for. */
  const list = (pages: Page[], from = listingOf(newRow)): Listing =>
    pages.reduce((listing, page) => {
      const asked = nextPage(listing.cursor)?.operation;
      expect(asked).toBe(page.accounts ? 'list_accounts' : 'list_locations');
      return addPage(listing, page, NOW);
    }, from);

  it('every page of every account, then the next page of accounts', () => {
    const asked: unknown[] = [];
    let listing = listingOf(newRow);
    for (const page of [
      { accounts: ['1', '2'], next: 'more accounts' },
      { locations: [place(11)], next: 'more of 1' },
      { locations: [place(12)], next: null },
      { locations: [], next: null },
      { accounts: ['2', '3'], next: null },
      { locations: [place(11)], next: null },
    ] satisfies Page[]) {
      asked.push(nextPage(listing.cursor)?.input);
      expect(listed(listing, NOW)).toBeNull();
      listing = addPage(listing, page, NOW);
    }
    expect(asked).toEqual([
      {},
      { account: '1' },
      { account: '1', pageToken: 'more of 1' },
      { account: '2' },
      { pageToken: 'more accounts' },
      { account: '3' },
    ]);
    expect(listing.items.map((item) => item.id)).toEqual(['11', '12']);
    expect(nextPage(listing.cursor)).toBeNull();
    expect(listed(listing, NOW)?.set).toMatchObject({ state: 'not_verified', more: false });
  });

  it('none verified and a page left at the 20th request: `not_verified`, and `more` is true', () => {
    const page = { locations: [place(1)], next: 'x' };
    const all = list([{ accounts: ['1'], next: null }, ...Array.from({ length: 18 }, () => page)]);
    expect(listed(all, NOW)).toBeNull();
    expect(listed(list([page], all), NOW)?.set).toMatchObject({
      state: 'not_verified',
      more: true,
      errorCode: null,
      candidates: null,
      nextReadAt: minutes(7 * 1_440),
    });
  });

  it('accounts that no request will reach are left, and that is said', () => {
    const accounts = Array.from({ length: 30 }, (_, i) => String(i));
    const pages = accounts.slice(0, 19).map((id) => ({
      locations: id === '3' ? [place(1, true)] : [],
      next: null,
    }));
    const listing = list([{ accounts, next: null }, ...pages]);
    expect(listing.cursor.accounts).toHaveLength(20);
    expect(listed(listing, NOW)?.set).toMatchObject({ state: 'choose', more: true });
  });

  it('a location after 200 that is a repeat is nothing left', () => {
    const items = Array.from({ length: 200 }, (_, i) => place(i, true));
    const page = (locations: Candidate[]) =>
      list([
        { accounts: ['1'], next: null },
        { locations, next: null },
      ]);
    expect(listed(page([...items, place(5)]), NOW)?.set).toMatchObject({ more: false });
    expect(listed(page([...items, place(5), place(200)]), NOW)?.set).toMatchObject({ more: true });
  });

  it('never stores more than 60,000 bytes, the place to go on included', () => {
    const wide = (id: number) => ({ ...place(id), title: '店'.repeat(100), city: '市'.repeat(60) });
    const items = Array.from({ length: 200 }, (_, i) => wide(i));
    const token = '"'.repeat(1_000);
    const listing = list([
      { accounts: ['1'], next: null },
      { locations: items, next: token },
    ]);
    const stored = paused({ ...listing, full: false }).set?.candidates;
    expect(Buffer.byteLength(JSON.stringify(stored))).toBeLessThanOrEqual(60_000);
    expect(stored?.cursor?.token).toBe(token);
    // A page of repeats whose token does not fit any more ends the list too.
    const near = list([
      { accounts: ['1'], next: null },
      { locations: items.slice(0, listing.items.length + 1), next: 't' },
    ]);
    expect(listed(near, NOW)).toBeNull();
    const over = list([{ locations: [wide(0)], next: token }], near);
    expect(listed(over, NOW)?.set).toMatchObject({ more: true, candidates: null });
  });

  it('a page token that nobody can use is kept as one the connector refuses', () => {
    for (const next of ['x'.repeat(1_001), '店'.repeat(500_000), 'a\u0000b', '\ud800']) {
      const listing = list([{ accounts: ['1'], next }]);
      expect(listing.cursor.accountsToken).toBe('x'.repeat(1_001));
    }
    const longest = '店'.repeat(1_000);
    expect(list([{ accounts: ['1'], next: longest }]).cursor.accountsToken).toBe(longest);
  });
});

describe('reading', () => {
  const location = (over: Partial<ReadLocation> = {}): ReadLocation => ({
    id: LOCATION,
    verified: true,
    closed: false,
    facts: { ...STORED, title: 'Read' },
    ...over,
  });

  it('another location than the one asked for is no answer', () => {
    const { set, code } = read(rowOf({}), location({ id: '4711' }), NOW, NOW);
    expect(code).toBe('invalid_answer');
    expect(set).toEqual({
      state: 'failed',
      errorCode: 'invalid_answer',
      triedAt: NOW,
      nextReadAt: minutes(1_440),
    });
  });

  it('the next read is 7 days on and up to 12 hours, always the same for a tenant', () => {
    const spread = (tenantId: string) => {
      const at = read(rowOf({ tenantId }), location(), NOW, NOW).set?.nextReadAt as Date;
      return (at.getTime() - minutes(7 * 1_440).getTime()) / 3_600_000;
    };
    const hours = Array.from({ length: 200 }, (_, i) => spread(`tenant-${i}`));
    expect(Math.min(...hours)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...hours)).toBeLessThanOrEqual(12);
    expect(hours.filter((h) => h < 6).length).toBeGreaterThan(70);
    expect(hours.filter((h) => h >= 6).length).toBeGreaterThan(70);
    expect(spread('tenant-7')).toBe(hours[7]);
  });
});

describe('loss', () => {
  it('the second refusal: `lost` with its own code, from the 60th minute on', () => {
    const again = (code: string, missed: number) =>
      failed(rowOf({ missingAt: minutes(missed) }), { code, transient: false }, null, NOW);
    for (const code of ['http_401', 'http_403', 'http_404']) {
      expect(again(code, -60).set).toEqual({
        state: 'lost',
        errorCode: code,
        locationId: null,
        facts: null,
        candidates: null,
        missingAt: null,
        triedAt: NOW,
        nextReadAt: null,
      });
      expect(again(code, -59).set).toEqual({ triedAt: NOW });
    }
  });

  it('a 404, a success, and a 404 a week later is a first miss again', () => {
    const missing = { code: 'http_404', transient: false };
    let row = rowOf({});
    row = { ...row, ...failed(row, missing, null, NOW).set };
    expect(row.missingAt).toEqual(NOW);
    const { facts } = outputOf('get_location', answerById('location-full').body) as unknown as {
      facts: BusinessProfileFacts;
    };
    const good = { id: LOCATION, verified: true, closed: false, facts };
    row = { ...row, ...read(row, good, minutes(60), minutes(60)).set };
    expect(row.missingAt).toBeNull();
    const later = failed(row, missing, null, minutes(60 + 7 * 1_440));
    expect(later).toMatchObject({ again: 3_600, set: { missingAt: minutes(60 + 7 * 1_440) } });
    expect(later.set?.state).toBeUndefined();
  });
});

it('nothing of this step makes a row', () => {
  for (const file of ['store', 'states', 'read-job', 'jobs']) {
    const url = new URL(`../../../src/advertising/business-profile/${file}.ts`, import.meta.url);
    expect(readFileSync(url, 'utf8')).not.toMatch(/insert\s+into|\binsert\(/i);
  }
});
