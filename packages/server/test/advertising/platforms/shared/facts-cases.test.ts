// @vitest-environment node
// The reader of the cases about the facts of money, and what the cases must hold: every sentence of Q41.2202,
// and of Q41.2208 points 1, 2, 4 and 7, has at least one. The kernel is asked which of the changes lower.
import { describe, expect, it } from 'vitest';
import { type ChangeAction, type GuardInput, guardChanges } from '../../../../../ads/src/index.ts';
import { changeOf, createOf } from '../../../../../ads/test/guard-inputs.ts';
import {
  type ChangeCase,
  claimCases,
  EFFECTS,
  LEFT_OUT,
  liveFileCases,
  parseClaimCases,
  parseLiveFileCases,
} from './facts-cases.ts';

const live = liveFileCases();
const claims = claimCases();
const byId = new Map([...live, ...claims].map((one) => [one.id, one]));
const changes = claims.filter((one) => one.what === 'change');

describe('the reader', () => {
  const file = live[0] as object;
  const claim = changes[0] as ChangeCase;
  const read = { live: parseLiveFileCases, claim: parseClaimCases };

  it.each<[string, 'live' | 'claim', object, string]>([
    ['a further member', 'live', { ...file, note: 1 }, 'Unrecognized key: "note"'],
    ['no file', 'live', { ...file, file: undefined }, 'file: Invalid input'],
    ['no answer', 'live', { ...file, answer: {} }, 'answer: Invalid input'],
    ['half an answer', 'live', { ...file, answer: { factsHold: true } }, 'answer: Invalid input'],
    ['a further member', 'claim', { ...claim, note: 1 }, 'Unrecognized key: "note"'],
    [
      'a further member of the change',
      'claim',
      { ...claim, action: { ...claim.action, toMinor: 5 } },
      'action: Unrecognized key: "toMinor"',
    ],
    ['a fifth word for spending', 'claim', { ...claim, effect: 'unknown' }, 'effect: Invalid'],
    ['no word for spending', 'claim', { ...claim, effect: undefined }, 'effect: Invalid'],
    [
      'the kind that another step writes',
      'claim',
      { ...claim, action: { kind: 'set_account_cap', moreMinor: 0 } },
      'action.kind: Invalid',
    ],
    ['another reason to wait', 'claim', { ...claim, answer: { waits: 'slot' } }, 'answer: Invalid'],
    ['a campaign without an ad group', 'claim', { ...claim, adGroups: [] }, 'adGroups: names none'],
  ])('refuses %s (%s)', (_, which, one, problem) => {
    expect(() => read[which](JSON.stringify([one]))).toThrow(problem);
  });

  it('refuses an id twice, one name for two changes, and a file that is no list', () => {
    expect(() => parseLiveFileCases(JSON.stringify([file, file]))).toThrow('id: is there already');
    const other = { ...claim, id: 'other', adGroups: ['2027-03-21'] };
    expect(() => parseClaimCases(JSON.stringify([claim, other]))).toThrow('was another change');
    for (const text of ['[]', '{}', 'null'])
      expect(() => parseClaimCases(text)).toThrow('claim.json: is no list of cases');
  });
});

describe('the cases', () => {
  /** Each sentence, and the cases that hold it. */
  const SENTENCES: Record<string, Record<string, string>> = {
    'Q41.1502 and Q41.2202, what a good file says': {
      'a local environment always, every other after a check that passed': `never_checked never_checked_in_a_local_environment every_point_confirmed
        every_point_confirmed_in_a_local_environment confirmed_and_never_passed`,
      'every money point is confirmed': 'half_confirmed_and_never_passed',
      '`everPassed` true beside an open money point is legal': 'passed_once_and_a_money_point_open',
      'a point that differs': 'money_point_that_differs other_point_that_differs',
      'a point that was added': 'money_point_added other_point_added',
      'a new version': `wire_with_a_new_version wire_with_a_new_version_never_passed wire_with_an_older_version
        version_of_the_month_before`,
      'the id of a point': `point_named_after_an_operation point_named_after_an_operation_open
        point_of_forty_characters point_with_five_digits`,
      'six digits are legal in `apiVersion`': 'version_of_six_digits',
    },
    'Q41.2202, what is refused': {
      'no object': 'file_that_is_nothing file_that_is_a_list file_that_is_a_text',
      'a further member': 'further_member',
      'a missing member':
        'without_api_version without_checked_on without_ever_passed without_points without_money',
      'a member of another type': `version_that_is_a_number version_that_is_empty checked_on_no_day ever_passed_as_a_text
        points_as_a_list money_as_a_text`,
      'a state other than the three': `state_nobody_knows state_in_capitals state_that_is_no_text
        refused_in_a_local_environment_too`,
      'an id of `money` that is not in `points`':
        'money_point_that_is_not_there money_point_that_every_object_has',
      'no money point': 'money_is_empty',
      '6 digits in a row outside `apiVersion`':
        'point_with_six_digits money_with_an_id_of_an_account checked_on_eight_digits',
      '41 characters or more': 'point_of_forty_one_characters money_with_a_token',
      'an id that is none': `point_that_begins_with_a_digit point_that_begins_with_a_dot point_with_a_hyphen
        point_with_a_space point_with_an_empty_name`,
    },
    'Q41.2208, `moneyFactsHold`': {
      'true in a local environment': 'start_in_a_local_environment',
      'every id of `money` is confirmed': 'start_with_the_facts_confirmed',
      'no binding: false': 'start_without_a_binding',
      'of one platform': 'start_with_a_fact_open_elsewhere',
    },
    'Q41.2208.1': {
      '`waiting`, reason `account`, `next_at` in one hour':
        'start_with_a_fact_open start_with_the_facts_still_open',
      '`set_status` `active`': 'start_raises start_neither start_lowers',
      '`set_budget`': 'budget_up_raises budget_down_raises budget_down_neither',
      '`set_end_day`': 'end_day_later_raises end_day_nearer_raises end_day_nearer_neither',
      'nobody judged it': `start_not_judged budget_down_not_judged budget_up_not_judged end_day_nearer_not_judged
        end_day_nearer_for_two_not_judged end_day_later_not_judged`,
      'later for one ad group of several': 'end_day_between_two_ad_groups',
    },
    'Q41.2208.2': {
      'pauses and removals': 'pause_lowers pause_not_judged removal_lowers',
      'lower budgets and nearer end days':
        'budget_down_lowers end_day_nearer_lowers end_day_nearer_for_two_lowers',
      creates: `new_campaign_not_judged new_ad_group_not_judged new_ad_not_judged
        new_lead_form_not_judged new_keywords_not_judged`,
      'the watchdog’s pause, the stop switch and `endPlan`':
        'watchdog_with_a_fact_open stop_switch_with_a_fact_open end_plan_with_a_fact_open',
    },
    'Q41.2208.4': {
      'of the platform, not of each tenant': 'one_alert_for_5000_changes',
      'open while a registered platform’s facts do not hold': `alert_while_nobody_waits one_alert_for_each_platform no_alert_with_the_facts_confirmed
        no_alert_without_a_binding`,
    },
    'Q41.2208.7': {
      'the deposit waits and is asked again an hour later': `money_in_with_a_fact_open money_in_with_the_fact_still_open
        money_in_with_the_facts_confirmed money_in_with_a_fact_open_elsewhere`,
      'after a lost answer it is looked up and never sent twice': 'money_in_with_its_answer_lost',
      'money back is never held': 'money_back_with_a_fact_open money_back_with_its_answer_lost',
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

  it('every case but the table of changes is named above, and no id stands in both files', () => {
    const named = new Set(
      Object.values(SENTENCES).flatMap((all) => Object.values(all).flatMap(idsOf)),
    );
    const others = [...live, ...claims.filter(({ what }) => what !== 'change')];
    expect(others.filter(({ id }) => !named.has(id)).map(({ id }) => id)).toEqual([]);
    expect(byId.size).toBe(live.length + claims.length);
  });

  it('a refusal names a member, and a text that is refused stands in no other member', () => {
    const members = ['apiVersion', 'checkedOn', 'everPassed', 'points', 'money'];
    const names = live.flatMap(({ answer }) => ('refused' in answer ? [answer.refused] : []));
    expect(new Set(names)).toEqual(new Set([...members, 'file', 'checkedBy']));
    const long = live.filter(({ file }) =>
      /[A-Za-z0-9_.]{41}|account_\d{6}/.test(JSON.stringify(file)),
    );
    expect(long.length).toBe(4);
    for (const { id, answer } of long) expect([id, 'refused' in answer]).toEqual([id, true]);
  });

  it('whoever waits is asked again one hour later', () => {
    const hour = claims.flatMap((one) => {
      if (one.what === 'stopping' || one.what === 'alerts' || typeof one.answer === 'string')
        return [];
      const next = 'nextAt' in one.answer ? one.answer.nextAt : one.answer.askedAgainAt;
      return [Date.parse(next) - Date.parse(one.at)];
    });
    expect(hour.length).toBeGreaterThan(15);
    expect(new Set(hour)).toEqual(new Set([3_600_000]));
  });

  it('nothing is sent twice, and what stops campaigns stops all of them', () => {
    for (const one of claims) {
      if (one.what === 'deposit')
        expect([one.id, one.moved]).toEqual([one.id, one.answer === 'passes' ? 1 : 0]);
      if (one.what === 'stopping') expect([one.id, one.paused]).toEqual([one.id, one.running]);
    }
  });
});

describe('the table of changes', () => {
  /** Every kind of the kernel, and what its rows say: one answer whatever the core's word is, or the word
   *  decides and only `lowers` passes. */
  const KINDS: Record<
    Exclude<ChangeAction['kind'], keyof typeof LEFT_OUT | 'set_status'>,
    'by its word' | 'passes'
  > &
    Record<'active' | 'paused' | 'removed', 'waits' | 'passes'> = {
    create_campaign: 'passes',
    create_ad_group: 'passes',
    create_ad: 'passes',
    create_lead_form: 'passes',
    create_keywords: 'passes',
    add_negative_keywords: 'passes',
    active: 'waits',
    paused: 'passes',
    removed: 'passes',
    set_budget: 'by its word',
    set_end_day: 'by its word',
    set_bid: 'passes',
  };
  const kindOf = ({ action }: ChangeCase) =>
    action.kind === 'set_status' ? action.status : action.kind;

  it.each(Object.entries(KINDS))('%s, with each of the four words: %s', (kind, answer) => {
    const rows = changes.filter((one) => kindOf(one) === kind);
    expect(new Set(rows.map(({ effect }) => effect))).toEqual(new Set(EFFECTS));
    for (const { id, effect, answer: is } of rows) {
      const isHeld = answer === 'waits' || (answer === 'by its word' && effect !== 'lowers');
      expect([id, is === 'passes']).toEqual([id, !isHeld]);
    }
  });

  it.each(Object.entries(LEFT_OUT))('%s: its rows are left to %s', (kind) => {
    expect(JSON.stringify([live, claims])).not.toContain(kind);
  });

  /** The whole change, as the kernel takes it, of the campaign `c`. */
  function actionOf({ action, adGroups }: ChangeCase): ChangeAction {
    const made = { planKey: 'n', marker: 'abcdefghijkl', parentKey: 'c' };
    const { kind } = action;
    if (kind === 'create_campaign') return createOf('n', action.dailyMinor, action.endDay);
    if (kind === 'set_status') return { ...action, objectId: 'c', planKey: null };
    if (kind === 'set_budget' || kind === 'set_end_day') return { ...action, objectId: 'c' };
    if (kind === 'set_bid')
      return {
        ...action,
        objectId: 'c',
        bid: { strategy: 'max_clicks', targetMinor: null, maxClickMinor: 90 },
      };
    if (kind === 'add_negative_keywords') return { ...action, objectId: 'c', texts: ['free'] };
    if (kind === 'create_keywords')
      return { ...action, parentKey: 'c', keywords: [{ text: 'garden', match: 'phrase' }] };
    // What stands in an ad group, an ad or a form changes nothing about its kind.
    const part = {
      create_ad_group: { endDay: adGroups[0], group: { key: 'n', name: 'n' } },
      create_ad: { ad: { key: 'n' } },
      create_lead_form: { form: { key: 'n' } },
    }[kind];
    return { ...made, ...action, ...part } as unknown as ChangeAction;
  }

  /** The kernel's verdict under a stop, which lets exactly what lowers pass. It knows the campaign alone, with
   *  the latest day of its ad groups. */
  function verdictOf(one: ChangeCase) {
    const starts = one.action.kind === 'set_status' && one.action.status === 'active';
    const input: GuardInput = {
      now: one.at,
      stopped: true,
      total: { limitMinor: 10_000_000, currency: 'EUR', rates: {} },
      funds: null,
      accounts: [
        {
          id: 'acc',
          platform: 'google',
          origin: 'connected',
          currency: 'EUR',
          timeZone: 'Europe/Amsterdam',
          mode: 'automatic',
          stopped: false,
          limitMinor: 10_000_000,
          figuresReadAt: one.at,
          from: '2027-02-01',
          spend: [],
          spentBeforeMinor: 0,
          items: [
            {
              id: 'c',
              ours: true,
              status: starts ? 'paused' : 'active',
              dailyMinor: 10_000,
              lifetimeLeftMinor: null,
              endDay: [...one.adGroups].sort().at(-1) ?? null,
              days: starts ? [] : [{ day: '2027-03-01', maxMinor: 10_000 }],
              since: null,
              edits: [],
            },
          ],
        },
      ],
      inFlight: [],
      changes: [changeOf('acc', actionOf(one))],
      approved: [],
    };
    const [verdict] = guardChanges(input);
    return [verdict?.verdict, ...(verdict?.reasons ?? [])].join(' ');
  }

  const named = [...new Map(changes.map((one) => [one.change, one])).entries()];
  it.each(named)('the kernel is asked: %s', (change, one) => {
    const verdict = verdictOf(one);
    // Only these two: none was refused because it lacks its object, so the kernel answered for every change.
    expect(['allowed', 'refused stopped']).toContain(verdict);
    const rows = changes.filter((it) => it.change === change);
    const answerTo = (effect: string | null) => rows.find((it) => it.effect === effect)?.answer;
    const { action, adGroups } = one;
    if (action.kind === 'set_end_day' && action.fromDay > action.toDay) {
      const isLaterForOne = adGroups.some((day) => day < action.toDay);
      expect([change, verdict]).toEqual([change, 'allowed']);
      // The kernel does not see the ad group that would be shown again, so the core gives no word.
      if (isLaterForOne) return expect(rows.map(({ effect }) => effect)).toEqual([null]);
    }
    if (verdict === 'allowed') return expect(answerTo('lowers')).toBe('passes');
    for (const effect of ['raises', 'neither']) expect(answerTo(effect)).toBeDefined();
  });

  it('the changes come with one ad group and with several', () => {
    const sizes = (kind: string) =>
      new Set(changes.filter((one) => one.action.kind === kind).map((one) => one.adGroups.length));
    for (const kind of ['set_status', 'set_budget', 'set_end_day'])
      expect([kind, sizes(kind)]).toEqual([kind, new Set([1, 2])]);
  });
});
