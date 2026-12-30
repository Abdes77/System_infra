// @vitest-environment node
// The package runs in the browser: `src/index.ts` bundles for it and holds no `node:` module.
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

describe('@erp/preparation in the browser', () => {
  it('bundles for the browser and holds no node: module', async () => {
    const result = await build({
      entryPoints: [fileURLToPath(new URL('../src/index.ts', import.meta.url))],
      bundle: true,
      write: false,
      metafile: true,
      platform: 'browser',
      format: 'esm',
      packages: 'bundle',
      logLevel: 'silent',
    });
    expect(result.errors).toEqual([]);
    const inputs = Object.entries(result.metafile.inputs);
    expect(inputs.some(([file]) => file.endsWith('preparation/src/checklist.ts'))).toBe(true);
    const imported = inputs.flatMap(([file, input]) => [file, ...input.imports.map((i) => i.path)]);
    expect(imported.filter((path) => path.startsWith('node:'))).toEqual([]);
    expect(result.outputFiles[0]?.text).not.toContain('node:');
  });
});
