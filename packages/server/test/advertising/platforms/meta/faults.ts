// The four faults every platform's wire is tried with (Q41.1504), each planted in a copy: a finished
// request or an answer is changed on its way, the wire's own files never. Q41.1504 asks that the check
// finds each. The fifth is Meta's own: leads switched on without what was read, which cuts off the
// messages and comments of another part of our product (TADF2S04h). `marker_not_compared` and the faults
// of Meta's binding come with TADF2S12 and S13.

import { isDeepStrictEqual } from 'node:util';
import type { AdsWire, WireContext, WireRequest, WireResponse } from '@erp/ads-wire-meta';
import type { AnyOperation } from './fixtures.ts';

export type MetaFault =
  | 'renamed_member'
  | 'budget_unit'
  | 'dropped_page'
  | 'swapped_id'
  | 'write_without_read';
export const FAULTS: readonly MetaFault[] = [
  ...(['renamed_member', 'budget_unit'] as const),
  ...(['dropped_page', 'swapped_id', 'write_without_read'] as const),
];

/** One place to plant it: a member of the request, or one of the answer that the wire reads. */
export interface Planted {
  fault: MetaFault;
  side: 'request' | 'answer';
  /** The member's name; `address` for the id in the path of a request. */
  member: string;
}

// Changes of written JSON, as text: a bare id can be longer than a number of JavaScript holds.

interface Fault {
  /** The members of a text it can be planted in, each once. */
  members(text: string): string[];
  edit(text: string, member: string, other: (id: string) => string): string;
}
const namesIn = (text: string, form: RegExp) => [
  ...new Set([...text.matchAll(form)].map(([, one, other]) => one ?? other ?? '')),
];
/** A member with a number or numeric text, `act_` before it or not. */
const numberOf = (name: string) => new RegExp(`("${name}":\\s*"?(?:act_)?)(\\d+(?:\\.\\d+)?)`, 'g');
/** `value` is money only in a sale, where its currency stands beside it; elsewhere it counts leads. */
const AMOUNT =
  /"(daily_budget|lifetime_budget|bid_amount|spend_cap|amount_spent|spend)":\s*"?\d|"(value)":\s*"?[\d.]+"?,"currency"/g;

const RULES: Readonly<Record<MetaFault, Fault>> = {
  renamed_member: {
    members: (text) => namesIn(text, /"(\w+)":/g),
    edit: (text, member) => text.replaceAll(`"${member}":`, `"${member}_x":`),
  },
  /** A hundred times as much: cents where whole units are meant, or the other way round. */
  budget_unit: {
    members: (text) => namesIn(text, AMOUNT),
    edit: (text, member) =>
      text.replace(numberOf(member), (_all, before: string, number: string) => {
        return `${before}${Math.round(Number(number) * 100)}`;
      }),
  },
  /** The wire takes the page it has for the last one. */
  dropped_page: {
    members: (text) => namesIn(text, /"(next)":\s*"/g),
    edit: (text) => text.replace(/,"next":"[^"]*"|"next":"[^"]*",?/g, ''),
  },
  swapped_id: {
    members: (text) => namesIn(text, /"((?:\w+_)?id)":\s*"?(?:act_)?\d/g),
    edit: (text, member, other) =>
      text.replace(numberOf(member), (_all, before: string, id: string) => before + other(id)),
  },
  /** `leadgen` alone, where other fields were read. */
  write_without_read: {
    members: (text) => namesIn(text, /"(subscribed_fields)":"(?=[^"]*,)(?=[^"]*\bleadgen\b)/g),
    edit: (text, member) =>
      text.replace(new RegExp(`("${member}":")[^"]*,[^"]*"`, 'g'), '$1leadgen"'),
  },
};

/** Another id of the same call where there is one, as when two are taken for each other; else one that
 *  nobody knows. */
function otherOf(ctx: WireContext, input: unknown): (id: string) => string {
  const known: string[] = [];
  const visit = (value: unknown): void => {
    if (typeof value === 'string' && /^[1-9]\d{3,}$/.test(value)) known.push(value);
    else if (typeof value === 'object' && value !== null && !(value instanceof Uint8Array)) {
      for (const one of Object.values(value)) visit(one);
    }
  };
  visit([ctx.accountId, ctx.managerId, ctx.identityId, input]);
  return (id) => known.find((one) => one !== id) ?? `${id.slice(0, -1)}${id.endsWith('1') ? 2 : 1}`;
}

// The address: names of the query, names inside `fields`, and the id in the path.

const ID_IN_PATH = /(\/v\d+\.\d+\/(?:act_)?)(\d+)(?=[/?])/;
const FIELDS = /([?&]fields=)([^&]*)/;
const fieldNames = (url: string) =>
  decodeURIComponent(FIELDS.exec(url)?.[2] ?? '').match(/\b[a-z]\w*\b(?!\()/g) ?? [];

function placesInAddress(fault: MetaFault, url: string): string[] {
  if (fault === 'swapped_id') return ID_IN_PATH.test(url) ? ['address'] : [];
  if (fault !== 'renamed_member') return [];
  const names = namesIn(url, /[?&](\w+)=/g).filter((name) => name !== 'appsecret_proof');
  return [...new Set([...names, ...fieldNames(url)])];
}
function editAddress(url: string, { fault, member }: Planted, other: (id: string) => string) {
  if (fault === 'swapped_id') {
    if (member !== 'address') return url;
    return url.replace(ID_IN_PATH, (_all, before: string, id: string) => before + other(id));
  }
  if (fault !== 'renamed_member') return url;
  return url
    .replace(new RegExp(`([?&]${member})=`), '$1_x=')
    .replace(FIELDS, (_all, before: string, written: string) => {
      const fields = decodeURIComponent(written).replace(
        new RegExp(`\\b${member}\\b`, 'g'),
        '$&_x',
      );
      return before + encodeURIComponent(fields);
    });
}

const bodyOf = ({ body }: WireRequest) => (typeof body === 'string' ? body : '');
const textOf = ({ body }: WireResponse) => new TextDecoder().decode(body);

/** Every place of a request a fault can be planted in, the plainest first. */
export function placesInRequest(fault: MetaFault, request: WireRequest): Planted[] {
  const members = [
    ...placesInAddress(fault, request.url),
    ...RULES[fault].members(bodyOf(request)),
  ];
  return [...new Set(members)].map((member) => ({ fault, side: 'request', member }));
}
function editRequest(request: WireRequest, at: Planted, other: (id: string) => string) {
  const body = bodyOf(request);
  return {
    ...request,
    url: editAddress(request.url, at, other),
    ...(body === '' ? {} : { body: RULES[at.fault].edit(body, at.member, other) }),
  };
}

/** Every place of an answer where the fault changes what the wire reads. A member the wire does not look
 *  at is no place: it could have any name. */
export function placesInAnswer(
  fault: MetaFault,
  { parse }: AnyOperation,
  ctx: WireContext,
  input: Record<string, unknown>,
  response: WireResponse,
): Planted[] {
  const usual = parse(ctx, input, response);
  return RULES[fault]
    .members(textOf(response))
    .map((member): Planted => ({ fault, side: 'answer', member }))
    .filter((at) => {
      const read = parse(ctx, input, editAnswer(response, at, otherOf(ctx, input)));
      return !isDeepStrictEqual(read, usual);
    });
}
function editAnswer(response: WireResponse, at: Planted, other: (id: string) => string) {
  const text = RULES[at.fault].edit(textOf(response), at.member, other);
  return { ...response, body: new TextEncoder().encode(text) };
}

/** A copy of an operation with a fault at one place, in each request or answer that has it. */
export function plant(operation: AnyOperation, at: Planted): AnyOperation {
  return {
    ...operation,
    build(ctx, input) {
      const request = operation.build(ctx, input);
      return at.side === 'request' ? editRequest(request, at, otherOf(ctx, input)) : request;
    },
    parse(ctx, input, response) {
      const got = at.side === 'answer' ? editAnswer(response, at, otherOf(ctx, input)) : response;
      return operation.parse(ctx, input, got);
    },
  };
}

/** A copy of an operation with the fault in every call: in its request where that has a place for it,
 *  else in the answer. An operation that has none stays as it is. */
export function faultyOperation(operation: AnyOperation, fault: MetaFault): AnyOperation {
  const inRequest = (request: WireRequest) => placesInRequest(fault, request)[0];
  return {
    ...operation,
    build(ctx, input) {
      const request = operation.build(ctx, input);
      const at = inRequest(request);
      return at ? editRequest(request, at, otherOf(ctx, input)) : request;
    },
    parse(ctx, input, response) {
      const at = inRequest(operation.build(ctx, input))
        ? undefined
        : placesInAnswer(fault, operation, ctx, input, response)[0];
      const got = at ? editAnswer(response, at, otherOf(ctx, input)) : response;
      return operation.parse(ctx, input, got);
    },
  };
}

const faulty = <T extends object>(operations: T, fault: MetaFault): T =>
  Object.fromEntries(
    Object.entries(operations).map(([name, one]) => [
      name,
      faultyOperation(one as AnyOperation, fault),
    ]),
  ) as T;

/** A copy of the wire with one of the faults in each operation that has a place for it. */
export function faultyWire(wire: AdsWire, fault: MetaFault): AdsWire {
  return {
    ...wire,
    operations: faulty(wire.operations, fault),
    manager: wire.manager && faulty(wire.manager, fault),
  };
}
