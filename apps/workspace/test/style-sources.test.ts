// The stylesheet of this app has every class of every package the app draws with (TUI01S05b), the
// client app and the staff blocks among them. No build of the app is needed.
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

describe('the style build of the staff workspace app', async () => {
  const built = await builtStyles();

  it('knows the packages the app draws with', () => {
    expect(drawing).toEqual(['blocks', 'blocks-staff', 'builder', 'client', 'runtime', 'ui']);
  });

  it.each(drawing)('has every class of @erp/%s', async (name) => {
    expect(await missingClasses(name, built)).toEqual([]);
  });

  it('misses classes when the client app is left out', async () => {
    const without = styleSources(appDir).filter((dir) => !dir.includes('/apps/client/'));
    const css = await compileFor(styles, stylesPath, without);
    expect(await missingClasses('client', css)).not.toEqual([]);
  });

  it('does not read a server package', () => {
    const read = styleSources(appDir).join(' ');
    expect(read).toContain('/apps/workspace/src');
    expect(read).toContain('/apps/client/src');
    expect(read).toContain('/packages/blocks-staff/src');
    expect(read).not.toMatch(/packages\/(server|db|print|jobs)/);
  });
});
