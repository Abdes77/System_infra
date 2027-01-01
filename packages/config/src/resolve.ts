// `resolveConfig` (docs/contracts/configuration.md §5): what one user sees, from the pinned
// layers, the tenant's own document, the tenant's features and the user's roles. Pure: no I/O,
// no clock, no randomness; no argument is changed. Browser-safe.
// Step T07DS15: the policy is made effective (`effectivePolicy`, permissions.md §3.10) before the
// record types are resolved (`resolveRecordTypes`), so a computed field over a hidden input is in no field list, every
// computed field is read-only, and no default, show-when condition or rule whose formula reads a
// hidden field or a type the policy may not read reaches the browser (§5.5, §5.8). A field whose
// number pattern is dated by, or counted per, a hidden field is hidden in the same way (T07D close).
// Step TS10AS15: the pages are built after the record types, and no part of a page names a field
// that is in no resolved type's `fields`, by id or, in a formula, by key (§5.9, `pagesFor`), so
// the same effective policy decides what a page may name. In a preview (§8.3) that policy is the
// published one, and a page may also name the fields only the draft has that the preview draws
// (`hiddenInPreview`). Step TS10AS20: the optional settings listed in `solo-settings.ts` go alone
// when their field is hidden, and the block stays. Step TUI10S03: what is made of a removed measure
// or column (`setting-ties.ts`) goes with it, and a block that lost its whole needed list goes.
// Step TUI10S06b: last, `closePages` (`page-rest.ts`) takes the actions that lead to a page that is
// not left, the buttons that were only such a way, and the pages of which nothing to see is left.
// Step TUI10S06d: the slot of a removed element goes with it (the blocks of a tab), and `closePages`
// takes a print button whose one template the user does not get. Step TUI05S23: `resolveProposed`
// works out in the browser what a person sees of a proposed draft, over the server's own preview
// answer.
import {
  buildAccessPolicy,
  CONFIG_GRANT_KEYS,
  EXPORT_ACTION,
  GRANT_KEYS,
  type Grants,
  grantsOf,
  intersectPolicies,
  namedRule,
  type PolicyUser,
  type RoleDef,
  RULE_ACTIONS,
  type RuleAction,
  usesRoleVars,
} from '@erp/permissions';
import {
  type AccessPolicy,
  type AccessRule,
  effectivePolicy,
  type FormulaPlace,
  formulaReadsHidden,
  type SchemaView,
  SYSTEM_FIELDS,
  type TypePolicy,
} from '@erp/records/model';
import type {
  BlockNode,
  ConfigDoc,
  ConfigInput,
  ConfigLayer,
  ConfigObject,
  DataSourceBody,
  EffectiveConfig,
  FieldBody,
  LiveObject,
  ResolvedAccess,
  ResolvedConfig,
  ResolvedDataSource,
  ResolvedField,
  ResolvedNavItem,
  ResolvedPage,
  ResolvedRecordType,
  ResolvedRole,
  ResolvedView,
} from './contract.ts';
import { TENANT_KEY_PREFIX } from './contract.ts';
import { effectiveConfig, parseConfigDoc, rolesOf, toSchemaView } from './format/index.ts';
import { byCodeUnit } from './format/issues.ts';
import { conditionFields, viewFieldRefs } from './format/refs.ts';
import { withinMember } from './member-policy.ts';
import { closePages, type TrimmedPage } from './page-rest.ts';
import { isMemberRole, isPortalRole, type RoleAudience, VIEWS_FEATURE } from './portal.ts';
import { portalPolicy } from './portal-policy.ts';
import { PREVIEW_DRAFT_KINDS } from './preview.ts';
import { pathSettingsOf, settingTiesOf } from './setting-ties.ts';
import { soloSettingsOf } from './solo-settings.ts';

type Of<K extends LiveObject['kind']> = Extract<LiveObject, { kind: K }>;

const ofKind = <K extends LiveObject['kind']>(objects: readonly LiveObject[], kind: K): Of<K>[] =>
  objects.filter((o): o is Of<K> => o.kind === kind);

const byKeyThenId = (a: { key: string; id: string }, b: { key: string; id: string }): number =>
  byCodeUnit(a.key, b.key) || byCodeUnit(a.id, b.id);
const byOrderThenId = (
  a: { id: string; body: { order: number } },
  b: { id: string; body: { order: number } },
): number => a.body.order - b.body.order || byCodeUnit(a.id, b.id);

/** §5.9: the order in which held roles count for the home page: `order` (absent 0), key, id. */
const byRoleOrder = (a: Of<'role'>, b: Of<'role'>): number =>
  (a.body.order ?? 0) - (b.body.order ?? 0) || byKeyThenId(a, b);

/**
 * Whether a page, a navigation item or a view shows to a person who holds the roles `held`: one of
 * its `roles` is held. One without `roles` shows to every member (§5.6, §5.7, §5.11) and to nobody
 * of the portal, where nothing shows unless it says so (§5.13). A block node without `roles` shows
 * to whoever sees the page, in the portal too (`trimBlocks`).
 */
const showsTo = (
  roles: readonly string[] | undefined,
  held: ReadonlySet<string>,
  audience: RoleAudience,
): boolean => (roles === undefined ? audience === 'members' : roles.some((role) => held.has(role)));

/**
 * §5.8: the policy's rule for one action as the browser sees it. A conditional rule is opaque when
 * its `when` reads a hidden field, when it carries link-rule branches (`via`: which records they
 * admit depends on another type's rule, and its `when` alone may be the false expression), or when
 * `personal` is set: a held role that allows the action has a condition with a role variable,
 * whose values are the user's attributes, which the browser is never given (design part 12, 2.7).
 * For the portal every conditional rule is opaque (§5.13): the office wrote its values for itself.
 */
function accessOf(
  rule: AccessRule,
  hidden: ReadonlySet<string>,
  personal: boolean,
  audience: RoleAudience,
): ResolvedAccess {
  if (!rule.allow) return { allow: false };
  if (rule.when === undefined) return { allow: true };
  if (
    audience === 'portal' ||
    personal ||
    rule.via !== undefined ||
    conditionFields(rule.when).some((id) => hidden.has(id))
  ) {
    return { allow: true, opaque: true };
  }
  return { allow: true, when: rule.when };
}

/**
 * The actions of a record type for which a held role allows with a condition that names a role
 * variable (design part 12, 2.7), read from the raw rules as stored.
 */
function personalActions(heldRoles: readonly RoleDef[], typeId: string): Set<RuleAction> {
  const out = new Set<RuleAction>();
  for (const role of heldRoles) {
    const rule = Object.hasOwn(role.rules, typeId) ? role.rules[typeId] : undefined;
    if (rule === undefined) continue;
    for (const action of RULE_ACTIONS) {
      const r = Object.hasOwn(rule, action) ? rule[action] : undefined;
      if (r?.allow === true && usesRoleVars(r.when)) out.add(action);
    }
  }
  return out;
}

/**
 * Whether a held role that allows the type's `export` has a condition that names a role variable:
 * its own `actions.export` rule, or, without one, its `read` rule, which `export` then is
 * (permissions.md §1.3). Read from the raw rules as stored.
 */
function personalExport(heldRoles: readonly RoleDef[], typeId: string): boolean {
  for (const role of heldRoles) {
    const rule = Object.hasOwn(role.rules, typeId) ? role.rules[typeId] : undefined;
    if (rule === undefined) continue;
    const named: unknown = rule.actions;
    const own =
      typeof named === 'object' && named !== null && Object.hasOwn(named, EXPORT_ACTION)
        ? (named as Record<string, AccessRule | undefined>)[EXPORT_ACTION]
        : undefined;
    const r = own ?? (Object.hasOwn(rule, 'read') ? rule.read : undefined);
    if (r?.allow === true && usesRoleVars(r.when)) return true;
  }
  return false;
}

/** Whether a formula of the type (a default, a show-when condition, a rule) reads something hidden. */
type ReadsHidden = (place: FormulaPlace, id: string) => boolean;

/** §5.8: a field's body without the default and show-when condition that read something hidden. */
function bodyOf(field: Of<'field'>, readsHidden: ReadsHidden | undefined): FieldBody {
  const body = field.body;
  if (readsHidden === undefined) return body;
  const dropDefault = body.defaultValue !== undefined && readsHidden('default', field.id);
  const dropShowWhen = body.showWhen !== undefined && readsHidden('showWhen', field.id);
  if (!dropDefault && !dropShowWhen) return body;
  const { defaultValue, showWhen, ...rest } = body;
  return {
    ...rest,
    ...(dropDefault || defaultValue === undefined ? {} : { defaultValue }),
    ...(dropShowWhen || showWhen === undefined ? {} : { showWhen }),
  };
}

/**
 * §5.13: a field's body without what the office wrote for itself: the text of its formula (the empty
 * `formula` says that it is computed; the server gives the value), its default (the server applies it
 * at a create) and its tags. `showWhen` stays: a form is drawn with it, and it reads only fields the
 * role sees.
 */
function forPortal({ defaultValue: _default, tags: _tags, ...body }: FieldBody): FieldBody {
  if (body.computed === undefined) return body;
  return { ...body, computed: { ...body.computed, formula: '' } };
}

function resolveType(
  type: Of<'record_type'>,
  policy: TypePolicy,
  fields: readonly Of<'field'>[],
  personal: ReadonlySet<RuleAction>,
  exportPersonal: boolean,
  readsHidden: ReadsHidden | undefined,
  audience: RoleAudience,
): ResolvedRecordType {
  const hidden = new Set(policy.hidden);
  const readonly = new Set(policy.readonly);
  const own: ResolvedField[] = fields
    .filter((f) => f.body.typeId === type.id && !hidden.has(f.id))
    .sort(byOrderThenId)
    .map((f) => ({
      ...(audience === 'portal' ? forPortal(bodyOf(f, readsHidden)) : bodyOf(f, readsHidden)),
      id: f.id,
      key: f.key,
      readonly: readonly.has(f.id),
    }));
  const { labelFieldId, ...rest } = type.body;
  if (readsHidden !== undefined && rest.rules !== undefined) {
    // §5.8: no rule whose formula reads something hidden, and no `fieldId` of a hidden field.
    rest.rules = rest.rules
      .filter((r) => !readsHidden('rule', r.id))
      .map((r) => {
        if (r.fieldId === undefined || !hidden.has(r.fieldId)) return r;
        const { fieldId: _hidden, ...kept } = r;
        return kept;
      });
  }
  // §5.13: the message of a rule is for who fills the form, its formula is not; the server checks it.
  if (audience === 'portal' && rest.rules !== undefined) {
    rest.rules = rest.rules.map((r) => ({ ...r, check: '' }));
  }
  const access = {} as ResolvedRecordType['access'];
  for (const action of RULE_ACTIONS) {
    access[action] = accessOf(policy[action], hidden, personal.has(action), audience);
  }
  // §5.8: `export` only when the policy has a named `export` rule; absent means as `read`.
  const named: unknown = policy.actions;
  if (typeof named === 'object' && named !== null && Object.hasOwn(named, EXPORT_ACTION)) {
    access.export = accessOf(namedRule(policy, EXPORT_ACTION), hidden, exportPersonal, audience);
  }
  return {
    ...rest,
    ...(labelFieldId !== undefined && own.some((f) => f.id === labelFieldId)
      ? { labelFieldId }
      : {}),
    id: type.id,
    key: type.key,
    fields: own,
    access,
  };
}

/** What `prune` gives for a part that names a hidden field: its container removes it. */
const GONE: unique symbol = Symbol('gone');

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/** An expression of `@erp/records/expr` (`{ v, root }`): one part, never cut inside. */
const isExpr = (v: Record<string, unknown>): boolean =>
  typeof v.v === 'number' && isPlainObject(v.root);

/** What no page may name (§5.9): the ids of `H`, and their keys, by which formulas name fields. */
export interface Hidden {
  ids: ReadonlySet<string>;
  keys: ReadonlySet<string>;
}

/**
 * Every substring of the form of an object id (`ID_PATTERN`, as `newId()` gives), overlapping
 * ones too (a lookahead), so no id hides behind a longer run of hex digits.
 */
export const ID_IN_TEXT = /(?=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}))/g;

/** A quoted text of a formula (`"..."`, `""` for a quote): it names no field. */
const FORMULA_TEXT = /"(?:[^"]|"")*"/g;
/** A name of a formula, or one step of a path (`link.field`), as the formula lexer has it. */
const FORMULA_WORD = /[A-Za-z_][A-Za-z0-9_]*/g;

/** The index of the brace that closes a `{= ... }` segment whose formula starts at `from`, or -1. */
function closeOf(text: string, from: number): number {
  let depth = 0;
  for (let k = from; k < text.length; k++) {
    const c = text[k];
    if (c === '"') {
      k++;
      for (;;) {
        if (k >= text.length) return -1;
        if (text[k] === '"') {
          if (text[k + 1] === '"') {
            k += 2;
            continue;
          }
          break;
        }
        k++;
      }
    } else if (c === '{') depth++;
    else if (c === '}') {
      if (depth === 0) return k;
      depth--;
    }
  }
  return -1;
}

/**
 * The formulas a string holds: the whole string when it is the value of a member `formula` (a
 * print value, total, column or barcode), and each `{= <formula> }` segment of a text (a print
 * text, an e-mail subject; design part 10, decision 2.16).
 */
function formulasIn(text: string, member: string | undefined): string[] {
  const out = member === 'formula' ? [text] : [];
  let at = text.indexOf('{=');
  while (at >= 0) {
    const end = closeOf(text, at + 2);
    if (end < 0) break;
    out.push(text.slice(at + 2, end));
    at = text.indexOf('{=', end + 1);
  }
  return out;
}

/** The names of a formula, each step of a path one of its own; quoted texts have none. */
const formulaNames = (formula: string): readonly string[] =>
  formula.replace(FORMULA_TEXT, ' ').match(FORMULA_WORD) ?? [];

/** Whether a string is, or holds (in a path or a text, in any letter case), an id of `hidden`. */
function holdsHiddenId(text: string, hidden: Hidden): boolean {
  if (hidden.ids.has(text)) return true;
  if (text.length >= 36) {
    for (const [, found] of text.toLowerCase().matchAll(ID_IN_TEXT)) {
      if (hidden.ids.has(found as string)) return true;
    }
  }
  return false;
}

/**
 * Whether a string is, or holds, an id of `hidden` (`holdsHiddenId`), or is or holds a formula
 * with a name that is the key of a field of `hidden` (formulas name fields by key, a path by the
 * key of each step). `member`: the name of the member the string is the value of, if any.
 */
function holdsHidden(text: string, hidden: Hidden, member?: string): boolean {
  if (holdsHiddenId(text, hidden)) return true;
  if (hidden.keys.size === 0) return false;
  return formulasIn(text, member).some((formula) =>
    formulaNames(formula).some((name) => hidden.keys.has(name)),
  );
}

/**
 * Whether a JSON value names an id of `hidden`: a string or a member name that is or holds one
 * (`holdsHidden`), at any depth. No recursion, so the depth is of no concern.
 */
function namesHidden(value: unknown, hidden: Hidden): boolean {
  const stack: [string | undefined, unknown][] = [[undefined, value]];
  while (stack.length > 0) {
    const [member, v] = stack.pop() as [string | undefined, unknown];
    if (typeof v === 'string') {
      if (holdsHidden(v, hidden, member)) return true;
    } else if (Array.isArray(v)) {
      for (const x of v) stack.push([undefined, x]);
    } else if (isPlainObject(v)) {
      for (const [key, x] of Object.entries(v)) {
        if (holdsHidden(key, hidden)) return true;
        stack.push([key, x]);
      }
    }
  }
  return false;
}

const NO_PATHS: ReadonlySet<unknown> = new Set();

/** An own member of a plain object; undefined for any other holder. */
const ownOf = (holder: unknown, name: string): unknown =>
  isPlainObject(holder) && Object.hasOwn(holder, name) ? holder[name] : undefined;

/**
 * §5.9: the arrays in the settings of a block of `type` that are one path through references
 * (`setting-ties.ts`): cut at a hidden step, a path would lead to another field.
 */
function pathsIn(type: string, settings: unknown): ReadonlySet<unknown> {
  const places = pathSettingsOf(type);
  if (places.length === 0) return NO_PATHS;
  const out = new Set<unknown>();
  for (const { list, member } of places) {
    const held = list === undefined ? [settings] : ownOf(settings, list);
    for (const holder of Array.isArray(held) ? held : []) {
      const path = ownOf(holder, member);
      if (Array.isArray(path)) out.add(path);
    }
  }
  return out;
}

/** One open array or object of `prune`, with the members still to look at. */
class Frame {
  next = 0;
  readonly out: [string, unknown][] = [];
  /** An array lost an element. */
  dropped = false;
  /** An object lost a member to a hidden id: it goes as a whole. */
  gone = false;
  constructor(
    readonly array: boolean,
    readonly entries: [string, unknown][],
    readonly key: string,
    /** Some array holds this one, at any depth. */
    readonly inArray: boolean,
  ) {}
}

/**
 * §5.9: a JSON value without the ids of `hidden`. A member whose name is or holds one is removed.
 * A string that is or holds one, or a formula naming the key of one (`holdsHidden`), removes the
 * smallest part around it that can go: the element of the nearest array
 * that holds it, through any objects between. An array that loses every element so removes, in
 * turn, the element of the nearest array around it, and is kept empty when there is none (an
 * optional list such as a form's `defaults` stays valid). An expression goes as a whole when it
 * names one, and so does each value of `paths` (`pathsIn`). `GONE` when nothing holds the part, so
 * the caller removes the node or the page. A value that names none is given back as it is. No
 * recursion; the value is not changed.
 */
function prune(value: unknown, hidden: Hidden, paths: ReadonlySet<unknown> = NO_PATHS): unknown {
  if (!namesHidden(value, hidden)) return value;
  const open = (v: unknown, key: string, parent: Frame | undefined): unknown => {
    if (typeof v === 'string') {
      return holdsHidden(v, hidden, parent?.array === false ? key : undefined) ? GONE : v;
    }
    if (paths.has(v)) return namesHidden(v, hidden) ? GONE : v;
    const inArray = parent !== undefined && (parent.array || parent.inArray);
    if (Array.isArray(v)) {
      return new Frame(
        true,
        v.map((x, i) => [String(i), x]),
        key,
        inArray,
      );
    }
    if (!isPlainObject(v)) return v;
    if (isExpr(v)) return namesHidden(v, hidden) ? GONE : v;
    return new Frame(
      false,
      Object.entries(v).filter(([name]) => !holdsHidden(name, hidden)),
      key,
      inArray,
    );
  };
  const give = (frame: Frame, key: string, result: unknown): void => {
    if (result !== GONE) frame.out.push([key, result]);
    else if (frame.array) frame.dropped = true;
    else {
      frame.gone = true;
      frame.next = frame.entries.length;
    }
  };
  const close = (frame: Frame): unknown => {
    if (frame.gone) return GONE;
    if (!frame.array) return Object.fromEntries(frame.out);
    return frame.dropped && frame.out.length === 0 && frame.inArray
      ? GONE
      : frame.out.map(([, x]) => x);
  };
  const first = open(value, '', undefined);
  if (!(first instanceof Frame)) return first;
  const stack: Frame[] = [first];
  for (;;) {
    const top = stack[stack.length - 1] as Frame;
    if (top.next < top.entries.length) {
      const [key, child] = top.entries[top.next++] as [string, unknown];
      const opened = open(child, key, top);
      if (opened instanceof Frame) stack.push(opened);
      else give(top, key, opened);
      continue;
    }
    stack.pop();
    const result = close(top);
    const parent = stack[stack.length - 1];
    if (parent === undefined) return result;
    give(parent, top.key, result);
  }
}

/**
 * §5.9: the settings of a block of `type` without the listed optional members (`solo-settings.ts`)
 * whose value is a string that is or holds a hidden id. Any other value there, and every other
 * member, is left to `prune`. Settings that lose none are given back as they are; the value is not
 * changed.
 */
function withoutSolo(type: string, settings: unknown, hidden: Hidden): unknown {
  let out = settings;
  for (const { list, member } of soloSettingsOf(type)) {
    if (!isPlainObject(out)) return out;
    const drop = (holder: unknown): unknown => {
      if (!isPlainObject(holder) || !Object.hasOwn(holder, member)) return holder;
      const { [member]: value, ...rest } = holder;
      return typeof value === 'string' && holdsHiddenId(value, hidden) ? rest : holder;
    };
    if (list === undefined) {
      out = drop(out);
      continue;
    }
    const held = Object.hasOwn(out, list) ? out[list] : undefined;
    if (!Array.isArray(held)) continue;
    const kept = held.map(drop);
    if (kept.some((x, i) => x !== held[i])) out = { ...out, [list]: kept };
  }
  return out;
}

/**
 * §5.9: `kept`, what `prune` gave for the `settings` of a block of `type`, without what is made of
 * the elements it took (`setting-ties.ts`): each tied setting that names the `key` of a taken
 * element goes, and what names the key of one that went so, in turn. A string where the object of a
 * tied setting should stand is read as the value that object would hold: a formula so also goes
 * when it names the key of a hidden field. `GONE` when `prune` took every element of the list the
 * block needs. Settings that lost none are given back as they are; neither value is changed.
 */
function withoutTied(
  type: string,
  stored: unknown,
  kept: unknown,
  hidden: Hidden,
  paths: ReadonlySet<unknown>,
): unknown {
  const ties = settingTiesOf(type);
  if (ties === undefined || !isPlainObject(stored) || !isPlainObject(kept)) return kept;
  const lost = new Set<string>();
  const lose = (element: unknown): void => {
    const key = ownOf(element, 'key');
    if (typeof key === 'string') lost.add(key);
  };
  for (const member of [ties.needed, ...ties.tied.map((t) => t.member)]) {
    const list = kept === stored ? undefined : ownOf(stored, member);
    if (!Array.isArray(list)) continue;
    // An element goes or stays whatever stands beside it, so each is asked alone.
    const taken = list.filter((x) => (prune([x], hidden, paths) as unknown[]).length === 0);
    if (member === ties.needed && taken.length > 0 && taken.length === list.length) return GONE;
    taken.forEach(lose);
  }
  /** What goes of each tied member: its elements, or itself. Per member, as a string is no object. */
  const gone = new Map<string, Set<unknown>>(ties.tied.map((t) => [t.member, new Set()]));
  /** The elements and objects of tied settings, with their member, by each key they name. */
  const naming = new Map<string, [string, unknown][]>();
  for (const { member, names, formula } of ties.tied) {
    const value = ownOf(kept, member);
    for (const holder of Array.isArray(value) ? value : [value]) {
      const name = typeof holder === 'string' ? holder : ownOf(holder, names);
      if (typeof name !== 'string') continue;
      // `prune` read the formula of an object; of a string it did not know that it is one.
      if (formula === true && holdsHidden(name, hidden, 'formula')) gone.get(member)?.add(holder);
      for (const key of formula === true ? new Set(formulaNames(name)) : [name]) {
        const holders = naming.get(key);
        if (holders === undefined) naming.set(key, [[member, holder]]);
        else holders.push([member, holder]);
      }
    }
  }
  // `lost` grows while it is read, and a set gives what is added meanwhile: the chain ends itself.
  for (const key of lost) {
    for (const [member, holder] of naming.get(key) ?? []) {
      gone.get(member)?.add(holder);
      lose(holder);
    }
  }
  if ([...gone.values()].every((holders) => holders.size === 0)) return kept;
  const out: Record<string, unknown> = { ...kept };
  for (const [member, holders] of gone) {
    const value = ownOf(kept, member);
    if (Array.isArray(value)) out[member] = value.filter((x) => !holders.has(x));
    else if (holders.has(value)) delete out[member];
  }
  return out;
}

const NO_SLOTS: ReadonlySet<string> = new Set();

/**
 * §5.9: the slots of a block of `type` that go with the elements `prune` takes from the list it
 * needs (`slots` of `setting-ties.ts`): those such an element names and no element that stays does.
 * `kept` is what `prune` gave for `stored`; neither is changed.
 */
function slotsTaken(
  type: string,
  stored: unknown,
  kept: unknown,
  hidden: Hidden,
  paths: ReadonlySet<unknown>,
): ReadonlySet<string> {
  const ties = settingTiesOf(type);
  if (ties?.slots === undefined || kept === stored) return NO_SLOTS;
  const list = ownOf(stored, ties.needed);
  if (!Array.isArray(list)) return NO_SLOTS;
  const [taken, staying] = [new Set<string>(), new Set<string>()];
  for (const element of list) {
    const slot = ownOf(element, ties.slots);
    if (typeof slot !== 'string') continue;
    const goes = (prune([element], hidden, paths) as unknown[]).length === 0;
    (goes ? taken : staying).add(slot);
  }
  for (const slot of staying) taken.delete(slot);
  return taken;
}

/** The members of a block node that `prune` cleans (§5.9). */
const NODE_PARTS = ['settings', 'on', 'visibleWhen'] as const;

/** §5.6: whether a block node shows to a person who holds the roles `held`. */
const nodeShowsTo = ({ roles }: BlockNode, held: ReadonlySet<string>): boolean =>
  roles === undefined || roles.some((role) => held.has(role));

/**
 * §5.6, §5.9: the block tree of a page as a user sees it. A node whose `roles` name no held role
 * is removed with everything under it (in `children` and in `slots`); so is a node whose
 * `settings`, `on` or `visibleWhen` names a hidden field where no listed optional setting
 * (`withoutSolo`) and no array element (`prune`, a path of `pathsIn` being one part) can be removed
 * instead, or whose needed list lost every element so (`withoutTied`). Every kept node is a copy
 * without `roles`, its parts cleaned of hidden ids and, in its settings, of what is made of a
 * removed element, whose slot goes with everything in it (`slotsTaken`). `lost` says whether a node
 * was left out, one of such a slot too. Null when the root itself is removed.
 * No recursion, so the depth is of no concern; the stored tree is not changed.
 */
export function trimBlocks(
  root: BlockNode,
  held: ReadonlySet<string>,
  hidden: Hidden,
): { root: BlockNode; lost: boolean } | null {
  /** The slots that go with an element of their node's settings, by the copy of the node. */
  const taken = new Map<BlockNode, ReadonlySet<string>>();
  const copyOf = (node: BlockNode): BlockNode | null => {
    if (!nodeShowsTo(node, held)) return null;
    const { roles: _roles, ...rest } = node;
    if (hidden.ids.size === 0) return rest;
    for (const part of NODE_PARTS) {
      if (rest[part] === undefined) continue;
      const value = part === 'settings' ? withoutSolo(node.type, rest[part], hidden) : rest[part];
      const paths = part === 'settings' ? pathsIn(node.type, value) : NO_PATHS;
      const cleaned = prune(value, hidden, paths);
      const kept =
        part === 'settings' ? withoutTied(node.type, value, cleaned, hidden, paths) : cleaned;
      if (kept === GONE) return null;
      if (part === 'settings' && node.slots !== undefined) {
        const slots = slotsTaken(node.type, value, cleaned, hidden, paths);
        if (slots.size > 0) taken.set(rest, slots);
      }
      (rest as Record<string, unknown>)[part] = kept;
    }
    return rest;
  };
  const top = copyOf(root);
  if (top === null) return null;
  let lost = false;
  const stack: [BlockNode, BlockNode][] = [[root, top]];
  const keep = (list: readonly BlockNode[]): BlockNode[] => {
    const out: BlockNode[] = [];
    for (const node of list) {
      const copy = copyOf(node);
      if (copy === null) {
        lost = true;
        continue;
      }
      stack.push([node, copy]);
      out.push(copy);
    }
    return out;
  };
  while (stack.length > 0) {
    const [node, copy] = stack.pop() as [BlockNode, BlockNode];
    if (node.children !== undefined) copy.children = keep(node.children);
    if (node.slots !== undefined) {
      const gone = taken.get(copy) ?? NO_SLOTS;
      const slots: [string, BlockNode[]][] = [];
      for (const [name, list] of Object.entries(node.slots)) {
        if (!gone.has(name)) slots.push([name, keep(list)]);
        else if (list.length > 0) lost = true;
      }
      // `Object.fromEntries` defines own members, whatever a slot is named.
      copy.slots = Object.fromEntries(slots);
    }
  }
  return { root: top, lost };
}

/**
 * §5.9: the `title`, `params` and `vars` of a page cleaned of hidden ids (`prune`); null when one
 * of them names a hidden field where nothing can be removed instead, so the page is dropped.
 */
export function pageHead(
  body: Of<'page'>['body'],
  hidden: Hidden,
): Pick<ResolvedPage, 'title' | 'params' | 'vars'> | null {
  if (hidden.ids.size === 0) return { title: body.title, params: body.params, vars: body.vars };
  const title = prune(body.title, hidden);
  const params = prune(body.params, hidden);
  const vars = prune(body.vars, hidden);
  if (title === GONE || params === GONE || vars === GONE) return null;
  return {
    title: title as ResolvedPage['title'],
    params: params as ResolvedPage['params'],
    vars: vars as ResolvedPage['vars'],
  };
}

/** §5.7: the navigation items a user keeps, as a tree. */
function resolveNavigation(
  items: readonly Of<'nav_item'>[],
  pageIds: ReadonlySet<string>,
  held: ReadonlySet<string>,
  audience: RoleAudience,
): ResolvedNavItem[] {
  const candidates = items.filter(
    (i) =>
      showsTo(i.body.roles, held, audience) &&
      (i.body.pageId === undefined || pageIds.has(i.body.pageId)),
  );
  // Grow from the top level down: an item whose chain of parents is a cycle, or leads to a
  // dropped item or to nothing, is never reached.
  const kept = new Map<string, Of<'nav_item'>>();
  for (let grown = true; grown; ) {
    grown = false;
    for (const item of candidates) {
      if (kept.has(item.id)) continue;
      const parent = item.body.parentId;
      if (parent === undefined || kept.has(parent)) {
        kept.set(item.id, item);
        grown = true;
      }
    }
  }
  // Groups (no page) left without a kept child go, repeatedly.
  for (let pruned = true; pruned; ) {
    pruned = false;
    const parents = new Set<string>();
    for (const item of kept.values()) {
      if (item.body.parentId !== undefined) parents.add(item.body.parentId);
    }
    for (const item of [...kept.values()]) {
      if (item.body.pageId === undefined && !parents.has(item.id)) {
        kept.delete(item.id);
        pruned = true;
      }
    }
  }
  const childrenOf = new Map<string | undefined, Of<'nav_item'>[]>();
  for (const item of [...kept.values()].sort(byOrderThenId)) {
    const list = childrenOf.get(item.body.parentId) ?? [];
    list.push(item);
    childrenOf.set(item.body.parentId, list);
  }
  const build = (item: Of<'nav_item'>): ResolvedNavItem => ({
    id: item.id,
    key: item.key,
    label: item.body.label,
    ...(item.body.icon === undefined ? {} : { icon: item.body.icon }),
    ...(item.body.pageId === undefined ? {} : { pageId: item.body.pageId }),
    children: (childrenOf.get(item.id) ?? []).map(build),
  });
  return (childrenOf.get(undefined) ?? []).map(build);
}

/**
 * Whether a live field has a formula (computed, default, show-when) or a number pattern that names
 * another field (`autoNumber.dateFieldId`, `perFieldId`), or a type has rules.
 */
const hasFormulas = (objects: readonly LiveObject[]): boolean =>
  objects.some((o) =>
    o.kind === 'field'
      ? o.body.computed !== undefined ||
        o.body.defaultValue !== undefined ||
        o.body.showWhen !== undefined ||
        o.body.autoNumber?.dateFieldId !== undefined ||
        o.body.autoNumber?.perFieldId !== undefined
      : o.kind === 'record_type' && (o.body.rules?.length ?? 0) > 0,
  );

/**
 * §5.11 (design part 9, 2.36): the views a user is given, by key, then id. A live view is kept when
 * its `roles`, if any, name a held role, its `typeId` is a record type kept for the user (§5.8), and
 * every field `viewFieldRefs` lists for it (sort, columns, grouping, measures, the filter's
 * operands) is a system field or one of that type's `fields`: live, of that type and not hidden
 * from the user. A view that names a hidden field is not given at all, so its condition never
 * tells what such a field holds. A kept view is its body as stored, without `roles`. For the portal a
 * view without `roles` is not given (§5.13): its name, type and filter values were written for members.
 */
function resolveViews(
  views: readonly Of<'view'>[],
  recordTypes: readonly ResolvedRecordType[],
  held: ReadonlySet<string>,
  audience: RoleAudience,
): ResolvedView[] {
  const shownOf = new Map(recordTypes.map((t) => [t.id, new Set(t.fields.map((f) => f.id))]));
  const kept: ResolvedView[] = [];
  for (const view of [...views].sort(byKeyThenId)) {
    const { name, typeId, filter, sort, columns, groupBy, thenBy, measures, roles } = view.body;
    if (!showsTo(roles, held, audience)) continue;
    const shown = shownOf.get(typeId);
    if (shown === undefined) continue;
    const named = viewFieldRefs(view.body);
    if (!named.every(({ field }) => Object.hasOwn(SYSTEM_FIELDS, field) || shown.has(field))) {
      continue;
    }
    kept.push({
      id: view.id,
      key: view.key,
      name,
      typeId,
      ...(filter === undefined ? {} : { filter }),
      ...(sort === undefined ? {} : { sort }),
      ...(columns === undefined ? {} : { columns }),
      ...(groupBy === undefined ? {} : { groupBy }),
      ...(thenBy === undefined ? {} : { thenBy }),
      ...(measures === undefined ? {} : { measures }),
    });
  }
  return kept;
}

/** The feature without which no data source is given (§5.12, design part 9, 2.39). */
const DATA_SOURCES_FEATURE = 'datasources.core';

/**
 * §5.12: whether a user is given a data source: `datasources.core` is on for the tenant and its
 * `roles`, if any, name a held role. The one rule: the server asks it again before it gives rows.
 */
export function dataSourceKept(
  body: Pick<DataSourceBody, 'roles'>,
  heldRoleIds: readonly string[],
  features: readonly string[],
): boolean {
  if (!features.includes(DATA_SOURCES_FEATURE)) return false;
  return body.roles === undefined || body.roles.some((r) => heldRoleIds.includes(r));
}

/**
 * §8.3: whether these published grants give a preview the data sources of the draft: only of a
 * holder of both `config.edit.workflows` and `config.publish`, who may write a data source and make
 * it live. The one rule: the server asks it again before it gives rows of a draft.
 */
export function previewsDraftSources(grants: Grants): boolean {
  return grants['config.edit.workflows'] && grants['config.publish'];
}

/**
 * §5.12: the data sources of `sources` a user is given, by key, then id: those every one of the
 * lists `holders` (a user's roles; in a preview as roles these roles too) is given. Built member by
 * member: the connection, the operation, the input, how rows are read and the roles never reach the
 * browser, nor does a member a later version adds to the body.
 */
function resolveDataSources(
  sources: readonly Of<'data_source'>[],
  holders: readonly (readonly Pick<RoleDef, 'id'>[])[],
  features: readonly string[],
): ResolvedDataSource[] {
  const held = holders.map((roles) => roles.map((r) => r.id));
  return sources
    .filter((s) => held.every((ids) => dataSourceKept(s.body, ids, features)))
    .sort(byKeyThenId)
    .map(({ id, key, body }) => ({
      id,
      key,
      name: body.name,
      params: body.params.map(({ name, type, required }) => ({
        name,
        type,
        ...(required === undefined ? {} : { required }),
      })),
      columns: body.columns.map((c) => ({ key: c.key, name: c.name, type: c.type })),
    }));
}

/** The ids of no field: pages as stored (`pagesAsStored`). */
const NONE: Hidden = { ids: new Set(), keys: new Set() };

/** The stored pages of each result of `resolveConfig`, computed when first asked. */
const storedPages = new WeakMap<ResolvedConfig, () => readonly ResolvedPage[]>();

/**
 * §5.4, §5.6, §5.9: the pages kept for the held roles and the features, ordered by key, then id,
 * without what names an id of `hidden`. A page whose title, params or vars name one where nothing
 * else can go is dropped, and so is a page whose root is removed by its `roles` or by a hidden
 * field, like a page of another role. For the portal a page without `roles` is dropped (§5.13).
 * Each with whether it lost a block: what follows from that for the pages is `closePages`.
 * `reached` are the ids of the pages kept by features, roles and audience, whatever `hidden` took:
 * those of the pages as stored (`pagesAsStored`), which the print path reads.
 */
function pagesFor(
  objects: readonly LiveObject[],
  features: ReadonlySet<string>,
  held: ReadonlySet<string>,
  audience: RoleAudience,
  hidden: Hidden,
): { pages: TrimmedPage[]; reached: ReadonlySet<string> } {
  const out: TrimmedPage[] = [];
  const reached = new Set<string>();
  for (const p of ofKind(objects, 'page').sort(byKeyThenId)) {
    if (p.body.feature !== undefined && !features.has(p.body.feature)) continue;
    if (!showsTo(p.body.roles, held, audience) || !nodeShowsTo(p.body.root, held)) continue;
    reached.add(p.id);
    const head = pageHead(p.body, hidden);
    if (head === null) continue;
    const kept = trimBlocks(p.body.root, held, hidden);
    if (kept === null) continue;
    out.push({ page: { id: p.id, key: p.key, ...head, root: kept.root }, lost: kept.lost });
  }
  return { pages: out, reached };
}

/**
 * §5.8: the record types `roles` may see, with their fields and access, by key then id. `policy`
 * is the policy of `roles` as built (`buildAccessPolicy` or `buildServicePolicy`). It is made
 * effective (permissions.md §3.10) here when the stack has formulas: a computed field over a
 * hidden input is hidden, every computed field read-only, and a number pattern over a hidden
 * field hides its number field; no default, show-when condition or rule that reads something
 * hidden is given. Without formulas it is the same policy. `schemaOf` gives the schema of
 * `effective` when the caller has made it; `audience` says who holds the roles (§5.13). Pure.
 */
export function resolveRecordTypes(
  effective: EffectiveConfig,
  roles: readonly RoleDef[],
  policy: AccessPolicy,
  schemaOf: () => SchemaView = () => toSchemaView(effective),
  audience: RoleAudience = 'members',
): ResolvedRecordType[] {
  const { objects } = effective;
  const schema = hasFormulas(objects) ? schemaOf() : undefined;
  const made = schema === undefined ? policy : effectivePolicy(policy, schema);
  const hiddenFormulas = schema === undefined ? undefined : formulaReadsHidden(made, schema);
  const fields = ofKind(objects, 'field');
  const recordTypes: ResolvedRecordType[] = [];
  for (const type of ofKind(objects, 'record_type').sort(byKeyThenId)) {
    const typePolicy = Object.hasOwn(made.types, type.id) ? made.types[type.id] : undefined;
    if (typePolicy === undefined) continue;
    if (!RULE_ACTIONS.some((action) => typePolicy[action].allow)) continue;
    const readsHidden: ReadsHidden | undefined =
      hiddenFormulas === undefined ? undefined : (place, id) => hiddenFormulas(type.id, place, id);
    recordTypes.push(
      resolveType(
        type,
        typePolicy,
        fields,
        personalActions(roles, type.id),
        personalExport(roles, type.id),
        readsHidden,
        audience,
      ),
    );
  }
  return recordTypes;
}

/** The published side of a preview (§8.3): what the user may do, whatever the draft says. */
export interface LiveSide {
  /** The published stack. */
  effective: EffectiveConfig;
  /** The published roles the user holds. */
  held: readonly RoleDef[];
  /** A preview as roles: those of them that are published; absent for the user's own preview. */
  viewed?: readonly RoleDef[] | undefined;
  /** The user's policy as the record store applies it, but for `readOnly` (`resolveWithin`). */
  member?: AccessPolicy | undefined;
}

/**
 * §8.3: a field only the draft has, as a preview draws it: what its label, its place and its
 * (empty) widget need, read-only and marked. Nothing that computes, numbers, requires or defaults
 * a value: the record store does not know the field, so it never has one.
 */
function unpublishedField(field: ResolvedField): ResolvedField {
  const { id, key, typeId, type, name, order, options, targetTypeId } = field;
  return {
    typeId,
    type,
    name,
    order,
    ...(options === undefined ? {} : { options }),
    ...(targetTypeId === undefined ? {} : { targetTypeId }),
    id,
    key,
    readonly: true,
    unpublished: true,
  };
}

/**
 * §8.3: the record types a preview draws: `recordTypes`, the published ones, each with the fields
 * only the draft has that the draft's own rules show to the drawn roles (`draftTypes`: the record
 * types of the draft by those rules). An id the published stack has in any place (hidden, of
 * another type, no field at all) is not added, so a published field keeps its published answer.
 * Nor is one with the key of a published field of the type that is not among these fields: a
 * hidden field made again under another id stays hidden.
 */
function withDraftFields(
  recordTypes: readonly ResolvedRecordType[],
  published: EffectiveConfig,
  draftTypes: readonly ResolvedRecordType[],
): ResolvedRecordType[] {
  const known = new Set(published.objects.map((o) => o.id));
  const drawn = new Map(draftTypes.map((t) => [t.id, t.fields]));
  const publishedFields = ofKind(published.objects, 'field');
  return recordTypes.map((type) => {
    const shown = new Set(type.fields.map((f) => f.id));
    const hiddenKeys = new Set(
      publishedFields
        .filter((f) => f.body.typeId === type.id && !shown.has(f.id))
        .map((f) => f.key),
    );
    const added = (drawn.get(type.id) ?? []).filter(
      (f) => !known.has(f.id) && !hiddenKeys.has(f.key),
    );
    if (added.length === 0) return type;
    const fields = [...type.fields, ...added.map(unpublishedField)];
    fields.sort((a, b) => a.order - b.order || byCodeUnit(a.id, b.id));
    return { ...type, fields };
  });
}

/** `H` of §5.9: the live fields of `stacks` whose id is not in `shown`, by id and by key. */
function hiddenIn(stacks: readonly EffectiveConfig[], shown: ReadonlySet<string>): Hidden {
  const hidden = stacks.flatMap((s) => ofKind(s.objects, 'field')).filter((f) => !shown.has(f.id));
  return { ids: new Set(hidden.map((f) => f.id)), keys: new Set(hidden.map((f) => f.key)) };
}

/**
 * §8.3: what the pages of a preview may not name: every live field of the published stack or of
 * the draft, by the id and the keys it has in either, except
 * - the fields of `drawnTypes`: the published ones the published policy shows, and the fields only
 *   the draft has that are drawn, marked and empty (`withDraftFields`);
 * - a field only the draft has, of a record type only the draft has, that the draft's own rules
 *   show to the drawn roles: no published rule hides it, and a block on such a type is drawn as
 *   one the user cannot read, not removed.
 * So a field the published policy hides (by a rule, by the effective policy, or with its type) is
 * named nowhere, whatever the draft's roles say of it and whatever key or type the draft gives it.
 */
function hiddenInPreview(
  drawnTypes: readonly ResolvedRecordType[],
  published: EffectiveConfig,
  draft: EffectiveConfig,
  draftTypes: readonly ResolvedRecordType[],
): Hidden {
  const known = new Set(published.objects.map((o) => o.id));
  const shown = new Set(drawnTypes.flatMap((t) => t.fields.map((f) => f.id)));
  for (const type of draftTypes) {
    if (known.has(type.id)) continue;
    for (const { id } of type.fields) if (!known.has(id)) shown.add(id);
  }
  return hiddenIn([published, draft], shown);
}

/**
 * configuration.md §5: what one user sees. `options.audience` says who the user is: a member (the
 * default), who holds no portal role, or a person of the customer portal (§5.13), who holds only
 * the portal roles among `roles` and is shown only what names one of them.
 */
export function resolveConfig(
  input: ConfigInput,
  roles: readonly string[],
  user: PolicyUser,
  options?: { audience?: RoleAudience },
): ResolvedConfig {
  return resolve(input, roles, user, options?.audience ?? 'members').config;
}

/**
 * `resolveConfig` within `member`, the access policy of one user built with their attributes from
 * the same roles: nothing that policy does not open is named (`withinMember`). Without `member`
 * it is `resolveConfig`, whose `options` it takes.
 */
export function resolveWithin(
  input: ConfigInput,
  roles: readonly string[],
  user: PolicyUser,
  member: AccessPolicy | undefined,
  options?: { audience?: RoleAudience },
): ResolvedConfig {
  return resolve(input, roles, user, options?.audience ?? 'members', undefined, member).config;
}

/** What `resolvePreview` gives. */
export interface ResolvedPreview {
  /**
   * The configuration the request works with: its record types and views name nothing the record
   * store does not know. Its pages are those of `drawn`.
   */
  config: ResolvedConfig;
  /**
   * What the preview draws, the answer of `config.resolved`: `config` with the fields only the
   * draft has (`ResolvedField.unpublished`) and the views that name them.
   */
  drawn: ResolvedConfig;
}

/**
 * configuration.md §8.3: `resolveConfig` of the stack a preview draws, with the record types, the
 * roles and the grants of the published stack, within the user's own published rights (and, in a
 * preview as roles, within those of these roles as published). So the browser is told of no type,
 * field or action the record store of the preview refuses for want of a published right, and a
 * view that names such a type or field is not given (§5.11). `drawn` has the fields only the
 * draft has as well, marked, for the browser to draw empty.
 *
 * `options.audience` `portal` is a preview as portal roles only (`roles` are theirs): it is drawn as
 * the portal draws (§5.13), still within `live`, whose `held` are the member's own roles.
 */
export function resolvePreview(
  input: ConfigInput,
  roles: readonly string[],
  user: PolicyUser,
  live: LiveSide,
  options?: { audience?: RoleAudience },
): ResolvedPreview {
  return resolve(input, roles, user, options?.audience ?? 'members', live);
}

/** What `resolveProposed` takes. */
export interface ProposedInput {
  /**
   * What `config.resolved` answered for the person's own preview of the draft: their rights, by the
   * server, cut to their own access policy (`withinMember`), which the browser cannot work out: a
   * role that opens nothing for them is still held. Never the answer of a preview as roles, whose
   * grants do not tell which stack was drawn. One without any `config.*` grant (every preview as
   * portal roles, §5.13) is told from their own, which has one (§8.2): then nothing is drawn.
   */
  drawn: ResolvedConfig;
  layers: readonly ConfigLayer[];
  /** The draft the proposal was made on. */
  doc: ConfigDoc;
  /** That draft with the proposal applied, as `applyOps` gives it. */
  proposed: ConfigDoc;
  features: readonly string[];
  /** Only the id. */
  user: PolicyUser;
  /** Opened although nothing links to it: becomes `homePageId` of the answer when it is kept. */
  openPageId?: string;
}

/**
 * The ids and the formula names in those parts of `pages` that §5.9 cleans. In an answer of the
 * server these are ids and keys it does not hide. The ids of pages and nodes and the names of
 * slots are not read: they are never cleaned, so they prove nothing.
 */
function namedIn(
  pages: readonly Pick<ResolvedPage, 'title' | 'params' | 'vars' | 'root'>[],
): Hidden {
  const ids = new Set<string>();
  const keys = new Set<string>();
  const read = (text: string, member?: string): void => {
    for (const [, id] of text.toLowerCase().matchAll(ID_IN_TEXT)) ids.add(id as string);
    for (const formula of formulasIn(text, member)) {
      for (const [word] of formula.replace(FORMULA_TEXT, ' ').matchAll(FORMULA_WORD)) {
        keys.add(word);
      }
    }
  };
  const values: [string | undefined, unknown][] = [];
  const nodes: BlockNode[] = [];
  for (const { title, params, vars, root } of pages) {
    values.push([undefined, title], [undefined, params], [undefined, vars]);
    nodes.push(root);
  }
  for (let node = nodes.pop(); node !== undefined; node = nodes.pop()) {
    for (const part of NODE_PARTS) values.push([undefined, node[part]]);
    for (const list of [node.children ?? [], ...Object.values(node.slots ?? {})]) {
      for (const child of list) nodes.push(child);
    }
  }
  while (values.length > 0) {
    const [member, v] = values.pop() as [string | undefined, unknown];
    if (typeof v === 'string') read(v, member);
    else if (Array.isArray(v)) for (const x of v) values.push([undefined, x]);
    else if (isPlainObject(v)) {
      for (const [key, x] of Object.entries(v)) {
        read(key);
        values.push([key, x]);
      }
    }
  }
  return { ids, keys };
}

/** Every entry of the layers and of `doc`: live ones, tombstones and patches. */
const entriesOf = (layers: readonly ConfigLayer[], doc: ConfigDoc): ConfigObject[] =>
  [...layers.map((l) => l.doc), doc].flatMap((d) => parseConfigDoc(d).objects);

/**
 * Of the fields among `entries` that are not in `shown`: their keys by type, and under null the
 * keys of those whose published type no entry tells: a tombstone or a patch of a field that no
 * layer has any more, and a field changed since it was first stored (`rev` above 1, §6.6), which
 * the draft may have moved to another type (an issue of the draft, but one it may have, §4.5).
 */
function fieldKeysOf(
  entries: readonly ConfigObject[],
  shown: ReadonlyMap<string, unknown>,
): Map<string | null, Set<string>> {
  const fields = entries.filter((e) => e.kind === 'field' && !shown.has(e.id));
  const typed = new Map<string, Set<string>>();
  for (const e of fields) {
    const typeId = 'body' in e ? (e as Of<'field'>).body.typeId : undefined;
    if (typeId !== undefined) typed.set(e.id, (typed.get(e.id) ?? new Set()).add(typeId));
  }
  const out = new Map<string | null, Set<string>>();
  for (const e of fields) {
    const types: (string | null)[] = [...(typed.get(e.id) ?? [])];
    if (types.length === 0 || e.rev > 1) types.push(null);
    for (const typeId of types) {
      out.set(typeId, (out.get(typeId) ?? new Set()).add(e.key));
    }
  }
  return out;
}

/**
 * §8.3: the data sources of `drawn`, never one more. Whoever may write and publish them
 * (`previewsDraftSources`) was given those of the draft, so of these they get what the proposal
 * leaves, as it has them, judged with the published roles they hold; anyone else has the published
 * ones, which no proposal changes.
 */
function proposedSources(
  drawn: ResolvedConfig,
  objects: readonly LiveObject[],
  features: readonly string[],
): ResolvedDataSource[] {
  const given = drawn.dataSources ?? [];
  if (!previewsDraftSources(drawn.grants)) return given;
  const ids = new Set(given.map((s) => s.id));
  // A role published as a portal role is held by no member, whatever the draft makes of it (§5.5).
  const published = new Set(drawn.roles.filter(isMemberRole).map((r) => r.id));
  const held = drawn.heldRoleIds.filter((id) => published.has(id)).map((id) => ({ id }));
  const left = ofKind(objects, 'data_source').filter((s) => ids.has(s.id));
  return resolveDataSources(left, [held], features);
}

/**
 * What one person sees of a proposed draft that is stored nowhere (§8.3 worked out in the browser):
 * `resolvePreview(proposed).drawn` as near as the browser can know it. The rights are those of
 * `drawn`, the server's own answer for the draft: its record types with their access, its roles,
 * and grants; the proposal's own roles, rules and data sources can only take something away. A
 * role it adds or brings back, which the person may hold or not, counts where it hides a field.
 * Pages, menu and views come from the proposal; for someone who may not publish only pages and
 * menu, as in their preview of the draft (§8.3, `pages`): no field and no view of the proposal.
 *
 * The browser is never told which fields the published policy hides. So a field counts as hidden
 * unless it is proven not to be, by one of:
 * - `drawn` lists it;
 * - it is new: its id is in no layer and in no entry of the draft, tombstones included, its `rev`
 *   says the published document never had it (§6.6), and its key is that of no such field of its
 *   type, unless `drawn` lists a field with that key;
 * - the server's own pages name it (`namedIn`).
 * A field of the tenant's own that is published, hidden and removed in the draft leaves no entry
 * there. So an id, or a word of a formula with the prefix of a tenant's keys, that nothing the
 * browser holds explains and the server's own pages do not name, is named by no page either.
 * Where that leaves out a field that only the draft has, the answer shows less than the server's
 * preview would. What it cannot see: that a new field of the proposal or a shown one has the key
 * of such a removed one, or the published key of a hidden field that the draft made again with
 * another key; or that the draft gave its id to an object of another kind. The new field
 * is then drawn, marked and empty, with the views that name it, and a formula with that key, or
 * that id, stays on the pages: always what the draft or the proposal says itself, never a value.
 */
export function resolveProposed(input: ProposedInput): ResolvedConfig {
  const { drawn, layers, user } = input;
  // §8.2: whoever has a preview of their own has a `config.*` grant. An answer without one was made
  // for something else, such as a preview as portal roles, whose rules are not those below.
  if (!CONFIG_GRANT_KEYS.some((key) => drawn.grants[key])) {
    const { grants } = drawn;
    return { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants };
  }
  const features = new Set(input.features);
  /** Which of the two previews of §8.3 the server drew: the whole draft, or only its pages. */
  const full = drawn.grants['config.publish'];
  const before = effectiveConfig({ layers, doc: input.doc });
  const after = effectiveConfig({ layers, doc: input.proposed });
  const { objects } = after;

  // §5.5: a role the proposal removes is held no more, so what is limited to it goes. In a preview
  // of `pages` the roles are the published ones, whatever the draft or the proposal removes.
  // There only an id the proposal gives to a page, a menu item or a theme is no role (`previewDoc`).
  // One it makes a portal role is held by no member either (§5.13).
  const roleIds = new Set(
    ofKind(objects, 'role').flatMap((r) => (isMemberRole(r.body) ? [r.id] : [])),
  );
  const taken = new Set(
    objects.flatMap((o) => (PREVIEW_DRAFT_KINDS.includes(o.kind) ? [o.id] : [])),
  );
  const heldRoleIds = drawn.heldRoleIds.filter((id) => (full ? roleIds.has(id) : !taken.has(id)));
  const held = new Set(heldRoleIds);

  // The types and fields the proposal's own rules show to the drawn roles, as `resolve` has them.
  let schemaView: SchemaView | undefined;
  const schemaOf = (): SchemaView => {
    schemaView ??= toSchemaView(after);
    return schemaView;
  };
  const heldRoles = user.id === null ? [] : rolesOf(after, heldRoleIds, schemaOf);
  const fieldsFor = (roles: readonly RoleDef[]): Map<string, ResolvedField[]> =>
    new Map(
      resolveRecordTypes(after, roles, buildAccessPolicy(roles, { id: user.id }), schemaOf).map(
        (t) => [t.id, t.fields],
      ),
    );
  const afterTypes = fieldsFor(heldRoles);

  const entries = entriesOf(layers, input.doc);
  const known = new Set(entries.map((e) => e.id));
  for (const o of objects) if (o.rev > 1) known.add(o.id);

  // A role the proposal makes a member's role (a removal undone, a portal role turned back, a new
  // one) may be assigned to the person: the server would then hold it, and the browser cannot
  // know. A field is hidden when every held role that reads its type hides it (permissions.md
  // §2.3), so where no held role reads a type, such a role hides fields that the others show. A
  // field counts only when it also shows with each such role. One at a time is enough: what
  // several hide together, each hides alone. A member's role of the draft that the server's answer
  // does not hold is not assigned, so it is not asked.
  if (full && user.id !== null) {
    const wereMembers = new Set(
      ofKind(before.objects, 'role').flatMap((r) => (isMemberRole(r.body) ? [r.id] : [])),
    );
    const back = [...roleIds].filter((id) => !wereMembers.has(id));
    for (const role of rolesOf(after, back, schemaOf)) {
      const withIt = fieldsFor([...heldRoles, role]);
      for (const [typeId, fields] of afterTypes) {
        const there = new Set((withIt.get(typeId) ?? []).map((f) => f.id));
        afterTypes.set(
          typeId,
          fields.filter((f) => there.has(f.id)),
        );
      }
    }
  }
  const drawnFields = new Map(drawn.recordTypes.flatMap((t) => t.fields.map((f) => [f.id, f])));
  const knownKeys = fieldKeysOf(entries, drawnFields);

  // §5.8, §8.3
  const recordTypes = drawn.recordTypes.map((type): ResolvedRecordType => {
    const drawnKeys = new Set(type.fields.map((f) => f.key));
    const keyTaken = (key: string): boolean =>
      !drawnKeys.has(key) &&
      (knownKeys.get(type.id)?.has(key) === true || knownKeys.get(null)?.has(key) === true);
    const added = (full ? (afterTypes.get(type.id) ?? []) : []).filter((f) => {
      const there = drawnFields.get(f.id);
      return (
        (there === undefined ? !known.has(f.id) : there.unpublished === true) && !keyTaken(f.key)
      );
    });
    const fields = [
      ...type.fields.filter((f) => f.unpublished !== true),
      ...added.map(unpublishedField),
    ];
    fields.sort((a, b) => a.order - b.order || byCodeUnit(a.id, b.id));
    return { ...type, fields };
  });

  // §5.9, §8.3: what no page may name. A type the person cannot read is drawn as such, its block
  // kept, only with fields proven to be no published ones.
  const named = namedIn(drawn.pages);
  // The key proves a field only where the server cleaned the pages of the keys of the draft too: in
  // a preview of `pages` a field may have another key in the draft than the published one it hides.
  const isNamed = (f: { id: string; key: string }): boolean =>
    named.ids.has(f.id) || (full && named.keys.has(f.key));
  const shown = new Set(recordTypes.flatMap((t) => t.fields.map((f) => f.id)));
  const draftFields = new Map(ofKind(before.objects, 'field').map((f) => [f.id, f]));
  // The keys the browser can explain. A field named by its id alone explains none, and in a preview
  // of `pages` a shown field has its published key, whatever the draft calls it.
  const shownKeys = new Set(recordTypes.flatMap((t) => t.fields.map((f) => f.key)));
  const drawnTypeIds = new Set(drawn.recordTypes.map((t) => t.id));
  for (const [typeId, fields] of afterTypes) {
    if (drawnTypeIds.has(typeId)) continue;
    for (const f of fields) {
      const was = draftFields.get(f.id);
      const proven =
        was === undefined
          ? !known.has(typeId) && !known.has(f.id)
          : was.body.typeId === typeId && was.key === f.key && isNamed(f);
      if (!proven) continue;
      shown.add(f.id);
      if (full && was === undefined) shownKeys.add(f.key);
    }
  }
  const live = new Map(objects.map((o) => [o.id, o]));
  const entryIds = new Set(entries.map((e) => e.id));
  // An id on a page that is nothing here, or that the proposal gives to an object although the
  // published document had it (`rev`) and the draft has not: it may be that of a hidden field.
  const unexplained = (id: string): boolean => {
    const o = live.get(id);
    return o === undefined || (o.rev > 1 && !entryIds.has(id));
  };
  const hiddenFields = [
    ...ofKind(objects, 'field').filter((f) => !shown.has(f.id)),
    // Removed by the draft or the proposal, or live with another key than here.
    ...entries.filter((e) => e.kind === 'field' && !shown.has(e.id) && !isNamed(e)),
  ];
  const ids = new Set(hiddenFields.map((f) => f.id));
  const keys = new Set(hiddenFields.map((f) => f.key));
  const asked = namedIn(ofKind(objects, 'page').map((p) => p.body));
  for (const id of asked.ids) {
    if (unexplained(id) && !shown.has(id) && !named.ids.has(id)) ids.add(id);
  }
  for (const key of asked.keys) {
    if (key.startsWith(TENANT_KEY_PREFIX) && !shownKeys.has(key) && !named.keys.has(key)) {
      keys.add(key);
    }
  }
  // `trimBlocks` and `pageHead` clean only where there is an id to clean: a text the keys clean anyway.
  if (ids.size === 0) for (const key of keys) ids.add(`{= ${key} }`);
  const { pages: trimmed, reached } = pagesFor(objects, features, held, 'members', { ids, keys });
  // §5.6, at its end, as `resolve` does it: no way to a page that is not left, no page left empty.
  const pages = closePages(trimmed, reached);

  const pageIds = new Set(pages.map((p) => p.id));
  const homePageId = [input.openPageId, drawn.homePageId].find(
    (id): id is string => id !== undefined && pageIds.has(id),
  );
  // A preview of `pages` has the published views, never one of the draft (§8.3).
  let views = (drawn.views ?? []).filter(
    (v) => !taken.has(v.id) && held.size === drawn.heldRoleIds.length,
  );
  if (full) {
    views = features.has(VIEWS_FEATURE)
      ? resolveViews(ofKind(objects, 'view'), recordTypes, held, 'members')
      : [];
  }
  const dataSources = proposedSources(drawn, objects, input.features);
  return {
    recordTypes,
    navigation: resolveNavigation(ofKind(objects, 'nav_item'), pageIds, held, 'members'),
    pages,
    roles: drawn.roles,
    heldRoleIds,
    grants: drawn.grants,
    ...(homePageId === undefined ? {} : { homePageId }),
    ...(views.length === 0 ? {} : { views }),
    ...(dataSources.length === 0 ? {} : { dataSources }),
  };
}

function resolve(
  input: ConfigInput,
  roles: readonly string[],
  user: PolicyUser,
  audience: RoleAudience,
  live?: LiveSide,
  member: AccessPolicy | undefined = live?.member,
): ResolvedPreview {
  // §5.2, §5.3: every document is read (a bad one throws), the layers laid over each other
  const effective = effectiveConfig(input);
  const { objects } = effective;

  // The schema of this stack, made once: the tag rules of the held roles are expanded with it
  // (design part 12, 2.12), and the policy is made effective on it when the stack has formulas.
  // The roles of a preview's published side (`live`) come expanded with the published schema.
  let schemaView: SchemaView | undefined;
  const schemaOf = (): SchemaView => {
    schemaView ??= toSchemaView(effective);
    return schemaView;
  };

  // §5.5, §5.13: only roles of the audience are held
  const heldRoles = user.id === null ? [] : rolesOf(effective, roles, schemaOf, audience);
  const heldRoleIds = heldRoles.map((r) => r.id);
  const held = new Set(heldRoleIds);
  // The data side: this stack and the held roles or, for a preview, the published ones (§8.3).
  const data: LiveSide = live ?? { effective, held: heldRoles };
  const dataSchemaOf = live === undefined ? schemaOf : () => toSchemaView(data.effective);
  // Only the id: a rule that uses a user's attributes is opaque (§5.8), and no attribute reaches
  // the result. What the user's own policy does not open is taken out below (`member`). §5.13:
  // portal roles are not shown a stored value made of records they may not read.
  const policyOf = (of: readonly RoleDef[], who: RoleAudience, schemaOfStack: () => SchemaView) => {
    const built = buildAccessPolicy(of, { id: user.id });
    return who === 'portal' ? portalPolicy(built, schemaOfStack()) : built;
  };
  let policy = policyOf(data.held, live === undefined ? audience : 'members', dataSchemaOf);
  // §5.13: nobody of the portal has a grant, whatever a role says.
  let grants = grantsOf(audience === 'portal' ? [] : data.held);
  if (data.viewed !== undefined) {
    policy = intersectPolicies(policy, policyOf(data.viewed, audience, dataSchemaOf));
    const theirs = grantsOf(data.viewed);
    grants = { ...grants };
    for (const key of GRANT_KEYS) grants[key] = grants[key] && theirs[key];
  }
  if (member !== undefined) policy = withinMember(policy, member);

  // §5.8
  const recordTypes = resolveRecordTypes(
    data.effective,
    [...data.held, ...(data.viewed ?? [])],
    policy,
    dataSchemaOf,
    audience,
  );

  // §5.9: the live fields in no type's `fields` (hidden by a field rule, by the effective policy,
  // or because the type may not be read): no page names them. In a preview the fields only the
  // draft has are drawn beside the published ones (§8.3).
  let drawnTypes = recordTypes;
  let hiddenFields: Hidden;
  if (live === undefined) {
    hiddenFields = hiddenIn(
      [effective],
      new Set(recordTypes.flatMap((t) => t.fields.map((f) => f.id))),
    );
  } else {
    const draftPolicy = policyOf(heldRoles, audience, schemaOf);
    const draftTypes = resolveRecordTypes(effective, heldRoles, draftPolicy, schemaOf, audience);
    drawnTypes = withDraftFields(recordTypes, live.effective, draftTypes);
    hiddenFields = hiddenInPreview(drawnTypes, live.effective, effective, draftTypes);
  }

  // §5.4, §5.6, §5.9
  const features = new Set(input.features);
  const { pages: trimmed, reached } = pagesFor(objects, features, held, audience, hiddenFields);
  const trimmedPages = trimmed.map(({ page }) => page);

  // §5.6, at its end: before the home page and the navigation, which name only pages that are left
  const closed = closePages(trimmed, reached);
  const untouched =
    closed.length === trimmedPages.length && closed.every((page, i) => page === trimmedPages[i]);
  const resolvedPages = untouched ? trimmedPages : closed;

  // §5.9: the home page, chosen from the pages that are left
  const keptPageIds = new Set(resolvedPages.map((page) => page.id));
  const homePageId = ofKind(objects, 'role')
    .filter((r) => held.has(r.id))
    .sort(byRoleOrder)
    .map((r) => r.body.homePageId)
    .find((id): id is string => id !== undefined && keptPageIds.has(id));

  // §5.7
  const navigation = resolveNavigation(ofKind(objects, 'nav_item'), keptPageIds, held, audience);

  // §5.9
  // Every role for a member, a portal role marked; for the portal only the held ones (§5.13): the
  // names of the tenant's other roles are not for its customers.
  const resolvedRoles: ResolvedRole[] = ofKind(data.effective.objects, 'role')
    .filter((r) => audience === 'members' || held.has(r.id))
    .sort(byKeyThenId)
    .map((r) => ({
      id: r.id,
      key: r.key,
      name: r.body.name,
      ...(isPortalRole(r.body) ? { audience: 'portal' as const } : {}),
    }));

  let stored: readonly ResolvedPage[] | undefined;
  const pagesStored = (): readonly ResolvedPage[] => {
    stored ??=
      hiddenFields.ids.size === 0
        ? trimmedPages
        : pagesFor(objects, features, held, audience, NONE).pages.map(({ page }) => page);
    return stored;
  };

  // §5.12: in a preview the published ones, whatever the draft says; the draft's only to whoever
  // may write and publish them, and judged with the published roles too (§8.3).
  const fromDraft = live === undefined || previewsDraftSources(grantsOf(live.held));
  // §5.13: none for the portal, which has no call that gives their rows.
  const dataSources =
    audience === 'portal'
      ? []
      : resolveDataSources(
          ofKind(fromDraft ? objects : data.effective.objects, 'data_source'),
          data.viewed === undefined ? [data.held] : [data.held, data.viewed],
          input.features,
        );

  // §5.11
  const withTypes = (types: ResolvedRecordType[]): ResolvedConfig => {
    const views = features.has(VIEWS_FEATURE)
      ? resolveViews(ofKind(objects, 'view'), types, held, audience)
      : [];
    const result: ResolvedConfig = {
      recordTypes: types,
      navigation,
      pages: resolvedPages,
      roles: resolvedRoles,
      heldRoleIds,
      grants,
      ...(homePageId === undefined ? {} : { homePageId }),
      ...(views.length === 0 ? {} : { views }),
      ...(dataSources.length === 0 ? {} : { dataSources }),
    };
    storedPages.set(result, pagesStored);
    return result;
  };
  const config = withTypes(recordTypes);
  // §8.3
  return { config, drawn: live === undefined ? config : withTypes(drawnTypes) };
}

/**
 * The pages of a result of `resolveConfig` as §5.4 and §5.6 keep them, before §5.9 removed the
 * parts that name a field hidden from the user and before `closePages`: a page left empty, the
 * blocks of a tab that went and a button to a page the user does not get are in them. Server only, never sent to a browser: the print
 * path reads its templates here (design part 10, 2.14, 2.15), so a hidden field a template names
 * is still blanked, or refused in strict mode, rather than silently gone. The title a print
 * answer gives is not read here but from the result's `pages` (`titleOfPage` of `@erp/server`).
 * For an object that `resolveConfig` did not return (a copy, a test's own), its `pages`.
 */
export function pagesAsStored(config: ResolvedConfig): readonly ResolvedPage[] {
  return storedPages.get(config)?.() ?? config.pages;
}

/**
 * Server only: `copy`, a clone of `original` (a result of `resolveConfig`, such as the loader's
 * frozen cache entry), answers `pagesAsStored` with `keep` of what `original` answers, computed
 * when first asked. Nothing happens for an `original` that `resolveConfig` did not return.
 */
export function copyStoredPages(
  original: ResolvedConfig,
  copy: ResolvedConfig,
  keep: (pages: readonly ResolvedPage[]) => readonly ResolvedPage[],
): void {
  const of = storedPages.get(original);
  if (of === undefined) return;
  let kept: readonly ResolvedPage[] | undefined;
  storedPages.set(copy, () => {
    kept ??= keep(of());
    return kept;
  });
}
