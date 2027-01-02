// KWS9 (./kws9.mjs), part (d): does anything happen or get noted twice when a ticket is sent twice,
// at any endpoint of the door? `node --import tsx tools/kpi/sites/kws9-double.ts <json>` with
// `{ times }`, its environment pointed at the measurement's own database; prints
// `KWS9_DOUBLE <json>`.
//
// Every endpoint is reached through its driver (packages/server/test/sites/door/drivers.ts), so a
// line in `DOOR_RULES` without one ends the run. Each of the ways below, `times` for each endpoint:
//
//   after    the same ticket twice, one after the other
//   at once  the same ticket twice at once
//   press    a double press through the page's own script (`doorClient`)
//   other    a ticket of another endpoint, then the one the door gives in answer
//   crash    the door let the ticket through and the endpoint did nothing; the person presses again
//
// One case is one thing to do. It was done twice when its endpoint's own rows say so
// (`effects` of the driver), or when the door let one ticket of a rule `usedBy: 'door'` through
// twice: such an endpoint may do a thing again without a row that tells. It never got through when
// the rows do not have it, or its last sending was not answered well. And each ticket the door let
// through for such a rule has its mark in the door's table.
import { withConn } from '../../../packages/db/src/testing.ts';
import { openDoor, ticketAnswer } from '../../../packages/server/src/sites/door/index.ts';
import {
  type DoorDriver,
  DRIVERS,
  driverIssues,
  driverLists,
  type OpenDriver,
} from '../../../packages/server/test/sites/door/drivers.ts';
import {
  KEY,
  proofOf,
  sending,
  ticketOf,
} from '../../../packages/server/test/sites/door/support.ts';
import { doorClient } from '../../../packages/site/src/client/ticket.ts';
import { crashOnce } from './kws9-crash.ts';
import { withShortSum } from './kws9-sums.ts';

/**
 * Each lane has one case at a time, so the rows of a case are told apart, and for each way a site of
 * its own: all of a lane's cases at one site are more than an endpoint does for a site in an hour
 * (`perHour` of its driver), and what that limit refuses says nothing about a ticket sent twice.
 */
const LANES = 10;
/** A case counts at most so often at its site: each of two sendings, and a third for the repeat. */
const DONE_A_CASE = 2;
const PASSED_A_CASE = 3;
const WAYS = ['after', 'at once', 'press', 'other', 'crash'] as const;
type Way = (typeof WAYS)[number];
/** What was counted of one endpoint and way. */
interface Count {
  cases: number;
  twice: number;
  lost: number;
  /** How often the door said `repeat`. */
  repeats: number;
}

const { times } = JSON.parse(process.argv[2] ?? '{}') as { times: number };
process.env.SITES_SIGNING_KEY = KEY;
const issues = driverIssues();
if (issues.length > 0) throw new Error(`an endpoint nobody can send to: ${issues.join('; ')}`);
if (DRIVERS.length < 2) throw new Error('there is no other endpoint to send a ticket to');

const lists = driverLists();
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
let visitors = 0;
/** An address of its own for each case: the limits are not what is measured here. */
const newAddress = (): string => {
  visitors += 1;
  return `40.${visitors >> 16}.${(visitors >> 8) & 255}.${visitors & 255}`;
};
const idOf = (ticket: string): string =>
  JSON.parse(Buffer.from(ticket.split('.')[1] ?? '', 'base64url').toString())[1];

/** The tickets of `door` rules that were let through; each has to have its mark. */
const letThrough: string[] = [];

/** The case at each site that solved the door's own sums. */
const ownSums = new Map<OpenDriver, Case>();

/** One case at an endpoint: sends, and remembers what the door said to each ticket. */
class Case {
  readonly address = newAddress();
  readonly #opened = new Map<string, number>();
  repeats = 0;
  /** Whether the last sending of each strand was answered well by the endpoint. */
  through = true;
  constructor(
    readonly driver: DoorDriver,
    readonly to: OpenDriver,
  ) {}
  /**
   * What the endpoint answers, as this case's sender gets it. The first case at a site that is asked
   * for a sum solves those the door itself makes; every later one gets short ones (./kws9-sums.ts).
   */
  async #given(response: Response): Promise<Response> {
    if (response.headers.get('x-door') !== 'proof_needed') return response;
    if (!ownSums.has(this.to)) ownSums.set(this.to, this);
    return ownSums.get(this.to) === this ? response : withShortSum(response);
  }

  opened(ticket: string): void {
    if (this.driver.rule.usedBy !== 'door') return;
    const id = idOf(ticket);
    if (!this.#opened.has(id)) letThrough.push(id);
    this.#opened.set(id, (this.#opened.get(id) ?? 0) + 1);
  }
  /** One ticket opened the endpoint more than once. */
  get reopened(): boolean {
    return [...this.#opened.values()].some((n) => n > 1);
  }
  /** Sends as the page does; what the door said, or `done`. */
  async send(ticket: string): Promise<{ code: string; ticket?: string; repeat?: boolean }> {
    const post = (proof?: string) =>
      this.to.send(
        sending(this.to.site, {
          fields: { message: 'the same words', _more: '' },
          ticket,
          proof,
          place: this.to.place,
          ip: this.address,
          headers: { accept: 'application/json' },
        }),
      );
    let response = await this.#given(await post());
    if (response.headers.get('x-door') === 'proof_needed') {
      const { challenge } = (await response.json()) as { challenge: never };
      response = await post(await proofOf(challenge));
    }
    if (!response.headers.has('x-door')) {
      this.opened(ticket);
      return { code: response.ok ? 'done' : `status ${response.status}` };
    }
    const said = (await response.json()) as { code: string; ticket?: string; repeat?: boolean };
    if (said.repeat) this.repeats += 1;
    return said;
  }
  /** Goes on with the ticket of a `repeat`, as the page's script does. */
  async finish(said: Awaited<ReturnType<Case['send']>>): Promise<void> {
    const last = said.repeat && said.ticket ? await this.send(said.ticket) : said;
    if (last.code !== 'done') this.through = false;
  }
  /** The page's own script at this endpoint; `crashes`: its first sending ends behind the door. */
  client(crashes = false) {
    const { site, place } = this.to;
    const crash = crashes
      ? crashOnce(async (request) => {
          const ticket = String((await request.clone().formData()).get('_ticket'));
          const result = await openDoor(request, site, this.driver.rule, lists);
          if (result.ok) this.opened(ticket);
          return result;
        })
      : null;
    return doorClient({
      action: '/_s/form',
      door: this.driver.rule.name,
      place,
      // Its tickets are as old as a person's who typed for a while.
      wait: async () => {},
      fetch: async (input, init) => {
        const request = new Request(new URL(String(input), `https://${site.host}/contact`), init);
        if (request.method === 'GET') {
          return ticketAnswer(request, site, { ...lists, now: () => Date.now() - 5_000 });
        }
        request.headers.set('origin', `https://${site.host}`);
        request.headers.set('x-forwarded-for', this.address);
        const ticket = String(new URLSearchParams(String(init?.body)).get('_ticket'));
        const broken = await crash?.(request);
        if (broken) return this.#given(broken);
        const response = await this.#given(await this.to.send(request));
        if (!response.headers.has('x-door')) this.opened(ticket);
        else if (((await response.clone().json()) as { repeat?: boolean }).repeat)
          this.repeats += 1;
        return response;
      },
    });
  }
}

/** Presses the button of the page; whether the endpoint answered well. */
async function press(client: ReturnType<Case['client']>): Promise<boolean> {
  const answer = await client.send(new URLSearchParams({ message: 'the same words', _more: '' }));
  return answer.state === 'answered' && answer.response.ok;
}

const run: Record<Exclude<Way, 'other'>, (one: Case) => Promise<void>> = {
  async after(one) {
    const ticket = ticketOf(one.to.site, one.driver.rule, lists, 5_000, one.to.place);
    await one.finish(await one.send(ticket));
    await one.finish(await one.send(ticket));
  },
  async 'at once'(one) {
    const ticket = ticketOf(one.to.site, one.driver.rule, lists, 5_000, one.to.place);
    const said = await Promise.all([one.send(ticket), one.send(ticket)]);
    for (const each of said) await one.finish(each);
  },
  async press(one) {
    const client = one.client();
    const well = await Promise.all([press(client), press(client)]);
    one.through = well.every(Boolean);
  },
  async crash(one) {
    const client = one.client(true);
    const lost = await press(client).then(
      () => false,
      (error) => error instanceof TypeError,
    );
    if (!lost) throw new Error('the sending that was to crash was answered');
    one.through = await press(client);
  },
};

/** Throws when the cases of one way are more than a site may have: no such run measures the door. */
function checkLimits(
  { rule, perHour = Number.POSITIVE_INFINITY }: DoorDriver,
  cases: number,
): void {
  const most = Math.min(
    Math.floor(perHour / DONE_A_CASE),
    Math.floor(rule.perSite.max / PASSED_A_CASE),
  );
  if (cases > most)
    throw new Error(`"${rule.name}": ${cases} cases at a site, its limits hold ${most}`);
}

/** Closes every site, also after one that fails; then throws its error. */
async function closeAll(sites: OpenDriver[]): Promise<void> {
  const errors: unknown[] = [];
  for (const site of sites) await site.close().catch((error: unknown) => errors.push(error));
  if (errors.length > 0) throw errors[0];
}

async function lane(driver: DoorDriver, cases: number, first: number) {
  const sites: OpenDriver[] = [];
  let effects = 0;
  const newSite = async (): Promise<OpenDriver> => {
    const to = await driver.open();
    sites.push(to);
    effects = await to.effects();
    return to;
  };
  const counts = new Map<Way, Count>(
    WAYS.map((way) => [way, { cases: 0, twice: 0, lost: 0, repeats: 0 }]),
  );
  /** Counts what the rows have more than before the case. */
  const count = async (way: Way, one: Case): Promise<void> => {
    const now = await one.to.effects();
    const tally = counts.get(way) as Count;
    tally.cases += 1;
    tally.repeats += one.repeats;
    if (now - effects > 1 || one.reopened) tally.twice += 1;
    if (now - effects < 1 || !one.through) tally.lost += 1;
    effects = now;
  };
  try {
    for (const way of ['after', 'at once', 'press', 'crash'] as const) {
      const to = await newSite();
      for (let i = 0; i < cases; i += 1) {
        const one = new Case(driver, to);
        await run[way](one);
        await count(way, one);
      }
      // Each case takes one of the site's trust at least, so more cases than that meet a sum.
      if (cases > driver.rule.proofAfter && !ownSums.has(to)) {
        throw new Error(`"${driver.rule.name}", ${way}: nobody solved a sum of the door's own`);
      }
    }
    // The tickets of the others, each for this very site and place. First none may do anything;
    // the ones the door gives in answer wait their two seconds together.
    const to = await newSite();
    const others = DRIVERS.filter((other) => other !== driver);
    const asked: { one: Case; ticket: string }[] = [];
    for (let i = 0; i < cases; i += 1) {
      const { rule } = others[(first + i) % others.length] as DoorDriver;
      const one = new Case(driver, to);
      const said = await one.send(ticketOf(to.site, rule, lists, 5_000, to.place));
      if (said.repeat || said.code !== 'confirm') one.through = false;
      asked.push({ one, ticket: said.ticket ?? '' });
    }
    const opened = (await to.effects()) - effects;
    effects += opened;
    (counts.get('other') as Count).twice += opened;
    await wait(2_050);
    for (const { one, ticket } of asked) {
      if (one.through) await one.finish(await one.send(ticket));
      await count('other', one);
    }
  } finally {
    await closeAll(sites);
  }
  return counts;
}

// Before the first case: a wrong number ends the run at once.
for (const driver of DRIVERS) checkLimits(driver, Math.ceil(times / LANES));
const endpoints: { name: string; usedBy: string; ways: Record<string, Count> }[] = [];
for (const driver of DRIVERS) {
  const shares = Array.from({ length: LANES }, (_, i) => ({
    cases: Math.floor(times / LANES) + (i < times % LANES ? 1 : 0),
    first: i * Math.ceil(times / LANES),
  }));
  const lanes = await Promise.all(shares.map(({ cases, first }) => lane(driver, cases, first)));
  const ways = Object.fromEntries(
    WAYS.map((way) => {
      const sum: Count = { cases: 0, twice: 0, lost: 0, repeats: 0 };
      for (const counts of lanes) {
        const { cases, twice, lost, repeats } = counts.get(way) as Count;
        sum.cases += cases;
        sum.twice += twice;
        sum.lost += lost;
        sum.repeats += repeats;
      }
      return [way, sum];
    }),
  );
  endpoints.push({ name: driver.rule.name, usedBy: driver.rule.usedBy, ways });
}
const [{ n: marks } = { n: 0 }] = await withConn('migrator', 'platform', (c) =>
  c.query<{ n: number }>(
    'select count(*)::int as n from platform.door_marks where key = any($1::text[])',
    [letThrough],
  ),
);
const result = { times, endpoints, unmarked: letThrough.length - marks };
console.log(`KWS9_DOUBLE ${JSON.stringify(result)}`);
process.exit(0);
