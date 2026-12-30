// The package that reads codes is in the worker of `@erp/ui/code-reader` and nowhere else
// (TIP10S03), and the built worker holds nothing the content policy of the apps refuses.
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { holdsReader, kb, READER_MARKERS } from '../report.mjs';

const reader = join(process.cwd(), 'packages/ui/src/components/code-reader');

async function built(entry: string): Promise<{ text: string; inputs: string[] }> {
  const { outputFiles, metafile } = await build({
    entryPoints: [join(reader, entry)],
    bundle: true,
    format: 'esm',
    metafile: true,
    minify: true,
    outdir: 'unwritten',
    platform: 'browser',
    write: false,
  });
  const [file] = outputFiles;
  if (!file || outputFiles.length !== 1) throw new Error('Not one file');
  return { text: file.text, inputs: Object.keys(metafile.inputs) };
}

describe('the code reader as it is built', () => {
  it('knows the package by two of its messages', () => {
    expect(READER_MARKERS).toHaveLength(2);
    for (const marker of READER_MARKERS) {
      expect(holdsReader(Buffer.from(`throw new a("${marker}")`))).toBe(true);
    }
    expect(holdsReader(Buffer.from('throw new a("GenericGF")'))).toBe(false);
  });

  it('the worker holds the package and its listener, and nothing the policy refuses', async () => {
    const { text } = await built('package/worker.ts');
    for (const marker of READER_MARKERS) expect(text).toContain(marker);
    expect(text).toContain('addEventListener("message"');
    for (const refused of ['WebAssembly', 'eval(', 'new Function', 'blob:', 'import(']) {
      expect(text.includes(refused), refused).toBe(false);
    }
    expect(text.match(/\b(?:https?|wss?):\/\/[^\s"'`]*/g) ?? []).toEqual([]);
    const gzip = gzipSync(text, { level: 9 }).length;
    console.info(`code reader worker: ${kb(gzip)} kB gzip`);
    // 79 kB when it was chosen; the whole package by its root would be 119 kB.
    expect(gzip).toBeLessThan(95_000);
  });

  it.each(['package/package-detector.ts', 'picture.ts', 'index.ts'])(
    'the page side, %s, does not hold the package',
    async (entry) => {
      const { text, inputs } = await built(entry);
      expect(holdsReader(Buffer.from(text))).toBe(false);
      expect(inputs.filter((file) => file.includes('@zxing'))).toEqual([]);
    },
  );
});
