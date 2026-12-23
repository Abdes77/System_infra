// The cases themselves (TADT2S01): they have the right form, say everything that was settled, and
// none of them asks for a raise in the wrong place or lets something of another tenant through.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  type AttackCase,
  attackCases,
  type ErrorCase,
  type ExpectedStep,
  errorCases,
  type OrderCase,
  orderCases,
  parseCases,
  tiktokCase,
} from './cases.ts';

const order = orderCases();
const attacks = attackCases();
const errors = errorCases();

interface Row {
  kinds: readonly string[];
  /** Only for changes with this word: the status, or the direction. */
  when?: string;
  key: RegExp;
  operation: string;
  after: ExpectedStep['after'];
  raises: boolean;
  objects: readonly string[];
}
const looks = { operation: 'getObject', after: 'repeat', raises: false } as const;
const creates = ['create_campaign', 'create_ad_group'];
/** The table of contract section 6, row by row. */
const ROWS: readonly Row[] = [
  ...[/^find_place:\d+$/, /^find_target:\d+$/].flatMap((key) =>
    creates.map(
      (kind): Row => ({ ...looks, kinds: [kind], key, operation: 'findTargets', objects: [] }),
    ),
  ),
  {
    kinds: ['create_campaign'],
    key: /^create$/,
    operation: 'createCampaign',
    after: 'marker',
    raises: false,
    objects: [],
  },
  {
    kinds: ['create_ad_group'],
    key: /^create$/,
    operation: 'createAdGroup',
    after: 'marker',
    raises: false,
    objects: ['campaign'],
  },
  ...(
    [
      [/^upload_video:\d+_t[123]$/, 'uploadVideo', 'repeat', []],
      [/^upload_image:\d+_t[123]$/, 'uploadImage', 'repeat', []],
      [/^video_state:\d+$/, 'videoState', 'repeat', ['video']],
      [/^words$/, 'tiktokAds.recommendCallToAction', 'repeat', []],
      [/^portfolio$/, 'tiktokAds.createCallToAction', 'repeat', []],
      [
        /^ad$/,
        'tiktokAds.createAdWithCallToAction',
        'marker',
        ['ad_group', 'video', 'image', 'identity', 'portfolio', 'lead_form'],
      ],
    ] as const
  ).map(
    ([key, operation, after, objects]): Row => ({
      kinds: ['create_ad'],
      key,
      operation,
      after,
      raises: false,
      objects,
    }),
  ),
  {
    ...looks,
    kinds: ['set_status'],
    when: 'active',
    key: /^check_campaign$/,
    objects: ['campaign'],
  },
  {
    ...looks,
    kinds: ['set_status'],
    when: 'active',
    key: /^check_ad_group:[0-9a-f-]{36}$/,
    objects: ['ad_group'],
  },
  ...(
    [
      ['active', 'value', true],
      ['paused', 'repeat', false],
      ['removed', 'repeat', false],
    ] as const
  ).map(
    ([when, after, raises]): Row => ({
      kinds: ['set_status'],
      when,
      key: /^status$/,
      operation: 'setStatus',
      after,
      raises,
      objects: ['campaign'],
    }),
  ),
  ...['up', 'down'].flatMap((when): Row[] => [
    {
      ...looks,
      kinds: ['set_budget'],
      when,
      key: /^check_budget$/,
      operation: 'tiktokAds.readFixedBudget',
      objects: ['campaign'],
    },
    {
      kinds: ['set_budget'],
      when,
      key: /^budget$/,
      operation: 'setBudget',
      after: 'value',
      raises: when === 'up',
      objects: ['campaign'],
    },
    {
      kinds: ['set_end_day'],
      when,
      key: /^end_day:[0-9a-f-]{36}$/,
      operation: 'setEndDay',
      after: 'value',
      raises: when === 'up',
      objects: ['ad_group'],
    },
  ]),
  {
    kinds: ['set_bid'],
    key: /^bid$/,
    operation: 'setBid',
    after: 'repeat',
    raises: false,
    objects: ['ad_group'],
  },
];
const NOT_SUPPORTED = [
  'set_account_cap',
  'create_keywords',
  'add_negative_keywords',
  'create_lead_form',
];

/** The status of a switch, the direction of a budget or an end day. */
function wordOf({ change }: OrderCase): string | undefined {
  if (change.kind === 'set_status') return String(change.status);
  if (change.kind === 'set_budget') {
    return Number(change.toMinor) > Number(change.fromMinor) ? 'up' : 'down';
  }
  if (change.kind === 'set_end_day') {
    return String(change.toDay) > String(change.fromDay) ? 'up' : 'down';
  }
  return undefined;
}

const rowOf = (one: OrderCase, step: ExpectedStep): Row | undefined =>
  ROWS.find(
    (row) =>
      row.kinds.includes(one.change.kind) &&
      row.key.test(step.key) &&
      (row.when === undefined || row.when === wordOf(one)),
  );
const keysOf = (one: OrderCase): string[] => one.expect.map(({ key }) => key);
const named = <T extends { id: string; title: string }>(cases: readonly T[]) =>
  cases.map((one): [string, T] => [`${one.id} ${one.title}`, one]);

describe('the order of requests', () => {
  test('every row of the table has a case, and every step of every case is a row of it', () => {
    const used = new Set<Row>();
    for (const one of order) {
      for (const step of one.expect) {
        const row = rowOf(one, step);
        expect(row, `${one.id}, ${step.key}`).toBeDefined();
        if (row === undefined) continue;
        used.add(row);
        const { operation, after, raises, objects } = step;
        expect({ id: one.id, operation, after, raises }).toEqual({
          id: one.id,
          operation: row.operation,
          after: row.after,
          raises: row.raises,
        });
        for (const kind of objects) expect(row.objects, `${one.id}, ${step.key}`).toContain(kind);
        if (row.objects.length === 1) expect(objects, `${one.id}, ${step.key}`).toHaveLength(1);
      }
    }
    const unused = ROWS.filter((row) => !used.has(row));
    expect(unused.map(({ kinds, when, key }) => `${kinds} ${when} ${key}`)).toEqual([]);
    for (const kind of NOT_SUPPORTED) {
      const found = order.filter(({ change }) => change.kind === kind);
      expect(found.length, kind).toBeGreaterThan(0);
      for (const { expect: steps, end, code } of found) {
        expect({ steps, end, code }).toEqual({ steps: [], end: 'failed', code: 'not_supported' });
      }
    }
  });

  test.each(named(order))('%s: a raise is last and stands only where it may', (_, one) => {
    const { kind } = one.change;
    const at = one.expect.findIndex(({ raises }) => raises);
    if (at < 0) return;
    expect(['set_status', 'set_budget', 'set_end_day']).toContain(kind);
    if (kind === 'set_end_day') expect(one.expect.every(({ raises }) => raises)).toBe(true);
    else expect(at).toBe(one.expect.length - 1);
  });

  test('a start stands behind the look at the campaign and at every ad group not removed', () => {
    const starts = order.filter((one) => wordOf(one) === 'active');
    expect(starts.length).toBeGreaterThan(10);
    for (const one of starts) {
      const groups = one.given.adGroupRows as readonly { id: string; status: string }[];
      const checks = [
        'check_campaign',
        ...groups.filter((g) => g.status !== 'removed').map((g) => `check_ad_group:${g.id}`),
      ];
      const all = [...checks, 'status'];
      const keys = keysOf(one);
      expect(keys, one.id).toEqual(all.slice(0, keys.length));
      if (!keys.includes('status')) {
        // A look that answered "no" pauses; one that was lost does neither (contract 5.18).
        const last = one.answers[keys.at(-1) ?? ''];
        const { end, code, pausesCampaign } = one;
        expect({ id: one.id, end, code, pausesCampaign }).toEqual(
          last === 'lost'
            ? { id: one.id, end: 'in_flight', code: null, pausesCampaign: false }
            : { id: one.id, end: 'failed', code: 'not_confirmed', pausesCampaign: true },
        );
      }
    }
  });

  test('a stop and a removal have nothing in front of them', () => {
    const stops = order.filter((one) => ['paused', 'removed'].includes(wordOf(one) ?? ''));
    expect(stops.length).toBeGreaterThan(2);
    for (const one of stops) expect(keysOf(one), one.id).toEqual(['status']);
  });

  test('a budget leaves only after a look that gave an amount', () => {
    const budgets = order.filter(({ change }) => change.kind === 'set_budget');
    for (const one of budgets) {
      const [look] = [one.answers.check_budget].flat();
      const isFixed = typeof look === 'object' && look.ok && look.keep !== null;
      expect(keysOf(one), one.id).toEqual(isFixed ? ['check_budget', 'budget'] : ['check_budget']);
      if (typeof look === 'object' && !isFixed) expect(one.code).toBe('budget_raises_itself');
    }
  });

  test('the ad costs 2, names every id once, and only guessed keys are provisional', () => {
    const steps = order.flatMap((one) => one.expect.map((step) => ({ one, step })));
    for (const { one, step } of steps) {
      expect(step.operation).not.toBe('createAd');
      expect(step.cost, `${one.id}, ${step.key}`).toBe(step.key === 'ad' ? 2 : undefined);
      expect(new Set(step.ids).size).toBe(step.ids?.length ?? 0);
      expect(step.provisional, `${one.id}, ${step.key}`).toBe(
        creates.includes(one.change.kind) ? true : undefined,
      );
    }
  });
});

/** Every id of T2 that the cases use ends so; T1's own end with 11 to 19. */
const OF_T2 = /(?<!\d)\d{17}2\d(?!\d)|video002\d|abcd002\d/;

describe('the attacks', () => {
  test('nothing leaves and nothing is stored, but in a control', () => {
    for (const { id, control, expect: wanted } of attacks) {
      if (control !== true) expect({ id, ...wanted }).toMatchObject({ id, sent: 0, stored: false });
    }
  });

  test('no control has anything of T2 or a stranger in its request', () => {
    for (const one of attacks.filter(({ control }) => control === true)) {
      expect(JSON.stringify([one.request ?? null, one.objects ?? null]), one.id).not.toMatch(OF_T2);
      const bc = one.request?.body?.match(/"identity_authorized_bc_id":"(\d+)"/g) ?? [];
      for (const text of bc) expect(text).toContain(String(one.row.parentExternalId));
    }
  });

  test('every case of the door has a finished request, for managed and for connected rows', () => {
    const door = attacks.filter(({ step }) => step === 'TADT2S06');
    for (const { id, request, title } of door) {
      expect(request, id).toBeDefined();
      expect(title).toMatch(/^(managed|connected): /);
    }
    const titles = (origin: AttackCase['origin']) =>
      door
        .filter((one) => one.origin === origin && !/list|beside it|version/.test(one.title))
        .map(({ title }) => title.replace(/^\w+: /, ''));
    expect(titles('managed')).toEqual(titles('connected'));
  });

  test('our Business Center is asked for TikTok accounts at no tenant door', () => {
    const lists = attacks.filter(({ request }) => request?.url.includes('/identity/get/'));
    expect(lists.length).toBe(12);
    for (const { id, origin, request, control } of lists) {
      const isOurs = request?.url.includes('7100000000000000001') === true;
      expect(control === true, id).toBe(origin === 'connected' && !isOurs);
    }
  });
});

test('every request about an account has a case where it is that of T2', () => {
  const swapped = new Set(
    attacks
      .filter(({ given }) => given?.swaps !== undefined || given?.swap !== undefined)
      .map(({ operation }) => operation),
  );
  // Read as text, as the table of codes below. `listAccounts` names no account.
  const url = new URL('../../../../../ads-wire-tiktok/src/index.ts', import.meta.url);
  const block = /\n {2}operations: \{\n(.*?)\n {2}\},/s.exec(readFileSync(url, 'utf8'))?.[1] ?? '';
  const wire = [...block.matchAll(/^ {4}(\w+)/gm)].map((m) => m[1]);
  expect(wire.length).toBeGreaterThan(20);
  const manager = ['manager.readBalance', 'manager.moveBalance'];
  const extras = ['listTransfers', 'transferRoom', 'closeAccount'].map((x) => `managedExtras.${x}`);
  const ours = [
    'recommendCallToAction',
    'createCallToAction',
    'createAdWithCallToAction',
    'readFixedBudget',
  ].map((x) => `tiktokAds.${x}`);
  const all = [...wire.filter((x) => x !== 'listAccounts'), ...manager, ...extras, ...ours];
  expect(all.filter((x) => !swapped.has(x))).toEqual([]);
});

describe('the errors', () => {
  test('each class the wire can give has a case, and each code has the class the wire gives it', () => {
    // The table is read as text: this step imports nothing of the wire but its types.
    const url = new URL('../../../../../ads-wire-tiktok/src/errors.ts', import.meta.url);
    const table = readFileSync(url, 'utf8');
    const classes = new Map(
      [...table.matchAll(/^ {2}(\d{5}): '(\w+)',$/gm)].map((m) => [m[1], m[2]]),
    );
    expect(classes.size).toBeGreaterThan(60);
    const own = errors.filter(({ step }) => step === 'TADT2S15');
    for (const cls of new Set(classes.values())) {
      expect(own.map((one) => one.class)).toContain(cls);
    }
    for (const { id, answer, class: cls } of errors) {
      if (classes.has(answer)) expect({ id, cls }).toEqual({ id, cls: classes.get(answer) });
    }
  });

  test('unknown money holds every raise of the tenant, and is never 0', () => {
    const money = errors.filter(({ step }) => /^TADT2S11[ab]$/.test(step));
    const unknown = money.filter((one) => one.expect.dailyMinor === null);
    expect(unknown.length).toBeGreaterThan(15);
    for (const { id, expect: wanted } of unknown) {
      expect({ id, holds: wanted.holds }).toEqual({ id, holds: 'all_raises' });
      expect(wanted.change, id).not.toBe('failed');
    }
  });

  test('40118 on one of the seven changes waits for staff and is no lost sign-in', () => {
    const seven = [
      'createCampaign',
      'createAdGroup',
      'tiktokAds.createAdWithCallToAction',
      'setStatus',
      'setBudget',
      'setEndDay',
      'setBid',
    ];
    const found = errors.filter(({ step, answer }) => step === 'TADT2S10' && answer === '40118');
    for (const at of seven) {
      const [one] = found.filter((x) => x.at === at) as ErrorCase[];
      // The verdict `wait` gives the reason `account` (Q41.1519); the approval is the need behind it.
      expect(one?.expect, at).toMatchObject({
        change: 'waiting',
        code: 'account',
        account: 'active',
        holds: 'account_raises',
        task: 'smart_plus',
      });
    }
  });
});

test('every id stands once, and every step that runs cases has one', () => {
  const all = [...order, ...attacks, ...errors];
  expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
  const steps = ['06', '07', '09', '10', '11a', '11b', '12', '13', '14', '15', '16'];
  expect([...new Set(all.map(({ step }) => step))].sort()).toEqual(steps.map((s) => `TADT2S${s}`));
  expect([order.length >= 34, attacks.length >= 44, errors.length >= 48]).toEqual([
    true,
    true,
    true,
  ]);
});

test('a case is found by its id, and an unknown id throws', () => {
  expect(tiktokCase('order-01').change.kind).toBe('create_campaign');
  expect(tiktokCase('attack-01').row.externalId).toHaveLength(19);
  expect(tiktokCase('error-01').answer).toBe('40105');
  for (const id of ['order-99', 'attack-0', 'error-1', 'order', '']) {
    expect(() => tiktokCase(id)).toThrow(`"${id}"`);
  }
});

describe('a broken file is refused, with its name and the id', () => {
  const step = { key: 'status', operation: 'setStatus', after: 'value', raises: true, objects: [] };
  const good = {
    id: 'order-01',
    title: 'a start',
    requirement: 'Q41.1574',
    step: 'TADT2S09',
    change: { kind: 'set_status', status: 'active' },
    given: {},
    answers: { status: { ok: true, keep: null } },
    expect: [step],
    end: 'applied',
    code: null,
    pausesCampaign: false,
  };
  const parse = (...cases: unknown[]) =>
    parseCases(
      'order',
      'order/planted.json',
      JSON.stringify({ requirement: 'Q41.1574', note: 'n', cases }),
    );
  const { step: _, ...withoutStep } = good;
  const late = { ...step, key: 'check', raises: false };

  test('the right one is read', () => {
    expect(parse(good)).toEqual([good]);
  });

  test.each([
    ['a missing step', [withoutStep], /order-01: "step" is missing/],
    ['an unknown answer', [{ ...good, answers: { status: 'maybe' } }], /order-01.*unknown answer/],
    [
      'a raising step in the middle',
      [{ ...good, answers: { ...good.answers, check: 'lost' }, expect: [step, late] }],
      /order-01.*raises and is not the last step/,
    ],
    ['an id twice', [good, good], /order-01: the id stands twice/],
    [
      'a key of the wrong form',
      [{ ...good, answers: { Status: 'lost' }, expect: [{ ...step, key: 'Status' }] }],
      /order-01.*"key" has the wrong form/,
    ],
    ['an answer to no step', [{ ...good, answers: { ...good.answers, budget: 'lost' } }], /budget/],
    ['a member nobody knows', [{ ...good, ends: 'applied' }], /"ends" is not known/],
    ['a failure without its code', [{ ...good, end: 'failed' }], /a code stands beside/],
  ])('%s', (_name, cases, message) => {
    expect(() => parse(...cases)).toThrow(message);
    expect(() => parse(...cases)).toThrow('order/planted.json');
  });

  test('an attack that lets something out, and an error of an unknown class', () => {
    const file = (cases: unknown[]) =>
      JSON.stringify({ requirement: 'Q41.1509', note: 'n', cases });
    const attack = attacks.find(({ control }) => control !== true) as AttackCase;
    for (const wrong of [{ sent: 1 }, { stored: true }, { answer: 'ok' }]) {
      const planted = { ...attack, expect: { ...attack.expect, ...wrong } };
      expect(() => parseCases('attacks', 'attacks/planted.json', file([planted]))).toThrow(
        /attacks\/planted\.json, attack-\d+: an attack is refused/,
      );
    }
    const error = { ...errors[0], class: 'strange' };
    expect(() => parseCases('errors', 'errors/planted.json', file([error]))).toThrow(
      /errors\/planted\.json, error-01: "class" has the wrong form/,
    );
  });
});
