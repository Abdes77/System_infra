// From an import's plan, and what a connected platform says of itself, to the wishes that
// `intake-setup` takes (docs/design/part-40-settings.md 5.1, step 1; autobuild/SPEC.md Q40.517 and
// Q40.574). Pure: no database and no clock.
//
// The plan decides what is wished: a wish for each thing `needsOf` counts, by the same identity. The
// platform adds to these: labels, the options no row held, their order and their outcomes. Of a field
// the workspace has already it can add options only.
//
// What the platform says is JSON somebody else wrote. Each item is checked by itself; a wrong one is
// passed over and counted, and nothing of it is logged.
import type { LiveObject } from '@erp/config';
import type { IntakePlan, OptionRef, PlanField } from '@erp/intake';
import { z } from 'zod';
import {
  labelKey,
  roomIn,
  type Wishes,
  type WishField,
  type WishOption,
  type WishType,
  wishKeys,
} from '../intake-setup/index.ts';
import type { SourceField } from './sources/define.ts';
import { cleanText, cut } from './stage.ts';

/** One stored page of what the source says of itself (`addSourceInfo`). */
export interface SourceInfoPage {
  kind: 'fields' | 'pipelines';
  object: string;
  items: readonly unknown[];
}

/** The most wishes of one set-up, and bytes of their stored JSON; a further round brings the rest. */
const WISHES_MAX = 500;
const BYTES_MAX = 1_048_576;
/** The most characters of a label, as in a plan. */
const LABEL_MAX = 200;
/** The most options of a field (part 40, P7). */
const OPTIONS_MAX = 200;
/** The most options of a wish the platform adds to; equal labels count each. */
const JOINED_MAX = 500;
/**
 * The most options of one column that are read beside those the plan names: more than a wish takes, for a
 * field may have up to 200 of them already. The platform sets no bound, and many fields can read one column.
 */
const SAID_MAX = 750;

// ---------- texts ----------

/** White space, and the characters that hide or turn a text. */
const BLANK = /[\p{Cc}\p{Bidi_Control}\uFEFF\s]+/gu;

/** A label as a wish holds it: one line of at most 200 characters. A formula stays text. */
const tidy = (text: string): string =>
  cut(cleanText(text).replace(BLANK, ' ').trim(), LABEL_MAX).trimEnd();

const idOf = (...names: readonly string[]): string => JSON.stringify(names);
/** The spaces the text of a `jsonb` has more than `JSON.stringify`: one after each `:` and `,`. */
function spacesOf(value: unknown): number {
  if (typeof value !== 'object' || value === null) return 0;
  const members: unknown[] = Object.values(value);
  const own = Math.max(0, members.length - 1) + (Array.isArray(value) ? 0 : members.length);
  return members.reduce((sum: number, member) => sum + spacesOf(member), own);
}
/** The bytes of a value as its `jsonb` column counts them (`octet_length(wishes::text)`). */
const bytesOf = (value: unknown): number =>
  Buffer.byteLength(JSON.stringify(value)) + spacesOf(value);

function getOr<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  const old = map.get(key);
  if (old !== undefined) return old;
  const value = make();
  map.set(key, value);
  return value;
}

// ---------- what the platform says ----------

const FIELD_TYPES = [
  'text',
  'longText',
  'number',
  'money',
  'currency',
  'date',
  'dateTime',
  'boolean',
  'email',
  'phone',
  'url',
  'choice',
  'multiChoice',
  'reference',
  'user',
  'other',
] as const satisfies readonly SourceField['type'][];

const text = z.string();
const name = text.min(1);
/** What is read of a `SourceField` and a `SourcePipeline`; members nobody reads here are let through. */
const fieldShape = z.object({
  key: name,
  column: name,
  label: text,
  type: z.enum(FIELD_TYPES),
  options: z.array(z.object({ value: text, label: text })).optional(),
});
const pipelineShape = z.object({
  id: name,
  label: text,
  object: name,
  field: name,
  stages: z.array(
    z.object({
      id: name,
      label: text,
      order: z.number(),
      outcome: z.enum(['open', 'won', 'lost']).nullable(),
    }),
  ),
});
type InfoField = z.infer<typeof fieldShape>;
type InfoPipeline = z.infer<typeof pipelineShape>;

/**
 * An option the platform names. Its texts are cut and compared once, when its column is read: they can be
 * long, and every field that reads the column asks for them.
 */
interface Said {
  /** What a row holds for it, as `labelKey`. */
  cell: string;
  /** The `labelKey` of the label the platform gives. */
  given: string;
  /** The label as a wish holds it, and the `labelKey` of that. */
  label: string;
  name: string;
  outcome?: WishOption['outcome'];
  /** A stage or pipeline: another one with the same label is one more. */
  own: boolean;
  /** Of the last proposal: its label was no name then either. */
  open?: true;
}
/** What the platform says of one column. */
interface Column {
  /** The platform's key of it is one of tags. */
  isTags?: boolean;
  label?: string;
  role?: 'stage' | 'pipeline';
  options: Said[];
  /** How many more it has, which are not read (`SAID_MAX`). */
  left: number;
  /** Its rows are known to hold ids of the platform, by its type and never by how they look. */
  holdsIds?: boolean;
}
type Table = IntakePlan['objects'][number];

const TAGS = new Set(['tag', 'tags']);

const mapOf = ({ transform }: PlanField): Record<string, OptionRef> | undefined =>
  'map' in transform ? transform.map : undefined;
const columnOf = ({ from }: PlanField): string | undefined =>
  'column' in from ? from.column : undefined;

/** A label as `choiceCell` writes it into a cell. */
const cellOf = (label: string): string => label.replaceAll('|', '/');

/** The ids and the labels of stages or pipelines, as `labelKey`. */
interface Names {
  ids: ReadonlySet<string>;
  labels: ReadonlySet<string>;
}
const namesOf = (items: readonly { id: string; label: string }[]): Names => ({
  ids: new Set(items.map(({ id }) => labelKey(id))),
  labels: new Set(items.map(({ label }) => labelKey(cellOf(label)))),
});

/**
 * How many entries of a column's map of choices are one of these names: by the ids and by the labels,
 * for some platforms give a stage by its id.
 */
function heldAs(map: Record<string, OptionRef>, { ids, labels }: Names) {
  const entries = Object.entries(map).map(([cell, ref]) => [
    labelKey(cell),
    ...('newOption' in ref ? [labelKey(ref.newOption)] : []),
  ]);
  const count = (known: ReadonlySet<string>): number =>
    entries.filter((held) => held.some((one) => known.has(one))).length;
  return { ids: count(ids), labels: count(labels), of: entries.length };
}

function saidOf(cell: string, text: string, own: boolean, outcome?: WishOption['outcome'] | null) {
  const label = tidy(text);
  const said: Said = {
    cell: labelKey(cell),
    given: labelKey(text),
    label,
    name: labelKey(label),
    own,
    ...(outcome && { outcome }),
  };
  return said;
}
const stageOf = (
  { id, label }: { id: string; label: string },
  byId: boolean,
  outcome?: WishOption['outcome'] | null,
): Said => saidOf(byId ? id : cellOf(label), label, true, outcome);

/** The pipelines of one table, put to the column that names the pipeline and to that of the stages. */
class Pipelines {
  constructor(
    private readonly table: Table,
    private readonly fields: ReadonlyMap<string, InfoField>,
    private readonly pipelines: readonly InfoPipeline[],
    private readonly column: (name: string) => Column,
  ) {}

  /** Answers how many of them have stages that no column of the plan holds. */
  put(): number {
    const byColumn = new Map<string, InfoPipeline[]>();
    const columnOfKey = new Map<string, string>();
    for (const { key, column } of this.fields.values()) getOr(columnOfKey, key, () => column);
    for (const one of this.pipelines) {
      getOr(byColumn, columnOfKey.get(one.field) ?? one.field, () => []).push(one);
    }
    for (const [column, those] of byColumn) {
      const maps = this.table.fields.filter((f) => columnOf(f) === column).map(mapOf);
      const map = maps.find((one) => one !== undefined);
      const { ids, labels } = map ? heldAs(map, namesOf(those)) : { ids: 0, labels: 0 };
      // Without a known value: a field that lists its options has labels in its rows.
      const byId = ids + labels > 0 ? ids >= labels : !this.fields.get(column)?.options?.length;
      this.give(
        column,
        'pipeline',
        those.map((one) => stageOf(one, byId)),
        byId,
      );
    }

    const stages = this.pipelines.flatMap((one) =>
      [...one.stages].sort((a, b) => a.order - b.order),
    );
    const found = this.stageColumn(stages, byColumn);
    if (found === undefined) return this.pipelines.filter((one) => one.stages.length > 0).length;
    this.give(
      found.column,
      'stage',
      stages.map((stage) => stageOf(stage, found.byId, stage.outcome)),
      found.byId,
    );
    return 0;
  }

  private give(name: string, role: 'stage' | 'pipeline', options: Said[], byId: boolean): void {
    const column = this.column(name);
    column.role = role;
    // Its rows hold the labels of the list, whatever its type says.
    if (!byId) column.holdsIds = false;
    // Not `unshift(...)`: a call takes only so many arguments.
    column.options = [...options, ...column.options];
  }

  /**
   * No platform names the field of its stages: it is the plan's choice column whose options they are
   * (D24). One in five may be none, for a row can hold a stage that was deleted since.
   */
  private stageColumn(
    stages: InfoPipeline['stages'],
    taken: ReadonlyMap<string, unknown>,
  ): { column: string; byId: boolean } | undefined {
    const names = namesOf(stages);
    let best: { column: string; byId: boolean; hits: number } | undefined;
    for (const field of this.table.fields) {
      const column = columnOf(field);
      if (column === undefined || taken.has(column) || field.transform.kind !== 'choice') continue;
      const { ids, labels, of } = heldAs(field.transform.map, names);
      // The rows of a field that lists its options hold labels: that these look like ids is chance.
      const byId = !this.fields.get(column)?.options?.length && ids >= labels;
      const hits = byId ? ids : labels;
      if (hits > (best?.hits ?? 0) && hits * 5 >= of * 4) best = { column, byId, hits };
    }
    return best;
  }
}

/**
 * What the plan names of the options of each column it reads: the cells, and the new options of the fields
 * the column fills. By table and column, as `labelKey`.
 */
function namedIn(drafts: Iterable<Draft>): Map<string, Set<string>> {
  const named = new Map<string, Set<string>>();
  for (const { uses, options } of drafts) {
    for (const { source, column, cells } of uses) {
      if (column === undefined) continue;
      const names = getOr(named, idOf(source, column), () => new Set());
      for (const cell of cells.keys()) names.add(cell);
      for (const option of options.keys()) names.add(option);
    }
  }
  return named;
}

/** Leaves of the options of a column those the plan names, and the first others there is room for. */
function cutOptions(column: Column, named: ReadonlySet<string>): void {
  let room = SAID_MAX;
  const read = column.options.filter(
    ({ cell, given }) => named.has(cell) || named.has(given) || room-- > 0,
  );
  column.left = column.options.length - read.length;
  column.options = read;
}

/**
 * What the platform says of the columns the plan reads (`named`), by table and column: of the others
 * nothing is asked.
 */
function readInfo(
  plan: IntakePlan,
  info: readonly SourceInfoPage[],
  named: ReadonlyMap<string, ReadonlySet<string>>,
) {
  const fields = new Map<string, Map<string, InfoField>>();
  const pipelines = new Map<string, InfoPipeline[]>();
  let passedOver = 0;
  for (const { kind, object, items } of info) {
    for (const item of items) {
      if (kind === 'fields') {
        const { data } = fieldShape.safeParse(item);
        if (data === undefined) passedOver++;
        else {
          const table = getOr(fields, object, () => new Map());
          if (!table.has(data.column)) table.set(data.column, data);
        }
      } else {
        const { data } = pipelineShape.safeParse(item);
        if (data === undefined) passedOver++;
        else getOr(pipelines, data.object, () => []).push(data);
      }
    }
  }
  const columns = new Map<string, Column>();
  for (const table of plan.objects) {
    const { source } = table;
    const own = fields.get(source) ?? new Map<string, InfoField>();
    const column = (of: string) =>
      getOr(columns, idOf(source, of), (): Column => ({ options: [], left: 0 }));
    for (const [of, { key, label, type, options = [] }] of own) {
      if (!named.has(idOf(source, of))) continue;
      const said = options.map((o) => saidOf(o.label, o.label, false));
      // A source writes the id of what a row refers to (`SourceField`), and has a list of names elsewhere.
      const holdsIds = type === 'reference' && options.length === 0;
      const isTags = TAGS.has(labelKey(key));
      Object.assign(column(of), { isTags, label: tidy(label), options: said, holdsIds });
    }
    const those = pipelines.get(source);
    if (those) passedOver += new Pipelines(table, own, those, column).put();
  }
  for (const [id, names] of named) {
    const column = columns.get(id);
    if (column) cutOptions(column, names);
  }
  return { columns, passedOver };
}

// ---------- what the plan wishes ----------

/** A column of the plan that fills a field. */
interface Use {
  source: string;
  column?: string;
  /** What the plan makes of each cell, by its `labelKey`. */
  cells: Map<string, OptionRef>;
}
/** A field of the plan, new or not, on its way to a wish. */
interface Draft {
  owner: WishField['owner'];
  /** The id of a field the workspace has; its wish is one of options. */
  fieldId?: string;
  key: string;
  label: string;
  /** Of a field the workspace has it is not read. */
  type: WishField['type'];
  target?: WishField['target'];
  role?: WishField['role'];
  uses: Use[];
  /** The new options of the plan: their labels by key. */
  options: Map<string, string>;
  /** How many more options the field takes, and those that exist, by every label. */
  live: { room: number; labels: Set<string> };
}

const isChoice = ({ type, fieldId }: Draft): boolean =>
  fieldId !== undefined || type === 'choice' || type === 'multiChoice';

/** The record types and fields the person sees, by key. */
function readTargets(targets: readonly LiveObject[]) {
  const types = new Map<string, string>();
  const fields = new Map<string, LiveObject<'field'>>();
  for (const o of targets) {
    if (o.kind === 'record_type') types.set(o.key, o.id);
    if (o.kind === 'field') fields.set(idOf(o.body.typeId, o.key), o);
  }
  return {
    field: (typeId: string, key: string) => fields.get(idOf(typeId, key)),
    /** The record type a table goes to; undefined for one the person does not see. */
    owner({ target }: Table): WishField['owner'] | undefined {
      if ('newType' in target) return { newType: target.newType.key };
      const typeId = types.get(target.typeKey);
      return typeId === undefined ? undefined : { typeId };
    },
  };
}

function readPlan(plan: IntakePlan, targets: readonly LiveObject[]) {
  const live = readTargets(targets);
  const tables = new Map<string, Table>();
  for (const table of plan.objects) getOr(tables, table.source, () => table);
  const types = new Map<string, WishType>();
  const drafts = new Map<string, Draft>();
  /** What the plan needs in a type or field the person does not see (any more). */
  const unseen = new Set<string>();

  const draftOf = (table: Table, field: PlanField): Draft | undefined => {
    const { to } = field;
    if ('system' in to) return undefined;
    const map = mapOf(field);
    const isNew = 'newField' in to;
    // A field that exists can only get options.
    if (!isNew && map === undefined) return undefined;
    const key = isNew ? to.newField.key : to.fieldKey;
    const owner = live.owner(table);
    const there =
      !isNew && owner !== undefined && 'typeId' in owner
        ? live.field(owner.typeId, key)
        : undefined;
    if (owner === undefined || (!isNew && there === undefined)) {
      if (isNew || Object.values(map ?? {}).some((ref) => 'newOption' in ref)) {
        unseen.add(JSON.stringify([table.target, key]));
      }
      return undefined;
    }
    return getOr(drafts, JSON.stringify([owner, isNew, key]), (): Draft => {
      const options = there?.body.options ?? [];
      return {
        owner,
        key,
        label: isNew ? to.newField.label : key,
        type: isNew ? to.newField.type : 'choice',
        uses: [],
        options: new Map(),
        live: {
          room: there === undefined ? OPTIONS_MAX : roomIn(there.body),
          labels: new Set(options.flatMap(({ label }) => Object.values(label).map(labelKey))),
        },
        ...(there && { fieldId: there.id }),
      };
    });
  };

  for (const table of plan.objects) {
    const { source, target } = table;
    if ('newType' in target) {
      const { key } = target.newType;
      const label = tidy(target.newType.label) || key;
      // A plan knows no plural.
      getOr(types, key, () => ({ key, label, pluralLabel: label }));
    }
    for (const field of table.fields) {
      const draft = draftOf(table, field);
      if (draft === undefined) continue;
      const { transform } = field;
      const column = columnOf(field);
      const use: Use = { source, cells: new Map(), ...(column !== undefined && { column }) };
      draft.uses.push(use);
      for (const [cell, ref] of Object.entries(mapOf(field) ?? {})) {
        getOr(use.cells, labelKey(cell), () => ref);
        if ('newOption' in ref) {
          getOr(draft.options, labelKey(ref.newOption), () => ref.newOption);
        }
      }
      if (transform.kind === 'reference' && draft.target === undefined) {
        const referred = tables.get(transform.object);
        const to = referred && live.owner(referred);
        if (to !== undefined) draft.target = to;
      }
    }
  }
  return { types, drafts, passedOver: unseen.size };
}

// ---------- the two together ----------

/** An option the platform names, and the plan's option it is; null: the plan has a place for it. */
type Met = { said: Said; at: string | null | undefined };

/** By what a row holds, then by the label. */
function meet({ options }: Draft, { cells }: Use, said: Said): Met {
  const { cell, given } = said;
  const ref = cells.get(cell) ?? cells.get(given);
  if (ref) return { said, at: 'optionId' in ref ? null : labelKey(ref.newOption) };
  return { said, at: options.has(cell) ? cell : options.has(given) ? given : undefined };
}

/**
 * The one key a record of the contract passes over: an option with it could not be named by anybody, and so
 * would never stop being open.
 */
const UNNAMEABLE = '__proto__';

/**
 * The new options of the plan whose text is still the cell of a column that holds ids. A text that another
 * column holds as well, or that the plan gives without one, is a name there and so here.
 */
function idsIn({ uses }: Draft, columns: ReadonlyMap<string, Column>): Set<string> {
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const { source, column, cells } of uses) {
    const holdsIds = column !== undefined && columns.get(idOf(source, column))?.holdsIds === true;
    for (const [cell, ref] of cells) {
      if ('optionId' in ref) continue;
      const key = labelKey(ref.newOption);
      if (!holdsIds) names.add(key);
      else if (cell === key && key !== UNNAMEABLE) ids.add(key);
    }
  }
  for (const name of names) ids.delete(name);
  return ids;
}

/** What is known of the names of a draft's options, by key. */
interface OptionNames {
  /** Those of the plan whose text is an id; the ones the platform names are among them. */
  ids: ReadonlySet<string>;
  /** The names the person gave: they go before those of the platform. */
  given: ReadonlyMap<string, string>;
}

/**
 * The options of a wish: those the platform names in its order, then the others of the plan. All of
 * the plan's are there. One that only the platform names is left out, and counted, where it has no
 * room: in a field that exists it would take the plan's options with it. A new field gets one more
 * than a field may have, so that `intake-setup` sees there are too many (P7).
 */
function joinOptions(
  draft: Draft,
  met: readonly Met[],
  { ids, given }: OptionNames,
): { options: WishOption[]; left: number } {
  const { live } = draft;
  const labels = new Map(
    [...draft.options].map(([key, label]) => [key, given.get(key) ?? (tidy(label) || key)]),
  );
  const renamed = new Set(given.keys());
  const open = new Set([...ids].filter((key) => !given.has(key)));
  for (const { at, said } of met) {
    const { label } = said;
    // The plan's label is still what the rows hold, maybe an id.
    if (typeof at !== 'string' || renamed.has(at) || said.cell !== at) continue;
    renamed.add(at);
    if (label !== '') labels.set(at, label);
    if (said.open) open.add(at);
    else if (label !== '') open.delete(at);
  }
  const room = draft.fieldId === undefined ? OPTIONS_MAX + 1 : live.room;
  const names = new Map([...labels].map(([key, label]) => [key, labelKey(label)]));
  const named = new Set([...names.values()].filter((one) => !live.labels.has(one)));
  const options: WishOption[] = [];
  const used = new Set<string>();
  const add = (key: string, label: string, outcome?: WishOption['outcome']) => {
    used.add(key);
    options.push({
      key,
      label,
      order: options.length,
      ...(outcome && { outcome }),
      ...(open.has(key) && { open: true }),
      ...(given.has(key) && { given: true }),
    });
  };
  const lastOf = new Map<string, number>();
  /** The key of an option the plan does not name: what a row would hold, once. */
  const freeKey = (base: string): string => {
    let key = base;
    let n = lastOf.get(base) ?? 1;
    while (used.has(key) || labels.has(key)) key = `${base}~${++n}`;
    lastOf.set(base, n);
    return key;
  };

  let left = 0;
  for (const { at, said } of met) {
    if (at === null) continue;
    const { cell, outcome, own } = said;
    const label = at === undefined ? said.label : (labels.get(at) as string);
    if (at !== undefined && !used.has(at)) {
      add(at, label, outcome);
      continue;
    }
    const name = at === undefined ? said.name : (names.get(at) as string);
    if (label !== '' && (live.labels.has(name) || (!own && named.has(name)))) continue;
    const isFull = !named.has(name) && named.size >= room;
    if (label === '' || isFull || options.length >= JOINED_MAX) {
      left++;
      continue;
    }
    named.add(name);
    add(freeKey(cell), label, outcome);
  }
  for (const [key, label] of labels) if (!used.has(key)) add(key, label);
  return { options, left };
}

/** Whether the label is still the name of the column it was made from, so nobody chose it. */
const isColumnName = (label: string, uses: readonly Use[]): boolean =>
  uses.some(({ column }) => column !== undefined && tidy(column) === tidy(label));

/** Puts what the platform says to the draft; answers the options it names, and how many were not read. */
function applyInfo(
  draft: Draft,
  columns: ReadonlyMap<string, Column>,
): { met: Met[]; left: number } {
  const isGiven = !isColumnName(draft.label, draft.uses);
  const met: Met[] = [];
  let left = 0;
  let label: string | undefined;
  for (const use of draft.uses) {
    if (use.column === undefined) continue;
    const said = columns.get(idOf(use.source, use.column));
    if (draft.type === 'multiChoice') {
      if (said?.isTags || TAGS.has(labelKey(use.column))) draft.role ??= 'tags';
    }
    if (said === undefined) continue;
    if (!isGiven) label ??= said.label || undefined;
    // A column can fill two fields: only the one that is a choice holds the stage.
    if (said.role === 'pipeline' || draft.type === 'choice') draft.role ??= said.role;
    if (isChoice(draft) || said.role === 'pipeline') {
      for (const one of said.options) met.push(meet(draft, use, one));
      left += said.left;
    }
  }
  if (label !== undefined) draft.label = label;
  return { met, left };
}

/** The wishes of the last proposal by what they are of. */
function readBefore(before: Wishes | undefined) {
  const fields = new Map(before?.fields.map((f) => [JSON.stringify([f.owner, f.key]), f]));
  const options = new Map(before?.options.map((o) => [o.key, o.options]));
  return (draft: Draft): Pick<WishField, 'label' | 'role' | 'options'> | undefined => {
    const { owner, key, fieldId, label } = draft;
    if (fieldId === undefined) return fields.get(JSON.stringify([owner, key]));
    const own = options.get(optionsKey(draft));
    return own && { label, options: own };
  };
}

const optionsKey = ({ owner, fieldId }: Draft): string =>
  `${'typeId' in owner ? owner.typeId : ''}:${fieldId}`;

/** The same from the last proposal, once the platform's own words are deleted (D36). */
function applyBefore(draft: Draft, was: Pick<WishField, 'label' | 'role' | 'options'>): Met[] {
  if (isColumnName(draft.label, draft.uses)) draft.label = was.label;
  const { type } = draft;
  // The person may have given the field another type since.
  const fits = { pipeline: true, stage: type === 'choice', tags: type === 'multiChoice' };
  if (draft.fieldId === undefined && was.role && fits[was.role]) draft.role ??= was.role;
  if (!isChoice(draft) && draft.role !== 'pipeline') return [];
  const [first, ...others] = draft.uses;
  const cells = new Map(first?.cells);
  for (const use of others) for (const [cell, ref] of use.cells) getOr(cells, cell, () => ref);
  return (was.options ?? []).flatMap(({ key, label, outcome, open, given }) => {
    const said: Said = { ...saidOf(key, label, true, outcome), ...(open && { open }) };
    if (draft.options.has(key)) return [{ said, at: key }];
    // Only the plan had it: no platform named it.
    return open || given ? [] : [meet(draft, { source: '', cells }, said)];
  });
}

/** The names the person gave to options that the plan still has. */
const givenIn = (draft: Draft, was: Pick<WishField, 'options'> | undefined): Map<string, string> =>
  new Map(
    (was?.options ?? []).flatMap(({ key, label, given }) =>
      given && draft.options.has(key) ? [[key, label]] : [],
    ),
  );

/** Counts wishes while there is room; the first without it ends the taking. */
class Room {
  readonly wishes: Wishes;
  more = 0;
  private count = 0;
  private readonly empty: number;
  private bytes: number;
  private isFull = false;

  constructor(language: string, look: Wishes['look']) {
    this.wishes = { language, types: [], fields: [], options: [], ...(look && { look }) };
    // The look is an item too, and the table holds as many items as there may be wishes.
    if (look) this.count = 1;
    this.empty = bytesOf(this.wishes);
    this.bytes = this.empty;
  }

  /** Whether there was room for the wish. */
  take(wish: unknown): boolean {
    // Its size does not matter any more.
    if (this.isFull) {
      this.more++;
      return false;
    }
    // With the comma and the space before the next one.
    const size = bytesOf(wish) + 2;
    // One that fits into no round must not keep the others waiting for ever.
    const isTooLarge = this.empty + size > BYTES_MAX;
    if (!isTooLarge && (this.count === WISHES_MAX || this.bytes + size > BYTES_MAX)) {
      this.isFull = true;
    }
    if (isTooLarge || this.isFull) {
      this.more++;
      return false;
    }
    this.count++;
    this.bytes += size;
    return true;
  }
}

type WishLists = Pick<Wishes, 'types' | 'fields' | 'options'>;

/**
 * As many of the wishes as a round takes, in their order; `more` counts the rest. Those with a key in
 * `kept`, and the new types these name, have room before the others.
 */
function fitted(
  { types, fields, options }: WishLists,
  { language, look }: Pick<Wishes, 'language' | 'look'>,
  kept: ReadonlySet<string>,
): { wishes: Wishes; more: number } {
  const keys = wishKeys({ language, types, fields, options });
  const isKept = (list: keyof WishLists, i: number) => kept.has(keys[list][i] as string);
  const first = new Set<unknown>([
    ...fields.filter((_, i) => isKept('fields', i)),
    ...options.filter((_, i) => isKept('options', i)),
  ]);
  const named = new Set<string>();
  for (const field of fields) {
    if (!first.has(field)) continue;
    for (const ref of [field.owner, field.target]) {
      if (ref && 'newType' in ref) named.add(ref.newType);
    }
  }
  for (const [i, type] of types.entries()) {
    if (isKept('types', i) || named.has(type.key)) first.add(type);
  }
  // Types first: a field is never there without its new type.
  const all: unknown[] = [...types, ...fields, ...options];
  const room = new Room(language, look);
  const taken = new Set<unknown>();
  for (const wish of [...all.filter((w) => first.has(w)), ...all.filter((w) => !first.has(w))]) {
    if (room.take(wish)) taken.add(wish);
  }
  const isTaken = (wish: unknown): boolean => taken.has(wish);
  return {
    wishes: {
      ...room.wishes,
      types: types.filter(isTaken),
      fields: fields.filter(isTaken),
      options: options.filter(isTaken),
    },
    more: room.more,
  };
}

/**
 * As many of these wishes as a round takes, once something in them grew: the last ones that are not in
 * `kept` give their room, and `more` counts them. Null when that is not enough.
 */
export function fittedAgain(
  wishes: Wishes,
  kept: ReadonlySet<string>,
): { wishes: Wishes; more: number } | null {
  const { look, ...rest } = wishes;
  const made = fitted(rest, { language: rest.language, look }, kept);
  const keysOf = (w: Wishes): string[] => Object.values(wishKeys(w)).flat();
  const now = new Set(keysOf(made.wishes));
  return keysOf(rest).every((key) => now.has(key) || !kept.has(key)) ? made : null;
}

/**
 * The wishes with this look in the place of theirs; without one when it is null. A look needs room
 * like every wish (`fittedAgain`).
 */
export function withLook(
  wishes: Wishes,
  look: NonNullable<Wishes['look']> | null,
  kept: ReadonlySet<string>,
): { wishes: Wishes; more: number } | null {
  const { look: _, ...rest } = wishes;
  return look === null ? { wishes: rest, more: 0 } : fittedAgain({ ...rest, look }, kept);
}

/**
 * The wishes with the names a person gives to options of one item, by the keys of the options; an empty
 * text changes nothing. Null when one of the keys is of no option without a name of its own: one of the
 * plan or of the platform is not renamed here.
 */
export function withNames(
  wishes: Wishes,
  item: string,
  names: Readonly<Record<string, string>>,
): Wishes | null {
  const left = new Map(Object.entries(names));
  if (left.size === 0) return wishes;
  const keys = wishKeys(wishes);
  const named = <T extends { options?: WishOption[] }>(wish: T): T => ({
    ...wish,
    options: wish.options?.map((option) => {
      const { open, ...rest } = option;
      const name = left.get(option.key);
      if (name === undefined || (!open && !option.given)) return option;
      left.delete(option.key);
      const label = tidy(name);
      return label === '' ? option : { ...rest, label, given: true as const };
    }),
  });
  const made = {
    ...wishes,
    fields: wishes.fields.map((wish, i) => (keys.fields[i] === item ? named(wish) : wish)),
    options: wishes.options.map((wish, i) => (keys.options[i] === item ? named(wish) : wish)),
  };
  return left.size === 0 ? made : null;
}

/**
 * The wishes of a plan, with what the platform says of the tables it takes. `more` counts the wishes
 * that did not fit, `passedOver` the items of the platform that are wrong or have no place, and what
 * the plan needs in a type or field that is not in `targets`. Equal input gives an equal result.
 *
 * The key of an option is what a row holds for it, as `labelKey`; of an option of the plan that of
 * the text the plan gives it.
 */
export function wishesOf(input: {
  plan: IntakePlan;
  info: readonly SourceInfoPage[];
  /** What the person sees and may import into. */
  targets: readonly LiveObject[];
  language: string;
  /** The stored wishes of the last proposal: the names the person gave stay. */
  before?: Wishes;
  /** The keys of the items that are to stay when there are too many. */
  kept?: ReadonlySet<string>;
}): { wishes: Wishes; more: number; passedOver: number } {
  const { plan, info, targets, language, before, kept = new Set<string>() } = input;
  const { types, drafts, passedOver: unseen } = readPlan(plan, targets);
  const { columns, passedOver: wrong } = readInfo(plan, info, namedIn(drafts.values()));
  const isSwept = info.every(({ items }) => items.length === 0);
  const wasOf = readBefore(before);
  let passedOver = unseen + wrong;

  const fields: WishField[] = [];
  const options: Wishes['options'] = [];
  const fromPlatform: Wishes['options'] = [];
  for (const draft of drafts.values()) {
    const { owner, fieldId, key, type } = draft;
    const isOfPlan = fieldId === undefined || draft.options.size > 0;
    const { met, left } = applyInfo(draft, columns);
    const was = isOfPlan ? wasOf(draft) : undefined;
    const names = { ids: idsIn(draft, columns), given: givenIn(draft, was) };
    if (was && isSwept) met.push(...applyBefore(draft, was));
    const joined = joinOptions(draft, met, names);
    passedOver += left + joined.left;
    if (fieldId === undefined) {
      fields.push({
        key,
        owner,
        label: tidy(draft.label) || key,
        type,
        ...(joined.options.length > 0 && { options: joined.options }),
        ...(draft.target && { target: draft.target }),
        ...(draft.role && { role: draft.role }),
      });
    } else if ('typeId' in owner && joined.options.length > 0) {
      (isOfPlan ? options : fromPlatform).push({
        key: optionsKey(draft),
        typeId: owner.typeId,
        fieldId,
        options: joined.options,
      });
    }
  }

  const lists = { types: [...types.values()], fields, options: [...options, ...fromPlatform] };
  return { ...fitted(lists, { language, look: before?.look }, kept), passedOver };
}

// ---------- the way back to the plan ----------

/**
 * For every table of the plan, and every field of it in its order, the key of the set-up item that
 * belongs to it. None (`undefined`) where the plan names nothing new, or where its wish had no room.
 * A new option is in `optionIds` of the item of its field, under the `labelKey` of its text.
 */
export interface PlanPlaces {
  objects: { type: string | undefined; fields: (string | undefined)[] }[];
}

/** Per place of the plan the key of its set-up item (`wishKeys`): what settling goes by. */
export function placesOf(
  plan: IntakePlan,
  wishes: Wishes,
  targets: readonly LiveObject[],
): PlanPlaces {
  const live = readTargets(targets);
  const keys = wishKeys(wishes);
  const types = new Map(wishes.types.map(({ key }, i) => [key, keys.types[i]]));
  const fields = new Map(
    wishes.fields.map(({ owner, key }, i) => [JSON.stringify([owner, key]), keys.fields[i]]),
  );
  const options = new Map(
    wishes.options.map(({ typeId, fieldId }, i) => [idOf(typeId, fieldId), keys.options[i]]),
  );
  return {
    objects: plan.objects.map((table) => {
      const { target } = table;
      const owner = live.owner(table);
      return {
        type: 'newType' in target ? types.get(target.newType.key) : undefined,
        fields: table.fields.map((field) => {
          const { to } = field;
          if (owner === undefined || 'system' in to) return undefined;
          if ('newField' in to) return fields.get(JSON.stringify([owner, to.newField.key]));
          const hasNew = Object.values(mapOf(field) ?? {}).some((ref) => 'newOption' in ref);
          if (!('typeId' in owner) || !hasNew) return undefined;
          const there = live.field(owner.typeId, to.fieldKey);
          return there && options.get(idOf(owner.typeId, there.id));
        }),
      };
    }),
  };
}
