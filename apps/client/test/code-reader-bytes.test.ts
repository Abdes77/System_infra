// @vitest-environment node
// The code reader of `@erp/ui` costs the start nothing (TIP10S01): the app scans every file of
// `packages/ui/src` for class names, so each class of the reader's folder has to come from the rest
// of the package already, and the package's index must not reach the folder.
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { compileFor } from '../../../packages/ui/tailwind';

const uiSrc = join(import.meta.dirname, '..', '..', '..', 'packages', 'ui', 'src');
const reader = join(uiSrc, 'components', 'code-reader');
const stylesPath = join(uiSrc, 'styles.css');

/** The stylesheet the build makes from `packages/ui/src` alone. */
function stylesheet(without?: string): Promise<string> {
  return compileFor(readFileSync(stylesPath, 'utf8'), stylesPath, [uiSrc], without);
}

/** The files of `packages/ui/src` an entry brings with it, dynamic imports included. */
async function reached(entry: string): Promise<string[]> {
  const { metafile } = await build({
    entryPoints: [entry],
    absWorkingDir: uiSrc,
    bundle: true,
    format: 'esm',
    metafile: true,
    outdir: 'unwritten',
    packages: 'external',
    write: false,
  });
  return Object.keys(metafile.inputs);
}

describe('the code reader adds nothing to the start', () => {
  it('has no class of its own: the stylesheet is the same with and without its folder', async () => {
    const all = await stylesheet();
    const rest = await stylesheet(reader);
    const known = new Set(rest.split('\n'));
    // First the lines, so a failure names the class; then the whole text.
    expect(all.split('\n').filter((line) => !known.has(line))).toEqual([]);
    expect(rest === all).toBe(true);
    // The option does leave a folder out: without the components the stylesheet is another one.
    expect((await stylesheet(join(uiSrc, 'components', 'ui'))) === all).toBe(false);
  });

  it('is not reached from the index of the package', async () => {
    const folder = `${relative(uiSrc, reader)}/`;
    expect(await reached(join(reader, 'index.ts'))).toContain(`${folder}CodeReader.tsx`);
    const start = await reached(join(uiSrc, 'index.ts'));
    expect(start).toContain('components/ui/button.tsx');
    expect(start.filter((file) => file.startsWith(folder))).toEqual([]);
  });
});
