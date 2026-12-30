// The settings of every proposed block against the block's own schema. The server checks them
// against the catalogue's JSON schema, which cannot say every rule (a list needs columns or a
// view); the block itself can.
import { type BlockRegistry, migrateNode } from '@erp/blocks';
import type { BlockNode } from '@erp/config';
import type { DraftIssue, DraftState, Proposal } from '../source.ts';
import { blocksOf, isObject, liveObjects, type Members, same, textOf } from './objects.ts';

function passes(registry: BlockRegistry, node: Members): boolean {
  const def = registry.get(textOf(node.type));
  if (!def) return false;
  try {
    migrateNode(def, node as unknown as BlockNode);
    return true;
  } catch {
    return false;
  }
}

/** What is checked of a node: a block is judged again only when this differs. */
const judged = ({ type, v, settings }: Members) => [type, v, settings];

/**
 * One `block_settings` issue for each block of an added or changed page that does not pass. A block
 * that is the same in `base` is left out, as the server leaves out old problems, and so is what the
 * server has reported already.
 */
export function settingsIssues(
  registry: BlockRegistry,
  base: DraftState,
  proposal: Proposal,
): DraftIssue[] {
  const before = liveObjects(base.layers, base.doc);
  const after = liveObjects(base.layers, proposal.doc);
  const reported = new Set(
    proposal.issues.filter((i) => i.code === 'block_settings').map((i) => i.path),
  );
  // Every operation that names an object may give its page other blocks, one of a name this build
  // does not know too.
  const touched = new Set<string>();
  for (const op of proposal.ops as readonly unknown[]) {
    if (!isObject(op)) continue;
    touched.add(textOf(isObject(op.object) ? op.object.id : op.id));
  }
  const issues: DraftIssue[] = [];
  for (const id of touched) {
    const page = after.get(id);
    if (page?.kind !== 'page') continue;
    const old = blocksOf(before.get(id)?.body);
    for (const block of blocksOf(page.body).values()) {
      const path = `objects.${id}.nodes.${block.id}`;
      const earlier = old.get(block.id);
      if (reported.has(path) || (earlier && same(judged(earlier.node), judged(block.node)))) {
        continue;
      }
      if (!passes(registry, block.node)) issues.push({ path, code: 'block_settings' });
    }
  }
  return issues;
}
