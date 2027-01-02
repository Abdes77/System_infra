// What KWS23 (./kws23.mjs) writes down of each answer, the sums, and the verdicts. Pure: no clock,
// no network and no database of its own. Times are in ms on the clock of whoever asks.
import { p95 } from './kws9-ratio.mjs';

/** From the answer of the procedure to the last page, in seconds. */
export const STOP_MAX_S = 90;
/** How long the visitors go on after the last stop: past the target, or nobody would see a miss. */
export const WATCH_S = 95;
/** The list of staff, p95 in ms, over so many calls. */
export const LIST_MAX_MS = 300;
export const LIST_CALLS = 400;
/** As many pages out of the network's memory have to be seen before the stop. */
export const MEMORY_MIN = 1_000;
/** No address may go without an answer for longer: what nobody asked for, nobody saw. */
export const GAP_MAX_S = 5;

/**
 * The notes of one case. `note` takes every answer of an address, `{ key, site, kind }`, with the
 * time it was there in full. A page is every 200; `own` false says it was another website's. `begin`
 * is called just before staff act.
 */
export function notebook() {
  const notes = new Map();
  let acting = false;
  return {
    begin() {
      acting = true;
    },
    note({ key, site, kind }, { at, status, from, own = true }) {
      let n = notes.get(key);
      if (!n) {
        n = { key, site, kind, pages: 0, offs: 0, others: 0, wrong: 0, back: 0, stale: 0 };
        Object.assign(n, { pagesBefore: 0, memoryBefore: 0, notBefore: 0, gapMs: 0 });
        Object.assign(n, { firstAt: at, lastAt: at, lastPageAt: null, last: null });
        notes.set(key, n);
      }
      n.gapMs = Math.max(n.gapMs, at - n.lastAt);
      n.lastAt = at;
      if (from === 'STALE') n.stale += 1;
      if (status === 200) {
        n.pages += 1;
        if (!own) n.wrong += 1;
        if (!acting) n.pagesBefore += 1;
        if (!acting && from === 'HIT') n.memoryBefore += 1;
        // A page again after it was gone.
        if (n.offs > 0) n.back += 1;
        n.lastPageAt = at;
        n.last = 'page';
      } else {
        if (!acting) n.notBefore += 1;
        if (status === 404) n.offs += 1;
        else n.others += 1;
        n.last = status === 404 ? 'off' : `${status}`;
      }
    },
    notes: () => [...notes.values()],
  };
}

const sum = (list, what) => list.reduce((total, one) => total + one[what], 0);
/** To a tenth, and up: 90.04 s is not "at most 90". */
const round = (value) => Math.ceil(Number((value * 10).toFixed(6))) / 10;

/**
 * The sums of one case. `notes`: of every address; `stops`: `{ site, at }`, the time the procedure
 * answered, for each website that was taken off; `until`: when the visitors stopped asking.
 *
 * `worstS`: the seconds from that answer to the last page of that website, the worst of all;
 * `problems`: what makes it a miss whatever the seconds are. Throws when the visitors did not see
 * enough to say anything.
 */
export function sumStops({ notes, stops, until }) {
  if (stops.length === 0) throw new Error('nothing was stopped');
  const memory = sum(notes, 'memoryBefore');
  if (memory < MEMORY_MIN) {
    throw new Error(
      `${memory} pages came out of the network's memory before the stop, not ${MEMORY_MIN}`,
    );
  }
  const unseen = notes.find(
    ({ gapMs, lastAt }) => Math.max(gapMs, until - lastAt) > GAP_MAX_S * 1000,
  );
  if (unseen) throw new Error(`nobody asked for ${unseen.key} for more than ${GAP_MAX_S} s`);

  const problems = [];
  const say = (count, words) => {
    if (count > 0) problems.push(`${count} ${words}`);
  };
  const stoppedAt = new Map(stops.map(({ site, at }) => [site, at]));
  const taken = notes.filter(({ site }) => stoppedAt.has(site));
  const going = notes.filter(({ site }) => !stoppedAt.has(site));

  const perSite = stops.map(({ site, at }) => {
    const own = taken.filter((n) => n.site === site);
    if (own.length === 0) throw new Error(`nobody asked for the stopped website ${site}`);
    if (until - at < STOP_MAX_S * 1000) throw new Error('the visitors stopped before the target');
    const last = Math.max(at, ...own.map((n) => n.lastPageAt ?? at));
    return (last - at) / 1000;
  });
  // Its last answer is the plain 404. Another one is none: nobody knows what stands there.
  say(taken.filter((n) => n.last === 'page').length, 'addresses were still a page at the end');
  say(
    taken.filter((n) => n.last !== 'page' && n.last !== 'off').length,
    'stopped addresses ended with an error',
  );
  say(sum(notes, 'notBefore'), 'answers before the stop were no page');
  say(sum(going, 'offs'), 'answers of websites that go on were a 404');
  say(sum(notes, 'others'), 'answers were errors');
  say(sum(notes, 'wrong'), "pages were another website's");
  say(sum(notes, 'stale'), 'answers were shown because the app failed');

  const sorted = perSite.toSorted((a, b) => a - b);
  return {
    worstS: round(sorted.at(-1)),
    middleS: round(sorted[Math.floor(sorted.length / 2)]),
    websites: stops.length,
    addresses: taken.length,
    pagesBefore: sum(notes, 'pagesBefore'),
    memoryBefore: memory,
    answers: sum(notes, 'pages') + sum(notes, 'offs') + sum(notes, 'others'),
    back: sum(taken, 'back'),
    goingWebsites: new Set(going.map(({ site }) => site)).size,
    goingPages: sum(going, 'pages'),
    problems,
  };
}

/**
 * The sums of the list. `calls`: `{ filter, ms, status, rows, wrong, cold }` in the order they were
 * asked: `wrong` counts rows that do not fit the filter, `cold` marks the first of its filter.
 */
export function sumList(calls) {
  if (calls.length !== LIST_CALLS) {
    throw new Error(`${calls.length} calls of the list, not ${LIST_CALLS}`);
  }
  const problems = [];
  const say = (count, words) => {
    if (count > 0) problems.push(`${count} ${words}`);
  };
  say(calls.filter(({ status }) => status !== 200).length, 'calls of the list failed');
  say(sum(calls, 'wrong'), 'rows of the list do not fit their filter');
  say(calls.filter(({ status, rows }) => status === 200 && rows === 0).length, 'pages were empty');
  const filters = [...new Set(calls.map(({ filter }) => filter))];
  const byFilter = filters.map((filter) => ({
    filter,
    ms: p95(calls.filter((call) => call.filter === filter).map(({ ms }) => ms)),
  }));
  const slowest = byFilter.toSorted((a, b) => b.ms - a.ms)[0];
  return {
    p95Ms: round(p95(calls.map(({ ms }) => ms))),
    mostMs: round(Math.max(...calls.map(({ ms }) => ms))),
    coldMs: round(Math.max(...calls.filter(({ cold }) => cold).map(({ ms }) => ms))),
    filters: filters.length,
    slowest: { filter: slowest.filter, ms: round(slowest.ms) },
    problems,
  };
}

const stopWords = (name, one) =>
  `${name}: last page ${one.worstS} s after the answer (middle ${one.middleS} s), ${one.websites} websites with ${one.addresses} addresses, ${one.pagesBefore} pages before it, ${one.memoryBefore} of them out of the network's memory, ${one.answers} answers in all, ${one.back} pages again after a 404`;

/** The answer to the runner from the sums of the parts that ran: `{ one, all, list }`. */
export function judge({ one, all, list }, { seconds, loadBefore }) {
  const parts = Object.entries({ one, all, list }).filter(([, part]) => part !== undefined);
  if (parts.length === 0) throw new Error('nothing was measured');
  const problems = parts.flatMap(([name, part]) => part.problems.map((p) => `${name}: ${p}`));
  const pass =
    problems.length === 0 &&
    [one, all].every((part) => part === undefined || part.worstS <= STOP_MAX_S) &&
    (list === undefined || list.p95Ms <= LIST_MAX_MS);
  const value = {};
  const reading = [];
  const detail = [];
  if (one) {
    value.oneS = one.worstS;
    reading.push(`one website stopped: last page after ${one.worstS} s`);
    detail.push(stopWords('one', one));
    detail.push(
      `the ${one.goingWebsites} websites beside them were served ${one.goingPages} pages`,
    );
  }
  if (all) {
    value.allS = all.worstS;
    reading.push(`all switched off: ${all.worstS} s`);
    detail.push(stopWords('all', all));
  }
  if (list) {
    value.listP95Ms = list.p95Ms;
    reading.push(`list of 10,000 p95 ${list.p95Ms} ms`);
    detail.push(
      `list: p95 ${list.p95Ms} ms over ${LIST_CALLS} calls, 4 at a time, ${list.filters} filters, slowest call ${list.mostMs} ms, slowest first call of a filter ${list.coldMs} ms, slowest filter ${list.slowest.filter} (p95 ${list.slowest.ms} ms)`,
    );
  }
  if (problems.length > 0) detail.push(`PROBLEMS: ${problems.join(', ')}`);
  detail.push(`load before the start ${loadBefore}, ${seconds} s in all`);
  return { value, pass, detail: detail.join('; '), reading: reading.join('; ') };
}
