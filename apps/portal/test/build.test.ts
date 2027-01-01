// @vitest-environment node
// What the portal's build may hold (spec QU23.3): real builds of a small app with the plug-in of
// vite.config.ts. One that takes in a module of the staff, the builder, the server, another app or a
// block that is not for the portal ends with that module and who imports it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build, type Plugin } from 'vite';
import { describe, expect, it } from 'vitest';
import { createRegistry, registerPortalBlocks } from '../../../packages/blocks/src';
import config, { portalBlockTypes, portalModules } from '../vite.config';

const root = join(import.meta.dirname, '..');
const repo = join(root, '..', '..');
const entry = join(root, 'src', 'entry-of-the-test.ts');

/**
 * Builds an app whose one module of its own is `code`, writing nothing; answers its scripts. The
 * code imports the file `path` of the repository as `the-module`.
 */
async function built(code: string, path = ''): Promise<string[]> {
  const own: Plugin = {
    name: 'test-entry',
    enforce: 'pre',
    resolveId(id) {
      if (id === entry) return entry;
      return id === 'the-module' ? join(repo, path) : undefined;
    },
    load: (id) => (id === entry ? code : undefined),
  };
  const result = await build({
    root,
    configFile: false,
    logLevel: 'silent',
    // The main entry alone: the builder also imports others of the package (`/template-parts`).
    resolve: {
      alias: [{ find: /^@erp\/blocks$/, replacement: join(repo, 'packages/blocks/src/index.ts') }],
    },
    plugins: [own, portalModules()],
    build: { write: false, minify: false, rolldownOptions: { input: entry } },
  });
  const { output } = result as { output: { fileName: string }[] };
  return output.map((f) => f.fileName).filter((f) => f.endsWith('.js'));
}

const IMPORTER = 'apps/portal/src/entry-of-the-test.ts';

describe('the build of the portal', () => {
  it('has the plug-in', () => {
    const names = (config.plugins as Plugin[]).flat().map((p) => p?.name);
    expect(names).toContain('erp-portal-modules');
  });

  it.each([
    ['the builder', 'packages/builder/src/sections.ts'],
    ['the staff blocks', 'packages/blocks-staff/src/marker.ts'],
    ['the staff contract', 'packages/api-contract-admin/src/marker.ts'],
    ['the staff server', 'packages/server-admin/src/marker.ts'],
    ['the server', 'packages/server/src/ai-limit.ts'],
    ['the member app', 'apps/client/src/next-path.ts'],
    ['the staff app', 'apps/admin/src/marker.ts'],
    ['a block that is not for the portal', 'packages/blocks/src/blocks/chat/definition.ts'],
  ])('ends at a module of %s', async (_group, path) => {
    const held = `${path}, imported by ${IMPORTER}`;
    const atOnce = `import * as m from 'the-module'; console.log(m);`;
    await expect(built(atOnce, path)).rejects.toThrow(held);
    const lazily = `import('the-module').then(console.log);`;
    await expect(built(lazily, path)).rejects.toThrow(held);
  });

  it('ends at a package the portal may not read, though nothing of it is used', async () => {
    const path = 'packages/server/src/app.ts';
    await expect(built(`import 'the-module';`, path)).rejects.toThrow(
      `${path}, imported by ${IMPORTER}`,
    );
  });

  it('ends at the registry of all blocks', async () => {
    const code = `import { registerStandardBlocks as r } from '@erp/blocks'; console.log(r);`;
    await expect(built(code)).rejects.toThrow(
      /blocks\/chat\/definition\.ts, imported by .*packages\/blocks\/src\/standard\.ts/,
    );
  });

  it('takes the blocks of the portal, each in a file of its own', async () => {
    const code = `import { registerPortalBlocks as r } from '@erp/blocks'; console.log(r);`;
    expect((await built(code)).length).toBeGreaterThan(9);
  });
});

describe('the types the plug-in allows', () => {
  it('are those `registerPortalBlocks` registers', () => {
    const registry = createRegistry();
    registerPortalBlocks(registry);
    expect([...portalBlockTypes()].sort()).toEqual(registry.list().map((b) => b.type));
  });

  it('are read from its imports: one more import is one more type', () => {
    const source = readFileSync(join(repo, 'packages/blocks/src/portal.ts'), 'utf8');
    const chat = "import { chatBlock } from './blocks/chat/definition.ts';\n";
    expect(portalBlockTypes(chat + source)).toEqual(new Set(['chat', ...portalBlockTypes()]));
    expect(() => portalBlockTypes('// none')).toThrow('imports no block');
  });
});
