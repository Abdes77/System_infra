// @vitest-environment node
// What the sources of the package may reach. `src` is pure: relative paths, React, zod and five
// workspace entries; no clock, randomness, network, `process` or `node:` module. Browser code has
// its fixed places; there clocks, randomness and `fetch` are allowed, and a package only by
// `client-packages.json`. A forbidden sink is forbidden everywhere: the pages are served under
// `script-src 'self'; style-src 'self'`. Comments are not read.
// The check `no-eval` reads this file as plain text, so such strings are written in pieces.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

type ClientPackage = { path: string; package: string };
const CLIENT_PACKAGES: ClientPackage[] = JSON.parse(
  readFileSync(join(pkgRoot, 'client-packages.json'), 'utf8'),
);

const ALLOWED = new Set([
  'react',
  'react-dom/server',
  'zod',
  '@erp/blocks/blocks/text/markdown',
  '@erp/config/design/schema',
  '@erp/i18n/text',
  '@erp/money',
  '@erp/workflow/canonical',
]);
const TYPE_ONLY = new Set(['schema-dts']);

const isBrowserPlace = (file: string) =>
  file.startsWith('src/client/') ||
  /^src\/parts\/[^/]+\/client\.ts$/.test(file) ||
  file === 'src/parts/chat/browser.ts' ||
  file.startsWith('src/parts/chat/browser/');

/** Whether a `/` after this code opens a regular expression, and is no division or closing tag. */
const opensRegExp = (before: string) =>
  /(?:^|[(,=:[!&|?{;>\n]|\breturn)\s*$/.test(before.slice(-80));

/**
 * The source without its comments; strings and regular expressions stay as they are, `//` and
 * `/*` inside them too: taken for a comment, `/[/*]/` would hide the rest of its file.
 */
export function withoutComments(source: string): string {
  let out = '';
  let quote = '';
  // In a regular expression, and there in a class, where `/` does not end it.
  let regExp = false;
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i] as string;
    if (quote !== '') {
      out += c;
      if (c === '\\') out += source[++i] ?? '';
      // A quote in the text of an element opens no string: such a one ends with its line.
      else if (c === quote || (c === '\n' && quote !== '`')) quote = '';
    } else if (regExp) {
      out += c;
      if (c === '\\') out += source[++i] ?? '';
      else if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if ((c === '/' && !inClass) || c === '\n') regExp = false;
    } else if (c === '/' && source[i + 1] === '/') {
      while (i + 1 < source.length && source[i + 1] !== '\n') i++;
    } else if (c === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 1;
      out += ' ';
    } else {
      if (c === "'" || c === '"' || c === '`') quote = c;
      else if (c === '/' && opensRegExp(out)) {
        regExp = true;
        inClass = false;
      }
      out += c;
    }
  }
  return out;
}

function specifiers(code: string): { name: string; typeOnly: boolean }[] {
  const found = code.matchAll(
    /\b(?:import|export)\s+(type\s+)?(?:[^'"();]*?\s*from\s*)?['"]([^'"]+)['"]/g,
  );
  return [...found].map((m) => ({ name: m[2] as string, typeOnly: m[1] !== undefined }));
}

const SINKS: [string, RegExp][] = [
  ['dangerously set HTML', /dangerouslySetInnerHTML/],
  ['HTML from a string', /\b(?:inner|outer)HTML\b|insertAdjacentHTML|\bdocument\s*\.\s*write/],
  ['a style attribute', /\bstyle=["'{`]|setAttribute\(\s*["'`]style/i],
  ['an event attribute', /\bon[a-z]+=["'{`]|setAttribute\(\s*["'`]on/i],
  ['code from a string', /(?<![\w$])eval\b\s*\(|\bFunction\s*\(/],
  ['a dynamic import', /(?<![\w$.])import\s*\(/],
  ['a require', /(?<![\w$.])require\s*\(/],
];
const IMPURE: [string, RegExp][] = [
  [
    'a clock',
    /\bDate\s*(?:\.\s*now|\[)|\bnew\s+Date\b|(?<![\w$.])Date\s*\(|\bperformance\.\w|\bTemporal\.\w/,
  ],
  ['randomness', /\bMath\s*(?:\.\s*random|\[)|\brandomUUID\b|\bgetRandomValues\b/],
  ['the network', /(?<![\w$])fetch\s*\(|\b(?:XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/],
  ['the process', /(?<![\w$])process(?:\?\.|\.|\[)\w/],
];

/** One line for each thing a file may not hold. `files`: path in the package to source. */
export function violations(
  files: Record<string, string>,
  clientPackages: readonly ClientPackage[] = CLIENT_PACKAGES,
): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    const code = withoutComments(source);
    const browser = isBrowserPlace(file);
    for (const { name, typeOnly } of specifiers(code)) {
      if (name.startsWith('./') || name.startsWith('../')) {
        const target = posix.normalize(posix.join(posix.dirname(file), name));
        // The catalogs of the package stand beside `src`.
        if (!target.startsWith('src/') && !/^locales\/[^/]+\.json$/.test(target)) {
          errors.push(`${file} imports ${name}, which leaves src`);
        }
        continue;
      }
      const allowed = browser
        ? clientPackages.some(
            (c) =>
              file.startsWith(c.path) && (name === c.package || name.startsWith(`${c.package}/`)),
          )
        : ALLOWED.has(name) || (typeOnly && TYPE_ONLY.has(name));
      if (!allowed) errors.push(`${file} imports ${name}`);
    }
    for (const [what, re] of browser ? SINKS : [...SINKS, ...IMPURE]) {
      if (re.test(code)) errors.push(`${file} holds ${what}`);
    }
  }
  return errors;
}

function readTree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) Object.assign(out, readTree(full));
    else out[relative(pkgRoot, full).split(sep).join('/')] = readFileSync(full, 'utf8');
  }
  return out;
}

const PURE = 'src/a.ts';
const BROWSER = [
  'src/client/a.ts',
  'src/client/deep/a.ts',
  'src/parts/form/client.ts',
  'src/parts/chat/browser.ts',
  'src/parts/chat/browser/a.ts',
];

describe('packages/site/src', () => {
  it('holds nothing it may not', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(violations(files)).toEqual([]);
  });

  it('never exports by star', () => {
    for (const [file, source] of Object.entries(readTree(join(pkgRoot, 'src')))) {
      expect([file, /\bexport\s*\*/.test(withoutComments(source))]).toEqual([file, false]);
    }
  });
});

describe('the test itself', () => {
  it('lets the allowed imports through', () => {
    const lines = [
      ...[...ALLOWED].map((name) => `import { x } from '${name}';`),
      "import type { Thing } from 'schema-dts';",
      "export { b } from './sub/b.ts';",
      "import en from '../locales/en.json' with { type: 'json' };",
      "// import x from '@erp/db'; Date.now()",
      "/* import x from '@erp/db'; */",
      "const base = { style: 'https://a.example.com', onMain: '#000000' };",
      "const text = 'Our process. A new day, a date and a style = ours';",
    ];
    expect(violations({ [PURE]: lines.join('\n') })).toEqual([]);
  });

  const refused = [
    "import { x } from '@erp/db';",
    "import { x } from '@erp/config';",
    "import { x } from '@erp/config/server';",
    "import { x } from '@erp/i18n';",
    "import { x } from '@erp/blocks';",
    "import { x } from 'react-dom';",
    "import { x } from 'react-dom/client';",
    "import { Thing } from 'schema-dts';",
    "import { type Thing } from 'schema-dts';",
    "import 'node:fs';",
    "import type { Stats } from 'node:fs';",
    "export * from 'fs';",
    "import {\n  a,\n  b,\n} from 'altcha-lib';",
    "import x from '/etc/x.ts';",
    "import x from '../test/x.ts';",
    "import x from '../package.json';",
    "const a = 'https://a.example.com'; import { x } from '@erp/db';",
  ];
  it.each(refused)('refuses %s', (line) => {
    expect(violations({ [PURE]: line })).toHaveLength(1);
  });

  it.each([
    String.raw`const r = /https?:\/\//; fetch(x);`,
    'const r = /[/*]/;\nfetch(x);',
    String.raw`const r = x.replace(/\/*$/, ''); fetch(x);`,
    'if (/["/*]/.test(x)) fetch(x);',
    'const half = a / 2; /* b */ fetch(x);',
    'const tag = <b>a</b>; // b\nfetch(x);',
  ])('sees what stands behind a regular expression or a slash: %s', (code) => {
    expect(violations({ [PURE]: code })).toEqual(['src/a.ts holds the network']);
  });

  it('still drops a comment behind a regular expression', () => {
    expect(violations({ [PURE]: 'const r = /[/*]/; // fetch(x)\n/* fetch(x) */' })).toEqual([]);
  });

  const sinks = [
    '<p dangerouslySetInnerHTML={x} />',
    'el.innerHTML = x;',
    'el.outerHTML = x;',
    "el.insertAdjacentHTML('beforeend', x);",
    'document.write(x);',
    '<p style={x} />',
    `const h = '<p style="x">';`,
    "el.setAttribute('style', x);",
    '<p onClick={x} />',
    `const h = '<p onclick="x">';`,
    "el.setAttribute('onclick', x);",
    `${'ev' + 'al('}x);`,
    `new ${'Func' + 'tion('}x);`,
    `await ${'imp' + 'ort('}'./x.ts');`,
    "const x = require('./x.cjs');",
    "const a = 'https://a.example.com'; el.innerHTML = x;",
  ];
  it.each(sinks)('refuses the sink %s everywhere', (line) => {
    for (const file of [PURE, ...BROWSER]) {
      expect(violations({ [file]: line }).length).toBeGreaterThan(0);
    }
  });

  const impure = [
    'Date.now();',
    'new Date();',
    'Date();',
    "Date['now']();",
    'performance.now();',
    'Math.random();',
    'crypto.randomUUID();',
    'crypto.getRandomValues(x);',
    'fetch(x);',
    'globalThis.fetch(x);',
    'new WebSocket(x);',
    'process.env;',
  ];
  it.each(impure)('refuses %s in the pure part and allows it in the browser places', (line) => {
    expect(violations({ [PURE]: line })).toHaveLength(1);
    for (const file of BROWSER) expect(violations({ [file]: line })).toEqual([]);
  });

  it.each(['src/parts/form/client/a.ts', 'src/parts/a/b/client.ts', 'src/parts/chat/browsers.ts'])(
    '%s is no browser place',
    (file) => {
      expect(violations({ [file]: 'fetch(x);' })).toHaveLength(1);
    },
  );

  it('lets browser code import a package only by client-packages.json', () => {
    const table = [
      { path: 'src/client/ticket.ts', package: 'altcha-lib' },
      { path: 'src/parts/chat/browser', package: '@erp/inbox-widget-client' },
    ];
    expect(CLIENT_PACKAGES).toEqual(expect.arrayContaining(table));
    const uses = (file: string, name: string) =>
      violations({ [file]: `import { x } from '${name}';` }, table).length;
    expect(uses('src/client/ticket.ts', 'altcha-lib')).toBe(0);
    expect(uses('src/client/ticket.ts', 'altcha-lib/browser')).toBe(0);
    expect(uses('src/parts/chat/browser.ts', '@erp/inbox-widget-client')).toBe(0);
    expect(uses('src/parts/chat/browser/a.ts', '@erp/inbox-widget-client')).toBe(0);
    expect(uses('src/client/other.ts', 'altcha-lib')).toBe(1);
    expect(uses('src/client/ticket.ts', 'altcha-lib-other')).toBe(1);
    expect(uses('src/client/ticket.ts', '@erp/inbox-widget-client')).toBe(1);
    expect(uses('src/client/ticket.ts', 'zod')).toBe(1);
    expect(uses(PURE, 'altcha-lib')).toBe(1);
  });
});
