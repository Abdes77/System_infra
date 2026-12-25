// What an object or a block is kept to, and what it no longer is after a proposal: the roles it is
// kept to, of its own and by what it stands in, the conditions under which it shows, and the filter
// of what it lists. Used by `uncovers` alone.
import { isPortalRole } from '@erp/config';
import { canonicalJson } from '@erp/workflow/canonical';
import type { DraftIssue } from '../source.ts';
import { blocksOf, type Entry, isObject, type Members, type Placed, same } from './objects.ts';

/** A problem as `uncovers` finds it; `roles`: the ids of the roles that are added. */
export interface UncoverIssue extends DraftIssue {
  roles?: string[];
}

/** The roles something is kept to; null: it is kept to none. */
type Kept = readonly string[] | null;

const keptTo = (of: Members | undefined): Kept =>
  Array.isArray(of?.roles) ? of.roles.filter((r): r is string => typeof r === 'string') : null;

/** Kept to both. */
const both = (a: Kept, b: Kept): Kept =>
  a === null ? b : b === null ? a : a.filter((r) => b.includes(r));

/** The parts of a condition that must all hold; none for no condition and for an empty `and`. */
function partsOf(condition: unknown): string[] {
  if (!isObject(condition)) return [];
  const { v: _version, ...node } = condition;
  return node.op === 'and' && Array.isArray(node.args)
    ? node.args.flatMap(partsOf)
    : [canonicalJson(node)];
}

/** What something lists of one record type, and the parts of the filter it does so with. */
interface Listed {
  typeId: string;
  filter: string[];
}

export interface Held {
  /** Its own roles and conditions. */
  own: Kept;
  when: string[];
  /** Those of what it stands in: containers, the menu items above, the saved view it shows. */
  from: Kept;
  whenAbove: string[];
  /** Their ids: another list means it was moved, or shows another view. */
  in: string;
  /** The page of a block (of a page made again: the page it takes the place of), else ''. */
  page: string;
  pageRoles: Kept;
  pageWhen: string[];
  viewId: string;
  /** Its own filters, and that of the saved view it shows. */
  lists: Listed[];
  viewFilter: string[];
  /** Whether nobody of the customer portal sees it while it has no roles (configuration.md 5.13). */
  membersOnly: boolean;
}

const NOTHING_ABOVE = { from: null, whenAbove: [], in: '', page: '', pageRoles: null } as const;

const MEMBERS_ONLY: readonly string[] = ['page', 'nav_item', 'view'];

/** An object with what the menu items above it keep it to (only a menu item has a `parentId`). */
export function heldObject(objects: Map<string, Entry>, entry: Entry): Held {
  const { body, kind } = entry;
  let from: Kept = null;
  const above: string[] = [];
  let at = body.parentId;
  while (typeof at === 'string' && at !== entry.id && !above.includes(at)) {
    const parent = objects.get(at);
    if (!parent) break;
    above.push(at);
    from = both(from, keptTo(parent.body));
    at = parent.body.parentId;
  }
  const when: string[] = [];
  if (kind === 'page' && body.feature !== undefined) when.push(canonicalJson([body.feature]));
  if (kind === 'field' && body.showWhen !== undefined) when.push(canonicalJson(body.showWhen));
  return {
    ...NOTHING_ABOVE,
    own: keptTo(body),
    when,
    from,
    whenAbove: [],
    in: canonicalJson(above),
    pageWhen: [],
    viewId: '',
    lists: kind === 'view' ? listed([body]) : [],
    viewFilter: [],
    membersOnly: MEMBERS_ONLY.includes(kind),
  };
}

const listed = (of: readonly unknown[]): Listed[] =>
  of.flatMap((one) =>
    isObject(one) && typeof one.typeId === 'string'
      ? [{ typeId: one.typeId, filter: partsOf(one.filter) }]
      : [],
  );

/** A block where it stands. `pageId`: the page it counts to, when that is another than `page`. */
function heldBlock(
  objects: Map<string, Entry>,
  page: Entry,
  { node, above }: Placed,
  pageId = page.id,
): Held {
  const settings = isObject(node.settings) ? node.settings : {};
  const viewId = typeof settings.viewId === 'string' ? settings.viewId : '';
  const view = objects.get(viewId);
  return {
    own: keptTo(node),
    when: partsOf(node.visibleWhen),
    from: above.reduce((kept, n) => both(kept, keptTo(n)), keptTo(view?.body)),
    whenAbove: above.flatMap((n) => partsOf(n.visibleWhen)),
    in: canonicalJson([pageId, viewId, ...above.map((n) => n.id ?? null)]),
    page: pageId,
    pageRoles: keptTo(page.body),
    pageWhen: heldObject(objects, page).when,
    viewId,
    lists: listed([settings, ...(Array.isArray(settings.sources) ? settings.sources : [])]),
    viewFilter: partsOf(view?.body.filter),
    membersOnly: false,
  };
}

/** The ids of the roles of people of the customer portal. */
export const portalRolesOf = (...sides: Map<string, Entry>[]): ReadonlySet<string> =>
  new Set(
    sides.flatMap((objects) =>
      [...objects.values()]
        .filter((o) => o.kind === 'role' && isPortalRole(o.body))
        .map((o) => o.id),
    ),
  );

/**
 * What `now` is no longer kept to that `was` was. Its own roles and conditions first; those of what
 * it stands in only when it was moved, for what it stands in is reported by itself. For the same
 * reason the page counts only when it is another one.
 */
export function uncovered(
  path: string,
  was: Held,
  now: Held,
  portal: ReadonlySet<string>,
): UncoverIssue[] {
  const issues: UncoverIssue[] = [];
  const moved = was.in !== now.in;
  const otherPage = was.page !== now.page;
  /** `closed`: without roles nobody of the portal saw it, so a portal role is a new one. */
  const wider = (before: Kept, after: Kept, closed: boolean): boolean => {
    if (before !== null && after === null) {
      issues.push({ path, code: 'roles_removed' });
      return true;
    }
    const isNew = (role: string) => (before ? !before.includes(role) : closed && portal.has(role));
    const roles = [...new Set(after ?? [])].filter(isNew);
    if (roles.length > 0) issues.push({ path, code: 'roles_widened', roles });
    return roles.length > 0;
  };
  if (!wider(was.own, now.own, was.membersOnly) && moved) {
    const pageNow = otherPage ? now.pageRoles : was.pageRoles;
    wider(
      both(was.pageRoles, both(was.from, was.own)),
      both(pageNow, both(now.from, now.own)),
      otherPage,
    );
  }

  const before = [...was.when, ...(moved ? was.whenAbove : []), ...(otherPage ? was.pageWhen : [])];
  const after = new Set([...now.when, ...now.whenAbove, ...now.pageWhen]);
  // A filter that both have through the same view is the view's own matter.
  const otherView = was.viewId !== now.viewId;
  const filtered = (held: Held, list: Listed) =>
    list.filter.length > 0 || (otherView && held.viewFilter.length > 0);
  const unfiltered = now.lists.some((list) => {
    const earlier = was.lists.filter((l) => l.typeId === list.typeId);
    return !filtered(now, list) && earlier.length > 0 && earlier.every((l) => filtered(was, l));
  });
  if (unfiltered || before.some((condition) => !after.has(condition))) {
    issues.push({ path, code: 'condition_removed' });
  }
  return issues;
}

/** A block of a page with what it is kept to. */
export interface HeldBlock {
  id: string;
  path: string;
  held: Held;
  type: unknown;
  settings: string;
  /** The ids its settings name: a list and a chart of one record type show the same. */
  names: ReadonlySet<string>;
}

const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

/** Every block of the pages. `standsFor`: the removed page that a new one takes the place of. */
export function heldBlocks(
  objects: Map<string, Entry>,
  standsFor: ReadonlyMap<string, string> = new Map(),
): HeldBlock[] {
  return [...objects.values()]
    .filter((page) => page.kind === 'page')
    .flatMap((page) =>
      [...blocksOf(page.body).values()].map((block) => {
        const settings = canonicalJson(block.node.settings ?? null);
        return {
          id: block.id,
          path: `objects.${page.id}.nodes.${block.id}`,
          held: heldBlock(objects, page, block, standsFor.get(page.id)),
          type: block.node.type,
          settings,
          names: new Set(settings.match(UUID)),
        };
      }),
    );
}

/** Whether a new block may stand for a removed one: it shows something of the same. */
export function alikeBlocks(was: HeldBlock, now: HeldBlock): boolean {
  if (was.names.size > 0) return [...was.names].some((id) => now.names.has(id));
  return was.held.page === now.held.page && same(was.type, now.type);
}

/**
 * For each of `fresh` the one of `gone` whose place it takes, if any; each is taken once. The surest
 * pairs come first: those `sure` names before those that are only `alike`, and among each the ones
 * kept to the same, then those that lose nothing by it, then the others.
 */
export function pairUp<T>(
  gone: readonly T[],
  fresh: readonly T[],
  alike: (was: T, now: T) => boolean,
  sure: (was: T, now: T) => boolean,
  held: { was: (of: T) => Held; now: (of: T) => Held },
  portal: ReadonlySet<string>,
): Map<T, T> {
  const left = new Set(gone);
  const pairs = new Map<T, T>();
  const heldWas = new Map(gone.map((one) => [one, held.was(one)]));
  const heldNow = new Map(fresh.map((one) => [one, held.now(one)]));
  const loses = (a?: Held, b?: Held) => !!a && !!b && uncovered('', a, b, portal).length > 0;
  for (const likeness of [(was: T, now: T) => alike(was, now) && sure(was, now), alike]) {
    for (const round of ['same', 'kept', 'any']) {
      for (const now of fresh) {
        if (pairs.has(now)) continue;
        const after = heldNow.get(now);
        const was = [...left].find((one) => {
          if (!likeness(one, now)) return false;
          const before = heldWas.get(one);
          if (round !== 'any' && loses(before, after)) return false;
          return round !== 'same' || !loses(after, before);
        });
        if (was === undefined) continue;
        pairs.set(now, was);
        left.delete(was);
      }
    }
  }
  return pairs;
}
