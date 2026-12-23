// Fails when a file that is not on the list below imports the test engine: `@erp/server/experiments`
// (and any subpath) or a relative path that resolves into packages/server/src/experiments/. So no
// page of the app can start to wait for the engine unnoticed (docs/HOWTO.md "Add a check").
// Read with the parser of @swc/core (TypeScript 7 offers no stable one): `import`, `import type`, `export … from`, `import()`, `require()`,
// `import x = require()` and `typeof import()` all count, over any number of lines, in any quotes.
// A listed file outside the engine may import it and may not hand it on with `export … from`.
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
];

const inside = (path, folder) => path === folder || path.startsWith(`${folder}/`);

/** Whether `specifier`, written in the file `rel`, names the engine. */
const isEngine = (rel, specifier) =>
  specifier.startsWith('.')
    ? inside(posix.join(posix.dirname(rel), specifier), ENGINE)
    : inside(specifier, ENGINE_NAME);

// The text a specifier starts with: all of a literal, the fixed start of a template or of a `+`.
function fixedStart(node) {
  switch (node?.type) {
    case 'StringLiteral':
      return node.value;
    case 'TemplateLiteral':
      return node.quasis[0].cooked;
    case 'BinaryExpression':
      return fixedStart(node.left);
    case 'ParenthesisExpression':
      return fixedStart(node.expression);
    default:
      return undefined;
  }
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
function engineImports(rel, text) {
  // The parser counts bytes from a start of its own: a first statement marks where the file begins.
  const code = `0;${text.replace(/^\uFEFF/, '').replace(/^#!/, '//')}`;
  const tree = parseSync(code, { syntax: 'typescript', tsx: /x$|\.[cm]?js$/.test(rel) });
  const bytes = Buffer.from(code);
  const lineAt = (start) =>
    bytes
      .subarray(0, start - tree.span.start)
      .toString()
      .split('\n').length;
  const found = [];
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (node === null || typeof node !== 'object') return;
    const at = typeof node.type === 'string' ? specifierOf(node) : undefined;
    const specifier = fixedStart(at);
    if (specifier !== undefined && isEngine(rel, specifier)) {
      const handsOn = node.type.startsWith('Export');
      found.push({ line: lineAt(at.span.start), specifier, handsOn });
    }
    Object.values(node).forEach(visit);
  };
  visit(tree);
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
  for (const { line, specifier, handsOn } of engineImports(rel, text)) {
    if (!listed) errors.push(`${rel}:${line}: imports the test engine (${specifier})`);
    else if (handsOn)
      errors.push(`${rel}:${line}: hands the test engine on with export … from (${specifier})`);
  }
}
finish('experiments-imports', errors, `${files.length} files; only listed files import the engine`);
