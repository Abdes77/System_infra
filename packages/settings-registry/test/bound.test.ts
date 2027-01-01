// Modules that keep their settings themselves (design part 60, 4.6; autobuild/SPEC.md Q60.60): every
// declaration that is refused, by name, and that what `pick` reads goes back through `input` as the
// same document, over 500 random ones of a made-up module, members nobody here knows included.
import { describe, expect, it } from 'vitest';
import {
  type BoundModule,
  type BoundSpec,
  defineBoundList,
  defineBoundModule,
  defineSetting,
  f,
  SettingDeclarationError,
  validateSetting,
} from '../src/index.ts';

type Doc = Record<string, unknown>;

const setting = (key: string, more: object = {}, module = 'desk') =>
  defineSetting({
    module,
    key,
    field: f.boolean(),
    default: false,
    scopes: ['tenant'],
    tenantEditable: true,
    labelKey: 'desk:settings.any',
    ...more,
  });

const span = f.object({
  open: { labelKey: 'desk:span.open', field: f.time() },
  close: { labelKey: 'desk:span.close', field: f.time() },
});
const settings = [
  defineSetting({
    module: 'desk',
    key: 'time_zone',
    field: f.text({ minLength: 1 }),
    default: 'UTC',
    scopes: ['tenant'],
    tenantEditable: true,
    labelKey: 'desk:settings.zone',
  }),
  defineSetting({
    module: 'desk',
    key: 'max_per_day',
    field: f.nullable(f.number({ min: 1, max: 50, integer: true }), 'desk:settings.no_limit'),
    default: null,
    scopes: ['tenant'],
    tenantEditable: true,
    labelKey: 'desk:settings.max',
  }),
  defineSetting({
    module: 'desk',
    key: 'hours',
    field: f.list(span, { maxItems: 4 }),
    default: [],
    scopes: ['tenant'],
    tenantEditable: true,
    labelKey: 'desk:settings.hours',
  }),
];

const rulesOf = (answer: unknown) => (answer as { rules: Doc }).rules;
/** The spec of a module whose document has other names, and members, than its settings. */
const spec: BoundSpec = {
  page: '/settings/desk',
  params: { place: { field: f.text({ minLength: 1 }), labelKey: 'desk:params.place' } },
  read: {
    procedure: 'desk.settings.get',
    pick(answer) {
      const rules = rulesOf(answer);
      const { version, mayEdit } = answer as { version: number; mayEdit: boolean };
      const hours = (rules.hours as Doc[]).map(({ open, close }) => ({ open, close }));
      return {
        values: { time_zone: rules.timeZone, max_per_day: rules.maxPerDay, hours },
        version,
        canEdit: mayEdit,
      };
    },
  },
  write: {
    procedure: 'desk.settings.set',
    input(values, version, params, answer) {
      const old = rulesOf(answer);
      const spans = old.hours as Doc[];
      return {
        ...params,
        expectedVersion: version,
        rules: {
          ...old,
          timeZone: values.time_zone,
          maxPerDay: values.max_per_day,
          hours: (values.hours as Doc[]).map((one, i) => ({ ...spans[i], ...one })),
        },
      };
    },
    paths: { time_zone: 'rules.timeZone', max_per_day: 'rules.maxPerDay', hours: 'rules.hours' },
  },
};
const desk = defineBoundModule('desk', spec, settings);

describe('defineBoundModule', () => {
  it('gives the module, its settings, `find` and the spec, all frozen', () => {
    expect(desk.module).toBe('desk');
    expect(desk.settings).toEqual(settings);
    expect(desk.find('hours')).toBe(settings[2]);
    expect(desk.find('constructor')).toBeUndefined();
    expect(desk.spec).toEqual(spec);
    const { read, write, params } = desk.spec;
    for (const part of [desk, desk.settings, desk.spec, read, write, write.paths, params]) {
      expect(Object.isFrozen(part)).toBe(true);
    }
    expect(Object.isFrozen(params?.place)).toBe(true);
  });

  it('takes a module without params, one that is retired, and a page with a longer address', () => {
    const { params: _params, ...rest } = spec;
    const page = '/settings/desk/hours';
    const plain = defineBoundModule('desk', { ...rest, page, retired: true }, settings);
    expect(plain.spec).toEqual({ ...rest, page, retired: true });
    expect(plain.spec).not.toHaveProperty('params');
  });

  const { read, write } = spec;
  const one = [setting('on')];
  const onPath: BoundSpec = { ...spec, write: { ...write, paths: { on: 'rules.on' } } };
  const withRead = (more: object) => ({ ...onPath, read: { ...read, ...more } });
  const withWrite = (more: object) => ({ ...onPath, write: { ...onPath.write, ...more } });
  const withParams = (params: object) => ({ ...onPath, params });

  it('the declaration the refusals below start from is a good one', () => {
    expect(defineBoundModule('desk', onPath, one).settings).toHaveLength(1);
  });

  it.each<[string, unknown, unknown, unknown, RegExp]>([
    ['a bad module name', 'Desk', onPath, one, /is not a module name/],
    [
      'a setting of another module',
      'desk',
      onPath,
      [setting('on', {}, 'other')],
      /not a setting of module desk/,
    ],
    ['a key twice', 'desk', onPath, [...one, setting('on')], /declared twice/],
    ['no settings', 'desk', withWrite({ paths: {} }), [], /declares no settings/],
    [
      'the scopes preset and tenant',
      'desk',
      onPath,
      [setting('on', { scopes: undefined })],
      /its only scope is "tenant"/,
    ],
    [
      'the scope preset alone',
      'desk',
      onPath,
      [setting('on', { scopes: ['preset'], tenantEditable: false })],
      /its only scope is "tenant"/,
    ],
    [
      'a setting only staff know of',
      'desk',
      onPath,
      [setting('on', { scopes: ['preset'], tenantEditable: false, staffOnly: true })],
      /desk\.on: .* cannot be staffOnly/,
    ],
    ['a sensitive setting', 'desk', onPath, [setting('on', { sensitive: true })], /sensitive/],
    [
      'a setting nobody may change',
      'desk',
      onPath,
      [setting('on', { tenantEditable: false })],
      /must be tenantEditable/,
    ],
    ['a page without a slash', 'desk', { ...onPath, page: 'settings/desk' }, one, /address of a/],
    ['a page of another site', 'desk', { ...onPath, page: '//evil.example' }, one, /address of a/],
    ['a page behind a backslash', 'desk', { ...onPath, page: '/\\evil' }, one, /address of a/],
    ['a page with a space', 'desk', { ...onPath, page: '/a b' }, one, /address of a/],
    ['no page', 'desk', { ...onPath, page: undefined }, one, /address of a/],
    ...[
      '',
      'desk',
      'desk.',
      '.desk',
      'desk..get',
      'desk/get',
      'desk get.x',
      '__proto__.x',
      7,
    ].flatMap((procedure): [string, unknown, unknown, unknown, RegExp][] => [
      [`read "${procedure}"`, 'desk', withRead({ procedure }), one, /read\.procedure .* path of/],
      [`write "${procedure}"`, 'desk', withWrite({ procedure }), one, /write\.procedure .* path/],
    ]),
    [
      'the procedures of the registry',
      'desk',
      withWrite({ procedure: 'settings.module.set' }),
      one,
      /belongs to the settings registry/,
    ],
    ['no pick', 'desk', withRead({ pick: undefined }), one, /read\.pick must be a function/],
    ['no input', 'desk', withWrite({ input: 'x' }), one, /write\.input must be a function/],
    ['a key without its path', 'desk', withWrite({ paths: {} }), one, /desk\.on: .* not name it/],
    [
      'a key every object has, without its path',
      'desk',
      withWrite({ paths: {} }),
      [setting('constructor')],
      /desk\.constructor: .* not name it/,
    ],
    [
      'a path without its key',
      'desk',
      withWrite({ paths: { on: 'on', off: 'off' } }),
      one,
      /names "off"/,
    ],
    ['an empty path', 'desk', withWrite({ paths: { on: '' } }), one, /is no place in the input/],
    [
      'two keys at one place',
      'desk',
      withWrite({ paths: { on: 'rules.on', off: 'rules.on' } }),
      [...one, setting('off')],
      /desk\.off: .* the place of "on"/,
    ],
    ['a param with a bad name', 'desk', withParams({ 'a b': {} }), one, /cannot name a param/],
    [
      'a param without a field',
      'desk',
      withParams({ place: { field: { kind: 'text' }, labelKey: 'desk:x' } }),
      one,
      /from a builder of f/,
    ],
    [
      'a param whose label is text',
      'desk',
      withParams({ place: { field: f.text(), labelKey: 'Place' } }),
      one,
      /labelKey of param "place"/,
    ],
    [
      'a param whose help is text',
      'desk',
      withParams({ place: { field: f.text(), labelKey: 'desk:x', helpKey: 'Help' } }),
      one,
      /helpKey of param "place"/,
    ],
  ])('refuses %s', (_name, module, wrong, list, says) => {
    const declare = () => defineBoundModule(module as string, wrong as BoundSpec, list as never);
    expect(declare).toThrow(SettingDeclarationError);
    expect(declare).toThrow(says);
  });
});

describe('defineBoundList', () => {
  it('keeps the order, is frozen, and refuses a name twice', () => {
    const other = defineBoundModule(
      'a',
      { ...spec, write: { ...spec.write, paths: { on: 'on' } } },
      [setting('on', {}, 'a')],
    );
    const list = defineBoundList([desk, other]);
    expect(list).toEqual<BoundModule[]>([desk, other]);
    expect(Object.isFrozen(list)).toBe(true);
    expect(defineBoundList([])).toEqual([]);
    expect(() => defineBoundList([desk, other, desk])).toThrow(SettingDeclarationError);
    expect(() => defineBoundList([desk, desk])).toThrow(/desk is listed twice/);
  });
});

describe('500 random documents', () => {
  /** Mulberry32: the same documents in every run. */
  let seed = 6060;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const upTo = (n: number) => Math.floor(random() * (n + 1));
  const oneOf = <T>(list: readonly T[]) => list[upTo(list.length - 1)] as T;
  const time = () => `${String(upTo(23)).padStart(2, '0')}:${String(upTo(59)).padStart(2, '0')}`;
  /** Members of a newer server. */
  const unknown = (): Doc =>
    Object.fromEntries(
      Array.from({ length: upTo(3) }, (_, i) => [
        `later${i}`,
        oneOf<unknown>([null, upTo(9), 'ü', [], { deep: [{ x: upTo(9) }] }]),
      ]),
    );
  const freeze = <T>(value: T): T => {
    if (typeof value === 'object' && value !== null) {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  };
  const answers = Array.from({ length: 500 }, () =>
    freeze({
      ...unknown(),
      version: upTo(1000),
      mayEdit: random() < 0.5,
      rules: {
        ...unknown(),
        timeZone: oneOf(['UTC', 'Europe/Berlin', 'America/Argentina/Ushuaia']),
        maxPerDay: oneOf([null, 1 + upTo(49)]),
        hours: Array.from({ length: upTo(4) }, () => ({
          ...unknown(),
          open: time(),
          close: time(),
        })),
      },
    }),
  );
  const { pick } = desk.spec.read;
  const { input } = desk.spec.write;

  it('read and saved without a change: the same document, unknown members too', () => {
    const unknownMembers = answers.filter(({ rules }) => 'later0' in rules);
    expect(unknownMembers.length).toBeGreaterThan(100);
    for (const answer of answers) {
      const { values, version, canEdit } = pick(answer);
      expect(canEdit).toBe(answer.mayEdit);
      const shown: Doc = {};
      for (const declaration of desk.settings) {
        const checked = validateSetting(declaration, values[declaration.key]);
        expect(checked.ok, JSON.stringify(values)).toBe(true);
        if (checked.ok) shown[declaration.key] = checked.value;
      }
      expect(input(shown, version, { place: 'p1' }, answer)).toEqual({
        place: 'p1',
        expectedVersion: answer.version,
        rules: answer.rules,
      });
    }
  });

  it('one value changed: only the place `paths` names is another one', () => {
    for (const answer of answers) {
      const { values, version } = pick(answer);
      const sent = input({ ...values, time_zone: 'Asia/Tokyo' }, version, {}, answer);
      const at = desk.spec.write.paths.time_zone?.split('.') ?? [];
      expect(at.reduce<unknown>((node, name) => (node as Doc)[name], sent)).toBe('Asia/Tokyo');
      expect(sent).toEqual({
        expectedVersion: answer.version,
        rules: { ...answer.rules, timeZone: 'Asia/Tokyo' },
      });
    }
  });
});
