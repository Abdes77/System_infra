// Fails on hard-coded colours in the folders the screens are made of (QDSN.2, QDSN.6): hex
// colours, colour functions, Tailwind palette colour classes and arbitrary colour values. Colours
// come from the design tokens of packages/ui/src/styles.css (packs in @erp/config/design).
// Listed exceptions: tools/checks/design-colors-allow.json, `[{ file, match, reason }]`; an entry
// silences that exact literal in that file only, and an entry that matches nothing fails.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { finish, lineOf, read, rootFromArgs } from './lib.mjs';

const root = rootFromArgs();
const allowPath = 'tools/checks/design-colors-allow.json';

// The folders the screens are made of; apps/*/src is discovered on disk.
const fixedFolders = [
  'packages/ui/src',
  'packages/blocks/src',
  'packages/blocks-staff/src',
  'packages/runtime/src',
  'packages/builder/src',
  // The chat on other people's websites: its colours come from the pack when it is built.
  'packages/inbox-widget-chat/src',
];
// The one file where colours are defined: the token blocks (`:root`, `.dark`) of the design.
const tokenFiles = new Set(['packages/ui/src/styles.css']);
const extensions = ['.ts', '.tsx', '.css', '.html'];
const skipDirs = new Set(['node_modules', 'dist', 'build', 'coverage', '.turbo', '.vite']);
const testDirs = new Set(['test', 'tests', '__tests__']);

function scanFolders() {
  const folders = [...fixedFolders];
  const apps = join(root, 'apps');
  if (existsSync(apps)) {
    for (const n of readdirSync(apps).sort()) {
      if (statSync(join(apps, n)).isDirectory()) folders.push(`apps/${n}/src`);
    }
  }
  return folders.filter((f) => existsSync(join(root, f)));
}

function files() {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (!skipDirs.has(e.name) && !testDirs.has(e.name)) walk(full);
      } else if (
        e.isFile() &&
        extensions.some((x) => e.name.endsWith(x)) &&
        !/\.test\./.test(e.name) &&
        !e.name.endsWith('.d.ts')
      ) {
        out.push(relative(root, full).split('\\').join('/'));
      }
    }
  };
  for (const f of scanFolders()) walk(join(root, f));
  return out.sort();
}

const palette =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white';
const utilities =
  'bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|fill|stroke|from|via|to|outline|divide|shadow|accent|caret|decoration|placeholder';
const colorFunctions = 'rgba?|hsla?|hwb|lab|lch|oklab|oklch|color';

// `bg-[#123456]`, `text-[rgb(0_0_0)]`, `border-[oklch(…)]`: the whole bracket is one finding.
const arbitraryRe =
  /(?<![\w])[a-z][\w-]*-\[(?:#|(?:rgb|hsl|hwb|lab|lch|oklab|oklch|color)[a-z]*\()[^\]\s]*\]?/g;
// Hex colours of 3, 4, 6 or 8 digits, not inside an identifier (`a#b`, `this.#abc`), not an
// HTML entity (`&#123;`) and not a URL fragment (`href="#add"`, `url(#bead)`, `/page#cafe`).
const hexRe = /(?<![\w$&.#/-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
const urlContext = /(?:(?:href|to|src|action)\s*=\s*\{?\s*["'`][^"'`\s]*|url\(\s*["']?)$/;
const functionRe = new RegExp(`(?<![\\w$])(?:${colorFunctions})\\(`, 'g');
// A class token starts after anything but a word character, `.`, `/` or `-`, so after
// whitespace, a quote, a backtick, `:` (a variant) or `!` (important).
const paletteRe = new RegExp(
  `(?<![\\w./-])(?:${utilities})-(?:${palette})(?:-\\d{2,3})?(?:\\/[\\w.%\\[\\]]+)?(?![\\w])`,
  'g',
);

// The literal of a colour function: up to its matching closing parenthesis.
function functionLiteral(text, start) {
  let depth = 0;
  for (let i = text.indexOf('(', start); i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return text.slice(start, i + 1);
    else if (text[i] === '\n') break;
  }
  return text.slice(start, text.indexOf('(', start) + 1);
}

function findings(text) {
  const out = [];
  const spans = [];
  const inSpan = (i) => spans.some(([a, b]) => i >= a && i < b);
  for (const m of text.matchAll(arbitraryRe)) {
    spans.push([m.index, m.index + m[0].length]);
    out.push({ at: m.index, kind: 'arbitrary-color', literal: m[0] });
  }
  for (const m of text.matchAll(hexRe)) {
    if (inSpan(m.index)) continue;
    if (urlContext.test(text.slice(Math.max(0, m.index - 200), m.index))) continue;
    out.push({ at: m.index, kind: 'hex', literal: m[0] });
  }
  for (const m of text.matchAll(functionRe)) {
    if (inSpan(m.index)) continue;
    out.push({ at: m.index, kind: 'color-function', literal: functionLiteral(text, m.index) });
  }
  for (const m of text.matchAll(paletteRe)) {
    if (inSpan(m.index)) continue;
    out.push({ at: m.index, kind: 'palette-class', literal: m[0] });
  }
  return out.sort((a, b) => a.at - b.at);
}

const errors = [];
let allow = [];
if (existsSync(join(root, allowPath))) {
  try {
    allow = JSON.parse(readFileSync(join(root, allowPath), 'utf8'));
  } catch (e) {
    errors.push(`${allowPath}: not valid JSON (${e.message})`);
  }
  if (!Array.isArray(allow)) {
    errors.push(`${allowPath}: must be an array of { file, match, reason }`);
    allow = [];
  }
  allow = allow.filter((a, i) => {
    const ok =
      a &&
      typeof a.file === 'string' &&
      typeof a.match === 'string' &&
      a.match !== '' &&
      typeof a.reason === 'string' &&
      a.reason.trim() !== '';
    if (!ok) errors.push(`${allowPath}: entry ${i} needs a file, a match and a reason`);
    return ok;
  });
}
const used = new Set();

const scanned = files();
let excepted = 0;
for (const rel of scanned) {
  if (tokenFiles.has(rel)) continue;
  const text = read(root, rel);
  for (const f of findings(text)) {
    const i = allow.findIndex((a) => a.file === rel && a.match === f.literal);
    if (i >= 0) {
      used.add(i);
      excepted++;
      continue;
    }
    errors.push(`${rel}:${lineOf(text, f.at)}: ${f.kind} ${f.literal}`);
  }
}
allow.forEach((a, i) => {
  if (!used.has(i)) errors.push(`${allowPath}: unused exception ${a.file} ${a.match}`);
});
finish(
  'design-colors',
  errors,
  `${scanned.length} files, ${excepted} listed exceptions, ${tokenFiles.size} token file`,
);
