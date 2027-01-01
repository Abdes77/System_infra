// Fails on literal text in screens: JSX text and string literals in the attributes title,
// placeholder, aria-label, alt and label, in apps/**/src and
// packages/{ui,blocks,runtime,builder,site}/src (tests excluded). Built-in text comes from the
// catalog (ARCHITECTURE sections 2 and 14).
// The chat on other people's websites has no JSX: in packages/inbox-widget-chat/src/**/*.ts a string
// literal with letters is refused where text enters the page: given to `textContent`, `placeholder`,
// `title` or `ariaLabel` (assigned, or as a member of an object), to `setAttribute` with one of these
// or any `aria-` name, or to `new Text(...)`. A value of an `aria-` attribute that is no text (an id,
// true or false) is written without a literal: `panel.id`, `String(open)`.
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

const isChat = (rel) => /^packages\/inbox-widget-chat\/src\/.+\.ts$/.test(rel);

const isEmail = (rel) => /^packages\/server\/src\/emails\/[^/]+\.tsx$/.test(rel);

const require = createRequire(import.meta.url);
const { parseSync } = require('@swc/core');

function parse(rel, text, tsx) {
  try {
    return parseSync(text, { syntax: 'typescript', tsx });
  } catch (e) {
    errors.push(`${rel}: cannot be parsed (${String(e.message ?? e).split('\n')[0]})`);
    return undefined;
  }
}

/** Reports findings of one file, in the order of its text, with the line each stands on. */
function reporter(rel, text) {
  let from = 0;
  return (what, value) => {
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
}

// Walks the syntax tree (swc) for JSX text and string literals in the named attributes.
function scan(rel, text) {
  const ast = parse(rel, text, true);
  if (!ast) return;
  const report = reporter(rel, text);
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

const textMembers = new Set(['textContent', 'placeholder', 'title', 'ariaLabel']);
const isTextAttribute = (name) => /^(aria-.*|placeholder|title)$/i.test(name);

/** The texts written in an expression itself: also in a branch, a sum, a template or a cast. */
function literalsOf(node) {
  switch (node?.type) {
    case 'StringLiteral':
      return [node.value];
    case 'TemplateLiteral':
      return [
        ...node.quasis.map((q) => q.cooked ?? q.raw),
        ...node.expressions.flatMap(literalsOf),
      ];
    case 'ConditionalExpression':
      return [...literalsOf(node.consequent), ...literalsOf(node.alternate)];
    case 'BinaryExpression':
      return [...literalsOf(node.left), ...literalsOf(node.right)];
    case 'AssignmentExpression':
      return literalsOf(node.right);
    case 'SequenceExpression':
      return literalsOf(node.expressions.at(-1));
    case 'ParenthesisExpression':
    case 'TsAsExpression':
    case 'TsConstAssertion':
    case 'TsNonNullExpression':
    case 'TsSatisfiesExpression':
    case 'TsTypeAssertion':
      return literalsOf(node.expression);
    default:
      return [];
  }
}

/** The name of a member as it is written: `a.name`, `a['name']`, `{ name: … }`, `{ 'name': … }`. */
function nameOf(node) {
  if (node?.type === 'Identifier') return node.value;
  if (node?.type === 'StringLiteral') return node.value;
  if (node?.type === 'Computed') {
    return node.expression.type === 'StringLiteral' ? node.expression.value : undefined;
  }
  return undefined;
}

/** `a?.b` and `a!.b` are `a.b` here. */
function memberOf(node) {
  if (node?.type === 'MemberExpression') return nameOf(node.property);
  if (node?.type === 'OptionalChainingExpression') return memberOf(node.base);
  if (node?.type === 'ParenthesisExpression' || node?.type === 'TsNonNullExpression') {
    return memberOf(node.expression);
  }
  return undefined;
}

// Walks the syntax tree of a file of the chat for literals at the places where text enters a page.
function scanChat(rel, text) {
  const ast = parse(rel, text, false);
  if (!ast) return;
  const report = reporter(rel, text);
  const check = (what, value) => {
    for (const literal of literalsOf(value)) if (letters.test(literal)) report(what, literal);
  };
  const call = (callee, args) => {
    if (memberOf(callee) !== 'setAttribute') return;
    for (const name of literalsOf(args[0]?.expression)) {
      if (isTextAttribute(name)) check(`setAttribute ${name}`, args[1]?.expression);
    }
  };
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (node.type === 'AssignmentExpression' && textMembers.has(memberOf(node.left))) {
      check(`${memberOf(node.left)} =`, node.right);
    } else if (node.type === 'KeyValueProperty' && textMembers.has(nameOf(node.key))) {
      check(`${nameOf(node.key)}:`, node.value);
    } else if (node.type === 'CallExpression') {
      call(node.callee, node.arguments);
    } else if (
      node.type === 'NewExpression' &&
      (nameOf(node.callee) === 'Text' || memberOf(node.callee) === 'Text')
    ) {
      check('new Text', node.arguments?.[0]?.expression);
    }
    for (const k of Object.keys(node)) if (k !== 'span') walk(node[k]);
  };
  walk(ast.body);
}

const files = sourceFiles(root, { extensions: ['.tsx', '.jsx', '.ts'] });
let scanned = 0;
for (const rel of files) {
  if (isChat(rel)) {
    scanned++;
    scanChat(rel, read(root, rel));
    continue;
  }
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
