// The problems of a proposal that the server does not report, and the group each problem is shown
// in. What uncovers something is found on the effective objects, before and after.
import type { ConfigDoc, DraftOp } from '@erp/config';
import type { DraftIssue, DraftState } from '../source.ts';
import {
  alikeBlocks,
  type HeldBlock,
  heldBlocks,
  heldObject,
  pairUp,
  portalRolesOf,
  type UncoverIssue,
  uncovered,
} from './held.ts';
import { type Entry, isObject, liveObjects, type Members, nameOf, same } from './objects.ts';

export type { UncoverIssue } from './held.ts';

/**
 * Whether the result of a formula is newly stored: stored for the first time, by another formula,
 * or left behind as an ordinary value, which is no longer hidden with what it was made of.
 */
function storesResult(was: Entry | undefined, now: Entry): boolean {
  if (now.kind !== 'field') return false;
  const computed = (of: Entry | undefined): Members =>
    isObject(of?.body.computed) ? of.body.computed : {};
  const [before, after] = [computed(was), computed(now)];
  if (after.stored === true) return before.stored !== true || !same(before.formula, after.formula);
  return before.stored === true && now.body.computed === undefined;
}

/** What a role opens; its name, its order and its home page open nothing. */
const rightsOf = ({ grants, rules, tagRules, audience }: Members) => [
  grants,
  rules,
  tagRules,
  audience,
];

/** Whether a new object takes the place of a removed one: made again under another id. */
function alikeObjects(was: Entry, now: Entry): boolean {
  if (was.kind !== now.kind) return false;
  const [a, b] = [was.body, now.body];
  const shared = (member: string) => typeof a[member] === 'string' && a[member] === b[member];
  const named = was.key === now.key || (nameOf(a) !== null && same(nameOf(a), nameOf(b)));
  switch (was.kind) {
    case 'page':
      return named;
    case 'nav_item':
      return named || shared('pageId');
    case 'view':
      return named || shared('typeId');
    case 'data_source':
      return named || (shared('connectionKey') && shared('operation'));
    case 'field':
      return shared('typeId') && (named || shared('column'));
    default:
      return false;
  }
}

const tagsOf = ({ body }: Entry): unknown[] => (Array.isArray(body.tags) ? body.tags : []);

/**
 * Whether some role may not see or change `field` and that does not hold for `now`, which takes its
 * place: by a tag `now` does not have, or by its id.
 */
function freed(objects: Map<string, Entry>, field: Entry, now: Entry): boolean {
  if (tagsOf(field).some((tag) => !tagsOf(now).includes(tag))) return true;
  return [...objects.values()].some(
    ({ kind, body }) =>
      kind === 'role' &&
      isObject(body.rules) &&
      Object.values(body.rules).some(
        (rule) => isObject(rule) && isObject(rule.fields) && Object.hasOwn(rule.fields, field.id),
      ),
  );
}

/**
 * What a proposal opens to more people or shows more of, beside the lost tags the server reports:
 * - `roles_removed`, `roles_widened`: what is kept to roles (page, menu item, view, data source,
 *   block) is kept to none or to more, by its own list or because it was moved out of something;
 * - `condition_removed`: a block's or a field's "show when" or a page's feature is gone or another
 *   one, or a filter of a view or a block is gone;
 * - `stored_result`: the result of a formula is newly stored;
 * - `field_remade`: a field some role may not see or change is made again under another id;
 * - `role_changed`: a role opens something else (the server never proposes one).
 * Every object that stands before and after is compared, whatever the operations are called, so an
 * overlay on a template, a `restore` that goes back to the template and an operation this build
 * does not know are found too; and what is removed is compared with what is new and like it, so
 * that making it again under another id is no way around. What is only new gives nothing.
 */
export function uncovers(
  _ops: readonly DraftOp[],
  base: DraftState,
  doc: ConfigDoc,
): UncoverIssue[] {
  const before = liveObjects(base.layers, base.doc);
  const after = liveObjects(base.layers, doc);
  const portal = portalRolesOf(before, after);
  const found: UncoverIssue[] = [];

  const objectIssues = (was: Entry, now: Entry): UncoverIssue[] =>
    uncovered(`objects.${now.id}`, heldObject(before, was), heldObject(after, now), portal);
  const remade = pairUp(
    [...before.values()].filter((o) => !after.has(o.id)),
    [...after.values()].filter((o) => !before.has(o.id)),
    alikeObjects,
    (was, now) => was.key === now.key,
    { was: (o) => heldObject(before, o), now: (o) => heldObject(after, o) },
    portal,
  );

  // A block may be moved to another page: it is looked up on its own page first, then anywhere.
  const oldBlocks = heldBlocks(before);
  const newBlocks = heldBlocks(
    after,
    new Map([...remade].flatMap(([now, was]) => (now.kind === 'page' ? [[now.id, was.id]] : []))),
  );
  const oldByPath = new Map(oldBlocks.map((b) => [b.path, b]));
  const oldById = new Map(oldBlocks.map((b) => [b.id, b]));
  const newIds = new Set(newBlocks.map((b) => b.id));
  const blockIssues = (was: HeldBlock, now: HeldBlock) =>
    uncovered(now.path, was.held, now.held, portal);
  const remadeBlocks = pairUp(
    oldBlocks.filter((b) => !newIds.has(b.id)),
    newBlocks.filter((b) => !oldById.has(b.id)),
    alikeBlocks,
    (was, now) => was.type === now.type && was.settings === now.settings,
    { was: (b) => b.held, now: (b) => b.held },
    portal,
  );

  for (const now of after.values()) {
    const path = `objects.${now.id}`;
    const standing = before.get(now.id);
    const was = standing ?? remade.get(now);
    // A role's own body is not a thing kept to roles.
    if (now.kind === 'role') {
      if (was && !same(rightsOf(was.body), rightsOf(now.body))) {
        found.push({ path, code: 'role_changed' });
      }
      continue;
    }
    if (was) found.push(...objectIssues(was, now));
    if (storesResult(standing, now)) found.push({ path, code: 'stored_result' });
    if (was && !standing && now.kind === 'field' && freed(before, was, now)) {
      found.push({ path, code: 'field_remade' });
    }
  }
  for (const now of newBlocks) {
    const was = oldByPath.get(now.path) ?? oldById.get(now.id) ?? remadeBlocks.get(now);
    if (was) found.push(...blockIssues(was, now));
  }
  return found;
}

/** A key under `builder:assist.group.`. */
export type IssueGroup = 'stops' | 'confirm' | 'left' | 'draft';

const GROUPS: ReadonlyMap<string, IssueGroup> = new Map([
  ['block_settings', 'stops'],
  ['feature_off', 'stops'],
  ['tags_removed', 'confirm'],
  ['roles_removed', 'confirm'],
  ['roles_widened', 'confirm'],
  ['stored_result', 'confirm'],
  ['condition_removed', 'confirm'],
  ['field_remade', 'confirm'],
  ['role_changed', 'confirm'],
  ['kind_not_allowed', 'left'],
  ['invalid_id', 'left'],
  ['too_many_ops', 'left'],
]);

export function issueGroup(code: string): IssueGroup {
  return GROUPS.get(code) ?? 'draft';
}

/**
 * The issues with `ops.<n>` turned into the object that operation is about. The server counts in
 * the list the model wrote: the operations it left out of `ops` are counted too, and each of them
 * has an issue of its own at its place (group `left`), which stays as it is.
 */
export function atObjects(issues: readonly DraftIssue[], ops: readonly DraftOp[]): DraftIssue[] {
  const at = ({ path }: DraftIssue): number => {
    const n = /^ops\.(\d+)(?:\.|$)/.exec(path)?.[1];
    return n === undefined ? -1 : Number(n);
  };
  const left = new Set(issues.filter((i) => issueGroup(i.code) === 'left').map(at));
  return issues.map((issue) => {
    const n = at(issue);
    if (n < 0 || left.has(n)) return issue;
    const op: unknown = ops[n - [...left].filter((l) => l >= 0 && l < n).length];
    const id = isObject(op) ? (isObject(op.object) ? op.object.id : op.id) : undefined;
    return typeof id === 'string' ? { ...issue, path: `objects.${id}` } : issue;
  });
}
