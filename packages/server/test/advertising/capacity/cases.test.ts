// @vitest-environment node
// The reader of the cases about capacity, and what the cases must hold: every sentence of Q41.2209, of
// Q41.2210 points 1 to 3 and of Q41.2212 has at least one. Playing them is the work of the steps that build
// the limit (TADRS02a) and the places (TADRS10). Two sentences of Q41.2212 are about the staff's procedure and
// about who asks, and no table of answers can hold them; TADRS11a tests them: a change goes through
// `managedSettings.set` with its audit row, and who has its keys off never asks.
import { describe, expect, it } from 'vitest';
import { ADS_PLATFORMS } from '../../../src/advertising/transport/platforms.ts';
import { limitCases, parseLimitCases, parsePlacesCases, placesCases } from './cases.ts';

const limits = limitCases();
const places = placesCases();
const byId = new Map([...limits, ...places].map((one) => [one.id, one]));

describe('the reader', () => {
  const limit = limits[0] as object;
  const place = places.find(({ id }) => id === 'last_place') as (typeof places)[number];
  const [take] = place.calls;
  const read = { limit: parseLimitCases, places: parsePlacesCases };
  const first = { ...take, at: '2027-03-01T10:00:00Z' };
  const ends = { do: 'ends', at: '2027-03-01T10:00:00Z', tenant: 'tenant_a', how: 'released' };

  it.each<[string, 'limit' | 'places', object, string]>([
    ['a further member', 'limit', { ...limit, note: 1 }, 'Unrecognized key: "note"'],
    ['a limit that is no whole number', 'limit', { ...limit, limit: 1.5 }, 'limit: Invalid'],
    ['a setting without its members', 'limit', { ...limit, setting: {} }, 'setting.on: Invalid'],
    [
      'a platform that is not built',
      'limit',
      { ...limit, platform: 'amazon' },
      'platform: Invalid',
    ],
    ['a further member', 'places', { ...place, note: 1 }, 'Unrecognized key: "note"'],
    [
      'a further member of a call',
      'places',
      { ...place, calls: [{ ...take, asked: 1 }] },
      'calls.0: Unrecognized key: "asked"',
    ],
    ['a call before the one before', 'places', { ...place, calls: [first, take] }, 'calls.1.at: '],
    [
      'the end of what does not run',
      'places',
      { ...place, calls: [take, { ...ends, external: 'ext_n', ours: 'our_n' }] },
      'calls.1: no such route runs',
    ],
    ['a case in which nobody asks', 'places', { ...place, calls: [] }, 'calls: nobody asks'],
  ])('refuses %s (%s)', (_, which, one, problem) => {
    expect(() => read[which](JSON.stringify([one]))).toThrow(problem);
  });
});

describe('the cases', () => {
  /** Each sentence, and the cases that hold it. */
  const SENTENCES: Record<string, Record<string, string>> = {
    'Q41.2209': {
      'a member that is not set has the default': `google_default meta_default microsoft_default tiktok_default linkedin_default
        empty_value empty_row another_platforms_row`,
      'a broken value counts as not set and is named: a text':
        'accounts_text forms_text daily_requests_text per_account_daily_text',
      'a fraction':
        'accounts_fraction forms_fraction daily_requests_fraction per_account_daily_fraction',
      'below 0': 'accounts_below_0 forms_below_0 daily_requests_below_0 per_account_daily_below_0',
      'above 1,000,000': `accounts_above_a_million forms_above_a_million daily_requests_above_a_million
        per_account_daily_above_a_million largest_number`,
      null: 'accounts_null daily_requests_null per_account_daily_null',
      '`on`': 'on_as_a_text on_as_a_number',
      'a further member': 'further_member',
      '`passes`': 'passes_101 passes_no_id passes_a_number passes_one_id_as_a_text',
      'two at once': 'two_members_broken',
      'a division by 0': 'per_account_daily_0 per_account_daily_0_without_a_default',
      'the whole row, the whole value': `row_that_is_a_number row_that_is_a_list row_that_is_null value_that_is_a_text
        value_that_is_a_list value_that_is_a_number another_platforms_row_broken`,
      'the smaller of the two': `google_raises_our_access pace_is_the_smaller accounts_are_the_smaller
        fewer_requests_for_each all_members_set accounts_above_the_default
        forms_are_no_limit_of_accounts no_accounts`,
      'rounded down': `rounded_down_just_below rounded_at_the_whole requests_for_less_than_one
        requests_for_exactly_one no_requests`,
      'one of the two is missing':
        'requests_without_their_part part_without_the_requests both_where_there_was_none',
    },
    'Q41.2210.1': {
      'a live route of this tenant, by either id: `taken`, no row':
        'account_that_runs account_that_runs_leaves_no_row',
      'of this tenant only': 'account_of_another_tenant place_of_another_tenant',
      'a place that is held is prolonged':
        'renewed_at_a_full_platform renewed_before_older_ones renewal_prolongs',
      'whatever the limit': 'renewed_at_a_lowered_limit',
    },
    'Q41.2210.2': {
      'live routes of kind `account` at the platform':
        'what_does_not_count account_of_another_tenant_with_room freeing_does_not_end_an_account',
      'places with `until` in the future':
        'hold_that_ended hold_of_a_request_that_ended connections_and_requests_count_together',
      'that no live route stands for yet': 'place_that_became_a_route request_that_became_a_route',
      'waiting rows that are older': 'newcomer_behind_the_queue one_tenant_with_two_accounts',
      'and seen in the last 36 hours': 'waiting_for_36_hours seen_again_within_36_hours',
    },
    'Q41.2210.3': {
      'below the limit': 'last_place limit_of_nothing two_places_for_three',
      '`asked_at` never moves': 'asked_at_never_moves back_after_40_hours',
      'the oldest comes first': 'oldest_first mixed_queue_by_age',
    },
    'Q41.2210': {
      '`ads_capacity_free`': 'place_given_back nobody_frees_for_another turn_given_back',
    },
    'Q41.2211': {
      'a limit below what runs stops nothing': 'limit_below_what_runs',
      'a reconnect asks again': 'connected_again_after_the_end',
    },
    'Q41.2212': {
      '`on: false` answers `taken` to everybody and still counts':
        'switched_off platform_switched_off switched_off_while_some_wait',
      'one tenant: its id in `passes`': 'tenant_that_passes',
      'at most 100': 'passes_two passes_100',
      'with the next call': 'tenant_passes_from_the_next_call limit_raised',
    },
  };
  const idsOf = (text: string) => text.split(/\s+/);

  it.each(
    Object.entries(SENTENCES).flatMap(([requirement, sentences]) =>
      Object.entries(sentences).map(
        ([sentence, ids]) => [requirement, sentence, idsOf(ids)] as const,
      ),
    ),
  )('%s: %s', (_, __, ids) => {
    expect(ids.filter((id) => !byId.has(id))).toEqual([]);
  });

  it('every case is named above, and no id stands in both files', () => {
    const named = new Set(
      Object.values(SENTENCES).flatMap((all) => Object.values(all).flatMap(idsOf)),
    );
    expect([...byId.keys()].filter((id) => !named.has(id))).toEqual([]);
    expect(byId.size).toBe(limits.length + places.length);
  });

  it('the defaults are the table of Q41.2209', () => {
    const table = Object.keys(ADS_PLATFORMS).map((platform) => {
      const one = limits.find(({ id }) => id === `${platform}_default`);
      expect(one !== undefined && !Object.hasOwn(one, 'stored')).toBe(true);
      const { accounts, dailyRequests, perAccountDaily, forms } = one?.setting ?? {};
      return [platform, accounts, dailyRequests, perAccountDaily, one?.limit, forms];
    });
    expect(table).toEqual([
      ['google', 4450, 15_000, 75, 200, null],
      ['meta', 1200, null, null, 1200, null],
      ['microsoft', 1215, null, null, 1215, null],
      ['tiktok', 3370, null, null, 3370, 210],
      ['linkedin', 1150, null, null, 1150, null],
    ]);
  });

  it('what is broken is not in force, and what is not broken stays as it was stored', () => {
    for (const { id, platform, stored, setting, broken } of limits) {
      const row = (stored as Record<string, unknown> | undefined)?.[platform];
      if (broken.includes(platform) || typeof row !== 'object' || row === null) continue;
      for (const [member, value] of Object.entries(row)) {
        const inForce = (setting as Record<string, unknown>)[member];
        if (broken.includes(`${platform}.${member}`))
          expect([id, inForce]).not.toEqual([id, value]);
        else expect([id, member, inForce]).toEqual([id, member, value]);
      }
    }
  });

  it('a connection holds its place for 10 minutes, a managed request for 36 hours', () => {
    const takes = places.flatMap(({ calls }) => calls.filter((it) => it.do === 'take'));
    expect(takes.length).toBeGreaterThan(90);
    for (const { subject, minutes } of takes)
      expect([subject, minutes]).toEqual([subject, subject.startsWith('ext_') ? 10 : 2160]);
    // Who waits is counted among those that wait.
    expect(takes.filter(({ answer, waiting }) => answer === 'wait' && waiting === 0)).toEqual([]);
  });
});
