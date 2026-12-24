// One way to read the business's facts (Q45.507; docs/HOWTO.md, "Read the knowledge base"):
// `readKnowledge`, which applies the reader, the audience and the setting `ai.sends`. In the code
// of apps/** and packages/** (tests and packages/db left out) it fails on
// - an import or `export … from` of packages/server/src/knowledge/ that names a function that
//   reads past that door, also renamed; `import *`, `export *`, `import()` and `require` of it;
//   the folder is also reached by a name a package.json gives to one of its files (`exports`:
//   `@erp/server/facts`; `imports`: `#facts`), with a `*` or a folder in it too (F-4542);
// - SQL naming one of the five tables of facts, and their Drizzle definitions of @erp/db;
// - `searchReader` outside the one procedure file, and `assistantReader` outside its listed files;
// - `defineKnowledgeReader` outside readers.ts, and the inner parts of the list (that function,
//   `KNOWLEDGE_READERS`, which holds every reader, `assertKnowledgeReader`, `readHooks`) outside
//   the folder or exported from index.ts;
// - inside the knowledge folder, SQL naming the tables in a file that is not listed, a use of
//   `KNOWLEDGE_READERS` outside readers.ts, and an export of a guarded name under another name
//   (also through a constant or a cast), which would hide it from the rules above.
// The exceptions are tools/checks/knowledge-door-allow.json; an entry without a reason, or one
// that is no longer used, fails. The files are parsed with @swc/core, so comments are no code.
//
// What a text check cannot see, so a review has to:
// - a table name or a module path put together, of literals too (`'tenant.' + 'knowledge_items'`,
//   `knowledge_${kind}`, `import(path)`), SQL that relies on a search path or has a comment inside
//   the name, or a Drizzle table defined anew (`pgSchema('tenant').table('knowledge_items', …)`);
// - a loader that is no `import` or `require` (`createRequire(…)(path)`, `import.meta.glob`), and a
//   name for a file that no package.json of apps/** or packages/** gives (a bundler's alias);
// - a file of a test folder that the product's code loads: test folders are not read;
// - a function that hands on what it read, in a listed file or in a file of the folder under a new
//   name (`export const all = (db) => listItems(db)`), and the fact that a write of the fact store
//   answers with the row it wrote;
// - a call of the handler of `knowledge.search` or `knowledge.items.list` through the router;
// - whether the reader that a caller passes is the right one for who hears the text.
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { parseSync } from '@swc/core';
import {
  codeExtensions,
  finish,
  isTestPath,
  lineOf,
  read,
  rootFromArgs,
  sourceFiles,
  workspaceFolders,
} from './lib.mjs';

const root = rootFromArgs();
const ALLOW_FILE = 'tools/checks/knowledge-door-allow.json';
const FOLDER = 'packages/server/src/knowledge';
const INDEX = `${FOLDER}/index.ts`;
const READERS = `${FOLDER}/readers.ts`;
const SCREEN_FILE = 'packages/server/src/procedures/knowledge.ts';
const HINT = 'read facts with readKnowledge (docs/HOWTO.md, "Read the knowledge base")';

/** The functions of the folder that read past `readKnowledge`. */
const DOORS = new Set([
  'listItems',
  'readItem',
  'coreFacts',
  'retrieveKnowledge',
  'readProfile',
  'readImages',
  'listSources',
  'readSource',
]);
/** The two readers that may give internal facts. */
const INSIDERS = new Set(['searchReader', 'assistantReader']);
const DEFINE = 'defineKnowledgeReader';
/** Parts of the folder's own machinery; `KNOWLEDGE_READERS` holds the two insiders too. */
const LIST = 'KNOWLEDGE_READERS';
const INNER = new Set([DEFINE, LIST, 'assertKnowledgeReader', 'readHooks']);
/** The names that must stay visible under their own name. */
const GUARDED = new Set([...DOORS, ...INSIDERS, ...INNER]);
const DRIZZLE = new Set([
  'knowledgeItems',
  'knowledgeSources',
  'knowledgeCrawlPages',
  'knowledgeProfile',
  'knowledgeImages',
]);
// `tenant.knowledge_items`, also quoted, spaced or in capitals.
const TABLE = /\btenant[\s"]*\.[\s"]*knowledge_(items|sources|crawl_pages|profile|images)(?!\w)/gi;
const DB_STAR = 'exports all of @erp/db, its knowledge tables too';
// Outside the folder every failure names one of these words or hands on a whole module, so a file
// without them needs no parse. A file of the folder reaches the others without a word (`./items.ts`).
const WORTH_PARSING = /knowledge|searchReader|assistantReader|export\s*\*/i;

const errors = [];
const fail = (file, line, what) => errors.push(`${file}:${line}: ${what}; ${HINT}`);

// ---- the exceptions ----

function readAllow() {
  const allow = { outside: new Map(), inside: new Map() };
  const full = join(root, ALLOW_FILE);
  if (!existsSync(full)) return allow;
  const text = readFileSync(full, 'utf8');
  let json;
  try {
    json = JSON.parse(text);
  } catch (err) {
    fail(ALLOW_FILE, 1, `not valid JSON (${err.message})`);
    return allow;
  }
  for (const part of ['outside', 'inside']) {
    if (!Array.isArray(json?.[part])) {
      fail(ALLOW_FILE, 1, `"${part}" must be a list`);
      continue;
    }
    for (const entry of json[part]) {
      const file = typeof entry?.file === 'string' ? entry.file : '';
      const line = lineOf(text, Math.max(0, text.indexOf(JSON.stringify(file))));
      const label = `the ${part} entry of ${file || '(no file)'}`;
      if (typeof entry?.reason !== 'string' || entry.reason.trim() === '') {
        fail(ALLOW_FILE, line, `${label} has no reason`);
      }
      if (file === '' || !existsSync(join(root, file))) {
        fail(ALLOW_FILE, line, `${label}: file does not exist`);
        continue;
      }
      const names = part === 'outside' && Array.isArray(entry.names) ? entry.names : [];
      if (part === 'outside' && names.length === 0) {
        fail(ALLOW_FILE, line, `${label} names nothing`);
      }
      allow[part].set(file, { line, names: new Set(names), used: new Set() });
    }
  }
  return allow;
}

// ---- parsing ----

// The first statement marks where the file starts: swc counts byte positions over all parses.
const MARK = '0;\n';

/** The syntax tree of a file and the line of a node in it. */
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
  const lineAt = (node) => {
    const end = Math.max(0, node.span.start - base);
    let line = 0;
    for (let i = bytes.indexOf(10); i !== -1 && i < end; i = bytes.indexOf(10, i + 1)) line++;
    // The mark is one line more than the file has; its line 1 keeps a shebang's line.
    return line;
  };
  return { tree, lineAt };
}

/** Every node of the tree, each with the nearest node above it that has a position. */
function* nodes(value, at) {
  if (Array.isArray(value)) {
    for (const v of value) yield* nodes(v, at);
  } else if (value !== null && typeof value === 'object') {
    const here = value.span ? value : at;
    if (typeof value.type === 'string') yield { node: value, at: here };
    for (const [key, v] of Object.entries(value)) if (key !== 'span') yield* nodes(v, here);
  }
}

// ---- where a module path leads ----

/** The texts of an `exports` or `imports` entry of a package.json, whatever its conditions. */
function targetsOf(value) {
  if (typeof value === 'string') return [value];
  if (value === null || typeof value !== 'object') return [];
  return Object.values(value).flatMap(targetsOf);
}

/**
 * The names the packages of the workspace give to their files: `exports` (`@erp/server/facts`,
 * for everyone) and `imports` (`#facts`, for the files of the package `own`). `to` is a path from
 * the root when `file` is true, else another module path. A name may hold one `*` or end with `/`.
 */
function readAliases() {
  const out = [];
  for (const folder of workspaceFolders(root)) {
    let json;
    try {
      json = JSON.parse(readFileSync(join(root, folder, 'package.json'), 'utf8'));
    } catch {
      continue;
    }
    const add = (from, value, own) => {
      for (const to of targetsOf(value)) {
        const file = to.startsWith('.');
        out.push({ from, to: file ? posix.join(folder, to) : to, file, own });
      }
    };
    const { name, exports: given, imports } = json ?? {};
    if (typeof name === 'string' && given !== undefined) {
      const byPath =
        given !== null &&
        typeof given === 'object' &&
        !Array.isArray(given) &&
        Object.keys(given).some((key) => key.startsWith('.'));
      if (!byPath) add(name, given);
      else {
        for (const [key, value] of Object.entries(given)) {
          if (key.startsWith('.')) add(posix.join(name, key), value);
        }
      }
    }
    if (imports !== null && typeof imports === 'object') {
      for (const [key, value] of Object.entries(imports)) add(key, value, folder);
    }
  }
  return out;
}
const aliases = readAliases();

/** The paths a module path of the file `rel` can lead to: itself and what package.json names by it. */
function leadsTo(rel, spec, depth = 0) {
  if (spec.startsWith('.')) return [posix.join(posix.dirname(rel), spec)];
  const out = [spec];
  if (depth > 3) return out;
  for (const alias of aliases) {
    if (alias.own !== undefined && !rel.startsWith(`${alias.own}/`)) continue;
    const star = alias.from.indexOf('*');
    let to = null;
    if (star !== -1) {
      const [head, tail] = [alias.from.slice(0, star), alias.from.slice(star + 1)];
      if (
        spec.length >= head.length + tail.length &&
        spec.startsWith(head) &&
        spec.endsWith(tail)
      ) {
        to = alias.to.replaceAll('*', spec.slice(head.length, spec.length - tail.length));
      }
    } else if (alias.from.endsWith('/') ? spec.startsWith(alias.from) : spec === alias.from) {
      to = alias.to + spec.slice(alias.from.length);
    }
    if (to !== null) out.push(...(alias.file ? [to] : leadsTo(rel, to, depth + 1)));
  }
  return out;
}

function reachesFolder(rel, spec) {
  if (/^@erp\/server\/(src\/)?knowledge(\/|$)/.test(spec)) return true;
  return leadsTo(rel, spec).some((path) => `${path}/`.includes(`${FOLDER}/`));
}

function reachesDb(rel, spec) {
  return (
    /^@erp\/db(\/|$)/.test(spec) ||
    leadsTo(rel, spec).some((path) => `${path}/`.startsWith('packages/db/'))
  );
}

// The start of every name that leads into the folder: a file that holds one is parsed, also when
// it does not say "knowledge". A name whose `*` stands for the folder says the word itself.
const ALIAS_WORDS = aliases
  .filter((alias) =>
    leadsTo(`${alias.own ?? '.'}/x`, alias.from.replace('*', '')).some((path) =>
      path.includes(FOLDER),
    ),
  )
  .map((alias) => alias.from.split('*')[0])
  .filter((head) => head !== '');

/** The path of an `import()` or `require()` argument when it is written out. */
function literalOf(expression) {
  if (expression?.type === 'StringLiteral') return expression.value;
  if (expression?.type === 'TemplateLiteral' && expression.expressions.length === 0) {
    return expression.quasis[0].cooked ?? expression.quasis[0].raw;
  }
  return null;
}

const WRAPPERS = new Set([
  'ParenthesisExpression',
  'TsAsExpression',
  'TsSatisfiesExpression',
  'TsNonNullExpression',
  'TsTypeAssertion',
  'TsConstAssertion',
]);
/** The expression inside brackets, casts and `!`. */
function bare(expression) {
  let inner = expression;
  while (WRAPPERS.has(inner?.type)) inner = inner.expression;
  return inner;
}

// ---- one file ----

function checkFile(rel, text, allow) {
  const inside = rel.startsWith(`${FOLDER}/`);
  const entry = allow.outside.get(rel);
  let parsed;
  try {
    parsed = parse(rel, text);
  } catch (err) {
    fail(rel, 1, `cannot be parsed (${String(err.message).split('\n')[0].trim()})`);
    return;
  }
  const { tree, lineAt } = parsed;
  const found = new Set();
  const report = (node, what, below = 0) => {
    const line = lineAt(node) + below;
    if (found.has(`${line}: ${what}`)) return;
    found.add(`${line}: ${what}`);
    fail(rel, line, what);
  };
  /** True when the entry of this file lists `name`; the entry is then in use. */
  const listed = (name) => {
    if (!entry?.names.has(name)) return false;
    entry.used.add(name);
    return true;
  };

  const all = [...nodes(tree, tree)];
  let wholeDb = false; // the file holds @erp/db as one object
  // What the file imports from the knowledge folder: local name to original name, '*' for all.
  const origins = new Map();
  for (const { node } of all) {
    if (node.type !== 'ImportDeclaration' || node.typeOnly) continue;
    if (!reachesFolder(rel, node.source.value)) continue;
    for (const s of node.specifiers) {
      if (s.type === 'ImportNamespaceSpecifier') origins.set(s.local.value, '*');
      else if (s.type === 'ImportSpecifier') {
        origins.set(s.local.value, (s.imported ?? s.local).value);
      }
    }
  }

  // A named import or `export … from`.
  const named = (node, spec, name) => {
    if (DRIZZLE.has(name) && reachesDb(rel, spec)) {
      if (!inside) report(node, `imports the table ${name} of @erp/db`);
      else if (!allow.inside.has(rel)) report(node, `a file not listed uses the table ${name}`);
    }
    if (!reachesFolder(rel, spec) || inside) return;
    if (DOORS.has(name) && !listed(name)) report(node, `names ${name} of the knowledge folder`);
    if (INNER.has(name)) report(node, `names ${name}, an inner part of the knowledge folder`);
  };

  // An export of `name` (its original name) as `exported`: a listed file hands on nothing, and a
  // file of the folder hands on under the same name only, which the rules for its importers know.
  const handsOn = (node, name, exported) => {
    if (!inside) {
      if (entry !== undefined && GUARDED.has(name)) {
        report(node, `hands on ${name} from a listed file`);
      }
    } else if (name === '*') {
      report(node, 'exports a whole file of the folder as one name');
    } else if (rel === INDEX && INNER.has(name)) {
      report(node, `index.ts exports ${name}`);
    } else if (GUARDED.has(name) && exported !== name) {
      report(node, `exports ${name} under another name`);
    }
  };
  /** The original name of a local one; a file of the folder may also declare it itself. */
  const originOf = (local) => origins.get(local) ?? (inside ? local : null);
  // `const other = listItems` at the top of the file: `other` is that name too.
  for (const statement of tree.body) {
    for (const d of statement.type === 'VariableDeclaration' ? statement.declarations : []) {
      const init = bare(d.init);
      const name = init?.type === 'Identifier' ? originOf(init.value) : null;
      if (d.id.type === 'Identifier' && (name === '*' || GUARDED.has(name))) {
        origins.set(d.id.value, name);
      }
    }
  }

  // A load that hands over everything a module has.
  const whole = (node, spec, how) => {
    if (!inside && reachesFolder(rel, spec)) {
      report(node, `${how} of the knowledge folder ('${spec}'): nobody can see what is used`);
    }
  };

  for (const { node, at } of all) {
    switch (node.type) {
      case 'ImportDeclaration': {
        if (node.typeOnly) break;
        const spec = node.source.value;
        for (const s of node.specifiers) {
          if (s.type === 'ImportNamespaceSpecifier') {
            whole(node, spec, 'import *');
            if (reachesDb(rel, spec)) wholeDb = true;
          } else if (s.type === 'ImportSpecifier' && !s.isTypeOnly) {
            named(s.local, spec, (s.imported ?? s.local).value);
          }
        }
        break;
      }
      case 'ExportNamedDeclaration': {
        if (node.typeOnly) break;
        const spec = node.source?.value;
        for (const s of node.specifiers) {
          if (s.type === 'ExportNamespaceSpecifier') {
            whole(node, spec, 'export *');
            if (inside && reachesFolder(rel, spec)) handsOn(node, '*');
            if (reachesDb(rel, spec)) report(node, DB_STAR);
          }
          if (s.type !== 'ExportSpecifier' || s.isTypeOnly) continue;
          const name = s.orig.value;
          const exported = (s.exported ?? s.orig).value;
          if (spec === undefined) handsOn(s.orig, originOf(name), exported);
          else {
            named(s.orig, spec, name);
            if (reachesFolder(rel, spec)) handsOn(s.orig, name, exported);
          }
        }
        break;
      }
      case 'ExportAllDeclaration': {
        const spec = node.source.value;
        whole(node, spec, 'export *');
        if (rel === INDEX) report(node, `index.ts exports all of '${spec}'`);
        if (reachesDb(rel, spec)) report(node, DB_STAR);
        break;
      }
      case 'ExportDefaultExpression': {
        const given = bare(node.expression);
        if (given.type === 'Identifier') handsOn(node, originOf(given.value), 'default');
        break;
      }
      case 'ExportDeclaration': {
        // `export const other = listItems`.
        for (const d of node.declaration.declarations ?? []) {
          const init = bare(d.init);
          if (init?.type === 'Identifier') handsOn(d, originOf(init.value), d.id.value);
        }
        // `export const readHooks …` written in index.ts itself.
        if (rel !== INDEX) break;
        for (const child of nodes(node.declaration, node)) {
          if (child.node.type === 'Identifier' && INNER.has(child.node.value)) {
            report(child.at, `index.ts exports ${child.node.value}`);
          }
        }
        break;
      }
      case 'TsImportEqualsDeclaration': {
        const spec = literalOf(node.moduleRef?.expression);
        if (spec !== null) whole(at, spec, 'require');
        break;
      }
      case 'CallExpression': {
        const { callee } = node;
        const how =
          callee.type === 'Import'
            ? 'import()'
            : callee.type === 'Identifier' && callee.value === 'require'
              ? 'require'
              : null;
        if (how !== null) {
          const spec = literalOf(node.arguments[0]?.expression);
          if (spec !== null) {
            whole(at, spec, how);
            if (reachesDb(rel, spec)) wholeDb = true;
          }
        }
        const called =
          callee.type === 'Identifier'
            ? (origins.get(callee.value) ?? callee.value)
            : callee.type === 'MemberExpression'
              ? callee.property.value
              : null;
        if (called === DEFINE && rel !== READERS) report(at, `calls ${DEFINE} outside readers.ts`);
        break;
      }
      case 'StringLiteral':
      case 'TemplateElement': {
        const value = node.type === 'StringLiteral' ? node.value : node.raw;
        // Escapes and quotes of a quoted name count as space.
        const sql = value.replace(/\\[nrt]/g, '  ').replace(/\\/g, ' ');
        for (const m of sql.matchAll(TABLE)) {
          const table = `tenant.knowledge_${m[1].toLowerCase()}`;
          // A `\n` in a quoted string is no line of the file.
          const below =
            node.type === 'StringLiteral' ? 0 : sql.slice(0, m.index).split('\n').length - 1;
          if (!inside) report(at, `SQL names ${table}`, below);
          else if (allow.inside.has(rel)) allow.inside.get(rel).used.add(table);
          else report(at, `SQL names ${table} in a file of the folder that is not listed`, below);
        }
        break;
      }
    }
  }

  // The two readers that may give internal facts, however they are written, and inside the folder
  // the list that holds them (the rules above keep it from every other file and from index.ts).
  if (rel !== READERS) {
    for (const { node, at } of all) {
      if (inside && rel !== INDEX && node.type === 'Identifier' && node.value === LIST) {
        report(at, `uses ${LIST}, which holds the readers that may give internal facts`);
      }
      const name = node.type === 'Identifier' || node.type === 'StringLiteral' ? node.value : null;
      if (!INSIDERS.has(name)) continue;
      if (name === 'assistantReader' && (rel === INDEX || listed(name))) continue;
      if (name === 'searchReader' && rel === SCREEN_FILE) {
        listed(name);
        continue;
      }
      report(at, `uses ${name}, which may give internal facts`);
    }
  }

  // A file that holds @erp/db as one object may not name the tables in any form
  // (`db.knowledgeItems`, `db['knowledgeItems']`, `const { knowledgeItems } = db`).
  if (!wholeDb || (inside && allow.inside.has(rel))) return;
  for (const { node, at } of all) {
    const name = node.type === 'Identifier' ? node.value : literalOf(node);
    if (DRIZZLE.has(name)) report(at, 'uses a knowledge table of @erp/db');
  }
}

// ---- the run ----

const allow = readAllow();
const files = sourceFiles(root, {
  extensions: codeExtensions,
  skip: (rel) => rel === 'packages/db' || isTestPath(rel),
});
for (const rel of files) {
  const text = read(root, rel);
  const worth =
    rel.startsWith(`${FOLDER}/`) ||
    WORTH_PARSING.test(text) ||
    ALIAS_WORDS.some((word) => text.includes(word));
  if (worth) checkFile(rel, text, allow);
}

for (const [file, entry] of allow.outside) {
  for (const name of entry.names) {
    if (!entry.used.has(name)) {
      fail(ALLOW_FILE, entry.line, `${file} no longer uses ${name}; remove it from the entry`);
    }
  }
}
for (const [file, entry] of allow.inside) {
  if (entry.used.size === 0) {
    fail(ALLOW_FILE, entry.line, `${file} no longer holds SQL of the tables; remove the entry`);
  }
}
finish(
  'knowledge-door',
  errors,
  `${files.length} files, ${allow.outside.size} exceptions outside the folder, ` +
    `${allow.inside.size} files of the folder with SQL`,
);
