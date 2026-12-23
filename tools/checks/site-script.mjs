// The browser scripts of the public sites (tools/build/site-script.mjs), built in memory. Fails
// when a file is over its limit; when an input outside the browser places of `packages/site` is in
// it that `client-packages.json` does not allow for the importing file (what such a package itself
// brings is allowed, and counts for the limit); and when a source of ours turns text into markup or
// code: the pages are served under `script-src 'self'`. Comments are not read.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { transform } from 'esbuild';
import { buildSiteScripts } from '../build/site-script.mjs';
import { codeExtensions, finish, read, rootFromArgs } from './lib.mjs';

const root = rootFromArgs();
const PACKAGE = 'packages/site/';
const PLACE =
  /^packages\/site\/src\/(client\/|parts\/[^/]+\/client\.ts$|parts\/chat\/browser(\.ts$|\/))/;
const SINKS = [
  ['innerHTML or outerHTML', /\b(?:inner|outer)HTML\b/],
  ['setHTML', /\b(?:set|parse)HTML(?:Unsafe)?\b/],
  ['srcdoc', /\bsrcdoc\b/i],
  ['a javascript: address', /javascript:/i],
  ['a timer with a text', /\bset(?:Timeout|Interval)\s*\(\s*["'`]/],
  ['insertAdjacentHTML', /\binsertAdjacentHTML\b/],
  ['document.write', /document\s*(?:\?\.|\.)\s*write/i],
  ['DOMParser', /\bDOMParser\b/],
  ['createContextualFragment', /\bcreateContextualFragment\b/],
  ['eval', /(?<![\w$])eval(?![\w$])/],
  ['new Function', /\bnew\s+Function\b|(?<![\w$])Function\s*\(/],
  ['import(', /(?<![\w$.])import\s*\(/],
  ["setAttribute('on…", /\bsetAttribute\s*\(\s*["'`]on|\bsetAttributeNS\s*\([^,()]*,\s*["'`]on/i],
];

const errors = [];
const clientFile = join(root, PACKAGE, 'client-packages.json');
const clientPackages = existsSync(clientFile)
  ? JSON.parse(read(root, `${PACKAGE}client-packages.json`))
  : [];

const allowed = (importer, name) =>
  clientPackages.some(
    (c) =>
      importer.startsWith(`${PACKAGE}${c.path}`) &&
      (name === c.package || name.startsWith(`${c.package}/`)),
  );

/** Walks a bundle from our own files; behind an allowed package nothing more is asked. */
function imports({ inputs }) {
  for (const [file, input] of Object.entries(inputs)) {
    if (!PLACE.test(file)) continue;
    for (const { path, original = path } of input.imports) {
      if (!PLACE.test(path) && !allowed(file, original)) {
        errors.push(`${file} imports ${original}, which no browser script may hold`);
      }
    }
  }
}

function sourcesOnDisk() {
  const src = join(root, PACKAGE, 'src');
  if (!existsSync(src)) return [];
  return readdirSync(src, { recursive: true })
    .map((file) => `${PACKAGE}src/${file.split('\\').join('/')}`)
    .filter((file) => PLACE.test(file));
}

/** The code without its comments, as esbuild shortens it: `a['b']` is `a.b` there. */
async function codeOf(file) {
  const loader = file.endsWith('x') ? 'tsx' : /\.[mc]?ts$/.test(file) ? 'ts' : 'js';
  const source = read(root, file);
  const out = await transform(source, {
    loader,
    minifyWhitespace: true,
    minifySyntax: true,
    logLevel: 'silent',
  });
  return out.code;
}

const sources = new Set(sourcesOnDisk());
let built = [];
try {
  built = await buildSiteScripts({ root, write: false });
} catch (error) {
  errors.push(`the build failed: ${error.message}`);
}
for (const { name, gzip, limit, metafile } of built) {
  if (gzip > limit) errors.push(`${name}.js is ${gzip} bytes gzip, at most ${limit} are allowed`);
  imports(metafile);
  // A package of this workspace in the bundle is a source of ours too.
  for (const file of Object.keys(metafile.inputs)) {
    if (!file.includes('node_modules/')) sources.add(file);
  }
}
for (const file of sources) {
  if (!codeExtensions.some((extension) => file.endsWith(extension))) continue;
  let code;
  try {
    code = await codeOf(file);
  } catch (error) {
    errors.push(`${file} cannot be read: ${error.message}`);
    continue;
  }
  for (const [what, re] of SINKS) if (re.test(code)) errors.push(`${file} uses ${what}`);
}

finish(
  'site-script',
  errors,
  `${built.map((s) => `${s.name}.js ${s.gzip} of ${s.limit} bytes gzip`).join(', ')}, ` +
    `${sources.size} sources read`,
);
