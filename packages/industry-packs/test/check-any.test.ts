import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { plainCopy } from '../src/check/plain.ts';
import { checkPack, PACK_LIMITS, type PackIssue } from '../src/index.ts';
import { sampleModules, samplePack } from '../src/testing.ts';

const fail = (): never => {
  throw new Error('no');
};
const HANDLER: ProxyHandler<object> = {
  getPrototypeOf: fail,
  ownKeys: fail,
  getOwnPropertyDescriptor: fail,
  get: fail,
  has: fail,
};
const throwing = (target: object = {}) => new Proxy(target, HANDLER);
const revoked = (target: object = {}) => {
  const { proxy, revoke } = Proxy.revocable(target, {});
  revoke();
  return proxy;
};
const cycle = () => {
  const value: Record<string, unknown> = { a: [] };
  (value.a as unknown[]).push(value);
  return value;
};
/** Objects inside each other: the outermost is level 1, a text stands in the last. */
const nested = (levels: number): unknown => {
  let value: unknown = 'x';
  for (let i = 0; i < levels; i += 1) value = { a: value };
  return value;
};
const plain = (path: string): PackIssue => ({ path, code: 'not_plain_data' });
const TOO_LARGE: PackIssue[] = [{ path: '', code: 'too_large' }];

const check = checkPack as (input: unknown, before?: unknown, refs?: unknown) => PackIssue[];

describe('the plain copy', () => {
  it('plain: a value JSON cannot hold, at its whole path', () => {
    for (const value of [fail, Symbol('s'), 1n, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(check(value)).toEqual([plain('')]);
      expect(check({ ...samplePack(), a: [0, { 'b c': value }] })).toEqual([plain('a[1]["b c"]')]);
    }
  });

  it('plain: an accessor is not run', () => {
    let runs = 0;
    const pack = Object.defineProperty({ b: [] as unknown[] }, 'a', {
      enumerable: true,
      get: () => ++runs,
    });
    Object.defineProperty(pack.b, 0, { enumerable: true, get: () => ++runs });
    expect(check(pack)).toEqual([plain('a'), plain('b[0]')]);
    expect(runs).toBe(0);
  });

  it('plain: a member that is not enumerable', () => {
    expect(check(Object.defineProperty({}, 'a', { value: 1 }))).toEqual([plain('a')]);
    const list = Object.defineProperty([1], 0, { value: 1, enumerable: false });
    expect(check({ list })).toEqual([plain('list[0]')]);
  });

  it('plain: a cycle, and an object that only stands twice is none', () => {
    expect(check(cycle())).toEqual([plain('a[0]')]);
    const name = { en: 'a', sv: 'b' };
    expect(check({ ...samplePack(), name, description: name })).toEqual([]);
  });

  it('plain: an object of another kind, but one without a prototype is good', () => {
    class Own {}
    const others = [new Date(0), new Map(), new Own(), Object.create({ a: 1 })];
    expect(check(others)).toEqual(others.map((_, i) => plain(`[${i}]`)));
    const bare = Object.assign(Object.create(null), samplePack());
    expect(check(bare)).toEqual([]);
  });

  it('plain: a member whose key is a symbol, at the object, once', () => {
    expect(check({ a: { [Symbol('a')]: 1, [Symbol('b')]: 2 } })).toEqual([plain('a')]);
  });

  it('plain: a member of a list that is no entry, at the list, once', () => {
    const list = Object.assign([1], { b: 1, c: 2, '01': 3, '-1': 4, [Symbol('d')]: 5 });
    expect(check({ list })).toEqual([plain('list')]);
  });

  it('plain: a list with holes, at the list, once', () => {
    const holes = [1, 2, 3, 4];
    delete holes[1];
    delete holes[2];
    expect(check({ holes })).toEqual([plain('holes')]);
    const huge: unknown[] = [];
    huge[3_999_999_999] = 1;
    expect(check({ huge })).toEqual([plain('huge')]);
  });

  it('plain: an own __proto__ at any depth is unknown_member at its path', () => {
    const at = (text: string) => JSON.parse(text) as unknown;
    expect(check(at('{"__proto__":{"format":1}}'))).toEqual([
      { path: '__proto__', code: 'unknown_member' },
    ]);
    const sections = at('{"suppliers":{"__proto__":["x"]}}');
    expect(check({ ...samplePack(), sections })).toEqual([
      { path: 'sections.suppliers.__proto__', code: 'unknown_member' },
    ]);
  });

  it('plain: the 64th level is read and the 65th is not', () => {
    expect(check(nested(64)).some((issue) => issue.code === 'not_plain_data')).toBe(false);
    const path = Array(64).fill('a').join('.');
    expect(check(nested(65))).toEqual([plain(path)]);
    expect(check(nested(66))).toEqual([plain(path)]);
  });

  it('plain: a proxy that cannot be read, at its own path beside another fault', () => {
    const pack = { ...samplePack(), a: throwing(), b: [revoked([])], c: 1n };
    expect(check(pack)).toEqual([plain('a'), plain('b[0]'), plain('c')]);
    expect(check(throwing())).toEqual([plain('')]);
    const later = new Proxy(
      { x: 1n, y: 1 },
      {
        getOwnPropertyDescriptor: (target, key) =>
          key === 'y' ? fail() : Reflect.getOwnPropertyDescriptor(target, key),
      },
    );
    expect(check({ later })).toEqual([plain('later'), plain('later.x')]);
  });

  it('plain: of 101 faults the first 100 stay, and too_large still stands alone', () => {
    const faults = Array.from({ length: 101 }, () => 1n);
    const said = check(faults);
    expect(said).toHaveLength(100);
    expect(said).toContainEqual(plain('[99]'));
    expect(said).not.toContainEqual(plain('[100]'));
    expect(check([...faults, 'x'.repeat(PACK_LIMITS.bytes)])).toEqual(TOO_LARGE);
  });

  it('plain: with an issue of the copy nothing else is judged, nor before and refs looked at', () => {
    let looked = 0;
    const watched = new Proxy(
      {},
      {
        ownKeys: () => {
          looked += 1;
          return [];
        },
      },
    );
    expect(check({ a: 1n, name: 1 }, watched, watched)).toEqual([plain('a')]);
    expect(looked).toBe(0);
  });

  it('plain: the work of a pack four times as large is about four times as much', () => {
    const stepsOf = (n: number) => {
      const work = { steps: 0 };
      const { fields } = samplePack();
      plainCopy({ ...samplePack(), fields: Array.from({ length: n }, () => fields).flat() }, work);
      return work.steps;
    };
    const small = stepsOf(50);
    expect(small).toBeGreaterThan(10_000);
    expect(stepsOf(200) / small).toBeLessThan(6);
  });

  it('plain: a text too long and all after it are not read', () => {
    const work = { steps: 0 };
    plainCopy({ a: 'x'.repeat(50_000_000), b: Array(100_000).fill(0) }, work);
    expect(work.steps).toBeLessThan(20);
  });
});

/** The answer for anything: a frozen list, the same twice, and the input as it was. */
function answers(input: unknown, before?: unknown, refs?: unknown): PackIssue[] {
  const said = check(input, before, refs);
  expect(Array.isArray(said) && Object.isFrozen(said)).toBe(true);
  expect(check(input, before, refs)).toEqual(said);
  return said;
}

type Holder = Record<string | number, unknown>;
const childrenOf = (value: unknown): (string | number)[] => {
  if (Array.isArray(value)) return [...value.keys()];
  return typeof value === 'object' && value !== null ? Object.keys(value) : [];
};
/** Every member of the sample, by the object that holds it. */
function membersOf(value: unknown): { holder: Holder; member: string | number }[] {
  return childrenOf(value).flatMap((member) => {
    const holder = value as Holder;
    return [{ holder, member }, ...membersOf(holder[member])];
  });
}

describe('never a throw', () => {
  it('never throws: for anything', async () => {
    const anything = fc.anything({
      withBigInt: true,
      withDate: true,
      withMap: true,
      withSet: true,
      withNullPrototype: true,
      withSparseArray: true,
      withTypedArray: true,
      withObjectString: true,
    });
    await fc.assert(
      fc.property(anything, anything, anything, (input, before, refs) => {
        answers(input, before, refs);
      }),
      { numRuns: 500 },
    );
  });

  it('never throws: for any value in any place of the pack', async () => {
    const count = membersOf(samplePack()).length;
    await fc.assert(
      fc.property(fc.nat(count - 1), fc.anything({ withBigInt: true }), (at, value) => {
        const pack = samplePack();
        const { holder, member } = membersOf(pack)[at] as { holder: Holder; member: string };
        holder[member] = value;
        answers(pack, samplePack(), { modules: sampleModules() });
      }),
      { numRuns: 1000 },
    );
  });

  /** A member of a new sample, picked at random, changed by `change`: an answer and no throw. */
  const changedMember = async <T>(
    what: fc.Arbitrary<T>,
    change: (holder: Holder, member: string | number, value: T) => void,
  ) => {
    const count = membersOf(samplePack()).length;
    await fc.assert(
      fc.property(fc.nat(count - 1), what, (at, value) => {
        const pack = samplePack();
        const { holder, member } = membersOf(pack)[at] as { holder: Holder; member: string };
        change(holder, member, value);
        const whole = JSON.stringify(pack);
        answers(pack, undefined, { modules: sampleModules() });
        expect(JSON.stringify(pack)).toBe(whole);
      }),
      { numRuns: 500 },
    );
  };
  const remove = (holder: Holder, member: string | number) => {
    if (Array.isArray(holder)) holder.splice(Number(member), 1);
    else delete holder[member];
  };

  it('never throws: for a member removed', async () => {
    await changedMember(fc.constant(null), remove);
  });

  it('never throws: for a member renamed', async () => {
    await changedMember(fc.string(), (holder, member, name) => {
      const old = holder[member];
      remove(holder, member);
      // A list has no names: its entry is only gone.
      if (Array.isArray(holder)) return;
      Object.defineProperty(holder, name, {
        value: old,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    });
  });

  it('never throws: for a member given another JSON value', async () => {
    await changedMember(fc.jsonValue(), (holder, member, value) => {
      holder[member] = value;
    });
  });

  it('never throws: for proxies that throw or are revoked', () => {
    for (const make of [throwing, revoked]) {
      for (const target of [{}, [], fail]) expect(answers(make(target))).toEqual([plain('')]);
    }
  });

  it('never throws: for a proxy that lies', () => {
    const lying = [
      new Proxy({}, { ownKeys: () => ['a', 'b'] }),
      new Proxy([1], { ownKeys: () => ['length', '7'] }),
      new Proxy([] as unknown[], {
        getOwnPropertyDescriptor: () => ({
          value: 'x',
          writable: true,
          enumerable: false,
          configurable: false,
        }),
      }),
      new Proxy({}, { getPrototypeOf: () => ({}) }),
      new Proxy({}, { ownKeys: () => [1] as never }),
    ];
    for (const value of lying) expect(answers(value).length).toBeGreaterThan(0);
    // Always another object inside: the levels end it.
    const endless = (): object =>
      new Proxy(
        { a: 0 },
        {
          getOwnPropertyDescriptor: () => ({
            value: endless(),
            writable: true,
            enumerable: true,
            configurable: true,
          }),
        },
      );
    expect(answers(endless())).toEqual([plain(Array(64).fill('a').join('.'))]);
  });

  it('never throws: for getters that throw', () => {
    const getter = { enumerable: true, get: fail };
    expect(answers(Object.defineProperties({}, { a: getter, b: getter }))).toEqual([
      plain('a'),
      plain('b'),
    ]);
  });

  it('never throws: for a nesting of 10,000', () => {
    expect(answers(nested(10_000))).toHaveLength(1);
    let list: unknown = [];
    for (let i = 0; i < 10_000; i += 1) list = [list];
    expect(answers({ sections: list })).toHaveLength(1);
  });

  it('never throws: for 2 MB of text, as a value, a key and in many parts', () => {
    const text = 'x'.repeat(2_000_000);
    expect(answers(text)).toEqual(TOO_LARGE);
    expect(answers({ [text]: 1 })).toEqual(TOO_LARGE);
    expect(answers(Array(2000).fill('x'.repeat(1000)))).toEqual(TOO_LARGE);
    // Three bytes each: fewer signs than the limit, more bytes.
    expect(answers('\u3042'.repeat(400_000))).toEqual(TOO_LARGE);
    // One byte each in the walk, six in the JSON.
    expect(answers('\u0001'.repeat(200_000))).toEqual(TOO_LARGE);
  });

  it('never throws: for an object named twice on each of 60 levels', () => {
    let value: unknown = {};
    for (let i = 0; i < 60; i += 1) value = { a: value, b: value };
    expect(answers(value)).toEqual(TOO_LARGE);
  });

  it('never throws: for a list that says it has 4,000,000,000 entries', () => {
    const list: unknown[] = [1];
    list.length = 4_000_000_000;
    expect(answers(list)).toEqual([plain('')]);
    expect(answers({ ...samplePack(), fields: list })).toEqual([plain('fields')]);
  });

  it('never throws: for a before that cannot be read, and never lets it pass as compared', () => {
    const said = [plain('@before')];
    for (const before of [throwing(), revoked(), cycle(), fail, { a: 1n, b: 1n }]) {
      expect(answers(samplePack(), before)).toEqual(said);
    }
    expect(answers(samplePack(), 'x'.repeat(2_000_000))).toEqual([
      { path: '@before', code: 'too_large' },
    ]);
    expect(answers(samplePack(), JSON.parse('{"__proto__":1}'))).toEqual([
      { path: '@before', code: 'unknown_member' },
    ]);
    expect(answers({ ...samplePack(), format: 2 }, throwing())).toEqual([
      ...said,
      { path: 'format', code: 'format' },
    ]);
  });

  it('never throws: for refs that cannot be read, and then judges no role and no type', () => {
    for (const refs of [
      throwing(),
      revoked(),
      cycle(),
      { modules: throwing([]) },
      { modules: [revoked()] },
    ]) {
      expect(answers(samplePack(), undefined, refs)).toEqual([plain('@refs')]);
    }
  });

  it('never throws: for class keys without their form that list a field', () => {
    const pack = samplePack();
    const [first] = pack.unit?.classes ?? [];
    for (const key of ['Ä', '', '"', 'sam_', 'x'.repeat(50), 7, null, ['a'], {}]) {
      const classes = Array.from({ length: 300 }, () => ({ ...first, key }));
      const said = answers({ ...pack, unit: { ...pack.unit, classes } });
      expect(said).toContainEqual({
        path: 'unit.classes[0].key',
        code: typeof key === 'string' ? 'key_prefix' : 'format',
      });
    }
  });

  it('never throws: for a pack that is no object', () => {
    for (const value of [null, true, 0, '', 'x', []]) {
      expect(answers(value)).toEqual([{ path: '', code: 'format' }]);
    }
    expect(answers('example.com')).toEqual([
      { path: '', code: 'address_not_allowed' },
      { path: '', code: 'format' },
    ]);
  });

  it('never throws: and never changes what it is given, frozen to the bottom or not', () => {
    const freeze = (value: unknown): unknown => {
      for (const member of childrenOf(value)) freeze((value as Holder)[member]);
      return Object.freeze(value);
    };
    expect(
      answers(freeze(samplePack()), freeze(samplePack()), freeze({ modules: sampleModules() })),
    ).toEqual([]);
    const pack = samplePack();
    answers(pack, pack, { modules: sampleModules() });
    expect(pack).toEqual(samplePack());
  });
});
