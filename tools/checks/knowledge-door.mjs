// One way to read the business's facts (Q45.507; docs/HOWTO.md, "Read the knowledge base"):
// `readKnowledge`, which applies the reader, the audience and the setting `ai.sends`. In the code
// of apps/** and packages/** (tests and packages/db left out) it fails on
// - an import or `export … from` of packages/server/src/knowledge/ that names a function that
//   reads past that door, also renamed; `import *`, `export *`, `import()` and `require` of it;
// - SQL naming one of the five tables of facts, and their Drizzle definitions of @erp/db;
// - `searchReader` outside the one procedure file, and `assistantReader` outside its listed files;
// - `defineKnowledgeReader` outside readers.ts;
// - inside the knowledge folder, SQL naming the tables in a file that is not listed, and an
//   export of the list's inner parts from index.ts.
// The exceptions are tools/checks/knowledge-door-allow.json; an entry without a reason, or one
// that is no longer used, fails. The files are parsed with @swc/core, so comments are no code.
//
// What a text check cannot see, so a review has to:
// - a table name or a module path put together at run time (`'tenant.' + name`,
//   `knowledge_${kind}`, `import(path)`), or SQL that relies on a search path;
// - a loader that is no `import` or `require` (`createRequire(…)(path)`, `import.meta.glob`);
// - a function that hands on what it read, in a listed file or in a file of the folder under a new
//   name (`export const all = (db) => listItems(db)`), and the fact that a write of the fact store
//   answers with the row it wrote;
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
const INNER = new Set([DEFINE, 'assertKnowledgeReader', 'readHooks']);
const DRIZZLE = new Set([
  'knowledgeItems',
  'knowledgeSources',
  'knowledgeCrawlPages',
  'knowledgeProfile',
  'knowledgeImages',
]);
// `tenant.knowledge_items`, also quoted, spaced or in capitals.
const TABLE = /\btenant[\s"]*\.[\s"]*knowledge_(items|sources|crawl_pages|profile|images)(?!\w)/gi;
// Every failure names one of these words, so a file without them needs no parse.
const WORTH_PARSING = /knowledge|searchReader|assistantReader/i;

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

const resolved = (rel, spec) =>
  spec.startsWith('.') ? posix.join(posix.dirname(rel), spec) : spec;

function reachesFolder(rel, spec) {
  if (/^@erp\/server\/(src\/)?knowledge(\/|$)/.test(spec)) return true;
  return `${resolved(rel, spec)}/`.includes(`${FOLDER}/`);
}

function reachesDb(rel, spec) {
  return /^@erp\/db(\/|$)/.test(spec) || `${resolved(rel, spec)}/`.startsWith('packages/db/');
}

/** The path of an `import()` or `require()` argument when it is written out. */
function literalOf(expression) {
  if (expression?.type === 'StringLiteral') return expression.value;
  if (expression?.type === 'TemplateLiteral' && expression.expressions.length === 0) {
    return expression.quasis[0].cooked ?? expression.quasis[0].raw;
  }
  return null;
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
  const dbNames = new Set(); // namespaces of @erp/db
  let loadsDb = false;

  // A named import or `export … from`.
  const named = (node, spec, name) => {
    if (DRIZZLE.has(name) && reachesDb(rel, spec)) {
      if (!inside) report(node, `imports the table ${name} of @erp/db`);
      else if (!allow.inside.has(rel)) report(node, `a file not listed uses the table ${name}`);
    }
    if (!reachesFolder(rel, spec) || inside) return;
    if (DOORS.has(name) && !listed(name)) report(node, `names ${name} of the knowledge folder`);
    if (name === DEFINE) report(node, `names ${DEFINE}, which only readers.ts calls`);
  };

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
            if (reachesDb(rel, spec)) dbNames.add(s.local.value);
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
          if (s.type === 'ExportNamespaceSpecifier') whole(node, spec, 'export *');
          if (s.type !== 'ExportSpecifier' || s.isTypeOnly) continue;
          const name = s.orig.value;
          if (spec !== undefined) named(s.orig, spec, name);
          else if (entry?.names.has(name)) report(s.orig, `hands on ${name} from a listed file`);
          if (rel === INDEX && INNER.has(name)) report(s.orig, `index.ts exports ${name}`);
          if (rel === INDEX && DOORS.has(name) && (s.exported ?? s.orig).value !== name) {
            report(s.orig, `index.ts exports ${name} under another name`);
          }
        }
        break;
      }
      case 'ExportAllDeclaration': {
        const spec = node.source.value;
        whole(node, spec, 'export *');
        if (rel === INDEX) report(node, `index.ts exports all of '${spec}'`);
        break;
      }
      case 'ExportDeclaration': {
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
            if (reachesDb(rel, spec)) loadsDb = true;
          }
        }
        const called =
          callee.type === 'Identifier'
            ? callee.value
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
          const below = sql.slice(0, m.index).split('\n').length - 1;
          if (!inside) report(at, `SQL names ${table}`, below);
          else if (allow.inside.has(rel)) allow.inside.get(rel).used.add(table);
          else report(at, `SQL names ${table} in a file of the folder that is not listed`, below);
        }
        break;
      }
    }
  }

  // The two readers that may give internal facts, however they are written.
  if (rel !== READERS) {
    for (const { node, at } of all) {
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

  // `db.knowledgeItems` of a namespace, or the name taken out of a loaded @erp/db.
  if (dbNames.size === 0 && !loadsDb) return;
  for (const { node, at } of all) {
    const taken = loadsDb && node.type === 'Identifier' && DRIZZLE.has(node.value);
    const member =
      node.type === 'MemberExpression' &&
      dbNames.has(node.object.value) &&
      DRIZZLE.has(node.property.value ?? literalOf(node.property.expression));
    if ((taken || member) && !inside) report(at, 'uses a knowledge table of @erp/db');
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
  if (WORTH_PARSING.test(text)) checkFile(rel, text, allow);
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
