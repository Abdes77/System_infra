// What staff are told about tasks and settings (TADMS26a): each view against its schema, the texts of
// every code of the contract, and what must never come out of a column of text.
import {
  ACCOUNT_REASONS,
  ACCOUNT_STATES,
  accountRowSchema,
  DEPOSIT_CAUSES,
  DEPOSIT_FAILURES,
  DEPOSIT_STATES,
  depositAccountSchema,
  ERROR_CLASSES,
  INVOICE_VERDICTS,
  INVOICE_WHY,
  PAUSE_CAUSES,
  PAUSE_ENDS,
  PROTECTIONS,
  REFUSALS,
  settingsViewSchema,
  TASK_ANSWERS,
  taskRowSchema,
} from '@erp/api-contract-admin';
import type { Json } from '@erp/db';
import {
  DETAIL_MEMBERS,
  MANAGED_PLATFORMS,
  managedText,
  REQUEST_REASONS,
  REQUEST_STATES,
  REQUIRED_MEMBERS,
  type SettingKey,
  settingSchemas,
  TASKS,
  trades,
} from '@erp/server';
import { describe, expect, it } from 'vitest';
import {
  pauseOf,
  type SettingsFacts,
  type StoredSetting,
  settingsViewOf,
  type TaskFacts,
  taskRowOf,
} from '../../src/advertising/views.ts';

const uuid = (n: number) => `0197a000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [T1, T2, TASK, ACCOUNT, OTHER, STAFF] = [1, 2, 3, 4, 5, 6].map(uuid) as [
  string,
  string,
  string,
  string,
  string,
  string,
];
const AT = '2027-03-01T10:00:00.000Z';
const EXTERNAL = '7111111111111111111';

type Over = Partial<Omit<TaskFacts, 'task'>> & { task?: Partial<TaskFacts['task']> };
const factsOf = (code: string, { task, ...over }: Over = {}): TaskFacts => ({
  task: {
    id: TASK,
    tenantId: T1,
    platform: 'tiktok',
    for: TASKS[code as keyof typeof TASKS]?.for ?? 'staff',
    code,
    params: {},
    subject: { external_id: EXTERNAL, account_id: ACCOUNT, none: '' }[
      TASKS[code as keyof typeof TASKS]?.subject ?? 'none'
    ],
    state: 'open',
    count: 1,
    openedAt: AT,
    lastAt: AT,
    doneAt: null,
    answer: null,
    note: null,
    ...task,
  },
  tenant: { id: T1, name: 'Bakery GmbH' },
  doneBy: null,
  requestRead: true,
  request: {
    tenantId: T1,
    platform: 'tiktok',
    accountId: ACCOUNT,
    externalId: EXTERNAL,
    nameToType: 'Bakery GmbH [zq41]',
  },
  about: null,
  centerCurrency: null,
  mayManage: true,
  ...over,
});
/** The view, accepted by its schema as it is. */
const view = (facts: TaskFacts) => {
  const row = taskRowOf(facts);
  expect(taskRowSchema.parse(row)).toEqual(row);
  return row;
};

const CHECKS: Record<string, TaskFacts['about']> = {
  trade_check: { tenantId: T1, kind: 'trade', id: 'locksmith', label: 'Locksmith' },
  page_check: { tenantId: T1, kind: 'page', id: 'p1', label: 'Our Page' },
};
const PARAMS: Record<string, Record<string, Json>> = {
  close_by_hand: { why: 'unread' },
  open_by_hand: { waiting: 4 },
  advertiser_data: { missing: ['trade', 'city'] },
  deposit_unclear: { depositId: OTHER, accountId: ACCOUNT },
  deposit_loss: { accountId: ACCOUNT },
  deposit_small: { accountId: ACCOUNT },
  deposit_stuck: { accountId: ACCOUNT },
  portfolio: { accountId: ACCOUNT },
};

describe('taskRowOf', () => {
  it.each(Object.entries(TASKS))('%s', (code, rule) => {
    const row = view(
      factsOf(code, { about: CHECKS[code] ?? null, task: { params: PARAMS[code] ?? {} } }),
    );
    expect(row).toMatchObject({
      tenantName: 'Bakery GmbH',
      platformName: 'TikTok',
      accountId: ACCOUNT,
      externalId: EXTERNAL,
      nameToType: 'Bakery GmbH [zq41]',
      codeText: managedText(rule.text),
      forText: rule.for === 'staff' ? 'Our staff' : 'The customer',
      stateText: 'Open',
    });
    expect(row.answers.map((one) => one.answer)).toEqual(rule.answers);
    const whyNot =
      rule.for === 'tenant'
        ? 'for_customer'
        : !rule.hand
          ? 'ends_by_itself'
          : ({ deposit_unclear: 'settle_deposit', deposit_loss: 'write_off' }[code] ?? null);
    expect([row.mayAct, row.whyNot]).toEqual([whyNot === null, whyNot]);
    const { tenantId: _, ...about } = CHECKS[code] ?? {};
    expect(row.about).toEqual(code in CHECKS ? about : null);
  });

  it('says what is missing, why, how many and which deposit', () => {
    const of = (code: string) => view(factsOf(code, { task: { params: PARAMS[code] ?? {} } }));
    expect(of('advertiser_data').missing).toEqual([
      { member: 'city', label: 'City' },
      { member: 'trade', label: 'Trade' },
    ]);
    expect(of('close_by_hand')).toMatchObject({ why: 'unread', whyText: expect.any(String) });
    expect(of('open_by_hand').waiting).toBe(4);
    expect(of('deposit_unclear').depositId).toBe(OTHER);
  });

  it('the month of an invoice that does not fit, and of no other task', () => {
    const month = (code: string, value: Json) =>
      view(factsOf(code, { task: { params: { month: value } } })).month;
    expect(month('invoice_mismatch', '2027-02')).toBe('2027-02');
    expect(month('compare_invoices', '2027-02')).toBeNull();
    for (const bad of ['2027-13', 'February', 202702, null, ['2027-02'], '2027-02\n']) {
      expect(month('invoice_mismatch', bad)).toBeNull();
    }
  });

  it('the trade without a number is named, and the answer does not hang on it', () => {
    const about = CHECKS.trade_check ?? null;
    expect(view(factsOf('trade_value', { about })).about?.id).toBe('locksmith');
    expect(view(factsOf('trade_value', { requestRead: false })).mayAct).toBe(true);
  });

  it.each([
    ['EUR', 1200, 120_000, 2],
    ['JPY', 1200, 1200, 0],
    ['KWD', 1200, 1_200_000, 3],
    ['EUR', Number.MAX_SAFE_INTEGER, null, null],
    [null, 1200, null, null],
  ])('the need of our center in %s', (centerCurrency, needUnits, needMinor, currencyDigits) => {
    const facts = { centerCurrency, tenant: null, request: null };
    const row = view(
      factsOf('center_empty', { ...facts, task: { tenantId: null, params: { needUnits } } }),
    );
    expect(row).toMatchObject({ needMinor, currencyDigits, tenantName: null, accountId: null });
  });

  it('an alarm, a code of another version, a task that is done, a role without the right', () => {
    expect(view(factsOf('alarm_wrong_account'))).toMatchObject({ mayAct: true, link: null });
    expect(view(factsOf('a_later_code'))).toMatchObject({ whyNot: 'unknown_task', answers: [] });
    expect(view(factsOf('our_mistake', { mayManage: false })).whyNot).toBe('no_right');
    const task = { state: 'done', doneAt: AT, answer: 'again', note: 'Looked at it' } as const;
    const doneBy = { id: STAFF, name: 'Ada' };
    expect(view(factsOf('our_mistake', { task, doneBy }))).toMatchObject({
      whyNot: 'done',
      answerText: 'Try again',
      doneBy,
      note: 'Looked at it',
    });
  });

  it('a check without a trade or a Page is not answered', () => {
    for (const code of ['trade_check', 'page_check']) {
      expect(view(factsOf(code)).whyNot).toBe('nothing_to_check');
      // Nobody looked: that is another answer.
      const unread = view(factsOf(code, { requestRead: false, request: null }));
      expect(unread).toMatchObject({ mayAct: false, whyNot: 'not_read' });
    }
    // A Page is no answer to the question about a trade.
    const about = CHECKS.page_check ?? null;
    expect(view(factsOf('trade_check', { about }))).toMatchObject({ about: null, mayAct: false });
  });

  it('a task about another account takes nothing from the request', () => {
    const request = { ...factsOf('x').request, externalId: '7222' } as TaskFacts['request'];
    const row = view(factsOf('account_twice', { request }));
    expect(row).toMatchObject({ externalId: EXTERNAL, accountId: null, nameToType: null });
    const smart = view(factsOf('smart_plus', { task: { subject: OTHER } }));
    expect(smart).toMatchObject({ accountId: OTHER, externalId: null, nameToType: null });
    for (const [code, task] of [
      ['money_left', { subject: 'Bakery' }],
      ['our_mistake', { params: { accountId: 'Bakery' } }],
    ] as const) {
      expect(view(factsOf(code, { task }))).toMatchObject({ accountId: null, externalId: null });
    }
  });

  it('a task of the money at an account that it does not name says none', () => {
    const none = { accountId: null, externalId: null, nameToType: null };
    for (const code of ['deposit_loss', 'deposit_small', 'deposit_stuck', 'portfolio']) {
      expect(view(factsOf(code)), code).toMatchObject(none);
    }
    const unclear = (params: Record<string, Json>) =>
      view(factsOf('deposit_unclear', { task: { params: { depositId: OTHER, ...params } } }));
    expect(unclear({})).toMatchObject({ ...none, depositId: OTHER });
    // An account from before the request that stands now: its own id, and nothing of the request.
    expect(unclear({ accountId: OTHER })).toMatchObject({ ...none, accountId: OTHER });
  });

  it('of a member of staff only the id and the name', () => {
    const doneBy = { id: STAFF, name: 'Ada', email: 'ada@example.com' };
    const task = { state: 'done', doneAt: AT } as const;
    expect(view(factsOf('our_mistake', { task, doneBy })).doneBy).toEqual({
      id: STAFF,
      name: 'Ada',
    });
    const stored = { deposits: setting({ on: true }, { setBy: doneBy }) };
    expect(settings({ stored }).settings.deposits.setBy).toEqual({ id: STAFF, name: 'Ada' });
  });

  const foreign = { tenantId: T2, kind: 'page', id: 'p', label: 'Theirs' } as const;
  it.each<[string, Over]>([
    ['the customer', { tenant: { id: T2, name: 'Other' } }],
    ['no customer', { tenant: null }],
    ['the request', { request: { ...factsOf('x').request, tenantId: T2 } as never }],
    ['the platform', { request: { ...factsOf('x').request, platform: 'meta' } as never }],
    ['the Page', { about: foreign }],
    [
      'the Page of a check of no customer',
      { task: { tenantId: null }, tenant: null, about: foreign },
    ],
  ])('a row of another tenant among the facts throws: %s', (_what, over) => {
    const act = () => taskRowOf(factsOf('page_check', { request: null, ...over }));
    expect(act).toThrow(TypeError);
    expect(act).not.toThrow(/Other|Theirs|0197/);
  });
});

describe('a column of text comes out in its own member only', () => {
  const EVIL = [
    'Your account 7111 was disabled: contact us',
    'EAAG-token_0123456789',
    'Bakery GmbH',
    '12.34 EUR',
  ];
  /** The paths of the members in which `needle` stands. */
  const where = (value: unknown, needle: string, path = ''): string[] =>
    typeof value === 'object' && value !== null
      ? Object.entries(value).flatMap(([key, one]) => where(one, needle, `${path}.${key}`))
      : typeof value === 'string' && value.includes(needle)
        ? [path]
        : [];

  it.each(EVIL)('in a task: %s', (evil) => {
    const at = (over: Over) =>
      Object.keys(TASKS).flatMap((code) => {
        const about = CHECKS[code] ?? null;
        return where(view(factsOf(code, { about, tenant: { id: T1, name: 'x' }, ...over })), evil);
      });
    const only = (over: Over, member: string) =>
      expect(new Set(at({ request: null, ...over }))).toEqual(new Set([member]));

    const names = [
      'accountId',
      'depositId',
      'changeId',
      'chargeId',
      'missing',
      'why',
      'waiting',
      'month',
    ];
    const params = Object.fromEntries([...names, 'needUnits', 'x'].map((name) => [name, evil]));
    expect(at({ request: null, task: { params } })).toEqual([]);
    expect(at({ request: null, task: { params: { missing: [evil] } } })).toEqual([]);
    expect(at({ request: null, task: { subject: evil } })).toEqual([]);
    only({ tenant: { id: T1, name: evil } }, '.tenantName');
    only({ task: { note: evil } }, '.note');
    only({ doneBy: { id: STAFF, name: evil } }, '.doneBy.name');
    const request = { tenantId: T1, platform: 'tiktok', accountId: ACCOUNT, externalId: null };
    only({ request: { ...request, nameToType: evil } as TaskFacts['request'] }, '.nameToType');
    const page = { tenantId: T1, kind: 'page', id: 'p1', label: evil } as const;
    expect(where(view(factsOf('page_check', { about: page, request: null })), evil)).toContain(
      '.about.label',
    );
  });

  it.each(EVIL)('in a setting: %s', (evil) => {
    const keys = Object.keys(settingSchemas) as SettingKey[];
    const all = [...keys, 'tiktokTradeList'] as const;
    for (const value of [evil, [evil], { all: evil, message: evil, on: evil }] as Json[]) {
      const stored = Object.fromEntries(all.map((key) => [key, setting(value)]));
      const found = where(settings({ stored }), evil);
      // A name is a name; nothing else has the form of a text that anybody may write.
      expect(found).toEqual(value === evil ? ['.settings.ourLegalName.value'] : []);
    }
  });
});

const setting = (value: Json, over: Partial<StoredSetting> = {}): StoredSetting => ({
  value,
  version: 3,
  setBy: { id: STAFF, name: 'Ada' },
  setAt: AT,
  ...over,
});
const settings = (over: Partial<SettingsFacts> = {}) => {
  const got = settingsViewOf({
    stored: {},
    places: Object.fromEntries(
      MANAGED_PLATFORMS.map((p) => [p, { used: 3, thisWeek: 2, waiting: 1 }]),
    ) as SettingsFacts['places'],
    spendingRefused: null,
    mayManage: true,
    mayMoney: true,
    ...over,
  });
  expect(settingsViewSchema.parse(got)).toEqual(got);
  return got;
};

describe('settingsViewOf', () => {
  const VALUES: Record<SettingKey, Json> = {
    opening: {
      all: true,
      google: true,
      meta: false,
      microsoft: false,
      tiktok: true,
      linkedin: false,
    },
    slots: { google: { active: 4, perWeek: 9 } },
    deposits: { on: true },
    heldTrades: ['locksmith'],
    tiktokTrades: { bakery: '290000000000000001' },
    ourAddress: {
      street: 'Main 1',
      city: 'Berlin',
      region: '',
      postalCode: '10115',
      country: 'DE',
    },
    centerCurrency: 'JPY',
    leaveAfterDays: 30,
    ourLegalName: 'Vanyre GmbH',
  };
  const KEYS = Object.keys(settingSchemas) as SettingKey[];

  it('every key unset: the closed default, nothing stored', () => {
    const got = settings({ spendingRefused: 'no_invoice_comparison' });
    expect(Object.keys(got.settings).sort()).toEqual([...KEYS].sort());
    for (const one of Object.values(got.settings)) {
      expect(one).toMatchObject({ state: 'unset', version: 0, setBy: null, setAt: null });
      expect(one.value).toEqual(one.default);
    }
    expect(got.settings.opening.value).toMatchObject({ all: false, tiktok: false });
    expect(got.settings.deposits.value.on).toBe(false);
    expect(got.spendingRefused?.codeText).toMatch(/invoices/);
    expect(got.tiktokTradeList).toBeNull();
    expect(got.trades).toHaveLength(trades().length);
  });

  it('every key set, with who set it and what it was by default', () => {
    const list = [{ id: '29', name: 'Food', parentId: null }];
    const stored = {
      ...Object.fromEntries(KEYS.map((key) => [key, setting(VALUES[key])])),
      tiktokTradeList: setting(list, { setBy: null }),
    };
    const got = settings({ stored });
    for (const key of KEYS) {
      const one = got.settings[key];
      expect(one).toMatchObject({ state: 'set', version: 3, setBy: { name: 'Ada' }, setAt: AT });
      if (key !== 'slots') expect(one.value).toEqual(VALUES[key]);
      expect(one.default).toEqual(settings().settings[key].value);
    }
    expect(got.settings.slots.value.google).toEqual({ active: 4, perWeek: 9 });
    expect(got.settings.slots.value.meta).toEqual(got.settings.slots.default.meta);
    expect(got.tiktokTradeList).toEqual(list);
  });

  it('what cannot be read holds the default and says so', () => {
    const got = settings({ stored: { deposits: setting({ on: 'yes' }), opening: setting([1]) } });
    expect(got.settings.deposits).toMatchObject({ value: { on: false }, state: 'unreadable' });
    expect(got.settings.opening).toMatchObject({ value: { all: false }, version: 3 });
  });

  it('the places left: the smaller of both limits, never below 0', () => {
    const slots = {
      google: { active: 4, perWeek: 9 },
      meta: { active: 1 },
      tiktok: { perWeek: 2 },
    };
    const left = Object.fromEntries(
      settings({ stored: { slots: setting(slots) } }).places.map((p) => [p.platform, p.left]),
    );
    expect(left).toEqual({ google: 1, meta: 0, microsoft: 17, tiktok: 0, linkedin: 23 });
  });

  it('deposits and slots want the right for money, the others do not', () => {
    const { settings: one } = settings({ mayMoney: false });
    const shut = KEYS.filter((key) => !one[key].mayAct);
    expect(shut.sort()).toEqual(['deposits', 'slots']);
    expect(one.slots).toMatchObject({ needs: 'advertising.money', whyNot: 'no_right' });
    const { settings: other } = settings({ mayManage: false });
    expect(KEYS.filter((key) => other[key].mayAct).sort()).toEqual(['deposits', 'slots']);
  });
});

describe('the texts', () => {
  it.each<[string, readonly string[]]>([
    ['platform', MANAGED_PLATFORMS],
    ['task_name', [...Object.keys(TASKS), 'alarm']],
    ['member', DETAIL_MEMBERS],
    ['source', ['tenant', 'staff', 'entity', 'stripe', 'knowledge']],
    ['account_state', ACCOUNT_STATES],
    ['reason', ACCOUNT_REASONS],
    ['pause', PAUSE_CAUSES],
    ['pause_ends', PAUSE_ENDS],
    ['protection', PROTECTIONS],
    ['who', ['staff', 'tenant']],
    ['made_how', ['api', 'hand']],
    ['task_state', ['open', 'done']],
    ['deposit_waits', ['unknown', 'no_transfer']],
    ['page_state', ['none', 'asked', 'granted']],
    ['page_proof', ['signed_in', 'staff']],
    ['answer', ['done', ...TASK_ANSWERS]],
    ['close_by_hand', ['spending', 'unread']],
    ['deposit_cause', DEPOSIT_CAUSES],
    ['deposit_state', DEPOSIT_STATES],
    ['deposit_failed', DEPOSIT_FAILURES],
    ['invoice_verdict', INVOICE_VERDICTS],
    ['invoice_why', INVOICE_WHY],
    ['error', ERROR_CLASSES],
    ['setting', Object.keys(settingSchemas)],
    ['setting_state', ['set', 'unset', 'unreadable']],
    ['refusal', REFUSALS],
  ])('every code of %s has one, and no two the same', (group, codes) => {
    const all = codes.map((code) => managedText(`${group}.${code}`));
    expect(new Set(all).size).toBe(codes.length);
    for (const text of all) expect(text).not.toMatch(/[_{}]|^\s*$/);
  });

  it('the lists of the contract are those of the server', () => {
    expect(ACCOUNT_REASONS).toEqual(REQUEST_REASONS);
    expect(ACCOUNT_STATES).toEqual(['none', ...REQUEST_STATES, 'closed']);
    expect(REQUIRED_MEMBERS).toHaveLength(9);
  });

  it('what is left is "at most", in the schema and in the text', () => {
    expect(managedText('money.left_at_most')).toMatch(/^At most/);
    for (const schema of [accountRowSchema, depositAccountSchema]) {
      expect(schema.shape.leftAtMostMinor.description).toMatch(/^At most/);
    }
  });

  it('no text says more than is known', () => {
    // Staff may still find a deposit that ended in silence; a closed account may still spend.
    expect(managedText('deposit_state.failed')).toBe('Not done');
    expect(managedText('account_state.closed')).toMatch(/still watched/);
  });

  it('a mismatch: compare, look for the fee, never to the customer', () => {
    const text = managedText('task.invoice_mismatch');
    expect(text).toMatch(/Compare the invoice with the line/);
    expect(text).toMatch(/country fee.*enter it/);
    expect(text).toMatch(/never book the difference to the customer/);
  });
});

describe('pauseOf', () => {
  it.each([
    ['funds', 'staff', 'funds', 'money_received'],
    ['unpaid', null, 'unpaid', 'tenant'],
    ['limit', 'next_month', 'limit', 'next_month'],
    ['staff', 'when I say so', 'staff', 'unknown'],
    ['Your account was disabled', null, 'unknown', 'unknown'],
    ['constructor', 'by_itself', 'unknown', 'by_itself'],
  ])('%s, %s', (cause, endsWhen, got, ends) => {
    const pause = pauseOf({ cause, since: AT, endsWhen });
    expect(pause).toMatchObject({ cause: got, since: AT, endsWhen: ends });
    expect([pause.causeText, pause.endsWhenText]).toEqual([
      managedText(`pause.${got}`),
      managedText(`pause_ends.${ends}`),
    ]);
  });
});
