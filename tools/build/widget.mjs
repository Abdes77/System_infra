// The script a customer's website loads: `packages/inbox-widget-client/src/browser.ts` bundled with
// esbuild into one minified IIFE that defines `window.VanyreWidget` with `createClient` and nothing
// else. `pnpm build:widget` writes it to the package's `dist/` (not committed) and checks KW2, its
// size after gzip. No route serves it yet. Plain Node, no tsx.
//
// Ported from the owner's repository Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/widget-embed/bundler/bundle.ts and write.ts.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PACKAGE = join(repoRoot, 'packages', 'inbox-widget-client');
export const ENTRY = join(PACKAGE, 'src', 'browser.ts');
export const OUTPUT = join(PACKAGE, 'dist', 'widget.js');

/** KW2: what travels to a visitor, at most 15 KiB. */
export const GZIP_BUDGET_BYTES = 15 * 1024;

/** The script and its sizes; writes nothing. The same sources give the same bytes. */
export async function bundleWidget() {
  const result = await build({
    absWorkingDir: repoRoot,
    entryPoints: [ENTRY],
    bundle: true,
    format: 'iife',
    globalName: 'VanyreWidget',
    platform: 'browser',
    target: ['es2022'],
    minify: true,
    legalComments: 'none',
    write: false,
    logLevel: 'silent',
  });
  const code = result.outputFiles[0].text;
  return {
    code,
    rawBytes: Buffer.byteLength(code),
    gzipBytes: gzipSync(code, { level: 9 }).length,
    sha256: createHash('sha256').update(code).digest('hex'),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const bundle = await bundleWidget();
    mkdirSync(dirname(OUTPUT), { recursive: true });
    writeFileSync(OUTPUT, bundle.code);
    console.log(`KW2: ${bundle.gzipBytes} bytes gzipped of ${GZIP_BUDGET_BYTES}`);
    if (bundle.gzipBytes > GZIP_BUDGET_BYTES) {
      console.error('build:widget: the script is over its size budget');
      process.exit(1);
    }
  } catch (error) {
    console.error(`build:widget: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
