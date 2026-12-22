// @vitest-environment node
// Q41.1023: only LinkedIn's own notification passes `verify`, and `read` never throws. The
// signature is made with `node:crypto`, not with the code under test.
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { WIRE_NOTES, wire } from '../src/index.ts';
import type { WireLeadHook } from '../src/wire.ts';

const hook = wire.leadHook as WireLeadHook;
const SECRET = 'made-up-app-secret-ä';
const LEAD = 'aaaabbbb-0000-cccc-1111-dddd2222eeee-5';
/** The payload of the migration guide, with made-up ids. */
const TOLD = {
  type: 'LEAD_ACTION',
  leadGenFormResponse: `urn:li:leadGenFormResponse:${LEAD}`,
  leadGenForm: 'urn:li:versionedLeadGenForm:(urn:li:leadGenForm:6755260984438374400, 1)',
  owner: { sponsoredAccount: 'urn:li:sponsoredAccount:510000001' },
  associatedEntity: { sponsoredCreative: 'urn:li:sponsoredCreative:120000001' },
  leadType: 'SPONSORED',
  leadAction: 'CREATED',
  occurredAt: 1797760800000,
};
const bytes = (text: string) => new TextEncoder().encode(text);
const BODY = bytes(JSON.stringify(TOLD, null, 1));

const sign = (body: Uint8Array, secret = SECRET, prefix = 'hmacsha256=') =>
  createHmac('sha256', secret).update(prefix).update(body).digest('hex');
const GOOD = sign(BODY);
const flipped = (from: Uint8Array, at: number) => from.map((b, i) => (i === at ? b ^ 1 : b));

describe('leadHook.verify', () => {
  it('accepts the signature, whatever the case of the name of its header', () => {
    for (const name of ['x-li-signature', 'X-LI-Signature']) {
      const headers = { 'content-type': 'application/json', [name]: GOOD };
      expect(hook.verify(headers, BODY, SECRET)).toBe(true);
    }
    // Bytes that are no UTF-8, and a view into a larger buffer, as a server may hand on.
    const raw = new Uint8Array([9, 0xff, 0xc3, 0, 9]).subarray(1, 4);
    expect(hook.verify({ 'x-li-signature': sign(raw) }, raw, SECRET)).toBe(true);
    const buffer = Buffer.from(BODY);
    expect(hook.verify({ 'x-li-signature': GOOD }, buffer, SECRET)).toBe(true);
  });

  it('refuses any one changed byte of the body, and a byte more or less', () => {
    const verify = (body: Uint8Array) => hook.verify({ 'x-li-signature': GOOD }, body, SECRET);
    for (let at = 0; at < BODY.length; at += 1) expect(verify(flipped(BODY, at))).toBe(false);
    expect(verify(BODY.subarray(1))).toBe(false);
    expect(verify(new Uint8Array([...BODY, 10]))).toBe(false);
    expect(verify(new Uint8Array())).toBe(false);
    // The same JSON in other bytes.
    expect(verify(bytes(JSON.stringify(TOLD)))).toBe(false);
  });

  it('refuses any one changed character of the header', () => {
    for (let at = 0; at < GOOD.length; at += 1) {
      const other = GOOD[at] === '0' ? '1' : '0';
      const signature = GOOD.slice(0, at) + other + GOOD.slice(at + 1);
      expect(hook.verify({ 'x-li-signature': signature }, BODY, SECRET)).toBe(false);
    }
  });

  it('refuses another secret', () => {
    for (const secret of [`${SECRET} `, SECRET.slice(1), SECRET.toUpperCase(), '\u0000']) {
      expect(hook.verify({ 'x-li-signature': GOOD }, BODY, secret)).toBe(false);
    }
  });

  it.each<[string, Record<string, unknown>]>([
    ['no header', {}],
    ['another header', { 'x-li-signature-2': GOOD }],
    ['an empty one', { 'x-li-signature': '' }],
    ['one character less', { 'x-li-signature': GOOD.slice(1) }],
    ['one character more', { 'x-li-signature': `${GOOD}0` }],
    ['a line end', { 'x-li-signature': `${GOOD}\n` }],
    ['the prefix', { 'x-li-signature': `hmacsha256=${GOOD}` }],
    ['capitals', { 'x-li-signature': GOOD.toUpperCase() }],
    ['no hexadecimal', { 'x-li-signature': 'g'.repeat(64) }],
    ['a list', { 'x-li-signature': [GOOD] }],
    ['two headers', { 'x-li-signature': GOOD, 'X-LI-Signature': 'f'.repeat(64) }],
    ['a signature without the prefix', { 'x-li-signature': sign(BODY, SECRET, '') }],
  ])('refuses %s', (_, headers) => {
    expect(hook.verify(headers as Record<string, string>, BODY, SECRET)).toBe(false);
  });

  it('refuses an empty secret, also with the signature it gives', () => {
    expect(hook.verify({ 'x-li-signature': sign(BODY, '') }, BODY, '')).toBe(false);
  });

  it('never throws', () => {
    const verify = hook.verify as (...given: unknown[]) => boolean;
    const headers = { 'x-li-signature': GOOD };
    for (const wrong of [null, undefined, 1, 'text', {}, [1]]) {
      expect(verify(wrong, BODY, SECRET)).toBe(false);
      expect(verify(headers, wrong, SECRET)).toBe(false);
      expect(verify(headers, BODY, wrong)).toBe(false);
    }
  });
});

describe('leadHook.read', () => {
  const read = (told: unknown) => hook.read(bytes(JSON.stringify(told)));
  const account = { routeKind: 'account', routeId: '510000001' };

  it('names the account and the lead', () => {
    expect(hook.read(BODY)).toEqual([{ ...account, leadIds: [LEAD] }]);
  });

  it('names no lead when it was deleted', () => {
    expect(read({ ...TOLD, leadAction: 'DELETED' })).toEqual([{ ...account, leadIds: [] }]);
  });

  it.each<[string, unknown]>([
    ['another type', { ...TOLD, type: 'ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS' }],
    ['no type', { ...TOLD, type: undefined }],
    ['an organization', { ...TOLD, owner: { organization: 'urn:li:organization:2414183' } }],
    [
      'an organization as account',
      { ...TOLD, owner: { sponsoredAccount: 'urn:li:organization:1' } },
    ],
    ['no owner', { ...TOLD, owner: undefined }],
    ['no lead', { ...TOLD, leadGenFormResponse: undefined }],
    ['another URN as lead', { ...TOLD, leadGenFormResponse: 'urn:li:adFormResponse:a-1' }],
    ['a lead with a path', { ...TOLD, leadGenFormResponse: 'urn:li:leadGenFormResponse:a/../b' }],
    ['a list', [TOLD]],
    ['null', null],
    ['a text', 'LEAD_ACTION'],
  ])('gives null for %s', (_, told) => {
    expect(read(told)).toBeNull();
  });

  it('gives null for what is no JSON, and never throws', () => {
    for (let cut = 0; cut < BODY.length; cut += 1) expect(hook.read(BODY.slice(0, cut))).toBeNull();
    expect(hook.read(new Uint8Array([0xff]))).toBeNull();
    expect(hook.read(bytes('['.repeat(200_000)))).toBeNull();
    const wrong = hook.read as (body?: unknown) => unknown;
    for (const body of [null, undefined, 1, 'text', {}]) expect(wrong(body)).toBeNull();
  });
});

it('the note warns of a challenge that would sign a forged body', () => {
  // What LinkedIn asks of the challenge: the signature of the code alone, with the same secret.
  const answerTo = (code: string) => createHmac('sha256', SECRET).update(code).digest('hex');
  const forged = answerTo(`hmacsha256=${new TextDecoder().decode(BODY)}`);
  expect(hook.verify({ 'x-li-signature': forged }, BODY, SECRET)).toBe(true);
  expect(WIRE_NOTES.leadHook?.note).toContain('answer only a code that is a UUID');
});
