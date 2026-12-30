// The shared suite of every module (Q48.804): each module of `templates/modules`, and the samples,
// alone with what it requires and in every pair, without a pack and with every pack there is. A new
// module or pack needs no line here: its folder or file is found.
import { fileURLToPath } from 'node:url';
import type { IndustryPack } from '@erp/industry-packs';
import { samplePack } from '@erp/industry-packs/testing';
import { describe, expect, it } from 'vitest';
import { composeLayers } from '../../src/compose.ts';
import type { LayerManifest, RawLayer } from '../../src/contract.ts';
import { stackIssues } from '../../src/format/index.ts';
import {
  type ComposeStackOptions,
  composeStack,
  MODULES_FOLDER,
  moduleKeysIn,
  packKeys,
  StackError,
} from '../../src/server/testing.ts';
import { sampleRefs } from './support.ts';

const SAMPLES = fileURLToPath(new URL('../../fixtures/modules', import.meta.url));

/** The modules asked for with all that they require, asked of `composeStack` itself. */
function withRequired(keys: readonly string[], opts: ComposeStackOptions): string[] {
  const all = new Set(keys);
  for (;;) {
    try {
      composeStack([...all], null, opts);
      return [...all];
    } catch (error) {
      const missing =
        error instanceof StackError ? error.faults.filter((f) => f.code === 'requires') : [];
      if (missing.length === 0) throw error;
      for (const { path } of missing) all.add(path.slice('file.requires.'.length));
    }
  }
}

function sound(keys: readonly string[], opts: ComposeStackOptions): void {
  const modules = withRequired(keys, opts);
  const packs: (string | IndustryPack | null)[] = [null, samplePack(), ...packKeys()];
  for (const pack of packs) {
    // Throws with every issue when the stack is not sound.
    const stack = composeStack(modules, pack, opts);
    const layers = stack.layers as RawLayer[];
    expect(stackIssues(stack)).toEqual([]);
    expect(layers).toHaveLength(1 + modules.length + (pack === null ? 0 : 1));
    const ranks = layers
      .filter((l) => l.kind === 'module')
      .map((l) => (l.manifest as LayerManifest).rank);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    composeLayers(layers).forEach((again, i) => {
      expect(again).toBe(layers[i]);
    });
    expect(composeStack(modules, pack, opts)).toEqual(stack);
    for (const { doc } of layers) expect(JSON.stringify(doc)).not.toContain('$t(words:');
  }
}

// The samples stand on their own lists and use the neutral types of real modules, so a sample is
// never paired with a real one.
const groups: { from: string; keys: string[]; opts: ComposeStackOptions }[] = [
  { from: 'the modules', keys: moduleKeysIn(MODULES_FOLDER), opts: {} },
  {
    from: 'the samples',
    keys: moduleKeysIn(SAMPLES),
    opts: { folders: [SAMPLES], refs: sampleRefs },
  },
];

for (const { from, keys, opts } of groups.filter((g) => g.keys.length > 0)) {
  describe(from, () => {
    keys.forEach((key, i) => {
      it(`pair: ${key} with what it requires`, () => sound([key], opts));
      for (const other of keys.slice(i + 1)) {
        it(`pair: ${key} and ${other}`, () => sound([key, other], opts));
      }
    });
  });
}

it('the samples are found, so this suite is never empty', () => {
  expect(moduleKeysIn(SAMPLES)).toEqual(['alpha', 'beta']);
});
