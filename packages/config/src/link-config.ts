// What a public link's configuration holds (permissions.md §5.9, "No member"; T20DS04d): the portal
// resolution for the link's role, cut down to the link's page and the record types it reads, by a list
// of what may stand in it. What stands in no list goes, so a part added to configurations later is
// closed until somebody puts it on one: the lists are held to the types here (`satisfies`), to the API
// schema (`packages/api-contract/test/link-config.test.ts`) and to the settings of the blocks
// (`packages/blocks/test/link-config.test.ts`). Then what names a member goes, and every id of
// something the configuration does not hold, each as a part that names a hidden field does (§5.9 of
// configuration.md). Pure. Not in the index of the package: only the server's `portal-link.ts` uses it.
import { grantsOf } from '@erp/permissions';
import type {
  Action,
  ActionKind,
  BlockNode,
  FieldOption,
  JsonObject,
  PageParam,
  PageVariable,
  ParamType,
  ResolvedAccess,
  ResolvedConfig,
  ResolvedField,
  ResolvedPage,
  ResolvedRecordType,
} from './contract.ts';
import { type Hidden, ID_IN_TEXT, pageHead, trimBlocks } from './resolve.ts';

// ---------- the lists ----------

/** What becomes of a part: kept whole, left out, or kept with the members its own list keeps. */
export type Rule = 'kept' | 'left out' | Parts;
export interface Parts {
  readonly [member: string]: Rule;
}
/** The names of the members of `T`, of every form of it. */
type MembersOf<T> = T extends unknown ? keyof T : never;
/** A list that names every member of `T`. */
type PartsOf<T> = Record<MembersOf<T>, Rule>;

/** `empty`: the member is required, so it stands there with nothing in it (`linkConfig`). */
export const LINK_CONFIG = {
  recordTypes: 'kept',
  pages: 'kept',
  navigation: 'empty',
  roles: 'empty',
  heldRoleIds: 'empty',
  grants: 'empty',
  homePageId: 'left out',
  // No setting of a portal block names a view. One that does gets no place below before views have one.
  views: 'left out',
  dataSources: 'left out',
} as const satisfies Record<keyof ResolvedConfig, 'kept' | 'left out' | 'empty'>;
/** A configuration with exactly the members `LINK_CONFIG` does not leave out. */
type ToldConfig = Pick<
  ResolvedConfig,
  {
    [K in keyof ResolvedConfig]-?: (typeof LINK_CONFIG)[K] extends 'left out' ? never : K;
  }[keyof ResolvedConfig]
>;

export const LINK_PARAM = {
  name: 'kept',
  type: 'kept',
  required: 'kept',
} as const satisfies PartsOf<PageParam>;

/** `initial` only for the types of `LINK_INITIAL`. */
export const LINK_VARIABLE = {
  name: 'kept',
  type: 'kept',
  initial: 'kept',
} as const satisfies PartsOf<PageVariable>;

/** Whether the first value of a variable stays, by its type. */
export const LINK_INITIAL = {
  text: 'kept',
  number: 'kept',
  boolean: 'kept',
  date: 'kept',
  id: 'left out',
} as const satisfies Record<ParamType, 'kept' | 'left out'>;

export const LINK_PAGE = {
  id: 'kept',
  key: 'kept',
  title: 'kept',
  params: LINK_PARAM,
  vars: LINK_VARIABLE,
  // By `LINK_NODE` and `LINK_BLOCKS`.
  root: 'kept',
} as const satisfies PartsOf<ResolvedPage>;

/** `settings`, `children` and `slots` by the block's own list, `on` by `LINK_ACTIONS`. */
export const LINK_NODE = {
  id: 'kept',
  type: 'kept',
  v: 'kept',
  settings: 'kept',
  on: 'kept',
  visibleWhen: 'kept',
  children: 'kept',
  slots: 'kept',
  roles: 'left out',
} as const satisfies PartsOf<BlockNode>;

/** What an event may do through a link: set a variable of the page it shows, nothing else. */
export const LINK_ACTIONS = {
  openPage: 'left out',
  openDrawer: 'left out',
  openModal: 'left out',
  createRecord: 'left out',
  updateRecord: 'left out',
  runWorkflow: 'left out',
  setVariable: { do: 'kept', name: 'kept', value: 'kept' } satisfies PartsOf<
    Extract<Action, { do: 'setVariable' }>
  >,
} as const satisfies Record<ActionKind, 'left out' | Parts>;

/** `when` never stands in an access of the portal (configuration.md §5.13): it is `opaque` there. */
const LINK_RULE = {
  allow: 'kept',
  opaque: 'kept',
  when: 'left out',
} as const satisfies PartsOf<ResolvedAccess>;

export const LINK_FIELD = {
  id: 'kept',
  key: 'kept',
  typeId: 'kept',
  type: 'kept',
  name: 'kept',
  order: 'kept',
  required: 'kept',
  indexed: 'kept',
  column: 'kept',
  options: { id: 'kept', label: 'kept' } satisfies PartsOf<FieldOption>,
  // Also of a type the link does not read: it tells that type's id and no more.
  targetTypeId: 'kept',
  unique: 'kept',
  onDelete: 'kept',
  // A number pattern may name a field the link is not shown.
  autoNumber: {
    prefix: 'left out',
    digits: 'left out',
    pattern: 'left out',
    dateFieldId: 'left out',
    perFieldId: 'left out',
    at: 'left out',
  } satisfies PartsOf<NonNullable<ResolvedField['autoNumber']>>,
  computed: { formula: 'kept', stored: 'kept' } satisfies PartsOf<
    NonNullable<ResolvedField['computed']>
  >,
  // Never given to the portal.
  defaultValue: 'left out',
  tags: 'left out',
  // Only a condition that names no member and no foreign id (`withConditions`).
  showWhen: { formula: 'kept' } satisfies PartsOf<NonNullable<ResolvedField['showWhen']>>,
  orgUnitDefault: 'kept',
  readonly: 'kept',
  // Of a preview only.
  unpublished: 'left out',
} as const satisfies PartsOf<ResolvedField>;

export const LINK_TYPE = {
  id: 'kept',
  key: 'kept',
  name: 'kept',
  pluralName: 'kept',
  storage: 'kept',
  table: 'kept',
  labelFieldId: 'kept',
  fields: LINK_FIELD,
  access: {
    read: LINK_RULE,
    create: LINK_RULE,
    update: LINK_RULE,
    delete: LINK_RULE,
    export: LINK_RULE,
  } satisfies PartsOf<ResolvedRecordType['access']>,
  // Nobody fills a form through a link.
  rules: 'left out',
} as const satisfies PartsOf<ResolvedRecordType>;

/**
 * What becomes of one path of a block's settings. `kept`: a plain value, a list of plain values, or an
 * object or a list whose members have paths of their own. `whole`: a language map or an expression, one
 * path whatever it holds. `needed`: as `kept`, a list the block is faulty without: where it is empty
 * the block goes.
 */
export type SettingRule = 'kept' | 'whole' | 'needed' | 'left out';
export interface LinkBlock {
  /** Which blocks under it the block draws (its definition's `slots`; for tabs, one slot per tab). */
  readonly draws: 'nothing' | 'children' | 'slots';
  /** By path, as `settingsJsonSchema` of `@erp/blocks` gives them: `columns[].field`. */
  readonly settings: Readonly<Record<string, SettingRule>>;
  /**
   * The paths among `settings` that only an older version of the block has. Stored nodes still hold
   * them, and the browser brings them to the block's version, so a path that leaves a block stays here.
   */
  readonly older?: readonly string[];
}

/** The blocks of the portal (their `audiences` hold `portal`), by the type of a node. */
export const LINK_BLOCKS: Readonly<Record<string, LinkBlock>> = {
  board: {
    draws: 'nothing',
    settings: {
      typeId: 'kept',
      columnFieldId: 'kept',
      titleFieldId: 'kept',
      cardFieldIds: 'kept',
      filter: 'whole',
      sumFieldId: 'kept',
      pageSize: 'kept',
      // The portal converts nothing: its totals take no `convert`.
      convertMoney: 'left out',
    },
  },
  button: { draws: 'nothing', settings: { label: 'whole', style: 'kept' } },
  chart: {
    draws: 'nothing',
    settings: {
      typeId: 'kept',
      filter: 'whole',
      groupBy: 'kept',
      'groupBy.field': 'kept',
      'groupBy.period': 'kept',
      measure: 'kept',
      'measure.fn': 'kept',
      'measure.field': 'kept',
      kind: 'kept',
      label: 'whole',
      // The portal converts nothing: its totals take no `convert`.
      convertMoney: 'left out',
    },
  },
  detail: {
    draws: 'nothing',
    settings: {
      typeId: 'kept',
      recordId: 'kept',
      'recordId.value': 'kept',
      'recordId.var': 'kept',
      sections: 'needed',
      'sections[].title': 'whole',
      'sections[].fields': 'needed',
      showPdf: 'kept',
    },
  },
  figure: {
    draws: 'children',
    settings: {
      typeId: 'kept',
      filter: 'whole',
      measure: 'kept',
      'measure.fn': 'kept',
      'measure.field': 'kept',
      label: 'whole',
      format: 'kept',
      // The portal converts nothing: its totals take no `convert`.
      convertMoney: 'left out',
    },
  },
  form: {
    draws: 'nothing',
    settings: {
      typeId: 'kept',
      mode: 'kept',
      recordId: 'kept',
      'recordId.value': 'kept',
      'recordId.var': 'kept',
      sections: 'needed',
      'sections[].title': 'whole',
      'sections[].fields': 'needed',
      // The values a new record starts with; a link makes none.
      defaults: 'left out',
      'defaults[].field': 'left out',
      'defaults[].from': 'left out',
      'defaults[].from.value': 'left out',
      'defaults[].from.var': 'left out',
      'defaults[].from.field': 'left out',
    },
  },
  list: {
    draws: 'nothing',
    settings: {
      typeId: 'kept',
      columns: 'needed',
      'columns[].field': 'kept',
      'columns[].total': 'kept',
      filter: 'whole',
      sort: 'kept',
      'sort[].field': 'kept',
      'sort[].dir': 'kept',
      pageSize: 'kept',
      userFilter: 'kept',
      // The portal converts nothing: its totals take no `convert`.
      convertMoney: 'left out',
    },
  },
  tabs: {
    draws: 'slots',
    settings: {
      tabs: 'needed',
      'tabs[].id': 'kept',
      'tabs[].label': 'whole',
      variable: 'kept',
    },
  },
  text: { draws: 'children', settings: { text: 'whole' } },
};

// ---------- by the lists ----------

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const isPlain = (v: unknown): boolean => v === null || typeof v !== 'object';
/** The entry of a list by a name that comes from data. */
const entryOf = <T>(list: Readonly<Record<string, T>>, name: string): T | undefined =>
  Object.hasOwn(list, name) ? list[name] : undefined;

/** `value` by its rule; undefined when nothing of it stays. A list is judged element by element. */
function part(value: unknown, rule: Rule | undefined): unknown {
  if (rule === 'kept') return value;
  if (rule === undefined || rule === 'left out') return undefined;
  if (Array.isArray(value)) return value.map((x) => part(x, rule)).filter((x) => x !== undefined);
  if (!isObject(value)) return undefined;
  const kept = Object.entries(value).flatMap(([name, x]) => {
    const its = part(x, entryOf(rule, name));
    return its === undefined ? [] : [[name, its] as const];
  });
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
}

type SettingList = LinkBlock['settings'];

/** The members of an object of settings by `list`, whose paths under it start with `prefix`. */
const settingsUnder = (holder: Record<string, unknown>, prefix: string, list: SettingList) =>
  Object.fromEntries(
    Object.entries(holder).flatMap(([name, value]) => {
      // A name written like a path (`columns[].field`) is not the member that path means.
      const kept = /[.[]/.test(name) ? undefined : setting(value, `${prefix}${name}`, list);
      return kept === undefined ? [] : [[name, kept]];
    }),
  );

/** The value of the setting at `path` by `list`, the settings of its block; undefined when it goes. */
function setting(value: unknown, path: string, list: SettingList): unknown {
  const rule = entryOf(list, path);
  if (rule === undefined || rule === 'left out') return undefined;
  if (rule === 'whole') return value;
  const holds = (prefix: string) => Object.keys(list).some((p) => p.startsWith(prefix));
  if (holds(`${path}[].`)) {
    if (!Array.isArray(value)) return undefined;
    return value.filter(isObject).map((x) => settingsUnder(x, `${path}[].`, list));
  }
  if (holds(`${path}.`))
    return isObject(value) ? settingsUnder(value, `${path}.`, list) : undefined;
  if (Array.isArray(value)) return value.filter(isPlain);
  return isPlain(value) ? value : undefined;
}

const isBlock = (node: BlockNode | null): node is BlockNode => node !== null;

/** A node with everything under it by the lists; null for a block a link is not shown. */
function listedNode(node: BlockNode): BlockNode | null {
  const block = entryOf(LINK_BLOCKS, node.type);
  if (block === undefined) return null;
  // A form for a new record. One without `mode` edits, and through a link only shows, its record.
  const { mode } = node.settings;
  if (node.type === 'form' && mode !== undefined && mode !== 'edit') return null;
  const { settings, on, children, slots, ...rest } = part(node, LINK_NODE) as BlockNode;
  const out: BlockNode = {
    ...rest,
    settings: settingsUnder(settings, '', block.settings) as JsonObject,
  };
  const actions = Object.entries(on ?? {}).flatMap(([event, action]) => {
    const kept = part(action, entryOf(LINK_ACTIONS, action.do));
    return kept === undefined ? [] : [[event, kept as Action] as const];
  });
  if (actions.length > 0) out.on = Object.fromEntries(actions);
  if (children !== undefined && block.draws === 'children') {
    out.children = children.map(listedNode).filter(isBlock);
  }
  if (slots !== undefined && block.draws === 'slots') {
    out.slots = Object.fromEntries(
      Object.entries(slots).map(([name, list]) => [name, list.map(listedNode).filter(isBlock)]),
    );
  }
  return out;
}

// ---------- what names a member, or something the configuration does not hold ----------

/** How a page names a member: by a system field, by the current user; in a formula by these names. */
const MEMBER_NAMES = ['ownerId', 'createdBy', 'updatedBy', 'user.id'];
const MEMBER_WORDS = new Set(['owner', 'created_by', 'updated_by', 'CURRENT_USER']);
/** No node has `roles` any more: the portal resolution has judged them. */
const NO_ROLES: ReadonlySet<string> = new Set();

/** Every id that stands in a value, at any depth and in any letter case, in lower case. */
const idsIn = (value: unknown): Set<string> =>
  new Set(
    [...JSON.stringify(value).toLowerCase().matchAll(ID_IN_TEXT)].map(([, id]) => id as string),
  );

/** Whether a value names something of `hidden`, as §5.9 has it for the parts of a node. */
function names(value: unknown, hidden: Hidden): boolean {
  const settings = { value } as JsonObject;
  return trimBlocks({ id: '', type: '', v: 1, settings }, NO_ROLES, hidden)?.settings !== settings;
}

/** The blocks right under a node. */
const under = (node: BlockNode): BlockNode[] => [
  ...(node.children ?? []),
  ...Object.values(node.slots ?? {}).flat(),
];
/** A node and every block under it. */
const blocksOf = (node: BlockNode): BlockNode[] => [node, ...under(node).flatMap(blocksOf)];

/** A node with, at any depth, only the actions that name nothing of `hidden`. */
function actionsJudged(node: BlockNode, hidden: Hidden): BlockNode {
  const { on, children, slots, ...rest } = node;
  const judged = (list: readonly BlockNode[]) => list.map((x) => actionsJudged(x, hidden));
  const actions = Object.entries(on ?? {}).filter(([, action]) => !names(action, hidden));
  return {
    ...rest,
    ...(actions.length === 0 ? {} : { on: Object.fromEntries(actions) }),
    ...(children === undefined ? {} : { children: judged(children) }),
    ...(slots === undefined
      ? {}
      : {
          slots: Object.fromEntries(
            Object.entries(slots).map(([name, list]) => [name, judged(list)]),
          ),
        }),
  };
}

/** What stands at a path of settings: one value for each element of the lists on the way. */
function valuesAt(settings: JsonObject, path: string): unknown[] {
  let found: unknown[] = [settings];
  for (const step of path.split('.')) {
    const name = step.replace('[]', '');
    found = found.map((holder) => (isObject(holder) ? holder[name] : undefined));
    if (step !== name) found = found.flatMap((list) => (Array.isArray(list) ? list : []));
  }
  return found;
}

/**
 * A node without what is left with nothing, from the leaves up; null when it goes itself: a button
 * without an action, a block without a list it needs. Of tabs only those stay whose slot holds a
 * block, and only their slots: the label of another tells what the link is not shown.
 */
function settled(node: BlockNode): BlockNode | null {
  if (node.type === 'button' && node.on === undefined) return null;
  const out = { ...node };
  if (node.children !== undefined) out.children = node.children.map(settled).filter(isBlock);
  if (node.type === 'tabs') {
    const slots = new Map(
      Object.entries(node.slots ?? {}).map(([name, list]) => [
        name,
        list.map(settled).filter(isBlock),
      ]),
    );
    const tabs = valuesAt(node.settings, 'tabs[]').filter(
      (tab) => isObject(tab) && (slots.get(String(tab.id))?.length ?? 0) > 0,
    ) as JsonObject[];
    const shown = new Set(tabs.map((tab) => String(tab.id)));
    out.settings = { ...node.settings, tabs };
    out.slots = Object.fromEntries([...slots].filter(([name]) => shown.has(name)));
  }
  const needed = Object.entries(entryOf(LINK_BLOCKS, node.type)?.settings ?? {}).flatMap(
    ([path, rule]) => (rule === 'needed' ? [path] : []),
  );
  const filled = needed.every((path) =>
    valuesAt(out.settings, path).every((list) => Array.isArray(list) && list.length > 0),
  );
  return filled ? out : null;
}

/** A page of the lists without what names something of `hidden`, and what goes with it; or null. */
function pageWithout(page: ResolvedPage, hidden: Hidden): ResolvedPage | null {
  const vars = page.vars.map((variable) => {
    const { initial, ...rest } = variable;
    return initial === undefined || !names(initial, hidden) ? variable : rest;
  });
  const head = pageHead({ ...page, vars }, hidden);
  const root = trimBlocks(actionsJudged(page.root, hidden), NO_ROLES, hidden);
  const kept = root === null ? null : settled(root);
  return head === null || kept === null
    ? null
    : { id: page.id, key: page.key, ...head, root: kept };
}

/**
 * The link's page, or null when nothing of it is left to show: it goes whole, or `stored`, its root as
 * the author wrote it, has blocks under it and none is left. `known`: the ids of the record types
 * the configuration holds, their fields and options.
 */
function linkPage(
  page: ResolvedPage,
  stored: BlockNode,
  known: ReadonlySet<string>,
): ResolvedPage | null {
  const listed = part(page, LINK_PAGE) as ResolvedPage;
  const vars = listed.vars.map(({ initial, ...rest }) =>
    initial === undefined || entryOf(LINK_INITIAL, rest.type) !== 'kept'
      ? rest
      : { ...rest, initial },
  );
  const first = listedNode(listed.root);
  let now: ResolvedPage | null = first && { ...listed, vars, root: first };
  while (now !== null) {
    const held = heldBy(now, known);
    const foreign = [...idsIn(now)].filter((id) => !held.has(id));
    const hidden = { ids: new Set([...MEMBER_NAMES, ...foreign]), keys: MEMBER_WORDS };
    const next = pageWithout(now, hidden);
    // A block that went is no longer held, so what names it goes in the next round.
    const same = next !== null && blocksOf(next.root).length === blocksOf(now.root).length;
    now = next;
    if (same) break;
  }
  if (now === null || (under(stored).length > 0 && under(now.root).length === 0)) return null;
  return now;
}

/** `known` with the ids of a page and of its blocks. */
const heldBy = (page: ResolvedPage, known: ReadonlySet<string>): Set<string> =>
  new Set([...known, page.id, ...blocksOf(page.root).map((node) => node.id)]);

/** Whether the show-when condition of a field names a member (`memberJudge` of `portal-link.ts`). */
export type NamesMember = (field: ResolvedField, formula: string) => boolean;

/** The record types by their list, without a condition that names a member or an id not in `held`. */
function withConditions(
  types: readonly ResolvedRecordType[],
  held: ReadonlySet<string>,
  namesMember: NamesMember,
): ResolvedRecordType[] {
  const stays = (field: ResolvedField, formula: string) =>
    [...idsIn(formula)].every((id) => held.has(id)) && !namesMember(field, formula);
  return types.map((type) => ({
    ...type,
    fields: type.fields.map((field) => {
      const { showWhen, ...rest } = field;
      return showWhen === undefined || stays(field, showWhen.formula) ? field : rest;
    }),
  }));
}

/**
 * What a link on the page `pageId` is told of `config`, the portal resolution within the link's policy;
 * null when `config` has no such page or nothing of it is left. `stored` is the root of the page as
 * its author wrote it. The result holds nothing of the link itself, as `config` does not.
 */
export function linkConfig(
  config: ResolvedConfig,
  pageId: string,
  stored: BlockNode,
  namesMember: NamesMember,
): ResolvedConfig | null {
  const from = config.pages.find((p) => p.id === pageId);
  if (from === undefined) return null;
  const types = config.recordTypes
    .filter((type) => type.access.read.allow)
    .map((type) => part(type, LINK_TYPE) as ResolvedRecordType);
  const known = idsIn(
    types.flatMap((type) => [
      type.id,
      ...type.fields.flatMap((f) => [f.id, ...(f.options ?? []).map((o) => o.id)]),
    ]),
  );
  const page = linkPage(from, stored, known);
  if (page === null) return null;
  const told: ToldConfig = {
    recordTypes: withConditions(types, heldBy(page, known), namesMember),
    pages: [page],
    navigation: [],
    roles: [],
    heldRoleIds: [],
    grants: grantsOf([]),
  };
  return told;
}
