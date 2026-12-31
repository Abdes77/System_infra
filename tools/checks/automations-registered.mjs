// Every automation is accounted for (track TSI1): a file that asks a model and a schedule are
// either part of a registered automation or stand, with a reason, in
// packages/server/src/automations/exceptions.json. So nobody adds an automation that the versions
// do not know about. Read: the .ts and .tsx files of apps/ and packages/, without the test folders
// (lib.mjs, isTestPath), *.test.*, packages/server/src/adapters/ (where the model functions are
// defined) and packages/automations. The files are parsed with swc, so comments and strings
// do not count.
//
// A file asks a model when it names `askModel`, `askText`, `runModelSteps` or `inboxModelTurn`
// anywhere in code: an import (also under an alias), a re-export, a namespace member, a value handed
// on. A schedule is a call of `defineSchedule`; its name is `name:`, else `job:`, a string or an
// imported `export const X = '…'`. A name that cannot be read (a helper's parameter, a built
// string, a spread) is an error, and so is `defineSchedule` handed on or renamed for others.
//
// What this check does not see, and a reviewer has to:
// - a name reached through a string or built at run time: `model['askModel']`, `model['ask' + x]`,
//   or a namespace (`import * as model`) handed on whole;
// - a new wrapper or a re-export under another name: the file that makes it is reported, the files
//   that use the new name are not;
// - a model asked without these four names, such as `generateText` of the AI SDK used directly;
// - work that runs by itself without `defineSchedule`: a job that queues itself again, a timer, the
//   fleet tick;
// - whether the `registerAutomation` beside a registered file is the one of that key, and whether
//   the file's request really goes through the version.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, posix } from 'node:path';
import { finish, isTestPath, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();
const LIST = 'packages/server/src/automations/exceptions.json';
const MODEL_CALLS = new Set(['askModel', 'askText', 'runModelSteps', 'inboxModelTurn']);
const WORDS =
  /askModel|askText|runModelSteps|inboxModelTurn|defineSchedule|defineAutomation|registerAutomation/;
const TRACK = /^[A-Z][A-Z0-9]+$/;
const REASON_MIN = 20;
const WHAT_TO_DO = `register it (docs/HOWTO.md, "Make an automation improvable") or add a line with a reason to ${LIST}`;
const HOW_TO_WRITE =
  "write `defineSchedule({ name: X, ... })` directly, X a string or an imported `export const X = '…'`";

const errors = [];
const files = sourceFiles(root, {
  extensions: ['.ts', '.tsx'],
  skip: (rel) =>
    isTestPath(rel) ||
    /\.test\.[^/]*$/.test(rel) ||
    rel === 'packages/server/src/adapters' ||
    rel === 'packages/automations',
});
const texts = new Map(files.map((rel) => [rel, read(root, rel)]));

const require = createRequire(import.meta.url);
const { parseSync } = require('@swc/core');

// The statements of a file and the line of a node in it; a file that cannot be parsed is an error.
// swc counts bytes on over every file it parsed: the added `;` gives this file's first one.
const parsed = new Map();
function parse(rel) {
  let file = parsed.get(rel);
  if (file) return file;
  const text = `;${texts.get(rel).replace(/^#!/, '//')}`;
  file = { body: [], line: () => 1 };
  try {
    const module = parseSync(text, { syntax: 'typescript', tsx: rel.endsWith('.tsx') });
    const base = module.body[0].span.start;
    const bytes = Buffer.from(text);
    file = {
      body: module.body,
      line: (node) =>
        bytes
          .subarray(0, node.span.start - base)
          .toString()
          .split('\n').length,
    };
  } catch (e) {
    errors.push(`${rel}: cannot be parsed (${String(e.message ?? e).split('\n')[0]})`);
  }
  parsed.set(rel, file);
  return file;
}

// Every node below `node` with its parent, the member it stands in, and the names that functions,
// blocks and loops around it declare (the top level of the file is not among them).
function walk(node, visit, parent = null, member = '', local = new Set()) {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit, parent, member, local);
    return;
  }
  if (!node || typeof node !== 'object') return;
  // An argument or an array element is `{ spread, expression }`, the function of a class method
  // `{ params, body }`: no node of its own.
  const typed = typeof node.type === 'string';
  if (typed) visit(node, parent, member, local);
  const bound = [
    node.params,
    node.param,
    declared(node.init),
    declared(node.left),
    ...(node.type === 'BlockStatement' ? node.stmts.map(declared) : []),
    ...(node.type === 'SwitchStatement'
      ? node.cases.flatMap((c) => c.consequent.map(declared))
      : []),
  ];
  const names = namesIn(bound);
  const inner = names.length > 0 ? new Set([...local, ...names]) : local;
  for (const [key, child] of Object.entries(node)) {
    if (key === 'span') continue;
    if (typed) walk(child, visit, node, key, inner);
    else walk(child, visit, parent, member, inner);
  }
}

const declared = (node) =>
  node?.type === 'VariableDeclaration' ? node.declarations.map((d) => d.id) : null;

// Every identifier in some patterns. More than they bind (a default value), which only makes a
// name unreadable.
function namesIn(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'Identifier') out.push(node.value);
  else for (const [key, child] of Object.entries(node)) if (key !== 'span') namesIn(child, out);
  return out;
}

const WRAPPERS = new Set([
  'TsAsExpression',
  'TsConstAssertion',
  'TsSatisfiesExpression',
  'TsNonNullExpression',
  'ParenthesisExpression',
]);
const unwrap = (node) => (WRAPPERS.has(node?.type) ? unwrap(node.expression) : node);
const literalText = (node) => {
  const value = unwrap(node);
  if (value?.type === 'StringLiteral') return value.value;
  if (value?.type !== 'TemplateLiteral' || value.expressions.length > 0) return null;
  return value.quasis[0].cooked ?? null;
};

// The top-level `const` statements of a file: name -> { exported, value }.
function constantsOf(rel) {
  const out = new Map();
  for (const statement of parse(rel).body) {
    const exported = statement.type === 'ExportDeclaration';
    const declaration = exported ? statement.declaration : statement;
    if (declaration.type !== 'VariableDeclaration' || declaration.kind !== 'const') continue;
    for (const d of declaration.declarations) {
      if (d.id.type === 'Identifier') out.set(d.id.value, { exported, value: literalText(d.init) });
    }
  }
  return out;
}

// The values of `export const <name> = '…'` in the scanned files.
function exportedValues(name) {
  const values = new Set();
  const declares = new RegExp(`export\\s+const\\s+${name.replace(/\$/g, '\\$')}(?![\\w$])`);
  for (const [rel, text] of texts) {
    if (!declares.test(text)) continue;
    const constant = constantsOf(rel).get(name);
    if (constant?.exported && constant.value !== null) values.add(constant.value);
  }
  return values;
}

// The string an expression stands for: a literal or an exported constant; otherwise null.
function stringOf(rel, node, local) {
  const value = unwrap(node);
  const literal = literalText(value);
  if (literal !== null) return literal;
  if (value?.type !== 'Identifier' || local.has(value.value)) return null;
  const own = constantsOf(rel).get(value.value);
  if (own) return own.exported ? own.value : null;
  for (const statement of parse(rel).body) {
    if (statement.type !== 'ImportDeclaration') continue;
    const specifier = statement.specifiers.find(
      (s) => s.type === 'ImportSpecifier' && s.local.value === value.value,
    );
    if (!specifier) continue;
    const values = exportedValues((specifier.imported ?? specifier.local).value);
    return values.size === 1 ? [...values][0] : null;
  }
  return null;
}

// The value of a property of an object literal; null when a spread could replace it.
function property(object, name) {
  if (object?.type !== 'ObjectExpression') return null;
  if (object.properties.some((p) => p.type === 'SpreadElement')) return null;
  for (const p of object.properties) {
    if (p.type === 'Identifier' && p.value === name) return p;
    if (p.type === 'KeyValueProperty' && p.key.value === name) return p.value;
  }
  return null;
}

const calleeName = (call) => {
  const callee = unwrap(call.callee);
  if (callee.type === 'Identifier') return callee.value;
  return callee.type === 'MemberExpression' ? callee.property.value : null;
};

// Whether an identifier `defineSchedule` (or its alias in the file) only names the function: its
// definition, an import, a type, a key, or the call itself. `callees` are the members that are called.
function namesOnly(parent, member, callees) {
  switch (parent?.type) {
    case 'ImportSpecifier':
    case 'FunctionDeclaration':
    case 'TsTypeQuery':
    case 'TsPropertySignature':
      return true;
    case 'ExportSpecifier':
      return (parent.exported ?? parent.orig).value === 'defineSchedule';
    case 'KeyValueProperty':
      return member === 'key';
    case 'CallExpression':
      return member === 'callee';
    case 'MemberExpression':
      return member === 'property' && callees.has(parent);
    default:
      return false;
  }
}

const callers = new Set();
const schedules = new Map(); // name -> where
const automations = new Set(); // keys of defineAutomation
const registering = new Set(); // folders with a call of registerAutomation

for (const [rel, text] of texts) {
  if (!WORDS.test(text)) continue;
  const { body, line } = parse(rel);
  const aliases = new Set(['defineSchedule']);
  const callees = new Set();
  walk(body, (node) => {
    if (node.type === 'ImportSpecifier' && node.imported?.value === 'defineSchedule') {
      aliases.add(node.local.value);
    }
  });
  walk(body, (node, parent, member, local) => {
    if (node.type === 'Identifier') {
      if (MODEL_CALLS.has(node.value)) callers.add(rel);
      // An alias is a name of this file only: `list.every` and a parameter `every` are not it.
      const isAlias =
        aliases.has(node.value) &&
        !local.has(node.value) &&
        !(parent?.type === 'MemberExpression' && member === 'property');
      if ((node.value === 'defineSchedule' || isAlias) && !namesOnly(parent, member, callees)) {
        errors.push(
          `${rel}:${line(node)}: defineSchedule is handed on or renamed, so its schedules cannot be read; ${HOW_TO_WRITE}`,
        );
      }
    }
    if (node.type !== 'CallExpression') return;
    callees.add(unwrap(node.callee));
    const name = calleeName(node);
    const argument = unwrap(node.arguments[0]?.expression);
    if (name === 'registerAutomation') registering.add(posix.dirname(rel));
    if (name === 'defineAutomation') {
      const key = stringOf(rel, property(argument, 'key'), local);
      if (key !== null) automations.add(key);
    }
    const byAlias = unwrap(node.callee).type === 'Identifier' && !local.has(name);
    if (name !== 'defineSchedule' && !(byAlias && aliases.has(name))) return;
    // A `name:` that cannot be read is an error, also beside a `job:` that can.
    const job = stringOf(rel, property(argument, 'name') ?? property(argument, 'job'), local);
    const where = `${rel}:${line(node)}`;
    if (job === null) {
      errors.push(`${where}: the name of this schedule cannot be read; ${HOW_TO_WRITE}`);
    } else if (schedules.has(job)) {
      errors.push(`${where}: the schedule "${job}" is defined here and at ${schedules.get(job)}`);
    } else schedules.set(job, where);
  });
}

// ---------- the list ----------

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStrings = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string' && x !== '');
const SHAPE = {
  registered: ['key', 'files', 'jobs'],
  callers: ['file', 'reason', 'track'],
  schedules: ['reason', 'jobs', 'track'],
};

let list = {};
if (existsSync(join(root, LIST))) {
  try {
    list = JSON.parse(read(root, LIST));
  } catch (e) {
    errors.push(`${LIST} is not JSON: ${e.message}`);
  }
  if (!isObject(list)) {
    errors.push(`${LIST} is not an object`);
    list = {};
  }
  for (const part of Object.keys(list)) {
    if (!Object.hasOwn(SHAPE, part)) errors.push(`${LIST}: unknown part "${part}"`);
  }
}

function entriesOf(part) {
  const entries = list[part] ?? [];
  if (!Array.isArray(entries)) {
    errors.push(`${LIST}: "${part}" is not a list`);
    return [];
  }
  return entries.flatMap((entry, i) => {
    const where = `${LIST}: ${part}[${i}]`;
    if (!isObject(entry)) {
      errors.push(`${where} is not an object`);
      return [];
    }
    for (const key of Object.keys(entry)) {
      if (!SHAPE[part].includes(key)) errors.push(`${where}: unknown member "${key}"`);
    }
    return [{ entry, where }];
  });
}

const listedFiles = new Set();
const listedJobs = new Set();

function listFile(file, where) {
  if (listedFiles.has(file)) errors.push(`${where}: ${file} is listed twice`);
  else if (!existsSync(join(root, file)))
    errors.push(`${where}: ${file} does not exist; remove the entry`);
  else if (!callers.has(file))
    errors.push(`${where}: ${file} no longer asks a model; remove the entry`);
  listedFiles.add(file);
}
function listJob(job, where) {
  if (listedJobs.has(job)) errors.push(`${where}: the job "${job}" is listed twice`);
  else if (!schedules.has(job))
    errors.push(`${where}: no schedule "${job}" exists; remove the entry`);
  listedJobs.add(job);
}
function strings(value, what, where) {
  if (isStrings(value)) return value;
  errors.push(`${where}: "${what}" must be a list of names`);
  return [];
}
function reasonAndTrack({ reason, track }, where) {
  if (typeof reason !== 'string' || reason.trim().length < REASON_MIN) {
    errors.push(`${where}: a reason of at least ${REASON_MIN} characters is needed`);
  }
  if (track !== undefined && !(typeof track === 'string' && TRACK.test(track))) {
    errors.push(`${where}: "track" must be a track's id, such as TSI5`);
  }
}

const keys = new Set();
for (const { entry, where } of entriesOf('registered')) {
  const { key } = entry;
  const own = strings(entry.files, 'files', where);
  for (const file of own) listFile(file, where);
  for (const job of strings(entry.jobs, 'jobs', where)) listJob(job, where);
  if (keys.has(key)) errors.push(`${where}: the key "${key}" is listed twice`);
  keys.add(key);
  if (!automations.has(key)) errors.push(`${where}: no defineAutomation has the key "${key}"`);
  if (!own.some((file) => registering.has(posix.dirname(file)))) {
    errors.push(`${where}: no file beside those of "${key}" calls registerAutomation`);
  }
}
for (const { entry, where } of entriesOf('callers')) {
  if (typeof entry.file !== 'string' || entry.file === '')
    errors.push(`${where}: "file" is missing`);
  else listFile(entry.file, where);
  reasonAndTrack(entry, where);
}
for (const { entry, where } of entriesOf('schedules')) {
  for (const job of strings(entry.jobs, 'jobs', where)) listJob(job, where);
  reasonAndTrack(entry, where);
}

for (const file of [...callers].sort()) {
  if (!listedFiles.has(file))
    errors.push(`${file}: asks a model and is not accounted for; ${WHAT_TO_DO}`);
}
for (const [job, where] of schedules) {
  if (!listedJobs.has(job))
    errors.push(`${where}: the schedule "${job}" is not accounted for; ${WHAT_TO_DO}`);
}

finish(
  'automations-registered',
  errors,
  `accounted for ${callers.size} files that ask a model and ${schedules.size} schedules`,
);
