// Fails when a screen is drawn by code and nobody said why (docs/REQUIREMENTS.md section 4.2,
// docs/design/part-60.md 4.10). What counts, in four kinds:
// - route: an address of apps/client or apps/admin (every `createRoute` with a `path`, and every
//   file of the folder given to `screenRoutes(import.meta.glob(...))`) whose component draws
//   anything but `PageView` or `StandardPage` beside `NotFound` and `ModuleView`. An address
//   that only redirects, or only holds the addresses under it, is not counted.
// - block: a type of `standard.ts` or packages/blocks-staff without settings, or named after a
//   module ("inboxLeads", "invoicing.lines").
// - panel: a `registerRecordPanel` whose `Component` is not `blockPanel(...)`.
// - table: a tenant table for settings, by the end of its name; not `module_settings`.
// Each needs one line in tools/checks/blocks-first-allow.json that says why it stays or which track
// converts it. An address or a panel the check cannot read is an error of its own, never silence.
// `findingsOf` reads the tree, `judge` holds what was found against the file.
// The number to convert only falls: `onlyDown` holds the file against `main`'s. A new line with a
// "track" passes only as the exception of rule R-B (design section 11): "track": "TBLK12" with
// "added": "<track id>", until TBLK12 is finished.
//   node tools/checks/blocks-first.mjs [root] [--count [--blocks]]
// `--count` prints the figures and `--blocks` the pages of each general block; neither judges.
// Not seen, and so left to a reader: a page without a path that draws something around the pages
// under it (the shell does), a view that a component picks by the address it reads itself, a
// component handed to `PageView` as a value, a component written into the options of a finished
// route, a block type registered outside `standard.ts` and packages/blocks-staff, and a file of the
// apps named like a test.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseSync } from '@swc/core';
import { codeExtensions, finish, isTestPath, read, repoRoot, sourceFiles } from './lib.mjs';
import { mainVersionOf, newestMainVersionOf } from './main-version.mjs';

const ALLOW = 'tools/checks/blocks-first-allow.json';
const RULE = 'docs/REQUIREMENTS.md section 4.2';
const KINDS = ['block', 'panel', 'route', 'table'];
// The order in which the figures are printed.
const SHOWN = ['route', 'block', 'panel', 'table'];
// The track that converts what rule R-B let others build as planned (design 4.10).
const LAST_TRACK = 'TBLK12';
const APPS = ['client', 'admin'];
const CATALOGUE = 'packages/server/src/ai/block-catalogue.json';
const TABLES = 'packages/db/src/tenant-tables.ts';
const STANDARD = 'packages/blocks/src/standard.ts';

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ---------- reading TypeScript: names, scopes, imports ----------

/** What a source file means by its names. Follows an import into a file of the same tree. */
function sourceReader(root, errors) {
  const files = new Map();

  /** The names a pattern gives. */
  const namesIn = (pat) => {
    if (!pat) return [];
    if (pat.type === 'Identifier') return [pat.value];
    if (pat.type === 'ObjectPattern')
      return pat.properties.flatMap((p) => namesIn(p.argument ?? p.value ?? p.key));
    if (pat.type === 'ArrayPattern') return pat.elements.flatMap(namesIn);
    return namesIn(pat.left ?? pat.argument ?? pat.pat);
  };

  /** The names a list of statements declares. */
  function declared(statements) {
    const names = new Map();
    for (const s of statements) {
      const d = s.declaration ?? s.decl ?? s;
      if (d.type === 'VariableDeclaration') {
        for (const { id, init } of d.declarations) {
          const plain = id.type === 'Identifier' && d.kind === 'const' && init;
          for (const n of namesIn(id))
            names.set(n, { kind: plain ? 'const' : 'other', node: init });
        }
      } else if (d.type === 'FunctionDeclaration' || d.type === 'FunctionExpression') {
        if (d.identifier) names.set(d.identifier.value, { kind: 'function', node: d });
      } else if (d.type === 'ClassDeclaration') {
        names.set(d.identifier.value, { kind: 'other', node: d });
      } else if (d.type === 'ImportDeclaration') {
        for (const i of d.specifiers) {
          let name = (i.imported ?? i.local).value;
          if (i.type === 'ImportDefaultSpecifier') name = 'default';
          if (i.type === 'ImportNamespaceSpecifier') name = '*';
          names.set(i.local.value, { kind: 'import', from: d.source.value, name });
        }
      }
    }
    return names;
  }

  /** The file `rel`, read once: `{ rel, tree, line, scope }`, or null. */
  function load(rel) {
    if (files.has(rel)) return files.get(rel);
    let file = null;
    // The parser counts bytes from a start of its own: a first statement marks the beginning.
    const code = `0;${read(root, rel)
      .replace(/^\uFEFF/, '')
      .replace(/^#!/, '//')}`;
    try {
      const tree = parseSync(code, { syntax: 'typescript', tsx: /x$|\.[cm]?js$/.test(rel) });
      const bytes = Buffer.from(code);
      const line = (node) =>
        bytes
          .subarray(0, node.span.start - tree.span.start)
          .toString()
          .split('\n').length;
      file = { rel, tree, line };
      file.scope = { names: declared(tree.body), up: null, file };
    } catch (e) {
      errors.push(`${rel}: cannot be parsed (${String(e.message ?? e).split('\n')[0]})`);
    }
    files.set(rel, file);
    return file;
  }

  /** The path in this tree a relative import means, without its ending. */
  const target = (scope, from) =>
    from.startsWith('.')
      ? posix.join(posix.dirname(scope.file.rel), from).replace(/\.[cm]?[jt]sx?$/, '')
      : null;

  function fileOf(scope, from) {
    const base = target(scope, from);
    if (base === null) return null;
    for (const end of [...codeExtensions, '/index.ts', '/index.tsx'])
      if (existsSync(join(root, base + end))) return load(base + end);
    return null;
  }

  /** What `name` is inside `scope`: its declaration and the scope that holds it. */
  function lookup(name, scope) {
    for (let s = scope; s; s = s.up)
      if (s.names.has(name)) return { ...s.names.get(name), scope: s };
    return null;
  }

  /** What a file exports as `name`. */
  function exported(file, name, seen) {
    if (seen.has(`${file.rel} ${name}`)) return null;
    seen.add(`${file.rel} ${name}`);
    for (const s of file.tree.body) {
      if (s.type === 'ExportDeclaration' && declared([s]).has(name))
        return lookup(name, file.scope);
      if (name === 'default' && s.type === 'ExportDefaultDeclaration')
        return { kind: 'function', node: s.decl, scope: file.scope };
      if (name === 'default' && s.type === 'ExportDefaultExpression')
        return { kind: 'const', node: s.expression, scope: file.scope };
      if (s.type !== 'ExportNamedDeclaration') continue;
      for (const e of s.specifiers) {
        if (e.type !== 'ExportSpecifier' || (e.exported ?? e.orig).value !== name) continue;
        if (!s.source) return follow(lookup(e.orig.value, file.scope), seen);
        const again = { kind: 'import', from: s.source.value, name: e.orig.value };
        return follow({ ...again, scope: file.scope }, seen);
      }
    }
    for (const s of file.tree.body) {
      const next = s.type === 'ExportAllDeclaration' && fileOf(file.scope, s.source.value);
      const found = next && exported(next, name, seen);
      if (found) return found;
    }
    return null;
  }

  /** Follows an import through the files of this tree to the declaration, or to a package. */
  function follow(found, seen = new Set()) {
    if (found?.kind !== 'import') return found;
    const file = fileOf(found.scope, found.from);
    return (file && exported(file, found.name, seen)) || found;
  }

  return { namesIn, declared, load, target, lookup, exported, follow };
}

/** The bare expression: without brackets, casts, `await`, `?.`. */
const bare = (node) =>
  [
    'ParenthesisExpression',
    'AwaitExpression',
    'TsAsExpression',
    'TsNonNullExpression',
    'TsSatisfiesExpression',
    'TsConstAssertion',
    'OptionalChainingExpression',
  ].includes(node?.type)
    ? bare(node.expression ?? node.argument ?? node.base)
    : node;

const isFunction = (node) =>
  [
    'FunctionDeclaration',
    'FunctionExpression',
    'ArrowFunctionExpression',
    'MethodProperty',
  ].includes(node?.type);
const typeParts = new Set(['typeAnnotation', 'typeArguments', 'typeParameters', 'returnType']);

/** Calls `visit(node, scope)` for a node and all under it; `false` leaves out what is under it. */
function walk(src, node, scope, visit) {
  if (Array.isArray(node)) {
    for (const n of node) walk(src, n, scope, visit);
    return;
  }
  if (node === null || typeof node !== 'object') return;
  if (typeof node.type === 'string' && visit(node, scope) === false) return;
  const inner = innerScope(src, node, scope);
  for (const [k, v] of Object.entries(node)) {
    // The written name of a member is no use of a name; one in brackets is an expression.
    const written =
      k === 'key' || k === 'property' || (k === 'name' && node.type === 'JSXAttribute');
    if (typeParts.has(k) || (written && v?.type !== 'Computed')) continue;
    walk(src, v, inner, visit);
  }
}

/** The scope inside a node: of a function, a block or a loop; else the one it stands in. */
function innerScope(src, node, scope) {
  const names = new Map();
  const statements = node.stmts ?? node.consequent;
  if (Array.isArray(node.params) && 'body' in node) {
    if (node.type === 'FunctionExpression' && node.identifier)
      names.set(node.identifier.value, { kind: 'function', node });
    for (const [index, p] of node.params.entries()) {
      const pat = p.pat ?? p;
      const param = pat.type === 'Identifier' ? { fn: node, index } : undefined;
      for (const n of src.namesIn(pat)) names.set(n, { kind: 'other', param });
    }
  } else if (Array.isArray(statements)) {
    for (const [n, d] of src.declared(statements)) names.set(n, d);
  } else {
    const loop = node.left ?? node.init;
    const own = loop?.type === 'VariableDeclaration' ? loop.declarations.map((d) => d.id) : [];
    if (node.type === 'CatchClause') own.push(node.param);
    for (const n of own.flatMap(src.namesIn)) names.set(n, { kind: 'other' });
  }
  return names.size > 0 ? { names, up: scope, file: scope.file } : scope;
}

/** The text an expression always gives: a literal, constants of this tree, joined texts. */
function textOf(src, node, scope, depth = 0) {
  const e = bare(node);
  if (!e || depth > 20) return undefined;
  if (e.type === 'StringLiteral') return e.value;
  if (e.type === 'TemplateLiteral') {
    const parts = e.expressions.map((x) => textOf(src, x, scope, depth + 1));
    if (parts.includes(undefined)) return undefined;
    return e.quasis.map((q, i) => (q.cooked ?? q.raw) + (parts[i] ?? '')).join('');
  }
  if (e.type === 'BinaryExpression' && e.operator === '+') {
    const [a, b] = [e.left, e.right].map((x) => textOf(src, x, scope, depth + 1));
    return a === undefined || b === undefined ? undefined : a + b;
  }
  if (e.type === 'Identifier') {
    const d = src.follow(src.lookup(e.value, scope));
    if (d?.kind === 'const') return textOf(src, d.node, d.scope, depth + 1);
  }
  return undefined;
}

/** The name of the member a `MemberExpression` takes, also of one in brackets. */
const memberOf = (src, { property: p }, scope) =>
  p.type === 'Computed' ? textOf(src, p.expression, scope) : p.value;

/** The members of an object: `Map(key → { value, scope })`; null when one cannot be read. */
function membersOf(src, node, scope, depth = 0) {
  const e = bare(node);
  if (e?.type === 'Identifier' && depth < 20) {
    const d = src.follow(src.lookup(e.value, scope));
    return d?.kind === 'const' ? membersOf(src, d.node, d.scope, depth + 1) : null;
  }
  if (e?.type !== 'ObjectExpression') return null;
  const out = new Map();
  for (const p of e.properties) {
    if (p.type === 'SpreadElement') {
      const more = membersOf(src, p.arguments, scope, depth + 1);
      if (more === null) return null;
      for (const [k, v] of more) out.set(k, v);
    } else if (p.type === 'Identifier') out.set(p.value, { value: p, scope });
    else {
      const key =
        p.key.type === 'Computed' ? textOf(src, p.key.expression, scope) : String(p.key.value);
      if (key === undefined) return null;
      out.set(key, { value: p.type === 'KeyValueProperty' ? p.value : p, scope });
    }
  }
  return out;
}

/**
 * Every call of the function `name` in a file, whatever an import calls it there: `[{ node, scope }]`.
 * A use that is no call (handed on, renamed, taken out of an object) could hide one: `bad(node, why)`.
 */
function callsOf(src, file, name, bad) {
  const calls = [];
  const known = new Set();
  const isIt = (node, scope) => {
    if (node?.type === 'MemberExpression') return memberOf(src, node, scope) === name;
    if (node?.type !== 'Identifier') return false;
    const d = src.lookup(node.value, scope);
    if (d?.kind === 'import') return d.name === name;
    return d?.kind === 'function' && node.value === name && d.scope === file.scope;
  };
  walk(src, file.tree.body, file.scope, (node, scope) => {
    if (node.type === 'ImportDeclaration' || /^Ts(TypeQuery|InterfaceD|TypeAliasD)/.test(node.type))
      return false;
    if (node.type === 'ExportNamedDeclaration') {
      for (const e of node.typeOnly ? [] : node.specifiers) {
        const own = node.source ? e.orig?.value === name : e.orig && isIt(e.orig, scope);
        if (own && (e.exported ?? e.orig).value !== name) bad(e, 'exported under another name');
      }
      return false;
    }
    if (node.type === 'FunctionDeclaration' && node.identifier) known.add(node.identifier);
    if (node.type === 'CallExpression' && isIt(bare(node.callee), scope)) {
      known.add(bare(node.callee));
      calls.push({ node, scope });
    } else if (node.type === 'ObjectPattern') {
      if (node.properties.some((p) => p.key?.value === name)) bad(node, 'taken out of an object');
    } else if (isIt(node, scope) && !known.has(node)) {
      bad(node, 'handed on instead of called');
    }
    return undefined;
  });
  return calls;
}

// ---------- what a component draws ----------

const PAGES = new Set(['PageView', 'StandardPage']);

/**
 * What a component draws, followed through the functions of its own file: `own` names what is its
 * own drawing, `page` says whether it draws a page of the configuration or a standard page.
 */
function drawnBy(src, app, component, scope) {
  const drawn = { page: false, own: new Set() };
  const seen = new Set();
  const own = (what) => void drawn.own.add(what);

  /** A component by its name. */
  function named(name, at) {
    const d = src.lookup(name, at);
    if (d?.kind === 'import') {
      const file = src.target(d.scope, d.from);
      if (file === `apps/${app}/src/views/not-found` && d.name === 'NotFound') return;
      if (file === `apps/${app}/src/screens` && d.name === 'ModuleView') return;
      if (d.from === 'react' && d.name === 'Fragment') return;
      const real = src.follow(d);
      if (/^@erp\/runtime(\/|$)/.test(real.from ?? '') && PAGES.has(real.name)) drawn.page = true;
      else own(`<${name}>`);
    } else if (d?.kind === 'function' || d?.kind === 'const') asComponent(d.node, d.scope, name);
    else own(`<${name}>`);
  }

  /** An expression in the place of a component. */
  function asComponent(node, at, name) {
    const e = bare(node);
    if (e?.type === 'Identifier') named(e.value, at);
    else if (isFunction(e)) inFunction(e, at);
    else if (e?.type === 'ConditionalExpression') {
      asComponent(e.consequent, at, name);
      asComponent(e.alternate, at, name);
    } else own(name ? `<${name}>` : 'a component this check cannot follow');
  }

  function inFunction(fn, scopeOf) {
    if (seen.has(fn)) return;
    seen.add(fn);
    const at = innerScope(src, fn, scopeOf);
    if (!Array.isArray(fn.body?.stmts)) drawnValue(fn.body, at);
    walk(src, fn.body, at, (n, s) => {
      // Whatever is written as JSX counts, also where it is only handed on.
      if (n.type === 'JSXOpeningElement') element(n.name, s);
      return undefined;
    });
    walk(src, fn.body, at, (n, s) => {
      if (n.type === 'ReturnStatement') drawnValue(n.argument, s);
      return !isFunction(n);
    });
  }

  function element(name, at) {
    if (name.type !== 'Identifier')
      own(`<${name.object?.value ?? ''}.${name.property?.value ?? ''}>`);
    else if (/^[a-z]/.test(name.value)) own(`<${name.value}>`);
    else named(name.value, at);
  }

  /** What a function gives back to be drawn. */
  function drawnValue(node, at) {
    const e = bare(node);
    if (!e || ['NullLiteral', 'BooleanLiteral', 'JSXEmptyExpression'].includes(e.type)) return;
    if (e.type === 'JSXElement' || e.type === 'JSXFragment') {
      if (e.opening.name) element(e.opening.name, at);
      for (const c of e.children) {
        if (c.type === 'JSXText') {
          if (c.value.trim() !== '') own('a text');
        } else drawnValue(c.type === 'JSXExpressionContainer' ? c.expression : c, at);
      }
    } else if (e.type === 'ConditionalExpression') {
      drawnValue(e.consequent, at);
      drawnValue(e.alternate, at);
    } else if (e.type === 'BinaryExpression' && ['&&', '||', '??'].includes(e.operator)) {
      if (e.operator !== '&&') drawnValue(e.left, at);
      drawnValue(e.right, at);
    } else if (e.type === 'Identifier' || e.type === 'CallExpression') {
      const name = e.type === 'Identifier' ? e : bare(e.callee);
      if (name.value === 'undefined') return;
      const d = name.type === 'Identifier' ? src.lookup(name.value, at) : null;
      if (e.type === 'Identifier' && d?.kind === 'const') {
        if (seen.has(d.node)) return;
        seen.add(d.node);
        drawnValue(d.node, d.scope);
      } else if (e.type === 'CallExpression' && isFunction(bare(d?.node))) {
        inFunction(bare(d.node), d.scope);
      } else own('a value this check cannot follow');
    } else own('a value this check cannot follow');
  }

  asComponent(component, scope, null);
  return drawn;
}

/** Why a component is no page of blocks, or null. */
function drawsItsOwn(drawn) {
  if (drawn.own.size > 0) return `draws ${[...drawn.own].slice(0, 3).join(', ')} by code`;
  return drawn.page ? null : 'draws no page of the configuration and no standard page';
}

// ---------- kind `route` ----------

const isTestFile = (rel) => isTestPath(rel) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel);
const isRouter = (from) => /^@tanstack\/([\w-]+-)?router(-core)?(\/|$)/.test(from ?? '');
// Other ways of the router to make a route: this check reads `createRoute` only.
const OTHER_WAYS = new Set([
  'FileRoute',
  'LazyRoute',
  'NotFoundRoute',
  'Route',
  'createFileRoute',
  'createLazyFileRoute',
  'createLazyRoute',
]);
const mayHoldRoutes =
  /createRoute|screenRoutes|\.\s*(lazy|update)\s*\(|import\s*\(\s*['"`]@tanstack|\b(FileRoute|LazyRoute|NotFoundRoute|Route|create\w+Route)\b/;

/** An address without a slash at its end, however its parts are written. */
const address = (...parts) =>
  `/${parts
    .join('/')
    .split('/')
    .filter((p) => p !== '')
    .join('/')}`;

function routeFindings(root, src, app, errors) {
  const found = [];
  const folder = `apps/${app}/src`;
  const files = sourceFiles(root, {
    extensions: codeExtensions,
    folders: [folder],
    skip: isTestFile,
  })
    .filter((rel) => mayHoldRoutes.test(read(root, rel)))
    .sort()
    .map((rel) => src.load(rel))
    .filter((f) => f !== null);
  const screensFile = `${folder}/screens`;
  const cannot = (file, node, why) =>
    errors.push(
      `${file.rel}:${file.line(node)}: the address of a page cannot be read: ${why}. Write ` +
        '`createRoute({ getParentRoute: () => <route>, path: <a text or a constant>, component })` in the app itself',
    );

  const routes = new Map(); // the call → its route
  const lists = []; // the calls of `screenRoutes`
  for (const file of files) {
    walk(src, file.tree.body, file.scope, (node) => {
      if (node.type === 'ImportDeclaration' && isRouter(node.source.value) && !node.typeOnly) {
        for (const s of node.specifiers) {
          const name = (s.imported ?? s.local).value;
          if (!s.isTypeOnly && OTHER_WAYS.has(name)) cannot(file, s, `it is made with ${name}`);
        }
      }
      const loads = node.type === 'CallExpression' && node.callee.type === 'Import';
      if (loads && isRouter(node.arguments[0]?.expression.value))
        cannot(file, node, 'the router is loaded while the app runs');
    });
    const bad = (what) => (node, why) => cannot(file, node, `${what} is ${why}`);
    for (const { node, scope } of callsOf(src, file, 'createRoute', bad('createRoute'))) {
      const members = membersOf(src, node.arguments[0]?.expression, scope);
      if (members === null) cannot(file, node, 'the options of the route are not written out');
      else routes.set(node, { file, node, members, late: false });
    }
    for (const c of callsOf(src, file, 'screenRoutes', bad('screenRoutes')))
      lists.push({ ...c, file });
  }

  const given = new Map(); // a function and the place of a parameter → the route it is given
  /** The one route every call hands to a parameter (`careRoutes(authRoute)`), or null. */
  function routeGiven({ fn, index }, file, depth) {
    const key = `${file.rel} ${fn.span.start} ${index}`;
    if (given.has(key)) return given.get(key);
    given.set(key, null);
    const name = [...file.scope.names].find(([, d]) => bare(d.node) === fn)?.[0];
    if (name === undefined) return null;
    const isFn = (n, scope) =>
      n?.type === 'Identifier' && bare(src.follow(src.lookup(n.value, scope))?.node) === fn;
    const known = new Set(); // where it is declared or called; any other use could hide a call
    const got = new Set();
    for (const rel of sourceFiles(root, {
      extensions: codeExtensions,
      folders: [folder],
      skip: isTestFile,
    })) {
      const user = read(root, rel).includes(name) ? src.load(rel) : null;
      if (user === null) continue;
      walk(src, user.tree.body, user.scope, (node, scope) => {
        if (/^(ImportDeclaration|ExportNamedDeclaration|TsTypeQuery)$/.test(node.type))
          return false;
        if (node.type === 'VariableDeclarator') known.add(node.id);
        if (isFunction(node) && node.identifier) known.add(node.identifier);
        if (node.type === 'CallExpression' && isFn(bare(node.callee), scope)) {
          known.add(bare(node.callee));
          const args = node.arguments;
          const plain = args.every((a) => !a.spread) && args[index];
          got.add(plain ? routeOf(args[index].expression, scope, depth + 1) : null);
        } else if (!known.has(node) && isFn(node, scope)) got.add(null);
        return undefined;
      });
    }
    if (got.size === 1) given.set(key, [...got][0]);
    return given.get(key);
  }

  /** The route an expression means: a route of `routes`, 'root', or null. */
  function routeOf(node, scope, depth = 0) {
    const e = bare(node);
    if (depth > 20) return null;
    if (e?.type === 'Identifier') {
      const d = src.follow(src.lookup(e.value, scope));
      if (d?.param) return routeGiven(d.param, d.scope.file, depth);
      return d?.kind === 'const' ? routeOf(d.node, d.scope, depth + 1) : null;
    }
    if (e?.type !== 'CallExpression') return null;
    if (routes.has(e)) return routes.get(e);
    const callee = bare(e.callee);
    // `createRoute({…}).lazy(…)`, `route.addChildren([…])`: the route before the dot.
    if (callee.type === 'MemberExpression') return routeOf(callee.object, scope, depth + 1);
    const maker = callee.type === 'CallExpression' ? bare(callee.callee) : callee;
    const d = maker.type === 'Identifier' ? src.lookup(maker.value, scope) : null;
    const isRoot = /^createRootRoute(WithContext)?$/.test(d?.name ?? '') && isRouter(d.from);
    return isRoot ? 'root' : null;
  }

  const parents = new Set();
  /** The full address of a route, or null when it or one above it cannot be read. */
  function addressOf(route, trail = []) {
    if (route === 'root') return '/';
    if (route === null || trail.includes(route)) return null;
    const up = route.members.get('getParentRoute');
    const fn = bare(up?.value);
    if (!isFunction(fn)) return null;
    const at = innerScope(src, fn, up.scope);
    const last = fn.body?.stmts?.at(-1);
    const parent = routeOf(last ? last.argument : fn.body, at);
    parents.add(parent);
    const above = addressOf(parent, [...trail, route]);
    const path = route.members.get('path');
    const text = path ? textOf(src, path.value, path.scope) : '';
    return above === null || text === undefined ? null : address(above, text);
  }

  // A component can also be given later, `.lazy(…)` or `.update(…)`: what it draws is not read.
  for (const file of files) {
    walk(src, file.tree.body, file.scope, (node, scope) => {
      const callee = node.type === 'CallExpression' ? bare(node.callee) : null;
      if (callee?.type !== 'MemberExpression') return;
      if (!['lazy', 'update'].includes(memberOf(src, callee, scope))) return;
      const route = routeOf(callee.object, scope);
      if (route !== null && route !== 'root') route.late = true;
    });
  }

  /** Whether a route sends on to another address, itself or by a function of this tree. */
  function redirects(route) {
    const seen = new Set();
    let found = false;
    const look = (node, at) =>
      walk(src, node, at, (n, scope) => {
        if (n.type === 'MemberExpression' && memberOf(src, n, scope) === 'redirect') found = true;
        if (n.type !== 'Identifier' || found) return !found;
        const d = src.follow(src.lookup(n.value, scope));
        if (d?.kind === 'import') found = d.name === 'redirect' && isRouter(d.from);
        else if (d?.node && d.kind !== 'other' && !seen.has(d.node)) {
          seen.add(d.node);
          look(d.node, d.scope);
        }
        return !found;
      });
    for (const m of ['beforeLoad', 'loader'].map((k) => route.members.get(k)))
      if (m) look(m.value, m.scope);
    return found;
  }

  /** The one `createRoute` of `screenRoutes` stands for the files of its folder. */
  const isMechanism = ({ file, members }) => {
    if (file.rel.replace(/\.tsx?$/, '') !== screensFile) return false;
    const { value, scope } = members.get('path') ?? {};
    const d = value?.type === 'Identifier' ? src.lookup(value.value, scope) : null;
    const made = bare(d?.node);
    return made?.type === 'CallExpression' && bare(made.callee).value === 'screenPath';
  };

  const add = (file, node, path, why) =>
    found.push({
      kind: 'route',
      name: `${app} ${path}`,
      where: `${file.rel}:${node ? file.line(node) : 1}`,
      why,
    });
  const pathless = [];
  const empty = []; // addresses without a component
  let mechanism = null;
  for (const route of routes.values()) {
    const { file, node, members, late } = route;
    if (mechanism === null && isMechanism(route)) {
      mechanism = route;
      continue;
    }
    const path = addressOf(route);
    const component = members.get('component');
    const states = ['pendingComponent', 'errorComponent', 'notFoundComponent'];
    let why = null;
    if (late) why = 'is given its component later, by `.lazy` or `.update`';
    else if (component) why = drawsItsOwn(drawnBy(src, app, component.value, component.scope));
    else if (states.some((s) => members.has(s))) why = 'draws a state of its own without a page';
    if (path === null) cannot(file, node, 'its `path` or the route above it is not plain');
    else if (!members.has('path')) pathless.push({ route, why });
    else if (why !== null) add(file, node, path, why);
    else if (!component) empty.push({ route, path });
  }

  for (const { file, node, scope } of lists) {
    const glob = bare(node.arguments[0]?.expression);
    const callee = bare(glob?.callee);
    const isGlob =
      callee?.type === 'MemberExpression' &&
      callee.object.type === 'MetaProperty' &&
      callee.property.value === 'glob';
    const pattern = isGlob ? textOf(src, glob.arguments[0]?.expression, scope) : undefined;
    const dir = /^(\.\.?\/[^*]*)\/\*\.tsx$/.exec(pattern ?? '')?.[1];
    const parent = routeOf(node.arguments[1]?.expression, scope);
    parents.add(parent);
    const above = addressOf(parent);
    if (dir === undefined || above === null) {
      cannot(file, node, "`screenRoutes` needs `import.meta.glob('./<folder>/*.tsx')` and a route");
      continue;
    }
    const pages = posix.join(posix.dirname(file.rel), dir);
    const names = existsSync(join(root, pages)) ? readdirSync(join(root, pages)).sort() : [];
    for (const n of names.filter((x) => x.endsWith('.tsx') && !x.startsWith('.'))) {
      const page = src.load(`${pages}/${n}`);
      if (page === null) continue;
      const d = src.exported(page, 'default', new Set());
      const local = d && d.scope.file === page && d.kind !== 'import';
      const drawn = local ? drawnBy(src, app, d.node, d.scope) : null;
      const why = drawn ? drawsItsOwn(drawn) : 'is drawn by another file';
      if (why !== null) add(page, null, address(above, ...n.slice(0, -4).split('.')), why);
    }
  }

  // Without a component the router draws the pages under it; with none, what stands above it.
  for (const { route, path } of empty)
    if (!parents.has(route) && !redirects(route))
      add(route.file, route.node, path, 'has no component, no page under it and no `redirect`');
  for (const { route, why } of pathless)
    if (why !== null && !parents.has(route))
      cannot(route.file, route.node, 'it has an `id` but no `path`, and no page stands under it');
  return found;
}

// ---------- kind `panel` ----------

/** The record panels of the product code; also refuses a route made in a package. */
function panelFindings(root, src, errors) {
  const found = [];
  const folders = ['apps', 'packages'];
  for (const rel of sourceFiles(root, { extensions: codeExtensions, folders, skip: isTestFile })) {
    if (!/^(apps|packages)\/[^/]+\/src\//.test(rel)) continue;
    const text = read(root, rel);
    if (
      rel.startsWith('packages/') &&
      /\bcreateRoute\b/.test(text) &&
      /@tanstack\/[\w-]*router/.test(text)
    )
      errors.push(
        `${rel}: makes a route outside the apps, where its address is not counted; write it in the app's src folder`,
      );
    if (!text.includes('registerRecordPanel')) continue;
    const file = src.load(rel);
    if (file === null) continue;
    const cannot = (node, why) =>
      errors.push(
        `${rel}:${file.line(node)}: a record panel cannot be read: ${why}. Write ` +
          "`registerRecordPanel({ on: '<place>', key: '<key>', …, Component: blockPanel(…) })`, one call per panel",
      );
    const bad = (node, why) => cannot(node, `registerRecordPanel is ${why}`);
    for (const { node, scope } of callsOf(src, file, 'registerRecordPanel', bad)) {
      const members = membersOf(src, node.arguments[0]?.expression, scope);
      const [on, key] = ['on', 'key'].map((k) => {
        const m = members?.get(k);
        return m && textOf(src, m.value, m.scope);
      });
      if (on === undefined || key === undefined) {
        cannot(node, 'its place and its key are not written out');
        continue;
      }
      const c = members.get('Component');
      if (!c || !isBlockPanel(src, c.value, c.scope))
        found.push({
          kind: 'panel',
          name: `${on} ${key}`,
          where: `${rel}:${file.line(node)}`,
          why: 'draws a component of its own, not `blockPanel(…)`',
        });
    }
  }
  return found;
}

/** Whether an expression is a call of `blockPanel` of `@erp/blocks`. */
function isBlockPanel(src, node, scope, depth = 0) {
  const e = bare(node);
  if (e?.type === 'Identifier' && depth < 20) {
    const d = src.lookup(e.value, scope);
    return d?.kind === 'const' && isBlockPanel(src, d.node, d.scope, depth + 1);
  }
  const callee = e?.type === 'CallExpression' ? bare(e.callee) : null;
  const d = callee?.type === 'Identifier' ? src.lookup(callee.value, scope) : null;
  if (d?.kind !== 'import' || d.name !== 'blockPanel') return false;
  return (
    d.from === '@erp/blocks' || src.target(d.scope, d.from)?.startsWith('packages/blocks/src/')
  );
}

// ---------- kinds `block` and `table` ----------

let tsImport;
/** Loads a module of the tree; tsx itself only when there is something to load. */
async function loadModule(root, rel) {
  tsImport ??= (await import('tsx/esm/api')).tsImport;
  return tsImport(pathToFileURL(join(root, rel)).href, import.meta.url);
}

/** "inboxLeads" → inbox, leads. */
const wordsOf = (name) =>
  name
    .split(/[._-]|(?=[A-Z])/)
    .filter((w) => w !== '')
    .map((w) => w.toLowerCase());
const plurals = (w) => [w, `${w}s`, `${w}es`, w.replace(/y$/, 'ies')];
const sameWord = (a, b) => plurals(a).includes(b) || plurals(b).includes(a);

async function moduleNames(root) {
  const names = new Set();
  const keys = 'packages/config/src/feature-keys.ts';
  if (existsSync(join(root, keys)))
    for (const k of (await loadModule(root, keys)).FEATURE_KEYS) names.add(k.split('.')[0]);
  const settings = 'packages/server/src/settings-module/modules.ts';
  if (existsSync(join(root, settings)))
    for (const m of (await loadModule(root, settings)).MODULE_SETTINGS) names.add(m.module);
  const registered = join(root, 'packages/module-registry/src/modules');
  if (existsSync(registered))
    for (const n of readdirSync(registered)) names.add(n.replace(/\.ts$/, ''));
  names.delete('index');
  const templates = join(root, 'templates/modules');
  if (existsSync(templates))
    for (const n of readdirSync(templates))
      if (statSync(join(templates, n)).isDirectory()) names.add(n);
  return names;
}

/** Whether a JSON schema of settings has a member, also where it is a choice of shapes. */
const hasMember = (schema) =>
  Object.keys(schema?.properties ?? {}).length > 0 ||
  ['anyOf', 'oneOf', 'allOf'].some((k) => schema?.[k]?.some(hasMember));

/** Every block type of the tree: `{ type, settings, where }`. */
async function blockTypes(root, errors) {
  const types = [];
  if (existsSync(join(root, CATALOGUE))) {
    let all = JSON.parse(read(root, CATALOGUE));
    // The catalogue may also hold the parts of a document template, which stand on no screen: a
    // block type is one `standard.ts` registers, each from the folder of its name.
    if (existsSync(join(root, STANDARD))) {
      const standard = read(root, STANDARD);
      all = all.filter((b) => standard.includes(`/blocks/${b.type}/`));
      const n = standard.match(/\bregister\(\w+\)/g)?.length ?? 0;
      if (n !== all.length)
        errors.push(
          `${STANDARD}: registers ${n} block types, but ${all.length} of the catalogue come from a folder ` +
            'of their name; import each from `./blocks/<type>/`, and run `pnpm ai:catalogue`',
        );
    }
    for (const b of all) types.push({ type: b.type, settings: b.settings, where: CATALOGUE });
  }
  const staff = 'packages/blocks-staff/src/index.ts';
  if (existsSync(join(root, staff))) {
    const defs = [];
    const registry = {
      register: (def) => void defs.push(def),
      get: (type) => defs.find((d) => d.type === type),
      list: () => [...defs],
    };
    (await loadModule(root, staff)).registerStaffBlocks(registry);
    if (defs.length > 0) {
      const { settingsJsonSchema } = await loadModule(repoRoot, 'packages/blocks/src/registry.ts');
      for (const d of defs)
        types.push({ type: d.type, settings: settingsJsonSchema(d), where: staff });
    }
  }
  return types;
}

async function blockFindings(root, alsoCounted, errors) {
  const types = await blockTypes(root, errors);
  if (types.length === 0) return [];
  const modules = [...(await moduleNames(root))].map((name) => ({ name, words: wordsOf(name) }));
  return types.flatMap(({ type, settings, where }) => {
    const words = wordsOf(type);
    const module = modules.find(
      (m) => words.length > m.words.length && m.words.every((w, i) => sameWord(w, words[i])),
    );
    let why = null;
    if (!hasMember(settings)) why = 'has no settings';
    else if (module) why = `is named after the module "${module.name}"`;
    else if (alsoCounted.includes(type)) why = 'is counted by hand (alsoCounted)';
    return why === null ? [] : [{ kind: 'block', name: type, where, why }];
  });
}

async function tableFindings(root) {
  if (!existsSync(join(root, TABLES))) return [];
  return Object.keys((await loadModule(root, TABLES)).TENANT_TABLES)
    .filter((t) => /_(settings|prefs|defaults|policy|options)$/.test(t) && t !== 'module_settings')
    .map((name) => ({ kind: 'table', name, where: TABLES, why: 'is a table for settings' }));
}

/**
 * Every screen drawn by code in the tree, once each: `{ kind, name, where, why }`. What cannot be
 * read is added to `errors`.
 */
async function findingsOf(root, alsoCounted, errors) {
  const src = sourceReader(root, errors);
  const all = [
    ...APPS.flatMap((app) => routeFindings(root, src, app, errors)),
    ...panelFindings(root, src, errors),
    ...(await blockFindings(root, alsoCounted, errors)),
    ...(await tableFindings(root)),
  ];
  const once = new Map();
  for (const f of all) {
    const first = once.get(`${f.kind} ${f.name}`);
    if (first === undefined) once.set(`${f.kind} ${f.name}`, f);
    else
      errors.push(
        `${f.where}: ${f.kind} ${f.name} ${f.why}, and so does ${first.where}: one line cannot stand for ` +
          'two screens. Make one of them from blocks, or draw both as one',
      );
  }
  return [...once.values()];
}

// ---------- the file ----------

const INSTEAD = {
  route: 'Make it a standard page or a page of the configuration, from blocks',
  block: 'Make it a setting of a general block, or a general block named for what it does',
  panel: 'Register it with `Component: blockPanel(…)`',
  table: 'Declare the values in the settings registry (`@erp/settings-registry`)',
};

/** The allow file: `{ ceiling, alsoCounted, lines }`; what is wrong with its shape goes to `errors`. */
function allowOf(root, errors) {
  let file = null;
  try {
    file = JSON.parse(read(root, ALLOW));
  } catch (e) {
    errors.push(`${ALLOW}: cannot be read (${e.message}); restore the file`);
  }
  const lines = Array.isArray(file?.lines) ? file.lines : [];
  if (file && !Array.isArray(file.lines)) errors.push(`${ALLOW}: "lines" must be a list`);
  const good = lines.filter((l, i) => {
    const ok = KINDS.includes(l?.kind) && typeof l.name === 'string' && l.name !== '';
    if (!ok) errors.push(`${ALLOW}: line ${i + 1} needs a kind (${KINDS.join(', ')}) and a name`);
    return ok;
  });
  return { ceiling: file?.ceiling ?? {}, alsoCounted: file?.alsoCounted ?? [], lines: good };
}

const isTrack = (name) => /^T[A-Z0-9]+$/.test(name);
const namesTrack = (line) => typeof line.track === 'string' && line.track !== '';

/**
 * Holds what was found against the allow file; returns what is wrong, one sentence each. `convert`
 * is the other line a screen may get beside one that stays, as `compareWithMain` lets it pass.
 */
function judge(findings, { ceiling, alsoCounted, lines }, isArchived, convert) {
  const errors = [];
  const keyOf = (x) => `${x.kind} ${x.name}`;
  const found = new Set(findings.map(keyOf));
  const listed = new Set();
  for (const [i, line] of lines.entries()) {
    const key = keyOf(line);
    const say = (text) => errors.push(`${ALLOW}: "${key}" ${text}`);
    if (listed.has(key)) say('has two lines: keep one');
    listed.add(key);
    const before = lines[i - 1];
    if (before && (byText(before.kind, line.kind) || byText(before.name, line.name)) > 0)
      say(`stands after "${keyOf(before)}": sort the lines by kind, then by name`);
    if (typeof line.reason !== 'string' || line.reason.trim().length < 20)
      say('needs a reason of at least 20 characters: why it is drawn by code');
    if (namesTrack(line) === (line.stays === true))
      say('needs one of the two: "track" (who converts it) or "stays": true (why it stays code)');
    for (const k of ['track', 'expected'])
      if (line[k] !== undefined && !isTrack(line[k]))
        say(
          `has "${k}": ${JSON.stringify(line[k])}, which is no track: write its id, like "TBLK12"`,
        );
    if (found.has(key)) continue;
    if (line.expected === undefined) {
      say('has a line, but no such screen drawn by code exists: remove the line');
    } else if (isTrack(line.expected) && isArchived(line.expected)) {
      say(
        `is expected of ${line.expected}, which is finished without it: remove the line, or give it the name the screen was built under`,
      );
    }
  }
  for (const f of findings) {
    if (listed.has(keyOf(f))) continue;
    errors.push(
      `${f.where}: ${keyOf(f)} ${f.why}. ${INSTEAD[f.kind]} (${RULE}), or give it a line in ` +
        `${ALLOW}: its reason and "stays": true${convert}`,
    );
  }
  for (const type of alsoCounted)
    if (!found.has(`block ${type}`))
      errors.push(
        `${ALLOW}: "alsoCounted" names "${type}", which is no block type: remove it there`,
      );
  for (const kind of KINDS) {
    const n = lines.filter((l) => l.kind === kind && namesTrack(l)).length;
    if (ceiling[kind] !== n)
      errors.push(
        `${ALLOW}: the ceiling of ${kind} is ${ceiling[kind]}, but ${n} lines of that kind name a track: set it to ${n}`,
      );
  }
  return errors;
}

// ---------- only down ----------

/** Main's allow file as `{ file }`, `{}` when main has none yet, or `{ why }` it cannot be said. */
function allowOfMain(version) {
  if (version.state === 'absent') return {};
  if (version.state === 'unknown') return { why: version.why };
  let file;
  try {
    file = JSON.parse(version.text);
  } catch {
    return { why: 'the file there is not JSON' };
  }
  const good =
    Array.isArray(file?.lines) && KINDS.every((k) => typeof file.ceiling?.[k] === 'number');
  return good ? { file } : { why: 'the file there has no "lines" and "ceiling"' };
}

/**
 * What goes up compared with main's file: the new lines to convert that are no exception, and the
 * kinds whose ceiling is above main's by more than the new lines that are the exception.
 */
function onlyDown(main, { ceiling, lines }, exceptionOpen) {
  const keyOf = (l) => `${l.kind} ${l.name}`;
  const had = new Set(main.lines.filter((l) => l && namesTrack(l)).map(keyOf));
  const added = lines.filter((l) => namesTrack(l) && !had.has(keyOf(l)));
  const excepted = (l) =>
    exceptionOpen && l.track === LAST_TRACK && typeof l.added === 'string' && isTrack(l.added);
  return {
    refused: added.filter((l) => !excepted(l)).map(keyOf),
    raised: SHOWN.filter(
      (kind) =>
        ceiling[kind] - main.ceiling[kind] >
        added.filter((l) => l.kind === kind && excepted(l)).length,
    ).map((kind) => ({ kind, here: ceiling[kind], main: main.ceiling[kind] })),
  };
}

/**
 * What `onlyDown` says against the file: errors, and what to say when there are none. `convert` is
 * how a new line to convert may be written here, for the sentences that offer one.
 */
function compareWithMain(root, allow, exceptionOpen) {
  const errors = [];
  const base = allowOfMain(mainVersionOf(root, ALLOW));
  const exception = exceptionOpen
    ? `, or (until ${LAST_TRACK} is finished) "track": "${LAST_TRACK}" with "added": "<your track id>"`
    : '';
  // Only a main without the file takes any track; one that cannot be read may have it.
  const anyTrack = !base.file && base.why === undefined;
  const convert = anyTrack ? ', or the "track" that converts it' : exception;
  if (base.why !== undefined)
    return { errors, convert, note: `; not compared with main (${base.why})`, warning: null };
  if (base.file) {
    const { refused, raised } = onlyDown(base.file, allow, exceptionOpen);
    for (const key of refused)
      errors.push(
        `${ALLOW}: "${key}" is a new line to convert, which main does not have: the screens to convert ` +
          `only fall. Make it from blocks, or give it "stays": true with its reason${exception}`,
      );
    for (const r of raised)
      errors.push(
        `${ALLOW}: the ceiling of ${r.kind} is ${r.here}, above the ${r.main} of main: the screens ` +
          'to convert only fall',
      );
  }
  const newest = allowOfMain(newestMainVersionOf(root, ALLOW)).file;
  const behind = newest ? onlyDown(newest, allow, exceptionOpen).raised : [];
  const figures = behind.map((r) => `${r.kind} ${r.here} here, ${r.main} in origin/main`);
  const warning =
    figures.length === 0
      ? null
      : `blocks-first warning: origin/main has moved on and has fewer screens to convert (${figures.join('; ')}). ` +
        'The merge gate will refuse this until main is merged and the ceiling set.';
  return { errors, convert, note: '', warning };
}

// ---------- the figures ----------

/** Per kind what is to convert and what stays, then the one line the progress report has too. */
function countText(findings, lines) {
  const found = new Set(findings.map((f) => `${f.kind} ${f.name}`));
  const out = SHOWN.map((kind) => {
    const own = lines.filter((l) => l.kind === kind);
    const convert = own.filter(namesTrack);
    const only = convert.filter((l) => !found.has(`${l.kind} ${l.name}`)).length;
    const stay = own.filter((l) => l.stays === true).length;
    return `${kind}: ${convert.length} to convert (${only} only expected, no such screen yet), ${stay} stay`;
  });
  const convert = lines.filter(namesTrack).length;
  const stay = lines.filter((l) => l.stays === true).length;
  out.push(`Hand-coded screens: ${convert} to convert, ${stay} stay`);
  return out;
}

/** Every page of the configuration that ships: of the templates and the standard pages. */
function pagesOf(root, errors) {
  const folders = (dir) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)).sort() : []);
  const files = folders('templates')
    .map((t) => `templates/${t}/objects/pages.json`)
    .filter((rel) => existsSync(join(root, rel)));
  for (const app of folders('apps'))
    for (const n of folders(`apps/${app}/src/pages`))
      if (n.endsWith('.json')) files.push(`apps/${app}/src/pages/${n}`);
  return files.flatMap((rel) => {
    try {
      const data = JSON.parse(read(root, rel));
      return (data.objects ?? [data])
        .map((o) => (o.body ?? o).root)
        .filter((node) => node !== undefined);
    } catch (e) {
      errors.push(`${rel}: cannot be read (${e.message})`);
      return [];
    }
  });
}

/** On how many pages each general block stands: each block type that no line converts. */
async function blockUse(root, lines, errors) {
  const converted = new Set(
    lines.filter((l) => l.kind === 'block' && namesTrack(l)).map((l) => l.name),
  );
  const used = pagesOf(root, errors).map((page) => {
    const types = new Set();
    const look = (node) => {
      if (typeof node?.type === 'string') types.add(node.type);
      for (const under of [node?.children, ...Object.values(node?.slots ?? {})])
        for (const n of [under ?? []].flat()) look(n);
    };
    look(page);
    return types;
  });
  const general = (await blockTypes(root, errors))
    .map((b) => b.type)
    .filter((type) => !converted.has(type))
    .sort();
  return [
    `Pages per general block (${used.length} pages):`,
    ...general.map((type) => `  ${type}: ${used.filter((p) => p.has(type)).length}`),
  ];
}

// ---------- the run ----------

const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith('--')) ?? repoRoot;
const errors = [];
const allow = allowOf(root, errors);
const findings = await findingsOf(root, allow.alsoCounted, errors);
const isArchived = (track) => existsSync(join(root, 'autobuild/archive', track));

if (args.includes('--count')) {
  const out = countText(findings, allow.lines);
  if (args.includes('--blocks')) out.push(...(await blockUse(root, allow.lines, errors)));
  console.log(out.join('\n'));
  // Nothing is judged; what could not be read is still said, for the figures lack it.
  if (errors.length > 0) console.error(errors.join('\n'));
} else {
  const main = compareWithMain(root, allow, !isArchived(LAST_TRACK));
  errors.push(...judge(findings, allow, isArchived, main.convert), ...main.errors);
  const found = new Set(findings.map((f) => `${f.kind} ${f.name}`));
  const stands = (l) => found.has(`${l.kind} ${l.name}`);
  const figures = SHOWN.map((kind) => {
    const own = allow.lines.filter((l) => l.kind === kind && namesTrack(l));
    const today = own.filter(stands).length;
    return `${kind} ${own.length} (${today} today, ${own.length - today} expected)`;
  });
  const stay = allow.lines.filter((l) => l.stays === true);
  finish(
    'blocks-first',
    errors,
    `to convert: ${figures.join(', ')}; ${stay.filter(stands).length} stay today, ${stay.length - stay.filter(stands).length} more are expected to${main.note}`,
  );
  if (main.warning !== null) console.log(main.warning);
}
