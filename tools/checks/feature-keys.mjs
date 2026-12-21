// Every procedure of the three API contracts (tenant, staff, portal) and every registered block names a feature key that
// exists in FEATURES (packages/config/src/features.ts; docs/ARCHITECTURE.md sections 9 and 10).
// Procedures: the contracts are loaded (through tsx) and every procedure's `meta.feature` is read.
// Blocks: block definitions are found in the source, written as an object literal in one of these
// forms, and must hold `feature: '<key>'` as a string literal at their top level:
//   defineBlock({ ... })                  registry.register({ ... }) (any `...Registry` receiver)
//   const x: BlockDefinition<S> = { ... }  const x = { ... } satisfies BlockDefinition<S>
// Print definitions (`@erp/print/walk`) are found as `definePrint({ ... })` and
// `definePrint<S>({ ... })` and get the same verdict; the declaration `function definePrint<S>(def
// ...)` is not a call with an object literal and does not count.
// Test files (`test/` folders, `*.test.*`) register nothing and are not scanned.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { codeExtensions, finish, lineOf, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();
const errors = [];
const FEATURE_PATTERN = /^[a-z][a-z0-9_.]{0,39}$/;

async function load(rel) {
  const file = join(root, rel);
  if (!existsSync(file)) {
    errors.push(`${rel} is missing`);
    return null;
  }
  try {
    return await tsImport(pathToFileURL(file).href, import.meta.url);
  } catch (e) {
    errors.push(`${rel} does not load: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

// ---------- FEATURES ----------

const featuresModule = await load('packages/config/src/features.ts');
const keys = new Set();
if (featuresModule) {
  const list = featuresModule.FEATURES;
  if (!Array.isArray(list) || list.length === 0) {
    errors.push('packages/config/src/features.ts exports no FEATURES list');
  } else {
    for (const f of list) {
      const key = f?.key;
      if (typeof key !== 'string' || !FEATURE_PATTERN.test(key)) {
        errors.push(`FEATURES: invalid key ${JSON.stringify(key)}`);
      } else if (keys.has(key)) errors.push(`FEATURES: key "${key}" is listed twice`);
      else keys.add(key);
      if (typeof f?.description !== 'string' || f.description.trim() === '') {
        errors.push(`FEATURES: key ${JSON.stringify(key)} has no description`);
      }
    }
  }
}

const verdict = (where, feature) => {
  if (feature === undefined || feature === null || feature === '') {
    return `${where}: names no feature key`;
  }
  if (typeof feature !== 'string' || !keys.has(feature)) {
    return `${where}: feature key ${JSON.stringify(feature)} is not in FEATURES`;
  }
  return null;
};

// ---------- procedures of the API contracts ----------

const isProcedure = (x) =>
  (typeof x === 'object' || typeof x === 'function') &&
  x !== null &&
  typeof x['~orpc'] === 'object' &&
  x['~orpc'] !== null &&
  'meta' in x['~orpc'];

let procedures = 0;
function walk(rel, node, path) {
  if (isProcedure(node)) {
    procedures++;
    const e = verdict(`${rel} procedure ${path.join('.')}`, node['~orpc'].meta?.feature);
    if (e) errors.push(e);
    return;
  }
  if (typeof node !== 'object' || node === null || Array.isArray(node)) {
    errors.push(`${rel}: ${path.join('.') || 'the contract'} is neither a procedure nor a router`);
    return;
  }
  for (const key of Object.keys(node).sort()) walk(rel, node[key], [...path, key]);
}

const contracts = [
  // The tenant contract must exist; the staff contract is checked once it exports one.
  { rel: 'packages/api-contract/src/index.ts', names: ['contract'], required: true },
  { rel: 'packages/api-contract-admin/src/index.ts', names: ['adminContract', 'contract'] },
  // The portal contract is exported by the same module as the tenant contract.
  { rel: 'packages/api-contract/src/index.ts', names: ['portalContract'] },
];
for (const c of contracts) {
  if (!c.required && !existsSync(join(root, c.rel))) continue;
  const mod = await load(c.rel);
  if (!mod) continue;
  const name = c.names.find((n) => mod[n] !== undefined);
  if (!name) {
    if (c.required) errors.push(`${c.rel} exports no ${c.names.join(' or ')}`);
    continue;
  }
  walk(c.rel, mod[name], []);
}

// ---------- registered blocks ----------

// The text with comments blanked and the contents of strings and templates replaced by spaces
// (quotes kept), so braces and keys are found only in code. Positions are unchanged.
function mask(text) {
  const out = text.split('');
  let i = 0;
  const blank = (from, to) => {
    for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (c === '/' && n === '/') {
      const end = text.indexOf('\n', i);
      const stop = end < 0 ? text.length : end;
      blank(i, stop);
      i = stop;
    } else if (c === '/' && n === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (c === "'" || c === '"' || c === '`') {
      let k = i + 1;
      while (k < text.length && text[k] !== c) k += text[k] === '\\' ? 2 : 1;
      blank(i + 1, Math.min(k, text.length));
      i = k + 1;
    } else i++;
  }
  return out.join('');
}

/** The index of the brace that closes the one at `open`, or -1. */
function closing(masked, open) {
  let depth = 0;
  for (let k = open; k < masked.length; k++) {
    if (masked[k] === '{') depth++;
    else if (masked[k] === '}' && --depth === 0) return k;
  }
  return -1;
}
/** The index of the brace that opens the one at `close`, or -1. */
function opening(masked, close) {
  let depth = 0;
  for (let k = close; k >= 0; k--) {
    if (masked[k] === '}') depth++;
    else if (masked[k] === '{' && --depth === 0) return k;
  }
  return -1;
}

/** The string value of the top-level key `name` of the object literal at [open, close]. */
function topLevel(text, masked, open, close, name) {
  let depth = 0;
  const re = new RegExp(`^${name}\\s*:\\s*`);
  for (let k = open; k <= close; k++) {
    const c = masked[k];
    if (c === '{' || c === '[' || c === '(') depth++;
    else if (c === '}' || c === ']' || c === ')') depth--;
    else if (depth === 1 && /[A-Za-z_$]/.test(c) && !/[\w$.]/.test(masked[k - 1] ?? '')) {
      const m = re.exec(masked.slice(k, k + 80));
      if (!m) continue;
      const at = k + m[0].length;
      const quote = text[at];
      if (quote !== "'" && quote !== '"') return { found: true, value: undefined };
      const end = text.indexOf(quote, at + 1);
      return { found: true, value: text.slice(at + 1, end) };
    }
  }
  return { found: false };
}

const forward = [
  /\bdefineBlock\s*(?:<[^>(]*>)?\s*\(\s*\{/g,
  /\bdefinePrint\s*(?:<[^>(]*>)?\s*\(\s*\{/g,
  /\b\w*[Rr]egistry\s*\.register\s*\(\s*\{/g,
  /:\s*BlockDefinition\b[^=;{}]*=\s*\{/g,
];
const testFile = (rel) => /(^|\/)test\//.test(rel) || /\.test\.[cm]?[jt]sx?$/.test(rel);
let blocks = 0;
for (const rel of sourceFiles(root, { extensions: codeExtensions })) {
  if (testFile(rel) || rel.endsWith('.d.ts')) continue;
  const text = read(root, rel);
  if (!/defineBlock|definePrint|register|BlockDefinition/.test(text)) continue;
  const masked = mask(text);
  const objects = [];
  for (const re of forward) {
    for (const m of masked.matchAll(re)) {
      const open = m.index + m[0].length - 1;
      objects.push([open, closing(masked, open)]);
    }
  }
  for (const m of masked.matchAll(/\}\s*satisfies\s+BlockDefinition\b/g)) {
    objects.push([opening(masked, m.index), m.index]);
  }
  for (const [open, close] of objects) {
    if (open < 0 || close < 0) continue;
    blocks++;
    const type = topLevel(text, masked, open, close, 'type');
    const name = type.value ? `block "${type.value}"` : 'block';
    const where = `${rel}:${lineOf(text, open)} ${name}`;
    const feature = topLevel(text, masked, open, close, 'feature');
    if (feature.found && feature.value === undefined) {
      errors.push(`${where}: feature must be a string literal naming a key of FEATURES`);
    } else {
      const e = verdict(where, feature.value);
      if (e) errors.push(e);
    }
  }
}

finish(
  'feature-keys',
  errors,
  `${keys.size} feature keys, ${procedures} procedures, ${blocks} blocks`,
);
