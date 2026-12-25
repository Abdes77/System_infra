// @vitest-environment node
// `order.json` holds what the spec says about the order of requests (Q41.1545 to Q41.1551, Q41.1554),
// and says it without a contradiction. That `nextStep` does the same is tested where it is built.
import { describe, expect, it } from 'vitest';
import { wire } from '../../../../../../ads-wire-meta/src/index.ts';
import { type OrderCase, type OrderStep, orderCases, readOrderCases } from './order.ts';

/** Every case, by its change: a case that is lost, renamed or added shows here. */
const IDS: Readonly<Record<string, string>> = {
  create_campaign: `
    plain places_to_find category bid_click bid_target bid_confirmed no_amount managed_country_ch
    managed_one_of_two_abroad managed_no_plan managed_circle_abroad managed_circle_81
    managed_found_abroad connected_country_ch`,
  create_ad_group: `
    no_european_place country_fr one_of_two_places radius_ch city_ch no_payor_at_meta
    no_beneficiary_at_meta place_to_find managed_names_missing managed_names_other
    managed_names_swapped managed_names_same dsa_read_old dsa_read_old_twice dsa_read_fresh
    same_names_age written_meanwhile read_back_wrong read_back_missing read_back_spaces
    connected_both connected_both_no_name connected_none connected_one managed_name_missing
    connected_name_missing our_name_missing name_513 connected_name_513 name_512 end_day_from_mirror
    end_day_from_change end_day_first_ad_set end_day_unknown end_day_unknown_first
    end_day_none_there end_day_one_missing leads calls
    category bid_click verify_sg verify_br managed_country_fr managed_country_pr managed_circle_us
    connected_country_fr`,
  create_ad: `
    picture picture_known picture_largest picture_too_large gif video video_failed_once
    video_failed_twice video_3_hours video_second_3_hours two_headlines two_texts two_descriptions
    two_pictures lead_form phone names_missing_at_meta no_page_access text_1024 text_1500
    headline_256 description_256`,
  create_lead_form: `
    with_page no_page no_page_access`,
  set_status: `
    start_managed start_connected start_removed_set start_no_end start_later_end start_second_page
    start_day_unknown start_no_cap start_cap_5_over start_cap_under_5_over start_share_unknown
    start_share_below_unit start_share_zero start_one_unit start_ad_set start_ad pause removed
    start_managed_abroad start_managed_no_plan pause_managed_abroad pause_managed_no_plan
    removed_managed_abroad`,
  set_budget: `
    raise lower raise_managed_abroad raise_managed_no_plan lower_managed_abroad
    lower_managed_no_plan`,
  set_end_day: `
    three earlier without_end done_one_archived next_one_archived one_added no_ad_set
    earlier_managed_abroad earlier_managed_no_plan first_managed_abroad first_managed_no_plan
    later_managed_abroad mixed_managed_abroad`,
  set_bid: `
    unit_open unit_open_lower unit_differs unit_confirmed cap_taken_away no_way_back
    no_way_back_unknown`,
  set_account_cap: `
    connected first_new_account first_goes_on first_starts_anew first_starts_anew_late
    first_visible_late first_spent_unknown later later_own_unknown later_starts_anew month_reset
    before_old before_exactly_60 share_fell share_fell_between share_fell_before_again
    share_larger share_unknown below_unit_higher_there below_unit_none_there
    below_unit_there_already one_unit_left below_unit_by_change below_unit_before_again visible_after_3_minutes visible_after_16_minutes one_unit_lower
    more_than_unit_lower higher_than_asked whole_currency again_still_lower
    again_lower_at_15_minutes again_not_visible below_spent prepaid ten_changes_a_day`,
  create_keywords: 'refused',
  add_negative_keywords: 'refused',
};

/** The table of Q41.1545: operation, whose step it is and how a lost answer is cleared up, by the key without its end. */
const STEPS: Readonly<Record<string, [operation: string, from: string, after: string | null]>> = {
  create_campaign: ['createCampaign', 'core', 'marker'],
  dsa_read: ['readDsaDefaults', 'binding', 'repeat'],
  dsa_set: ['setDsaDefaults', 'binding', 'repeat'],
  dsa_check: ['readDsaDefaults', 'binding', 'repeat'],
  create_ad_group: ['createAdGroup', 'core', 'marker'],
  upload_image: ['uploadImage', 'core', 'repeat'],
  upload_video: ['uploadVideo', 'core', 'repeat'],
  'upload_video:2': ['uploadVideo', 'binding', 'repeat'],
  video_state: ['videoState', 'core', 'repeat'],
  'video_state:2': ['videoState', 'binding', 'repeat'],
  create_ad: ['createAd', 'core', 'marker'],
  check_end_days: ['listObjects', 'binding', 'repeat'],
  check_cap: ['getAccount', 'binding', 'repeat'],
  set_budget: ['setBudget', 'binding', 'value'],
  end_day: ['setEndDay', 'binding', 'value'],
  bid: ['setBid', 'binding', 'repeat'],
  set_bid: ['setBid', 'binding', 'repeat'],
  cap_before: ['getAccount', 'binding', 'repeat'],
  cap: ['setAccountCap', 'binding', 'value'],
  cap_after: ['getAccount', 'binding', 'repeat'],
  cap_again: ['setAccountCap', 'binding', 'value'],
  cap_check: ['getAccount', 'binding', 'repeat'],
};
/** The steps of the core whose key the spec does not name. */
const NAMELESS: Readonly<Record<string, string | null>> = {
  findTargets: 'repeat',
  createLeadForm: null,
};
/** What the wire makes of an answer, by its first member. */
const ANSWERS: Readonly<Record<string, string>> = {
  readDsaDefaults: 'payor',
  setDsaDefaults: 'ok',
  setAccountCap: 'ok',
  getAccount: 'cap',
  listObjects: 'items',
  videoState: 'state',
  findTargets: '0',
};
const EXTRAS = ['readDsaDefaults', 'setDsaDefaults'];

const MINUTE = 60_000;
const cases = orderCases();
const named = (id: string): OrderCase => {
  const found = cases.find((c) => c.id === id);
  if (!found) throw new Error(`no case ${id}`);
  return found;
};
const keysOf = (id: string) => named(id).steps.map((s) => s.key);
const each = it.each(cases.map((c): [string, OrderCase] => [c.id, c]));
const failure = ({ answer }: OrderStep) =>
  (answer as { error?: { class: string; code: string } } | null)?.error;
/** The status that a change of kind `set_status` asks for. */
const statusOf = (c: OrderCase) => (c.facts.action as { status?: string } | undefined)?.status;

describe('the cases there are', () => {
  it('has each case once', () => {
    const wanted = Object.entries(IDS).flatMap(([change, list]) =>
      list
        .trim()
        .split(/\s+/)
        .map((what) => `${change}.${what}`),
    );
    expect(new Set(wanted).size).toBe(wanted.length);
    expect(cases.map((c) => c.id).sort()).toEqual(wanted.sort());
  });

  it('has a change that is applied for each row of the table that sends something', () => {
    const applied = cases.filter((c) => c.end === 'applied');
    const kinds = new Set(applied.map((c) => c.change));
    const refused = ['create_keywords', 'add_negative_keywords'];
    expect([...kinds, ...refused].sort()).toEqual(Object.keys(IDS).sort());
    const statuses = applied.filter((c) => c.change === 'set_status').map(statusOf);
    expect(new Set(statuses)).toEqual(new Set(['active', 'paused', 'removed']));
  });

  it('sends each step of the table in some case', () => {
    const sent = new Set(cases.flatMap((c) => c.steps.map((s) => s.key)));
    for (const key of Object.keys(STEPS)) {
      const found = [...sent].some((k) => k === key || k?.startsWith(`${key}:`));
      expect(found, key).toBe(true);
    }
  });
});

describe('each case', () => {
  each('%s: keys', (_id, c) => {
    const keys = c.steps.map((s) => s.key);
    keys.forEach((key, i) => {
      if (key === null) return;
      const full = key.replace(/<[ABC]>/, '0193f0a0-7c1e-7b52-9d41-3f6f6c1f2a10');
      expect(full).toMatch(/^[a-z][a-z0-9_]{0,39}(:[a-z0-9_-]{1,40})?$/);
      const again = keys.lastIndexOf(key, i - 1);
      if (i > 0 && again >= 0) {
        // Only a step that was told to wait stands again, directly after itself.
        expect([again, c.steps[i - 1]?.waitMs !== undefined], key).toEqual([i - 1, true]);
      }
    });
  });

  each('%s: steps as the table has them', (_id, c) => {
    for (const s of c.steps) {
      if (s.key === null) {
        expect([s.from, s.after]).toEqual(['core', NAMELESS[s.operation]]);
      } else {
        const want = [...(STEPS[s.key] ?? STEPS[s.key.replace(/:.*/, '')] ?? [])];
        const isStatus = s.key === 'set_status';
        const start = statusOf(c) === 'active';
        const ofCampaign = (c.facts.objectRow as { kind: string } | undefined)?.kind === 'campaign';
        expect([s.operation, s.from, s.after], s.key).toEqual(
          isStatus
            ? [
                'setStatus',
                start && ofCampaign ? 'core' : 'binding',
                statusOf(c) === 'paused' ? 'repeat' : 'value',
              ]
            : want,
        );
      }
      expect([...Object.keys(wire.operations), ...EXTRAS]).toContain(s.operation);
      if (!failure(s)) expect(s.answer).toHaveProperty(ANSWERS[s.operation] ?? 'id');
    }
  });

  each('%s: what can raise spending is last', (_id, c) => {
    c.steps.forEach((s, i) => {
      const raising =
        s.operation === 'setBudget' ||
        s.operation === 'setEndDay' ||
        (s.operation === 'setStatus' && statusOf(c) === 'active');
      expect(s.raises, `${s.key}`).toBe(raising);
      if (raising && c.change !== 'set_end_day') expect(i).toBe(c.steps.length - 1);
      if (c.change === 'set_end_day') expect(raising).toBe(true);
    });
  });

  each('%s: ids it names', (_id, c) => {
    const lead = (c.facts.goal ?? 'visits') === 'leads';
    for (const s of c.steps) {
      const { videos = [] } =
        (c.facts.action as { ad?: { videos: string[] } } | undefined)?.ad ?? {};
      const page = lead || c.facts.goal === 'calls' ? ['page'] : [];
      const want: Record<string, string[]> = {
        createAdGroup: ['campaign', ...page],
        createAd: [
          ...['page', 'ad_set', 'picture'],
          ...(videos.length ? ['video'] : []),
          ...(lead ? ['form'] : []),
        ],
        createLeadForm: ['page'],
        videoState: ['video'],
        listObjects: ['campaign'],
        setStatus: ['object'],
        setBudget: ['object'],
        setEndDay: ['object'],
        setBid: ['object'],
      };
      expect(s.names, `${s.key}`).toEqual(want[s.operation] ?? []);
    }
  });

  each('%s: times', (_id, c) => {
    let now = 0;
    c.steps.forEach((s, i) => {
      // A later time that is left out would read as "with the first step".
      if (now > 0) expect(s.atMs, `${s.key}`).toBeDefined();
      const at = s.atMs ?? 0;
      const before = c.steps[i - 1];
      expect(at).toBeGreaterThanOrEqual(now + (before?.waitMs ?? 0));
      if (before?.waitMs !== undefined) expect(s.key).toBe(before.key);
      now = at;
    });
  });

  each('%s: its end fits its last step', (_id, c) => {
    const last = c.steps.at(-1);
    expect(last?.waitMs).toBeUndefined();
    for (const s of c.steps.slice(0, -1)) expect(failure(s)).toBeUndefined();
    const error = last && failure(last);
    if (error) {
      expect([c.end, c.code]).toEqual(
        error.class === 'quota' ? ['in_flight', null] : [c.end, error.code],
      );
      expect(c.end).not.toBe('applied');
    } else {
      expect(c.end).not.toBe('in_flight');
    }
    if (c.steps.length === 0) expect(c.end).not.toBe('applied');
    // "Not confirmed" is what a read says.
    if (c.code === 'not_confirmed') {
      expect(['getAccount', 'listObjects', 'videoState', 'readDsaDefaults']).toContain(
        last?.operation,
      );
    }
  });
});

describe('the numbers of the spec', () => {
  it('sets the names only from a reading that is under 60 seconds old', () => {
    for (const c of cases) {
      const i = c.steps.findIndex((s) => s.key === 'dsa_set');
      if (i < 0) continue;
      const [read, set] = [c.steps[i - 1], c.steps[i]];
      expect(read?.key, c.id).toMatch(/^dsa_read:/);
      expect((set?.atMs ?? 0) - (read?.atMs ?? 0), c.id).toBeLessThan(MINUTE);
    }
    expect(keysOf('create_ad_group.dsa_read_old').slice(0, 3)).toEqual([
      'dsa_read:1',
      'dsa_read:2',
      'dsa_set',
    ]);
    expect(keysOf('create_ad_group.managed_names_same')).toEqual(['dsa_read:1', 'create_ad_group']);
  });

  it('has names of 512 and 513 characters and pictures of 4,718,000 bytes and one more', () => {
    const name = (id: string) =>
      (named(`create_ad_group.${id}`).facts.advertiser as { legalName: string }).legalName;
    expect([name('name_512').length, name('name_513').length]).toEqual([512, 513]);
    expect(name('name_513').trim()).toHaveLength(513);
    expect(name('connected_name_513')).toBe(name('name_513'));
    const bytes = (id: string) =>
      (named(`create_ad.${id}`).facts.media as { picture: { bytes: number } }).picture.bytes;
    expect([bytes('picture_largest'), bytes('picture_too_large')]).toEqual([4_718_000, 4_718_001]);
  });

  it('gives each ad set that is there now one end day', () => {
    for (const c of cases.filter((k) => k.change === 'set_end_day' && k.end === 'applied')) {
      let rows: unknown = c.facts.adGroupRows;
      for (const s of c.steps) rows = s.facts?.adGroupRows ?? rows;
      const sent = c.steps.map((s) => s.key);
      for (const { id } of rows as { id: string }[]) expect(sent, c.id).toContain(`end_day:${id}`);
    }
    const next = keysOf('set_end_day.next_one_archived');
    expect(next).toEqual(['end_day:<A>', 'end_day:<C>']);
  });

  // The amount asked for stands in no step; what the last look shows must be it.
  it.each(
    cases
      .filter((c) => c.change === 'set_account_cap' && c.steps.length > 0)
      .map((c): [string, OrderCase] => [c.id, c]),
  )('%s: the amounts add up', (_id, c) => {
    interface Cap {
      amountMinor: number;
      spentMinor: number;
    }
    interface Account {
      spentMinor: number | null;
      shareLeftMinor: number | null;
    }
    const UNIT = 100;
    /** Why no request may leave now that sets a limit; null: one may. */
    const refusal = () => {
      if (account.shareLeftMinor === null) return 'share_unknown';
      if (Math.min(moreMinor, account.shareLeftMinor) < UNIT) return 'share_used_up';
      return (seen?.spentMinor ?? account.spentMinor) === null ? 'spent_unknown' : null;
    };
    const { moreMinor } = c.facts.action as { moreMinor: number };
    let account = c.facts.account as Account;
    let seen: Cap | null = null;
    let asked = 0;
    let used = 0;
    let setAt = 0;
    const [start] = c.steps.map((s) => s.answer as { cap: Cap | null });
    const first = start?.cap === null;
    const wait = first && account.spentMinor !== 0 ? 15 * MINUTE : 0;
    c.steps.forEach((s, i) => {
      const at = s.atMs ?? 0;
      account = (s.facts?.account as Account | undefined) ?? account;
      if (s.operation === 'setAccountCap') {
        const previous = c.steps[i - 1];
        if (s.key === 'cap') expect(at - (previous?.atMs ?? 0)).toBeLessThan(MINUTE);
        else expect(seen?.spentMinor).toBeLessThan(used);
        expect(refusal(), `${s.key}`).toBeNull();
        used = seen?.spentMinor ?? account.spentMinor ?? Number.NaN;
        const amount = used + Math.min(moreMinor, account.shareLeftMinor ?? Number.NaN);
        if (s.key === 'cap_again') expect(amount).toBeLessThan(asked);
        asked = amount;
        setAt = at;
        return;
      }
      seen = (s.answer as { cap: Cap | null }).cap;
      if (s.key?.startsWith('cap_before')) {
        if (i === c.steps.length - 1) expect([c.end, c.code]).toEqual(['failed', refusal()]);
        return;
      }
      const visible =
        seen !== null && seen.amountMinor <= asked && seen.amountMinor >= asked - UNIT;
      const lower = visible && (seen?.spentMinor ?? 0) < used;
      const since = at - setAt;
      const left = Math.max(0, 15 * MINUTE - since);
      const again = visible ? (lower ? 0 : Math.min(left, wait)) : Math.min(left, MINUTE);
      expect(s.waitMs ?? 0, `${s.key} at ${at}`).toBe(again);
      if (again > 0) return;
      const second = s.key === 'cap_check';
      if (lower && !second) {
        const why = refusal();
        expect(c.steps[i + 1]?.key).toBe(why === null ? 'cap_again' : undefined);
        if (why !== null) expect([c.end, c.code]).toEqual(['failed', why]);
      } else
        expect(c.code).toBe(visible && !lower ? null : second ? 'cap_unclear' : 'not_confirmed');
    });
  });
});

describe('managed places', () => {
  /** By kind of change, whether this case asks for nothing that could raise spending. */
  const DOES_NOT_RAISE: Readonly<Record<string, (c: OrderCase) => boolean>> = {
    create_campaign: () => false,
    create_ad_group: () => false,
    set_status: (c) => statusOf(c) !== 'active',
    set_budget: (c) => {
      const { fromMinor, toMinor } = c.facts.action as { fromMinor: number; toMinor: number };
      return toMinor < fromMinor;
    },
    // No ad set runs longer: each has no end day yet, or one that is not before the new day.
    set_end_day: (c) => {
      const { toDay } = c.facts.action as { toDay: string };
      const rows = c.facts.adGroupRows as { endDay: string | null }[];
      return rows.every((row) => row.endDay === null || toDay <= row.endDay);
    },
  };
  const placesOf = (c: OrderCase) =>
    (c.facts.campaign as { targeting?: { places?: { country: string }[] | null } } | undefined)
      ?.targeting?.places;
  const inUs = (c: OrderCase) => {
    const places = placesOf(c);
    return places === undefined || (places?.every((p) => p.country === 'US') ?? false);
  };

  it('plays only a managed case without the shared rule', () => {
    for (const c of cases.filter((k) => 'managedPlaces' in k.facts)) {
      expect([c.origin, c.facts.managedPlaces], c.id).toEqual(['managed', 'any']);
    }
  });

  const ruled = cases.filter((c) => c.origin === 'managed' && c.change in DOES_NOT_RAISE);
  it.each(ruled.map((c): [string, OrderCase] => [c.id, c]))('%s', (_id, c) => {
    if (inUs(c)) {
      expect(c.facts.managedPlaces).toBeUndefined();
      return;
    }
    if (c.facts.managedPlaces === 'any') return;
    if (c.code === 'place_not_allowed') {
      expect(c.steps).toEqual([]);
      expect(DOES_NOT_RAISE[c.change]?.(c), 'holds up what lowers').toBe(false);
      return;
    }
    expect(DOES_NOT_RAISE[c.change]?.(c), 'raises abroad').toBe(true);
    expect(c.end).toBe('applied');
  });

  // Their country says US, so the rule above does not see them.
  it.each(['managed_circle_abroad', 'managed_circle_81'])('sends nothing for %s', (what) => {
    const { steps, end, code } = named(`create_campaign.${what}`);
    expect([steps, end, code]).toEqual([[], 'failed', 'place_not_allowed']);
  });

  it('makes nothing of a place that Meta finds abroad', () => {
    const found = named('create_campaign.managed_found_abroad');
    expect(found.steps.map((s) => s.operation)).toEqual(['findTargets']);
    expect([found.end, found.code]).toEqual(['failed', 'place_not_allowed']);
  });
});

describe('texts that one of two checks refuses', () => {
  const MOST: Readonly<Record<string, number>> = {
    primaryTexts: 1024,
    headlines: 255,
    descriptions: 255,
  };

  it('never has a step for a text that is too long', () => {
    let long = 0;
    for (const c of cases.filter((k) => k.change === 'create_ad')) {
      const { ad } = c.facts.action as { ad: Record<string, string[]> };
      const over = Object.entries(MOST).some(([member, most]) =>
        ad[member]?.some((text) => [...text].length > most),
      );
      if (!over) continue;
      long += 1;
      expect([c.steps, c.code], c.id).toEqual([[], 'text_too_long']);
    }
    expect(long).toBe(3);
  });
});

describe('a start under the limit', () => {
  const starts = cases.filter((c) => c.steps.some((s) => s.key === 'check_cap'));
  it.each(starts.map((c): [string, OrderCase] => [c.id, c]))('%s', (_id, c) => {
    const [answer] = c.steps.filter((s) => s.key === 'check_cap').map((s) => s.answer);
    const { cap } = answer as { cap: { amountMinor: number; spentMinor: number } | null };
    const { shareLeftMinor: share } = c.facts.account as { shareLeftMinor: number | null };
    const left = cap === null ? null : cap.amountMinor - cap.spentMinor;
    // One whole unit of the share or more, and less than 5 % above it under the limit.
    const ok = left !== null && share !== null && share >= 100 && left * 100 < share * 105;
    expect(c.steps.at(-1)?.key).toBe(ok ? 'set_status' : 'check_cap');
    expect(c.code).toBe(ok ? null : 'not_confirmed');
  });
});

describe('the reader', () => {
  const good = named('create_ad.video');
  const [upload] = good.steps;
  const broken: [string, unknown][] = [
    ['another requirement', { ...good, requirement: '1550' }],
    ['another origin', { ...good, origin: 'agency' }],
    ['an id without its change', { ...good, change: 'create_campaign' }],
    ['no sentence', { ...good, given: '' }],
    ['a fact nobody knows', { ...good, facts: { shareLeft: 1 } }],
    ['another end', { ...good, end: 'done' }],
    ['a failure without a code', { ...good, end: 'failed' }],
    ['a code of a change that is applied', { ...good, code: 'not_confirmed' }],
    ['a member too many', { ...good, note: 'x' }],
    ['steps that are no list', { ...good, steps: null }],
    ['a step without `raises`', { ...good, steps: [{ ...upload, raises: undefined }] }],
    [
      'a step of the binding without a key',
      { ...good, steps: [{ ...upload, from: 'binding', key: null }] },
    ],
    ['another way to clear up', { ...good, steps: [{ ...upload, after: 'read' }] }],
    ['an id of another kind', { ...good, steps: [{ ...upload, names: ['account'] }] }],
    ['a step without its answer', { ...good, steps: [{ ...upload, answer: undefined }] }],
    ['a time before the first step', { ...good, steps: [{ ...upload, atMs: -1 }] }],
    ['a fact nobody knows in a step', { ...good, steps: [{ ...upload, facts: { share: 1 } }] }],
  ];

  it.each(broken)('throws with the id of the case: %s', (_what, value) => {
    expect(readOrderCases({ cases: [good] })).toEqual([good]);
    expect(() => readOrderCases({ cases: [good, value] })).toThrow('order.json, create_ad.video: ');
  });

  it('throws for a case without an id and for a file without cases', () => {
    expect(() => readOrderCases({ cases: [good, {}] })).toThrow('order.json, number 1: ');
    expect(() => readOrderCases({ cases: [] })).toThrow();
  });
});
