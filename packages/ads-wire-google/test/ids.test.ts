import { describe, expect, it } from 'vitest';
import {
  adGroupId,
  adId,
  assetGroupAdId,
  assetGroupId,
  campaignId,
  checkMarker,
  checkNamed,
  digits,
  keywordId,
  lastId,
  letterOf,
  letterOfKind,
  readAdId,
  readCampaignId,
  readGroupId,
  readKeywordId,
  resource,
} from '../src/ids.ts';

const ctx = { accountId: '1234567890' };
const LONGEST = '9999999999999999999';

/** Each form that no id may have; the Arabic digits are U+0661 and U+0662. */
const WRONG = [
  '',
  ' ',
  ' 1',
  '1 ',
  '1\n',
  '1~2',
  '1~2~X',
  '1~2~s',
  'g',
  '-1',
  '1/../2',
  '../1',
  '١٢',
  '12345678901234567890',
  '012',
  '0',
  '1~~2',
  '1~2~S~3',
  '1.5',
  '1e3',
  'g1~ads',
  'G1',
  "1' OR 1=1",
  '1%2F2',
  'customers/1234567890',
];

/** The error names the member and does not quote what was passed in. */
function refuses(run: () => unknown, value: unknown): void {
  expect(run).toThrow(TypeError);
  try {
    run();
  } catch (error) {
    const { message } = error as Error;
    if (typeof value === 'string' && value.trim().length > 1) {
      expect(message).not.toContain(value);
    }
  }
}

describe('numbers', () => {
  it.each(['1', '10', '1234567890', LONGEST])('takes %s', (value) => {
    expect(digits(value, 'campaign')).toBe(value);
  });

  it.each(WRONG.filter((value) => !/^\d+~\d+$/.test(value)))('refuses %j', (value) => {
    refuses(() => digits(value, 'campaign'), value);
  });

  it.each([1, null, undefined, {}, ['1'], { toString: () => '1' }])('refuses %j', (value) => {
    expect(() => digits(value, 'campaign')).toThrow(
      new TypeError('campaign does not have the expected form'),
    );
  });
});

describe('every id is read back as it was made', () => {
  it.each(['S', 'P', 'D', 'O'] as const)('campaign %s', (letter) => {
    for (const budget of ['0', '777', LONGEST]) {
      const parts = { campaign: '111', budget, letter };
      expect(campaignId(parts)).toBe(`111~${budget}~${letter}`);
      expect(readCampaignId(campaignId(parts))).toEqual(parts);
    }
  });

  it('ad group and asset group', () => {
    expect(readGroupId(adGroupId('222'))).toEqual({ kind: 'ad_group', id: '222' });
    expect(assetGroupId('333')).toBe('g333');
    expect(readGroupId(assetGroupId(LONGEST))).toEqual({ kind: 'asset_group', id: LONGEST });
  });

  it('ad and the ad of an asset group', () => {
    expect(adId('222', '444')).toBe('222~444');
    expect(readAdId(adId('222', '444'))).toEqual({ kind: 'ad', adGroup: '222', ad: '444' });
    expect(assetGroupAdId('333')).toBe('g333~ad');
    expect(readAdId(assetGroupAdId('333'))).toEqual({ kind: 'asset_group', id: '333' });
  });

  it('keyword', () => {
    expect(keywordId('222', '555')).toBe('222~555');
    expect(readKeywordId(keywordId('222', '555'))).toEqual({ adGroup: '222', criterion: '555' });
  });
});

describe('a wrong id', () => {
  // `1~2` is the right form of an ad and of a keyword.
  const notPairs = WRONG.filter((value) => value !== '1~2');

  it.each(WRONG)('is no campaign id: %j', (value) => {
    refuses(() => readCampaignId(value), value);
  });

  it.each(WRONG)('is no group id: %j', (value) => {
    refuses(() => readGroupId(value), value);
  });

  it.each(notPairs)('is no ad id or keyword id: %j', (value) => {
    refuses(() => readAdId(value), value);
    refuses(() => readKeywordId(value), value);
  });

  it('an id of another object is refused', () => {
    expect(() => readCampaignId('222~444')).toThrow(TypeError);
    expect(() => readGroupId('g1~ad')).toThrow(TypeError);
    expect(() => readKeywordId('g1~ad')).toThrow(TypeError);
    expect(() => readAdId('111~777~S')).toThrow(TypeError);
  });

  it('is not built', () => {
    for (const value of ['', '-1', '0', '01', '1~2', '1/2']) {
      expect(() => adGroupId(value)).toThrow(TypeError);
      expect(() => assetGroupId(value)).toThrow(TypeError);
      expect(() => assetGroupAdId(value)).toThrow(TypeError);
      expect(() => adId('1', value)).toThrow(TypeError);
      expect(() => adId(value, '1')).toThrow(TypeError);
      expect(() => keywordId('1', value)).toThrow(TypeError);
      expect(() => keywordId(value, '1')).toThrow(TypeError);
      expect(() => campaignId({ campaign: value, budget: '1', letter: 'S' })).toThrow(TypeError);
    }
    expect(() => campaignId({ campaign: '1', budget: '00', letter: 'S' })).toThrow(TypeError);
    expect(() => campaignId({ campaign: '1', budget: '', letter: 'S' })).toThrow(TypeError);
    expect(() => campaignId({ campaign: '1', budget: '2', letter: 'X' as 'S' })).toThrow(
      new TypeError('letter does not have the expected form'),
    );
  });
});

describe('the letter of a campaign', () => {
  it('comes from the channel type', () => {
    const types = ['SEARCH', 'PERFORMANCE_MAX', 'DEMAND_GEN', 'DISPLAY', 'toString', ''];
    expect(types.map(letterOf)).toEqual(['S', 'P', 'D', 'O', 'O', 'O']);
  });

  it('comes from our kind, or is none', () => {
    const kinds = ['search', 'performance_max', 'demand_gen', 'feed', 'product'] as const;
    expect(kinds.map(letterOfKind)).toEqual(['S', 'P', 'D', null, null]);
  });
});

describe('resource names', () => {
  it.each(['111', '-1', '-9', '222~555'])('take the id %s', (id) => {
    expect(resource(ctx, 'adGroupCriteria', id)).toBe(`customers/1234567890/adGroupCriteria/${id}`);
  });

  it.each(['', '0', '-0', '1/2', '../1', '1~2~3', '-1~2', '1~-2', 'g1', '1\n'])(
    'refuse the id %j',
    (id) => {
      expect(() => resource(ctx, 'campaigns', id)).toThrow(TypeError);
    },
  );

  it('refuse another account or collection', () => {
    for (const accountId of ['', '123-456-7890', '1234567890/campaigns', '-1']) {
      expect(() => resource({ accountId }, 'campaigns', '1')).toThrow(
        new TypeError('accountId does not have the expected form'),
      );
    }
    for (const collection of ['', 'campaigns/1', '..', 'a b']) {
      expect(() => resource(ctx, collection, '1')).toThrow(TypeError);
    }
  });

  it('give their last part', () => {
    expect(lastId('customers/1234567890/campaigns/111')).toBe('111');
    expect(lastId('customers/1234567890/adGroupAds/222~444')).toBe('222~444');
    expect(lastId('111')).toBe('111');
    expect(lastId('customers/1234567890/')).toBe('');
    expect(() => lastId(undefined as unknown as string)).toThrow(TypeError);
  });
});

describe('the marker', () => {
  const marker = 'abcdefgh2345';

  it('is twelve characters of base32', () => {
    expect(checkMarker(marker)).toBe(marker);
    expect(checkMarker('zzzzzz777777')).toBe('zzzzzz777777');
    for (const wrong of [
      '',
      'abcdefgh234',
      'abcdefgh23456',
      'ABCDEFGH2345',
      'abcdefgh2301',
      `${marker}\n`,
    ]) {
      expect(() => checkMarker(wrong)).toThrow(
        new TypeError('marker does not have the expected form'),
      );
    }
  });

  it('ends a name that has more before it', () => {
    expect(checkNamed(`Spring offer [${marker}]`, marker)).toBe(`Spring offer [${marker}]`);
    for (const wrong of [
      `[${marker}]`,
      ` [${marker}]`,
      `   [${marker}]`,
      `Spring offer[${marker}]`,
      `Spring offer [${marker}] `,
      'Spring offer [zzzzzz777777]',
      'Spring offer',
    ]) {
      expect(() => checkNamed(wrong, marker)).toThrow(TypeError);
    }
    expect(() => checkNamed('Spring offer [x]', 'x')).toThrow(TypeError);
  });
});
