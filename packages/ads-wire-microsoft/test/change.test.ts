// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { CHANGE_NOTES, setBid, setBudget, setEndDay, setStatus } from '../src/change.ts';
import type { WireObjectKind, WireRequest, WireResponse, WireStatus } from '../src/wire.ts';
import { BASE_CONTEXT, refusalProblems, runFixtures } from './fixtures.ts';

runFixtures('setStatus', setStatus, accountOf);
runFixtures('setBudget', setBudget, accountOf);
runFixtures('setEndDay', setEndDay, accountOf);
runFixtures('setBid', setBid, accountOf);

const BID = { strategy: 'max_clicks', targetMinor: null, maxClickMinor: null } as const;
const END = { campaignId: '9000000301', adGroupIds: ['9000000401'], endDay: '2027-02-28' };
const bodyOf = (request: WireRequest) => JSON.parse(request.body as string);
const answered = (json: unknown): WireResponse => ({
  status: 200,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(json)),
});

describe('setStatus', () => {
  const KINDS: [WireObjectKind, string, string | null, string][] = [
    ['campaign', 'Campaigns', 'AccountId', 'CampaignIds'],
    ['ad_group', 'AdGroups', 'CampaignId', 'AdGroupIds'],
    ['ad', 'Ads', 'AdGroupId', 'AdIds'],
    ['keyword', 'Keywords', 'AdGroupId', 'KeywordIds'],
  ];
  const STATES: WireStatus[] = ['active', 'paused', 'removed'];
  const CASES = KINDS.flatMap((kind) => STATES.map((status) => [...kind, status] as const));

  it.each(CASES)('%s: %s, %s, %s, %s', (kind, path, parent, ids, status) => {
    const parentId = kind === 'campaign' ? null : '9000000401';
    const request = setStatus.build(BASE_CONTEXT, {
      kind,
      id: '9000000501',
      parentId,
      status,
    });
    const owner = { [parent as string]: parentId ?? BASE_CONTEXT.accountId };
    const type = kind === 'ad' ? { Type: 'ResponsiveSearch' } : {};
    const word = status === 'active' ? 'Active' : 'Paused';
    expect(request.method).toBe(status === 'removed' ? 'DELETE' : 'PUT');
    expect(request.url.endsWith(`/v13/${path}`)).toBe(true);
    expect(bodyOf(request)).toEqual(
      status === 'removed'
        ? { ...owner, [ids]: ['9000000501'] }
        : { ...owner, [path]: [{ ...type, Id: '9000000501', Status: word }] },
    );
    expect(accountOf(request)).toBe(BASE_CONTEXT.accountId);
  });

  it.each(STATES)('%s: a parentId given for a campaign changes nothing', (status) => {
    const campaign = { kind: 'campaign', id: '9000000301', status } as const;
    const request = setStatus.build(BASE_CONTEXT, { ...campaign, parentId: null });
    // An account of somebody else, and what is no id at all.
    for (const parentId of ['9000000999', BASE_CONTEXT.accountId, 'x']) {
      expect(setStatus.build(BASE_CONTEXT, { ...campaign, parentId })).toEqual(request);
    }
    expect(bodyOf(request).AccountId).toBe(BASE_CONTEXT.accountId);
    expect(accountOf(request)).toBe(BASE_CONTEXT.accountId);
  });

  it('refuses a status and a kind it does not know', () => {
    const input = { kind: 'campaign', id: '1', parentId: null, status: 'paused' } as const;
    for (const [field, wrong] of [
      ['status', { ...input, status: 'enabled' as never }],
      ['kind', { ...input, kind: 'constructor' as never }],
    ] as const) {
      const build = () => setStatus.build(BASE_CONTEXT, wrong);
      expect(refusalProblems({ code: 'not_supported', field }, build)).toEqual([]);
    }
  });
});

describe('setEndDay', () => {
  const groups = (count: number) =>
    Array.from({ length: count }, (_, i) => String(9_000_010_001 + i));

  it.each([1, 3, 1000])('sends %i ad groups in one request', (count) => {
    const adGroupIds = groups(count);
    const request = setEndDay.build(BASE_CONTEXT, { ...END, adGroupIds });
    const body = bodyOf(request);
    expect(body.AdGroups.map((group: { Id: string }) => group.Id)).toEqual(adGroupIds);
    expect(body.AdGroups.at(-1).EndDate).toEqual({ Day: 28, Month: 2, Year: 2027 });
    expect(new TextEncoder().encode(request.body as string).length).toBeLessThan(262_144);
  });

  it('keeps 1,000 ad groups with the longest ids under the body limit', () => {
    const adGroupIds = groups(1000).map((id) => id.padStart(19, '9'));
    const request = setEndDay.build(BASE_CONTEXT, { ...END, adGroupIds });
    expect(new TextEncoder().encode(request.body as string).length).toBeLessThan(262_144);
  });

  it('never claims that nothing happened after a refusal in the middle', () => {
    const answer = setEndDay.parse(
      BASE_CONTEXT,
      { ...END, adGroupIds: groups(1000) },
      answered({ PartialErrors: [{ Index: 500, Code: 1231 }] }),
    );
    expect(answer).toMatchObject({ ok: false, error: { code: '1231', outcome: 'unknown' } });
  });

  it('is unknown also when the one ad group was refused', () => {
    const answer = setEndDay.parse(
      BASE_CONTEXT,
      END,
      answered({ PartialErrors: [{ Index: 0, Code: 1231 }] }),
    );
    expect(answer).toMatchObject({ ok: false, error: { outcome: 'unknown' } });
  });

  it('refuses an end far in the future and an id that is none', () => {
    for (const [code, field, input] of [
      ['bad_day', 'endDay', { ...END, endDay: '2999-01-01' }],
      ['bad_id', 'adGroupIds', { ...END, adGroupIds: ['9000000401', 'x'] }],
    ] as const) {
      const build = () =>
        setEndDay.build(BASE_CONTEXT, { ...input, adGroupIds: [...input.adGroupIds] });
      expect(refusalProblems({ code, field }, build)).toEqual([]);
    }
  });
});

describe('a change of the amount or the bidding', () => {
  it('sends no other field than the one that changes', () => {
    const budget = setBudget.build(BASE_CONTEXT, {
      kind: 'campaign',
      id: '9000000301',
      dailyMinor: 1250,
    });
    expect(bodyOf(budget).Campaigns).toEqual([
      { Id: '9000000301', BudgetType: 'DailyBudgetStandard', DailyBudget: 12.5 },
    ]);
    const bid = setBid.build(BASE_CONTEXT, {
      kind: 'campaign',
      id: '9000000301',
      bid: { ...BID, targetMinor: 900, maxClickMinor: 150 },
    });
    expect(bodyOf(bid).Campaigns).toEqual([
      { Id: '9000000301', BiddingScheme: { Type: 'MaxClicks' } },
    ]);
  });

  it('does not read a refusal as done, wherever it stands', () => {
    const input = { kind: 'campaign', id: '9000000301', dailyMinor: 800 } as const;
    for (const list of [[null, { Code: 1159 }], [{ Index: 7, Code: 1159 }], [{}]]) {
      const answer = setBudget.parse(BASE_CONTEXT, input, answered({ PartialErrors: list }));
      expect(answer.ok).toBe(false);
    }
  });
});

describe('the notes of the changes', () => {
  const note = (operation: string) => CHANGE_NOTES[operation]?.note ?? '';

  it('are one for each operation, and each says when a change is done', () => {
    expect(Object.keys(CHANGE_NOTES)).toEqual(['setStatus', 'setBudget', 'setEndDay', 'setBid']);
    for (const operation of Object.keys(CHANGE_NOTES)) {
      expect(note(operation)).toContain('{} too, is outcome unknown');
      expect(note(operation)).toContain('unconfirmed');
    }
  });

  it('say what a caller must know', () => {
    expect(note('setStatus')).toContain('only after readTargets showed a wanted place in force');
    expect(note('setStatus')).toContain('removing it twice may give a not-found code');
    expect(note('setBudget')).toContain('takes back nothing that was spent');
    expect(note('setBudget')).toContain('1159');
    expect(note('setEndDay')).toContain('wakes up an expired ad group');
    expect(note('setEndDay')).toContain('lists them right before');
    expect(note('setBid')).toContain('nothing caps a click');
    expect(note('setBid')).toContain("only in Microsoft's screens or in the live check");
  });
});
