// Fails when a connection is opened without the product's one JSON encoding: every `postgres(` call
// in apps/**, packages/** and tools/** names `types: JSON_TYPES` (packages/db/src/json-types.ts) in
// its options, or its file stands on the list below with a reason. Without the types the driver
// encodes a text given for a json parameter a second time and a JSON string is stored.
// Read with the parser of @swc/core, so a comment or a text is no call and lines do not matter. The
// driver's name is what the file calls it. Also refused, because a call could hide behind it: the
// driver handed on (`const make = postgres`, `export … from 'postgres'`), another way of loading it
// by its written name (`require`, `createRequire`, a namespace), options that are not written in the
// call, a spread after `types`, and a second copy of the two types (an object with `to: 114` or
// `to: 3802`).
// Not seen, and so left to a reader: a module name put together at run time (`import(name)`),
// `require` or `createRequire` under another name, a json type number that is worked out, a call
// of the two listed files that are the driver itself, an inner variable that takes the name
// JSON_TYPES, a change made to the constant after its import, and folders other than these three.
// Tests are exempt (a `test/` folder; in tools/ also a file `*.test.*`), with their connections.
import { posix } from 'node:path';
import { parseSync } from '@swc/core';
import { codeExtensions, finish, isTestPath, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();
const HOME = 'packages/db/src/json-types.ts';

// The files that may open a connection without the types: how many places of the file this check
// would name, and why they may stay. A further place in a listed file fails.
const PLAIN = 'started with plain node, also where only this folder is';
const ALLOWED = {
  'tools/backup/restore.mjs': [1, `${PLAIN}; the data goes through pg_restore, never a parameter`],
  'tools/backup/run.mjs': [1, `${PLAIN}; reads only, the data goes through pg_dump`],
  'tools/db/global-setup.mjs': [1, 'takes an advisory lock with two numbers and nothing else'],
  'tools/db/rebuild-grown.mjs': [1, 'takes advisory locks with two numbers and nothing else'],
  'tools/kpi/experiments.mjs': [2, 'started with plain node; sends ids and counts, no JSON'],
  'tools/kpi/experiments-statements.mjs': [
    2,
    'is the driver itself, passes the caller’s options on',
  ],
  'tools/perf/lifecycle-postgres.mjs': [1, 'is the driver itself, passes the caller’s options on'],
  'tools/standby/pg-local.mjs': [
    1,
    'simple statements without a parameter on a throw-away cluster',
  ],
};

const exempt = (rel) =>
  isTestPath(rel) ||
  rel.startsWith('tools/checks/fixtures/') ||
  /^tools\/(.*\/)?test\//.test(rel) ||
  /^tools\/.*\.test\.[a-z]+$/.test(rel);

/** The text of a literal, also one in backticks without a part to fill in. */
const literal = (node) =>
  node?.type === 'TemplateLiteral' && node.expressions.length === 0
    ? node.quasis[0].cooked
    : node?.type === 'StringLiteral'
      ? node.value
      : undefined;
const isDriver = (node) => /^postgres(\/|$)/.test(literal(bare(node)) ?? '');
/** The bare expression: without brackets, `await`, casts. */
const bare = (node) =>
  [
    'ParenthesisExpression',
    'AwaitExpression',
    'TsAsExpression',
    'TsNonNullExpression',
    'TsSatisfiesExpression',
    'TsConstAssertion',
  ].includes(node?.type)
    ? bare(node.expression ?? node.argument)
    : node;
const keyOf = (node) =>
  node?.type === 'Identifier' || node?.type === 'StringLiteral' ? node.value : undefined;
/** Whether `node` is `createRequire(…)`, under that name or as a member. */
const makesRequire = (node) => {
  const call = bare(node);
  if (call?.type !== 'CallExpression') return false;
  const callee = bare(call.callee);
  return keyOf(callee.type === 'MemberExpression' ? callee.property : callee) === 'createRequire';
};
/** Whether `node` is `import('postgres')`, awaited or not. */
const loadsDriver = (node) => {
  const call = bare(node);
  return (
    call?.type === 'CallExpression' &&
    call.callee.type === 'Import' &&
    isDriver(call.arguments[0]?.expression)
  );
};

/** The places of one file: `{ line, what }`. */
function placesOf(rel, text) {
  // The parser counts bytes from a start of its own: a first statement marks where the file begins.
  const code = `0;${text.replace(/^\uFEFF/, '').replace(/^#!/, '//')}`;
  const tree = parseSync(code, { syntax: 'typescript', tsx: /x$|\.[cm]?js$/.test(rel) });
  const bytes = Buffer.from(code);
  const found = [];
  const add = (node, what) =>
    found.push({
      line: bytes
        .subarray(0, node.span.start - tree.span.start)
        .toString()
        .split('\n').length,
      what,
    });

  const names = new Set(); // what this file calls the driver
  const types = new Set(); // what this file calls JSON_TYPES
  const known = new Set(); // the nodes that gave a name
  const requires = new Set(['require']); // what this file calls `require`
  const each = (node, visit) => {
    if (Array.isArray(node)) {
      for (const n of node) each(n, visit);
    } else if (node !== null && typeof node === 'object') {
      if (typeof node.type === 'string' && visit(node) === false) return;
      for (const n of Object.values(node)) each(n, visit);
    }
  };

  each(tree, (node) => {
    if (node.type === 'ImportDeclaration') {
      if (isDriver(node.source) && !node.typeOnly) {
        for (const s of node.specifiers) {
          const isDefault = s.type === 'ImportDefaultSpecifier' || keyOf(s.imported) === 'default';
          if (isDefault) names.add(s.local.value);
          else if (!s.isTypeOnly) add(s, 'loads the driver in a way this check cannot follow');
        }
      }
      const from = node.source.value;
      if (from.startsWith('.') && posix.join(posix.dirname(rel), from) === HOME) {
        for (const s of node.specifiers) {
          if (keyOf(s.imported ?? s.local) === 'JSON_TYPES') types.add(s.local.value);
        }
      }
      return false;
    }
    if (node.type === 'VariableDeclarator' && makesRequire(node.init) && keyOf(node.id)) {
      requires.add(keyOf(node.id));
    }
    if (node.type === 'VariableDeclarator' && loadsDriver(node.init)) {
      const props = node.id.type === 'ObjectPattern' ? node.id.properties : [];
      const [p] = props;
      if (props.length === 1 && keyOf(p.key) === 'default' && p.value?.type === 'Identifier') {
        names.add(p.value.value);
        known.add(bare(node.init));
      }
    }
  });

  const hasTypes = (call) => {
    const last = bare(call.arguments.at(-1)?.expression);
    if (last?.type !== 'ObjectExpression') return false;
    const at = last.properties.findLastIndex((p) => keyOf(p.key) === 'types');
    const value = bare(last.properties[at]?.value);
    return (
      value?.type === 'Identifier' &&
      types.has(value.value) &&
      !last.properties
        .slice(at)
        .some((p) => p.type === 'SpreadElement' || p.key?.type === 'Computed')
    );
  };

  const visit = (node) => {
    switch (node.type) {
      case 'ImportDeclaration':
      case 'TsTypeQuery':
      case 'TsQualifiedName':
      case 'TsImportType':
        return false;
      case 'ExportAllDeclaration':
      case 'ExportNamedDeclaration':
        if (isDriver(node.source) && !node.typeOnly) add(node, 'hands the driver on');
        return undefined;
      case 'VariableDeclarator':
        // The name a declaration gives is no use of it.
        each(node.init, visit);
        return false;
      case 'CallExpression': {
        const callee = bare(node.callee);
        if (callee.type === 'Identifier' && names.has(callee.value)) {
          if (!hasTypes(node)) add(node, 'opens a connection without `types: JSON_TYPES`');
          each(node.arguments, visit);
          return false;
        }
        const loads =
          callee.type === 'Import' ||
          requires.has(keyOf(callee)) ||
          makesRequire(callee) ||
          (callee.type === 'MemberExpression' && keyOf(callee.property) === 'resolve');
        if (loads && isDriver(node.arguments[0]?.expression) && !known.has(node)) {
          add(node, 'loads the driver in a way this check cannot follow');
        }
        return undefined;
      }
      case 'MemberExpression':
        each(node.object, visit);
        if (node.property.type === 'Computed') each(node.property, visit);
        return false;
      case 'KeyValueProperty':
        if (
          keyOf(node.key) === 'to' &&
          node.value.type === 'NumericLiteral' &&
          [114, 3802].includes(node.value.value) &&
          rel !== HOME
        ) {
          add(node.value, `sets a json type of its own (use JSON_TYPES of ${HOME})`);
        }
        each(node.value, visit);
        return false;
      case 'Identifier':
        if (names.has(node.value)) add(node, 'hands the driver on');
        return undefined;
      default:
        return undefined;
    }
  };
  each(tree, visit);
  return found;
}

const errors = [];
const files = sourceFiles(root, {
  extensions: codeExtensions,
  folders: ['apps', 'packages', 'tools'],
  skip: exempt,
});
let calls = 0;
for (const rel of files) {
  const text = read(root, rel);
  // Parse only a file that can load the driver or copy the types.
  if (!/['"`]postgres['"`/]|\bto\s*:\s*(114|3802)\b/.test(text)) continue;
  calls++;
  const places = placesOf(rel, text);
  const [allowed, reason] = ALLOWED[rel] ?? [0];
  if (places.length > allowed) {
    const listed = allowed ? ` (${allowed} listed: ${reason})` : '';
    for (const { line, what } of places) errors.push(`${rel}:${line}: ${what}${listed}`);
  } else if (places.length < allowed) {
    errors.push(
      `${rel}: ${places.length} places without the types, ${allowed} listed: shorten the list`,
    );
  }
}
finish(
  'json-types',
  errors,
  `${calls} files of ${files.length} read; every connection encodes JSON alike`,
);
