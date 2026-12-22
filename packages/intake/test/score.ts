// Scores an implementation against the fixture tables (KIMP2a, KIMP2b). It asserts nothing and
// imports no implementation: the tests of the steps that build detection and mapping do.
import type { ColumnProfile, SourceTable, TargetType } from '../src/index.ts';
import { FIXTURES, type FixtureColumn, HELD_OUT, toTable } from './fixtures/index.ts';
import { TARGETS } from './fixtures/targets.ts';

/** Percent: at least `kinds`, `right` and `type`, at most `wrong`. */
export const LIMITS = { kinds: 95, right: 60, wrong: 2, type: 80 } as const;

export type Detect = (t: SourceTable) => ColumnProfile[];
/** One field key or null per column. */
export interface Mapped {
  typeKey: string | null;
  fields: (string | null)[];
}
export interface KindScore {
  columns: number;
  right: number;
  share: number;
}
export interface MappingScore {
  withField: number;
  right: number;
  wrong: number;
  rightShare: number;
  wrongShare: number;
  tables: number;
  typeRight: number;
  typeShare: number;
}
type MapTable = (t: SourceTable, targets: TargetType[]) => Mapped;
type Format = NonNullable<ColumnProfile['format']>;

const WORD_LISTS = new Set<keyof Format>(['trueValues', 'falseValues']);
const heldOutIds = new Set(HELD_OUT.map((fixture) => fixture.id));

/** Percent with one decimal: a share to reach is rounded down, a share to stay under up. */
const down = (part: number, whole: number) =>
  whole === 0 ? 0 : Math.floor((part * 1000) / whole) / 10;
const up = (part: number, whole: number) =>
  whole === 0 ? 0 : Math.ceil((part * 1000) / whole) / 10;

/** Members in a fixed order, absent ones left out, the word lists as sets. */
function formatText(format: Format | undefined): string {
  const members = Object.entries(format ?? {})
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => {
      const isSet = WORD_LISTS.has(key as keyof Format) && Array.isArray(value);
      return [key, isSet ? [...new Set(value)].sort() : value] as const;
    })
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return members.length === 0 ? '' : ` ${JSON.stringify(Object.fromEntries(members))}`;
}
const kindText = (column: Pick<FixtureColumn, 'kind' | 'format'> | undefined) =>
  column === undefined ? 'nothing' : `${column.kind}${formatText(column.format)}`;

export function scoreKinds(detect: Detect): {
  all: KindScore;
  heldOut: KindScore;
  misses: string[];
} {
  const all: KindScore = { columns: 0, right: 0, share: 0 };
  const heldOut: KindScore = { ...all };
  const misses: string[] = [];
  for (const fixture of FIXTURES) {
    const isHeldOut = heldOutIds.has(fixture.id);
    const profiles = detect(toTable(fixture));
    fixture.expect.forEach((expected, c) => {
      const want = kindText(expected);
      const got = kindText(profiles[c]);
      for (const score of isHeldOut ? [all, heldOut] : [all]) {
        score.columns += 1;
        if (want === got) score.right += 1;
      }
      if (want !== got && !isHeldOut) {
        misses.push(`${fixture.id} "${fixture.columns[c]}" expected ${want} got ${got}`);
      }
    });
  }
  for (const score of [all, heldOut]) score.share = down(score.right, score.columns);
  return { all, heldOut, misses };
}

const emptyMapping = (): MappingScore => ({
  withField: 0,
  right: 0,
  wrong: 0,
  rightShare: 0,
  wrongShare: 0,
  tables: 0,
  typeRight: 0,
  typeShare: 0,
});

export function scoreMapping(map: MapTable): {
  all: MappingScore;
  heldOut: MappingScore;
  misses: string[];
} {
  const all = emptyMapping();
  const heldOut = emptyMapping();
  const misses: string[] = [];
  for (const fixture of FIXTURES) {
    const isHeldOut = heldOutIds.has(fixture.id);
    const scores = isHeldOut ? [all, heldOut] : [all];
    const mapped = map(toTable(fixture), TARGETS);
    const typeRight = mapped.typeKey === fixture.type;
    for (const score of scores) {
      score.tables += 1;
      if (typeRight) score.typeRight += 1;
    }
    if (!typeRight && !isHeldOut) {
      misses.push(`${fixture.id} type expected ${fixture.type} got ${mapped.typeKey}`);
    }
    fixture.expect.forEach(({ field }, c) => {
      const got = mapped.fields[c] ?? null;
      // The same key under another type is another field, so it is wrong too.
      const right = got !== null && got === field && typeRight;
      for (const score of scores) {
        if (field !== null) score.withField += 1;
        if (right) score.right += 1;
        else if (got !== null) score.wrong += 1;
      }
      if (!right && got !== field && !isHeldOut) {
        misses.push(`${fixture.id} "${fixture.columns[c]}" expected ${field} got ${got}`);
      }
    });
  }
  for (const score of [all, heldOut]) {
    score.rightShare = down(score.right, score.withField);
    score.wrongShare = up(score.wrong, score.withField);
    score.typeShare = down(score.typeRight, score.tables);
  }
  return { all, heldOut, misses };
}

const atLeast = (what: string, share: number, limit: number) =>
  share >= limit ? [] : [`${what}: ${share} %, at least ${limit} % wanted`];
const atMost = (what: string, share: number, limit: number) =>
  share <= limit ? [] : [`${what}: ${share} %, at most ${limit} % allowed`];

/** The figures under `LIMITS`, of all tables and of the held-out ones, as text. */
export function kindFailures(detect: Detect): string[] {
  const { all, heldOut } = scoreKinds(detect);
  return [
    ...atLeast('kinds, all', all.share, LIMITS.kinds),
    ...atLeast('kinds, held out', heldOut.share, LIMITS.kinds),
  ];
}

export function mappingFailures(map: MapTable): string[] {
  const { all, heldOut } = scoreMapping(map);
  return (
    [
      ['all', all],
      ['held out', heldOut],
    ] as const
  ).flatMap(([name, score]) => [
    ...atLeast(`right fields, ${name}`, score.rightShare, LIMITS.right),
    ...atMost(`wrong fields, ${name}`, score.wrongShare, LIMITS.wrong),
    ...atLeast(`right type, ${name}`, score.typeShare, LIMITS.type),
  ]);
}
