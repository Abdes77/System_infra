// @vitest-environment node
// The reader of the shared cases, and what the cases must hold: every point of the four requirements has
// at least one. Playing them is the runner's work (`run.test.ts`).
import { describe, expect, it } from 'vitest';
import { ADS_PLATFORMS } from '../../../../src/advertising/transport/platforms.ts';
import { caseFiles, casesFor, parseCases, type SharedCase, sharedCases } from './cases.ts';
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
        'connected.json',
        'managed.json',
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
  it.each<[string, string, unknown, string]>([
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
  const toy = (platform: SpeakerKit['platform'], names: string[]): SpeakerKit => ({
    platform,
    makeSpeaker: () => {
      throw new Error('no case is played here');
    },
    traits: [],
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
    expect(play.length + leftOut.length).toBe(sharedCases().length);
    expect(leftOut.some(({ id, lacks }) => played.has(id) || lacks.length === 0)).toBe(false);
  });

  it('leaves nothing out for a platform that has all, and only what the world forbids', () => {
    const all = [...new Set(sharedCases().flatMap(({ needs }) => needs))].map((need) =>
      need.replace(/^extra:/, 'toyAds.'),
    );
    expect(casesFor(toy('meta', all)).leftOut).toEqual([]);
  });
});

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
  };
  const byId = new Map(sharedCases().map((one) => [one.id, one]));

  it.each(
    Object.entries(POINTS).flatMap(([requirement, points]) =>
      Object.entries(points).map(([point, ids]) => [requirement, point, ids] as const),
    ),
  )('%s, %s', (requirement, _, ids) => {
    expect(ids.map((id) => byId.get(id)?.requirement)).toEqual(ids.map(() => requirement));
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

  it('names our own keys only, never an id of a platform', () => {
    const texts = JSON.stringify(sharedCases());
    expect(texts).not.toMatch(/\d{7}|act_|urn:|customers\//);
    for (const { hosts } of Object.values(ADS_PLATFORMS))
      for (const host of hosts) expect(texts).not.toContain(host);
  });
});
