// assistant-actions.mjs [root] [--only-groups=a,b]: every procedure of the client API has one row
// that says how the assistant may use it (docs/design/part-46.md D2 and D4; docs/HOWTO.md, "Tell
// the assistant about a new procedure"). The contract is loaded from
// `packages/api-contract/src/index.ts` and the rows from
// `packages/server/src/assistant/rules/index.ts` (through tsx, as `quota-sites.mjs` does), so a
// group file the index does not import counts for nothing. It fails for:
//   1. a procedure without a row, and a row without a procedure;
//   2. class `read` on a procedure whose effect is not `read` (a missing effect is `change`);
//   3. a class below `always` for a procedure whose name starts with one of ASKING_NAMES, that has
//      a grant and an effect other than `read`, or whose effect is `spend`;
//   4. a `never` row without `why`;
//   5. any class but `never` for a procedure that is not of scope `tenant` or loads access lazily;
//   6. a `write` row that is not in WRITE_ROWS;
//   7. `covers` on a row other than those of COVERS_ROWS.
// `--only-groups` looks at the procedures and rows of the named contract groups only.
//
// It also reads `packages/server/src` and `packages/server-admin/src`, whatever the groups, for who
// reacts to a saved record (docs/HOWTO.md, "Tell the assistant that something reacts to a save"):
// the assistant saves without asking only where nothing does. It fails for:
//   8. a file that reads record events and does not call `registerRecordReaction` at module level.
//      Reading them is a topic of `onEvent` or a key of `outboxHandlers` that starts with `record.`,
//      is one of FOLLOWS_SAVE or is a wildcard over them, or a text in code that names such an event;
//   9. a topic that cannot be resolved to a text, in a file that does not register. A constant is
//      followed in its file and through relative and `@erp/*` imports; a call, a template with a
//      part in it, or `onEvent`, `registerOutboxHandlers`, `outboxHandlers` or `processOutbox`
//      under another name is not;
//  10. a file that registers and is not imported by `packages/server/src/assistant/index.ts`;
//  11. a file of another package or app, outside its tests, that takes events at all (it imports
//      `onEvent`, `registerOutboxHandlers`, `outboxHandlers` or `processOutbox`): only the server
//      can register, so only the server takes them. `packages/jobs` and `packages/db`, which define
//      them, may;
//  12. a file that registers a constant no (`async () => false`) and is not in NEVER_REACTS with
//      exactly the topics it takes: its no is an answer about these readers and about no other, so
//      a reader added there, for the same topic too, is looked at again.
// A job that polls saved records on a schedule cannot be seen here; the HOWTO says it registers.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { codeExtensions, finish, read, repoRoot, sourceFiles } from './lib.mjs';

/** The rows of class `write`: they can be saved without a question, so the list is closed. */
const WRITE_ROWS = [
  'records.create',
  'records.update',
  'print.render',
  'print.outputAttach',
  'reports.export',
  'notifications.archive',
  'notifications.markRead',
  'notifications.prefsSet',
  'inbox.leads.markRead',
  'personal.layout.change',
  'personal.layout.undo',
  'personal.layout.reset',
];
/** The rows a permit can cover. */
const COVERS_ROWS = ['records.create', 'records.update'];
/** What the last part of a path starts with when the action is asked every time. */
const ASKING_NAMES = ['remove', 'delete', 'send', 'publish', 'rollback', 'invite', 'pay', 'post'];

const CONTRACT = 'packages/api-contract/src/index.ts';
const RULES = 'packages/server/src/assistant/rules';
const HOWTO = 'docs/HOWTO.md "Tell the assistant about a new procedure"';
const REACTIONS = 'packages/server/src/assistant/index.ts';
/** Where the readers of record events live. */
const READER_DIRS = ['packages/server/src', 'packages/server-admin/src'];
/**
 * The files that say no whatever is saved, each with every topic it takes that follows a save, once
 * per reader. A new line or topic needs an independent review of what the reader does.
 */
const NEVER_REACTS = {
  // Writes the links of a deleted record; a deletion is never saved without asking.
  'packages/server/src/jobs/record-jobs.ts': ['record.deleted'],
  // Empties a deleted record out of the outcomes of the websites (TWS1); as above.
  'packages/server/src/sites/jobs.ts': ['record.deleted'],
  // Empties a deleted record out of what strangers sent to the websites (TWS8); as above.
  'packages/server/src/sites/entries/clean-job.ts': ['record.deleted'],
  // Write computed values and totals, which nobody is told of, without a version or a record event.
  'packages/server/src/jobs/formula-recompute.ts': ['formula.values.changed', 'record.*'],
  'packages/server/src/jobs/totals-check.ts': [],
  'packages/server/src/jobs/totals-sync.ts': [],
};
/** The packages that define how events are taken. */
const EVENT_HOMES = ['packages/jobs', 'packages/db'];
/** The folders of a package or app that no process of the product runs. */
const NOT_RUN = ['test', 'e2e'];
/** The one file that may call `processOutbox`, which delivers events past the registered jobs. */
const OUTBOX_HOME = 'packages/server/src/cron.ts';
const REACTIONS_HOWTO = 'docs/HOWTO.md "Tell the assistant that something reacts to a save"';

const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith('--')) ?? repoRoot;
const only = args
  .find((a) => a.startsWith('--only-groups='))
  ?.slice('--only-groups='.length)
  .split(',')
  .map((g) => g.trim())
  .filter((g) => g !== '');
const errors = [];
if (only?.length === 0) errors.push('--only-groups names no group');

const groupOf = (path) => path.split('.')[0];
const wanted = (path) => only === undefined || only.includes(groupOf(path));

const isProcedure = (x) =>
  (typeof x === 'object' || typeof x === 'function') &&
  x !== null &&
  typeof x['~orpc'] === 'object' &&
  x['~orpc'] !== null &&
  'meta' in x['~orpc'];

/** Path to meta of every procedure below `node`. */
function procedures(node, path = [], out = new Map()) {
  if (isProcedure(node)) out.set(path.join('.'), node['~orpc'].meta ?? {});
  else if (typeof node === 'object' && node !== null) {
    for (const key of Object.keys(node)) procedures(node[key], [...path, key], out);
  } else errors.push(`${CONTRACT}: ${path.join('.')} is neither a procedure nor a router`);
  return out;
}

async function load(rel) {
  try {
    return await tsImport(pathToFileURL(join(root, rel)).href, import.meta.url);
  } catch (e) {
    errors.push(`${rel} does not load: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/** The findings of one row against the meta of its procedure. */
function judge(path, rule, meta) {
  const effect = meta.effect ?? 'change';
  const shown =
    meta.effect === undefined ? 'no effect, which counts as change' : `effect ${effect}`;
  const at = `in ${RULES}/${groupOf(path)}.ts`;
  const say = (text) => errors.push(`${path}: ${text}`);

  if (rule.class === 'read' && effect !== 'read') {
    say(`class read ${at}, but the procedure has ${shown}`);
  }
  if (rule.class === 'read' || rule.class === 'write') {
    const last = path.slice(path.lastIndexOf('.') + 1);
    const prefix = ASKING_NAMES.find((name) => last.startsWith(name));
    const reasons = [];
    if (prefix !== undefined) reasons.push(`its name starts with "${prefix}"`);
    if (meta.grant !== undefined && effect !== 'read') reasons.push(`it has a grant and ${shown}`);
    if (effect === 'spend') reasons.push('it spends money');
    if (reasons.length > 0) {
      say(`class ${rule.class} ${at}, but ${reasons.join(' and ')}: always or never`);
    }
  }
  if (rule.class === 'never' && (typeof rule.why !== 'string' || rule.why.trim() === '')) {
    say(`class never ${at} without why`);
  }
  if (rule.class !== 'never') {
    if (meta.scope !== 'tenant') {
      say(`class ${rule.class} ${at}, but the procedure is of scope ${meta.scope}: only never`);
    }
    if (meta.access === 'lazy') {
      say(`class ${rule.class} ${at}, but the procedure has access lazy: only never`);
    }
  }
  if (rule.class === 'write' && !WRITE_ROWS.includes(path)) {
    say(
      `class write ${at}, but it is not in WRITE_ROWS of tools/checks/assistant-actions.mjs: a new one is added there with an independent review, because it can be saved without a question`,
    );
  }
  if (rule.covers !== undefined && !COVERS_ROWS.includes(path)) {
    say(`covers ${at}: only ${COVERS_ROWS.join(' and ')} can be covered by a permit`);
  }
}

let checked = 0;
const missing = [CONTRACT, `${RULES}/index.ts`].filter((rel) => !existsSync(join(root, rel)));
for (const rel of missing) errors.push(`${rel} is missing`);
if (missing.length === 0) {
  const api = await load(CONTRACT);
  const own = await load(`${RULES}/index.ts`);
  if (api && (typeof api.contract !== 'object' || api.contract === null)) {
    errors.push(`${CONTRACT} exports no contract`);
  } else if (own && typeof own.allRules !== 'function') {
    errors.push(`${RULES}/index.ts exports no allRules`);
  } else if (api && own) {
    const all = procedures(api.contract);
    const rules = own.allRules();
    const groups = new Set([...all.keys(), ...rules.keys()].map(groupOf));
    for (const group of only ?? []) {
      if (!groups.has(group)) errors.push(`--only-groups: there is no contract group ${group}`);
    }
    for (const [path, meta] of all) {
      if (!wanted(path)) continue;
      checked++;
      const rule = rules.get(path);
      if (rule) judge(path, rule, meta);
      else {
        errors.push(
          `${path}: the procedure has no row: add it in ${RULES}/${groupOf(path)}.ts, imported by index.ts there (${HOWTO})`,
        );
      }
    }
    for (const path of rules.keys()) {
      if (wanted(path) && !all.has(path)) {
        errors.push(
          `${path}: the row in ${RULES}/${groupOf(path)}.ts has no procedure in the contract: remove or rename it`,
        );
      }
    }
  }
}

// ---------- who reacts to a saved record ----------

/** A text in code that names a record event of a save, a wildcard over them or their prefix. */
const EVENT_TEXT =
  /record\.(created|updated)\b|\brecord\.[*%]|^record\.$|\bformula\.values\.changed\b/;
/** Files without any of these words have nothing to look at. */
const EVENT_WORDS =
  /record\.|formula\.values|onEvent|outboxHandlers|registerOutboxHandlers|processOutbox|registerRecordReaction/;
const REGISTER = 'registerRecordReaction';
/** What this check knows by its name, so none of them may be imported under another one. */
const KNOWN_NAMES = ['onEvent', 'registerOutboxHandlers', 'outboxHandlers', 'processOutbox'];

/** Topics that are no `record.` event and are written because a record was saved. */
const FOLLOWS_SAVE = ['formula.values.changed'];

/** Whether a topic, exact or with a wildcard, takes events of records or what follows a save. */
function takesRecords(topic) {
  if (topic.startsWith('record.') || FOLLOWS_SAVE.includes(topic)) return true;
  const star = topic.indexOf('*');
  if (star === -1) return false;
  const prefix = topic.slice(0, star);
  return prefix === '.' || ['record.', ...FOLLOWS_SAVE].some((each) => each.startsWith(prefix));
}

let parseSync;
const parsed = new Map();
/** The syntax tree of a file (swc); null when it cannot be read, which is an error. */
function treeOf(rel) {
  if (!parsed.has(rel)) {
    let body = null;
    try {
      parseSync ??= createRequire(import.meta.url)('@swc/core').parseSync;
      body = parseSync(read(root, rel), { syntax: 'typescript', tsx: rel.endsWith('x') }).body;
    } catch (e) {
      errors.push(`${rel}: cannot be parsed (${String(e?.message ?? e).split('\n')[0]})`);
    }
    parsed.set(rel, body);
  }
  return parsed.get(rel);
}

/** Calls `visit` for every node below `node`; a node for which it answers false is not entered. */
function walk(node, visit) {
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit);
  } else if (typeof node === 'object' && node !== null) {
    if (typeof node.type === 'string' && visit(node) === false) return;
    for (const key of Object.keys(node)) if (key !== 'span') walk(node[key], visit);
  }
}

/** The file a module name means, relative to the root; null for a package outside the repository. */
function moduleFile(from, name) {
  let file = null;
  if (name.startsWith('.')) file = normalize(join(dirname(from), name));
  const own = /^@erp\/([^/]+)(\/.+)?$/.exec(name);
  if (own) {
    const manifest = `packages/${own[1]}/package.json`;
    if (!existsSync(join(root, manifest))) return null;
    const entry = JSON.parse(read(root, manifest)).exports?.[`.${own[2] ?? ''}`];
    const target = typeof entry === 'string' ? entry : (entry?.import ?? entry?.default);
    if (typeof target === 'string') file = normalize(join(`packages/${own[1]}`, target));
  }
  return file !== null && existsSync(join(root, file)) ? file : null;
}

/** An expression without the wrappers that change no value (`as const`, a type, brackets). */
function bare(node) {
  const wrappers = [
    'TsConstAssertion',
    'TsAsExpression',
    'TsSatisfiesExpression',
    'TsNonNullExpression',
    'ParenthesisExpression',
  ];
  let inner = node;
  while (wrappers.includes(inner?.type)) inner = inner.expression;
  return inner;
}

/** What the name means in the file: `{ init }` of its one `const`, `{ from, name }` or null. */
function declared(rel, name) {
  const tree = treeOf(rel) ?? [];
  let bindings = 0;
  let found = null;
  walk(tree, (node) => {
    // Only an identifier that declares a name (a variable, a parameter) has a type annotation.
    if (node.type === 'Identifier' && 'typeAnnotation' in node && node.value === name) bindings++;
    if (node.type === 'VariableDeclaration' && node.kind === 'const') {
      const own = node.declarations.find((d) => d.id.type === 'Identifier' && d.id.value === name);
      if (own?.init) found = { init: own.init };
    }
    if (node.type === 'ImportDeclaration') {
      const own = node.specifiers.find((s) => s.local.value === name);
      if (own) bindings++;
      if (own?.type === 'ImportSpecifier') {
        found = { from: node.source.value, name: own.imported?.value ?? name };
      }
    }
  });
  // Declared twice (a parameter of the same name): which one is meant is not worked out.
  return bindings === 1 ? found : null;
}

/** The text of an expression in a file; null when it is not a constant one. */
function textOf(rel, node, seen = new Set()) {
  const inner = bare(node);
  if (inner?.type === 'StringLiteral') return inner.value;
  if (inner?.type === 'TemplateLiteral' && inner.expressions.length === 0) {
    return inner.quasis[0].cooked ?? null;
  }
  return inner?.type === 'Identifier' ? textOfName(rel, inner.value, seen) : null;
}

function textOfName(rel, name, seen) {
  const key = `${rel} ${name}`;
  if (seen.has(key)) return null;
  seen.add(key);
  const own = declared(rel, name);
  if (own?.init) return textOf(rel, own.init, seen);
  return own?.from === undefined ? null : textOfExport(rel, own.from, own.name, seen);
}

/** The text of the `const` that the module `from`, imported in `rel`, exports as `name`. */
function textOfExport(rel, from, name, seen) {
  const file = moduleFile(rel, from);
  if (file === null || seen.has(`${file} export ${name}`)) return null;
  seen.add(`${file} export ${name}`);
  const stars = [];
  for (const node of treeOf(file) ?? []) {
    if (node.type === 'ExportDeclaration') {
      const names = (node.declaration.declarations ?? []).map((d) => d.id.value);
      if (names.includes(name)) return textOfName(file, name, seen);
    } else if (node.type === 'ExportNamedDeclaration') {
      const own = node.specifiers.find((s) => (s.exported ?? s.orig)?.value === name);
      if (own?.type !== 'ExportSpecifier') continue;
      return node.source
        ? textOfExport(file, node.source.value, own.orig.value, seen)
        : textOfName(file, own.orig.value, seen);
    } else if (node.type === 'ExportAllDeclaration') stars.push(node.source.value);
  }
  for (const star of stars) {
    const text = textOfExport(file, star, name, seen);
    if (text !== null) return text;
  }
  return null;
}

/** The files `assistant/index.ts` loads: its imports and exports that are not of types only. */
function loadedByAssistant() {
  const files = new Set();
  if (!existsSync(join(root, REACTIONS))) return files;
  for (const node of treeOf(REACTIONS) ?? []) {
    if (!node.source || node.typeOnly) continue;
    const names = node.specifiers ?? [];
    if (names.length > 0 && names.every((s) => s.isTypeOnly)) continue;
    const file = moduleFile(REACTIONS, node.source.value);
    if (file !== null) files.add(file);
  }
  return files;
}

/** The last name of what is called: `onEvent` of `onEvent(…)`, `jobs.onEvent(…)`, `jobs?.onEvent(…)`. */
function calledName(callee) {
  const inner = bare(callee?.type === 'OptionalChainingExpression' ? callee.base : callee);
  if (inner?.type === 'MemberExpression') return inner.property?.value;
  return inner?.type === 'Identifier' ? inner.value : undefined;
}

/** Whether a function answers `false` whatever it is asked: `async () => false`. */
function saysNo(rel, node) {
  const inner = bare(node);
  if (inner?.type === 'Identifier') {
    const own = declared(rel, inner.value);
    return own?.init ? saysNo(rel, own.init) : false;
  }
  if (!['ArrowFunctionExpression', 'FunctionExpression'].includes(inner?.type)) return false;
  const { body } = inner;
  // A body in braces with nothing but `return false`, or the expression itself.
  const [only, more] = body?.stmts ?? [];
  const answer = body?.stmts ? (more ? null : bare(only?.argument)) : bare(body);
  return answer?.type === 'BooleanLiteral' && answer.value === false;
}

/** What a file does with events: `reads` (what it takes), `unknown` (topics not resolved). */
function readerOf(rel, tree) {
  const reads = new Set();
  const unknown = new Set();
  /** Every topic taken that follows a save, once per reader. */
  const takes = [];
  /** Calls of `registerRecordReaction`, and those of them that run when the file is loaded. */
  let calls = 0;
  const registrations = tree.filter(
    (node) =>
      node.type === 'ExpressionStatement' &&
      node.expression.type === 'CallExpression' &&
      calledName(node.expression.callee) === REGISTER,
  );
  const atLoad = registrations.length;
  const never = registrations.some((node) => saysNo(rel, node.expression.arguments[1]?.expression));

  const take = (text, where) => {
    if (!takesRecords(text)) return;
    takes.push(text);
    reads.add(`${where} "${text}"`);
  };
  const topic = (node, where) => {
    const text = textOf(rel, node);
    if (text === null) unknown.add(where);
    else take(text, where);
  };
  /** The keys of a map of handlers by topic. */
  const handlers = (node, where) => {
    const inner = bare(node);
    if (inner?.type === 'Identifier') {
      if (inner.value === 'outboxHandlers') return;
      const own = declared(rel, inner.value);
      if (own?.init && bare(own.init).type === 'ObjectExpression') handlers(own.init, where);
      else unknown.add(where);
      return;
    }
    if (inner?.type !== 'ObjectExpression') {
      unknown.add(where);
      return;
    }
    for (const property of inner.properties) {
      if (property.type === 'SpreadElement') handlers(property.arguments, where);
      else if (property.key?.type === 'Computed') topic(property.key.expression, `${where} key`);
      else {
        take(String((property.key ?? property).value), `${where} key`);
      }
    }
  };
  const isHandlers = (node) => {
    const inner = bare(node);
    const name = inner?.type === 'MemberExpression' ? inner.property : inner;
    return name?.type === 'Identifier' && name.value === 'outboxHandlers';
  };

  const visit = (node) => {
    if (node.type === 'ImportDeclaration') {
      for (const { imported, local } of node.specifiers) {
        if (!imported || imported.value === local.value) continue;
        if (KNOWN_NAMES.includes(imported.value)) {
          unknown.add(`${imported.value} under the name ${local.value}`);
        }
        if (imported.value === REGISTER) {
          errors.push(`${rel}: imports ${REGISTER} under another name: call it by its own`);
        }
      }
      return false;
    }
    if (node.type === 'StringLiteral' || node.type === 'TemplateElement') {
      const text = node.type === 'StringLiteral' ? node.value : (node.cooked ?? node.raw);
      const named = EVENT_TEXT.exec(text);
      if (named) reads.add(`the text "${named[0]}"`);
    }
    if (node.type === 'CallExpression') {
      const name = calledName(node.callee);
      const values = node.arguments.map((a) => (a.spread ? null : a.expression));
      if (name === REGISTER) calls++;
      if (name === 'onEvent') {
        topic(values[0], 'onEvent');
        // Not the callee: the name anywhere else is `onEvent` given away.
        walk(node.arguments, visit);
        return false;
      }
      if (name === 'registerOutboxHandlers') {
        handlers(values[0], 'registerOutboxHandlers');
        walk(node.arguments, visit);
        return false;
      }
      if (name === 'assign' && isHandlers(values[0])) {
        for (const more of values.slice(1)) handlers(more, 'outboxHandlers');
      }
    }
    if (node.value === 'onEvent' || node.value === 'registerOutboxHandlers') {
      unknown.add(`${node.value} not called by its name`);
    }
    if (node.type === 'Identifier' && node.value === 'processOutbox' && rel !== OUTBOX_HOME) {
      unknown.add('processOutbox');
    }
    if (node.type === 'VariableDeclarator' && isHandlers(node.id) && node.init) {
      handlers(node.init, 'outboxHandlers');
    }
    if (node.type === 'VariableDeclarator' && !isHandlers(node.id) && isHandlers(node.init)) {
      unknown.add('outboxHandlers under another name');
    }
    if (node.type === 'AssignmentExpression') {
      const { object, property } = bare(node.left) ?? {};
      if (isHandlers(node.left)) handlers(node.right, 'outboxHandlers');
      else if (object && isHandlers(object)) {
        if (property.type === 'Computed') topic(property.expression, 'outboxHandlers key');
        else take(property.value, 'outboxHandlers key');
      }
    }
    return true;
  };
  walk(tree, visit);
  return {
    reads: [...reads].sort(),
    unknown: [...unknown].sort(),
    takes: takes.sort(),
    calls,
    atLoad,
    never,
  };
}

let registering = 0;
const loaded = loadedByAssistant();
const outside = (rel) =>
  !READER_DIRS.some((d) => `${rel}/`.startsWith(`${d}/`) || d.startsWith(rel));
for (const rel of sourceFiles(root, { skip: outside, extensions: codeExtensions })) {
  if (!EVENT_WORDS.test(read(root, rel))) continue;
  const tree = treeOf(rel);
  if (tree === null) continue;
  const { reads, unknown, takes, calls, atLoad, never } = readerOf(rel, tree);
  if (calls > atLoad) {
    errors.push(
      `${rel}: calls ${REGISTER} inside another call or function: call it at module level`,
    );
  }
  if (atLoad > 0) {
    registering++;
    if (!loaded.has(rel)) {
      errors.push(
        `${rel}: calls ${REGISTER} but is not imported by ${REACTIONS} (${REACTIONS_HOWTO})`,
      );
    }
    const known = Object.hasOwn(NEVER_REACTS, rel) ? NEVER_REACTS[rel].join(', ') : null;
    const now = [...takes, ...unknown.map((where) => `${where}, not resolved`)].join(', ');
    if (never && known !== now) {
      errors.push(
        `${rel}: answers no whatever is saved and takes ${now || 'no event'}, but NEVER_REACTS says ${known === null ? 'nothing of it' : known || 'no event'} (${REACTIONS_HOWTO})`,
      );
    }
    continue;
  }
  if (reads.length > 0) {
    errors.push(
      `${rel}: reads record events (${reads.join(', ')}) and does not call ${REGISTER} (${REACTIONS_HOWTO})`,
    );
  }
  for (const where of unknown) {
    errors.push(
      `${rel}: ${where}: the topic cannot be resolved to a text: name the topic as a constant text, or register (${REACTIONS_HOWTO})`,
    );
  }
}

/**
 * Whether a file or folder may hold code of a package or app that is no reader's place: all but its
 * tests, for the processes start in `apps/<name>/server`, outside `src`.
 */
const elsewhere = (rel) => {
  const [top, name, part] = rel.split('/');
  if (top !== 'packages' && top !== 'apps') return false;
  return !EVENT_HOMES.includes(`${top}/${name}`) && !NOT_RUN.includes(part);
};
const skipHere = (rel) => !elsewhere(rel) || !outside(rel);
for (const rel of sourceFiles(root, { skip: skipHere, extensions: codeExtensions })) {
  const text = read(root, rel);
  if (!KNOWN_NAMES.some((name) => text.includes(name))) continue;
  // Only names of the repository's packages: `onEvent` is also a name of a component's member.
  const named = new Set();
  for (const node of treeOf(rel) ?? []) {
    if (!node.source?.value.startsWith('@erp/')) continue;
    for (const { type, imported, orig, local } of node.specifiers ?? []) {
      const name = (imported ?? orig ?? local)?.value;
      if (KNOWN_NAMES.includes(name)) named.add(name);
      // A whole package under one name: what is taken of it is not worked out.
      if (/Namespace/.test(type) && node.source.value === '@erp/jobs') named.add('@erp/jobs');
    }
  }
  if (named.size > 0) {
    errors.push(
      `${rel}: takes events (${[...named].sort().join(', ')}) outside ${READER_DIRS.join(' and ')}, where nothing registers who reacts to a save (${REACTIONS_HOWTO})`,
    );
  }
}

finish(
  'assistant-actions',
  errors.sort(),
  `${checked} procedures have a row${only === undefined ? '' : ` (groups ${only.join(', ')})`}, ${registering} files say whether they react to a save`,
);
