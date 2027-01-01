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
import {
  canHold,
  closingPick,
  fitsRole,
  type HintFields,
  hintFields,
  onePipeline,
  PIPELINE,
  type PickOption,
  type SharedRole,
  type StageField,
  type StageUse,
  sharedRole,
  sharedStages,
  wantedByRole,
} from './stages.ts';
import type {
  SetupItem,
  SetupNote,
  TemplateHints,
  Wishes,
  WishField,
  WishOption,
} from './types.ts';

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
  /** Those with the key of the pipeline field, whatever they are called. */
  pipelines: Index;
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
    pipelines: new Map(),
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
    if (usable && keyName(key) === PIPELINE) push(known.pipelines, place(body, PIPELINE), id);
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
  /** The options as the wish has them. */
  wished: readonly WishOption[];
  parent?: string;
  /** The wishes of one role and one record type share a field. */
  role?: SharedRole;
  pipeline: boolean;
  /** Proposed as `leave`: a field for one pipeline. */
  idle: boolean;
}

interface OptionsSlot extends Slot {
  fieldId: string;
  /** Absent when the field is unknown or has no options. */
  field?: FieldBody;
  wanted: WantedOption[];
  /** The options as the wish has them. */
  wished: readonly WishOption[];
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

/** By this, wishes of one role and one record type share a field. */
const groupKey = ({ role, ownerId }: Pick<FieldSlot, 'role' | 'ownerId'>): string =>
  named(ownerId ?? '', role ?? '');

/** The wishes of one role and one record type. */
interface Group {
  role: SharedRole;
  ownerId: string;
  members: number[];
}

/** What is only known after all wishes were matched; then they are matched again with it. */
interface Findings {
  /** Wishes that get a field of their own although others of their role share one. */
  alone: Set<FieldSlot>;
  /** Wishes without the role that use the field of the stage: what they hold are stages too. */
  guests: Set<FieldSlot>;
  /** Options that had no room in the field of the stage: left out, so no stage meets them. */
  idle: Set<OptionsSlot>;
  /**
   * By `place`: how many new fields the wishes of that type and name need, besides those a person
   * asked for. Only where it matters: where a wish uses a field of another type or label.
   */
  needed: Map<string, number>;
  /** By `place`: where `needed` was too high and was lowered. It does not grow there again. */
  capped: Set<string>;
}

/** The choices of all fields and options, with the state they were made in. */
class Matching {
  readonly fields: Match[] = [];
  readonly options: Match[] = [];
  /** Wishes with no room in the field they were to share: the matching has no choice for them. */
  readonly crowdedOut: FieldSlot[] = [];
  /** The field each group uses. */
  private readonly shared = new Map<string, string>();
  /** Of the first wish of a group: the fields the person gave the others, which it may use too. */
  private readonly mine = new Map<FieldSlot, Set<string>>();
  /** The groups whose first wish is still to be matched, by that wish. */
  private readonly waiting = new Map<number, Group>();
  private readonly picks = new Map<string, { all: PickOption; field: StageField } | undefined>();
  private readonly created: Index = new Map();
  /** Those of `created` that count as existing: the ones `needed` tells of, and those a person asked for. */
  private readonly early: Index = new Map();
  private readonly made = new Map<string, number>();
  /** The wishes whose fields `needed` had created early. */
  private readonly firsts: number[] = [];
  /** The wishes matched by their name, and those of them with a field of another type or label. */
  private open: readonly number[] = [];
  private readonly loose = new Set<number>();
  private readonly sources = new Map<string, Source>();
  private readonly have = new Map<string, OptionLabels>();

  constructor(
    private readonly known: Known,
    private readonly slots: readonly FieldSlot[],
    private readonly wishes: readonly OptionsSlot[],
    private readonly bodyOf: (id: string) => FieldBody | undefined,
    private readonly hints: HintFields,
    /** Items whose chosen field is gone or belongs to another type. */
    private readonly voided: ReadonlySet<FieldSlot>,
    private readonly found: Findings,
  ) {
    for (const [i, slot] of slots.entries()) {
      const set = this.setOf(slot);
      if (set !== undefined) this.fields[i] = this.chosen(slot, set);
    }
    for (const [i, wish] of wishes.entries()) {
      if (wish.set !== undefined) this.options[i] = this.settle(wish, wish.set);
    }
    this.open = this.share();
    this.rounds();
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
    return wish.field !== undefined && (this.found.idle.has(wish) || !this.roomFor(wish));
  }

  /** Whether the wish has another field than the others of its role, and no room in theirs. */
  crowdedOff(i: number): boolean {
    const slot = this.slots[i] as FieldSlot;
    const shared = this.shared.get(groupKey(slot));
    const own = this.fieldOf(i);
    return shared !== undefined && own !== undefined && own !== shared && !this.fits(slot, shared);
  }

  /** Whether the item uses an existing or shared field that can hold its role. */
  byRole(i: number): boolean {
    const { role } = this.slots[i] as FieldSlot;
    if (role === undefined || this.fields[i]?.choice !== 'map') return false;
    const body = this.bodyOf(this.fieldOf(i) ?? '');
    return body !== undefined && canHold(role, body);
  }

  /**
   * Won to won and lost to lost, in the field a template names for the stage. An item that adds
   * nothing cannot meet another one's new option, so there its own outcome is enough.
   */
  pickOf(slot: FieldSlot | OptionsSlot, fieldId: string, adds = true): PickOption | undefined {
    if (!('fieldId' in slot) && slot.role !== 'stage' && !this.found.guests.has(slot)) {
      return undefined;
    }
    if (!this.picks.has(fieldId)) this.picks.set(fieldId, this.closing(fieldId));
    const pick = this.picks.get(fieldId);
    if (pick === undefined || adds) return pick?.all;
    const own = closingPick(pick.field, [slot.wished]);
    return (o) => pick.all(o) ?? own(o);
  }

  /** The wished options that are found, or added, by their label. */
  labelled(slot: FieldSlot | OptionsSlot, fieldId: string): readonly WantedOption[] {
    const options = 'fieldId' in slot ? slot.wanted : slot.wanted.options;
    const pick = this.pickOf(slot, fieldId);
    return pick ? options.filter((o) => pick(o) === undefined) : options;
  }

  private closing(fieldId: string) {
    const typeId = this.known.fields.get(fieldId)?.typeId;
    const field = this.hints.stage.get(typeId ?? '');
    if (field?.fieldId !== fieldId) return undefined;
    const fields = this.slots.filter((s) => {
      if (s.ownerId !== typeId || this.found.alone.has(s)) return false;
      if (s.role !== 'stage') return this.found.guests.has(s);
      const set = this.setOf(s);
      return set === undefined || (set.choice === 'map' && set.mapTo === fieldId);
    });
    const options = this.wishes.filter(
      (o) => o.fieldId === fieldId && o.set?.choice !== 'leave' && !this.found.idle.has(o),
    );
    const wished = [...fields, ...options].map((s) => s.wished);
    return { all: closingPick(field, wished), field };
  }

  private setOf(slot: FieldSlot): Choice | undefined {
    return this.voided.has(slot) ? undefined : slot.set;
  }

  /** The field a template names for the role. */
  private hinted(role: SharedRole | undefined, ownerId = ''): string | undefined {
    return role === 'stage'
      ? this.hints.stage.get(ownerId)?.fieldId
      : role === 'tags'
        ? this.hints.tags.get(ownerId)
        : undefined;
  }

  /**
   * Gives the wishes of a role their one field: the one a template names, else that of the first
   * wish with options. Returns the wishes that are matched like any other, that first one included.
   */
  private share(): number[] {
    const groups = new Map<string, Group>();
    for (const [i, slot] of this.slots.entries()) {
      const { role, ownerId } = slot;
      if (role === undefined || ownerId === undefined) continue;
      getOr(groups, groupKey(slot), () => ({ role, ownerId, members: [] })).members.push(i);
    }
    const kept = new Set<number>();
    for (const group of groups.values()) {
      const hinted = this.hinted(group.role, group.ownerId);
      if (hinted !== undefined) {
        this.join(group, hinted);
        continue;
      }
      const first = this.leader(group);
      if (first === undefined) {
        for (const i of group.members) kept.add(i);
      } else if (this.fields[first] !== undefined) {
        this.join(group, this.fieldOf(first) as string);
      } else {
        this.waiting.set(first, group);
        const used = group.members.flatMap((i) => this.fieldOf(i) ?? []);
        this.mine.set(this.slots[first] as FieldSlot, new Set(used));
        kept.add(first);
      }
    }
    return [...this.slots.keys()].filter((i) => {
      const slot = this.slots[i] as FieldSlot;
      if (this.fields[i] !== undefined) return false;
      return (
        slot.role === undefined ||
        kept.has(i) ||
        slot.ownerId === undefined ||
        this.found.alone.has(slot)
      );
    });
  }

  /** The wish whose field the others of its group use. */
  private leader({ role, members }: Group): number | undefined {
    const first = members.find((i) => this.leads(i, role));
    if (first === undefined || this.fields[first] === undefined) return first;
    // The person gave it the field another one is to create: then that one goes first.
    const id = this.fieldOf(first);
    const maker = members.find((i) => this.slots[i]?.objectId === id);
    return maker !== undefined && this.fields[maker] === undefined && this.leads(maker, role)
      ? maker
      : first;
  }

  /** Whether a wish has, or will get, a field that the others of its role can use. */
  private leads(i: number, role: SharedRole): boolean {
    const slot = this.slots[i] as FieldSlot;
    if (this.found.alone.has(slot)) return false;
    if (this.fields[i] === undefined) return slot.wanted.options.length > 0;
    const body = this.bodyOf(this.fieldOf(i) ?? '');
    return body !== undefined && canHold(role, body);
  }

  /** The field an item with a choice uses; one that is left out may still name the field it had. */
  fieldOf(i: number): string | undefined {
    const match = this.fields[i];
    if (match?.choice === 'create') return this.slots[i]?.objectId;
    return match?.choice === 'map' ? match.mapTo : undefined;
  }

  private join(group: Group, fieldId: string): void {
    this.shared.set(groupKey(group), fieldId);
    for (const i of group.members) {
      const slot = this.slots[i] as FieldSlot;
      if (this.found.alone.has(slot)) this.source(slot).taken.add(fieldId);
      else if (this.fields[i] !== undefined) continue;
      else if (this.fits(slot, fieldId)) {
        this.fields[i] = this.take(slot, fieldId, mapped(fieldId), true);
      } else this.crowdedOut.push(slot);
    }
  }

  /** The choice of a wish that was matched by its name; the others of its group follow it. */
  private settled(i: number, match: Match): void {
    this.fields[i] = match;
    const group = this.waiting.get(i);
    if (group) this.join(group, this.fieldOf(i) as string);
  }

  private chosen(slot: FieldSlot, set: Choice): Match {
    if (set.choice === 'leave') return { ...set, adds: false };
    if (set.choice === 'create') return this.take(slot, slot.objectId, set, true);
    const id = set.mapTo as string;
    return this.take(slot, id, set, set.order !== undefined && this.fits(slot, id));
  }

  private rounds(): void {
    const { byLabel, byKey, pipelines } = this.known;
    let left = this.open.filter((i) => {
      const { ownerId, idle } = this.slots[i] as FieldSlot;
      if (ownerId !== undefined && !idle) return true;
      this.fields[i] = { ...LEAVE, adds: false };
      return false;
    });
    /** Before this place the fields a person asked for are in `early`. */
    let seen = 0;
    for (const [index, wide] of [
      [byLabel, false],
      [byLabel, true],
      [byKey, false],
      [byKey, true],
      [pipelines, false],
    ] as const) {
      left = left.filter((i) => {
        const slot = this.slots[i] as FieldSlot;
        if (index === byKey && !keyKeeps(slot.name)) return true;
        if (index === pipelines && !slot.pipeline) return true;
        const type = wide ? widerType(slot.wanted.type) : slot.wanted.type;
        const name = index === pipelines ? PIPELINE : slot.name;
        const exact = index === byLabel && !wide;
        for (; exact && seen < i; seen++) {
          const at = this.askedFor(seen);
          if (at !== undefined && this.found.needed.has(at)) {
            push(this.early, at, (this.slots[seen] as FieldSlot).objectId);
          }
        }
        const id =
          (type && this.find(slot, index, type, name)) ??
          (exact ? this.find(slot, this.early, slot.wanted.type) : undefined);
        if (id === undefined) return !(exact && this.createsEarly(i, slot));
        if (!exact) this.loose.add(i);
        this.settled(i, this.take(slot, id, mapped(id), true));
        return false;
      });
    }
    // The wider types first: their fields also hold the values of the narrower ones, whichever wish
    // comes first. Within a type in the order of the wishes: only a field that an earlier wish
    // creates is used again.
    const last = new Set(left);
    const order = [...this.slots.keys()].sort(
      (a, b) => narrowness(this.slots[a] as FieldSlot) - narrowness(this.slots[b] as FieldSlot),
    );
    for (const i of order) {
      const slot = this.slots[i] as FieldSlot;
      if (last.has(i)) {
        const wider = widerType(slot.wanted.type);
        const same = this.find(slot, this.created, slot.wanted.type);
        const id = same ?? (wider && this.find(slot, this.created, wider));
        if (id !== same) this.loose.add(i);
        this.settled(
          i,
          id === undefined
            ? this.take(slot, slot.objectId, CREATE, true)
            : this.take(slot, id, mapped(id), true),
        );
      }
      if (this.creates(i) && slot.ownerId !== undefined) {
        for (const name of new Set([slot.name, nameKey(slot.label)])) {
          push(this.created, place(slot.wanted, name), slot.objectId);
        }
      }
    }
  }

  /**
   * The next run finds the fields this one creates by label and type, before a wider field and
   * before one found by its key. So who creates the ones that are needed anyway is settled as early:
   * else two wishes of one name would change places then, and their options with them.
   */
  private createsEarly(i: number, slot: FieldSlot): boolean {
    const at = place(slot.wanted, slot.name);
    const made = this.made.get(at) ?? 0;
    if (made >= (this.found.needed.get(at) ?? 0)) return false;
    this.made.set(at, made + 1);
    this.firsts.push(i);
    push(this.early, at, slot.objectId);
    this.settled(i, this.take(slot, slot.objectId, CREATE, true));
    return true;
  }

  /** Where a field stands that the person asked for: under the label it will have. */
  private askedFor(i: number): string | undefined {
    const slot = this.slots[i] as FieldSlot;
    return this.setOf(slot)?.choice === 'create' && slot.ownerId !== undefined
      ? place(slot.wanted, nameKey(slot.label))
      : undefined;
  }

  /** Adds what this matching found out; whether that can change it. */
  learn(): boolean {
    const { alone, guests, idle, needed, capped } = this.found;
    for (const slot of this.crowdedOut) alone.add(slot);
    if (this.crowdedOut.length > 0) return true;
    const before = guests.size + idle.size;
    for (const [i, slot] of this.slots.entries()) {
      const field = this.hints.stage.get(slot.ownerId ?? '');
      if (slot.role !== 'stage' && field && this.fieldOf(i) === field.fieldId) guests.add(slot);
    }
    for (const [i, wish] of this.wishes.entries()) {
      if (this.hints.stage.get(wish.field?.typeId ?? '')?.fieldId !== wish.fieldId) continue;
      if (wish.set === undefined && this.options[i]?.choice === 'leave') idle.add(wish);
    }
    let more = guests.size + idle.size > before;
    const count = new Map<string, number>();
    for (const i of this.open) {
      const { wanted, name } = this.slots[i] as FieldSlot;
      const at = place(wanted, name);
      if (this.creates(i)) count.set(at, (count.get(at) ?? 0) + 1);
    }
    for (const i of this.slots.keys()) {
      const at = this.askedFor(i);
      if (at !== undefined) count.set(at, count.get(at) ?? 0);
    }
    for (const i of this.loose) {
      const { wanted, name } = this.slots[i] as FieldSlot;
      const at = place(wanted, name);
      const now = count.get(at);
      if (now === undefined || capped.has(at) || now <= (needed.get(at) ?? -1)) continue;
      needed.set(at, now);
      more = true;
    }
    return more || this.lower();
  }

  /**
   * Whether fields were created early that nobody needs, and lowers `needed` by them. Two types that
   * fit into one wider type are counted while both still use its fields; when the wishes of one get
   * fields of their own, those of the other find more room than was counted.
   */
  private lower(): boolean {
    const { needed, capped } = this.found;
    if (this.firsts.length === 0) return false;
    const users = new Map<string, Source[]>();
    for (const [i, slot] of this.slots.entries()) {
      const id = this.fieldOf(i);
      if (id !== undefined) getOr(users, id, () => []).push(this.source(slot));
    }
    let lowered = false;
    for (const i of this.firsts) {
      const slot = this.slots[i] as FieldSlot;
      const all = users.get(slot.objectId) ?? [];
      const id = this.elsewhere(slot, all);
      if (id === undefined) continue;
      // So that no other wish counts on the same field; the next matching starts without this.
      for (const { taken } of all) taken.add(id);
      const at = place(slot.wanted, slot.name);
      needed.set(at, (needed.get(at) ?? 1) - 1);
      capped.add(at);
      lowered = true;
    }
    return lowered;
  }

  /** A field of the wider type with the wish's name that could hold what all `users` of its own have. */
  private elsewhere(slot: FieldSlot, users: readonly Source[]): string | undefined {
    const type = widerType(slot.wanted.type);
    if (type === undefined) return undefined;
    const at = place({ ...slot.wanted, type }, slot.name);
    const free = (id: string): boolean =>
      !users.some(({ taken }) => taken.has(id)) && this.fits(slot, id);
    return this.known.byLabel.get(at)?.find(free) ?? this.created.get(at)?.find(free);
  }

  private source(slot: FieldSlot): Source {
    return getOr(this.sources, slot.source, () => ({ taken: new Set(), from: new Map() }));
  }

  /** The first field of a type with the wish's name that its source does not use and that fits. */
  private find(
    slot: FieldSlot,
    index: Index,
    type: FieldBody['type'],
    name = slot.name,
  ): string | undefined {
    const ids = index.get(place({ ...slot.wanted, type }, name));
    if (ids === undefined) return undefined;
    const { taken, from } = this.source(slot);
    const mine = this.mine.get(slot);
    if (mine) return ids.find((id) => (mine.has(id) || !taken.has(id)) && this.fits(slot, id));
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
    if (body === undefined) return false;
    const wanted = slot.role
      ? { ...slot.wanted, options: [...this.labelled(slot, id)] }
      : slot.wanted;
    return fitsRole(slot.role, wanted, body, this.labels(id));
  }

  private take(slot: FieldSlot, id: string, choice: Choice, adds: boolean): Match {
    this.source(slot).taken.add(id);
    if (adds) this.add(id, this.labelled(slot, id));
    return { ...choice, adds };
  }

  /** The options of a field with those that are added so far. */
  private labels(id: string): OptionLabels {
    return getOr(this.have, id, () => optionLabels(this.bodyOf(id) ?? {}));
  }

  private add(id: string, options: readonly WantedOption[]): void {
    if (options.length === 0) return;
    const have = this.labels(id);
    for (const option of options) {
      const key = labelKey(option.label);
      if (have.labels.has(key)) continue;
      have.labels.add(key);
      have.room--;
    }
  }

  private roomFor(wish: OptionsSlot): boolean {
    return hasRoom(this.labelled(wish, wish.fieldId), this.labels(wish.fieldId));
  }

  private propose(wish: OptionsSlot): Choice {
    if (this.found.idle.has(wish) || wish.field === undefined || !this.roomFor(wish)) return LEAVE;
    // Compared with what exists, not with what other items add: each item says what it needs.
    return lacking(this.labelled(wish, wish.fieldId), wish.field.options ?? []).length > 0
      ? { choice: 'create', order: 'last' }
      : mapped(wish.fieldId);
  }

  private settle(wish: OptionsSlot, choice: Choice): Match {
    const adds =
      wish.field !== undefined &&
      // `setupOps` refuses another `mapTo`: such an item takes no room from the others.
      (choice.choice === 'create' ||
        (choice.choice === 'map' && choice.order !== undefined && choice.mapTo === wish.fieldId)) &&
      this.roomFor(wish);
    if (adds) this.add(wish.fieldId, this.labelled(wish, wish.fieldId));
    return { ...choice, adds };
  }
}

/** How many wider types a wish could go into: none for a long text, one for a text, two for a phone. */
function narrowness({ wanted }: FieldSlot): number {
  let steps = 0;
  for (let type = widerType(wanted.type); type !== undefined; type = widerType(type)) steps++;
  return steps;
}

/** The wished options a field does not have. */
function lacking(wished: readonly WantedOption[], existing: readonly FieldOption[]) {
  if (wished.length === 0) return [];
  const { labels } = optionLabels({ options: [...existing] });
  return wished.filter((o) => !labels.has(labelKey(o.label)));
}

/**
 * Matches fields and options. A chosen `map` is void, and matched as any other, when its field is
 * gone or not of the type its owner now is. Whether another item still creates the field it names
 * is only known afterwards, so then all is matched again: at most three times. The same goes for
 * what `Findings` tells: a wish that finds no room in the field its role shares is matched in its
 * place among the ordinary ones. It ends, as `Findings` only grows; only `needed` is lowered where it
 * was too high, and does not grow there again.
 */
function matchFields(
  known: Known,
  slots: readonly FieldSlot[],
  wishes: readonly OptionsSlot[],
  bodyOf: (id: string) => FieldBody | undefined,
  hints: HintFields,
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
  const nothing = (): Findings => ({
    alone: new Set(),
    guests: new Set(),
    idle: new Set(),
    needed: new Map(),
    capped: new Set(),
  });
  let found = nothing();
  for (let pass = 1; ; ) {
    const matching = new Matching(known, slots, wishes, bodyOf, hints, voided, found);
    if (matching.learn()) continue;
    const lost = unsure.filter(([slot, i]) => !voided.has(slot) && !matching.creates(i));
    if (lost.length === 0) return matching;
    for (const [slot] of pass === 1 ? lost : unsure) voided.add(slot);
    found = nothing();
    pass++;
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
  hints: TemplateHints,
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
    const wanted = wantedByRole(wish, ownerId ?? '', wish.target && typeOf.id(wish.target));
    const role = sharedRole(wish.role, wanted);
    return {
      ...slotOf(keys.fields[i] as string, wished),
      source: 'typeId' in wish.owner ? `id ${wish.owner.typeId}` : `new ${wish.owner.newType}`,
      name: nameKey(wished),
      wanted,
      wished: wish.options ?? [],
      pipeline: wish.role === 'pipeline',
      idle: onePipeline(wish),
      ...(role === undefined ? {} : { role }),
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
      wished: wish.options,
      ...(visible && (visible.type === 'choice' || visible.type === 'multiChoice')
        ? { field: visible }
        : {}),
    };
  });

  const matching = matchFields(known, fields, options, bodyOf, hintFields(live, hints));

  // The ids of the options.
  const uses: Use[] = [];
  for (const [i, { was, wanted }] of fields.entries()) {
    const fieldId = matching.fieldOf(i);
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
  /** The wished stages by the item that has them. */
  const stages: { notes: SetupNote[]; use: StageUse }[] = [];
  const idsOf = (
    fieldId: string,
    wanted: readonly WantedOption[],
    adds: boolean,
    pick: PickOption | undefined,
  ) => {
    const plan = planOf(fieldId);
    if (adds) {
      const { optionIds, added } = planOptions(wanted, plan.all, idFor(fieldId), pick);
      plan.all.push(...stored(added));
      return optionIds;
    }
    const { optionIds } = planOptions(wanted, plan.base, () => '', pick);
    return Object.fromEntries(Object.entries(optionIds).filter(([, id]) => id !== ''));
  };

  /** Of the options an item adds: those without a name, and the names the person gave. */
  const namesIn = (
    { wished }: FieldSlot | OptionsSlot,
    wanted: readonly WantedOption[],
    optionIds: SetupItem['optionIds'],
    adds: boolean,
  ): SetupItem['optionNames'] => {
    if (!adds || optionIds === undefined) return undefined;
    const ids = new Map(Object.entries(optionIds));
    // What is published already has its name.
    const isOpen = (o: WantedOption) => o.open && !known.optionIds.has(ids.get(o.key) ?? '');
    const open = new Set(wanted.filter(isOpen).flatMap(({ keys: all }) => all));
    const names = wished.flatMap(({ key, label, given, open: isId }): [string, string | null][] =>
      isId && open.has(key) ? [[key, null]] : given ? [[key, label]] : [],
    );
    return names.length > 0 ? Object.fromEntries(names) : undefined;
  };

  const stageUse = (
    fieldId: string,
    wished: readonly WishOption[],
    wanted: readonly WantedOption[],
    adds: boolean,
  ): StageUse => {
    const { all, base } = planOf(fieldId);
    return { fieldId, wished, wanted, options: adds ? [...all] : base };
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
    const fieldId = matching.fieldOf(i);
    const body = fieldId === undefined ? undefined : bodyOf(fieldId);
    const hasOptions = wanted.options.length > 0 && body?.options !== undefined;
    const optionIds =
      hasOptions && fieldId !== undefined
        ? idsOf(fieldId, wanted.options, adds, matching.pickOf(slot, fieldId, adds))
        : undefined;
    const missing =
      hasOptions && fieldId !== undefined && choice.choice === 'map' && adds
        ? lacking(matching.labelled(slot, fieldId), planOf(fieldId).base)
        : [];
    if (missing.length > 0) choice.order ??= 'last';
    const optionNames = namesIn(slot, wanted.options, optionIds, adds);
    const notes = [...fieldNotes(i, slot, choice, known, matching), ...openNote(optionNames)];
    if (slot.role === 'stage' && optionIds !== undefined && fieldId !== undefined) {
      stages.push({ notes, use: stageUse(fieldId, slot.wished, wanted.options, adds) });
    }
    out.push({
      key: slot.key,
      kind: 'field',
      ...(slot.parent === undefined ? {} : { parent: slot.parent }),
      label: slot.label,
      detail: labelList(missing) || (choice.choice === 'map' && body ? body.type : wanted.type),
      objectId: slot.objectId,
      ...(optionIds === undefined ? {} : { optionIds }),
      ...(optionNames === undefined ? {} : { optionNames }),
      ...choice,
      notes,
    });
  }

  for (const [i, slot] of options.entries()) {
    const { adds, ...choice } = matching.options[i] as Match;
    const { field, fieldId, wanted } = slot;
    const pick = matching.pickOf(slot, fieldId, adds);
    const missing = field ? lacking(matching.labelled(slot, fieldId), field.options ?? []) : [];
    const asks = choice.choice !== 'map' || choice.order !== undefined;
    const used = field !== undefined && choice.choice !== 'leave';
    const optionIds = used ? idsOf(fieldId, wanted, adds, pick) : undefined;
    const optionNames = namesIn(slot, wanted, optionIds, adds);
    const notes: SetupNote[] = asks && !adds && matching.crowded(slot) ? ['too_many_options'] : [];
    notes.push(...openNote(optionNames));
    if (used && pick) {
      stages.push({ notes, use: stageUse(fieldId, slot.wished, wanted, adds) });
    }
    out.push({
      key: slot.key,
      kind: 'options',
      label: slot.label,
      detail: asks ? labelList(missing) : '',
      objectId: slot.objectId,
      ...(optionIds === undefined ? {} : { optionIds }),
      ...(optionNames === undefined ? {} : { optionNames }),
      ...choice,
      notes,
    });
  }
  for (const [i, shared] of sharedStages(stages.map((s) => s.use)).entries()) {
    if (shared) stages[i]?.notes.push('shared_stage');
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

/** The names of options; an id is none. */
const labelList = (options: readonly WantedOption[]): string =>
  cleanLabel(options.flatMap((o) => (o.open ? [] : [o.label])).join(', '), DETAIL_MAX);

const openNote = (names: SetupItem['optionNames'] = {}): SetupNote[] =>
  Object.values(names).includes(null) ? ['names_open'] : [];

function fieldNotes(
  i: number,
  slot: FieldSlot,
  c: Choice,
  known: Known,
  matching: Matching,
): SetupNote[] {
  // A field that is used for its role is not compared by its name or type.
  const crowded: SetupNote[] = matching.crowdedOff(i) ? ['too_many_options'] : [];
  if (matching.byRole(i)) return crowded;
  const { wanted, name, ownerId } = slot;
  const notes = [...wanted.notes, ...crowded];
  if (ownerId === undefined || c.choice === 'leave') return notes;
  const used = c.choice === 'map' ? known.fields.get(c.mapTo ?? '') : undefined;
  if (used && nameKeys(used.name).has(name)) return notes;
  const wider = widerType(wanted.type);
  const fitting = [wanted.type, ...(wider ? [wider] : [])]
    .map((type) => known.byLabel.get(place({ ...wanted, type }, name))?.length ?? 0)
    .reduce((a, b) => a + b, 0);
  if ((known.sameName.get(named(ownerId, name)) ?? 0) > fitting) notes.push('other_type_exists');
  if (crowded.length === 0 && matching.full(slot)) notes.push('too_many_options');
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
