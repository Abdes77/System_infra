// @vitest-environment node
// The secret of a public link is out of the address before any other code of the app runs, in the
// built app too, where the bundler cuts the modules into files of its own (QU23.21).
import { join } from 'node:path';
import { build } from 'vite';
import { expect, it } from 'vitest';

const root = join(import.meta.dirname, '..');

interface Chunk {
  type: string;
  fileName: string;
  isEntry: boolean;
  imports: string[];
  moduleIds: string[];
}

it('the built app runs link-token.ts before every other module', async () => {
  const { output } = (await build({
    root,
    configFile: join(root, 'vite.config.ts'),
    logLevel: 'silent',
    build: { write: false, minify: false },
  })) as unknown as { output: Chunk[] };
  const chunks = new Map(output.filter((f) => f.type === 'chunk').map((f) => [f.fileName, f]));
  // A browser runs what a file imports, in that order, and then the file.
  const run: string[] = [];
  const seen = new Set<string>();
  const visit = (name: string) => {
    const chunk = chunks.get(name);
    if (!chunk || seen.has(name)) return;
    seen.add(name);
    chunk.imports.forEach(visit);
    run.push(...chunk.moduleIds);
  };
  const entry = output.find((f) => f.type === 'chunk' && f.isEntry);
  visit(entry?.fileName ?? '');
  expect(run[0]).toBe(join(root, 'src/link-token.ts'));
  expect(run).toContain(join(root, 'src/router.tsx'));
}, 120_000);
