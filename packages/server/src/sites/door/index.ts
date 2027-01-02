// The door (Q45.1801 to Q45.1803, Q45.1805; docs/design/part-45.md section 13): the guard every
// public endpoint of the websites calls before it does anything with what a stranger sent.
// `openDoor` checks in a fixed order and the first failure answers: the key, the method and
// content type, the origin, the size and form of the body, the trap field, the ticket, the
// counters, a solved sum among them for a script above the threshold; last of all, just before
// `ok`, a ticket of a rule `usedBy: 'door'` is used up, so that no refusal costs anybody a ticket.
// Only the counters and that use touch the database (./table.ts). A refusal is a status and a short
// code; it names no record, no other site and not which check of a group failed. When the database
// is slow or away `openDoor` throws `DoorUnavailable` within 1.5 seconds: what cannot be counted is
// not let through.
//
// What a caller owes:
// 1. Add its rule to `DOOR_RULES` (./rules.ts) and a driver to the tests, and do a thing once:
//    - `usedBy: 'door'`: the door lets a ticket through once and answers a second sending with
//      `confirm`, `repeat: true` and a fresh ticket that carries the first one's `command` on. The
//      door cannot know whether the first sending came to its end, so that ticket passes. The
//      endpoint therefore does the same thing twice without harm (an answer, a cancelling), or
//      notes once: what it notes is unique by `ticket.command`, never by `ticket.id`.
//    - `usedBy: 'caller'`: the door asks and notes nothing. The endpoint keeps `ticket.command` in
//      the very change that stores (a line in `CALLER_KEEPS` names the table), and a repeated
//      sending gets the first answer. With `claimCommand`, inside its own `commitChange`:
//        claimCommand(tx, { commandId: ticket.command, actor, action,
//          object: { kind: 'site.sending', id: `${siteId}:${ticket.digest}` } })
//      `{ replay: true }`: the same words came before; write nothing, give the first answer again.
//      `ValidationError` `key_reused`: other words with a used ticket; nothing was stored, so
//      answer `askAgain(site, sent)`, never "sent". By `ticket.command` alone the words of a
//      person who went back and corrected them would get the first answer and be lost.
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
//    (packages/site/src/client/ticket.ts), which solves the sum of `proof_needed` and repeats by itself.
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
import { checkListed, lineOf } from './rules.ts';
import { senderOf } from './sender.ts';
import { type DoorDeps, doorTable } from './table.ts';
import {
  checkSite,
  expiredCommand,
  newTicket,
  readTicket,
  type SiteRef,
  signTicket,
  type TicketPlace,
  ticketPlace,
  usedUntil,
} from './ticket.ts';

export type { DoorRule } from './counters.ts';
export { CALLER_KEEPS, DOOR_RULES } from './rules.ts';
export { countDoor, type DoorDecision, DoorUnavailable, type WindowRule } from './table.ts';
export type { DoorDeps, FormValues, ProofChallenge, SiteRef, TicketPlace };
export { DOOR_FIELDS, ticketPlace };

/** The ticket a sending came with. */
export interface Ticket extends TicketPlace {
  id: string;
  /** What is done or noted once: the first ticket's id, also in a repeat. */
  command: string;
  /** The name of the rule it opened. */
  door: string;
  /** A keyed hash of the words sent with it: 32 hex characters. */
  digest: string;
}
/** Nothing was stored; show `body` and let the person send it with `ticket`. */
export type Confirm = {
  ok: false;
  status: 200;
  code: 'confirm';
  ticket: string;
  /** The ticket was used before; `ticket` carries its `command` on and may be sent at once. */
  repeat: boolean;
  place: TicketPlace;
  body: FormValues;
};
/** `suspect`: let through without trust; the caller may hold it back from people's lists. */
export type Opened = {
  ok: true;
  body: FormValues;
  ticket: Ticket;
  suspect: boolean;
  /** A sum was solved for it, asked for or not. */
  proven: boolean;
};
export type DoorResult =
  | Opened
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
const confirm = (
  ticket: string,
  place: TicketPlace,
  body: FormValues,
  repeat = false,
): Confirm => ({
  ok: false,
  status: 200,
  code: 'confirm',
  ticket,
  repeat,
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
 * door is closed. It opens the endpoint `door`, the name of a rule in `DOOR_RULES`; another name
 * or a malformed place is a `TypeError`: check a stranger's place with `ticketPlace`.
 */
export function makeTicket(
  site: SiteRef,
  place: TicketPlace,
  door: string,
  deps: DoorDeps = {},
): string | null {
  checkSite(site);
  if (lineOf(door, deps) === undefined) {
    throw new TypeError('makeTicket: the endpoint has no line in DOOR_RULES');
  }
  const checked = ticketPlace(place);
  if (checked === null) throw new TypeError('makeTicket: the place is malformed');
  const keys = doorKeys(deps.env);
  const data = { kind: 'script', door, place: checked } as const;
  return keys && newTicket(keys, site, data, (deps.now ?? Date.now)());
}

/**
 * The answer to other words with a used ticket, for a `caller` endpoint: the same words with a new
 * ticket. They are a new sending, so it carries no `command` on, and it waits. If the key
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
  const data = { kind: 'plain', door: sent.ticket.door, place } as const;
  return confirm(keys === null ? '' : newTicket(keys, site, data, at), place, sent.body);
}

/** What `openDoor` said ok to, with the site it was for; nothing else can be made to stand for it. */
const openings = new WeakMap<object, string>();
const openingAt = ({ tenantId, siteId }: SiteRef): string => JSON.stringify([tenantId, siteId]);

/**
 * A ticket for the page that answers a person without script whose sending the door let through: the
 * page leads to another endpoint, `door` (free times, then the booking of one), and its button then
 * works at once and is not asked about first. It is a `plain` ticket for the place of `sent` and begins
 * a chain of its own. `sent` is the very answer `openDoor` gave for this site, not a copy of it: a
 * `TypeError` otherwise, as for an endpoint without a line in `DOOR_RULES`. Null when the door is closed.
 */
export function nextTicket(
  site: SiteRef,
  sent: Opened,
  door: string,
  deps: DoorDeps = {},
): string | null {
  checkSite(site);
  if (openings.get(sent) !== openingAt(site)) {
    throw new TypeError('nextTicket: the door did not say ok to this for this site');
  }
  if (lineOf(door, deps) === undefined) {
    throw new TypeError('nextTicket: the endpoint has no line in DOOR_RULES');
  }
  const { versionId, pageKey, sectionId } = sent.ticket;
  const keys = doorKeys(deps.env);
  const data = { kind: 'plain', door, place: { versionId, pageKey, sectionId } } as const;
  return keys && newTicket(keys, site, data, (deps.now ?? Date.now)());
}

/**
 * The sum of `proof_needed` for a sending of a script that the door let through without one, when the
 * endpoint finds by a count of its own that it takes this one with a solved sum only. Nothing may have
 * been stored with the ticket, which then opens the door once more; for a `caller` endpoint alone. What
 * bounds the sums made here is that count: the endpoint asks it for the address first.
 */
export async function askProof(
  site: SiteRef,
  sent: Opened,
  deps: DoorDeps = {},
): Promise<Exclude<DoorResult, { ok: true } | Confirm>> {
  checkSite(site);
  if (openings.get(sent) !== openingAt(site)) {
    throw new TypeError('askProof: the door did not say ok to this for this site');
  }
  const keys = doorKeys(deps.env);
  if (keys === null) return { ok: false, status: 403, code: 'door_closed' };
  const challenge = await newChallenge(keys, sent.ticket.id, (deps.now ?? Date.now)());
  return { ok: false, status: 429, code: 'proof_needed', challenge };
}

const json = (status: number, value: object, headers: Record<string, string> = {}): Response =>
  Response.json(value, { status, headers: { 'cache-control': 'no-store', ...headers } });

/**
 * The answer to `GET /_s/ticket?for=&version=&page=&section=`: a ticket for the page's script, for
 * the endpoint `for` names.
 */
export function ticketAnswer(request: Request, site: SiteRef, deps: DoorDeps = {}): Response {
  if (doorKeys(deps.env) === null) return json(403, { code: 'door_closed' });
  const asked = new URL(request.url).searchParams;
  const place = ticketPlace({
    versionId: only(asked.getAll('version')),
    pageKey: only(asked.getAll('page')),
    sectionId: only(asked.getAll('section')),
  });
  const line = lineOf(only(asked.getAll('for')), deps);
  if (place === null || line === undefined) return json(400, { code: 'bad_request' });
  return json(200, { ticket: makeTicket(site, place, line.name, deps) });
}

/**
 * What the door refused or asks, for a sending whose `Accept` asks for JSON. The header `x-door`
 * tells the page's script this answer from one of the endpoint itself.
 */
export function doorRefusal(result: Exclude<DoorResult, { ok: true }>): Response {
  const { status, code } = result;
  const more =
    'ticket' in result
      ? { ticket: result.ticket, repeat: result.repeat }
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
  checkListed(rule, deps);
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
  const sent = only(door.ticket);
  const ticket = readTicket(keys, site, rule.name, sent, at);
  if (ticket === null) {
    // The first sending of a page without script, or a ticket that ran out: ask, do not refuse.
    const place = ticketPlace({
      versionId: only(door.version),
      pageKey: only(door.page),
      sectionId: only(door.section),
    });
    if (place === null) return refuse(403, 'refused');
    // One that ran out may have been used: what was noted for it is not noted again.
    const command = expiredCommand(keys, site, rule.name, sent, at);
    const data = { kind: 'plain', door: rule.name, place, command } as const;
    return confirm(newTicket(keys, site, data, at), place, body);
  }
  if (ticket.young) {
    // The same id and issue time: a second click passes, and is still one ticket.
    const { young: _young, ...same } = ticket;
    return confirm(signTicket(keys, site, { ...same, kind: 'plain' }), ticket.place, body);
  }

  const table = doorTable(deps.env);
  const counters = doorCounters({
    rule,
    site,
    sender: senderOf(clientIp(request)),
    dayKey: keys.address(at),
    count: deps.count ?? table.count,
    // A count given in place of the table's is asked for each counter.
    ...(deps.count === undefined && { countAll: table.countAll }),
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
  const { entered, inside } = await counters.enter(ticket.kind);
  if (!entered) return refuse(429, 'too_many');
  const { kind, id, command, place } = ticket;
  // The last statement: everything that refuses comes before it. When its answer is lost the
  // ticket may be used and nothing done; the next sending is then a repeat, and passes.
  if (rule.usedBy === 'door' && !(await (deps.use ?? table.use)(id, usedUntil(ticket)))) {
    const data = { kind, door: rule.name, place, command };
    return confirm(newTicket(keys, site, data, at), place, body, true);
  }
  const opened: Opened = {
    ok: true,
    body,
    ticket: { id, command, door: rule.name, digest: digestOf(keys.digest, body), ...place },
    suspect: !(trusted && inside),
    proven,
  };
  openings.set(opened, openingAt(site));
  return opened;
}
