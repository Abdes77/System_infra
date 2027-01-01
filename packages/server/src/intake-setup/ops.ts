// The draft operations of a confirmed set-up (docs/design/part-40-settings.md P7, P10, 5.1): what the
// editors of the builder would send, with every rule read from the published configuration. So a call
// after a cut gives what is still missing, and a call on a complete result gives nothing. Pure.
//
// An update replaces a whole body: each starts from the published one, and no object gets two.
import {
  DRAFT_OPS_MAX,
  type DraftOp,
  type FeatureKey,
  type FieldBody,
  type FieldOption,
  GRANT_KEYS,
  type GrantKey,
  ID_PATTERN,
  type LiveObject,
  type RecordTypeBody,
  type RoleBody,
  TENANT_KEY_PREFIX,
} from '@erp/config';
import type { FieldTypeKey } from '@erp/records/model';
import {
  optionLabels,
  roomIn,
  type WantedField,
  type WantedOption,
  wantedOptions,
} from './fields.ts';
import { wantedLook } from './match.ts';
import { cleanLabel, itemLabel, labelKey, labelText, objectKey, wishKeys } from './names.ts';
import {
  baseName,
  canHold,
  fitsRole,
  type SharedRole,
  sharedRole,
  wantedByRole,
} from './stages.ts';
import type {
  SetupItem,
  SetupOps,
  SetupProblemCode,
  Wishes,
  WishField,
  WishType,
} from './types.ts';

/** The most bytes of one batch, as JSON in UTF-8: the API takes a request of 2 MB. */
const BATCH_BYTES = 1_000_000;
/** What the configuration takes as the id of an option (records.md §3.2). */
const OPTION_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Types that may label a record (records.md §3.2). */
const LABEL_TYPES: ReadonlySet<FieldTypeKey> = new Set(['text', 'email', 'phone', 'url']);

const allowAll = () => ({
  read: { allow: true as const },
  create: { allow: true as const },
  update: { allow: true as const },
  delete: { allow: true as const },
});

/** An operation with the item that asks for it. */
interface Step {
  op: DraftOp;
  /** The key of the first item that needs it. */
  item: string;
  kind: 'record_type' | 'role' | 'field' | 'theme';
  /** Whether it adds an entry to the workspace's own configuration. */
  entry: boolean;
}

/** A record type of the result; `body` is the published one, or the one that is added. */
interface TypePlace {
  key: string;
  body: RecordTypeBody;
  live: boolean;
}

/** A field that is used, with the options it has and those that are added. */
interface FieldPlace {
  id: string;
  body: FieldBody;
  /** Absent when this call creates it. */
  live?: LiveObject;
  options: readonly FieldOption[];
  added: FieldOption[];
  ids: Set<string>;
  /** The `labelKey` of every label. */
  labels: Set<string>;
  /** The added options: the `labelKey` by id. */
  fresh: Map<string, string>;
  first: boolean;
}

/** What a wished field asks for. */
interface Wanted {
  field: WantedField;
  role: SharedRole | undefined;
  /** Its target is left out: not when the options of a role make it a choice anyway. */
  lost: boolean;
}

/** An object to add: the item and what makes it. */
interface Added {
  item: string;
  id: string;
  key: string;
}

/** Whether an update of this object makes it an entry of the workspace's own configuration. */
const makesEntry = (o: LiveObject): boolean =>
  !o.key.startsWith(TENANT_KEY_PREFIX) && o.base === undefined;

const update = (o: LiveObject, body: unknown, item: string, kind: Step['kind']): Step => ({
  op: { op: 'update', id: o.id, body } as DraftOp,
  item,
  kind,
  entry: makesEntry(o),
});

/** The wishes of one kind by the key of their item. */
const byKey = <T>(
  keys: readonly string[],
  wishes: readonly T[],
): Map<string, { wish: T; n: number }> =>
  new Map(keys.map((key, i) => [key, { wish: wishes[i] as T, n: i + 1 }]));

class Setup {
  readonly problems = new Map<string, SetupProblemCode>();
  private readonly objects = new Map<string, LiveObject>();
  private readonly types = new Map<string, TypePlace>();
  private readonly roles: LiveObject<'role'>[] = [];
  private theme?: LiveObject<'theme'>;
  private readonly typeKeys = new Set<string>();
  /** By record type, hidden fields included. */
  private readonly fieldKeys = new Map<string, Set<string>>();
  private readonly lastOrder = new Map<string, number>();
  /** The ids of all options of all published fields. */
  private readonly optionIds = new Set<string>();

  /** The ids the `create` items have; an id serves one item. */
  private readonly made = new Set<string>();
  /** Where an option that is added goes: its field. */
  private readonly addedTo = new Map<string, string>();
  /** The record type of an item, or why it has none. */
  private readonly typeOf = new Map<string, { id: string } | { code: SetupProblemCode }>();
  /** The item of a wished type, by the wish's key. */
  private readonly typeItem = new Map<string, string>();
  private readonly fields = new Map<string, FieldPlace>();

  /** The record types with a `create` item, published or not. */
  private readonly newTypes: { id: string; item: string }[] = [];
  private readonly addTypes: Added[] = [];
  private readonly addFields: Added[] = [];
  /** By record type: the field that is to label its records. */
  private readonly labels = new Map<string, { fieldId: string; item: string }>();
  /** The published fields that get options, with the first item that adds one. */
  private readonly changed = new Map<FieldPlace, string>();
  private look?: Step;

  constructor(
    private readonly items: readonly SetupItem[],
    private readonly w: Wishes,
    live: readonly LiveObject[],
  ) {
    this.read(live);
    const keys = wishKeys(w);
    for (const [i, t] of w.types.entries()) {
      if (!this.typeItem.has(t.key)) this.typeItem.set(t.key, keys.types[i] as string);
    }
    this.readTypes(byKey(keys.types, w.types));
    this.readFields(byKey(keys.fields, w.fields), byKey(keys.options, w.options));
    this.readLook();
  }

  /** The operations in their order. */
  steps(): Step[] {
    return [
      ...this.typeSteps(),
      ...this.roleSteps(),
      ...this.fieldSteps(),
      ...this.labelSteps(),
      ...this.optionSteps(),
      ...(this.look ? [this.look] : []),
    ];
  }

  private read(live: readonly LiveObject[]): void {
    for (const o of live) {
      this.objects.set(o.id, o);
      if (o.kind === 'record_type') {
        this.types.set(o.id, { key: o.key, body: o.body, live: true });
        this.typeKeys.add(o.key);
      } else if (o.kind === 'field') {
        const { typeId, order, options } = o.body;
        this.keysOf(typeId).add(o.key);
        this.lastOrder.set(typeId, Math.max(this.lastOrder.get(typeId) ?? order, order));
        for (const option of options ?? []) this.optionIds.add(option.id);
      } else if (o.kind === 'role') {
        this.roles.push(o);
      } else if (o.kind === 'theme' && (this.theme === undefined || o.id < this.theme.id)) {
        this.theme = o;
      }
    }
  }

  private keysOf(typeId: string): Set<string> {
    let keys = this.fieldKeys.get(typeId);
    if (keys === undefined) {
      keys = new Set();
      this.fieldKeys.set(typeId, keys);
    }
    return keys;
  }

  /** The items of one kind that are to do something, in their order. */
  private active(...kinds: SetupItem['kind'][]): SetupItem[] {
    return this.items.filter(
      (i) => kinds.includes(i.kind) && (i.choice === 'create' || i.choice === 'map'),
    );
  }

  private fail(item: SetupItem, code: SetupProblemCode): void {
    this.problems.set(item.key, code);
  }

  /**
   * Whether a `create` item finds its object published already; `fits` tells whether an object is
   * the one it made. Undefined when the id serves something else, or is no id.
   */
  private published(item: SetupItem, fits: (o: LiveObject) => boolean): boolean | undefined {
    const o = this.objects.get(item.objectId);
    if (!ID_PATTERN.test(item.objectId) || this.made.has(item.objectId) || (o && !fits(o))) {
      this.fail(item, 'id_taken');
      return undefined;
    }
    this.made.add(item.objectId);
    return o !== undefined;
  }

  // ---------- types and roles ----------

  private readTypes(wishes: ReadonlyMap<string, { wish: WishType; n: number }>): void {
    const active = this.active('type');
    for (const item of active) {
      const found = wishes.get(item.key);
      if (found === undefined) this.fail(item, 'unknown_item');
      else if (item.choice === 'create') this.createType(item, found.wish, found.n);
    }
    // A type may be mapped to one that a later item creates.
    for (const item of active) {
      if (item.choice !== 'map' || this.problems.has(item.key)) continue;
      const id = item.mapTo;
      if (id !== undefined && this.types.has(id)) this.typeOf.set(item.key, { id });
      else {
        this.fail(item, id === undefined ? 'not_fitting' : 'unknown_type');
        if (id !== undefined) this.typeOf.set(item.key, { code: 'unknown_type' });
      }
    }
  }

  private createType(item: SetupItem, wish: WishType, n: number): void {
    const id = item.objectId;
    const published = this.published(item, (o) => o.kind === 'record_type');
    if (published === undefined) return;
    this.typeOf.set(item.key, { id });
    this.newTypes.push({ id, item: item.key });
    if (published) return;
    const wished = itemLabel(wish.label, wish.key, n);
    const label = cleanLabel(item.label) || wished;
    const plural = label === wished ? cleanLabel(wish.pluralLabel) || label : label;
    const key = objectKey(label, id, this.typeKeys, 'type');
    this.typeKeys.add(key);
    this.types.set(id, {
      key,
      body: {
        name: labelText(label, this.w.language),
        pluralName: labelText(plural, this.w.language),
        storage: 'json',
      },
      live: false,
    });
    this.addTypes.push({ item: item.key, id, key });
  }

  /** The record type an owner or a target names. */
  private resolve(ref: WishField['owner']): { id: string } | { code: SetupProblemCode } {
    if ('typeId' in ref) {
      return this.types.get(ref.typeId)?.live ? { id: ref.typeId } : { code: 'unknown_type' };
    }
    const item = this.typeItem.get(ref.newType);
    if (item === undefined) return { code: 'unknown_type' };
    return this.typeOf.get(item) ?? { code: 'parent_left' };
  }

  private typeSteps(): Step[] {
    return this.addTypes.map(({ item, id, key }) => ({
      op: {
        op: 'add',
        object: { id, kind: 'record_type', key, body: (this.types.get(id) as TypePlace).body },
      },
      item,
      kind: 'record_type',
      entry: true,
    }));
  }

  /** One update per role, with the rules of all new types it has none for. */
  private roleSteps(): Step[] {
    return this.roles.flatMap((role) => {
      if (role.body.grants.customize !== true) return [];
      const lacking = this.newTypes.filter(({ id }) => !Object.hasOwn(role.body.rules, id));
      const [first] = lacking;
      if (first === undefined) return [];
      const body: RoleBody = {
        ...role.body,
        rules: {
          ...role.body.rules,
          ...Object.fromEntries(lacking.map(({ id }) => [id, allowAll()])),
        },
      };
      return [update(role, body, first.item, 'role')];
    });
  }

  // ---------- fields and options ----------

  private readFields(
    fields: ReadonlyMap<string, { wish: WishField; n: number }>,
    options: ReadonlyMap<string, { wish: Wishes['options'][number] }>,
  ): void {
    const active = this.active('field', 'options');
    /** The field an item uses, and the options it needs there. */
    const uses = new Map<SetupItem, { place: FieldPlace; wanted: readonly WantedOption[] }>();
    const use = (item: SetupItem, place: FieldPlace | undefined, wanted: readonly WantedOption[]) =>
      place && uses.set(item, { place, wanted });
    const mapped: { item: SetupItem; wanted: Wanted }[] = [];
    for (const item of active) {
      if (item.kind === 'options') {
        const wish = options.get(item.key)?.wish;
        if (wish) use(item, this.optionsField(item, wish), wantedOptions(wish.options));
        else this.fail(item, 'unknown_item');
        continue;
      }
      const found = fields.get(item.key);
      if (found === undefined) {
        this.fail(item, 'unknown_item');
        continue;
      }
      const wanted = this.wanted(item, found.wish);
      if (wanted === undefined) continue;
      if (item.choice === 'map') mapped.push({ item, wanted });
      else use(item, this.createField(item, found.wish, found.n, wanted), wanted.field.options);
    }
    // Only now: a field may be one that a later item creates.
    for (const { item, wanted } of mapped) {
      use(item, this.mappedField(item, wanted), wanted.field.options);
    }
    const adds = ({ choice, order }: SetupItem) => choice === 'create' || order !== undefined;
    for (const item of active) {
      const used = uses.get(item);
      if (used && adds(item)) this.addOptions(item, used.place, used.wanted);
    }
    // Last: the options another item adds count too.
    for (const [item, { place, wanted }] of uses) {
      const ids = new Map(Object.entries(item.optionIds ?? {}));
      if (!adds(item)) {
        if (![...ids.values()].every((id) => place.ids.has(id))) this.fail(item, 'stale');
        continue;
      }
      // An id is no name for a new option. The field stays one that other items can use.
      const isOpen = (o: WantedOption) => o.open && !this.optionIds.has(ids.get(o.key) ?? '');
      if (!this.problems.has(item.key) && wanted.some(isOpen)) this.fail(item, 'names_open');
    }
  }

  /** What a wish asks for, where its owner and its target are now. */
  private wanted(item: SetupItem, wish: WishField): Wanted | undefined {
    const owner = this.resolve(wish.owner);
    if ('code' in owner) {
      this.fail(item, owner.code);
      return undefined;
    }
    // What the person confirmed as text stays text: its target may be a type hidden from them.
    const text = item.notes.includes('became_text');
    const target = wish.target && !text ? this.resolve(wish.target) : undefined;
    const field = wantedByRole(wish, owner.id, target && 'id' in target ? target.id : undefined);
    const refers = wish.type === 'reference' || wish.type === 'multiReference';
    return {
      field,
      role: sharedRole(wish.role, field),
      lost: refers && field.type === 'text' && target !== undefined && 'code' in target,
    };
  }

  private createField(
    item: SetupItem,
    wish: WishField,
    n: number,
    { field, lost }: Wanted,
  ): FieldPlace | undefined {
    if (lost) {
      this.fail(item, 'target_left');
      return undefined;
    }
    const { typeId, type, targetTypeId } = field;
    const id = item.objectId;
    const published = this.published(
      item,
      (o) => o.kind === 'field' && o.body.type === type && o.body.typeId === typeId,
    );
    if (published === undefined) return undefined;
    let place: FieldPlace | undefined;
    if (published) place = this.liveField(id);
    else {
      const label = cleanLabel(item.label) || itemLabel(wish.label, wish.key, n);
      const own: FieldPlace = {
        id,
        body: {
          typeId,
          type,
          name: labelText(label, this.w.language),
          order: (this.lastOrder.get(typeId) ?? 0) + 10,
          ...(targetTypeId === undefined ? {} : { targetTypeId }),
        },
        options: [],
        added: [],
        ids: new Set(),
        labels: new Set(),
        fresh: new Map(),
        first: false,
      };
      this.addOptions(item, own, field.options);
      if (this.problems.has(item.key)) return undefined;
      // Its own options are what the field has; those of other items stand before or after them.
      own.options = own.added;
      own.added = [];
      const keys = this.keysOf(typeId);
      const key = objectKey(baseName(wish, label), id, keys, 'field');
      keys.add(key);
      this.lastOrder.set(typeId, own.body.order);
      this.fields.set(id, own);
      this.addFields.push({ item: item.key, id, key });
      place = own;
    }
    const owner = this.types.get(typeId) as TypePlace;
    if (
      LABEL_TYPES.has(type) &&
      owner.key.startsWith(TENANT_KEY_PREFIX) &&
      owner.body.labelFieldId === undefined &&
      !this.labels.has(typeId)
    ) {
      this.labels.set(typeId, { fieldId: id, item: item.key });
    }
    return place;
  }

  private mappedField(item: SetupItem, { field, role, lost }: Wanted): FieldPlace | undefined {
    const place = this.fieldAt(item.mapTo);
    // Without its options: whether there is room for these is another question.
    const wanted = { ...field, options: [] };
    if (lost && !(place && role && canHold(role, place.body))) this.fail(item, 'target_left');
    else if (place && fitsRole(role, wanted, place.body)) return place;
    else this.fail(item, 'not_fitting');
    return undefined;
  }

  private optionsField(item: SetupItem, wish: Wishes['options'][number]): FieldPlace | undefined {
    const { typeId, fieldId } = wish;
    if (!this.types.get(typeId)?.live) {
      this.fail(item, 'unknown_type');
      return undefined;
    }
    const place = this.liveField(fieldId);
    const same = item.objectId === fieldId && (item.choice === 'create' || item.mapTo === fieldId);
    const type = place?.body.type;
    if (same && place && (type === 'choice' || type === 'multiChoice')) {
      if (fitsRole(undefined, { typeId, type, options: [], notes: [] }, place.body)) return place;
    }
    this.fail(item, 'not_fitting');
    return undefined;
  }

  private fieldAt(id: string | undefined): FieldPlace | undefined {
    return id === undefined ? undefined : (this.fields.get(id) ?? this.liveField(id));
  }

  private liveField(id: string): FieldPlace | undefined {
    const had = this.fields.get(id);
    if (had) return had.live && had;
    const live = this.objects.get(id);
    if (live?.kind !== 'field') return undefined;
    const options = live.body.options ?? [];
    const place: FieldPlace = {
      id,
      body: live.body,
      live,
      options,
      added: [],
      ids: new Set(options.map((o) => o.id)),
      labels: optionLabels(live.body).labels,
      fresh: new Map(),
      first: false,
    };
    this.fields.set(id, place);
    return place;
  }

  /** Adds the options of one item that its field lacks, or none and says why. */
  private addOptions(item: SetupItem, place: FieldPlace, wanted: readonly WantedOption[]): void {
    const ids = new Map(Object.entries(item.optionIds ?? {}));
    const added = new Map<string, { id: string; name: string; label: string }>();
    let missing = 0;
    let unnamed = false;
    let stale = false;
    for (const option of wanted) {
      const name = labelKey(option.label);
      const own = new Set(option.keys.map((key) => ids.get(key)));
      for (const key of option.keys) ids.delete(key);
      if (!place.labels.has(name) && ![...own].some((id) => place.ids.has(id ?? ''))) missing++;
      for (const id of own) {
        if (id === undefined) unnamed = true;
        // An id that was added for another label would make two options one.
        else if (place.ids.has(id)) stale ||= (place.fresh.get(id) ?? name) !== name;
        else if (added.has(id)) stale = true;
        else {
          stale ||=
            place.labels.has(name) ||
            own.size > 1 ||
            this.optionIds.has(id) ||
            this.addedTo.has(id) ||
            !OPTION_ID.test(id);
          added.set(id, { id, name, label: option.label });
        }
      }
    }
    // What is left belongs to no wish: such an option has no label to be added with.
    for (const id of ids.values()) stale ||= !place.ids.has(id) && !added.has(id);

    const { body, options, added: others } = place;
    const full = missing > 0 && missing > roomIn({ ...body, options: [...options, ...others] });
    // An item that found no room when it was matched has no ids for what it lacks.
    if (full || (unnamed && !stale && item.notes.includes('too_many_options'))) {
      this.fail(item, 'too_many_options');
      return;
    }
    if (stale || unnamed) {
      this.fail(item, 'stale');
      return;
    }
    if (item.order === 'first') place.first = true;
    if (place.live && added.size > 0 && !this.changed.has(place)) this.changed.set(place, item.key);
    for (const { id, name, label } of added.values()) {
      place.added.push({ id, label: labelText(label, this.w.language) });
      place.ids.add(id);
      place.labels.add(name);
      place.fresh.set(id, name);
      this.addedTo.set(id, place.id);
    }
  }

  private body(place: FieldPlace): FieldBody {
    const { body, options, added, first } = place;
    const all = first ? [...added, ...options] : [...options, ...added];
    return all.length === 0 ? body : { ...body, options: all };
  }

  private fieldSteps(): Step[] {
    return this.addFields.map(({ item, id, key }) => ({
      op: {
        op: 'add',
        object: { id, kind: 'field', key, body: this.body(this.fields.get(id) as FieldPlace) },
      },
      item,
      kind: 'field',
      entry: true,
    }));
  }

  private labelSteps(): Step[] {
    return [...this.labels].map(([id, { fieldId, item }]) => ({
      op: {
        op: 'update',
        id,
        body: { ...(this.types.get(id) as TypePlace).body, labelFieldId: fieldId },
      },
      item,
      kind: 'record_type',
      // A type with a key of the workspace's own is an entry already.
      entry: false,
    }));
  }

  private optionSteps(): Step[] {
    return [...this.changed].map(([place, item]) =>
      update(place.live as LiveObject, this.body(place), item, 'field'),
    );
  }

  // ---------- the look ----------

  private readLook(): void {
    for (const item of this.active('look')) {
      const look = item.key === 'look' ? wantedLook(this.w) : undefined;
      if (look === undefined) {
        this.fail(item, 'unknown_item');
        continue;
      }
      const theme = this.theme;
      // A workspace has one theme, so the published one is used whatever the item names.
      if (theme) {
        const { appName = theme.body.appName, logoFileId = theme.body.logoFileId } = look;
        if (appName !== theme.body.appName || logoFileId !== theme.body.logoFileId) {
          this.look = update(theme, { ...theme.body, ...look }, item.key, 'theme');
        }
      } else if (this.published(item, () => false) !== undefined) {
        const key = `${TENANT_KEY_PREFIX}theme`;
        this.look = {
          op: { op: 'add', object: { id: item.objectId, kind: 'theme', key, body: look } },
          item: item.key,
          kind: 'theme',
          entry: true,
        };
      }
    }
  }
}

/** The first operation that goes over `room`, or that is too long for a batch of its own. */
function tooLarge(
  steps: readonly Step[],
  sizes: readonly number[],
  room: number,
): Step | undefined {
  let entries = 0;
  return steps.find((step, i) => {
    if (step.entry) entries++;
    return entries > room || (sizes[i] as number) + 2 > BATCH_BYTES;
  });
}

function batchesOf(steps: readonly Step[], sizes: readonly number[]): DraftOp[][] {
  const batches: DraftOp[][] = [];
  let bytes = 0;
  for (const [i, { op }] of steps.entries()) {
    // With the comma before it; the two brackets are counted at the start.
    const size = (sizes[i] as number) + 1;
    const last = batches.at(-1);
    if (last && last.length < DRAFT_OPS_MAX && bytes + size <= BATCH_BYTES) {
      last.push(op);
      bytes += size;
    } else {
      batches.push([op]);
      bytes = size + 1;
    }
  }
  return batches;
}

/** What the person needs to apply and publish the operations. */
function needs(steps: readonly Step[]): Pick<SetupOps, 'grants' | 'features'> {
  if (steps.length === 0) return { grants: [], features: [] };
  const look = steps.some((s) => s.kind === 'theme');
  const needed = new Set<GrantKey>(['config.publish']);
  if (look) needed.add('config.edit.pages');
  for (const { kind, op } of steps) {
    if (kind === 'record_type' || kind === 'field') needed.add('config.edit.data');
    if (kind === 'role' || (kind === 'record_type' && op.op === 'add')) needed.add('customize');
  }
  const features: FeatureKey[] = look ? ['builder', 'builder.theme'] : ['builder'];
  return { grants: GRANT_KEYS.filter((g) => needed.has(g)), features };
}

/**
 * The operations that turn the confirmed items into what the builder would have made: types, one
 * update per role, fields, label fields, options, the look. `live` is the whole published
 * configuration, also what the person may not see; no problem says that there is more. `room` is how
 * many entries the workspace's own configuration still takes, if the caller knows.
 */
export function setupOps(
  items: SetupItem[],
  w: Wishes,
  live: LiveObject[],
  room = Number.POSITIVE_INFINITY,
): SetupOps {
  const seen = new Set<string>();
  const once = items.filter(({ key }) => !seen.has(key) && seen.add(key));
  const setup = new Setup(once, w, live);
  const steps = setup.steps();
  const sizes = steps.map(({ op }) => Buffer.byteLength(JSON.stringify(op)));
  const over = tooLarge(steps, sizes, room);
  if (over) setup.problems.set(over.item, 'too_large');
  const sent = over ? [] : steps;
  return {
    batches: batchesOf(sent, sizes),
    ...needs(sent),
    // In the order of the items, whichever rule found them.
    problems: once.flatMap(({ key }) => {
      const code = setup.problems.get(key);
      return code === undefined ? [] : [{ key, code }];
    }),
  };
}
