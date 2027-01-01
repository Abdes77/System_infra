// What the access pages say (QU02.7, QU02.8; autobuild/steps/TUI02S11.md): an answer of
// `access.explain` in words. The server judges; nothing here computes a right. Where an answer is
// `null`, `other` or names no field, the words say that something is not known or not seen, never
// "yes", and no id is ever shown.
import { idsIn, type sentenceOf, treeOfLines } from '@erp/builder/condition/words';
import type { ResolvedConfig } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { SYSTEM_FIELDS } from '@erp/records/model';
import { useQueries, useQuery } from '@tanstack/react-query';
import { api, queryClient } from '../../api';

export type Explanation = Awaited<ReturnType<typeof api.access.explain>>;
export type RoleExplain = Explanation['total'];
export type ActionExplain = RoleExplain['actions'][number];
export type RecordType = ResolvedConfig['recordTypes'][number];

type Names = Parameters<typeof sentenceOf>[1];
export type Node = ReturnType<typeof treeOfLines>;

// ---------- the address ----------

const PATH = '/settings/access-explain';

/** What the address asks about; `''` for what it does not say. */
export interface At {
  member: string;
  type: string;
  record: string;
}

export function addressOf(search: string): At {
  const read = new URLSearchParams(search);
  return {
    member: read.get('member') ?? '',
    type: read.get('type') ?? '',
    record: read.get('record') ?? '',
  };
}

export function hrefOf(at: At): string {
  const written = new URLSearchParams();
  for (const key of ['member', 'type', 'record'] as const) {
    if (at[key]) written.set(key, at[key]);
  }
  return written.size > 0 ? `${PATH}?${written}` : PATH;
}

// ---------- verdicts ----------

/** Any `t` of the catalog, whatever namespaces it was made with: keys here are put together. */
type T = (key: never, values: never) => unknown;

/** `some` and `other` are answers about a type only; `depends` about a record only. */
export type Verdict = 'yes' | 'some' | 'other' | 'no' | 'depends';

/**
 * Whether an answer is about the record given. `create` never is: it makes another record, and its
 * `holds` asks whether the person may read this one, so it would say "No" of somebody who may create.
 */
export const isAboutRecord = (action: string, onRecord: boolean): boolean =>
  onRecord && action !== 'create';

/**
 * `allow` is read first: a rule the engine refused says "No" whatever stands beside it. About a
 * record `holds` decides, and `null` depends on something the reader cannot see. About a type a
 * condition that the lines do not say (`other`) is never a yes.
 */
export function verdictOf(action: ActionExplain, onRecord: boolean): Verdict {
  if (!action.allow) return 'no';
  if (isAboutRecord(action.action, onRecord)) {
    return action.holds === null ? 'depends' : action.holds ? 'yes' : 'no';
  }
  if (action.condition === 'none') return 'yes';
  return action.condition === 'lines' ? 'some' : 'other';
}

/** The answers about a type, the least first. */
const REACH: readonly Verdict[] = ['no', 'other', 'some', 'yes'];

/**
 * The answer about a type for all roles together: whatever is done to a record needs `read` of it
 * too, so no such answer says more than the one for `read`. About a record the server has done so.
 */
export function totalVerdictOf(
  action: ActionExplain,
  read: ActionExplain | undefined,
  onRecord: boolean,
): Verdict {
  const own = verdictOf(action, onRecord);
  if (onRecord || read === undefined || action.action === 'create') return own;
  const most = verdictOf(read, onRecord);
  return REACH.indexOf(most) < REACH.indexOf(own) ? most : own;
}

/**
 * The rule the roles make together for one action, as the engine joins them (permissions.md §2.2):
 * the conditions of the roles without links, in the order of the roles (the answer has them by id,
 * as the engine does), and each different link once, with the condition of its role. Two roles
 * with the same link rule add one link; two with the same condition add it twice.
 */
function joinedRule(roles: readonly RoleExplain[], action: string): string {
  const plain: ActionExplain['conditions'][] = [];
  const links = new Set<string>();
  for (const role of roles) {
    const own = role.actions.find((a) => a.action === action);
    if (own === undefined || own.condition === 'none') continue;
    if (own.branches.length > 0) {
      for (const link of own.branches) {
        links.add(JSON.stringify([link.field, link.action ?? 'read', own.conditions]));
      }
      continue;
    }
    // A named action asks for `read` too, so a role that has no reading rule at all is answered
    // "no" for it alone, and its rule for the action still counts beside the other roles.
    const read = role.actions.find((a) => a.action === 'read');
    const addsOnly =
      action !== 'read' && read?.allow !== true && !role.refusals.some((r) => r.action === 'read');
    if (own.allow || addsOnly) plain.push(own.conditions);
  }
  // One condition stands as it is; several stand under one `or`, as in the answer for all roles.
  const joined =
    plain.length === 1
      ? plain
      : plain.map((lines, i) =>
          lines.map((l) => ({ ...l, path: ['or', String(i), l.path].filter(Boolean).join('.') })),
        );
  return JSON.stringify([joined.flat(), [...links]]);
}

/**
 * Whether these rules give a list (CSV) and no PDF: reading and exporting are both limited, not by
 * the same rule, and one of them by links (permissions.md §2.13, fail closed). `read` and
 * `exporting` are the answers for all roles together; whether the two rules are the same is read
 * from the roles' own parts, joined as the engine joins them. Worked out from the answer alone: a
 * difference in what the reader cannot see is not told.
 */
export function closesPdf(
  read: ActionExplain | undefined,
  exporting: ActionExplain | undefined,
  roles: readonly RoleExplain[],
): boolean {
  const isLimited = (x: ActionExplain | undefined): x is ActionExplain =>
    x?.allow === true && x.condition !== 'none';
  if (!isLimited(read) || !isLimited(exporting)) return false;
  if (read.branches.length + exporting.branches.length === 0) return false;
  return joinedRule(roles, read.action) !== joinedRule(roles, exporting.action);
}

/** A call of `t` with a key that is put together. */
const say = (t: T, key: string, values?: Record<string, unknown>): string =>
  String(t(key as never, (values ?? {}) as never));

export const verdictText = (t: T, verdict: Verdict): string => say(t, `access:explain.${verdict}`);

// ---------- names ----------

/** What the variables of a condition stand for, said of the person: "my units" would be the reader's. */
const VARIABLES: Readonly<Record<string, string>> = {
  'user.id': 'access:explain.var.user',
  now: 'builder:condition.var.now',
  'user.orgUnits': 'access:explain.var.orgUnits',
  'user.orgUnitsBelow': 'access:explain.var.orgUnitsBelow',
  'user.primaryOrgUnit': 'access:explain.var.primaryOrgUnit',
  'user.groups': 'access:explain.var.groups',
  'user.colleagues': 'access:explain.var.colleagues',
  'user.portalRecord': 'builder:condition.var.portalRecord',
};

/** The actions the product itself asks for (`builder:roles.action.*`); any other is said by its key. */
const BUILT_IN_ACTIONS = ['read', 'create', 'update', 'delete', 'export', 'pay', 'post'];
const BUILT_IN_TAGS = ['personal', 'financial', 'secret'];

export const actionName = (t: T, action: string): string =>
  BUILT_IN_ACTIONS.includes(action) ? say(t, `builder:roles.action.${action}`) : action;

export const grantName = (t: T, grant: string): string =>
  say(t, `builder:roles.grant.${grant.replaceAll('.', '_')}`, { defaultValue: grant });

export const tagName = (t: T, tag: string): string =>
  BUILT_IN_TAGS.includes(tag) ? say(t, `builder:data.tags.builtIn.${tag}.name`) : tag;

export const roleNameOf = (t: T, name: Record<string, string> | undefined, lang: string): string =>
  text(name, lang) || say(t, 'access:explain.aRole');

/** The name of a field of the type, a system field included; never its id. */
export function fieldName(t: T, type: RecordType | undefined, id: string, lang: string): string {
  const field = type?.fields.find((f) => f.id === id);
  if (field) return text(field.name, lang);
  if (Object.hasOwn(SYSTEM_FIELDS, id)) return say(t, `records:list.system.${id}`);
  return say(t, 'builder:condition.gone.field');
}

/** The names of the fields of a type, as the words of a condition take them. */
function fieldsOf(t: T, type: RecordType | undefined, lang: string): Names['fields'] {
  if (!type) return {};
  const system = Object.entries(SYSTEM_FIELDS).map(([id, field]) => [
    id,
    {
      name: say(t, `records:list.system.${id}`),
      type: field.type,
      ...(id === 'id' ? { targetTypeId: type.id } : {}),
    },
  ]);
  const own = type.fields.map((f) => [
    f.id,
    {
      name: text(f.name, lang),
      type: f.type,
      ...(f.targetTypeId === undefined ? {} : { targetTypeId: f.targetTypeId }),
      ...(f.options === undefined
        ? {}
        : { options: Object.fromEntries(f.options.map((o) => [o.id, text(o.label, lang)])) }),
    },
  ]);
  return Object.fromEntries([...system, ...own]);
}

/** The tree of the comparisons of an action; none when there is no comparison to show. */
export const nodeOf = (action: ActionExplain): Node | null =>
  action.conditions.length > 0 ? treeOfLines(action.conditions) : null;

/** The most ids one `people.list` and one `records.labels` call take. */
const PEOPLE_AT_ONCE = 100;
const RECORDS_AT_ONCE = 200;

const chunksOf = (ids: readonly string[], size: number): string[][] => {
  const all = [...ids].sort();
  return Array.from({ length: Math.ceil(all.length / size) }, (_, i) =>
    all.slice(i * size, (i + 1) * size),
  );
};

/**
 * What `access.explain` says of a member for a type, and of one record when given. Kept for 30 s,
 * as long as the server keeps the member's roles.
 */
export const explainQuery = (userId: string, typeId: string, recordId: string) => ({
  queryKey: ['access', 'explain', userId, typeId, recordId] as const,
  queryFn: () => api.access.explain({ userId, typeId, ...(recordId ? { recordId } : {}) }),
  retry: false,
  staleTime: 30_000,
});

export const labelsQuery = (typeId: string, ids: string[]) => ({
  queryKey: ['access', 'labels', typeId, ids] as const,
  queryFn: () => api.records.labels({ typeId, ids }),
  retry: false,
  staleTime: 30_000,
});

/**
 * The names the conditions of these actions need: fields from the configuration (only those the
 * reader sees), units, people and records from their own calls. A name still asked for, or one
 * that could not be loaded, says so; one the server does not give stays out, and the words then say
 * a neutral sentence.
 */
export function useConditionNames(
  type: RecordType | undefined,
  actions: readonly ActionExplain[],
  features: readonly string[],
): Names {
  const { t, i18n } = useTranslation(['access', 'builder', 'records', 'common']);
  const fields = fieldsOf(t, type, i18n.language);
  // All conditions of the page at once, so that each name is asked for once.
  const ids = idsIn({ kind: 'all', items: actions.flatMap((a) => nodeOf(a) ?? []) }, fields);

  const wantsUnits = ids.units.length > 0 && features.includes('org.units');
  const unitList = useQuery(
    {
      queryKey: ['access', 'units'],
      queryFn: () => api.org.unitsList(),
      enabled: wantsUnits,
      retry: false,
      staleTime: 30_000,
    },
    queryClient,
  );
  const peopleChunks = chunksOf(ids.people, PEOPLE_AT_ONCE);
  const people = useQueries(
    {
      queries: peopleChunks.map((chunk) => ({
        queryKey: ['access', 'people', chunk],
        queryFn: () => api.people.list({ ids: chunk }),
        retry: false,
        staleTime: 30_000,
      })),
    },
    queryClient,
  );
  const recordChunks = Object.entries(ids.records).flatMap(([typeId, list]) =>
    chunksOf(list, RECORDS_AT_ONCE).map((chunk) => ({ typeId, chunk })),
  );
  const records = useQueries(
    { queries: recordChunks.map(({ typeId, chunk }) => labelsQuery(typeId, chunk)) },
    queryClient,
  );

  const waiting = say(t, 'common:loading');
  const failed = say(t, 'builder:condition.namesFailed');
  /** What stands for the ids of a call that has no answer. */
  const standIn = (ids: readonly string[], isError: boolean) =>
    ids.map((id) => [id, isError ? failed : waiting] as const);

  const unitNames = unitList.data
    ? unitList.data.units.map((u) => {
        const name = text(u.name, i18n.language);
        return [u.id, u.archived ? say(t, 'builder:condition.archived', { name }) : name] as const;
      })
    : // A workspace without units any more is not asked for them: nothing says that one is gone.
      standIn(ids.units, unitList.isError || !wantsUnits);
  // A member who signed up by email may have no name: they are there all the same.
  const personNames = people.flatMap((q, i) =>
    q.data
      ? q.data.people.map((p) => [p.id, p.name || say(t, 'access:explain.unnamed')] as const)
      : standIn(peopleChunks[i] ?? [], q.isError),
  );
  const recordNames = records.flatMap((q, i) =>
    q.data
      ? Object.entries(q.data).filter(([, label]) => label)
      : standIn(recordChunks[i]?.chunk ?? [], q.isError),
  );

  return {
    fields,
    variables: Object.fromEntries(
      Object.entries(VARIABLES).map(([name, key]) => [name, say(t, key)]),
    ),
    units: Object.fromEntries(unitNames),
    people: Object.fromEntries(personNames),
    records: Object.fromEntries(recordNames),
  };
}
