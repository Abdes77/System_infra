// One door for the text of a layer (Q48.804; docs/design/part-48.md D3): `layersOf` of
// `@erp/config/server`, which composes the layers for a company's whole list of pins. Whoever reads
// a template version past it shows placeholders in place of words, lacks the options of a pack and
// has parts of modules that are not there. In the code of packages, apps, tools and e2e (tests left
// out) it fails on
// - a name of the platform functions that give a layer's text (`NAMES`), in whatever way: a call,
//   also over several lines, a name in quotes or taken out of the object, SQL, a comment;
// - one SQL text (a string, a template or strings joined with `+`) that names
//   `platform.template_versions` and `doc`, or takes every column of it.
// `latest_template`, which finds the newest version by its key at provisioning, stays allowed.
// The exceptions are `ALLOWED`, each with its reason.
//
// What a text check cannot see, so a review has to: a name put together (`api['template_' + x]`), a
// list of columns that a constant puts into the SQL, SQL that relies on a search path, a read
// through the Drizzle table of packages/db, and whether a caller of `layersOf` gives it the whole
// list of pins.
import { parseSync } from '@swc/core';
import {
  codeExtensions,
  finish,
  isTestPath,
  lineOf,
  read,
  rootFromArgs,
  sourceFiles,
} from './lib.mjs';

const root = rootFromArgs();
const NAMES = /\b(template_version|layer_versions|latest_layer)\b/g;
const TABLE = /\bplatform"?\s*\.\s*"?template_versions\b/i;
/** The column itself, or all of them: `select *`, `v.*`; `count(*)` names none. */
const DOC = /\bdoc\b|\bselect\s+(?:distinct\s+)?\*|\w"?\.\*/i;
const HINT = 'read layers with layersOf of @erp/config/server';

/** Who may read the raw document, by file (a folder ends with `/`), and why. */
const ALLOWED = new Map([
  ['packages/db/', 'the platform functions and the tables themselves'],
  ['packages/config/src/server/layers.ts', 'the door'],
  ['packages/server-admin/src/config/template-store.ts', 'edits a template as it is written'],
  ['packages/server-admin/src/config/change-sets.ts', 'edits a template as it is written'],
  ['tools/seed/templates.mjs', 'compares the published document with the one in the files'],
  ['tools/perf/rollout-run.ts', 'makes and reads templates of its own'],
]);
const allowed = (rel) =>
  [...ALLOWED.keys()].some((path) => (path.endsWith('/') ? rel.startsWith(path) : rel === path));

const isTest = (rel) =>
  isTestPath(rel) ||
  (/^(tools|e2e)\//.test(rel) && /\/(test|fixtures)\/|\.(test|spec)\.[cm]?[jt]sx?$/.test(rel));

// ---- the texts of a file ----

// The first statement marks where the file starts: swc counts byte positions over all parses.
const MARK = '0;\n';

function parse(rel, text) {
  const source = MARK + text.replace(/^\uFEFF?(#![^\n]*)?/, '');
  const plain = /\.[cm]?jsx?$/.test(rel);
  const tree = parseSync(source, {
    ...(plain
      ? { syntax: 'ecmascript', jsx: true }
      : { syntax: 'typescript', tsx: rel.endsWith('.tsx') }),
    decorators: true,
    target: 'esnext',
  });
  const bytes = Buffer.from(source);
  const base = tree.body[0].span.start;
  // The mark is one line more than the file has; its line 1 keeps a shebang's line.
  const lineAt = (span) =>
    bytes
      .subarray(0, span.start - base)
      .toString()
      .split('\n').length - 1;
  return { tree, lineAt };
}

/** The text of an expression that is written out; what is put into it is a gap. */
function textOf(node) {
  if (node?.type === 'StringLiteral') return node.value;
  if (node?.type === 'TemplateLiteral')
    return node.quasis.map((q) => q.cooked ?? q.raw).join(' ? ');
  if (node?.type === 'ParenthesisExpression') return textOf(node.expression);
  if (node?.type === 'BinaryExpression' && node.operator === '+') {
    return textOf(node.left) + textOf(node.right);
  }
  return ' ? ';
}
const TEXTS = new Set(['StringLiteral', 'TemplateLiteral', 'BinaryExpression']);

/** Every text of the tree with its place; the parts of a joined one are not told again. */
function* textsIn(value) {
  const open = [value];
  while (open.length > 0) {
    const node = open.pop();
    if (node === null || typeof node !== 'object') continue;
    if (TEXTS.has(node.type) && (node.type !== 'BinaryExpression' || node.operator === '+')) {
      yield { text: textOf(node), span: node.span };
    }
    open.push(...Object.values(node).reverse());
  }
}

// ---- the files ----

const errors = [];
const files = sourceFiles(root, {
  folders: ['packages', 'apps', 'tools', 'e2e'],
  extensions: codeExtensions,
  skip: (rel) => rel === 'tools/checks' || isTest(rel) || isTest(`${rel}/`),
}).filter((rel) => !allowed(rel));
for (const rel of files) {
  const text = read(root, rel);
  const lines = new Set();
  const fail = (line, what) => {
    const error = `${rel}:${line}: ${what}; ${HINT}`;
    if (lines.has(error)) return;
    lines.add(error);
    errors.push(error);
  };
  for (const m of text.matchAll(NAMES)) fail(lineOf(text, m.index), `names ${m[1]}`);
  if (!/template_versions/i.test(text)) continue;
  try {
    const { tree, lineAt } = parse(rel, text);
    for (const found of textsIn(tree)) {
      if (TABLE.test(found.text) && DOC.test(found.text)) {
        fail(lineAt(found.span), 'reads the documents of platform.template_versions');
      }
    }
  } catch (error) {
    fail(1, `cannot be parsed (${String(error.message).split('\n')[0].trim()})`);
  }
}
finish('one-layer-door', errors, `${files.length} files read layers through layersOf alone`);
