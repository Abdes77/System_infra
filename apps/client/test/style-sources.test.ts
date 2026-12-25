// The stylesheet of this app has every class of every package the app draws with (TUI01S05b). A
// package the style build leaves out turns this red; no build of the app is needed.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileFor, styleSources } from '../../../packages/ui/tailwind';
import {
  drawingPackages,
  missingClasses,
  styles,
  stylesPath,
} from '../../../tools/test/style-sources';
import { tailwind } from '../tailwind';

const appDir = join(import.meta.dirname, '..');
const drawing = drawingPackages(join(appDir, 'src'));

/** The stylesheet as the plugin in this app's Vite configuration builds it. */
async function builtStyles(): Promise<string> {
  const { transform } = tailwind() as unknown as {
    transform(code: string, id: string): Promise<{ code: string } | null>;
  };
  const built = await transform(styles, stylesPath);
  if (!built) throw new Error('the style build did not take the stylesheet');
  return built.code;
}

describe('the style build of the client app', async () => {
  const built = await builtStyles();

  it('knows the packages the app draws with', () => {
    expect(drawing).toEqual(['blocks', 'builder', 'runtime', 'ui']);
  });

  it.each(drawing)('has every class of @erp/%s', async (name) => {
    expect(await missingClasses(name, built)).toEqual([]);
  });

  it('has the classes with brackets inside their brackets', () => {
    // One of each: with a quote inside, with `>` between two of them, and a group of them.
    for (const rule of [
      "_svg\\:not\\(\\[class\\*\\=\\'size-\\'\\]\\)\\]\\:size-4",
      '_\\[data-block-id\\]\\>\\[data-block-id\\]\\]\\:mt-4',
      '\\>\\[data-slot\\=page-actions-bar\\]\\:not\\(\\:empty\\)\\)\\]\\:pb-4',
    ]) {
      expect(built).toContain(rule);
    }
  });

  it('misses classes when the builder is left out', async () => {
    const without = styleSources(appDir).filter((dir) => !dir.includes('/packages/builder/'));
    const css = await compileFor(styles, stylesPath, without);
    expect(await missingClasses('builder', css)).toContain('lg:grid-cols-[14rem_1fr]');
  });

  it('does not read a server package', () => {
    const read = styleSources(appDir).join(' ');
    expect(read).toContain('/apps/client/src');
    expect(read).not.toMatch(/packages\/(server|db|print|jobs)/);
  });
});
