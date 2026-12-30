// Frozen case suites: docs/contracts/configuration.md §10.1, the pins after a change (`pinsAfter`),
// and §3.1 with §7.16, what is wrong with a list of pins (`pinIssues`). How a suite works stands in
// `compose-cases.ts`. A refusal is compared by the code of the error and its issues as
// `{ path, code }`; the text of a message is nobody's business here (§4).
import { expect } from 'vitest';
import type { ConfigIssue, LayerRef, LayerTarget } from '../../../src/contract.ts';
import { ConfigFormatError } from '../../../src/contract.ts';
import { deepFreeze, describeCases, id, type LayerCase } from './compose-cases.ts';

export type PinsAfter = (pins: readonly LayerRef[], targets: readonly LayerTarget[]) => LayerRef[];
/** The issues of a list of pins, at most one; `before`: the pins it takes the place of. */
export type PinIssues = (next: readonly LayerRef[], before?: readonly LayerRef[]) => ConfigIssue[];

// ---------- the pins ----------

const refOf =
  (kind: LayerRef['kind'], n: number, key: string, rank: number | null = null) =>
  (version = 1): LayerRef => ({ templateId: id(n), version, kind, key, rank });
const start = refOf('base', 1, 'start');
const other = refOf('base', 2, 'other');
const unit = refOf('module', 11, 'unit', 10);
const buying = refOf('module', 12, 'buying', 20);
const work = refOf('module', 13, 'work', 40);
/** Two modules of one rank: only the key orders them. */
const alpha = refOf('module', 15, 'alpha', 50);
const beta = refOf('module', 14, 'beta', 50);
const lending = refOf('pack', 21, 'lending');
const music = refOf('pack', 22, 'music');
const stage = refOf('pack', 23, 'stage');

const add = (layer: LayerRef): LayerTarget => ({ do: 'add', layer });
const upgrade = (layer: LayerRef): LayerTarget => ({ do: 'upgrade', layer });
const activate = ({ templateId }: LayerRef): LayerTarget => ({ do: 'activate', templateId });

// ---------- pinsAfter ----------

/** `wrong` is a list that is not in order, lacks something or activates the wrong pack. */
const gives = (
  title: string,
  pins: LayerRef[],
  targets: LayerTarget[],
  next: LayerRef[],
  wrong: LayerRef[],
): LayerCase<PinsAfter> => ({
  title: `pins: ${title}`,
  run: (impl) => expect(impl(deepFreeze(pins), deepFreeze(targets))).toEqual(next),
  right: () => structuredClone(next),
  wrong: () => structuredClone(wrong),
});
/** `gives` for every order of the targets: the answer is the same. */
const givesInAnyOrder = (
  title: string,
  pins: LayerRef[],
  targets: LayerTarget[],
  next: LayerRef[],
  wrong: LayerRef[],
): LayerCase<PinsAfter> => ({
  ...gives(title, pins, targets, next, wrong),
  run: (impl) => {
    for (const order of ordersOf(targets)) {
      const names = order.map((t) => (t.do === 'activate' ? 'activate' : `${t.do} ${t.layer.key}`));
      expect(impl(deepFreeze(pins), deepFreeze(order)), names.join(', ')).toEqual(next);
    }
  },
});
function ordersOf<T>(list: readonly T[]): T[][] {
  if (list.length < 2) return [[...list]];
  return list.flatMap((first, i) =>
    ordersOf(list.filter((_, j) => j !== i)).map((rest) => [first, ...rest]),
  );
}

type Refusal = readonly [at: string, code: ConfigIssue['code']];
/** What `call` was refused with; its answer when it was not refused. */
function refusalOf(call: () => unknown): unknown {
  let answer: unknown;
  try {
    answer = call();
  } catch (error) {
    const { code, issues } = (error ?? {}) as Partial<ConfigFormatError>;
    return { code, issues: issues?.map((i) => ({ path: i.path, code: i.code })) };
  }
  return { answer };
}
/** Each list of targets is refused as it says. `wrong` answers with the pins as they were. */
const refuses = (
  title: string,
  pins: LayerRef[],
  ...refused: [LayerTarget[], Refusal][]
): LayerCase<PinsAfter> => ({
  title: `pins: ${title}`,
  run: (impl) => {
    for (const [targets, [path, code]] of refused) {
      expect(refusalOf(() => impl(deepFreeze(pins), deepFreeze(targets)))).toEqual({
        code: 'CONFIG_FORMAT',
        issues: [{ path, code }],
      });
    }
  },
  right: (_, targets) => {
    const found = refused.find(([list]) => list === targets);
    const [path, code] = (found as (typeof refused)[number])[1];
    throw new ConfigFormatError([{ path, code }]);
  },
  wrong: (given) => [...given],
});

export const pinsCases: readonly LayerCase<PinsAfter>[] = [
  gives(
    'a module comes after the base',
    [start()],
    [add(unit())],
    [start(), unit()],
    [unit(), start()],
  ),
  gives(
    'a module comes between the ranks of two others',
    [start(), unit(), work(), lending()],
    [add(buying())],
    [start(), unit(), buying(), work(), lending()],
    [start(), unit(), work(), lending(), buying()],
  ),
  gives(
    'modules of the same rank stand by key',
    [start(), beta(), lending()],
    [add(alpha())],
    [start(), alpha(), beta(), lending()],
    [start(), beta(), alpha(), lending()],
  ),
  gives(
    'a pack that is added becomes the active one',
    [start(), unit(), lending()],
    [add(music())],
    [start(), unit(), lending(), music()],
    [start(), unit(), music(), lending()],
  ),
  gives(
    'packs added in one call stand in the order of the targets, the last one active',
    [start(), unit(), music()],
    [add(stage()), add(lending())],
    [start(), unit(), music(), stage(), lending()],
    [start(), unit(), music(), lending(), stage()],
  ),
  givesInAnyOrder(
    'a pack that is added beside an activate lies below the one activated',
    [start(), unit(), lending()],
    [add(music()), activate(lending())],
    [start(), unit(), music(), lending()],
    [start(), unit(), lending(), music()],
  ),
  givesInAnyOrder(
    'a pack that is added may be the one activated in the same call',
    [start(), lending()],
    [activate(music()), add(music())],
    [start(), lending(), music()],
    [start(), music(), lending()],
  ),
  gives(
    'an earlier pack is activated, the others keep their order',
    [start(), unit(), lending(), music(), stage()],
    [activate(lending())],
    [start(), unit(), music(), stage(), lending()],
    [start(), unit(), stage(), music(), lending()],
  ),
  gives(
    'to activate the active pack changes nothing',
    [start(), unit(), lending(), music()],
    [activate(music())],
    [start(), unit(), lending(), music()],
    [start(), unit(), music(), lending()],
  ),
  gives(
    'a module is upgraded in its place',
    [start(), unit(), work(), lending()],
    [upgrade(unit(2))],
    [start(), unit(2), work(), lending()],
    [start(), work(), unit(2), lending()],
  ),
  gives(
    'an earlier pack that is upgraded stays an earlier one',
    [start(), lending(), music()],
    [upgrade(lending(3))],
    [start(), lending(3), music()],
    [start(), music(), lending(3)],
  ),
  givesInAnyOrder(
    'the base and a module are upgraded at once',
    [start(), unit(4), work()],
    [upgrade(unit(6)), upgrade(start(2))],
    [start(2), unit(6), work()],
    [start(), unit(6), work()],
  ),
  givesInAnyOrder(
    'a repair: two modules added, a third upgraded, and the active pack stays the active one',
    [start(), unit(), lending(), music()],
    [add(work()), add(buying(2)), upgrade(unit(2)), activate(music())],
    [start(), unit(2), buying(2), work(), lending(), music()],
    [start(), unit(2), buying(2), work(), music(), lending()],
  ),
  refuses(
    'an upgrade of a template that is not pinned is refused',
    [start(), unit()],
    [[upgrade(work(2))], ['targets[0]', 'not_pinned']],
    [
      [upgrade(unit(2)), upgrade(music(2))],
      ['targets[1]', 'not_pinned'],
    ],
  ),
  refuses(
    'an upgrade to the same or an older version is refused',
    [start(), unit(3)],
    [[upgrade(unit(3))], ['targets[0]', 'not_newer']],
    [
      [add(work()), upgrade(unit(2))],
      ['targets[1]', 'not_newer'],
    ],
  ),
  refuses(
    'a layer that is pinned cannot be added, in whatever version',
    [start(), unit(), lending()],
    [[add(unit())], ['targets[0]', 'already_pinned']],
    [[add(unit(2))], ['targets[0]', 'already_pinned']],
    [[add(start())], ['targets[0]', 'already_pinned']],
    [
      [add(work()), add(lending())],
      ['targets[1]', 'already_pinned'],
    ],
  ),
  refuses(
    'a template stands in one add or upgrade only',
    [start(), unit()],
    [
      [add(work()), add(work())],
      ['targets[1]', 'already_pinned'],
    ],
    [
      [upgrade(unit(2)), upgrade(unit(3))],
      ['targets[1]', 'already_pinned'],
    ],
  ),
  refuses(
    'only a pack can be activated',
    [start(), unit(), lending()],
    [[activate(unit())], ['targets[0]', 'not_a_pack']],
    [
      [add(work()), activate(start())],
      ['targets[1]', 'not_a_pack'],
    ],
    [
      [activate(work()), add(work())],
      ['targets[0]', 'not_a_pack'],
    ],
  ),
  refuses(
    'a pack that is not pinned cannot be activated',
    [start(), unit(), lending()],
    [[activate(music())], ['targets[0]', 'not_pinned']],
  ),
  refuses(
    'a second base is refused',
    [start(), unit()],
    [[add(other())], ['targets[0]', 'two_bases']],
    [
      [add(work()), add(other())],
      ['targets[1]', 'two_bases'],
    ],
  ),
];

// ---------- pinIssues ----------

type Lists = [next: LayerRef[], before?: LayerRef[]][];
const issueOf = (code: ConfigIssue['code'] | null): { path: string; code: string }[] =>
  code === null ? [] : [{ path: 'pins', code }];
/** Every list has this one issue, or none. `wrong` answers `instead`. */
const finds = (
  title: string,
  code: ConfigIssue['code'] | null,
  lists: Lists,
  instead: ConfigIssue['code'] | null,
): LayerCase<PinIssues> => ({
  title: `pin issues: ${title}`,
  run: (impl) => {
    for (const [next, before] of lists) {
      const found =
        before === undefined ? impl(deepFreeze(next)) : impl(deepFreeze(next), deepFreeze(before));
      const names = next.map((pin) => `${pin.key}@${pin.version}`).join(', ');
      expect(
        found.map((issue) => ({ path: issue.path, code: issue.code })),
        names,
      ).toEqual(issueOf(code));
    }
  },
  right: () => issueOf(code) as ConfigIssue[],
  wrong: () => issueOf(instead) as ConfigIssue[],
});
/** `n` modules in order. */
const modules = (n: number): LayerRef[] =>
  Array.from({ length: n }, (_, i) => refOf('module', 100 + i, `part_${100 + i}`, i)());

export const pinIssuesCases: readonly LayerCase<PinIssues>[] = [
  finds(
    'a list in the order of the contract is sound',
    null,
    [
      [[start()]],
      [[start(), unit(), buying(), work(), alpha(), beta(), lending(), music()]],
      [[start(), lending()]],
      [[start(), ...modules(39)]],
      [
        [start(2), unit(), buying(), music(), lending()],
        [start(), unit(), lending(), music()],
      ],
    ],
    'invalid_order',
  ),
  finds('a company without any pin is sound', null, [[[]], [[], []]], 'invalid_order'),
  finds(
    'more than 40 pins, whatever else is wrong',
    'out_of_range',
    [[[start(), ...modules(40)]], [[start(), other(), ...modules(39)], [unit()]]],
    null,
  ),
  finds(
    'a template twice, before two bases and the order',
    'already_pinned',
    [[[start(), unit(), unit()]], [[start(), unit(), unit(2)]], [[start(), start(2)]]],
    'invalid_order',
  ),
  finds(
    'two bases, before the order',
    'two_bases',
    [[[start(), other()]], [[start(), unit(), other()]]],
    'invalid_order',
  ),
  finds('modules not by rank', 'invalid_order', [[[start(), work(), unit()]]], null),
  finds('modules of one rank not by key', 'invalid_order', [[[start(), beta(), alpha()]]], null),
  finds(
    'a pack below a module, or a base that is not the lowest',
    'invalid_order',
    [[[start(), lending(), unit()]], [[unit(), start()]], [[lending(), start()]]],
    null,
  ),
  finds(
    'a module or a pack without a base',
    'invalid_order',
    [[[unit()]], [[lending()]]],
    'two_bases',
  ),
  finds(
    'a pin of before that is gone, ahead of an older version',
    'pin_removed',
    [
      [[start()], [start(), unit()]],
      [
        [start(), unit(), music()],
        [start(), unit(), lending(), music()],
      ],
      [[other()], [start()]],
      [
        [start(), unit(1)],
        [start(), unit(2), work()],
      ],
      [[], [start()]],
    ],
    null,
  ),
  finds(
    'a pin of before in an older version',
    'older_version',
    [
      [
        [start(), unit(1)],
        [start(), unit(2)],
      ],
      [
        [start(1), unit(3)],
        [start(2), unit(2)],
      ],
    ],
    null,
  ),
];

/** Runs every case of §10.1 on pins against `impl`, one `it` per case. */
export const describePins = (impl: PinsAfter): void => describeCases('pinsAfter', pinsCases, impl);
/** Runs every case of §7.16 on a list of pins against `impl`, one `it` per case. */
export const describePinIssues = (impl: PinIssues): void =>
  describeCases('pinIssues', pinIssuesCases, impl);
