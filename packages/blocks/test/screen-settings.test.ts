// The settings a screen of the assistant may hold, judged by the blocks' own schemas. The server
// checks a screen with the generated catalogue and its own cross-checks and may not import this
// package; both sides read the same two files of cases (packages/server/test/assistant/fixtures/
// screens), so they cannot drift apart unseen.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BlockNode } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { createRegistry, registerStandardBlocks } from '../src';

const dir = join(import.meta.dirname, '../../server/test/assistant/fixtures/screens');
const read = <T>(file: string) => JSON.parse(readFileSync(join(dir, file), 'utf8')) as T;
const { screens } = read<{ screens: { title: string; root: BlockNode }[] }>('every-block.json');
const rules =
  read<{ type: string; settings: unknown; ok: boolean; why: string }[]>('settings-rules.json');

const registry = createRegistry();
registerStandardBlocks(registry);
/** What the block's own schema says; a type the registry does not know is a wrong fixture. */
function issuesOf(type: string, settings: unknown) {
  const block = registry.get(type);
  if (!block) throw new Error(`no block ${type}`);
  return block.settings.safeParse(settings).error?.issues ?? [];
}
const nodesOf = (node: BlockNode): BlockNode[] => [
  node,
  ...[...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()].flatMap(nodesOf),
];

describe('screen settings', () => {
  it.each(screens)('every block of the screen "$title" takes its settings', ({ root }) => {
    for (const { type, v, settings } of nodesOf(root)) {
      expect(issuesOf(type, settings), type).toEqual([]);
      expect(registry.get(type)?.version, type).toBe(v);
    }
  });

  it.each(rules)('$type: $why (ok: $ok)', ({ type, settings, ok }) => {
    // One issue: a bad case is bad for the reason it names and for no other.
    expect(issuesOf(type, settings)).toHaveLength(ok ? 0 : 1);
  });

  it('has the eight blocks of a screen, and a good and a bad case', () => {
    expect(screens.map((s) => s.root.type).sort()).toEqual(
      ['board', 'calendar', 'chart', 'detail', 'figure', 'list', 'tabs', 'text'].sort(),
    );
    expect(rules.filter((r) => r.ok).length).toBeGreaterThanOrEqual(7);
    expect(rules.filter((r) => !r.ok).length).toBeGreaterThanOrEqual(7);
  });
});
