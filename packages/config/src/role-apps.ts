// The part of an object body that needs the feature `builder.role_apps` (design part 4, 4.5):
// the blocks of a page shown per role, and the home page and order of a role. The builder's
// `draftApply` compares these units of a body with those of the object before the call. Pure and
// browser-safe; it reads any value, also one that is not a valid body.

/**
 * What of a body `builder.role_apps` governs, in a form two bodies are compared by (deep
 * equality, whatever the order of the members):
 * - `page`: `{ nodes }`, one `[node id, roles]` pair per block node with a `roles` member, the
 *   roles sorted, the pairs sorted; a node without `roles` adds nothing;
 * - `role`: `{ homePageId?, order? }`, each as the body has it;
 * - every other kind (and no body): `{}`.
 */
export type RoleAppUnits =
  | { nodes: [id: unknown, roles: unknown][] }
  | { homePageId?: unknown; order?: unknown }
  | Record<string, never>;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A key two values of any shape are ordered by; equal values give equal keys. */
const keyOf = (v: unknown): string => JSON.stringify(v) ?? 'undefined';

/** The roles of a node in a comparable form: a list of strings sorted, anything else as it is. */
function rolesUnit(roles: unknown): unknown {
  if (Array.isArray(roles) && roles.every((r) => typeof r === 'string')) {
    return [...roles].sort();
  }
  return roles;
}

/** Every `[id, roles]` of a block tree; no recursion, so the depth is of no concern. */
function nodeRoles(root: unknown): [unknown, unknown][] {
  const out: [unknown, unknown][] = [];
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!isObject(node)) continue;
    if (Object.hasOwn(node, 'roles') && node.roles !== undefined) {
      out.push([node.id, rolesUnit(node.roles)]);
    }
    if (Array.isArray(node.children)) stack.push(...node.children);
    if (isObject(node.slots)) {
      for (const list of Object.values(node.slots)) if (Array.isArray(list)) stack.push(...list);
    }
  }
  return out.sort((a, b) => {
    const ka = keyOf(a);
    const kb = keyOf(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}

/** The units of a body of `kind` that need `builder.role_apps`; `{}` for a kind without any. */
export function roleAppUnits(kind: string, body: unknown): RoleAppUnits {
  switch (kind) {
    case 'page':
      return { nodes: isObject(body) ? nodeRoles(body.root) : [] };
    case 'role': {
      const units: { homePageId?: unknown; order?: unknown } = {};
      if (isObject(body)) {
        if (body.homePageId !== undefined) units.homePageId = body.homePageId;
        if (body.order !== undefined) units.order = body.order;
      }
      return units;
    }
    default:
      return {};
  }
}
