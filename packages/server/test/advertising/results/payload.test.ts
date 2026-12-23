import { describe, expect, it } from 'vitest';
import { resultPayload } from '../../../src/advertising/results/payload.ts';
import type { ResultPlatform } from '../../../src/advertising/results/wire-shape.ts';
import { factsOf, type ResultAttack, resultAttack } from './attacks/cases.ts';

/** What the case says the function returns. */
const expected = (attack: ResultAttack): unknown =>
  JSON.parse(
    / returns (\{.*\}|"[^"]*"|true|false|null)/.exec(attack.expect[0] ?? '')?.[1] ?? 'not said',
  );

type Input = Parameters<typeof resultPayload>[0];

const granted = { leaves: true, hashes: true, consent: 'granted', rule: 'granted' } as const;
const unknown = { leaves: true, hashes: false, consent: 'unknown', rule: 'not_protected' } as const;

const EVERY_CLICK_ID = {
  gclid: 'Cj0KCQtestA',
  gbraid: '0AAAAAtestB',
  wbraid: 'CjkKtestC',
  fbclid: 'IwAR0testA',
  msclkid: 'a1b2c3d4e5f6a7b8',
  ttclid: 'E.C.P.testA',
  li_fat_id: 'b7c1d2e3-aaaa-bbbb-cccc-d4e5f6a7b8c9',
  dclid: 'notOfAnyPlatform',
};

const input: Input = {
  platform: 'google',
  eventKey: 'k1',
  kind: 'won',
  at: '2026-07-01T10:00:00.000Z',
  value: { valueMinor: 125_000, currency: 'USD' },
  clickIds: EVERY_CLICK_ID,
  platformLeadId: '7012345678901234567',
  landedAt: '2026-06-10T09:00:00.000Z',
  originAt: '2026-06-09T08:00:00.000Z',
  email: 'ann@example.com',
  phone: '+15125550143',
  leave: granted,
};

const sent = (change: Partial<Input>) => {
  const got = resultPayload({ ...input, ...change });
  if (!got.ok) throw new Error('no_id');
  return got;
};

const table: [ResultPlatform, Record<string, string>, string][] = [
  ['google', { gclid: 'Cj0KCQtestA', gbraid: '0AAAAAtestB', wbraid: 'CjkKtestC' }, 'gclid'],
  ['meta', { fbclid: 'fb.1.1781082000000.IwAR0testA' }, 'fbclid'],
  ['microsoft', { msclkid: 'a1b2c3d4e5f6a7b8' }, 'msclkid'],
  ['tiktok', { ttclid: 'E.C.P.testA' }, 'ttclid'],
  ['linkedin', { li_fat_id: 'b7c1d2e3-aaaa-bbbb-cccc-d4e5f6a7b8c9' }, 'li_fat_id'],
];

describe.each(table)('resultPayload for %s', (platform, clickIds, clickId) => {
  it('holds these members and no other', () => {
    expect(sent({ platform })).toEqual({
      ok: true,
      result: {
        key: 'k1',
        kind: 'won',
        at: '2026-07-01T10:00:00.000Z',
        valueMinor: 125_000,
        currency: 'USD',
        clickIds,
        platformLeadId: '7012345678901234567',
        email: 'ann@example.com',
        phone: '+15125550143',
        consent: 'granted',
      },
      sentWith: { clickId, leadId: true, hashes: true, consent: 'granted', rule: 'granted' },
    });
  });

  it('holds nothing of the address or the number without hashes, also inside ids', () => {
    const numbers = ['+15125550143', '15125550143', '5125550143', '512-555-0143', '(512) 555 0143'];
    const hidden = [
      ...numbers,
      '1.512.555.0143',
      '001 512 555 0143',
      'ann@example.com',
      'ann%40example.com',
      'ann%2540example.com',
      '%61%6E%6E%40example.com',
      'ann\uFF20example.com',
      'ann\uFF0540example.com',
      'ann%EF%B9%ABexample.com',
      'Ann Example',
    ];
    for (const text of hidden.flatMap((one) => [one, `ab${one}cd`])) {
      const got = resultPayload({
        ...input,
        platform,
        leave: unknown,
        clickIds: Object.fromEntries(Object.keys(EVERY_CLICK_ID).map((name) => [name, text])),
        platformLeadId: text,
      });
      expect(got).toEqual({ ok: false, reason: 'no_id' });
    }
    const json = JSON.stringify(sent({ platform, leave: unknown }));
    for (const part of [...numbers, '5550143', 'ann@', 'example.com']) {
      expect(json).not.toContain(part);
    }
    expect(sent({ platform, leave: unknown }).result).toMatchObject({ email: null, phone: null });
  });

  it('names no value for a qualified result', () => {
    expect(sent({ platform, kind: 'qualified' }).result).toMatchObject({
      valueMinor: null,
      currency: null,
    });
  });
});

describe('ids and what is left of them', () => {
  const only = (platform: ResultPlatform, id: string, phone: string) =>
    resultPayload({
      ...input,
      platform,
      clickIds: { msclkid: id, li_fat_id: id },
      platformLeadId: null,
      phone,
      leave: unknown,
    }).ok;

  it('leaves out an id that holds the number, however each is written', () => {
    for (const [id, phone] of [
      ['612345678', '+34612345678'],
      ['0151.1234.5678', '+4915112345678'],
      ['4915112345678', '0151 12345678'],
      ['abc5812345', '+354 581 2345'],
      ['x5125550143999', '+1 512 555 0143 ext 7'],
      ['0041791234567', '+1 512 555 0143 / +41 79 123 45 67'],
      ['15112345678', '4915112345678'],
      ['015112345678', '49 151 12345678'],
      ['12345678', '+999 (0)12345678'],
      ['5125550143', '512 555 0143 #7'],
      ['5125550143', '512 555 0143 & 512 555 0199'],
      ['51255501%43', '+15125550143'],
      ['512%35550143', '+15125550143'],
      ['\u0665\u0661\u0662\u0665\u0665\u0665\u0660\u0661\u0664\u0663', '+15125550143'],
    ] as const) {
      expect(only('microsoft', id, phone), `${id} ${phone}`).toBe(false);
    }
    expect(only('microsoft', 'a1b2c3d4e5f6a7b8', '+15125550143')).toBe(true);
    expect(only('linkedin', 'a1b2', '12')).toBe(true);
  });

  it('keeps a ready fbclid and gives a bare one the instant of the click', () => {
    const fbclid = (change: Partial<Input>) =>
      sent({ platform: 'meta', ...change }).result.clickIds.fbclid;
    const ready = 'fb.1.1700000000000.IwAR0testA.Bg';
    expect(fbclid({ clickIds: { fbclid: ready } })).toBe(ready);
    expect(fbclid({ landedAt: null })).toBe(`fb.1.${Date.parse(input.originAt)}.IwAR0testA`);
    expect(fbclid({ landedAt: 'soon', originAt: 'never' })).toBeUndefined();
  });

  it('sends TikTok nothing without a lead id', () => {
    expect(resultPayload({ ...input, platform: 'tiktok', platformLeadId: null })).toEqual({
      ok: false,
      reason: 'no_id',
    });
  });

  it('sends by hashes alone, and says names only of what went', () => {
    const got = sent({ clickIds: {}, platformLeadId: null, email: '', phone: '+15125550143' });
    expect(got.result).toMatchObject({ clickIds: {}, email: null, phone: '+15125550143' });
    expect(got.sentWith).toMatchObject({ clickId: null, leadId: false, hashes: true });
    expect(sent({ email: null, phone: null }).sentWith.hashes).toBe(false);
    expect(
      resultPayload({ ...input, clickIds: {}, platformLeadId: null, email: ' ', phone: '' }).ok,
    ).toBe(false);
  });

  it('takes no value that is none, and nothing from a refusal', () => {
    const named = { valueMinor: 1, currency: 'Ann Example' };
    expect(sent({ value: named }).result).toMatchObject({ valueMinor: null, currency: null });
    const refused = { leaves: false, reason: 'denied', deniedBy: null } as never;
    expect(resultPayload({ ...input, leave: refused })).toEqual({ ok: false, reason: 'no_id' });
  });
});

const run = (attack: ResultAttack) => {
  const got = resultPayload(factsOf(attack, 'resultPayload') as unknown as Input);
  expect(got).toStrictEqual(expected(attack));
};

describe('attack cases', () => {
  it('leaks-1: An e-mail address as click id', () => {
    run(resultAttack('leaks-1'));
  });
  it('leaks-2: An e-mail address as click id, encoded', () => {
    run(resultAttack('leaks-2'));
  });
  it('leaks-3: An e-mail address as lead id at Meta, beside a good click id', () => {
    run(resultAttack('leaks-3'));
  });
  it('leaks-4: A phone number as msclkid', () => {
    run(resultAttack('leaks-4'));
  });
  it('leaks-5: A phone number as li_fat_id, no hashes allowed', () => {
    run(resultAttack('leaks-5'));
  });
  it('leaks-6: A German number with its leading zero as li_fat_id', () => {
    run(resultAttack('leaks-6'));
  });
  it('leaks-7: A phone number inside a longer click id', () => {
    run(resultAttack('leaks-7'));
  });
  it('leaks-8: A phone number inside a lead id', () => {
    run(resultAttack('leaks-8'));
  });
  it('leaks-9: Unknown consent: address and number are handed in and do not come out', () => {
    run(resultAttack('leaks-9'));
  });
  it('leaks-10: A bare fbclid gets the instant of the click, not that of the sale', () => {
    run(resultAttack('leaks-10'));
  });
  it('leaks-11: TikTok without a lead id: hashes alone are not sent', () => {
    run(resultAttack('leaks-11'));
  });
  it('leaks-12: A qualified result names no value', () => {
    run(resultAttack('leaks-12'));
  });
  it('wrong-place-17: Click ids of other platforms in a result for Google', () => {
    run(resultAttack('wrong-place-17'));
  });
  it('wrong-place-18: Only a click id of Meta in a result for Google', () => {
    run(resultAttack('wrong-place-18'));
  });
});
