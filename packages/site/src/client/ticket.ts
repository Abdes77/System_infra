// The script's part of the door (Q45.1801 to Q45.1803): runs in the visitor's browser and is
// bundled into the script of the pages, so it imports nothing of the server (`TicketPlace` is its
// own copy of the door's type). It has no DOM code. The caller, the form's script:
// - fills `door` with the name of the endpoint's rule, and `place` from the page: `<body>` carries
//   `data-version` and `data-page`, and the section of the form has its own id;
// - calls `touch` when a field is first touched, so that the ticket is old enough when the person
//   is done, and `send` with the fields of the form, the empty trap field among them;
// - submits the form the ordinary way for `plain`: nothing was stored, and the door then asks on a
//   page of its own;
// - tells the person to try again when `send` rejects: no answer came, and what was sent may be
//   stored. The same words then go out with the same ticket, so they are never stored twice: the
//   door tells an endpoint that uses its tickets up `repeat`, and `send` goes on by itself with
//   the ticket of that answer, which still names the first one.
import { type Challenge, solveChallenge } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/web/pbkdf2';

/** Where on the site a sending belongs: the door's `TicketPlace`. */
export interface TicketPlace {
  versionId: string;
  pageKey: string;
  sectionId: string;
}

export interface DoorClient {
  /** Fetches a ticket unless there is one or one is on its way. */
  touch(): void;
  send(values: URLSearchParams): Promise<DoorAnswer>;
}
export type DoorAnswer =
  /** The endpoint's own answer, good or bad, its body unread. */
  | { state: 'answered'; response: Response }
  | { state: 'refused'; code: string }
  /** Submit the form the ordinary way. */
  | { state: 'plain' };

interface Held {
  text: string;
  /** When it arrived, so never before it was issued. */
  at: number;
  /** The words it goes out with, or went. */
  sent?: string;
  /** Made for a used one, so the door takes it at once. */
  ready?: boolean;
}

/** The door wants 2 seconds and at most 24 hours. */
const MIN_AGE_MS = 2_100;
const MAX_AGE_MS = 23 * 60 * 60 * 1000;
const TICKET_MS = 10_000;

export function doorClient(options: {
  action: string;
  /** The name of the endpoint's rule: its tickets open nothing else. */
  door: string;
  place: TicketPlace;
  fetch: typeof fetch;
  ticketUrl?: string;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
}): DoorClient {
  const {
    action,
    door,
    place,
    // Called by its own name: a browser refuses `options.fetch()`.
    fetch: request,
    ticketUrl = '/_s/ticket',
    now = Date.now,
    wait = (ms) => new Promise((done) => setTimeout(done, ms)),
  } = options;
  const { versionId: version, pageKey: page, sectionId: section } = place;
  let held: Held | undefined;
  let asked: Promise<Held | undefined> | undefined;

  const ask = async (): Promise<Held | undefined> => {
    try {
      const response = await request(
        `${ticketUrl}?${new URLSearchParams({ for: door, version, page, section })}`,
        { signal: AbortSignal.timeout(TICKET_MS) },
      );
      const { ticket } = await response.json();
      return ticket ? { text: ticket, at: now() } : undefined;
    } catch {
      return undefined;
    }
  };
  /** A new ticket, the one already on its way if there is one. */
  const fresh = (): Promise<Held | undefined> => {
    asked ??= ask().then((ticket) => {
      asked = undefined;
      held = ticket;
      return ticket;
    });
    return asked;
  };
  const kept = (): Held | undefined => (held && now() - held.at < MAX_AGE_MS ? held : undefined);
  /** The ticket for these words; `not` is one that did not hold. */
  const take = async (words: string, not?: Held): Promise<Held | undefined> => {
    let ticket = kept();
    if (ticket === not) ticket = undefined;
    ticket ??= await fresh();
    // Other words have it: they may be stored, or wait for their 2 seconds. The door would take
    // these for a repeat of them.
    while (ticket && (ticket.sent ?? words) !== words) ticket = await fresh();
    if (ticket) ticket.sent = words;
    return ticket;
  };
  const drop = (ticket: Held): void => {
    if (held === ticket) held = undefined;
  };
  const solve = async (challenge: Challenge): Promise<string | undefined> => {
    try {
      const solution = await solveChallenge({ challenge, deriveKey });
      return solution ? btoa(JSON.stringify({ challenge, solution })) : undefined;
    } catch {
      return undefined;
    }
  };

  return {
    touch() {
      if (!kept()) void fresh();
    },
    async send(values) {
      if (!globalThis.crypto?.subtle) return { state: 'plain' };
      const words = values.toString();
      let ticket = await take(words);
      let proof: string | undefined;
      let confirmed = false;
      let repeated = false;
      while (ticket) {
        const left = ticket.ready ? 0 : MIN_AGE_MS - (now() - ticket.at);
        // Never longer, also when the clock was set back.
        if (left > 0) await wait(Math.min(left, MIN_AGE_MS));
        const body = new URLSearchParams(words);
        body.set('_ticket', ticket.text);
        body.set('_version', version);
        body.set('_page', page);
        body.set('_section', section);
        if (proof) body.set('_proof', proof);
        const headers = { accept: 'application/json' };
        const response = await request(action, { method: 'POST', headers, body });
        const code = response.headers.get('x-door');
        if (code === null) {
          // A 5xx says as little as no answer, and a 429 (the route's own limit) nothing of an
          // earlier try: the words may be stored, so the ticket stays.
          if (response.status < 500 && response.status !== 429) drop(ticket);
          return { state: 'answered', response };
        }
        const answer = await response.json();
        if (code === 'proof_needed' && !proof) {
          proof = await solve(answer.challenge);
          if (proof) continue;
        }
        if (code === 'confirm' && answer.repeat) {
          // The ticket was used: what it was for may be done or not. The one of the answer is for
          // the same thing, so these words may go out with it now or at the next press.
          ticket = { text: answer.ticket, at: now(), sent: words, ready: true };
          // Other words pressed meanwhile keep theirs: with another they could be noted twice.
          if ((held?.sent ?? words) === words) held = ticket;
          if (repeated) return { state: 'refused', code };
          repeated = true;
          proof = undefined;
          continue;
        }
        if (code === 'confirm' && !confirmed) {
          // Nothing was stored. The ticket of the answer passes as suspect, one of our own does not.
          confirmed = true;
          proof = undefined;
          ticket = await take(words, ticket);
          if (!ticket && answer.ticket) {
            ticket = { text: answer.ticket, at: now(), sent: words };
            held = ticket;
          }
          continue;
        }
        // A refusal says nothing of an earlier try that got no answer: the ticket stays.
        if (code !== 'confirm' && code !== 'proof_needed') return { state: 'refused', code };
        // Asked twice for the same: the ordinary way needs neither a proof nor a script.
        drop(ticket);
        break;
      }
      return { state: 'plain' };
    },
  };
}
