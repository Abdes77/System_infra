// The tests of `checkTest`: every rule with a case that breaks only it and one that just holds, and
// 1,000 generated broken inputs. `check.test.ts` (happy-dom) and `check.node.test.ts` (node) call it.
import { beforeEach, describe, expect, it } from 'vitest';
import { seeded } from '../../ads-signals/test/random.ts';
import { checkTest, type Goal, type TestInput } from '../src/index.ts';

const goal = (over: Partial<Record<keyof Goal, unknown>> = {}) => ({
  key: 'signup_14d',
  measure: 'share',
  better: 'more',
  role: 'winner',
  afterHours: 336,
  baseline: 0.05,
  capMinor: null,
  uncutCapMinor: null,
  uncutBaseline: null,
  currency: null,
  tolerance: 0.1,
  ...over,
});

const money = (over: Partial<Record<keyof Goal, unknown>> = {}) =>
  goal({
    measure: 'amount',
    capMinor: 5000,
    uncutCapMinor: 5000,
    uncutBaseline: 120.5,
    currency: 'EUR',
    ...over,
  });

const version = (ref: unknown, content: unknown = { title: 'x' }) => ({ ref, content });
const versions = (count: number) => Array.from({ length: count }, (_, i) => version(`v${i}`));

const valid = () => ({
  kind: 'page',
  subject: 'landing',
  name: 'Headline',
  versions: versions(2),
  shares: { a: 5000, b: 5000 } as Record<string, unknown>,
  goals: [goal()],
  minDays: 7,
  maxDays: 30,
});

type Over = Record<string, unknown>;
const check = (over: Over = {}) => checkTest({ ...valid(), ...over });
const one = (path: string, code: string) => [{ path, code }];

/** JSON content of exactly `bytes` bytes: a string has two quotes. */
const sized = (bytes: number) => 'x'.repeat(bytes - 2);
const withContent = (content: unknown) => ({
  versions: [{ ref: 'v0', content }, version('v1')],
});

const thrower = (name: string, of: object = {}) =>
  Object.defineProperty(of, name, {
    enumerable: true,
    get() {
      throw new Error('no');
    },
  });

const cycle = () => {
  const list: unknown[] = [];
  list.push({ again: list });
  return list;
};

/** A list that says a length of its own. */
const listOfLength = (length: number) =>
  new Proxy([1, 2], {
    get: (of, name) => (name === 'length' ? length : (Reflect.get(of, name) as unknown)),
  });

const nested = (depth: number) => {
  let value: unknown = 1;
  for (let i = 0; i < depth; i += 1) value = [value];
  return value;
};

/** Each row: a change that just holds, one that breaks only this rule, and what is said. */
const RULES: [string, Over[], [Over, string, string][]][] = [
  [
    'kind',
    [{ kind: 'k' }, { kind: '🙂'.repeat(80) }],
    [
      [{ kind: '' }, 'kind', 'length'],
      [{ kind: 'k'.repeat(81) }, 'kind', 'length'],
      [{ kind: 5 }, 'kind', 'type'],
      [{ kind: undefined }, 'kind', 'required'],
    ],
  ],
  [
    'subject',
    [{ subject: 's'.repeat(200) }],
    [
      [{ subject: '' }, 'subject', 'length'],
      [{ subject: 's'.repeat(201) }, 'subject', 'length'],
    ],
  ],
  [
    'name',
    [{ name: 'n'.repeat(200) }],
    [
      [{ name: '' }, 'name', 'length'],
      [{ name: 'n'.repeat(201) }, 'name', 'length'],
      [{ name: null }, 'name', 'type'],
    ],
  ],
  [
    'key',
    [{ key: 'k'.repeat(120) }, { key: '' }, { key: undefined }],
    [
      [{ key: 'k'.repeat(121) }, 'key', 'length'],
      [{ key: null }, 'key', 'type'],
    ],
  ],
  [
    '2 to 4 versions',
    [
      { versions: versions(2) },
      { versions: versions(4), shares: { a: 2500, b: 2500, c: 2500, d: 2500 } },
    ],
    [
      [{ versions: versions(1), shares: { a: 10_000 } }, 'versions', 'count'],
      [{ versions: versions(5), shares: { a: 10_000 } }, 'versions', 'count'],
      [{ versions: 'two' }, 'versions', 'type'],
      [{ versions: [version('v0'), null] }, 'versions[1]', 'type'],
    ],
  ],
  [
    'ref',
    [{ versions: [version('r'.repeat(200)), version('r')] }],
    [
      [{ versions: [version(''), version('b')] }, 'versions[0].ref', 'length'],
      [{ versions: [version('a'), version('r'.repeat(201))] }, 'versions[1].ref', 'length'],
      [{ versions: [version('a'), version(1)] }, 'versions[1].ref', 'type'],
      [{ versions: [version('a'), version('a')] }, 'versions[1].ref', 'duplicate'],
    ],
  ],
  [
    'content is JSON',
    [
      withContent(null),
      withContent([true, false, -0, 1e300, 'x', { a: {} }]),
      withContent(Object.create(null)),
      withContent(nested(8000)),
      withContent(
        (() => {
          const same = { a: 1 };
          return [same, same];
        })(),
      ),
    ],
    [
      [withContent(undefined), 'versions[0].content', 'required'],
      [withContent({ a: undefined }), 'versions[0].content', 'json'],
      [withContent([Number.NaN]), 'versions[0].content', 'json'],
      [withContent(Number.POSITIVE_INFINITY), 'versions[0].content', 'json'],
      [withContent({ f: () => 1 }), 'versions[0].content', 'json'],
      [withContent(1n), 'versions[0].content', 'json'],
      [withContent(new Date(0)), 'versions[0].content', 'json'],
      [withContent(new Array(2)), 'versions[0].content', 'json'],
      [
        withContent(Object.defineProperty({}, 'toJSON', { value: () => 'x'.repeat(20_000) })),
        'versions[0].content',
        'json',
      ],
      [withContent(cycle()), 'versions[0].content', 'cycle'],
      [withContent(thrower('a')), 'versions[0].content', 'unreadable'],
      [withContent(listOfLength(-1)), 'versions[0].content', 'unreadable'],
      [
        withContent([sized(16_000), sized(16_000), listOfLength(Number.NaN)]),
        'versions[0].content',
        'unreadable',
      ],
    ],
  ],
  [
    'content of at most 16,384 bytes',
    [
      withContent(sized(16_384)),
      withContent('é'.repeat(8191)),
      withContent({ k: sized(16_384 - 6) }),
      withContent([sized(16_384 - 4), 1]),
    ],
    [
      [withContent(sized(16_385)), 'versions[0].content', 'size'],
      [withContent(`${'é'.repeat(8191)}x`), 'versions[0].content', 'size'],
      [withContent({ k: sized(16_385 - 6) }), 'versions[0].content', 'size'],
      [withContent([sized(16_385 - 4), 1]), 'versions[0].content', 'size'],
      [withContent(new Array(1_000_000_000)), 'versions[0].content', 'size'],
      [withContent(nested(9000)), 'versions[0].content', 'size'],
    ],
  ],
  [
    'a share for every version and no other',
    [{ shares: { a: 10_000, b: 0 } }],
    [
      [{ shares: { a: 10_000 } }, 'shares.b', 'required'],
      [{ shares: { a: 5000, b: 5000, c: 0 } }, 'shares.c', 'unknown'],
      [{ shares: { a: 5000, b: 5000, e: 0 } }, 'shares.e', 'unknown'],
      [{ shares: [5000, 5000] }, 'shares', 'type'],
    ],
  ],
  [
    'shares are whole parts of 10,000',
    [{ shares: { a: 9999, b: 1 } }],
    [
      [{ shares: { a: 5000.5, b: 4999 }, state: 'watching' }, 'shares.a', 'whole'],
      [{ shares: { a: 10_000, b: -0 } }, 'shares.b', 'number'],
      [{ shares: { a: 10_000, b: '0' } }, 'shares.b', 'type'],
      [{ shares: { a: '1e4', b: 0 } }, 'shares.a', 'type'],
      [{ shares: { a: 10_000, b: Number.NaN } }, 'shares.b', 'number'],
    ],
  ],
  [
    'shares together 10,000',
    [{ shares: { a: 5001, b: 4999 } }],
    [
      [{ shares: { a: 5000, b: 4999 } }, 'shares', 'sum'],
      [{ shares: { a: 5001, b: 5000 } }, 'shares', 'sum'],
    ],
  ],
  [
    'a has at least 1,000',
    [
      { shares: { a: 1000, b: 9000 }, state: 'watching' },
      { shares: { a: 1000, b: 9000 }, watchedBy: 'kind' },
    ],
    [
      [{ shares: { a: 999, b: 9001 }, state: 'watching' }, 'shares.a', 'min'],
      [{ shares: { a: 999, b: 9001 }, watchedBy: 'kind' }, 'shares.a', 'min'],
    ],
  ],
  [
    'no challenger above a while the engine watches a running test',
    [
      { shares: { a: 5000, b: 5000 }, state: 'running' },
      { shares: { a: 4000, b: 6000 }, state: 'watching' },
      { shares: { a: 4000, b: 6000 }, watchedBy: 'kind' },
    ],
    [
      [{ shares: { a: 4999, b: 5001 } }, 'shares.b', 'above_a'],
      [
        { shares: { a: 4999, b: 5001 }, state: 'running', watchedBy: 'engine' },
        'shares.b',
        'above_a',
      ],
    ],
  ],
  [
    'delivery, watchedBy and state',
    [{ delivery: 'outside' }, { watchedBy: 'kind' }, { state: 'draft' }],
    [
      [{ delivery: 'mail' }, 'delivery', 'unknown'],
      [{ watchedBy: null }, 'watchedBy', 'type'],
      [{ state: 'open' }, 'state', 'unknown'],
    ],
  ],
  [
    '1 to 4 goals with different keys and one winner',
    [
      {
        goals: [
          goal(),
          goal({ key: 'b', role: 'guard' }),
          goal({ key: 'c', role: 'shown' }),
          goal({ key: 'd', role: 'shown' }),
        ],
      },
    ],
    [
      [{ goals: [] }, 'goals', 'count'],
      [
        { goals: [goal(), ...['b', 'c', 'd', 'e'].map((key) => goal({ key, role: 'shown' }))] },
        'goals',
        'count',
      ],
      [{ goals: [goal(), goal({ role: 'guard' })] }, 'goals[1].key', 'duplicate'],
      [{ goals: [goal({ role: 'guard' })] }, 'goals', 'winner'],
      [{ goals: [goal(), goal({ key: 'b' })] }, 'goals', 'winner'],
      [{ goals: [goal({ key: '' })] }, 'goals[0].key', 'length'],
      [{ goals: [goal(), 7] }, 'goals[1]', 'type'],
    ],
  ],
  [
    'the words of a goal',
    [{ goals: [goal({ better: 'less' })] }],
    [
      [{ goals: [goal({ measure: 'count' })] }, 'goals[0].measure', 'unknown'],
      [{ goals: [goal({ better: 'most' })] }, 'goals[0].better', 'unknown'],
      [{ goals: [goal(), goal({ key: 'b', role: 'loser' })] }, 'goals[1].role', 'unknown'],
    ],
  ],
  [
    'rate only outside with two versions',
    [{ delivery: 'outside', goals: [goal({ measure: 'rate' })] }],
    [
      [{ goals: [goal({ measure: 'rate' })] }, 'goals[0].measure', 'delivery'],
      [
        {
          delivery: 'outside',
          goals: [goal({ measure: 'rate' })],
          versions: versions(3),
          shares: { a: 4000, b: 3000, c: 3000 },
        },
        'goals[0].measure',
        'versions',
      ],
    ],
  ],
  [
    'amount with currency and caps',
    [{ goals: [money()] }, { goals: [money({ uncutCapMinor: 5001 })] }],
    [
      [{ goals: [money({ currency: null })] }, 'goals[0].currency', 'required'],
      [{ goals: [money({ currency: 'eur' })] }, 'goals[0].currency', 'currency'],
      [{ goals: [money({ currency: 'EURO' })] }, 'goals[0].currency', 'currency'],
      [{ goals: [money({ capMinor: null })] }, 'goals[0].capMinor', 'required'],
      [{ goals: [money({ uncutCapMinor: null })] }, 'goals[0].uncutCapMinor', 'required'],
      [{ goals: [money({ uncutBaseline: null })] }, 'goals[0].uncutBaseline', 'required'],
      [{ goals: [money({ uncutCapMinor: 4999 })] }, 'goals[0].uncutCapMinor', 'below_cap'],
      [
        { goals: [goal(), money({ role: 'shown', key: 'm', capMinor: '5000' })] },
        'goals[1].capMinor',
        'type',
      ],
    ],
  ],
  [
    'numbers of a goal',
    [
      { goals: [goal({ afterHours: 0, tolerance: 0, baseline: -1.5 })] },
      { goals: [goal({ tolerance: 1 })] },
    ],
    [
      [{ goals: [goal({ afterHours: -1 })] }, 'goals[0].afterHours', 'range'],
      [{ goals: [goal({ tolerance: -0.1 })] }, 'goals[0].tolerance', 'range'],
      [{ goals: [goal({ tolerance: 1.1 })] }, 'goals[0].tolerance', 'range'],
      [{ goals: [goal({ baseline: Number.NaN })] }, 'goals[0].baseline', 'number'],
      [{ goals: [goal({ capMinor: Number.POSITIVE_INFINITY })] }, 'goals[0].capMinor', 'number'],
      [{ goals: [goal({ uncutCapMinor: undefined })] }, 'goals[0].uncutCapMinor', 'required'],
      [{ goals: [goal({ currency: 5 })] }, 'goals[0].currency', 'type'],
    ],
  ],
  [
    'minDays',
    [{ minDays: 1 }, { minDays: 90, maxDays: 90 }],
    [
      [{ minDays: 0 }, 'minDays', 'range'],
      [{ minDays: 91, maxDays: 100 }, 'minDays', 'range'],
      [{ minDays: 7.5 }, 'minDays', 'whole'],
      [{ minDays: '7' }, 'minDays', 'type'],
    ],
  ],
  [
    'maxDays',
    [{ maxDays: 7 }, { maxDays: 365 }],
    [
      [{ maxDays: 6 }, 'maxDays', 'range'],
      [{ maxDays: 366 }, 'maxDays', 'range'],
      [{ maxDays: 30.5 }, 'maxDays', 'whole'],
    ],
  ],
];

/** Anything at all, hostile values among it. */
function junk(random: ReturnType<typeof seeded>): unknown {
  const revoked = Proxy.revocable([], {});
  revoked.revoke();
  const trap = () => {
    throw new Error('no');
  };
  return random.pick<() => unknown>([
    () => undefined,
    () => null,
    () => true,
    () => -0,
    () => Number.NaN,
    () => -1e308,
    () => 2 ** 53,
    () => '',
    () => '1e4',
    () => 'x'.repeat(random.below(40_000)),
    () => Symbol('s'),
    () => 10n,
    () => trap,
    () => [],
    () => new Array(random.pick([3, 1e9])),
    () => [null, undefined, {}],
    () => ({}),
    () => ({ a: 1, z: 2 }),
    cycle,
    () => thrower('ref'),
    () => thrower('length', {}),
    () => revoked.proxy,
    () => new Proxy({}, { get: trap, ownKeys: trap, getPrototypeOf: trap }),
    () => new Proxy([1, 2], { get: trap }),
    () => new Proxy([1, 2], { get: () => -1 }),
  ])();
}

/** An object with members to replace; not the hostile ones, whose traps would stop the generator. */
function hasMembers(value: unknown): boolean {
  try {
    if (typeof value !== 'object' || value === null) return false;
    return Object.getPrototypeOf(value) !== null && Object.keys(value).length > 0;
  } catch {
    return false;
  }
}

/** A valid input with one to three values, at any depth, replaced by junk or made to throw. */
function brokenInput(random: ReturnType<typeof seeded>): unknown {
  if (random.chance(3)) return junk(random);
  const input = { ...valid(), key: 'k', delivery: 'drawn', watchedBy: 'engine', state: 'running' };
  input.goals = [money()];
  for (let n = random.between(1, 3); n > 0; n -= 1) {
    let at = input as unknown as Record<string, unknown>;
    for (;;) {
      const name = random.pick(Object.keys(at));
      const below = Object.getOwnPropertyDescriptor(at, name)?.value as unknown;
      if (hasMembers(below) && random.chance(60)) {
        at = below as Record<string, unknown>;
        continue;
      }
      if (Object.getOwnPropertyDescriptor(at, name)?.configurable) {
        if (random.chance(10)) thrower(name, at);
        else Object.defineProperty(at, name, { value: junk(random), enumerable: true });
      }
      break;
    }
  }
  return input;
}

export function registerCheckTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('checkTest', () => {
    it('accepts a valid test', () => {
      const input: TestInput = {
        ...valid(),
        versions: [
          { ref: 'v0', content: null },
          { ref: 'v1', content: { a: [1] } },
        ],
        shares: { a: 5000, b: 5000 },
        goals: [goal() as Goal],
      };
      expect(checkTest(input)).toEqual([]);
    });

    describe.each(RULES)('%s', (_, holds, breaks) => {
      it('holds', () => {
        for (const over of holds) expect(check(over)).toEqual([]);
      });

      it('breaks', () => {
        for (const [over, path, code] of breaks) {
          expect(check(over), `${path} ${code} ${breaks.findIndex((b) => b[0] === over)}`).toEqual(
            one(path, code),
          );
        }
      });
    });

    it('says all problems at once', () => {
      const found = check({ kind: '', shares: { a: 500, b: 100 }, minDays: 0 });
      expect(found.map((p) => p.path)).toEqual(['kind', 'shares.a', 'shares', 'minDays']);
    });

    it.each([null, undefined, 5, 'x', [], () => 1])('says one problem for %s', (input) => {
      expect(checkTest(input)).toHaveLength(1);
      expect(checkTest(input)[0]?.path).toBe('');
    });

    it('takes no share from the prototype', () => {
      expect(check({ shares: Object.create({ a: 5000, b: 5000 }) })).toEqual([
        { path: 'shares.a', code: 'required' },
        { path: 'shares.b', code: 'required' },
      ]);
    });

    it('says which property throws', () => {
      expect(checkTest(thrower('kind', { ...valid(), kind: undefined }))).toEqual(
        one('kind', 'unreadable'),
      );
    });

    it('answers texts too long to be split into characters', () => {
      const huge = 'x'.repeat(2 ** 28);
      expect(check({ goals: [goal({ key: huge })] })).toEqual([]);
      expect(check({ name: huge })).toEqual(one('name', 'length'));
    });

    it('answers 1,000 broken inputs without a throw', () => {
      const random = seeded(4302);
      let answered = 0;
      let refused = 0;
      for (let i = 0; i < 1000; i += 1) {
        const found = checkTest(brokenInput(random));
        for (const problem of found) {
          expect(problem.code).toMatch(/^[a-z_]+$/);
          expect(typeof problem.path).toBe('string');
        }
        answered += 1;
        if (found.length > 0) refused += 1;
      }
      expect(answered).toBe(1000);
      expect(refused).toBeGreaterThan(900);
    });
  });
}
