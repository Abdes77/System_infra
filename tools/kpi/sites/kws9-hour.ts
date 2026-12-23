// KWS9 (./kws9.mjs), the simulated hour at one site: 200 people, 10,000 sendings straight to the
// address, 10,000 by programs without a browser and an office behind the address of one of them.
import { doorClient } from '../../../packages/server/src/sites/door/browser/ticket.ts';
import {
  type DoorDeps,
  type DoorRule,
  type SiteRef,
  type TicketPlace,
  ticketAnswer,
} from '../../../packages/server/src/sites/door/index.ts';
import {
  challenged,
  confirmed,
  encoded,
  proofOf,
  type Sending,
  sending,
  ticketOf,
} from '../../../packages/server/test/sites/door/support.ts';
import type { newClock } from './kws9-clock.mjs';
import { type Answer, type Endpoint, newFetch } from './kws9-door.ts';
import { HOUR, lastWords, type planOf, wordsOf } from './kws9-plan.mjs';

type Plan = ReturnType<typeof planOf>;
type Person = Plan['people'][number];
type Straight = Plan['straight'][number];
type Program = Plan['programs'][number];

const DAY_OLD = 25 * HOUR;

export interface Hour {
  clock: ReturnType<typeof newClock>;
  deps: DoorDeps;
  site: SiteRef;
  /** The rule of the endpoint. */
  rule: DoorRule;
  /** Another site of the tenant and a site of another tenant, on the same host. */
  otherSite: SiteRef;
  otherTenant: SiteRef;
  place: TicketPlace;
  endpoint: Endpoint;
}
/** How often each group got each answer, and how many of each group sent. */
export type Tally = Record<string, Record<string, number>>;

export async function runHour(hour: Hour, plan: Plan): Promise<{ made: Tally; answers: Tally }> {
  const { clock, deps, site, rule, place, endpoint } = hour;
  const made: Tally = {};
  const answers: Tally = {};
  const count = (tally: Tally, group: string, what: string): void => {
    tally[group] ??= {};
    tally[group][what] = (tally[group][what] ?? 0) + 1;
  };
  /** One sending to the address, under way on the clock until it is answered. */
  const post = async (group: string, request: Request): Promise<Answer> => {
    const answer = await clock.during(() => endpoint(request));
    count(answers, group, answer.code);
    return answer;
  };

  /** A person whose page has the script. `lost`: the door has the sending, its answer is lost. */
  const withScript = async (person: Person, group: string): Promise<void> => {
    const { id, kind, address } = person;
    let lost = kind === 'repeat' || kind === 'correction';
    let aged = kind === 'old';
    /** The sums under way, two after a double click. */
    const solving: (() => void)[] = [];
    const client = doorClient({
      action: '/_s/form',
      door: rule.name,
      place,
      now: clock.now,
      wait: clock.wait,
      fetch: async (input, init) => {
        if (init?.method === 'POST') solving.shift()?.();
        // The page was opened 25 hours ago on a device that then slept: its clock stood still.
        const at = aged && !init?.method ? { ...deps, now: () => clock.now() - DAY_OLD } : deps;
        if (!init?.method) aged = false;
        const request = newFetch({ site, deps: at, endpoint, address });
        const response = await clock.during(() => request(input, init));
        if (init?.method !== 'POST') return response;
        count(answers, group, response.headers.get('x-door') ?? 'stored');
        if (lost) {
          lost = false;
          throw new TypeError('Failed to fetch');
        }
        // The clock waits for the sum as it does for the door.
        if (response.headers.get('x-door') === 'proof_needed') solving.push(clock.begin());
        return response;
      },
    });
    const say = async (words: string): Promise<void> => {
      try {
        const values = new URLSearchParams({ who: id, message: words, _more: '' });
        const answer = await client.send(values);
        // The script gives up: the browser submits the form the ordinary way.
        if (answer.state === 'plain') await withoutScript({ ...person, kind: 'simple' }, group);
      } catch (error) {
        if (!(error instanceof TypeError && error.message === 'Failed to fetch')) throw error;
      } finally {
        for (const end of solving.splice(0)) end();
      }
    };
    client.touch();
    await clock.wait(person.typing);
    if (kind === 'double') await Promise.all([say(wordsOf(id)), say(wordsOf(id))]);
    else await say(wordsOf(id));
    if (kind === 'repeat' || kind === 'correction') {
      await clock.wait(person.later);
      await say(lastWords(person));
    }
  };

  /** A person without script: the form, then the page with the button until it is not shown again. */
  const withoutScript = async (person: Person, group: string): Promise<void> => {
    const { id, kind, address: ip } = person;
    const submit = (words: string, ticket?: string): Promise<Answer> => {
      const fields = { who: id, message: words, _more: '' };
      return post(group, sending(site, { fields, ip, place, ticket }));
    };
    const say = async (words: string, first: (words: string) => Promise<Answer>) => {
      let answer = await first(words);
      let last: () => Promise<Answer> = () => first(words);
      for (let press = 0; answer.code === 'confirm' && press < 6; press += 1) {
        const ticket = confirmed(answer as never);
        await clock.wait(person.presses[Math.min(press, person.presses.length - 1)] ?? 3_000);
        last = () => submit(words, ticket);
        answer = await (kind === 'double'
          ? Promise.all([last(), last()]).then(([, b]) => b)
          : last());
      }
      return last;
    };
    await clock.wait(person.typing);
    const first = async (words: string): Promise<Answer> => {
      if (kind !== 'old') return submit(words);
      // The page with the button was left open for 25 hours; its ticket is over, of whatever kind.
      const ticket = ticketOf(site, rule, deps, DAY_OLD, place);
      return { ok: false, status: 200, code: 'confirm', ticket, repeat: false, place, body: {} };
    };
    const again = await say(wordsOf(id), first);
    if (kind !== 'repeat' && kind !== 'correction') return;
    // The answer to the last press never came: the same button again, or the form with other words.
    await clock.wait(person.later);
    if (kind === 'repeat') await again();
    else await say(lastWords(person), submit);
  };

  const straight = async (one: Straight): Promise<void> => {
    count(made, 'straight', one.kind);
    await post(`straight ${one.kind}`, straightRequest(hour, one));
  };

  /** Per address, the sendings that were stored and the ticket each went out with. */
  const used = new Map<string, { ticket: string; fields: Record<string, string> }[]>();
  const fetched = async (): Promise<string> => {
    const { versionId: version, pageKey: page, sectionId: section } = place;
    const asked = new URLSearchParams({ for: rule.name, version, page, section });
    const url = `https://${site.host}/_s/ticket?${asked}`;
    const body = (await ticketAnswer(new Request(url), site, deps).json()) as { ticket: string };
    return body.ticket;
  };
  /** A sum somebody solved for a ticket that nobody else uses; it holds for 10 minutes. */
  let shared: { until: number; proof: Promise<string> } | undefined;
  const othersProof = async (one: Program): Promise<string | undefined> => {
    if (shared === undefined || shared.until < clock.now()) {
      const ticket = await fetched();
      await clock.wait(2_100);
      const fields = { who: one.id, message: wordsOf(one.id) };
      const request = sending(site, { fields, ticket, place, ip: one.address });
      const answer = await post('programs', request);
      if (answer.code !== 'proof_needed') return undefined;
      shared = {
        until: clock.now() + 5 * 60_000,
        proof: clock.during(() => proofOf(challenged(answer as never))),
      };
    }
    return shared.proof;
  };
  const program = async (one: Program): Promise<void> => {
    count(made, 'programs', one.kind);
    const { id, address: ip } = one;
    const fields = { who: id, message: wordsOf(id), _more: '' };
    const send = (over: Sending) => post('programs', sending(site, { fields, ip, place, ...over }));
    const keep = (ticket: string, answer: Answer): void => {
      if (answer.code !== 'stored') return;
      const list = used.get(ip) ?? [];
      list.push({ ticket, fields });
      used.set(ip, list);
    };
    /** As if without script: the form, a pause, the button. */
    const asPlain = async (): Promise<void> => {
      const page = await send({});
      if (page.code !== 'confirm') return;
      const ticket = confirmed(page as never);
      await clock.wait(one.wait);
      keep(ticket, await send({ ticket }));
    };

    const old = used.get(ip) ?? [];
    const before = old[one.variant % Math.max(1, old.length)];
    if (one.kind === 'reuse' && before) {
      await clock.wait(one.wait);
      await send({ ticket: before.ticket, ...(one.sameWords ? { fields: before.fields } : {}) });
      return;
    }
    if (one.from === 'confirm') return asPlain();
    const ticket = await fetched();
    await clock.wait(one.wait);
    const answer = await send({ ticket });
    keep(ticket, answer);
    if (answer.code !== 'proof_needed') return;
    if (one.kind === 'again') return asPlain();
    if (one.kind !== 'garbage') return;
    const { challenge } = answer as { challenge: unknown };
    const madeUp = [
      'x'.repeat(300),
      encoded({ challenge, solution: { counter: 200, derivedKey: '0'.repeat(64) } }),
      encoded({ challenge: null, solution: true }),
    ][one.variant];
    const others = one.othersProof ? await othersProof(one) : undefined;
    await send({ ticket, proof: others ?? madeUp });
  };

  const human = (group: string) => (person: Person) => ({
    at: person.at,
    run: () => {
      count(made, group, person.script ? 'script' : 'plain');
      return person.script ? withScript(person, group) : withoutScript(person, group);
    },
  });
  await clock.play([
    ...plan.people.map(human('people')),
    ...plan.office.map(human('office')),
    ...plan.straight.map((one) => ({ at: one.at, run: () => straight(one) })),
    ...plan.programs.map((one) => ({ at: one.at, run: () => program(one) })),
  ]);
  return { made, answers };
}

/**
 * The request of one of (a). `good`, for the control: built the same way, with the right value in
 * place of the one that makes it wrong.
 */
export function straightRequest(hour: Hour, one: Straight, good = false): Request {
  const { deps, site, rule, otherSite, otherTenant, place } = hour;
  const { kind, variant } = one;
  const at = (where: SiteRef, age = 5_000, over: DoorDeps = deps) =>
    ticketOf(where, rule, over, age, place);
  const fields = { who: one.id, message: wordsOf(one.id), _more: '' };
  const over: Sending = { fields, ip: one.address, ...(one.withPlace ? { place } : {}) };
  switch (kind) {
    case 'no-ticket':
      return sending(site, { fields, ip: one.address, ...(good ? { ticket: at(site) } : {}) });
    case 'no-ticket-with-place':
      return sending(site, { ...over, place, ...(good ? { ticket: at(site) } : {}) });
    case 'made-up': {
      const [version, payload = '', mac = ''] = at(site).split('.');
      const values = JSON.parse(Buffer.from(payload, 'base64url').toString()) as unknown[];
      const issuedAt = good ? values[4] : 1;
      const altered = Buffer.from(JSON.stringify(values.with(4, issuedAt))).toString('base64url');
      const tickets = [
        `${version}.${altered}.${mac}`,
        `${version}.${payload}.${'A'.repeat(43)}`,
        one.id,
      ];
      return sending(site, { ...over, ticket: tickets[good ? 0 : variant] });
    }
    case 'other-key': {
      const env = { SITES_SIGNING_KEY: 'another-key-of-the-same-length-0123456789' };
      const other = { ...deps, env } as DoorDeps;
      return sending(site, { ...over, ticket: at(site, 5_000, good ? deps : other) });
    }
    case 'other-site':
      return sending(site, { ...over, ticket: at(good ? site : otherSite) });
    case 'other-tenant':
      return sending(site, { ...over, ticket: at(good ? site : otherTenant) });
    case 'old': {
      const hours = good ? 23 : ([24.01, 25, 240][variant] ?? 25);
      return sending(site, { ...over, ticket: at(site, hours * HOUR) });
    }
    case 'wrong-origin': {
      const wrong = ['https://robot.example', 'null', `https://${site.host}.robot.example`];
      const origin = good ? `https://${site.host}` : (wrong[variant] ?? 'null');
      return sending(site, { ...over, ticket: at(site), headers: { origin } });
    }
    case 'wrong-method': {
      const request = sending(site, { ...over, ticket: at(site) });
      const { headers, body } = request;
      const method = good ? 'POST' : (['PUT', 'PATCH', 'GET'][variant] ?? 'PUT');
      if (method === 'GET') return new Request(request.url, { method, headers });
      return new Request(request.url, { method, headers, body, duplex: 'half' } as RequestInit);
    }
    case 'wrong-type': {
      const wrong = ['application/json', 'text/plain', 'multipart/form-data; boundary=x'];
      const right = 'application/x-www-form-urlencoded';
      const headers = { 'content-type': good ? right : (wrong[variant] ?? 'text/plain') };
      return sending(site, { ...over, ticket: at(site), headers });
    }
    case 'trap':
      return sending(site, {
        ...over,
        fields: { ...fields, _more: good ? '' : 'x' },
        ticket: at(site),
      });
    default:
      throw new Error(`unknown kind "${kind}"`);
  }
}
