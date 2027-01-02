// KWS11 (./kws11.mjs): plants a fault in the copy of the product that one child of the measurement
// loads, and the watch that lets a race stop behind each statement. No file is changed: a module is
// given to Node with other words in it, and the script of the page is built from such a copy.
//
// Each text to be replaced has to stand in its file exactly once. Where the product was written anew
// the run ends with an error that says so: a fault that was never planted is not one that was missed.
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, transformSync } from 'esbuild';
import { buildSiteScripts, SITE_SCRIPTS } from '../../build/site-script.mjs';
import type { Edit } from './kws11-faults.ts';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/**
 * Behind each statement of a tenant's transaction; `globalThis.kws11Statement` is set by
 * ./kws11-hold.ts.
 */
const WATCH: Edit = {
  file: 'packages/db/src/tenant-db.ts',
  from: '            rows = await pending;\n',
  to: '            rows = await pending;\n            await (globalThis as any).kws11Statement?.(tx, text);\n',
};

/** The file with the edits; throws when one of them does not fit. */
export function edited(text: string, edits: readonly Edit[]): string {
  return edits.reduce((now, { file, from, to }) => {
    const parts = now.split(from);
    if (parts.length !== 2) {
      throw new Error(`${file} has ${parts.length - 1} times, not once: ${from.trim()}`);
    }
    return parts.join(to);
  }, text);
}

/** From now on the modules are loaded with the edits; call it before the product is imported. */
export function plant(edits: readonly Edit[]): { unused(): string[] } {
  const all = [WATCH, ...edits];
  const files = new Map<string, Edit[]>();
  for (const edit of all) {
    const path = join(ROOT, edit.file);
    files.set(path, [...(files.get(path) ?? []), edit]);
  }
  const waiting = new Set(files.keys());
  // A mistake in an edit is told at once, not when the file happens to be loaded.
  for (const [path, own] of files) edited(readFileSync(path, 'utf8'), own);
  registerHooks({
    load(url, context, next) {
      if (!url.startsWith('file:')) return next(url, context);
      const path = fileURLToPath(url.replace(/[?#].*$/, ''));
      const own = files.get(path);
      if (own === undefined) return next(url, context);
      waiting.delete(path);
      const source = transformSync(edited(readFileSync(path, 'utf8'), own), {
        loader: 'ts',
        format: 'esm',
        target: 'node22',
        sourcefile: path,
      }).code;
      return { format: 'module', source, shortCircuit: true };
    },
  });
  return { unused: () => [...waiting].map((path) => path.slice(ROOT.length)) };
}

/** The script of the pages: the built file itself, or one built the same way from a copy. */
export async function scriptWith(edits: readonly Edit[]): Promise<string> {
  const own = edits.filter(({ file }) => file.startsWith('packages/site/'));
  if (own.length === 0) {
    const [site] = await buildSiteScripts({ root: ROOT, write: false });
    return String(site?.contents);
  }
  const site = SITE_SCRIPTS.find(({ name }) => name === 'site');
  if (site === undefined) throw new Error('the script of the pages has another name');
  const result = await build({
    absWorkingDir: ROOT,
    entryPoints: [site.entry],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'es2020',
    minify: true,
    write: false,
    logLevel: 'silent',
    plugins: [
      {
        name: 'kws11',
        setup(made) {
          made.onLoad({ filter: /\.ts$/ }, ({ path }) => {
            const mine = own.filter(({ file }) => join(ROOT, file) === path);
            if (mine.length === 0) return undefined;
            return { contents: edited(readFileSync(path, 'utf8'), mine), loader: 'ts' };
          });
        },
      },
    ],
  });
  return result.outputFiles[0]?.text ?? '';
}
