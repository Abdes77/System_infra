// Fails when a file that is not on the list below imports the test engine: `@erp/server/experiments`
// (and any subpath) or a relative path that resolves into packages/server/src/experiments/. So no
// page of the app can start to wait for the engine unnoticed (docs/HOWTO.md "Add a check").
// Read with the parser of @swc/core (TypeScript 7 offers no stable one): `import`, `import type`,
// `export … from`, `import()`, `require()`, `import x = require()` and `typeof import()` all count,
// over any number of lines, in any quotes, also with a cast, a `+` or a constant of the same file.
// A listed file outside the engine may import it and may not hand it on: neither with
// `export … from` nor by exporting a name it imported.
// Tests (a `test/` or `e2e/` folder of a package or app) and tools/** are exempt.
import { posix } from 'node:path';
import { parseSync } from '@swc/core';
import { codeExtensions, finish, isTestPath, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();
const ENGINE = 'packages/server/src/experiments';
const ENGINE_NAME = '@erp/server/experiments';

// Who may import the engine: a pattern and the reason. Track TAB5 adds the files of signup and
// billing; **a procedure of a page is never added**.
const ALLOWED = [
  [/^packages\/server\/src\/experiments\//, 'the engine itself'],
  [/^packages\/server\/src\/jobs\/index\.ts$/, 'registers the hourly job of a tenant’s tests'],
  [/^packages\/server-admin\/src\/experiments\//, 'the home of the platform’s own tests'],
  [/^packages\/server-admin\/src\/procedures\/experiments\.ts$/, 'the staff procedures of tests'],
  [
    /^packages\/server-admin\/src\/procedures\/experiments-texts\.ts$/,
    'the staff procedures of the mail texts that can be tested',
  ],
];

const inside = (path, folder) => path === folder || path.startsWith(`${folder}/`);

/** Whether `specifier`, written in the file `rel`, names the engine. */
const isEngine = (rel, specifier) =>
  specifier.startsWith('.')
    ? inside(posix.join(posix.dirname(rel), specifier), ENGINE)
    : inside(specifier, ENGINE_NAME);

// The text an expression surely starts with, and whether that is all of it. `constants` holds the
// `const` names of the file with their values.
function textOf(node, constants) {
  switch (node?.type) {
    case 'StringLiteral':
      return { text: node.value, whole: true };
    case 'TemplateLiteral':
      return joined(
        node.quasis.flatMap((quasi, i) => [
          { type: 'StringLiteral', value: quasi.cooked },
          ...node.expressions.slice(i, i + 1),
        ]),
        constants,
      );
    case 'BinaryExpression':
      return node.operator === '+' ? joined([node.left, node.right], constants) : unknown;
    case 'ParenthesisExpression':
    case 'TsAsExpression':
    case 'TsConstAssertion':
    case 'TsNonNullExpression':
    case 'TsSatisfiesExpression':
    case 'TsTypeAssertion':
      return textOf(node.expression, constants);
    case 'Identifier': {
      // Without the name itself, so that a constant that names itself ends.
      const others = new Map(constants);
      others.delete(node.value);
      return textOf(constants.get(node.value), others);
    }
    default:
      return unknown;
  }
}
const unknown = { text: '', whole: false };

function joined(parts, constants) {
  let text = '';
  for (const part of parts) {
    const next = textOf(part, constants);
    text += next.text;
    if (!next.whole) return { text, whole: false };
  }
  return { text, whole: true };
}

// The specifier expression of a node that loads a module, or undefined.
function specifierOf(node) {
  switch (node.type) {
    case 'ImportDeclaration':
    case 'ExportNamedDeclaration':
    case 'ExportAllDeclaration':
      return node.source;
    case 'TsExternalModuleReference':
      return node.expression;
    case 'TsImportType':
      return node.argument;
    case 'CallExpression': {
      const { callee } = node;
      const loads =
        callee.type === 'Import' || (callee.type === 'Identifier' && callee.value === 'require');
      return loads ? node.arguments[0]?.expression : undefined;
    }
    default:
      return undefined;
  }
}

/** Every module specifier of one file that names the engine: `{ line, specifier, handsOn }`. */
function engineImports(rel, text, listed) {
  // The parser counts bytes from a start of its own: a first statement marks where the file begins.
  const code = `0;${text.replace(/^\uFEFF/, '').replace(/^#!/, '//')}`;
  const tree = parseSync(code, { syntax: 'typescript', tsx: /x$|\.[cm]?js$/.test(rel) });
  const bytes = Buffer.from(code);
  const lineAt = (start) =>
    bytes
      .subarray(0, start - tree.span.start)
      .toString()
      .split('\n').length;
  const nodes = [];
  const collect = (node) => {
    if (Array.isArray(node)) return node.forEach(collect);
    if (node === null || typeof node !== 'object') return;
    if (typeof node.type === 'string') nodes.push(node);
    Object.values(node).forEach(collect);
  };
  collect(tree);

  const constants = new Map();
  for (const node of nodes) {
    if (node.type !== 'VariableDeclaration' || node.kind !== 'const') continue;
    for (const { id, init } of node.declarations) {
      if (id.type === 'Identifier') constants.set(id.value, init);
    }
  }
  const found = [];
  const imported = new Map(); // a local name of the engine → the specifier it came from
  for (const node of nodes) {
    const at = specifierOf(node);
    const specifier = textOf(at, constants).text;
    if (!isEngine(rel, specifier)) continue;
    found.push({
      line: lineAt(at.span.start),
      specifier,
      handsOn: node.type.startsWith('Export'),
    });
    if (node.type === 'ImportDeclaration') {
      for (const { local } of node.specifiers) imported.set(local.value, specifier);
    }
  }
  if (!listed) return found; // its import is reported already
  // `import { a } from <engine>; export { a };`
  for (const node of nodes) {
    const names =
      node.type === 'ExportNamedDeclaration' && !node.source
        ? node.specifiers.map(({ orig }) => orig)
        : node.type === 'ExportDefaultExpression'
          ? [node.expression]
          : [];
    for (const { type, value, span } of names) {
      if (type !== 'Identifier' || !imported.has(value)) continue;
      found.push({ line: lineAt(span.start), specifier: imported.get(value), handsOn: true });
    }
  }
  return found;
}

const errors = [];
const files = sourceFiles(root, { extensions: codeExtensions, skip: isTestPath });
for (const rel of files) {
  if (rel.startsWith(`${ENGINE}/`)) continue;
  const text = read(root, rel);
  // Parse only a file that can name the engine: by the word, or by an escape that hides it.
  if (!/experiments|\\[ux]/.test(text)) continue;
  const listed = ALLOWED.some(([pattern]) => pattern.test(rel));
  for (const { line, specifier, handsOn } of engineImports(rel, text, listed)) {
    if (!listed) errors.push(`${rel}:${line}: imports the test engine (${specifier})`);
    else if (handsOn) errors.push(`${rel}:${line}: hands the test engine on (${specifier})`);
  }
}
finish('experiments-imports', errors, `${files.length} files; only listed files import the engine`);
