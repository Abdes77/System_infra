// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { CALL_NOTES, microsoftCall } from '../src/call.ts';
import { BASE_CONTEXT as CTX, refusalProblems, runFixtures } from './fixtures.ts';

const { createPhone, attachPhone } = microsoftCall;

runFixtures('createPhone', createPhone, accountOf);
runFixtures('attachPhone', attachPhone, accountOf);

const INPUT = { country: 'US', phone: '+12025550155' };
const extensionOf = (country: string, phone: string) =>
  JSON.parse(String(createPhone.build(CTX, { country, phone }).body)).AdExtensions[0];
const reply = (json: unknown, status = 200) => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(json)),
});

describe('the number', () => {
  it.each([
    ['US', '+12025550155', '2025550155'],
    ['CA', '+12025550155', '2025550155'],
    // The number Ofcom keeps free for examples: the 0 in front belongs to it.
    ['GB', '+442079460018', '02079460018'],
  ])('of %s goes out as the digits of the national way of writing', (country, phone, digits) => {
    expect(extensionOf(country, phone)).toMatchObject({
      CountryCode: country,
      PhoneNumber: digits,
    });
  });

  it.each([
    '+1 202 555 0155',
    '+12025550155;ext=3',
    '+12025550155 ext. 3',
    'tel:+12025550155',
    '',
    '+',
  ])('is refused as "%s", without being quoted', (phone) => {
    const run = () => createPhone.build(CTX, { country: 'US', phone });
    expect(refusalProblems({ code: 'bad_phone', field: 'phone' }, run)).toEqual([]);
    expect(run).not.toThrow(/2025550155|202 555/);
  });

  it('of another country is refused without being quoted', () => {
    const run = () => createPhone.build(CTX, { ...INPUT, country: 'DE' });
    expect(run).toThrow('bad_phone');
    expect(run).not.toThrow(/2025550155/);
  });

  it('is taken in exactly the 33 countries of the page', () => {
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    const offered = letters
      .flatMap((a) => letters.map((b) => a + b))
      .filter((country) => {
        // A number that belongs nowhere: a country of the list gets as far as looking at it.
        const run = () => createPhone.build(CTX, { country, phone: '' });
        return refusalProblems({ code: 'bad_phone', field: 'phone' }, run).length === 0;
      });
    expect(offered.join(' ')).toBe(
      'AR AT AU BR CA CH CL CO DE DK ES FI FR GB HK ID IE IN IT MX MY NL NO NZ PE PH SE SG TH TW US VE VN',
    );
    const run = () => createPhone.build(CTX, { ...INPUT, country: 'us' });
    expect(refusalProblems({ code: 'unknown_country', field: 'country' }, run)).toEqual([]);
  });
});

describe('createPhone says "not applied" only when nothing was made', () => {
  const REFUSAL = { Code: 3851, Message: 'The number is not valid.' };
  const parse = (json: unknown, status?: number) =>
    createPhone.parse(CTX, INPUT, reply(json, status));

  it.each([
    ['an id that cannot be read', { AdExtensionIdentities: [{ Id: 2 ** 53 }] }, 200],
    [
      'two extensions',
      { AdExtensionIdentities: [{ Id: '9000001101' }, { Id: '9000001102' }] },
      200,
    ],
    [
      'an id beside a fault',
      { AdExtensionIdentities: [{ Id: '9000001101' }], OperationErrors: [REFUSAL] },
      400,
    ],
    [
      'an unreadable id beside an error',
      { AdExtensionIdentities: [{ Id: null }], NestedPartialErrors: [{ ...REFUSAL, Index: 0 }] },
      200,
    ],
  ])('%s leaves the outcome open', (_what, json, status) => {
    expect(parse(json, status)).toMatchObject({ ok: false, error: { outcome: 'unknown' } });
  });

  it('a fault alone made nothing', () => {
    const answer = parse({ OperationErrors: [REFUSAL] }, 400);
    expect(answer).toMatchObject({ ok: false, error: { code: '3851', outcome: 'not_applied' } });
  });
});

it('attachPhone refuses what is no id', () => {
  const ids = { campaignId: '9000000301', extensionId: '9000001101' };
  for (const field of ['campaignId', 'extensionId']) {
    const run = () => attachPhone.build(CTX, { ...ids, [field]: '' });
    expect(refusalProblems({ code: 'bad_id', field }, run)).toEqual([]);
  }
});

it('notes say what a caller must know', () => {
  expect(Object.keys(CALL_NOTES)).toEqual(['createPhone', 'attachPhone']);
  expect(CALL_NOTES.createPhone?.note).toMatch(/not confirmed.*a repeat.* second number/);
  expect(CALL_NOTES.attachPhone?.note).toContain('Only for a campaign without a number');
});

it('an answer of another form beside an error leaves open whether the number is there', () => {
  const json = { AdExtensionIdentities: { Id: '9000001101' }, OperationErrors: [{ Code: 1042 }] };
  expect(createPhone.parse(CTX, INPUT, reply(json))).toMatchObject({
    ok: false,
    error: { class: 'policy', outcome: 'unknown' },
  });
});
