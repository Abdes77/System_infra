// KWS11 (./kws11.mjs): answers that cross each other. Two pages with one jar of cookies, answers that
// overtake each other, come twice, get lost or arrive an hour late, one form sent with two answers, a
// no while something waits to be told, somebody who was not asked and is then seen where the law
// asks, and a yes before and after a signal. Each is a visit of its own, and the end is always the
// last answer of the person.
import { cleanVisits } from '../../../packages/server/src/sites/visits/keep.ts';
import { context } from '../../../packages/server/test/sites/visits/fold-support.ts';
import { type App, type Fate, type Sent, VISITOR } from './kws11-browser.ts';
import * as plain from './kws11-plain.ts';
import {
  type Countries,
  type HostKey,
  type Place,
  pick,
  placeOf,
  type Random,
  randomFor,
  type Signal,
  type What,
} from './kws11-plan.ts';
import type { Tally } from './kws11-tally.ts';
import { forge, runFold, Walk } from './kws11-visits.ts';
import type { Lane } from './kws11-world.ts';

const HOUR = 3_600_000;
/** Around the days on which an answer runs out, and whether the question may be there then. */
const CALENDAR: readonly [What, number][] = [
  ['none', 181],
  ['none', 182],
  ['none', 183],
  ['neither', 182],
  ['all', 364],
  ['stats', 364],
  ['all', 365],
];
const SE: Place = { country: 'SE', proxy: null, forged: {} };
const US: Place = { country: 'US', proxy: null, forged: {} };
const YES = ['all', 'stats'] as const;
const NO = ['none', 'ads', 'neither'] as const;

interface Scene {
  random: Random;
  countries: Countries;
  start(nature?: { place?: Place; signal?: Signal; host?: HostKey; locks?: boolean }): Walk;
}
type Order = (scene: Scene) => Promise<Walk>;

const isAnswer = ({ method, path }: Sent): boolean => method === 'POST' && path.startsWith('/_s/c');
/** Gives the next answers that leave these fates, one after the other. */
function fates(walk: Walk, ...list: (Fate | undefined)[]): void {
  walk.device.fate = (sent) => (isAnswer(sent) ? list.shift() : undefined);
}
/** Presses a button on a page without waiting for what comes of it. */
function press(walk: Walk, at: number, what: What): void {
  const page = walk.pages[at];
  if (page === undefined) throw new Error(`there is no page ${at}`);
  walk.says(what, page);
  page.press(what);
}

/** Two pages answer before either has a reply, and the replies come whenever they like. */
const twoPages: Order = async ({ random, start, countries }) => {
  const walk = start({ place: placeOf(random, countries) });
  const { device } = walk;
  await walk.open(0, null, true);
  await walk.open(1);
  // Half of them have a visitor already.
  if (random() < 0.5) await walk.answer(pick(random, [...YES, 'none']));
  const times = (): Fate => ({
    late: Math.floor(random() * 3) * 900,
    slow: Math.floor(random() * 4) * 700,
  });
  fates(walk, times(), times(), times(), times());
  const count = 2 + Math.floor(random() * 2);
  for (let i = 0; i < count; i += 1) {
    press(walk, i % 2, pick(random, [...YES, ...NO]));
    await device.pass(pick(random, [0, 50, 2_200, 2_900]));
  }
  await device.pass(90_000);
  fates(walk);
  // A page that could not save says so; then the person presses once more.
  const last = walk.pages[(count - 1) % 2];
  if (last?.saysLater && walk.said) await walk.answer(walk.said.what, last);
  walk.ends();
  return walk;
};

/** The same answer reaches the server again, at once or an hour later, after the other one. */
const repeated: Order = async ({ random, start }) => {
  const walk = start({ place: pick(random, [SE, US]) });
  await walk.open(0, null, true);
  const again = pick(random, [0, 500, 20_000, HOUR]);
  fates(walk, { again }, random() < 0.5 ? { again } : undefined);
  await walk.answer(pick(random, [...YES, ...NO]));
  await walk.answer(pick(random, [...YES, ...NO]));
  fates(walk);
  await walk.device.pass(2 * HOUR);
  walk.ends();
  return walk;
};

/** The server did it and nobody was told. The person presses the same once more, or something else. */
const lost: Order = async ({ random, start }) => {
  const walk = start({ place: pick(random, [SE, US]) });
  await walk.open(0, null, true);
  const known = random() < 0.5;
  if (known) await walk.answer('stats');
  const first = pick<What>(random, [...YES, ...NO]);
  fates(walk, { lost: true });
  press(walk, 0, first);
  await walk.device.pass(4_000);
  fates(walk);
  await walk.answer(random() < 0.5 ? first : pick(random, [...YES, ...NO]));
  // The yes may have made a visitor whom only its ticket knew.
  walk.orphans = !known && !walk.hadVisitor;
  return walk;
};

/** A yes that is an hour on its way, and a later answer that was faster. */
const late: Order = async ({ random, start }) => {
  const walk = start({ place: pick(random, [SE, US]) });
  const { device } = walk;
  await walk.open(0, null, true);
  await walk.open(1);
  const known = random() < 0.5;
  if (known) await walk.answer('stats');
  fates(walk, { late: HOUR });
  press(walk, 0, pick(random, YES));
  // The page gives up after 20 seconds.
  await device.pass(25_000);
  fates(walk);
  await walk.answer(pick(random, NO), walk.pages[1]);
  await device.pass(2 * HOUR);
  walk.ends();
  // Who had a visitor sent its cookie along, and then the server knows that it was taken back.
  walk.orphans = !known && walk.said?.by === 'hand' && !walk.hadVisitor;
  return walk;
};

/**
 * The other way round: a refusal that is an hour on its way takes back what was allowed meanwhile,
 * for the server cannot know that it is the older one. This ends on the side of the refusal, and is
 * told and not counted; what is counted is that the browser then learns of it and nothing is left.
 */
const lateRefusal: Order = async ({ random, start }) => {
  const walk = start({ place: SE });
  const { device } = walk;
  await walk.open(0, null, true);
  await walk.open(1);
  await walk.answer('stats');
  fates(walk, { late: HOUR });
  press(walk, 0, pick(random, NO));
  await device.pass(25_000);
  fates(walk);
  await walk.answer('all', walk.pages[1]);
  await walk.check();
  await device.pass(2 * HOUR);
  walk.tally.saw('lateRefusals');
  // The next page tells of its view once, and hears that everything was taken back.
  await walk.open(2);
  walk.said = { what: 'none', by: 'hand', over: false, at: device.clock.now };
  walk.ends();
  return walk;
};

/** One form with a ticket, sent with one answer and, after Back, with another. */
const oneForm: Order = async ({ random, start }) => {
  const walk = start({ place: pick(random, [SE, US]), signal: pick(random, ['no', 'header']) });
  const { device } = walk;
  const [first, second] = pick<[What, What]>(random, [
    ['none', 'all'],
    ['all', 'none'],
    ['all', 'stats'],
    ['stats', 'all'],
    ['stats', 'none'],
  ]);
  // The door gives the ticket with the button that asks whether it was meant.
  const asked = await plain.send(device, await plain.fill(device, first));
  if (asked.end !== 'confirm') throw new Error(`the door said ${asked.end}`);
  const form = (what: What): URLSearchParams => {
    const body = new URLSearchParams(asked.body);
    const [button, boxes] = plain.buttonOf(what);
    for (const name of ['stats', 'ads']) body.delete(name);
    for (const name of boxes) body.set(name, '1');
    body.set('what', button);
    return body;
  };
  // The yes is stored, and its reply never arrives.
  fates(walk, first !== 'none' || random() < 0.5 ? { lost: true } : undefined);
  walk.says(first);
  await plain.send(device, form(first)).catch(() => {});
  fates(walk);
  await device.pass(random() < 0.5 ? 2_000 : HOUR);
  walk.says(second);
  let sent = await plain.send(device, form(second));
  for (let presses = 0; presses < 6 && sent.end !== 'saved'; presses += 1) {
    if (sent.end === 'confirm') sent = await plain.send(device, sent.body);
    else if (sent.end === 'again') {
      const body = plain.fieldsOf(sent.page, ...plain.buttonOf(second));
      if (body === null) throw new Error('the page that asks again has no such button');
      sent = await plain.send(device, body);
    } else {
      walk.says(second);
      await plain.answer(device, second);
      break;
    }
  }
  walk.ends();
  // The yes that nobody heard made a visitor, the changed one another. Only one made by our script is
  // taken by the hourly pass, so this one stays until it is 400 days old: told, not counted. It has no
  // landing address and no visit, and no browser has its cookie.
  if (first !== 'none' && second !== 'none') {
    walk.strays = 1;
    walk.tally.saw('strays');
  }
  return walk;
};

/** Something waits to be told in one page, and the other says no. */
const waiting: Order = async ({ random, start }) => {
  const walk = start({ place: pick(random, [SE, US]) });
  const { device } = walk;
  await walk.open(0, null, true);
  await walk.answer('all');
  await walk.open(1);
  const [one] = walk.pages;
  one?.hide(false);
  one?.read();
  await device.pass(1_100);
  await walk.check();
  await walk.answer(pick(random, NO));
  one?.read();
  await device.pass(300);
  for (const page of walk.pages) page.leave();
  await device.pass(1_000);
  if (random() < 0.5) {
    one?.comeBack();
    await device.pass(2_000);
    one?.read();
    one?.leave();
  }
  return walk;
};

/** Nobody asked, and then the same browser is where the law asks: silent until "where" answered. */
const moved: Order = async ({ random, start, countries }) => {
  const walk = start({ place: US });
  const { device } = walk;
  await walk.open(0, null, true);
  await walk.check();
  walk.page?.leave();
  await device.pass(100);
  const code = pick(random, countries.asks);
  device.nature.place = random() < 0.7 ? { ...SE, country: code } : { ...US, proxy: 'cf-ray' };
  const slow = pick(random, [0, 1_000, 4_000]);
  let where = 0;
  device.fate = ({ path, method }) => {
    if (path === '/_s/where') {
      where += 1;
      return { slow };
    }
    if (method === 'POST' && where === 0)
      walk.miss('unallowed', `${path} before "where" was asked`);
    return undefined;
  };
  const page = walk.page;
  walk.patience = slow;
  await walk.open(1);
  if (where === 0) walk.miss('unallowed', 'nobody asked where this is');
  walk.page?.read();
  walk.page?.hide();
  walk.page?.hide(false);
  await device.pass(3_000);
  if (walk.page?.asks !== true) walk.miss('missing', 'no question where the law asks');
  // And so for a page that comes back from the browser's memory.
  page?.comeBack();
  await device.pass(slow + 1_500);
  await walk.check();
  // The cookie a script can write says yes; the row says that nobody was asked.
  await forge(walk, 'readable-cookie');
  await walk.check();
  fates(walk);
  await walk.answer(pick(random, [...YES, ...NO]));
  return walk;
};

/** A yes from before the signal ends with it; one by hand after it stays, until it is taken back. */
const signalled: Order = async ({ random, start }) => {
  const walk = start({ place: pick(random, [SE, US]) });
  const { device } = walk;
  await walk.open(0, null, true);
  await walk.answer(pick(random, YES));
  await walk.check();
  device.nature.signal = pick(random, ['both', 'script']);
  await walk.open(1);
  await walk.check();
  if (walk.said?.what !== 'none') walk.miss('unallowed', 'a yes from before the signal goes on');
  await walk.answer(pick(random, YES));
  await walk.check();
  await walk.open(2);
  await walk.check();
  const then = pick(random, ['no', 'without the signal', 'nothing'] as const);
  if (then === 'nothing') return walk;
  if (then === 'no') await walk.answer(pick(random, NO));
  else device.nature.signal = 'no';
  await walk.open(0);
  return walk;
};

/**
 * A refusal only the server hears of, after a yes: the script goes on telling, for it cannot know, and
 * the server keeps none of it and knows nobody; until a yes by hand over it.
 */
const heardByServer: Order = async ({ random, start }) => {
  const walk = start({ place: pick(random, [SE, US]) });
  const { device } = walk;
  await walk.open(0, null, true);
  await walk.answer(pick(random, YES));
  walk.page?.leave();
  await device.pass(50);
  await walk.check();
  device.nature.signal = 'header';
  walk.quiet(true);
  await walk.open(1);
  walk.page?.read();
  walk.page?.hide();
  await walk.check();
  await walk.leads('lead', false);
  await walk.leads('signup', false);
  await walk.check();
  if (random() < 0.5) return walk;
  walk.quiet(false);
  await walk.answer(pick(random, [...YES, 'none']));
  await walk.check();
  await walk.open(2);
  return walk;
};

/**
 * Statistics alone, and the whole address all the same: our script cuts it before it is sent, and the
 * server cuts it again, in the answer as in each message.
 */
const moreThanAllowed: Order = async ({ random, start }) => {
  const walk = start({ place: pick(random, [SE, US]) });
  const { device } = walk;
  const whole = {
    from: `/offer?utm_source=kws11&gclid=${walk.click}`,
    ref: `https://news.example.test/${walk.click}`,
  };
  const body = await plain.fill(device, 'stats');
  for (const [name, value] of Object.entries(whole)) body.set(name, value);
  walk.says('stats');
  let sent = await plain.send(device, body);
  for (let presses = 0; presses < 4 && sent.end === 'confirm'; presses += 1) {
    sent = await plain.send(device, sent.body);
  }
  walk.ends();
  await walk.check();
  await walk.tells(whole);
  await walk.check();
  if (random() < 0.5) await walk.fold();
  return walk;
};

/** An answer, and a visit just before or just after it has run out; `open` looks at the question. */
const calendar: Order = async ({ random, start }) => {
  const walk = start({ place: SE });
  await walk.open(0, null, true);
  const [what, days] = pick(random, CALENDAR);
  await walk.answer(what);
  await walk.check();
  await walk.wait(days);
  await walk.open(1);
  return walk;
};

/** A refusal with the field that only makes a yes what it is; no page of ours sends the two. */
const refusalWithSignal: Order = async ({ random, start }) => {
  const walk = start({ place: pick(random, [SE, US]), signal: pick(random, ['no', 'header']) });
  const { device } = walk;
  if (random() < 0.7) await walk.answerPlain(pick(random, YES));
  await walk.check();
  const body = await plain.fill(device, pick(random, NO));
  body.set('signal', '1');
  walk.says('none');
  let sent = await plain.send(device, body);
  for (let presses = 0; presses < 4 && sent.end === 'confirm'; presses += 1) {
    sent = await plain.send(device, sent.body);
  }
  if (sent.end !== 'saved') walk.miss('last', `a refusal with the field "signal": ${sent.end}`);
  walk.ends();
  return walk;
};

/** In turn, so that each comes as often as the others. */
export const ORDERS: Readonly<Record<string, Order>> = {
  twoPages,
  repeated,
  lost,
  late,
  lateRefusal,
  oneForm,
  waiting,
  moved,
  signalled,
  refusalWithSignal,
  moreThanAllowed,
  calendar,
  heardByServer,
};

/**
 * Takes the visitors whom no browser ever knew: of a yes whose reply nobody heard, which the hourly
 * pass removes when they are an hour old. Until then they are told, not counted.
 */
async function pass(walk: Walk): Promise<void> {
  const { site, device } = walk;
  const token = device.cookie(VISITOR);
  const before = walk.rows.size;
  await cleanVisits(context(site.t), { now: new Date(Date.now() + 2 * HOUR) });
  if (token === undefined && before > 0) walk.tally.saw('orphans');
  walk.orphans = false;
}

/** One order; the number of the visit says which. */
export async function order(
  lane: Lane,
  app: App,
  tally: Tally,
  seed: number,
  n: number,
  countries: Countries,
  names: readonly string[] = Object.keys(ORDERS),
): Promise<void> {
  const random = randomFor(seed, n);
  const name = names[n % names.length] ?? '';
  let walk: Walk | undefined;
  tally.saw('orders');
  const start: Scene['start'] = (nature = {}) => {
    walk = new Walk(lane, app, tally, n, {
      host: pick(random, ['a1', 'a2', 'b1'] as const),
      place: SE,
      signal: 'no',
      skew: 0,
      ...nature,
    });
    return walk;
  };
  try {
    const done = await (ORDERS[name] as Order)({ random, countries, start });
    await done.check();
    if (done.orphans) {
      await pass(done);
      await done.check();
    }
    if (random() < 0.3) await runFold(done.site, tally);
  } catch (error) {
    const said = error instanceof Error ? (error.stack ?? error.message) : String(error);
    tally.miss('broken', `visit ${n}, ${name}: ${said.slice(0, 500)}`);
  }
  await walk?.end();
}
