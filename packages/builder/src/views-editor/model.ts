// What the tab "Views" decides, apart from the screen (QU05.51 to .53, .56, .63, .64): the draft
// operations of a view, the pages that use it, what keeps it from being saved and which of its
// fields have no index. Pure.
import {
  conditionFields,
  type DraftOp,
  type LiveObject,
  nodesOf,
  TENANT_KEY_PREFIX,
  VIEW_ISSUE_MESSAGES,
  type ViewBody,
  viewFieldRefs,
  viewObjectBodySchema,
} from '@erp/config';
import type { LocalizedText } from '@erp/i18n';
import { ExprError, evaluate, parseExpr } from '@erp/records/expr';
import { FIELD_TYPES, type RecordTypeDef, SYSTEM_FIELDS } from '@erp/records/model';
import { canonicalJson } from '@erp/workflow/canonical';
import { fullKey, textValid } from '../schema-editor/model.ts';
import type { PageObject } from '../store.ts';

export const VIEWS_FEATURE = 'views.core';

export interface ViewObject {
  id: string;
  key: string;
  body: ViewBody;
}

export function viewsOf(objects: readonly LiveObject[]): ViewObject[] {
  return objects
    .flatMap((o) => (o.kind === 'view' ? [{ id: o.id, key: o.key, body: o.body }] : []))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export function addViewOps(
  input: { id: string; shortKey: string; name: LocalizedText; typeId: string },
  prefix: string = TENANT_KEY_PREFIX,
): DraftOp[] {
  const { id, shortKey, name, typeId } = input;
  return [
    {
      op: 'add',
      object: { id, kind: 'view', key: fullKey(shortKey, prefix), body: { name, typeId } },
    },
  ];
}

export function updateViewOps(id: string, body: ViewBody): DraftOp[] {
  return [{ op: 'update', id, body }];
}

export function removeViewOps(id: string): DraftOp[] {
  return [{ op: 'remove', id }];
}

/** The members a person changed; one that is `undefined` was cleared. */
export type ViewChanges = { [K in keyof ViewBody]?: ViewBody[K] | undefined };

/** The stored body with the changed members, cleared members deleted: what a save sends. */
export function withChanges(stored: ViewBody, changes: ViewChanges): ViewBody {
  const next: Record<string, unknown> = { ...stored, ...changes };
  for (const [key, value] of Object.entries(next)) if (value === undefined) delete next[key];
  return next as unknown as ViewBody;
}

/**
 * The changes that still differ from the stored body. A member put back is no change: a save must
 * not send it over what another window stored meanwhile. Compared as text, as the filter's editor
 * does: a filter with its members in another order would make that editor start again.
 */
export function realChanges(stored: ViewBody, changes: ViewChanges): ViewChanges {
  const was: ViewChanges = stored;
  return Object.fromEntries(
    Object.entries(changes).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(was[key as keyof ViewBody]),
    ),
  );
}

export const sameBody = (a: ViewBody, b: ViewBody): boolean =>
  canonicalJson(a) === canonicalJson(b);

/** The pages with a block that names the view, at any depth. */
export function viewUses(
  pages: readonly PageObject[],
  viewId: string,
): { id: string; title: LocalizedText }[] {
  return pages
    .filter((p) => nodesOf(p.body.root).some((n) => n.settings?.viewId === viewId))
    .map((p) => ({ id: p.id, title: p.body.title }));
}

export type ViewPart = 'name' | 'columns' | 'filter' | 'sort' | 'groupBy' | 'measures' | 'roles';
export interface ViewProblem {
  part: ViewPart;
  code: string;
}

/** The ids the draft has, to tell a field of another record type from one that is gone. */
export interface KnownIds {
  fields: ReadonlySet<string>;
  roles: ReadonlySet<string>;
}

/** What has words of its own (`views:issue.<…>`). */
const WORDS: ReadonlySet<string> = new Set([
  ...VIEW_ISSUE_MESSAGES,
  'name',
  'type',
  'field',
  'keyTaken',
  'missing_ref',
  'invalid_condition',
]);

/** The end of the catalog key of a problem, also of an issue the server reports. */
export function issueWords(code: string, message?: string): string {
  if (code === 'duplicate_key') return 'keyTaken';
  if (code === 'invalid_view' && message && WORDS.has(message)) return message;
  return WORDS.has(code) ? code : 'other';
}

const PART_OF: Record<string, ViewPart> = {
  columns: 'columns',
  filter: 'filter',
  sort: 'sort',
  groupBy: 'groupBy',
  thenBy: 'groupBy',
  measures: 'measures',
  roles: 'roles',
};

const infoOf = (type: string) =>
  Object.hasOwn(FIELD_TYPES, type) ? FIELD_TYPES[type as keyof typeof FIELD_TYPES] : undefined;

/** As `stackIssues` checks a filter: evaluated on a record of the type without values. */
function filterRefused(filter: unknown, type: RecordTypeDef): boolean {
  try {
    evaluate(
      parseExpr(filter),
      { type, row: { values: {} } },
      { user: { id: null }, now: '1970-01-01T00:00:00.000Z' },
    );
    return false;
  } catch (error) {
    // Anything else: a field of a type this build does not know, which it does not judge.
    return error instanceof ExprError;
  }
}

/**
 * Why the view cannot be saved: the rules of `viewRules` of `@erp/config` on the body as it is
 * edited, then its shape. `type`: the view's record type as the draft has it.
 */
export function viewIssues(
  body: ViewBody,
  type: RecordTypeDef | undefined,
  known?: KnownIds,
): ViewProblem[] {
  const found: ViewProblem[] = [];
  const add = (part: ViewPart, code: string) => {
    if (!found.some((p) => p.part === part && p.code === code)) found.push({ part, code });
  };
  if (!textValid(body.name)) add('name', 'name');
  // The record type of a view cannot be chosen again: said where the view is named.
  if (!type) add('name', 'type');

  // The filter's fields are judged with the filter, which may be no expression at all.
  for (const ref of viewFieldRefs({ ...body, filter: undefined })) {
    if (ref.place === 'filter') continue;
    const part = PART_OF[ref.place] as ViewPart;
    if (ref.field === '') {
      add(part, 'field');
      continue;
    }
    let kind: string | undefined;
    if (Object.hasOwn(SYSTEM_FIELDS, ref.field)) {
      kind = SYSTEM_FIELDS[ref.field as keyof typeof SYSTEM_FIELDS].type;
    } else {
      if (!type) continue;
      kind = type.fields.find((f) => f.id === ref.field)?.type;
      if (kind === undefined) {
        add(part, known?.fields.has(ref.field) ? 'field_of_other_type' : 'missing_ref');
        continue;
      }
    }
    // A type this build does not know is left to the server to judge.
    const info = infoOf(kind);
    if (!info) continue;
    if (ref.place === 'measures' && !info.totalable) add(part, 'measure_needs_number');
    if (ref.place === 'groupBy' || ref.place === 'thenBy') {
      const ok =
        ref.period === undefined ? info.groupable && ref.field !== 'id' : Boolean(info.periods);
      if (!ok) add(part, 'not_groupable');
    }
    if (ref.place === 'sort' && !info.sortable && ref.field !== 'id') add(part, 'not_sortable');
  }
  if (body.groupBy && !body.measures) add('measures', 'group_without_measure');
  if (body.filter !== undefined && type && filterRefused(body.filter, type)) {
    add('filter', 'invalid_condition');
  }
  if (known && body.roles?.some((id) => !known.roles.has(id))) add('roles', 'missing_ref');

  const shape = viewObjectBodySchema.safeParse(body);
  if (!shape.success) {
    for (const issue of shape.error.issues) {
      // Without a path: the one rule across members, "then by" needs "group by".
      const member = String(issue.path[0] ?? 'thenBy');
      const part = member === 'name' || member === 'typeId' ? 'name' : (PART_OF[member] ?? 'name');
      // Said once: what a rule above already names needs no second line.
      if (found.some((p) => p.part === part)) continue;
      add(part, member === 'name' ? 'name' : member === 'typeId' ? 'type' : 'other');
    }
  }
  return found;
}

/** The custom fields a filter names; none for one that is no expression. */
function filterFields(filter: unknown): string[] {
  if (filter === undefined) return [];
  try {
    return conditionFields(parseExpr(filter));
  } catch {
    return [];
  }
}

/** The custom fields that filter, sort and grouping read and that are not marked `indexed`. */
export function unindexed(body: ViewBody, type: RecordTypeDef): string[] {
  const named = new Set(
    viewFieldRefs({ ...body, filter: undefined })
      .filter((r) => r.place !== 'columns' && r.place !== 'measures')
      .map((r) => r.field),
  );
  for (const field of filterFields(body.filter)) named.add(field);
  return type.fields.filter((f) => named.has(f.id) && f.indexed !== true).map((f) => f.id);
}
