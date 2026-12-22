// Matching (docs/design/part-40-settings.md P4, P6, P11): for each wish the object that already
// holds it, or a new one. Pure. `proposeSetup` is `reviseSetup` without items.
//
// The work has two parts. First every item gets its choice (types, then fields in rounds, then
// options); a field then only knows the labels of its options. Afterwards the options get ids: an
// id an option had goes before a new one, so it must be known who shares which field.
import {
  type FieldBody,
  type FieldOption,
  ID_PATTERN,
  type LiveObject,
  type LocalizedText,
} from '@erp/config';
import {
  fitsField,
  hasRoom,
  type OptionLabels,
  optionLabels,
  planOptions,
  type WantedField,
  type WantedOption,
  wantedField,
  wantedOptions,
  widerType,
} from './fields.ts';
import {
  cleanLabel,
  itemLabel,
  keyIsName,
  keyKeeps,
  keyName,
  labelKey,
  nameKey,
  wishKeys,
} from './names.ts';
import type { SetupItem, SetupNote, TemplateHints, Wishes, WishField } from './types.ts';

/** The longest name of an app (`themeBodySchema`), in code points. */
const APP_NAME_MAX = 60;
const DETAIL_MAX = 200;

type Choice = Pick<SetupItem, 'choice' | 'mapTo' | 'order'>;
const LEAVE: Choice = { choice: 'leave' };
const CREATE: Choice = { choice: 'create' };
const mapped = (mapTo: string): Choice => ({ choice: 'map', mapTo });

const choiceOf = (item: SetupItem): Choice => ({
  choice: item.choice,
  ...(item.mapTo === undefined ? {} : { mapTo: item.mapTo }),
  ...(item.order === undefined ? {} : { order: item.order }),
});

/** One wish on its way to an item. */
interface Slot {
  key: string;
  label: string;
  objectId: string;
  /** The item as it was. */
  was?: SetupItem;
  /** What the person set. */
  set?: Choice;
}

// ---------- what exists ----------

/** Fields by record type, type, target and name: the ids in their order. */
type Index = Map<string, string[]>;

const place = (f: Pick<FieldBody, 'typeId' | 'type' | 'targetTypeId'>, name: string): string =>
  [f.typeId, f.type, f.targetTypeId ?? '', name].join('\n');
const named = (typeId: string, name: string): string => `${typeId}\n${name}`;

const setOnce = <K, V>(map: Map<K, V>, key: K, value: V): void => {
  if (!map.has(key)) map.set(key, value);
};

function getOr<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  const old = map.get(key);
  if (old !== undefined) return old;
  const value = make();
  map.set(key, value);
  return value;
}

const push = (index: Index, key: string, id: string): void => {
  getOr(index, key, () => []).push(id);
};

const nameKeys = (...texts: LocalizedText[]): Set<string> =>
  new Set(texts.flatMap((t) => Object.values(t)).map(nameKey));

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

interface Known {
  types: Set<string>;
  typeByName: Map<string, string>;
  typeByKey: Map<string, string>;
  fields: Map<string, FieldBody>;
  byLabel: Index;
  /** By `keyName`, so that an entry for a name is what `keyMatches` accepts. */
  byKey: Index;
  /** How many fields of a type have a name (`named`), usable or not. */
  sameName: Map<string, number>;
  optionIds: Set<string>;
  theme?: string;
}

function readLive(live: readonly LiveObject[]): Known {
  const known: Known = {
    types: new Set(),
    typeByName: new Map(),
    typeByKey: new Map(),
    fields: new Map(),
    byLabel: new Map(),
    byKey: new Map(),
    sameName: new Map(),
    optionIds: new Set(),
  };
  const fields: LiveObject<'field'>[] = [];
  for (const o of [...live].sort((a, b) => byText(a.id, b.id))) {
    if (o.kind === 'record_type') {
      known.types.add(o.id);
      const names = nameKeys(o.body.name, o.body.pluralName);
      for (const name of names) setOnce(known.typeByName, name, o.id);
      if (keyIsName(o.key, names)) setOnce(known.typeByKey, keyName(o.key), o.id);
    } else if (o.kind === 'field') {
      fields.push(o);
    } else if (o.kind === 'theme') {
      known.theme ??= o.id;
    }
  }
  // Stable: fields of one place stay ordered by id.
  for (const { id, key, body } of fields.sort((a, b) => a.body.order - b.body.order)) {
    known.fields.set(id, body);
    for (const o of body.options ?? []) known.optionIds.add(o.id);
    const names = nameKeys(body.name);
    // A computed or numbered field takes no value of any type.
    const usable = fitsField(
      {
        typeId: body.typeId,
        type: body.type,
        targetTypeId: body.targetTypeId,
        options: [],
        notes: [],
      },
      body,
    );
    for (const name of names) {
      const at = named(body.typeId, name);
      known.sameName.set(at, (known.sameName.get(at) ?? 0) + 1);
      if (usable) push(known.byLabel, place(body, name), id);
    }
    if (usable && keyIsName(key, names)) push(known.byKey, place(body, keyName(key)), id);
  }
  return known;
}

// ---------- types ----------

interface TypeSlot extends Slot {
  plural: string;
  choice: Choice;
}

/** Many to one: an existing type by name, then by key, then an earlier new type of that name. */
function matchTypes(w: Wishes, slots: Slot[], known: Known): TypeSlot[] {
  const made = new Map<string, string>();
  return w.types.map((wish, i) => {
    const slot = slots[i] as Slot;
    const label = itemLabel(wish.label, wish.key, i + 1);
    const plural = cleanLabel(wish.pluralLabel) || label;
    const names = [nameKey(label), nameKey(plural)] as const;
    // The older of two: a type that this set-up creates must not win over it in the next run.
    const byName = (map: Map<string, string>) => {
      const [a, b] = [map.get(names[0]), map.get(names[1])];
      return a !== undefined && b !== undefined && b < a ? b : (a ?? b);
    };
    const byKey = keyKeeps(names[0]) ? known.typeByKey.get(names[0]) : undefined;
    const found = byName(known.typeByName) ?? byKey ?? byName(made);
    const choice = slot.set ?? (found === undefined ? CREATE : mapped(found));
    if (choice.choice === 'create') {
      // The person may have changed the label: the type then has two names here.
      for (const name of [...names, nameKey(slot.label)]) setOnce(made, name, slot.objectId);
    }
    return { ...slot, plural, choice };
  });
}

/** The record type an owner or a target names: a live one, or one that an item creates. */
function typeFinder(w: Wishes, types: readonly TypeSlot[], known: Known) {
  const real = new Set(known.types);
  const byWish = new Map<string, TypeSlot>();
  for (const [i, t] of types.entries()) {
    if (t.choice.choice === 'create') real.add(t.objectId);
    setOnce(byWish, (w.types[i] as Wishes['types'][number]).key, t);
  }
  return {
    slot: (ref: WishField['owner']) => ('newType' in ref ? byWish.get(ref.newType) : undefined),
    id(ref: WishField['owner']): string | undefined {
      if ('typeId' in ref) return known.types.has(ref.typeId) ? ref.typeId : undefined;
      const t = byWish.get(ref.newType);
      if (t === undefined || t.choice.choice === 'leave') return undefined;
      const id = t.choice.choice === 'create' ? t.objectId : t.choice.mapTo;
      return id !== undefined && real.has(id) ? id : undefined;
    },
  };
}

// ---------- fields ----------

interface FieldSlot extends Slot {
  /** The owner as the wish names it: within one, no two wishes share a field. */
  source: string;
  /** The `nameKey` of the wish's label. */
  name: string;
  /** Without one, `wanted` only tells the type. */
  ownerId?: string;
  wanted: WantedField;
  parent?: string;
}

interface OptionsSlot extends Slot {
  fieldId: string;
  /** Absent when the field is unknown or has no options. */
  field?: FieldBody;
  wanted: WantedOption[];
}

/** A choice, and whether the item may add options to its field. */
interface Match extends Choice {
  adds: boolean;
}

interface Source {
  taken: Set<string>;
  /** By list of an index: before this place every field is taken. */
  from: Map<readonly string[], number>;
}

/** The choices of all fields and options, with the state they were made in. */
class Matching {
  readonly fields: Match[] = [];
  readonly options: Match[] = [];
  private readonly created: Index = new Map();
  private readonly sources = new Map<string, Source>();
  private readonly have = new Map<string, OptionLabels>();

  constructor(
    private readonly known: Known,
    private readonly slots: readonly FieldSlot[],
    wishes: readonly OptionsSlot[],
    private readonly bodyOf: (id: string) => FieldBody | undefined,
    /** Items whose chosen field is gone or belongs to another type. */
    voided: ReadonlySet<FieldSlot>,
  ) {
    const open: number[] = [];
    for (const [i, slot] of slots.entries()) {
      if (slot.set === undefined || voided.has(slot)) open.push(i);
      else this.fields[i] = this.chosen(slot, slot.set);
    }
    for (const [i, wish] of wishes.entries()) {
      if (wish.set !== undefined) this.options[i] = this.settle(wish, wish.set);
    }
    this.rounds(open);
    for (const [i, wish] of wishes.entries()) {
      if (wish.set === undefined) this.options[i] = this.settle(wish, this.propose(wish));
    }
  }

  /** Whether the item creates its field in the end. */
  creates(i: number): boolean {
    return this.fields[i]?.choice === 'create';
  }

  /**
   * Whether fields of the wish's name and type exist that its source does not use, and in none is
   * there room for its options.
   */
  full(slot: FieldSlot): boolean {
    if (slot.wanted.options.length === 0) return false;
    const { taken } = this.source(slot);
    const ids = this.known.byLabel.get(place(slot.wanted, slot.name)) ?? [];
    return (
      ids.some((id) => !taken.has(id)) &&
      this.find(slot, this.known.byLabel, slot.wanted.type) === undefined
    );
  }

  /** Whether the wished options have no room in their field. */
  crowded(wish: OptionsSlot): boolean {
    return wish.field !== undefined && !hasRoom(wish.wanted, this.labels(wish.fieldId));
  }

  private chosen(slot: FieldSlot, set: Choice): Match {
    if (set.choice === 'leave') return { ...set, adds: false };
    if (set.choice === 'create') return this.take(slot, slot.objectId, set, true);
    const id = set.mapTo as string;
    return this.take(slot, id, set, set.order !== undefined && this.fits(slot, id));
  }

  private rounds(open: readonly number[]): void {
    const { byLabel, byKey } = this.known;
    let left = open.filter((i) => {
      if ((this.slots[i] as FieldSlot).ownerId !== undefined) return true;
      this.fields[i] = { ...LEAVE, adds: false };
      return false;
    });
    for (const [index, wide] of [
      [byLabel, false],
      [byLabel, true],
      [byKey, false],
      [byKey, true],
    ] as const) {
      left = left.filter((i) => {
        const slot = this.slots[i] as FieldSlot;
        if (index === byKey && !keyKeeps(slot.name)) return true;
        const type = wide ? widerType(slot.wanted.type) : slot.wanted.type;
        const id = type && this.find(slot, index, type);
        if (id === undefined) return true;
        this.fields[i] = this.take(slot, id, mapped(id), true);
        return false;
      });
    }
    // In the order of the wishes: only a field that an earlier wish creates is used again.
    const last = new Set(left);
    for (const [i, slot] of this.slots.entries()) {
      if (last.has(i)) {
        const wider = widerType(slot.wanted.type);
        const id =
          this.find(slot, this.created, slot.wanted.type) ??
          (wider && this.find(slot, this.created, wider));
        this.fields[i] =
          id === undefined
            ? this.take(slot, slot.objectId, CREATE, true)
            : this.take(slot, id, mapped(id), true);
      }
      if (this.creates(i) && slot.ownerId !== undefined) {
        for (const name of new Set([slot.name, nameKey(slot.label)])) {
          push(this.created, place(slot.wanted, name), slot.objectId);
        }
      }
    }
  }

  private source(slot: FieldSlot): Source {
    return getOr(this.sources, slot.source, () => ({ taken: new Set(), from: new Map() }));
  }

  /** The first field of a type with the wish's name that its source does not use and that fits. */
  private find(slot: FieldSlot, index: Index, type: FieldBody['type']): string | undefined {
    const ids = index.get(place({ ...slot.wanted, type }, slot.name));
    if (ids === undefined) return undefined;
    const { taken, from } = this.source(slot);
    let start = from.get(ids) ?? 0;
    while (start < ids.length && taken.has(ids[start] as string)) start++;
    from.set(ids, start);
    for (let i = start; i < ids.length; i++) {
      const id = ids[i] as string;
      if (!taken.has(id) && this.fits(slot, id)) return id;
    }
    return undefined;
  }

  private fits(slot: FieldSlot, id: string): boolean {
    const body = this.bodyOf(id);
    return body !== undefined && fitsField(slot.wanted, body, this.labels(id));
  }

  private take(slot: FieldSlot, id: string, choice: Choice, adds: boolean): Match {
    this.source(slot).taken.add(id);
    if (adds) this.add(id, slot.wanted.options);
    return { ...choice, adds };
  }

  /** The options of a field with those that are added so far. */
  private labels(id: string): OptionLabels {
    return getOr(this.have, id, () => optionLabels(this.bodyOf(id)?.options ?? []));
  }

  private add(id: string, options: readonly WantedOption[]): void {
    if (options.length === 0) return;
    const have = this.labels(id);
    for (const option of options) {
      const key = labelKey(option.label);
      if (have.labels.has(key)) continue;
      have.labels.add(key);
      have.count++;
    }
  }

  private propose(wish: OptionsSlot): Choice {
    if (wish.field === undefined || !hasRoom(wish.wanted, this.labels(wish.fieldId))) return LEAVE;
    // Compared with what exists, not with what other items add: each item says what it needs.
    return lacking(wish.wanted, wish.field.options ?? []).length > 0
      ? { choice: 'create', order: 'last' }
      : mapped(wish.fieldId);
  }

  private settle(wish: OptionsSlot, choice: Choice): Match {
    const adds =
      wish.field !== undefined &&
      (choice.choice === 'create' || (choice.choice === 'map' && choice.order !== undefined)) &&
      hasRoom(wish.wanted, this.labels(wish.fieldId));
    if (adds) this.add(wish.fieldId, wish.wanted);
    return { ...choice, adds };
  }
}

/** The wished options a field does not have. */
function lacking(wished: readonly WantedOption[], existing: readonly FieldOption[]) {
  if (wished.length === 0) return [];
  const { labels } = optionLabels(existing);
  return wished.filter((o) => !labels.has(labelKey(o.label)));
}

/**
 * Matches fields and options. A chosen `map` is void, and matched as any other, when its field is
 * gone or not of the type its owner now is. Whether another item still creates the field it names
 * is only known afterwards, so then all is matched again: at most three times.
 */
function matchFields(
  known: Known,
  slots: readonly FieldSlot[],
  wishes: readonly OptionsSlot[],
  bodyOf: (id: string) => FieldBody | undefined,
): Matching {
  const maker = new Map(slots.map((s, i) => [s.objectId, i]));
  const voided = new Set<FieldSlot>();
  /** The chosen fields that are not published. */
  const unsure: [FieldSlot, number][] = [];
  for (const slot of slots) {
    if (slot.set?.choice !== 'map') continue;
    const id = slot.set.mapTo ?? '';
    const i = maker.get(id);
    if (slot.ownerId === undefined || bodyOf(id)?.typeId !== slot.ownerId) voided.add(slot);
    else if (!known.fields.has(id) && i !== undefined) unsure.push([slot, i]);
  }
  for (let pass = 1; ; pass++) {
    const matching = new Matching(known, slots, wishes, bodyOf, voided);
    const lost = unsure.filter(([slot, i]) => !voided.has(slot) && !matching.creates(i));
    if (lost.length === 0) return matching;
    for (const [slot] of pass === 1 ? lost : unsure) voided.add(slot);
  }
}

// ---------- ids of options ----------

/** An item that needs its options in a field. */
interface Use {
  was?: SetupItem;
  fieldId: string;
  options: readonly WantedOption[];
}

/**
 * Gives an option to add the id it had, unless that is an option of a live field by now. An id it had
 * in the same field goes first: other items know it.
 */
function idKeeper(uses: readonly Use[], known: Known, newId: () => string) {
  const at = (fieldId: string, o: WantedOption): string => `${fieldId}\n${labelKey(o.label)}`;
  const kept = new Map<string, string>();
  const used = new Set(known.optionIds);
  const before = ({ was }: Use): string | undefined =>
    was?.kind === 'field' && was.choice === 'create' ? was.objectId : (was?.mapTo ?? was?.objectId);
  const same = uses.filter((u) => before(u) === u.fieldId);
  const other = uses.filter((u) => before(u) !== u.fieldId);
  for (const { was, fieldId, options } of [...same, ...other]) {
    const ids = was?.optionIds;
    if (ids === undefined) continue;
    for (const option of options) {
      if (kept.has(at(fieldId, option))) continue;
      const id = option.keys
        .map((k) => (Object.hasOwn(ids, k) ? ids[k] : undefined))
        .find((old) => old !== undefined && !used.has(old));
      if (id === undefined) continue;
      kept.set(at(fieldId, option), id);
      used.add(id);
    }
  }
  return (fieldId: string) =>
    (option: WantedOption): string =>
      kept.get(at(fieldId, option)) ?? newId();
}

// ---------- the look ----------

/** The parts of the wished look that can be stored; nothing when none is left. */
export function wantedLook(w: Wishes): { appName?: string; logoFileId?: string } | undefined {
  const clean = cleanLabel(w.look?.appName ?? '', Number.POSITIVE_INFINITY);
  const appName = [...clean].slice(0, APP_NAME_MAX).join('').trimEnd();
  const logo = w.look?.logoFileId;
  const look = {
    ...(appName === '' ? {} : { appName }),
    ...(logo !== undefined && ID_PATTERN.test(logo) ? { logoFileId: logo } : {}),
  };
  return Object.keys(look).length > 0 ? look : undefined;
}

// ---------- the items ----------

/**
 * One item per wish: use this object, make that one, or leave it out. `live` is only what the
 * person may see; nothing here says that there is more.
 */
export function proposeSetup(
  w: Wishes,
  live: LiveObject[],
  hints: TemplateHints,
  newId: () => string,
): SetupItem[] {
  return reviseSetup([], w, live, hints, newId, new Set());
}

/**
 * The items after a person's choice. `chosen` holds the keys of the items the person has set: these
 * keep `choice`, `mapTo` and `order`, all others are matched again. Keys, ids and labels stay.
 */
export function reviseSetup(
  items: SetupItem[],
  w: Wishes,
  live: LiveObject[],
  _hints: TemplateHints,
  newId: () => string,
  chosen: ReadonlySet<string>,
): SetupItem[] {
  const known = readLive(live);
  const keys = wishKeys(w);
  const had = new Map<string, SetupItem>();
  for (const item of items) setOnce(had, item.key, item);
  const slotOf = (key: string, label: string, objectId?: string): Slot => {
    const was = had.get(key);
    return {
      key,
      label: was?.label ?? label,
      objectId: was?.objectId ?? objectId ?? newId(),
      ...(was ? { was } : {}),
      ...(was && chosen.has(key) ? { set: choiceOf(was) } : {}),
    };
  };

  const types = matchTypes(
    w,
    w.types.map((t, i) => slotOf(keys.types[i] as string, itemLabel(t.label, t.key, i + 1))),
    known,
  );
  const typeOf = typeFinder(w, types, known);

  const fields = w.fields.map((wish, i): FieldSlot => {
    const wished = itemLabel(wish.label, wish.key, i + 1);
    const ownerId = typeOf.id(wish.owner);
    const parent = typeOf.slot(wish.owner)?.key;
    return {
      ...slotOf(keys.fields[i] as string, wished),
      source: 'typeId' in wish.owner ? `id ${wish.owner.typeId}` : `new ${wish.owner.newType}`,
      name: nameKey(wished),
      wanted: wantedField(wish, ownerId ?? '', wish.target && typeOf.id(wish.target)),
      ...(ownerId === undefined ? {} : { ownerId }),
      ...(parent === undefined ? {} : { parent }),
    };
  });
  /** The fields as their items would create them. */
  const made = new Map<string, FieldBody>();
  for (const { objectId, label, wanted } of fields) {
    const { typeId, type, targetTypeId } = wanted;
    const options = wanted.options.map((o) => ({ id: '', label: { en: o.label } }));
    made.set(objectId, {
      typeId,
      type,
      name: { en: label },
      order: 0,
      ...(targetTypeId === undefined ? {} : { targetTypeId }),
      ...(options.length === 0 ? {} : { options }),
    });
  }
  const bodyOf = (id: string) => known.fields.get(id) ?? made.get(id);

  const options = w.options.map((wish, i): OptionsSlot => {
    const body = known.fields.get(wish.fieldId);
    const visible = body?.typeId === wish.typeId && known.types.has(wish.typeId) ? body : undefined;
    const name = visible?.name;
    const label = name && Object.hasOwn(name, w.language) ? name[w.language] : name?.en;
    return {
      ...slotOf(keys.options[i] as string, itemLabel(label ?? '', wish.key, i + 1), wish.fieldId),
      // Not the one the item had: with a new plan the same key can name another field.
      objectId: wish.fieldId,
      fieldId: wish.fieldId,
      wanted: wantedOptions(wish.options),
      ...(visible && (visible.type === 'choice' || visible.type === 'multiChoice')
        ? { field: visible }
        : {}),
    };
  });

  const matching = matchFields(known, fields, options, bodyOf);

  // The ids of the options.
  const fieldOf = (i: number): string | undefined => {
    const [slot, match] = [fields[i] as FieldSlot, matching.fields[i] as Match];
    return match.choice === 'create'
      ? slot.objectId
      : match.choice === 'map'
        ? match.mapTo
        : undefined;
  };
  const uses: Use[] = [];
  for (const [i, { was, wanted }] of fields.entries()) {
    const fieldId = fieldOf(i);
    if (matching.fields[i]?.adds && fieldId !== undefined) {
      uses.push({ ...(was ? { was } : {}), fieldId, options: wanted.options });
    }
  }
  for (const [i, { was, wanted, fieldId }] of options.entries()) {
    if (matching.options[i]?.adds) uses.push({ ...(was ? { was } : {}), fieldId, options: wanted });
  }
  const idFor = idKeeper(uses, known, newId);
  const maker = new Map(fields.map((f) => [f.objectId, f]));
  /** Of a field: the options it has or is created with, and those with what the items add. */
  const plans = new Map<string, { base: FieldOption[]; all: FieldOption[] }>();
  const planOf = (id: string) =>
    getOr(plans, id, () => {
      const live = known.fields.get(id);
      const own = live ? [] : (maker.get(id)?.wanted.options ?? []);
      const base = live?.options ?? stored(planOptions(own, [], idFor(id)).added);
      return { base, all: [...base] };
    });
  const idsOf = (fieldId: string, wanted: readonly WantedOption[], adds: boolean) => {
    const plan = planOf(fieldId);
    if (adds) {
      const { optionIds, added } = planOptions(wanted, plan.all, idFor(fieldId));
      plan.all.push(...stored(added));
      return optionIds;
    }
    const { optionIds } = planOptions(wanted, plan.base, () => '');
    return Object.fromEntries(Object.entries(optionIds).filter(([, id]) => id !== ''));
  };

  const out: SetupItem[] = types.map(({ key, label, plural, objectId, choice }) => ({
    key,
    kind: 'type',
    label,
    detail: plural,
    objectId,
    ...choice,
    notes: choice.choice === 'create' ? ['needs_roles_grant'] : [],
  }));

  for (const [i, slot] of fields.entries()) {
    const { adds, ...choice } = matching.fields[i] as Match;
    const { wanted } = slot;
    const fieldId = fieldOf(i);
    const body = fieldId === undefined ? undefined : bodyOf(fieldId);
    const hasOptions = wanted.options.length > 0 && body?.options !== undefined;
    const optionIds =
      hasOptions && fieldId !== undefined ? idsOf(fieldId, wanted.options, adds) : undefined;
    const missing =
      hasOptions && fieldId !== undefined && choice.choice === 'map' && adds
        ? lacking(wanted.options, planOf(fieldId).base)
        : [];
    if (missing.length > 0) choice.order ??= 'last';
    out.push({
      key: slot.key,
      kind: 'field',
      ...(slot.parent === undefined ? {} : { parent: slot.parent }),
      label: slot.label,
      detail: labelList(missing) || (choice.choice === 'map' && body ? body.type : wanted.type),
      objectId: slot.objectId,
      ...(optionIds === undefined ? {} : { optionIds }),
      ...choice,
      notes: fieldNotes(slot, choice, known, matching),
    });
  }

  for (const [i, slot] of options.entries()) {
    const { adds, ...choice } = matching.options[i] as Match;
    const { field, fieldId, wanted } = slot;
    const missing = field ? lacking(wanted, field.options ?? []) : [];
    const asks = choice.choice !== 'map' || choice.order !== undefined;
    out.push({
      key: slot.key,
      kind: 'options',
      label: slot.label,
      detail: asks ? labelList(missing) : '',
      objectId: slot.objectId,
      ...(field === undefined || choice.choice === 'leave'
        ? {}
        : { optionIds: idsOf(fieldId, wanted, adds) }),
      ...choice,
      notes: asks && !adds && matching.crowded(slot) ? ['too_many_options'] : [],
    });
  }

  const look = wantedLook(w);
  if (look) {
    const slot = slotOf('look', itemLabel(look.appName ?? '', 'look', 1));
    out.push({
      key: slot.key,
      kind: 'look',
      label: slot.label,
      detail: Object.keys(look).join(', '),
      objectId: slot.objectId,
      ...(slot.set ?? (known.theme === undefined ? CREATE : mapped(known.theme))),
      notes: [],
    });
  }
  return inOrder(out, had);
}

const stored = (added: readonly { id: string; label: string }[]): FieldOption[] =>
  added.map(({ id, label }) => ({ id, label: { en: label } }));

const labelList = (options: readonly WantedOption[]): string =>
  cleanLabel(options.map((o) => o.label).join(', '), DETAIL_MAX);

function fieldNotes(slot: FieldSlot, c: Choice, known: Known, matching: Matching): SetupNote[] {
  const { wanted, name, ownerId } = slot;
  const notes = [...wanted.notes];
  if (ownerId === undefined || c.choice === 'leave') return notes;
  const used = c.choice === 'map' ? known.fields.get(c.mapTo ?? '') : undefined;
  if (used && nameKeys(used.name).has(name)) return notes;
  const wider = widerType(wanted.type);
  const fitting = [wanted.type, ...(wider ? [wider] : [])]
    .map((type) => known.byLabel.get(place({ ...wanted, type }, name))?.length ?? 0)
    .reduce((a, b) => a + b, 0);
  if ((known.sameName.get(named(ownerId, name)) ?? 0) > fitting) notes.push('other_type_exists');
  if (matching.full(slot)) notes.push('too_many_options');
  return notes;
}

const KINDS: readonly SetupItem['kind'][] = ['type', 'field', 'options', 'look'];

/** The items in the order they had; a new one after the last item of its kind or an earlier one. */
function inOrder(made: readonly SetupItem[], had: ReadonlyMap<string, SetupItem>): SetupItem[] {
  const byKey = new Map(made.map((item) => [item.key, item]));
  const old = [...had.keys()].flatMap((key) => byKey.get(key) ?? []);
  const fresh = made.filter((item) => !had.has(item.key));
  const out: SetupItem[] = [];
  let from = 0;
  for (const kind of KINDS) {
    const rank = KINDS.indexOf(kind);
    const to = Math.max(from, old.findLastIndex((o) => KINDS.indexOf(o.kind) <= rank) + 1);
    out.push(...old.slice(from, to), ...fresh.filter((item) => item.kind === kind));
    from = to;
  }
  return out;
}
