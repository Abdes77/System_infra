// What the head of a page that shows one record says (TUI01S20): which record it is, the field that
// holds its status, and the page of the menu that lists its type. Read from the configuration alone;
// the record's values come from the read of the page's own block (`RecordHead.tsx`).
import {
  type BlockNode,
  type ResolvedField,
  type ResolvedPage,
  type ResolvedRecordType,
  TENANT_KEY_PREFIX,
} from '@erp/config';
import type { ScopeValue } from '@erp/records/expr';
import type { RuntimeShared } from './context.tsx';
import { coerceParam } from './location.ts';
import { linkedPages } from './reach.ts';

/** The nodes of a block tree in the order they are drawn, parents first. */
function* nodesOf(node: BlockNode): Generator<BlockNode> {
  yield node;
  for (const child of node.children ?? []) yield* nodesOf(child);
  for (const nodes of Object.values(node.slots ?? {}))
    for (const child of nodes) yield* nodesOf(child);
}

export interface PageRecord {
  typeId: string;
  id: string;
}

/**
 * The record a page shows: that of its first `detail` block whose record comes from a parameter of
 * the page. Null without such a block, or while the parameter names no record.
 */
export function recordOfPage(
  page: ResolvedPage,
  params: Readonly<Record<string, ScopeValue>>,
): PageRecord | null {
  for (const node of nodesOf(page.root)) {
    if (node.type !== 'detail') continue;
    const { typeId, recordId } = node.settings as { typeId?: string; recordId?: { var?: string } };
    const param = page.params.find((p) => recordId?.var === `page.${p.name}`);
    if (!typeId || !param) continue;
    const value = params[param.name];
    // As the block reads it: anything but an id names no record.
    const id = coerceParam('id', typeof value === 'string' ? value : null);
    return typeof id === 'string' ? { typeId, id } : null;
  }
  return null;
}

/** The keys a status field has, the first that is there counts. */
const STATUS_KEYS = ['status', 'stage', 'state'];

/**
 * The field that says how a record of `type` stands: a choice field with one of `STATUS_KEYS`, as a
 * template names it or, with the prefix of their keys, as people named their own.
 */
export function statusFieldOf(type: ResolvedRecordType): ResolvedField | undefined {
  for (const key of STATUS_KEYS) {
    const field = type.fields.find(
      (f) => f.type === 'choice' && (f.key === key || f.key === TENANT_KEY_PREFIX + key),
    );
    if (field) return field;
  }
  return undefined;
}

/**
 * The page of the menu that lists `typeId`, when there is exactly one the person can open: it has a
 * `list` block of that type and no block of another type. So a start page with some deals and some
 * tasks on it is no list of the deals.
 */
export function listPageOf(
  { config, openable }: Pick<RuntimeShared, 'config' | 'openable'>,
  typeId: string,
): string | undefined {
  const linked: string[] = [];
  linkedPages(config.navigation, linked);
  const lists = config.pages.filter(({ id, root }) => {
    if (!linked.includes(id) || !openable.has(id)) return false;
    const ofTypes = [...nodesOf(root)].filter((node) => node.settings.typeId !== undefined);
    return (
      ofTypes.some((node) => node.type === 'list') &&
      ofTypes.every((node) => node.settings.typeId === typeId)
    );
  });
  return lists.length === 1 ? lists[0]?.id : undefined;
}
