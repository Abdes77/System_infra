// The browser scripts of the public sites: `pnpm build:site-script` builds each into one file,
// `packages/site/dist/<name>.js`, and writes their sizes and hashes to `dist/scripts.json`. The
// same sources give the same bytes. The check `site-script` builds in memory through this module.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

/** `limit`: the most bytes of the file under gzip level 9; a kB is 1,000 bytes. */
export const SITE_SCRIPTS = Object.freeze([
  { name: 'site', entry: 'packages/site/src/client/index.ts', limit: 15_000, optional: false },
  // Optional until track TWS17 adds its file.
  { name: 'chat', entry: 'packages/site/src/parts/chat/browser.ts', limit: 25_000, optional: true },
]);

const OUT = 'packages/site/dist';

/**
 * `[{ name, limit, bytes, gzip, sha256, contents, metafile }]` of every script whose entry is
 * there; an optional one without it is left out, any other fails. The paths of a metafile are
 * relative to `root`. With `write` the files and `scripts.json` are written.
 */
export async function buildSiteScripts({ root, write }) {
  const built = [];
  for (const { name, entry, limit, optional } of SITE_SCRIPTS) {
    if (optional && !existsSync(join(root, entry))) continue;
    const result = await build({
      absWorkingDir: root,
      entryPoints: [entry],
      outfile: `${OUT}/${name}.js`,
      bundle: true,
      platform: 'browser',
      format: 'iife',
      target: 'es2020',
      minify: true,
      sourcemap: false,
      metafile: true,
      write: false,
      logLevel: 'silent',
    });
    const contents = Buffer.from(result.outputFiles[0].contents);
    built.push({
      name,
      limit,
      bytes: contents.length,
      gzip: gzipSync(contents, { level: 9 }).length,
      sha256: createHash('sha256').update(contents).digest('hex'),
      contents,
      metafile: result.metafile,
    });
  }
  if (write) {
    mkdirSync(join(root, OUT), { recursive: true });
    for (const { name } of SITE_SCRIPTS) rmSync(join(root, OUT, `${name}.js`), { force: true });
    for (const { name, contents } of built) writeFileSync(join(root, OUT, `${name}.js`), contents);
    const list = built.map(({ name, bytes, gzip, sha256 }) => ({ name, bytes, gzip, sha256 }));
    writeFileSync(join(root, OUT, 'scripts.json'), `${JSON.stringify(list, null, 2)}\n`);
  }
  return built;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const built = await buildSiteScripts({ root, write: true });
  for (const { name, limit } of SITE_SCRIPTS) {
    const one = built.find((script) => script.name === name);
    if (one === undefined) {
      console.log(`${name}: no source yet, limit ${limit} bytes gzip`);
      continue;
    }
    console.log(
      `${name}: ${one.gzip} bytes gzip of at most ${limit} (${one.bytes} bytes), sha256 ${one.sha256}`,
    );
    if (one.gzip > limit) process.exitCode = 1;
  }
}
