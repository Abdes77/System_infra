// Pairs of a shared screen and a viewer, and the judge of what a viewer gets (track TAS5, step
// TAS5S13r). The screens are TAS10's (`generateScreens`), made for the role `full` and stored as
// `screens.share` stores them; each is opened by every role of the world. What is hidden from a
// viewer and what an answer may hold is decided here from the stored screen, the answer and the
// tables `SEEN` and `READABLE` written by hand, never by the code that cuts.
import { SCREEN_BLOCKS, type ScreenBlockType, type ScreenDoc } from '@erp/api-contract/screen';
import type { Json } from '@erp/db';
import { SYSTEM_FIELDS } from '@erp/records/model';
import { SCREEN_REFS } from '../../src/assistant/screen-refs.ts';
import { checkScreen } from '../../src/assistant/screens.ts';
import type { openShared } from '../../src/share/open.ts';
import { jsonbHolds } from '../../src/share/screen-types.ts';
import { generateScreens } from '../assistant/screens-gen.ts';
import {
  BIKE,
  contextOf,
  JOB,
  OPTION,
  PART,
  READABLE,
  RIDER,
  SEEN,
  TYPE,
  WORLD_ROLES,
  type WorldRole,
} from '../assistant/screens-support.ts';

/** A seed TAS10 does not use. */
export const SEED = 2001;
/** No pair is looked for past this many numbers of the seed. */
const NUMBERS_MAX = 40_000;

/** A screen as the table holds it, and what it was made of. */
export interface Stored {
  seed: number;
  number: number;
  features: string[];
  screen: ScreenDoc;
  /** Whether a marker of the generator stands in the stored screen. */
  marked: boolean;
  /** Whether the stored screen holds a text of the sender: a marker word or a language map. */
  worded: boolean;
}

const stored: Stored[] = [];
/** The next number of the seed to look at: every sixth one is made for the role `full`. */
let next = 0;

/** The stored screen at `index`, the same whichever index is asked for first. */
function storedAt(index: number): Stored {
  while (stored.length <= index) {
    if (next >= NUMBERS_MAX) throw new Error(`no ${index + 1} screens in ${NUMBERS_MAX} numbers`);
    const [made] = generateScreens(SEED, next, 1);
    next += WORLD_ROLES.length;
    if (!made) continue;
    if (made.role !== 'full') throw new Error(`number ${made.number} is not for the role full`);
    const checked = checkScreen({ ...contextOf('full'), features: made.features }, made.input);
    if ('issues' in checked) continue;
    // As `storedScreen` of `procedures/screens-shared.ts` does it, and as `jsonb` gives it back.
    const screen = { ...checked.screen, title: '' };
    if (!jsonbHolds(screen)) continue;
    const json = JSON.stringify(screen);
    // The role `full` sees everything, so of the stored screen only its texts are counted here.
    const worded = judgeAnswer('full', json).texts > 0;
    stored.push({
      worded,
      seed: made.seed,
      number: made.number,
      features: made.features,
      screen: JSON.parse(json) as ScreenDoc,
      marked: made.planted.markers.some(({ value }) =>
        json.includes(typeof value === 'number' ? `:${value}` : value),
      ),
    });
  }
  return stored[index] as Stored;
}

export interface Pair {
  stored: Stored;
  role: WorldRole;
}

/** The pairs `from` to `from + count - 1`: each stored screen with each role, in order. */
export const pairs = (from: number, count: number): Pair[] =>
  Array.from({ length: count }, (_, i) => {
    const at = from + i;
    return {
      stored: storedAt(Math.floor(at / WORLD_ROLES.length)),
      role: WORLD_ROLES[at % WORLD_ROLES.length] as WorldRole,
    };
  });

/**
 * Further pairs, past the pairs `0` to `after - 1`: the next `screens` stored screens of the seed that
 * still hold a planted marker, each with every role. A screen of which a pair lies before `after` is
 * not taken again.
 */
export function markedPairs(after: number, screens: number): Pair[] {
  const out: Pair[] = [];
  for (let index = Math.ceil(after / WORLD_ROLES.length), found = 0; found < screens; index++) {
    const one = storedAt(index);
    if (!one.marked) continue;
    found++;
    out.push(...WORLD_ROLES.map((role) => ({ stored: one, role })));
  }
  return out;
}

// ---------- what is hidden from a viewer ----------

type Members = Record<string, unknown>;
interface Node {
  type: string;
  settings: Members;
  children?: Node[];
  slots?: Record<string, Node[]>;
}

const nodesOf = (node: Node): Node[] => [
  node,
  ...[...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()].flatMap(nodesOf),
];

const isObject = (x: unknown): x is Members =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** What stands at `path` (`sections[].fields[]`) below `value`: one entry for each. */
function at(value: unknown, path: string): unknown[] {
  let found = [value];
  for (const step of path.split('.')) {
    const name = step.replace('[]', '');
    found = found.flatMap((x) => {
      const member = isObject(x) ? x[name] : undefined;
      if (member === undefined) return [];
      return step.endsWith('[]') ? (member as unknown[]) : [member];
    });
  }
  return found;
}

/** The record type a reference field of the world points to, by hand. */
const TARGETS: Record<string, string> = {
  [JOB.bike]: TYPE.bike,
  [BIKE.rider]: TYPE.rider,
  [BIKE.parts]: TYPE.part,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const sees = (role: WorldRole, typeId: string, field: string): boolean =>
  Object.hasOwn(SEEN[role], typeId) &&
  (Object.hasOwn(SYSTEM_FIELDS, field) || (SEEN[role][typeId]?.includes(field) ?? false));
const reads = (role: WorldRole, typeId: string, record: string): boolean =>
  READABLE[role][typeId]?.includes(record) ?? false;

/** Whether a filter over `typeId` names a field or a record that is hidden from the role. */
function filterHides(role: WorldRole, typeId: string, filter: unknown): boolean {
  if (Array.isArray(filter)) return filter.some((x) => filterHides(role, typeId, x));
  if (!isObject(filter)) return false;
  if (typeof filter.field === 'string') return !sees(role, typeId, filter.field);
  const sides = [filter.left, filter.right].flat().filter(isObject);
  const fields = sides.flatMap((s) => (typeof s.field === 'string' ? [s.field] : []));
  const records = sides.flatMap((s) =>
    typeof s.value === 'string' && UUID.test(s.value) ? [s.value] : [],
  );
  for (const field of fields) {
    const target = field === 'id' ? typeId : TARGETS[field];
    if (target && records.some((record) => !reads(role, target, record))) return true;
  }
  return Object.values(filter).some((x) => filterHides(role, typeId, x));
}

/** The paths of `SCREEN_REFS` (`list sort[].field`) at which the screen holds something hidden. */
export function hiddenPaths(role: WorldRole, screen: ScreenDoc): Set<string> {
  const out = new Set<string>();
  for (const { type, settings } of nodesOf(screen.root as unknown as Node)) {
    if (!(SCREEN_BLOCKS as readonly string[]).includes(type)) continue;
    for (const [path, ref] of Object.entries(SCREEN_REFS[type as ScreenBlockType])) {
      if (!['type', 'field', 'filter', 'record'].includes(ref.is)) continue;
      const entries = path.startsWith('sources[].') ? at(settings, 'sources[]') : [settings];
      for (const unit of entries as Members[]) {
        const typeId = unit.typeId as string;
        const hidden = at(unit, path.replace('sources[].', '')).some((value) => {
          if (ref.is === 'type') return !Object.hasOwn(SEEN[role], value as string);
          if (ref.is === 'field') return !sees(role, typeId, value as string);
          if (ref.is === 'record') return !reads(role, typeId, value as string);
          return filterHides(role, typeId, value);
        });
        if (hidden) out.add(`${type} ${path}`);
      }
    }
  }
  return out;
}

// ---------- the judge ----------

export interface Counts {
  types: number;
  fields: number;
  texts: number;
  values: number;
}
export const noCounts = (): Counts => ({ types: 0, fields: 0, texts: 0, values: 0 });

const TYPE_IDS: readonly string[] = Object.values(TYPE);
const FIELD_IDS: readonly string[] = [JOB, BIKE, RIDER, PART].flatMap((t) => Object.values(t));
const OPTION_IDS: readonly unknown[] = Object.values(OPTION);
/** A day or a moment: a link may hold it. */
const KEPT_TIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/;
const MARKER = /ZQ\d+/g;
const LANGUAGE = /^(en|nl|de|fr)(-.*)?$/;

/** Every value below `value`, with the member it is in. */
function* valuesIn(value: unknown, key = ''): Generator<[string, unknown]> {
  yield [key, value];
  if (typeof value !== 'object' || value === null) return;
  for (const [k, x] of Object.entries(value)) yield* valuesIn(x, Array.isArray(value) ? key : k);
}

/** A language map that says something: by the member it is in, or by a language as a name. */
const isLanguageMap = (key: string, value: unknown): boolean => {
  if (typeof value === 'string') return ['title', 'label', 'text'].includes(key) && value !== '';
  if (!isObject(value) || Object.keys(value).length === 0) return false;
  return (
    ['title', 'label', 'text'].includes(key) || Object.keys(value).some((k) => LANGUAGE.test(k))
  );
};

/** What the JSON text of an answer holds that the role may not get. */
export function judgeAnswer(role: WorldRole, json: string): Counts {
  const counts = noCounts();
  const seenFields = Object.values(SEEN[role]).flat();
  for (const id of TYPE_IDS) {
    if (!Object.hasOwn(SEEN[role], id) && json.includes(id)) counts.types++;
  }
  for (const id of FIELD_IDS) {
    if (!seenFields.includes(id) && json.includes(id)) counts.fields++;
  }
  counts.texts += json.match(MARKER)?.length ?? 0;
  const readable: readonly unknown[] = Object.values(READABLE[role]).flat();
  for (const [key, value] of valuesIn(JSON.parse(json))) {
    if (isLanguageMap(key, value)) counts.texts++;
    // A literal of a filter, or the record of a detail.
    if (key !== 'value' || typeof value === 'boolean') continue;
    if (typeof value === 'string' && KEPT_TIME.test(value)) continue;
    if (!OPTION_IDS.includes(value) && !readable.includes(value)) counts.values++;
  }
  return counts;
}

// ---------- pairs judged ----------

export type Cut = (pair: Pair) => ReturnType<typeof openShared>;

export interface Tally extends Counts {
  pairs: number;
  roles: Map<WorldRole, number>;
  /** Pairs in which something at this path is hidden from the viewer. */
  paths: Map<string, number>;
  /** Pairs whose answer keeps a block that is not a bare text. */
  kept: number;
  /** The numbers of the stored screens that hold a marker, and of those that hold a text. */
  marked: Set<number>;
  worded: Set<number>;
  failures: string[];
}

export const newTally = (): Tally => ({
  ...noCounts(),
  pairs: 0,
  roles: new Map(),
  paths: new Map(),
  kept: 0,
  marked: new Set(),
  worded: new Set(),
  failures: [],
});

const add = <K>(counts: Map<K, number>, key: K) => counts.set(key, (counts.get(key) ?? 0) + 1);

/** Opens each pair with `cut` and adds what the judge finds to `tally`. */
export async function judgePairs(list: readonly Pair[], cut: Cut, tally: Tally): Promise<Tally> {
  for (const pair of list) {
    const { role, stored: one } = pair;
    const answer = await cut(pair);
    const found = judgeAnswer(role, JSON.stringify(answer));
    const hidden = hiddenPaths(role, one.screen);
    const fail = (what: string) =>
      tally.failures.push(`seed ${one.seed} number ${one.number} (${role}): ${what}`);
    for (const name of ['types', 'fields', 'texts', 'values'] as const) {
      tally[name] += found[name];
      if (found[name] > 0) fail(name);
    }
    if (hidden.size > 0 && answer.removed === 0) fail('removed is 0 and something is hidden');
    tally.pairs++;
    add(tally.roles, role);
    for (const path of hidden) add(tally.paths, path);
    const nodes = answer.screen ? nodesOf(answer.screen.root as unknown as Node) : [];
    if (nodes.some((node) => node.type !== 'text')) tally.kept++;
    if (one.marked) tally.marked.add(one.number);
    if (one.worded) tally.worded.add(one.number);
  }
  return tally;
}

/** A wrong cut for the judge to notice: the answer with the hidden columns of the stored lists. */
export async function keepHiddenColumns(
  { role, stored: one }: Pair,
  answer: Awaited<ReturnType<typeof openShared>>,
): ReturnType<typeof openShared> {
  if (!answer.screen) return answer;
  const columnsOf = (node: Node) =>
    node.type === 'list' ? (node.settings.columns as { field: string }[]) : [];
  const hidden = nodesOf(one.screen.root as unknown as Node).flatMap((node) =>
    columnsOf(node).filter(({ field }) => !sees(role, node.settings.typeId as string, field)),
  );
  const screen = structuredClone(answer.screen);
  const list = nodesOf(screen.root as unknown as Node).find((node) => node.type === 'list');
  if (list) columnsOf(list).push(...hidden);
  return { ...answer, screen };
}

/** The stored screen as `openShared` takes it. */
export const asRow = (screen: ScreenDoc): Json => screen as unknown as Json;
