// Two made-up operations and a made-up lead hook, built the way the real ones are. They prove that
// `conformance.test.ts` passes for members that keep its rules. They are no part of the wire.
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { at, idAt, listAt, readAnswer, readJson, textAt } from '../../src/answer.ts';
import { cursorOf, readCursor } from '../../src/cursor.ts';
import { missing } from '../../src/errors.ts';
import type { WireNote } from '../../src/notes.ts';
import { operation } from '../../src/operation.ts';
import { get, post } from '../../src/request.ts';
import type { Page, Paged, WireLeadHook } from '../../src/wire.ts';

export const toyNote: WireNote = {
  page: 'https://business-api.tiktok.com/portal/docs?id=1700000000000000',
  read: '2026-12-22',
  confirmed: false,
  note: 'A made-up operation of the tests; the page does not exist.',
};

export interface ToyInput {
  name: string;
  status: 'active' | 'paused';
}

export const createToy = operation<ToyInput, { id: string }>({
  effect: 'change',
  build: (ctx, input) =>
    post('/toy/create/', {
      advertiser_id: ctx.accountId,
      toy_name: input.name,
      operation_status: input.status === 'active' ? 'ENABLE' : 'DISABLE',
    }),
  parse(_ctx, _input, response) {
    const answer = readAnswer(response);
    if (!answer.ok) return answer;
    const id = idAt(answer.data, 'toy_id');
    return id === undefined ? { ok: false, error: missing('toy_id') } : { ok: true, value: { id } };
  },
});

const STAGES = { page: ['whole'] } as const;
const pageOf = (cursor: string | null) =>
  cursor === null ? 1 : readCursor(cursor, STAGES).values[0];

export const listToys = operation<Page, Paged<{ id: string; name: string }>>({
  effect: 'read',
  build: (ctx, { cursor }) =>
    get('/toy/get/', {
      advertiser_id: ctx.accountId,
      filtering: { toy_status: 'ALL' },
      page: pageOf(cursor),
    }),
  parse(_ctx, { cursor }, response) {
    const answer = readAnswer(response);
    if (!answer.ok) return answer;
    const rows = listAt(answer.data, 'list');
    if (rows === undefined) return { ok: false, error: missing('list') };
    const items: { id: string; name: string }[] = [];
    for (const row of rows) {
      const id = idAt(row, 'toy_id');
      const name = textAt(row, 'toy_name');
      if (id === undefined || name === undefined) return { ok: false, error: missing('toy_id') };
      items.push({ id, name });
    }
    const more = at(answer.data, 'has_more') === true;
    const nextCursor = more ? cursorOf('page', pageOf(cursor) + 1) : null;
    return { ok: true, value: { items, nextCursor } };
  },
});

/** What the made-up header `x-toy-signature` holds. */
export function toySignature(body: Uint8Array, secret: string): string {
  return bytesToHex(hmac(sha256, utf8ToBytes(secret), body));
}

export const toyHook: WireLeadHook = {
  verify(headers, body, secret) {
    const given = headers['x-toy-signature'] ?? '';
    const right = toySignature(body, secret);
    if (given.length !== right.length) return false;
    let differs = 0;
    for (let i = 0; i < right.length; i++) differs |= given.charCodeAt(i) ^ right.charCodeAt(i);
    return differs === 0;
  },
  read(body) {
    try {
      const value = readJson(new TextDecoder('utf-8', { fatal: true }).decode(body));
      const routeId = idAt(value, 'advertiser_id');
      const lead = idAt(value, 'id');
      if (routeId === undefined || routeId === '0' || lead === undefined) return null;
      return [{ routeKind: 'account', routeId, leadIds: [lead] }];
    } catch {
      return null;
    }
  },
};
