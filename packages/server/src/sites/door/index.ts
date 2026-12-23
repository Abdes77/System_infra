// The door (Q45.1801 to Q45.1803, Q45.1805; docs/design/part-45.md section 13): the guard every
// public endpoint of the websites calls before it does anything with what a stranger sent.
// `openDoor` checks in a fixed order and the first failure answers: the key, the method and
// content type, the origin, the size and form of the body, the trap field, the ticket, the
// counters, a solved sum among them for a script above the threshold. Only the counters touch the
// database (./table.ts). A refusal is a status and a short code; it names no record, no other site
// and not which check of a group failed. When the database is slow or away `openDoor` throws
// `DoorUnavailable` within 1.5 seconds: what cannot be counted is not let through.
//
// What a caller owes:
// 1. Use a ticket once. The door keeps no memory of tickets, so the caller claims it inside its
//    own `commitChange`:
//      claimCommand(tx, { commandId: ticket.id, actor, action,
//        object: { kind: 'site.sending', id: `${siteId}:${ticket.digest}` } })
//    `{ replay: true }`: the same words came before; write nothing, give the first answer again.
//    `ValidationError` `key_reused`: other words with a used ticket; nothing was stored, so answer
//    `askAgain(site, sent)`, never "sent".
// 2. `code: 'confirm'` is a question, not a refusal: show `body` on a page with a button, the
//    fields again, `ticket` in the hidden field `_ticket` and `place` in `_version`, `_page` and
//    `_section`; without the place a page left open until its ticket ran out loses the words. That
//    page holds a person's words, so it is `cache-control: no-store`. Its referrer policy, like that of every page with a form, is
//    not `no-referrer`: a browser then sends `Origin: null` and no `Referer`, which is refused.
// 3. Check that the ticket's place (version, page, section) belongs to the site and takes
//    sendings: anybody can ask a ticket for any place.
// 4. Put `doorState()` in its health answer: without `SITES_SIGNING_KEY` the door refuses all.
// 5. Pass `SiteRef` from the host table, never from the request. One without ids or host is a
//    `TypeError`.
// 6. Answer `GET /_s/ticket` with `ticketAnswer`, and what `openDoor` or `askAgain` refused or asks
//    with `doorRefusal` when the sending's `Accept` asks for JSON: that is the page's script
//    (./browser/ticket.ts), which solves the sum of `proof_needed` and repeats by itself.
// 7. Answer 5xx without the header `x-door` when `openDoor` or `countDoor` throws `DoorUnavailable`,
//    and store nothing: the script then keeps its ticket and the words.
// 8. Say what `suspect` means for it. `perSite` only marks: an endpoint for which `suspect` means
//    nothing caps its own writes with `countDoor`, the one way to count strangers.
// 9. A refusal carries no words, and the body of the request is read. The page for a person
//    without script who gets `too_many` says so and leaves the way back to the filled form open.
import { clientIp } from '../../middleware/client-ip.ts';
import { checkRule, type DoorRule, doorCounters } from './counters.ts';
import { doorKeys, mac } from './keys.ts';
import { newChallenge, type ProofChallenge, provesTicket } from './proof.ts';
import { DOOR_FIELDS, type FormValues, isFormPost, isFromHost, readForm } from './request.ts';
import { senderOf } from './sender.ts';
import { countMarks, type DoorDeps } from './table.ts';
import {
  checkSite,
  newTicket,
  readTicket,
  type SiteRef,
  signTicket,
  type TicketPlace,
  ticketPlace,
} from './ticket.ts';

export type { DoorRule } from './counters.ts';
export { countDoor, type DoorDecision, DoorUnavailable, type WindowRule } from './table.ts';
export type { DoorDeps, FormValues, ProofChallenge, SiteRef, TicketPlace };
export { DOOR_FIELDS, ticketPlace };

/** The ticket a sending came with. */
export interface Ticket extends TicketPlace {
  id: string;
  /** A keyed hash of the words sent with it: 32 hex characters. */
  digest: string;
}
/** Nothing was stored; show `body` and let the person send it with `ticket`. */
export type Confirm = {
  ok: false;
  status: 200;
  code: 'confirm';
  ticket: string;
  place: TicketPlace;
  body: FormValues;
};
export type DoorResult =
  /** `suspect`: let through without trust; the caller may hold it back from people's lists. */
  | { ok: true; body: FormValues; ticket: Ticket; suspect: boolean }
  /** `challenge`: with `proof_needed` and only there. */
  | {
      ok: false;
      status: 400 | 403 | 413 | 429;
      code: string;
      challenge?: ProofChallenge;
    }
  | Confirm;

const refuse = (status: 400 | 403 | 413 | 429, code: string): DoorResult => ({
  ok: false,
  status,
  code,
});
const confirm = (ticket: string, place: TicketPlace, body: FormValues): Confirm => ({
  ok: false,
  status: 200,
  code: 'confirm',
  ticket,
  place,
  body,
});

/** The value of a door field sent exactly once. */
const only = (values: readonly string[]): string | undefined =>
  values.length === 1 ? values[0] : undefined;

/** The keyed hash of the typed fields, sorted by name; the values of a name keep their order. */
function digestOf(key: Buffer, body: FormValues): string {
  const fields = Object.keys(body)
    .sort()
    .map((name) => [name, body[name]]);
  return mac(key, fields).toString('hex').slice(0, 32);
}

/** Whether the door can open at all; for a health answer. */
export function doorState(env: NodeJS.ProcessEnv = process.env): 'open' | 'door_closed' {
  return doorKeys(env) === null ? 'door_closed' : 'open';
}

/**
 * A new ticket for a script that asks for one (`no-store`, never part of a page), or null when the
 * door is closed. A malformed place is a `TypeError`: check a stranger's with `ticketPlace`.
 */
export function makeTicket(site: SiteRef, place: TicketPlace, deps: DoorDeps = {}): string | null {
  checkSite(site);
  const checked = ticketPlace(place);
  if (checked === null) throw new TypeError('makeTicket: the place is malformed');
  const keys = doorKeys(deps.env);
  return keys && newTicket(keys, site, 'script', checked, (deps.now ?? Date.now)());
}

/**
 * The answer to other words with a used ticket: the same words with a new ticket. If the key
 * vanished since `openDoor` the ticket is empty, and the next sending gets `door_closed`.
 */
export function askAgain(
  site: SiteRef,
  sent: { ticket: Ticket; body: FormValues },
  deps: DoorDeps = {},
): Confirm {
  checkSite(site);
  const place = ticketPlace(sent.ticket);
  if (place === null) throw new TypeError('askAgain: the place is malformed');
  const keys = doorKeys(deps.env);
  const at = (deps.now ?? Date.now)();
  const ticket = keys === null ? '' : newTicket(keys, site, 'plain', place, at);
  return confirm(ticket, place, sent.body);
}

const json = (status: number, value: object, headers: Record<string, string> = {}): Response =>
  Response.json(value, { status, headers: { 'cache-control': 'no-store', ...headers } });

/** The answer to `GET /_s/ticket?version=&page=&section=`: a ticket for the page's script. */
export function ticketAnswer(request: Request, site: SiteRef, deps: DoorDeps = {}): Response {
  if (doorKeys(deps.env) === null) return json(403, { code: 'door_closed' });
  const asked = new URL(request.url).searchParams;
  const place = ticketPlace({
    versionId: only(asked.getAll('version')),
    pageKey: only(asked.getAll('page')),
    sectionId: only(asked.getAll('section')),
  });
  if (place === null) return json(400, { code: 'bad_request' });
  return json(200, { ticket: makeTicket(site, place, deps) });
}

/**
 * What the door refused or asks, for a sending whose `Accept` asks for JSON. The header `x-door`
 * tells the page's script this answer from one of the endpoint itself.
 */
export function doorRefusal(result: Exclude<DoorResult, { ok: true }>): Response {
  const { status, code } = result;
  const more =
    'ticket' in result
      ? { ticket: result.ticket }
      : result.challenge && { challenge: result.challenge };
  return json(status, { code, ...more }, { 'x-door': code });
}

/** Checks one sending to `site`; the head of this file says what the caller owes afterwards. */
export async function openDoor(
  request: Request,
  site: SiteRef,
  rule: DoorRule,
  deps: DoorDeps = {},
): Promise<DoorResult> {
  checkRule(rule);
  checkSite(site);
  const now = deps.now ?? Date.now;
  const keys = doorKeys(deps.env);
  if (keys === null) return refuse(403, 'door_closed');
  if (!isFormPost(request)) return refuse(400, 'bad_request');
  if (!isFromHost(request, site.host)) return refuse(403, 'refused');
  const form = await readForm(request, deps.bodyMs);
  if (form === 'too_large') return refuse(413, form);
  if (form === 'bad_request') return refuse(400, form);
  const { body, door } = form;
  if (door.trap.some((value) => value !== '')) return refuse(403, 'refused');

  const at = now();
  const ticket = readTicket(keys, site, only(door.ticket), at);
  if (ticket === null) {
    // The first sending of a page without script, or a ticket that ran out: ask, do not refuse.
    const place = ticketPlace({
      versionId: only(door.version),
      pageKey: only(door.page),
      sectionId: only(door.section),
    });
    if (place === null) return refuse(403, 'refused');
    return confirm(newTicket(keys, site, 'plain', place, at), place, body);
  }
  if (ticket.young) {
    // The same id and issue time: a second click passes, and is still one ticket.
    const { id, issuedAt, place } = ticket;
    return confirm(signTicket(keys, site, { kind: 'plain', id, issuedAt, place }), place, body);
  }

  const counters = doorCounters({
    rule,
    site,
    sender: senderOf(clientIp(request)),
    dayKey: keys.address(at),
    count: deps.count ?? countMarks(deps.env),
    now,
  });
  // Refused whatever its trust: a flood then uses up nobody's trust, and no browser solves in vain.
  if (counters.laneIsFull(ticket.kind)) return refuse(429, 'too_many');
  // A proof comes before the counting of trust: who solves is not held up by those who do not.
  const proven =
    ticket.kind === 'script' && (await provesTicket(keys, ticket.id, only(door.proof), at));
  // Before the first statement; a sending that will only be asked for a sum makes none.
  const asks = proven || ticket.kind === 'plain' || counters.mayTrust();
  if (asks && !counters.mayAsk()) return refuse(429, 'too_many');
  const trusted = proven || (await counters.trusted());
  if (!trusted && ticket.kind === 'script') {
    // A sum costs this process more than asking costs the sender.
    if (!counters.maySolve()) return refuse(429, 'too_many');
    const challenge = await newChallenge(keys, ticket.id, at);
    return { ok: false, status: 429, code: 'proof_needed', challenge };
  }
  if (!(await counters.enterLane(ticket.kind))) return refuse(429, 'too_many');
  const inside = await counters.passSite();
  return {
    ok: true,
    body,
    ticket: { id: ticket.id, digest: digestOf(keys.digest, body), ...ticket.place },
    suspect: !(trusted && inside),
  };
}
