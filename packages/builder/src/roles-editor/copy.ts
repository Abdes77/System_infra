// "Copy this role's app" (T04S19): the draft operations that make a new role from an existing one
// and give it the same app. Pure. The new role gets the source's audience, grants, rules (tag rules
// included), home page and order; every page, navigation item and block node whose `roles` name
// the source gets the new id added to that list (a list that is absent stays absent: it already
// means everyone). No page is copied.
//
// The first operation is always the `add` of the role, so every batch of `batchOps` stands on its
// own once the first has been applied.
import {
  type BlockNode,
  DEFAULT_CONFIG_LIMITS,
  DRAFT_OPS_MAX,
  type DraftOp,
  type LiveObject,
  type LocalizedText,
  type NavItemBody,
  type PageBody,
  TENANT_KEY_PREFIX,
} from '@erp/config';
import { type RoleObject, roleKey } from './model.ts';

export interface CopyOptions {
  /**
   * Whether the tenant has `builder.role_apps`. False (the reduced form the server accepts): the
   * home page, the order and the `roles` of block nodes are left out.
   */
  roleApps?: boolean;
  /**
   * Whether the user may edit pages and navigation (`config.edit.pages`). False: the pages and
   * navigation items are not updated, so the copy holds the role alone.
   */
  pages?: boolean;
  /** The start of the key of the new role (`x_` by default). */
  prefix?: string;
  /** A list that holds this many roles is left alone (`limits.rolesPerItem`). */
  rolesPerItem?: number;
}

/** The new role: its id and name; the key is made from the name as for a new role. */
export interface NewRole {
  id: string;
  name: LocalizedText;
}

export interface CopyPlan {
  /** The operations, the `add` of the role first. */
  ops: DraftOp[];
  /** The pages and navigation items updated. */
  updated: number;
  /** The lists that name the source and were left alone, for they hold `rolesPerItem` roles. */
  full: number;
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The operations of the copy and what they touch; no operations when the source is unknown. */
export function copyRolePlan(
  effective: readonly LiveObject[],
  sourceRoleId: string,
  newRole: NewRole,
  options: CopyOptions = {},
): CopyPlan {
  const roleApps = options.roleApps ?? true;
  const withPages = options.pages ?? true;
  const limit = options.rolesPerItem ?? DEFAULT_CONFIG_LIMITS.rolesPerItem;
  const source = effective.find((o): o is RoleObject => o.kind === 'role' && o.id === sourceRoleId);
  if (!source) return { ops: [], updated: 0, full: 0 };
  const taken = new Set(effective.flatMap((o) => (o.kind === 'role' ? [o.key] : [])));
  const { body } = source;
  const ops: DraftOp[] = [
    {
      op: 'add',
      object: {
        id: newRole.id,
        kind: 'role',
        key: roleKey(newRole.name, newRole.id, taken, options.prefix ?? TENANT_KEY_PREFIX),
        body: {
          name: newRole.name,
          // The copy of a portal role is a portal role: without it members could be given it.
          ...(body.audience !== undefined ? { audience: body.audience } : {}),
          grants: structuredClone(body.grants),
          rules: structuredClone(body.rules),
          // Tag rules (design part 12, 2.12) go with the rules: without them the copy would be wider.
          ...(body.tagRules !== undefined ? { tagRules: structuredClone(body.tagRules) } : {}),
          ...(roleApps && body.homePageId !== undefined ? { homePageId: body.homePageId } : {}),
          ...(roleApps && body.order !== undefined ? { order: body.order } : {}),
        },
      },
    },
  ];
  let full = 0;
  let updated = 0;

  /** The list with the new id added; the list itself when it does not name the source. */
  const widen = (roles: string[] | undefined): string[] | undefined => {
    if (!roles?.includes(sourceRoleId) || roles.includes(newRole.id)) return roles;
    if (roles.length >= limit) {
      full += 1;
      return roles;
    }
    return [...roles, newRole.id];
  };

  const widenNode = (node: BlockNode): BlockNode => {
    const roles = widen(node.roles);
    const children = node.children?.map(widenNode);
    const slots = node.slots
      ? Object.fromEntries(Object.entries(node.slots).map(([k, list]) => [k, list.map(widenNode)]))
      : undefined;
    const same =
      roles === node.roles &&
      (!children || children.every((c, i) => c === node.children?.[i])) &&
      (!slots ||
        Object.entries(slots).every(([k, list]) =>
          list.every((c, i) => c === node.slots?.[k]?.[i]),
        ));
    if (same) return node;
    return {
      ...node,
      ...(roles ? { roles } : {}),
      ...(children ? { children } : {}),
      ...(slots ? { slots } : {}),
    };
  };

  if (withPages) {
    const sorted = [...effective].sort(byId);
    for (const o of sorted) {
      if (o.kind === 'page') {
        const page = o.body as PageBody;
        const roles = widen(page.roles);
        const root = roleApps ? widenNode(page.root) : page.root;
        if (roles === page.roles && root === page.root) continue;
        ops.push({
          op: 'update',
          id: o.id,
          body: { ...page, ...(roles ? { roles } : {}), root },
        });
        updated += 1;
      } else if (o.kind === 'nav_item') {
        const item = o.body as NavItemBody;
        const roles = widen(item.roles);
        if (roles === item.roles) continue;
        ops.push({ op: 'update', id: o.id, body: { ...item, ...(roles ? { roles } : {}) } });
        updated += 1;
      }
    }
  }
  return { ops, updated, full };
}

/** The operations that copy a role's app to a new role (see `copyRolePlan`). */
export function copyRoleOps(
  effective: readonly LiveObject[],
  sourceRoleId: string,
  newRole: NewRole,
  options: CopyOptions = {},
): DraftOp[] {
  return copyRolePlan(effective, sourceRoleId, newRole, options).ops;
}

/** The operations in batches of at most `size` (`DRAFT_OPS_MAX`), in order. */
export function batchOps(ops: readonly DraftOp[], size: number = DRAFT_OPS_MAX): DraftOp[][] {
  const out: DraftOp[][] = [];
  for (let i = 0; i < ops.length; i += size) out.push(ops.slice(i, i + size));
  return out;
}
