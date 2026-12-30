// The stylesheet of this app has every class of every package the app draws with, as the same test
// of `apps/client`; no build of the app is needed.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { styleSources } from '../../../packages/ui/tailwind';
import {
  drawingPackages,
  missingClasses,
  styles,
  stylesPath,
} from '../../../tools/test/style-sources';
import { tailwind } from '../tailwind';

const appDir = join(import.meta.dirname, '..');
const drawing = drawingPackages(join(appDir, 'src'));

describe('the style build of the portal app', async () => {
  const { transform } = tailwind() as unknown as {
    transform(code: string, id: string): Promise<{ code: string } | null>;
  };
  const built = (await transform(styles, stylesPath))?.code ?? '';

  it('knows the packages the app draws with', () => {
    expect(drawing).toContain('ui');
  });

  it.each(drawing)('has every class of @erp/%s', async (name) => {
    expect(await missingClasses(name, built)).toEqual([]);
  });

  it('reads the app itself, and no server package', () => {
    const read = styleSources(appDir).join(' ');
    expect(read).toContain('/apps/portal/src');
    expect(read).not.toMatch(/packages\/(server|db|print|jobs)/);
  });
});
