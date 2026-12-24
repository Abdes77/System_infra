// Fails on literal text in screens: JSX text and string literals in the attributes title,
// placeholder, aria-label, alt and label, in apps/**/src and
// packages/{ui,blocks,runtime,builder,site}/src (tests excluded). Built-in text comes from the
// catalog (ARCHITECTURE sections 2 and 14).
// The same check scans the email templates under packages/server/src/emails/ for literal text and
// compares the keys they use with locales/en.json (a missing key, or an unused one, fails).
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { finish, lineOf, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();
const errors = [];
const letters = /\p{L}/u;
const attrs = ['title', 'placeholder', 'aria-label', 'alt', 'label'];

const inScope = (rel) =>
  /\.(tsx|jsx)$/.test(rel) &&
  !/(^|\/)(test|tests|__tests__|node_modules)\//.test(rel) &&
  !/\.(test|spec)\.[tj]sx?$/.test(rel) &&
  (/^apps\/[^/]+\/src\//.test(rel) ||
    /^packages\/(ui|blocks|runtime|builder|site)\/src\//.test(rel));

const isEmail = (rel) => /^packages\/server\/src\/emails\/[^/]+\.tsx$/.test(rel);

const require = createRequire(import.meta.url);
const { parseSync } = require('@swc/core');

// Walks the syntax tree (swc) for JSX text and string literals in the named attributes.
function scan(rel, text) {
  let ast;
  try {
    ast = parseSync(text, { syntax: 'typescript', tsx: true });
  } catch (e) {
    errors.push(`${rel}: cannot be parsed (${String(e.message ?? e).split('\n')[0]})`);
    return;
  }
  let from = 0;
  const report = (what, value) => {
    const needle = value.trim().split('\n')[0].trim();
    let found = text.indexOf(needle, from);
    // Skip a hit inside an identifier (for example "Close" in "DialogClose").
    while (
      found >= 0 &&
      /[\w$]/.test(text[found - 1] ?? '') &&
      /[\w$]/.test(text[found + needle.length] ?? '')
    )
      found = text.indexOf(needle, found + 1);
    const at = found < 0 ? 0 : found;
    if (found >= 0) from = found;
    errors.push(`${rel}:${lineOf(text, at)}: literal ${what} "${value.trim().slice(0, 40)}"`);
  };
  const stringOf = (n) => {
    if (!n) return undefined;
    if (n.type === 'StringLiteral') return n.value;
    if (n.type === 'JSXExpressionContainer') return stringOf(n.expression);
    if (n.type === 'TemplateLiteral' && n.expressions.length === 0)
      return n.quasis.map((q) => q.cooked ?? q.raw).join('');
    return undefined;
  };
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (node.type === 'JSXText' && letters.test(node.value)) report('text', node.value);
    if (
      node.type === 'JSXAttribute' &&
      node.name?.type === 'Identifier' &&
      attrs.includes(node.name.value)
    ) {
      const v = stringOf(node.value);
      if (v !== undefined && letters.test(v)) report(`${node.name.value}=`, v);
    } else if (node.type === 'JSXAttribute' && node.name?.type === 'JSXNamespacedName') {
      // not a text attribute
    }
    for (const k of Object.keys(node)) if (k !== 'span') walk(node[k]);
  };
  walk(ast.body);
}

const files = sourceFiles(root, { extensions: ['.tsx', '.jsx'] });
let scanned = 0;
for (const rel of files) {
  if (!inScope(rel) && !isEmail(rel)) continue;
  scanned++;
  scan(rel, read(root, rel));
}

// Email keys.
const emailDir = 'packages/server/src/emails';
const catalogPath = join(root, emailDir, 'locales', 'en.json');
if (existsSync(join(root, emailDir))) {
  const used = new Set();
  for (const rel of files.filter(isEmail)) {
    const text = read(root, rel);
    for (const m of text.matchAll(/emailText\(\s*[`'"]([\w.]+)[`'"]/g)) used.add(m[1]);
    // t('key') helpers prefixed by a template literal: emailText(`prefix.${key}`
    const prefixes = [...text.matchAll(/emailText\(\s*`([\w.]+)\.\$\{/g)].map((m) => m[1]);
    for (const p of prefixes) {
      for (const k of text.matchAll(/\bt\(\s*['"](\w+)['"]\s*\)/g)) used.add(`${p}.${k[1]}`);
    }
    for (const m of text.matchAll(/(?:Subject|subject)[^\n]*emailText\(\s*['"]([\w.]+)['"]/g))
      used.add(m[1]);
  }
  if (!existsSync(catalogPath)) errors.push(`${emailDir}/locales/en.json: missing`);
  else {
    const keys = new Set();
    const walk = (node, prefix) => {
      for (const [k, v] of Object.entries(node)) {
        if (typeof v === 'string') keys.add(`${prefix}${k}`);
        else walk(v, `${prefix}${k}.`);
      }
    };
    walk(JSON.parse(readFileSync(catalogPath, 'utf8')), '');
    for (const k of used)
      if (!keys.has(k)) errors.push(`${emailDir}: key "${k}" is missing from locales/en.json`);
    for (const k of keys)
      if (!used.has(k)) errors.push(`${emailDir}/locales/en.json: key "${k}" is unused`);
  }
}
finish('literal-text', errors, `${scanned} files`);
