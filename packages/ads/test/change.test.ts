// @vitest-environment node
// Q41.107: the key of a change and the marker of a created object.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { adContentHash, planPath } from '../src/change.ts';
import {
  type ChangeAction,
  type ChangeBasis,
  changeKey,
  objectMarker,
  type PlanAd,
} from '../src/index.ts';
import { aCampaign, anAd } from './plans.ts';

interface Fixture {
  changes: {
    name: string;
    accountId: string;
    basis: ChangeBasis;
    action: ChangeAction;
    hashed: string;
    key: string;
  }[];
  markers: {
    name: string;
    accountId: string;
    planId: string;
    path: string;
    ad?: PlanAd;
    hashedAd?: string;
    contentHash: string | null;
    hashed: string;
    marker: string;
  }[];
}

const { changes, markers }: Fixture = JSON.parse(
  readFileSync(new URL('./fixtures/keys.json', import.meta.url), 'utf8'),
);

const ACTIONS: Record<ChangeAction['kind'], true> = {
  create_campaign: true,
  create_ad_group: true,
  create_ad: true,
  create_lead_form: true,
  create_keywords: true,
  add_negative_keywords: true,
  set_status: true,
  set_budget: true,
  set_end_day: true,
  set_bid: true,
  set_account_cap: true,
};
const BASES: Record<ChangeBasis['kind'], true> = {
  plan: true,
  policy: true,
  staff: true,
  undo: true,
  test: true,
  runner: true,
  safety: true,
};

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest();

/** RFC 4648 base 32 by way of a text of bits, unlike the package. */
function base32(bytes: Uint8Array): string {
  const bits = [...bytes].map((byte) => byte.toString(2).padStart(8, '0')).join('');
  return (bits.match(/.{5}/g) ?? [])
    .map((five) => 'abcdefghijklmnopqrstuvwxyz234567'[Number.parseInt(five, 2)])
    .join('');
}

const keyOf = (name: string): string => {
  const found = changes.find((c) => c.name.startsWith(name));
  if (!found) throw new Error(`no case ${name}`);
  return found.key;
};

describe('the fixed values', () => {
  it('are at least 20, over every kind of action and basis', () => {
    expect(changes.length + markers.length).toBeGreaterThanOrEqual(20);
    expect(new Set(changes.map((c) => c.action.kind))).toEqual(new Set(Object.keys(ACTIONS)));
    expect(new Set(changes.map((c) => c.basis.kind))).toEqual(new Set(Object.keys(BASES)));
  });

  it.each(changes)('key: $name', ({ accountId, basis, action, hashed, key }) => {
    expect(sha256(hashed).toString('hex')).toBe(key);
    expect(changeKey(accountId, basis, action)).toBe(key);
  });

  it.each(markers)('marker: $name', (c) => {
    if (c.ad !== undefined && c.hashedAd !== undefined) {
      expect(sha256(c.hashedAd).toString('hex')).toBe(c.contentHash);
      expect(adContentHash(c.ad)).toBe(c.contentHash);
    }
    expect(base32(sha256(c.hashed).subarray(0, 8)).slice(0, 12)).toBe(c.marker);
    expect(objectMarker(c.accountId, c.planId, c.path, c.contentHash)).toBe(c.marker);
  });
});

describe('changeKey', () => {
  const plan = (version: number): ChangeBasis => ({ kind: 'plan', planId: 'p', version });

  it('is the same for a create of another version, and another for a budget', () => {
    expect(keyOf('campaign, the next version')).toBe(keyOf('campaign from a plan'));
    expect(keyOf('budget, the next version')).not.toBe(keyOf('budget from a plan'));
    for (const { action } of changes) {
      const same = changeKey('a', plan(1), action) === changeKey('a', plan(2), action);
      expect(same, action.kind).toBe(action.kind.startsWith('create_'));
    }
  });

  it('differs between accounts, plans and markers', () => {
    for (const { action } of changes) {
      const key = changeKey('a', plan(1), action);
      expect(changeKey('b', plan(1), action)).not.toBe(key);
      expect(changeKey('a', { kind: 'plan', planId: 'q', version: 1 }, action)).not.toBe(key);
      if ('marker' in action) {
        const other = { ...action, marker: 'zzzzzzzzzzzz' };
        expect(changeKey('a', plan(1), other)).not.toBe(key);
      }
    }
  });

  const keyword = fc.record({
    text: fc.string({ maxLength: 8, unit: 'binary' }),
    match: fc.constantFrom('exact' as const, 'phrase' as const, 'broad' as const),
  });
  const twoOrders = fc
    .array(keyword, { maxLength: 20 })
    .chain((list) =>
      fc.tuple(
        fc.constant(list),
        fc.shuffledSubarray(list, { minLength: list.length, maxLength: list.length }),
      ),
    );

  it('does not depend on the order of the keywords, and leaves the list as it is', async () => {
    await fc.assert(
      fc.property(twoOrders, ([list, shuffled]) => {
        const before = structuredClone(shuffled);
        const key = (keywords: typeof list) =>
          changeKey('a', plan(1), { kind: 'create_keywords', parentKey: 'c1/g1', keywords });
        expect(key(shuffled)).toBe(key(list));
        expect(shuffled).toEqual(before);
      }),
      { numRuns: 300, seed: 41107 },
    );
  });

  it('takes the match and the text of a keyword', () => {
    const key = (text: string, match: 'exact' | 'broad') =>
      changeKey('a', plan(1), {
        kind: 'create_keywords',
        parentKey: 'c1/g1',
        keywords: [{ text, match }],
      });
    expect(new Set([key('a', 'exact'), key('a', 'broad'), key('b', 'exact')]).size).toBe(3);
  });
});

describe('objectMarker', () => {
  it('always has the shape of a marker', async () => {
    await fc.assert(
      fc.property(fc.string(), fc.string(), fc.string(), (account, planId, path) => {
        expect(objectMarker(account, planId, path, null)).toMatch(/^[a-z2-7]{12}$/);
      }),
      { numRuns: 300, seed: 41108 },
    );
  });

  it('is another for the ad only, when the ad has a new text', () => {
    const all = (ad: PlanAd) => {
      const campaign = aCampaign();
      const group = campaign.adGroups[0]?.key as string;
      const of = (path: string, hash: string | null) => objectMarker('acc', 'p', path, hash);
      return {
        campaign: of(planPath(campaign.key), null),
        group: of(planPath(campaign.key, group), null),
        ad: of(planPath(campaign.key, group, ad.key), adContentHash(ad)),
        form: of(planPath('f1'), null),
      };
    };
    const before = all(anAd());
    const after = all(anAd({ descriptions: ['We repair roofs.', 'Ask for a free quote today.'] }));
    expect(after).toEqual({ ...before, ad: after.ad });
    expect(after.ad).not.toBe(before.ad);
    expect(all(anAd())).toEqual(before);
    expect(new Set(Object.values(before)).size).toBe(4);
  });
});

describe('planPath', () => {
  it('is the whole path', () => {
    expect(planPath('c1')).toBe('c1');
    expect(planPath('c1', 'g1')).toBe('c1/g1');
    expect(planPath('c1', 'g1', 'a1')).toBe('c1/g1/a1');
    expect(planPath('c1', 'g1', { match: 'phrase', text: 'roof / repair' })).toBe(
      'c1/g1/phrase:roof / repair',
    );
  });
});
