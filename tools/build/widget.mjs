// The two scripts of the website chat, each bundled with esbuild into one minified IIFE. Plain Node,
// no tsx. `pnpm build:widget` writes both to their package's `dist/` (not committed) and checks their
// size after gzip.
// - `bundleWidget()`, KW2: `packages/inbox-widget-client/src/browser.ts`, the client alone. It
//   defines `window.VanyreWidget` with `createClient` and nothing else. No route serves it.
// - `bundleChat()`, KW3: `packages/inbox-widget-chat/src/entry.ts`, the chat a customer's website
//   loads, client included. It defines no global. The styles (`src/chat.css`) and the design pack's
//   values they name go in as constants. No route serves it yet.
//
// Ported from the owner's repository Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/widget-embed/bundler/bundle.ts and write.ts.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build, transform } from 'esbuild';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PACKAGE = join(repoRoot, 'packages', 'inbox-widget-client');
export const ENTRY = join(PACKAGE, 'src', 'browser.ts');
export const OUTPUT = join(PACKAGE, 'dist', 'widget.js');
const CHAT_PACKAGE = join(repoRoot, 'packages', 'inbox-widget-chat');
const CHAT_ENTRY = join(CHAT_PACKAGE, 'src', 'entry.ts');
const CHAT_CSS = join(CHAT_PACKAGE, 'src', 'chat.css');
export const CHAT_OUTPUT = join(CHAT_PACKAGE, 'dist', 'chat.js');
/** The pack the chat takes its default look from: `FIRST_DESIGN_PACK_KEY` of `@erp/config/design`. */
const DESIGN_PACK = join(repoRoot, 'packages', 'config', 'src', 'design', 'packs', 'vanyre.json');

/** KW2 and KW3: what travels to a visitor, at most 15 KiB for each script. */
export const GZIP_BUDGET_BYTES = 15 * 1024;

/** One script, its sizes and what it was made of; writes nothing. */
async function bundle(entry, options) {
  const result = await build({
    absWorkingDir: repoRoot,
    entryPoints: [entry],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    minify: true,
    legalComments: 'none',
    sourcemap: false,
    metafile: true,
    write: false,
    logLevel: 'silent',
    ...options,
  });
  const code = result.outputFiles[0].text;
  return {
    code,
    rawBytes: Buffer.byteLength(code),
    gzipBytes: gzipSync(code, { level: 9 }).length,
    sha256: createHash('sha256').update(code).digest('hex'),
    /** The paths in it are relative to the repository. */
    metafile: result.metafile,
  };
}

/** The client's script. The same sources give the same bytes. */
export const bundleWidget = () => bundle(ENTRY, { globalName: 'VanyreWidget' });

/**
 * The pack's values a style sheet names with `var(--name)`, as declarations in the order it names
 * them: the light colours, and `--shadow-<size>`. A name the sheet sets itself is left out; one that
 * nobody knows is an error, because the browser would drop the declaration without a word.
 */
export function designValues(css, pack) {
  const named = new Set([...css.matchAll(/var\(\s*--([\w-]+)/g)].map((match) => match[1]));
  const values = [];
  for (const name of named) {
    if (new RegExp(`(?<![\\w-])--${name}\\s*:`).test(css)) continue;
    const value = name.startsWith('shadow-')
      ? pack.shadows[name.slice('shadow-'.length)]
      : pack.colors.light[name];
    if (value === undefined) throw new Error(`the design pack ${pack.key} has no --${name}`);
    values.push(`--${name}:${value}`);
  }
  return values.join(';');
}

/** The chat's script. The same sources give the same bytes. */
export async function bundleChat() {
  const { code: css } = await transform(readFileSync(CHAT_CSS, 'utf8'), {
    loader: 'css',
    minify: true,
    legalComments: 'none',
    logLevel: 'silent',
  });
  const colors = designValues(css, JSON.parse(readFileSync(DESIGN_PACK, 'utf8')));
  return bundle(CHAT_ENTRY, {
    // Texts, not objects: esbuild would list an object as an input of its own in the metafile.
    define: { __CHAT_CSS__: JSON.stringify(css.trim()), __CHAT_COLORS__: JSON.stringify(colors) },
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    for (const [name, make, output] of [
      ['KW2', bundleWidget, OUTPUT],
      ['KW3', bundleChat, CHAT_OUTPUT],
    ]) {
      const { code, gzipBytes } = await make();
      mkdirSync(dirname(output), { recursive: true });
      writeFileSync(output, code);
      console.log(`${name}: ${gzipBytes} bytes gzipped of ${GZIP_BUDGET_BYTES}`);
      if (gzipBytes > GZIP_BUDGET_BYTES) {
        console.error(`build:widget: the script of ${name} is over its size budget`);
        process.exitCode = 1;
      }
    }
  } catch (error) {
    console.error(`build:widget: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
