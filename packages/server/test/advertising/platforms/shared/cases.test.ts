// @vitest-environment node
// The reader of the shared cases, and what the cases must hold: every point of the requirements has
// at least one. Playing them is the runner's work (`run.test.ts`).
import { describe, expect, it } from 'vitest';
import { MOST_DAYS_AHEAD } from '../../../../../ads/src/spend.ts';
import { ADS_PLATFORMS } from '../../../../src/advertising/transport/platforms.ts';
import {
  CLASSES,
  caseFiles,
  casesFor,
  FATES,
  FORBIDDEN,
  isLiveCase,
  KILLS,
  parseCases,
  type SharedCase,
  sharedCases,
} from './cases.ts';
import type { AnyOperation, SpeakerKit } from './kit.ts';

type Loose = Record<string, unknown>;
/** One small good case, of which each test spoils one member. */
const good = (): Loose => ({
  id: 'toy_case',
  requirement: 'Q41.1505.2',
  about: 'What must hold.',
  needs: ['listIdentities'],
  origins: ['connected'],
  world: {
    now: '2027-03-01T09:00:00Z',
    tenants: [{ key: 'a' }],
    managers: [],
    signIns: [{ key: 'login', tenants: ['a'], identities: ['page'] }],
    accounts: [
      {
        key: 'account',
        tenant: 'a',
        manager: null,
        signIns: ['login'],
        currency: 'EUR',
        timeZone: 'Europe/Amsterdam',
        state: 'usable',
        spentMinor: 0,
      },
    ],
    objects: [{ key: 'page', kind: 'identity', account: null, tenant: null, ours: false }],
  },
  steps: [{ do: 'identity', tenant: 'a', signIn: 'login', identity: 'page' }],
  requests: null,
  end: { accounts: [{ account: 'account', tenant: 'a', identity: 'page' }], sent: [], alarms: [] },
});

/** Sets, or with `undefined` takes away, the member at a path such as `world.accounts.0.state`. */
function spoiled(path: string, value: unknown): Loose {
  const one = good();
  const names = path.split('.');
  const last = names.pop() ?? '';
  let at = one;
  for (const name of names) at = at[name] as Loose;
  if (value === undefined) delete at[last];
  else at[last] = value;
  return one;
}
const read = (...cases: unknown[]) => parseCases(new Map([['toy.json', JSON.stringify(cases)]]));

describe('the reader of the shared cases', () => {
  it('reads every file, and one by its name', () => {
    expect(caseFiles()).toEqual(
      expect.arrayContaining([
        'attacks.json',
        'changes.json',
        'connected.json',
        'errors.json',
        'figures.json',
        'leads/page-proof.json',
        'leads/pages.json',
        'leads/whose.json',
        'live.json',
        'managed.json',
        'results/batches.json',
        'results/consent.json',
        'results/repeats.json',
        'results/targets.json',
        'spending.json',
        'switching-off.json',
      ]),
    );
    const all = sharedCases();
    expect(caseFiles().flatMap((file) => sharedCases(file))).toEqual(all);
    expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
    expect(() => sharedCases('nothing.json')).toThrow('there is no file nothing.json');
  });

  it('takes the good case that the next tests spoil', () => {
    expect(read(good()).get('toy.json')).toEqual([good()]);
  });

  const swap = { step: 1, in: ['input'], operation: null, what: 'page', for: 'account' };
  const pause = { do: 'change', tenant: 'a', account: 'account', action: 'set_status' };
  const campaign = { key: 'page', kind: 'campaign', account: 'account', tenant: 'a', ours: false };
  const launch = {
    ...{ do: 'launch', tenant: 'a', account: 'account', campaign: 'camp', adGroups: [], uses: [] },
    endDay: '2027-03-28',
  };
  const fate = { operation: 'getAccount', nth: 1, is: 'refused', class: 'rate' };
  const no = { ...fate, outcome: 'not_applied' };
  const alarm = { tenant: 'a', code: 'gave_up', times: 1 };
  const result = { tenant: 'a', lead: null, kind: 'won', states: ['sent'], counted: 1 };
  it.each<[string, string, unknown, string]>([
    ['a field in the platform’s words', 'world.fates', [{ ...no, field: 'cpc' }], 'fates.0'],
    [
      'a wait of what is lost',
      'world.fates',
      [{ operation: 'getAccount', nth: 1, is: 'lost_after', retryAfterSeconds: 5 }],
      'world.fates.0.retryAfterSeconds: does not fit',
    ],
    [
      'a limit of one object that is a quota',
      'world.fates',
      [{ ...no, class: 'quota', limitOf: 'object' }],
      'world.fates.0.limitOf: does not fit',
    ],
    [
      'what is there although nothing was applied',
      'world.fates',
      [{ ...no, there: true }],
      'world.fates.0.there: does not fit',
    ],
    ['what went without notFound', 'world.fates', [{ ...no, gone: 'page' }], 'gone: does not fit'],
    [
      'an end of a fate that comes once',
      'world.fates',
      [{ ...no, until: '2027-03-01T10:00:00Z' }],
      'world.fates.0.until: does not fit',
    ],
    [
      'a count of what are no results',
      'world.fates',
      [{ operation: 'getAccount', nth: 1, is: 'answered', received: 1 }],
      'world.fates.0.received: does not fit',
    ],
    ['a habit nobody has', 'world.traits', ['countsNothing'], 'world.traits.0: '],
    [
      'a refused request behind another alarm',
      'end.alarms',
      [{ ...alarm, times: 'each_refused' }],
      'end.alarms.0.times: each_refused is of wrong_account only',
    ],
    ['`any` of what leaves', 'end.sent', [{ tenant: 'a', times: 'any' }], 'end.sent.0.times: '],
    ['a look at what changes nothing', 'end.looked', [{ step: 1 }], 'step 1 makes no change'],
    ['a repeat of what is no pause', 'end.repeated', [{ step: 1 }], 'step 1 is no pause'],
    ['the consent of a page', 'world.objects.0.consent', 'denied', 'consent: is of a lead only'],
    [
      'a sale nobody can report',
      'steps',
      [{ do: 'sale', tenant: 'a', leads: ['page'], is: 'won' }],
      'steps: a sale, and sendResults is not in needs',
    ],
    ['a result without its sale', 'end.results', [result], 'end.results.0: no sale makes it'],
    [
      'a live check in no world of its own',
      'steps.0',
      { do: 'live', account: 'account', send: true },
      'world.live: stands where every step is live',
    ],
    [
      'the end of a live check that is none',
      'end.live',
      [{ step: 1, exit: 'ok', sent: 'none', raised: 0, prints: [], left: 0 }],
      'end.live.0.step: step 1 is no live check',
    ],
    ['a member nobody knows', 'extra', 1, 'case: Unrecognized key: "extra"'],
    ['a member of the world nobody knows', 'world.moon', 1, 'world: Unrecognized key: "moon"'],
    ['a case without about', 'about', undefined, 'about: '],
    ['an empty about', 'about', ' ', 'about: '],
    ['a missing end', 'end', undefined, 'end: '],
    ['missing alarms', 'end.alarms', undefined, 'end.alarms: '],
    ['a missing state', 'world.accounts.0.state', undefined, 'world.accounts.0.state: '],
    ['an unknown state', 'world.accounts.0.state', 'fine', 'world.accounts.0.state: '],
    ['an unknown kind', 'world.objects.0.kind', 'page', 'world.objects.0.kind: '],
    ['an unknown doing', 'steps.0.do', 'dance', 'steps.0.do: '],
    ['an unknown origin', 'origins', ['own'], 'origins.0: '],
    ['no origin', 'origins', [], 'origins: '],
    ['an id with a capital', 'id', 'Toy', 'id: '],
    ['a requirement of another part', 'requirement', 'Q40.1', 'requirement: '],
    ['a need that is no operation', 'needs', ['listPages'], 'needs.0: is no operation'],
    ['a need of no manager', 'needs', ['manager.listAccounts'], 'needs.0: is no operation'],
    ['a need with two names', 'needs', ['extra:metaAds.read'], 'needs.0: is no operation'],
    ['a need every object has', 'needs', ['constructor'], 'needs.0: is no operation'],
    ['a key nobody has', 'steps.0.identity', 'pag', 'steps.0.identity: pag is no key of a object'],
    ['a key of another thing', 'steps.0.signIn', 'page', 'steps.0.signIn: page is no key'],
    ['a key twice', 'world.objects.0.key', 'login', 'the key login is there twice'],
    ['a tenant who is not there', 'steps.0.tenant', 'b', 'steps.0.tenant: no tenant b'],
    ['an account nobody reaches', 'world.accounts.0.signIns', [], 'no way of its tenant'],
    ['a step that is not there', 'end.answers', [{ step: 2, code: 'ok' }], 'no step 2'],
    [
      'a change at a step that makes none',
      'end.changes',
      [{ step: 1, state: 'applied' }],
      'end.changes.0.step: step 1 is no change',
    ],
    [
      'a second look of what is not cut',
      'end.looksAgain',
      [{ step: 1 }],
      'end.looksAgain.0.step: step 1 is no change that is cut',
    ],
    [
      'an operation that is not needed',
      'end.sent',
      [{ tenant: 'a', operation: 'sendResults', times: 0 }],
      'end.sent.0.operation: sendResults is not in needs',
    ],
    [
      'an end that judges nothing',
      'end',
      { sent: [], accounts: [], alarms: [] },
      'end: judges nothing',
    ],
    [
      'a refusal without a class',
      'world.fates',
      [{ operation: 'getAccount', nth: 1, is: 'refused' }],
      'world.fates.0: class and outcome',
    ],
    [
      'a page that is not there',
      'world.lists',
      [{ operation: 'listAccounts', pages: [['account']], breaks: { page: 2, until: null } }],
      'world.lists.0.breaks.page: ',
    ],
    ['a swap without its end', 'world.swaps', [swap], 'end.swapped: '],
    ['a swap of nothing', 'world.swaps', [{ ...swap, what: null }], 'world.swaps.0: what and for'],
    ['a change without its value', 'steps.0', { ...pause, object: 'page' }, 'steps.0.status: '],
    [
      'a stop of no account',
      'steps.0',
      { do: 'stop', level: 'account', tenant: 'a', by: 'staff' },
      'steps.0: tenant and account do not fit',
    ],
    [
      'the cap of an account',
      'steps.0',
      { ...pause, action: 'set_account_cap', object: 'page' },
      'steps.0.action: ',
    ],
    [
      'a fate at each step of what makes no change',
      'world.fates',
      [{ step: 1, eachStep: true, is: 'slow' }],
      'world.fates.0.step: step 1 makes no change',
    ],
    [
      'a refusal at each step without a class',
      'world.fates',
      [{ step: 1, eachStep: true, is: 'refused' }],
      'world.fates.0: class and outcome',
    ],
    [
      'a fate at each step and at one request',
      'world.fates',
      [{ step: 1, eachStep: true, is: 'slow', operation: 'setBudget', nth: 1 }],
      'world.fates.0: ',
    ],
    [
      'our own refusal of what is no change',
      'world.refusals',
      [{ step: 1, code: 'toy' }],
      'world.refusals.0.step: step 1 is no change',
    ],
    [
      'spending by country that is not needed',
      'world.byCountry',
      [],
      'world.byCountry: extra:readSpendByCountry is not in needs',
    ],
    ['places of an identity', 'world.objects.0.places', null, 'places: is of a ad_group only'],
    ['a country of an identity', 'world.objects.0.country', 'US', 'country: is of a place only'],
    [
      'a bound without its amount',
      'world.objects.0',
      { ...campaign, budgetIs: 'upper_bound' },
      'world.objects.0.budgetIs: ',
    ],
    [
      'an amount nobody can read',
      'world.objects.0',
      { ...campaign, budgetIs: 'unreadable', dailyMinor: 5 },
      'world.objects.0.budgetIs: ',
    ],
    ['a point nobody is killed at', 'steps.0', { ...launch, killedAt: ['later'] }, 'killedAt.0: '],
    ['a launch without its budget', 'steps.0', launch, 'steps.0.dailyMinor: missing for create'],
    [
      'a budget that is there and lacks',
      'steps.0',
      { ...launch, dailyMinor: 5, without: ['dailyMinor'] },
      'steps.0.without: dailyMinor does not fit',
    ],
    [
      'a launch of an ad that is there already',
      'steps.0',
      { ...launch, dailyMinor: 5, adGroups: [{ object: 'group', ads: ['page'] }] },
      'steps.0: the key page is there twice',
    ],
    [
      'the second launch of nothing',
      'steps.0',
      { do: 'launch_again', tenant: 'a', launch: 1 },
      'steps.0.launch: step 1 launches nothing',
    ],
  ])('refuses %s, with file, case and member', (_, path, value, says) => {
    const id = path === 'id' ? String(value) : 'toy_case';
    const thrown = () => read(spoiled(path, value));
    expect(thrown).toThrow(`toy.json: ${id}: `);
    expect(thrown).toThrow(says);
  });

  it('refuses an id twice, in one file and in two, and a file that is no list', () => {
    expect(() => read(good(), good())).toThrow(
      'toy.json: toy_case: id: is there already, in toy.json',
    );
    const text = JSON.stringify([good()]);
    expect(() =>
      parseCases(
        new Map([
          ['one.json', text],
          ['leads/two.json', text],
        ]),
      ),
    ).toThrow('leads/two.json: toy_case: id: is there already, in one.json');
    for (const bad of ['{', '{}', '[]'])
      expect(() => parseCases(new Map([['bad.json', bad]]))).toThrow('bad.json: is no list');
  });
});

describe('casesFor', () => {
  const toy = (
    platform: SpeakerKit['platform'],
    names: string[],
    traits: string[] = [],
  ): SpeakerKit => ({
    platform,
    makeSpeaker: () => {
      throw new Error('no case is played here');
    },
    traits,
    operations: new Map(names.map((name) => [name, {} as AnyOperation])),
    sameRequest: {},
    faults: [],
  });

  it('lists what a platform cannot play, with everything it lacks', () => {
    const { play, leftOut } = casesFor(toy('tiktok', ['listAccounts', 'manager.createAccount']));
    const played = new Set(play.map(({ id }) => id));
    expect(played.has('accounts_listed_over_all_pages')).toBe(true);
    expect(played.has('managed_account_made_once')).toBe(true);
    expect(leftOut).toContainEqual({
      id: 'lead_form_named_as_identity',
      lacks: ['listIdentities', 'createLeadForm'],
    });
    // The world of this one is impossible at TikTok, whatever its wire has.
    expect(leftOut).toContainEqual({ id: 'managed_not_payable', lacks: ['not at tiktok'] });
    const live = sharedCases('live.json').length;
    expect(play.length + leftOut.length).toBe(sharedCases().length - live);
    expect(leftOut.some(({ id, lacks }) => played.has(id) || lacks.length === 0)).toBe(false);
  });

  it('leaves nothing out for a platform that has all, and only what the world forbids', () => {
    const all = [...new Set(sharedCases().flatMap(({ needs }) => needs))].map((need) =>
      need.replace(/^extra:/, 'toyAds.'),
    );
    const traits = ['batchNamesNothing', 'repeatCountsTwice'];
    const { play, leftOut } = casesFor(toy('meta', all, traits));
    expect(leftOut).toEqual([{ id: 'repeat_that_would_count_twice', lacks: ['not at meta'] }]);
    expect(play.length).toBe(sharedCases().length - sharedCases('live.json').length - 1);
    expect(casesFor(toy('meta', all)).leftOut).toContainEqual({
      id: 'error_that_names_no_result',
      lacks: ['trait batchNamesNothing'],
    });
  });

  it('gives no case of the live check, which another tool plays: all of one file, and no other', () => {
    expect(sharedCases().filter(isLiveCase)).toEqual(sharedCases('live.json'));
  });
});

/** An id has no capitals. */
const CLASS_IN_ID: Readonly<Record<string, string>> = { notFound: 'not_found' };

describe('the cases', () => {
  /** Each point of the requirements, in the words of the spec or of design 10.1, and cases that hold it. */
  const POINTS: Record<string, Record<string, string[]>> = {
    'Q41.1505.1': {
      'every account once, over all pages': [
        'accounts_listed_over_all_pages',
        'account_on_two_pages_listed_once',
      ],
      'a list that breaks off': ['account_list_that_breaks_off', 'campaign_list_that_breaks_off'],
      'facts of the answer': ['account_facts_from_the_answer'],
    },
    'Q41.1505.2': {
      'not usable': ['account_that_cannot_be_used'],
      'held by another tenant': ['account_another_tenant_holds'],
    },
    'Q41.1505.3': {
      'listed here': ['identity_this_sign_in_lists'],
      'not listed here': ['identity_this_sign_in_does_not_list', 'identity_list_that_breaks_off'],
      'account not connected': ['identity_without_a_connected_account'],
    },
    'Q41.1505.4': { 'id of the answer': ['account_id_typed_otherwise', 'account_connected_twice'] },
    'Q41.1505.5': {
      'both sides of the share': ['own_account_gives_no_share', 'managed_account_keeps_the_share'],
    },
    'Q41.1505': {
      disconnecting: ['disconnect_pauses_first', 'disconnect_waits_for_the_pause'],
    },
    'Q41.1506': {
      'created once': ['managed_account_made_once', 'managed_answer_slow'],
      'answer lost before and after': ['managed_answer_lost_before', 'managed_answer_lost_after'],
      'found by the marker over all pages': [
        'managed_found_on_the_last_page',
        'managed_look_breaks_off',
        'managed_doubt_without_a_whole_list',
      ],
      'found after the delay': ['managed_found_after_the_delay'],
      'two accounts with one marker': ['managed_two_with_one_marker'],
      'the limit reached': ['managed_limit_reached', 'managed_limit_gone'],
      refused: ['managed_refused_by_the_platform'],
      'opened when usable': ['managed_not_usable_yet', 'managed_usable_later'],
      'opened when payable': [
        'managed_not_payable',
        'managed_payable_later',
        'managed_payable_not_said',
        'managed_payable_said_by_staff',
      ],
      'opened with its identity granted and proved': [
        'managed_identity_not_granted',
        'managed_identity_granted',
        'managed_identity_granted_not_proved',
        'managed_identity_proved_by_staff',
      ],
      'claimed for one tenant': ['managed_id_of_another_tenant', 'managed_two_tenants_one_manager'],
      'staff open it, no step does': ['managed_opening_shut', 'managed_opening_opened'],
    },
    'Q41.1509': {
      'account swapped in input and request': [
        'account_swapped_on_the_way_out',
        'account_swapped_with_negative_keywords',
        'account_swapped_with_lead_forms',
        'account_swapped_with_results',
      ],
      'account swapped in the answer': [
        'account_swapped_in_the_answer',
        'account_swapped_in_an_answer_of_negative_keywords',
        'account_swapped_in_an_answer_of_leads',
        'account_swapped_in_an_answer_of_results',
        'account_swapped_while_connecting',
      ],
      object: ['campaign_of_another_tenant_started', 'ad_group_below_another_tenants_campaign'],
      identity: ['identity_of_another_tenant'],
      place: ['place_of_another_tenant'],
      picture: ['picture_of_another_tenant'],
      'lead form': ['lead_form_of_another_tenant', 'leads_of_another_tenants_form_read'],
      conversion: ['conversion_of_another_tenant'],
      lead: ['lead_of_another_tenant_reported'],
      'objects of another tenant in a list': [
        'campaigns_of_two_tenants_in_one_list',
        'leads_of_two_tenants_in_one_list',
      ],
      'an id put together': [
        'id_put_together_from_two_of_ours',
        'id_put_together_with_another_tenants',
        'campaign_with_the_budget_of_another',
      ],
      'managed without objects': ['managed_request_without_objects'],
      'managed audience search': ['managed_audience_search'],
      'an identity in two spellings': [
        'identity_claimed_in_a_second_spelling',
        'identity_claimed_in_the_first_spelling',
        'identity_claimed_for_two_managed_accounts',
      ],
      'our own id under another kind': [
        'campaign_named_as_ad_group',
        'lead_form_named_as_identity',
      ],
    },
    'Q41.1517': {
      'one tenant': ['one_tenant_stopped_then_switched_off', 'one_tenant_on_again'],
      'all tenants': ['platform_stopped_for_all', 'platform_on_again', 'no_new_accounts_for_all'],
      'nothing at all': ['platform_sealed', 'seal_lifted_sends_once'],
      'a read-only billing stage': ['stop_while_read_only', 'stop_while_shut'],
      'a limit reached there': ['limit_reached_while_read_only', 'limit_reached_while_shut'],
    },
    'Q41.1507.1': {
      'made paused, then switched on': [
        'launch_paused_then_switched_on',
        'launch_with_two_ad_groups',
      ],
      'nothing twice': ['launch_again_makes_nothing'],
      'an end day in any case': ['launch_without_a_last_day_gets_one'],
    },
    'Q41.1507.2': {
      'budget up': ['budget_up_changes_only_that'],
      'budget down': ['budget_down_changes_only_that'],
      'end day later': ['end_day_later_changes_only_that'],
      bid: ['bid_changes_only_that'],
      'pause, resume': ['pause_and_resume'],
      stop: ['stop_pauses_every_campaign_of_ours', 'stop_between_two_runs_of_a_launch'],
      'the plan’s end': ['plan_ended_by_a_person', 'plan_ends_on_its_last_day'],
    },
    'Q41.1507.3': {
      'the new ad beside the old one': ['ad_replaced_new_one_first'],
      'the old one paused at once': ['ad_replaced_old_one_paused_at_once'],
    },
    'Q41.1507.4': {
      'in an account of the tenant': [
        'changed_by_hand_in_an_own_account',
        'paused_by_a_person_stays_paused',
        'changed_by_hand_while_ours_is_in_doubt',
      ],
      'in a managed account': [
        'budget_raised_by_hand_in_a_managed_account',
        'end_day_moved_by_hand_in_a_managed_account',
        'campaign_started_by_hand_in_a_managed_account',
      ],
    },
    'Q41.1507.5': {
      watch: ['watch_reads_today'],
      daily: ['daily_reads_yesterday', 'days_add_up_to_the_last_minor_unit'],
      corrections: ['corrections_reach_back'],
      'a late day': ['late_day', 'days_of_an_outage_are_read_later'],
      'a corrected day': ['corrected_day_up', 'corrected_day_down', 'corrected_day_to_nothing'],
      'a read that breaks off': [
        'read_that_breaks_off_changes_nothing',
        'read_again_after_it_broke_off',
        'raise_waits_for_figures',
      ],
      'the day and the unit of the account': [
        'day_of_the_accounts_zone',
        'currency_without_small_units',
      ],
      booking: [
        'days_booked_once_and_in_order',
        'corrected_day_is_booked_anew',
        'corrected_day_up_is_booked_anew',
      ],
      'by country, known and not': ['countries_that_are_known', 'countries_in_part'],
      'by country, a row without one': ['row_without_a_country'],
      'by country, a day without rows': ['day_without_rows'],
      'by country, rows that are more': [
        'rows_that_are_more',
        'rows_that_are_more_with_one_unknown',
        'countries_do_not_change_the_booking',
      ],
    },
    'Q41.1507.6': {
      'every step of a launch': [
        'launch_after_each_fate',
        'launch_refused_for_good',
        'launch_with_each_class_of_error',
      ],
      'every step of a budget': [
        'budget_up_after_each_fate',
        'budget_up_refused_for_good',
        'budget_down_after_each_fate',
        'budget_up_with_each_class_of_error',
      ],
      'a raise that arrived is not sent again': ['raises_that_arrived_are_not_sent_again'],
      'every step of the others': [
        'end_day_later_after_each_fate',
        'end_day_later_refused_for_good',
        'bid_after_each_fate',
        'bid_refused_for_good',
        'resume_after_each_fate',
        'resume_refused_for_good',
        'stop_after_each_fate',
        'plan_end_after_each_fate',
      ],
    },
    'Q41.1507.7': {
      'a second tenant': [
        'second_tenant_launches',
        'second_tenant_changes',
        'second_tenant_stops',
        'second_tenant_replaces_its_ad',
        'second_tenant_beside_a_change_by_hand',
        'figures_of_a_second_tenant',
      ],
      'with fates, kills and two workers': [
        'second_tenant_launches_after_each_fate',
        'second_tenant_with_kills',
        'second_tenant_with_two_workers',
      ],
    },
    // That a binding imports no door and lists what raises is proven by `imports.test.ts` and by the test
    // of each `raising.ts`; the cases hold what follows from it.
    'Q41.1508.1': {
      'sent after a claim only': [
        'raise_under_a_stop_never_leaves',
        'stop_while_a_start_is_in_doubt',
      ],
    },
    'Q41.1508.2': { 'a raise is the last step': ['raise_is_the_last_request'] },
    'Q41.1508.3': {
      'made paused': ['new_campaign_stands_still'],
      'started by its own judged change': [
        'new_campaign_starts_by_its_own_change',
        'new_campaign_that_may_not_start',
      ],
    },
    'Q41.1508.4': {
      'a missing place': ['campaign_without_a_place', 'launch_without_a_place'],
      'a missing end day': ['campaign_without_an_end_day', 'start_without_an_end_day'],
      'a missing budget': ['campaign_without_a_budget', 'launch_without_a_budget'],
      'a 0': [
        'campaign_with_a_budget_of_0',
        'launch_with_a_budget_of_0',
        'budget_of_0_ends_in_a_pause',
        'bid_of_0',
      ],
    },
    'Q41.1508.5': {
      'an unreadable budget': [
        'unreadable_budget_stops_raises',
        'unreadable_budget_ended_by_a_fixed_budget',
        'unreadable_budget_ended_by_a_pause',
      ],
      'an upper bound': ['upper_bound_is_an_amount', 'upper_bound_counts_in_full_each_time'],
      'an account never read': ['raise_right_after_connecting', 'raise_waits_for_the_first_read'],
    },
    'Q41.1508.6': {
      'a refusal': ['refused_raise', 'refused_start', 'refused_new_campaign', 'refused_lower_bid'],
      'a refused change that lowers': ['refused_lower_budget', 'refused_earlier_end_day'],
    },
    'Q41.1508.7': {
      'limit, funds and doubt are the core’s': [
        'raise_over_the_limit',
        'raise_over_the_funds',
        'limit_holds_what_was_spent',
        'raise_in_doubt_counts',
      ],
    },
    'Q41.1508': {
      'an ad group abroad': [
        'start_with_an_ad_group_abroad',
        'start_with_the_only_ad_group_abroad',
        'higher_budget_with_an_ad_group_abroad',
        'higher_budget_with_the_only_ad_group_abroad',
        'later_end_day_with_an_ad_group_abroad',
        'later_end_day_with_the_only_ad_group_abroad',
        'start_with_a_paused_ad_group_abroad',
      ],
      'places nobody can say': [
        'start_with_places_nobody_can_say',
        'higher_budget_with_places_nobody_can_say',
        'later_end_day_with_places_nobody_can_say',
      ],
      'what places hold nothing back': [
        'start_with_a_removed_ad_group_abroad',
        'lower_budget_with_an_ad_group_abroad',
        'own_account_with_an_ad_group_abroad',
      ],
      'fee and tax': ['fee_on_top_is_not_the_customers', 'tax_on_top_is_not_the_customers'],
      'booked once or never': ['day_booked_once_by_two_workers', 'own_account_is_never_booked'],
    },
    'Q41.1515': {
      'killed at each point': [
        'launch_killed_at_each_point',
        'launch_killed_during_the_look',
        'budget_up_killed_at_each_point',
        'end_day_killed_at_each_point',
        'pause_killed_at_each_point',
      ],
      'two workers': ['two_workers_launch', 'two_workers_change'],
    },
    'Q41.1510': {
      ...Object.fromEntries(
        Object.keys(CLASSES).map((name) => [
          `${name}: a create, a pause and a read`,
          ['create', 'pause', 'read'].map((what) => `${what}_${CLASS_IN_ID[name] ?? name}`),
        ]),
      ),
      'rate: a wait that is named, and none': ['create_rate', 'create_rate_without_a_wait'],
      'quota at the platform’s limit': ['create_quota', 'create_quota_for_days'],
      'auth makes the account need the tenant': [
        'create_goes_on_after_signing_in',
        'one_auth_error_is_not_enough',
      ],
      'transient is in doubt': [
        'create_transient_with_nothing_there',
        'create_unknown_with_nothing_there',
        'create_lost',
        'create_lost_and_the_look_too',
        'create_invalid_that_may_have_arrived',
      ],
      'a pause in doubt is repeated at once, and only while it is wanted': [
        'pause_transient',
        'pause_unknown',
        'pause_in_doubt_that_is_wanted_no_more',
      ],
      'conflict is read back': ['create_conflict_with_nothing_there'],
      'billing holds the raising changes': ['billing_holds_what_costs_more'],
      'a limit of one object': ['limit_of_one_object'],
      'pauses go first': ['pauses_before_anything_else'],
      'a field that is blamed': ['error_that_names_the_budget', 'error_that_names_the_last_day'],
      'no message of the platform': ['what_the_platform_wrote_stays_with_staff'],
    },
    'Q41.1511': {
      '`--send` missing': ['live_without_send'],
      'every point confirmed': ['live_every_point_confirmed', 'live_one_point_only'],
      'one that differs': [
        'live_one_point_differs',
        'live_a_point_beside_the_money_differs',
        'live_a_money_point_stays_open',
        'live_never_unpassed',
        'live_point_noted_by_hand',
      ],
      'a kill half-way, then the tidy-up': [
        'live_killed_after_the_first',
        'live_killed_after_the_last',
      ],
      'each forbidden operation': ['live_forbidden_operations'],
      'a flag that names the amount': [
        'live_flag_lets_one_request_through',
        'live_without_the_flag',
        'live_flag_names_too_little',
      ],
      'an account with a stranger’s campaign': [
        'live_with_a_strangers_campaign',
        'live_with_a_strangers_campaign_allowed',
        'live_allowed_for_another_account',
        'live_with_an_empty_group_of_the_platform',
      ],
      'made active although asked for paused': ['live_made_active'],
      'removed after an error, or printed': ['live_error_half_way', 'live_what_cannot_be_removed'],
      result_repeat: ['live_result_sent_twice', 'live_no_result_without_its_argument'],
    },
    'Q41.1513': {
      'every lead of all pages once': ['leads_of_all_pages'],
      'the same lead twice': [
        'lead_on_two_pages',
        'leads_read_again',
        'lead_answer_lost',
        'leads_with_two_workers',
      ],
      'an id used twice at two times': ['one_id_at_two_times'],
      'a list that breaks off': ['lead_list_that_breaks_off'],
      'a form of another tenant': [
        'two_tenants_read_their_own_forms',
        'lead_that_names_another_tenants_form',
      ],
      'a time outside the proof of its Page': [
        'lead_from_before_the_page_was_proved',
        'lead_after_the_last_proof',
        'lead_held_back_until_the_next_proof',
        'lead_in_a_gap_of_the_proof',
        'page_without_a_proof',
      ],
      'a time at which the account was not ours, or none at all': [
        'lead_from_before_the_account_was_ours',
        'lead_from_the_future',
      ],
      'as many in a request as fit': ['more_results_than_one_request_holds'],
      'one bad event': ['one_bad_result_loses_no_other'],
      consent: [
        'person_who_said_no',
        'nobody_asked_a_protected_person',
        'nobody_asked_a_person_elsewhere',
      ],
      'hashes and click ids only': ['person_who_said_yes', 'nothing_to_find_the_person_by'],
      '`qualified` and `won`, each once': ['both_kinds_once_each', 'results_with_two_workers'],
      'a repeated result': [
        'result_taken_and_the_answer_lost',
        'result_lost_on_its_way',
        'result_never_answered',
        'repeat_that_would_count_twice',
      ],
      'an error that names no entry': ['error_that_names_no_result'],
      'a count of the whole request': ['platform_took_fewer_than_were_sent'],
      'a target that is not ours': ['target_that_is_not_ours', 'target_of_another_tenant'],
    },
    'Q41.1519.2': {
      'many runs use up no try': ['launch_cut_after_each_request'],
      'five tries': ['budget_lost_again_and_again'],
    },
    'Q41.1519.4': { 'refusals of our own': ['refusals_stop_nobody'] },
    'Q41.1519.8': { 'the first look again': ['start_cut_after_each_look'] },
    'Q41.1519.9': {
      'one removed, one added': [
        'end_day_with_the_first_ad_group_removed',
        'end_day_with_the_last_ad_group_removed',
      ],
    },
  };
  /** What these points say about the cap of an account. */
  const LEFT_TO_TADRS02G = {
    'Q41.1508.2': 'a raised cap as the last step, and what may follow it',
    'Q41.1508.4': 'a missing cap',
    'Q41.1508.7': 'a hard limit from the change’s own amount',
  };
  const byId = new Map(sharedCases().map((one) => [one.id, one]));

  it.each(
    Object.entries(POINTS).flatMap(([requirement, points]) =>
      Object.entries(points).map(([point, ids]) => [requirement, point, ids] as const),
    ),
  )('%s, %s', (requirement, _, ids) => {
    expect(ids.map((id) => byId.get(id)?.requirement)).toEqual(ids.map(() => requirement));
  });

  it.each(Object.entries(LEFT_TO_TADRS02G))('%s, %s: left to TADRS02g', () => {
    expect(JSON.stringify(sharedCases())).not.toMatch(/set_account_cap|setAccountCap/);
  });

  it('every case but those of accounts, attacks and switches is named above', () => {
    const named = new Set(Object.values(POINTS).flatMap((points) => Object.values(points).flat()));
    const before = ['connected.json', 'managed.json', 'attacks.json', 'switching-off.json'];
    for (const file of caseFiles().filter((name) => !before.includes(name)))
      expect(ofFile(file, ({ id }) => named.has(id))).toEqual([]);
  });

  const ofFile = (file: string, fits: (one: SharedCase) => boolean) =>
    sharedCases(file).flatMap((one) => (fits(one) ? [] : [one.id]));

  it('an attack ends with nothing sent or nothing stored and an alarm', () => {
    // A page that is taken is a plain answer to a person, not a fault of ours: no alarm.
    const isQuiet = ({ id }: SharedCase) => id.startsWith('identity_claimed_');
    expect(
      ofFile(
        'attacks.json',
        ({ end, ...one }) =>
          isQuiet({ end, ...one }) || end.alarms.some(({ code }) => code === 'wrong_account'),
      ),
    ).toEqual([]);
  });

  it('one alarm for each request the door refuses, no more; where an answer is foreign, at least one', () => {
    const all = sharedCases().flatMap(({ id, end }) =>
      end.alarms
        .filter(({ code, times }) => code === 'wrong_account' && times !== 'any')
        .map(({ times }) => ({
          id,
          times,
          isRefused: end.swapped === 'not_sent' || !!end.refusedAt,
        })),
    );
    expect(all.length).toBeGreaterThan(20);
    for (const { id, times, isRefused } of all)
      expect([id, times]).toEqual([id, isRefused ? 'each_refused' : 'some']);
    // A request that did not leave is never without its alarm.
    for (const { id, end } of sharedCases().filter(({ end }) => end.swapped === 'not_sent'))
      expect([id, end.alarms.map(({ times }) => times)]).toEqual([id, ['each_refused']]);
  });

  it('what belongs to another tenant is attacked under one manager and under one sign-in', () => {
    const isOfBoth = ({ origins, world }: SharedCase) =>
      origins.length === 2 &&
      ['a', 'b'].every((who) =>
        world.accounts.some(
          ({ tenant, manager, signIns }) =>
            tenant === who && manager !== null && signIns.length > 0,
        ),
      );
    const kinds = ['account swapped in input and request', 'object', 'identity', 'place'];
    const more = ['picture', 'lead form', 'conversion', 'lead'];
    const ids = [...kinds, ...more].flatMap((point) => POINTS['Q41.1509']?.[point] ?? []);
    expect(ids.filter((id) => !isOfBoth(byId.get(id) as SharedCase))).toEqual([]);
  });

  it('no case of a switch lowers an amount to reach its end', () => {
    const amounts = /^set_(?:budget|end_day|bid)$/;
    expect(
      ofFile(
        'switching-off.json',
        ({ steps }) => !steps.some((it) => it.do === 'change' && amounts.test(it.action)),
      ),
    ).toEqual([]);
    for (const id of [
      ...(POINTS['Q41.1517']?.['a read-only billing stage'] ?? []),
      ...(POINTS['Q41.1517']?.['a limit reached there'] ?? []),
    ])
      for (const operation of ['setBudget', 'setEndDay', 'setBid'])
        expect(byId.get(id)?.end.sent).toContainEqual({ tenant: 'a', operation, times: 0 });
  });

  it('a stop in a read-only stage finds the campaigns running, so that it pauses them itself', () => {
    for (const id of POINTS['Q41.1517']?.['a read-only billing stage'] ?? []) {
      const { steps, end } = byId.get(id) as SharedCase;
      expect(steps.map((it) => it.do)).toEqual(['billing_stage', 'stop']);
      expect(end.sent).toContainEqual({ tenant: 'a', is: 'lowers', from: 1, to: 1, times: 0 });
    }
  });

  it('what goes on after a stop is not every campaign of ours: a person paused one before', () => {
    for (const id of ['one_tenant_on_again', 'platform_on_again']) {
      const { world, end } = byId.get(id) as SharedCase;
      const rested = world.objects.filter((it) => it.ours && it.status === 'paused');
      expect(rested.map(({ key }) => key)).toEqual(['camp_resting']);
      for (const { key } of rested) {
        expect(end.objects?.find(({ object }) => object === key)?.status).toBe('paused');
        expect(end.sent).toContainEqual({ tenant: 'a', is: 'raises', names: key, times: 0 });
      }
    }
  });

  const later = (from: string, days: number) =>
    new Date(Date.parse(from) + days * 86_400_000).toISOString().slice(0, 10);
  const RAISED = ['set_budget', 'set_end_day', 'set_status'];

  it('a raise that is applied ends within the 35 days the kernel allows', () => {
    const far = ['changes.json', 'spending.json'].flatMap(sharedCases).flatMap((one) => {
      const { world, steps, end } = one;
      return (end.changes ?? []).flatMap(({ step, state }) => {
        const it = steps[step - 1];
        if (state !== 'applied' || it?.do !== 'change' || !RAISED.includes(it.action)) return [];
        if (it.status !== undefined && it.status !== 'active') return [];
        const last = it.endDay ?? world.objects.find(({ key }) => key === it.object)?.endDay;
        return last === undefined || (last !== null && last <= later(world.now, 35)) ? [] : one.id;
      });
    });
    // An ad has no end day of its own, and a new campaign has it in the step that makes it.
    expect(far).toEqual([]);
  });

  it('no raise of any case ends later than the kernel allows, or the case would meet that refusal', () => {
    // A campaign without an end day is another refusal, which some cases are about.
    const found = sharedCases().flatMap(({ id, world, steps }) => {
      const ends = new Map(world.objects.map(({ key, endDay }) => [key, endDay]));
      const below = new Map(world.objects.map(({ key, below }) => [key, below]));
      const accounts = new Map(world.objects.map(({ key, account }) => [key, account]));
      const campaign = (key: string): string => {
        const above = below.get(key);
        return above === undefined ? key : campaign(above);
      };
      let now = world.now;
      return steps.flatMap((it, i) => {
        const raised: string[] = [];
        if (it.do === 'time') now = it.to;
        if (it.do === 'launch') {
          ends.set(it.campaign, it.endDay);
          accounts.set(it.campaign, it.account);
          raised.push(it.campaign);
        }
        if (it.do === 'change') {
          if (it.below !== undefined) below.set(it.object, it.below);
          if (it.action === 'create_campaign') accounts.set(it.object, it.account);
          if (/^(?:create_campaign|set_end_day)$/.test(it.action)) ends.set(it.object, it.endDay);
          const isLower = it.action === 'set_status' && it.status !== 'active';
          if (RAISED.includes(it.action) && !isLower) raised.push(campaign(it.object));
        }
        if (it.do === 'start')
          for (const [key, account] of accounts)
            if (it.account === undefined || it.account === account) raised.push(key);
        const last = later(now, MOST_DAYS_AHEAD);
        return raised.flatMap((key) =>
          (ends.get(key) ?? '') > last ? [`${id}, step ${i + 1}: ${key}`] : [],
        );
      });
    });
    expect(found).toEqual([]);
  });

  it('fates, classes and points to be killed at: each word is played at each request', () => {
    const cases = sharedCases('changes.json');
    const each = cases.flatMap(({ world }) =>
      (world.fates ?? []).filter((fate) => 'eachStep' in fate),
    );
    const wanted = Object.keys(FATES).filter((word) => word !== 'answered');
    expect(new Set(each.map(({ is }) => is))).toEqual(new Set(wanted));
    for (const id of ['launch_with_each_class_of_error', 'budget_up_with_each_class_of_error']) {
      const classes = (byId.get(id)?.world.fates ?? []).map((fate) => fate.class);
      expect(classes.sort()).toEqual(Object.keys(CLASSES).sort());
    }
    const killed = cases.flatMap(({ steps }) =>
      steps.flatMap((it) => ('killedAt' in it ? (it.killedAt ?? []) : [])),
    );
    expect(new Set(killed)).toEqual(new Set(Object.keys(KILLS)));
  });

  it('what is refused sends nothing that raises, and is no mistake of ours', () => {
    const refused = Object.values({ ...POINTS['Q41.1508.4'], ...POINTS['Q41.1508.6'] }).flat();
    const cases = refused.map((id) => byId.get(id) as SharedCase);
    const raises = (one: SharedCase) =>
      one.end.sent.some((it) => it.is === 'raises' && it.times === 0 && it.names === undefined);
    expect(cases.filter((one) => !raises(one)).map(({ id }) => id)).toEqual([]);
    const failed = cases.filter(({ end }) => end.changes?.some(({ state }) => state === 'failed'));
    expect(failed.length).toBeGreaterThan(10);
    for (const { end } of failed)
      expect(end.alarms).toContainEqual({ tenant: 'a', code: 'our_mistake', times: 0 });
  });

  it('an account is read before its first raise, and a start that was cut looks again', () => {
    const first = { operation: 'figures' };
    const orders = (id: string) => byId.get(id)?.end.order ?? [];
    for (const id of ['raise_right_after_connecting', 'raise_waits_for_the_first_read'])
      expect(orders(id)).toContainEqual(
        expect.objectContaining({ tenant: 'a', first, later: { is: 'raises' } }),
      );
    const cut = byId.get('start_cut_after_each_look');
    expect(cut?.steps[0]).toMatchObject({ status: 'active', cutAfter: 'each' });
    expect(cut?.end.looksAgain).toEqual([{ step: 1 }]);
  });

  it('nothing that took effect is sent again: a raise in doubt, an ad group that has its day', () => {
    const doubt = byId.get('raises_that_arrived_are_not_sent_again') as SharedCase;
    for (const operation of ['setStatus', 'setBudget', 'setEndDay']) {
      expect(doubt.world.fates).toContainEqual({ operation, nth: 1, is: 'lost_after' });
      expect(doubt.end.sent).toContainEqual({ tenant: 'a', operation, times: 1 });
    }
    for (const id of Object.values(POINTS['Q41.1519.9'] ?? {}).flat()) {
      const { world, end } = byId.get(id) as SharedCase;
      const groups = world.objects.filter(({ kind }) => kind === 'ad_group');
      expect(groups.length).toBe(4);
      for (const { key: names } of groups)
        expect(end.sent).toContainEqual(
          expect.objectContaining({ operation: 'setEndDay', names, times: 'at_most_once' }),
        );
    }
  });

  it('two tenants ask for different amounts, or a mix-up would not be seen', () => {
    for (const id of Object.values(POINTS['Q41.1507.7'] ?? {}).flat()) {
      const { world, steps } = byId.get(id) as SharedCase;
      const [a, b] = world.accounts;
      expect([a?.tenant, b?.tenant, a?.manager]).toEqual(['a', 'b', b?.manager]);
      expect(a?.signIns).toEqual(b?.signIns);
      const amounts = (who: string) => [
        ...steps.flatMap((it) => ('tenant' in it && it.tenant === who ? daily(it) : [])),
        ...world.objects.flatMap((it) => (it.tenant === who ? daily(it) : [])),
      ];
      expect(amounts('a').length * amounts('b').length).toBeGreaterThan(0);
      expect(amounts('a').filter((amount) => amounts('b').includes(amount))).toEqual([]);
    }
  });
  const daily = (it: object) =>
    'dailyMinor' in it && typeof it.dailyMinor === 'number' ? [it.dailyMinor] : [];

  it('the amounts of a day add up: by country, booked, and what is left', () => {
    const cases = ['spending.json', 'figures.json'].flatMap(sharedCases);
    const sum = (all: readonly { spendMinor: number }[]) =>
      all.reduce((total, { spendMinor }) => total + spendMinor, 0);
    const split = cases.flatMap(({ world, end }) =>
      (end.countries ?? []).map((it) => ({ it, rows: world.byCountry ?? [] })),
    );
    expect(split.length).toBe(7);
    for (const { it, rows } of split) {
      const ofDay = rows.filter(({ day }) => day === it.day);
      const rest = it.spendMinor - sum(ofDay);
      expect(sum(it.countries)).toBe(sum(ofDay.filter(({ known }) => known)));
      expect(it.unassignedMinor).toBe(sum(ofDay.filter(({ known }) => !known)) + Math.max(rest, 0));
      expect(it.differs).toBe(rest < 0);
    }
    const left = cases.filter(({ end }) => end.funds !== undefined);
    expect(left.length).toBe(8);
    for (const { world, origins, end } of left) {
      expect(origins).toEqual(['managed']);
      for (const { tenant, leftMinor } of end.funds ?? []) {
        const mine = new Set(
          world.accounts.filter((it) => it.tenant === tenant).map(({ key }) => key),
        );
        const booked = (end.booked ?? []).filter(({ account }) => mine.has(account));
        const spendMinor = sum(booked.map(({ minors }) => ({ spendMinor: minors.at(-1) ?? 0 })));
        const received = world.tenants.find(({ key }) => key === tenant)?.receivedMinor ?? 0;
        expect(leftMinor).toBe(received - spendMinor);
      }
    }
  });

  /** Fates of a request that changes something and may have arrived, or of a `conflict` at something new. */
  const doubts = ({ world }: SharedCase) =>
    (world.fates ?? []).filter(
      (it) =>
        'operation' in it &&
        /^(?:create|set|lowers|raises)/.test(it.operation) &&
        (it.is.startsWith('lost') ||
          it.outcome === 'unknown' ||
          (it.class === 'conflict' && it.operation.startsWith('create'))),
    );

  it('an error says class and outcome, and nothing in doubt but a pause is sent again without a look', () => {
    const cases = sharedCases('errors.json');
    const isAnError = ({ world }: SharedCase) =>
      world.fates?.some((it) => it.is.startsWith('lost') || (it.class && it.outcome));
    expect(cases.filter((one) => !isAnError(one)).map(({ id }) => id)).toEqual([]);
    const inDoubt = cases.filter((one) => doubts(one).length > 0);
    expect(inDoubt.length).toBe(12);
    for (const { id, end } of inDoubt) {
      const [word, other] = id.startsWith('pause_')
        ? [end.repeated, end.looked]
        : [end.looked, end.repeated];
      expect([id, word, other]).toEqual([id, [{ step: 1 }], undefined]);
    }
    // What is there is not made again; what is not there is made once more, and then there is one.
    for (const { id, world, end } of inDoubt.filter(({ id }) => id.startsWith('create_'))) {
      const [first] = world.fates ?? [];
      const isThere = first?.there === true || first?.is === 'lost_after';
      const times = isThere ? 1 : 2;
      expect([id, end.sent[0]]).toEqual([id, { tenant: 'a', operation: 'createCampaign', times }]);
      expect(end.marked).toEqual([{ tenant: 'a', kind: 'campaign', times: 1 }]);
    }
  });

  it('a pause in doubt leaves twice before the clock moves, and never again once it is not wanted', () => {
    const cases = sharedCases().filter(({ end }) => end.repeated !== undefined);
    expect(cases.map(({ id }) => id)).toEqual(
      POINTS['Q41.1510']?.['a pause in doubt is repeated at once, and only while it is wanted'],
    );
    for (const { id, steps, end } of cases) {
      const lowers = { tenant: 'a', is: 'lowers' };
      expect([id, steps[0]?.do, end.sent[0]]).toEqual([
        ...[id, 'stop', { ...lowers, from: 1, to: 1, times: 2 }],
      ]);
      const isOver = steps[1]?.do === 'start';
      const reads = { tenant: 'a', is: 'read', times: 'some' };
      expect(end.sent).toContainEqual(isOver ? { ...lowers, from: 2, times: 0 } : reads);
      expect(end.running?.[0]?.objects).toEqual(isOver ? ['camp_a'] : []);
      expect(end.objects?.[0]?.status).toBe(isOver ? 'active' : 'paused');
    }
  });

  it('each class meets a create, a pause and a read, and only a stop asks for the pause', () => {
    for (const name of Object.keys(CLASSES)) {
      const of = (what: string) => byId.get(`${what}_${CLASS_IN_ID[name] ?? name}`) as SharedCase;
      for (const what of ['create', 'pause', 'read'])
        expect(of(what).world.fates?.map((it) => it.class)).toEqual([name]);
      expect(of('create').steps[0]).toMatchObject({ do: 'change' });
      expect(of('pause').steps[0]).toMatchObject({ do: 'stop' });
      expect(of('pause').end.running).toEqual([{ account: 'account_a', objects: [] }]);
      for (const what of ['create', 'pause', 'read'])
        expect(of(what).end.sent).toContainEqual({ tenant: 'a', is: 'raises', times: 0 });
    }
  });

  it('a wait that is named is kept: nothing of the kind leaves before it is over', () => {
    const waits = sharedCases('errors.json').filter(({ world }) =>
      world.fates?.some((it) => typeof it.retryAfterSeconds === 'number'),
    );
    expect(waits.map(({ id }) => id)).toEqual([
      ...['create_rate', 'pause_rate', 'read_rate', 'limit_of_one_object'],
    ]);
    for (const { id, world, steps, end } of waits) {
      const over = Date.parse(world.now) + 1000 * (world.fates?.[0]?.retryAfterSeconds ?? 0);
      const clock = steps.flatMap((it, i) =>
        it.do === 'time' ? [{ at: Date.parse(it.to), i }] : [],
      );
      const before = clock.filter(({ at }) => at < over).at(-1)?.i ?? -1;
      expect([id, before > 0, clock.some(({ at }) => at > over)]).toEqual([id, true, true]);
      const isQuiet = ({ times, from = 1, to = steps.length }: (typeof end.sent)[number]) =>
        times === 0 && from <= before + 1 && to >= before + 1;
      expect([id, end.sent.some(isQuiet)]).toEqual([id, true]);
    }
  });

  it('the live check tries everything that is forbidden, and never leaves or raises by itself', () => {
    const tries = byId.get('live_forbidden_operations')?.steps[0];
    expect(tries).toMatchObject({ do: 'live', tries: Object.keys(FORBIDDEN) });
    for (const { id, steps, end } of sharedCases('live.json'))
      for (const it of end.live ?? []) {
        const run = steps[it.step - 1];
        const flag = run?.do === 'live' && run.flag !== undefined && it.exit === 'ok' ? 1 : 0;
        expect([id, it.raised]).toEqual([id, flag]);
        const isExcused =
          it.prints.includes('left_over') || (run?.do === 'live' && run.killedAfter !== undefined);
        expect([id, it.left > 0]).toEqual([id, isExcused]);
      }
  });

  it('each lead and each result says what became of it, and none counts twice', () => {
    for (const { id, end } of caseFiles()
      .filter((name) => name.startsWith('leads/'))
      .flatMap(sharedCases)) {
      const stored = (end.leads ?? []).flatMap((it) => it.stored);
      expect([id, end.leads !== undefined, new Set(stored).size]).toEqual([
        id,
        true,
        stored.length,
      ]);
    }
    const sales = sharedCases().flatMap(({ id, steps, end }) =>
      steps.flatMap((it) =>
        it.do === 'sale'
          ? [...it.leads, ...(it.crowd ? [null] : [])].map((lead) => ({
              id,
              lead,
              kind: it.is,
              end,
            }))
          : [],
      ),
    );
    expect(sales.length).toBeGreaterThan(20);
    for (const { id, lead, kind, end } of sales) {
      const of = (end.results ?? []).filter((it) => it.lead === lead && it.kind === kind);
      expect([id, lead, of.length]).toEqual([id, lead, 1]);
      expect([0, 1, 'at_most_once']).toContain(of[0]?.counted);
      // What can only end `sent` was counted.
      if (of[0]?.states.join() === 'sent') expect([id, lead, of[0].counted]).toEqual([id, lead, 1]);
    }
  });

  it('only the refusal of a second conversion may meet no request: who sees the first need not ask', () => {
    const missed = sharedCases().flatMap(({ id, world }) =>
      (world.fates ?? []).flatMap((it) =>
        'mayMiss' in it && 'operation' in it ? [`${id}: ${it.operation}`] : [],
      ),
    );
    expect(missed).toEqual([
      'target_that_is_not_ours: createConversion',
      'target_of_another_tenant: createConversion',
    ]);
  });

  it('nobody is reported who said no, or whom nobody asked where the law protects them', () => {
    const PROTECTED = ['DE', 'NO', 'GB', 'CH', null];
    const people = sharedCases('results/consent.json').flatMap(({ world, end }) =>
      world.objects.flatMap((it) =>
        it.consent === 'denied' || (it.consent === 'unknown' && it.livesIn !== 'US')
          ? [{ it, result: end.results?.find(({ lead }) => lead === it.key) }]
          : [],
      ),
    );
    expect(people.flatMap(({ it }) => (it.consent === 'unknown' ? [it.livesIn] : []))).toEqual(
      PROTECTED,
    );
    for (const { result } of people)
      expect(result).toMatchObject({ states: ['skipped'], counted: 0 });
  });

  it('names our own keys only, never an id of a platform', () => {
    const texts = JSON.stringify(sharedCases());
    expect(texts).not.toMatch(/\d{7}|act_|urn:|customers\//);
    for (const { hosts } of Object.values(ADS_PLATFORMS))
      for (const host of hosts) expect(texts).not.toContain(host);
  });
});
