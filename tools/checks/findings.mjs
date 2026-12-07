// The security findings tool (the threat model of S088 and the fix steps S089 and S090 work from
// it). `node tools/checks/findings.mjs [root] <mode>`, one mode per call:
//   --schema         docs/security/findings.json is valid, docs/security/findings.lock.json holds
//                    per finding its id, step, severity and fix exactly as the findings file, and
//                    every proof in the boundary table of docs/THREAT_MODEL.md (columns boundary,
//                    threat, control, proof) is a test path that exists or a finding id that exists
//   --closed <step>  every finding of the step has `closedBy` naming a test file that exists and
//                    contains the finding's id, and nothing but `closedBy` differs from the lock
//   --inventory      every test path in docs/security/inventory.md exists, and the file has one
//                    table of at most 80 lines
//
// findings.json is an array of findings: `id` (F-01, F-02, ...), `title`, `severity` (critical,
// high, medium, low), `boundary`, `where`, `fix`, `test`, `step` (S089, S090 or accepted),
// `reason` (required when accepted), optional `closedBy`. `accepted` is allowed for severity
// `low`; for a risk the spec itself accepts, with a reason that starts with
// "accepted by the spec: " and names the section (§); and at any severity with the exact reason
// "needs owner-approved contract change". findings.lock.json is an array of
// `{ id, step, severity, fix }`, one per finding.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { finish, repoRoot } from './lib.mjs';

export const FINDINGS = 'docs/security/findings.json';
export const LOCK = 'docs/security/findings.lock.json';
export const THREAT_MODEL = 'docs/THREAT_MODEL.md';
export const INVENTORY = 'docs/security/inventory.md';
export const INVENTORY_MAX_LINES = 80;

export const SEVERITIES = ['critical', 'high', 'medium', 'low'];
export const STEPS = ['S089', 'S090', 'accepted'];
export const CONTRACT_CHANGE = 'needs owner-approved contract change';
export const SPEC_ACCEPTS = 'accepted by the spec: ';
const ID = /^F-\d{2,}$/;
const FIELDS = ['id', 'title', 'severity', 'boundary', 'where', 'fix', 'test', 'step'];
const ALLOWED = new Set([...FIELDS, 'reason', 'closedBy']);
const LOCKED = ['id', 'step', 'severity', 'fix'];

const isText = (v) => typeof v === 'string' && v.trim() !== '';
const isFile = (root, rel) => {
  const full = join(root, rel);
  return existsSync(full) && statSync(full).isFile();
};
const exists = (root, rel) => existsSync(join(root, rel));

/** Reads a JSON file of the root; the errors say why it could not. */
function readJson(root, rel, errors) {
  if (!isFile(root, rel)) {
    errors.push(`${rel} is missing`);
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(join(root, rel), 'utf8'));
  } catch (e) {
    errors.push(`${rel} is not JSON: ${e.message}`);
    return undefined;
  }
}

/** The problems of one finding. */
export function findingProblems(f, index) {
  const at = `finding ${isText(f?.id) ? f.id : `#${index + 1}`}`;
  if (!f || typeof f !== 'object' || Array.isArray(f)) return [`${at} is not an object`];
  const out = [];
  for (const key of FIELDS) if (!isText(f[key])) out.push(`${at}: ${key} is missing or empty`);
  for (const key of Object.keys(f)) if (!ALLOWED.has(key)) out.push(`${at}: unknown field ${key}`);
  if (isText(f.id) && !ID.test(f.id)) out.push(`${at}: id must look like F-01`);
  if (isText(f.severity) && !SEVERITIES.includes(f.severity)) {
    out.push(`${at}: severity must be one of ${SEVERITIES.join(', ')}`);
  }
  if (isText(f.step) && !STEPS.includes(f.step)) {
    out.push(`${at}: step must be one of ${STEPS.join(', ')}`);
  }
  if (f.closedBy !== undefined && !isText(f.closedBy)) out.push(`${at}: closedBy must be a path`);
  if (f.reason !== undefined && !isText(f.reason)) out.push(`${at}: reason must be text`);
  if (f.step === 'accepted') {
    if (!isText(f.reason)) out.push(`${at}: an accepted finding needs a reason`);
    else {
      const bySpec = f.reason.startsWith(SPEC_ACCEPTS) && f.reason.includes('§');
      if (f.severity !== 'low' && f.reason !== CONTRACT_CHANGE && !bySpec) {
        out.push(
          `${at}: only a low finding, a risk the spec accepts ("${SPEC_ACCEPTS}<section §>") or one that ${CONTRACT_CHANGE} may be accepted`,
        );
      }
    }
  }
  return out;
}

/** Validates the findings file; returns the findings that are objects (for the other checks). */
function readFindings(root, errors) {
  const findings = readJson(root, FINDINGS, errors);
  if (findings === undefined) return [];
  if (!Array.isArray(findings)) {
    errors.push(`${FINDINGS} must be an array of findings`);
    return [];
  }
  findings.forEach((f, i) => {
    errors.push(...findingProblems(f, i));
  });
  const seen = new Set();
  for (const f of findings) {
    if (!isText(f?.id)) continue;
    if (seen.has(f.id)) errors.push(`finding ${f.id} appears twice`);
    seen.add(f.id);
  }
  return findings.filter((f) => f && typeof f === 'object' && !Array.isArray(f));
}

/** What differs between the lock and the findings, `closedBy` aside. */
function lockProblems(root, findings, errors) {
  const lock = readJson(root, LOCK, errors);
  if (lock === undefined) return;
  if (!Array.isArray(lock)) {
    errors.push(`${LOCK} must be an array`);
    return;
  }
  const locked = new Map();
  for (const entry of lock) {
    const keys = Object.keys(entry ?? {}).sort();
    if (keys.join() !== [...LOCKED].sort().join()) {
      errors.push(`${LOCK}: an entry must have exactly ${LOCKED.join(', ')}`);
    }
    if (locked.has(entry?.id)) errors.push(`${LOCK}: ${entry?.id} appears twice`);
    locked.set(entry?.id, entry);
  }
  const ids = new Set(findings.map((f) => f.id));
  for (const id of locked.keys()) if (!ids.has(id)) errors.push(`${LOCK}: ${id} is no finding`);
  for (const f of findings) {
    const entry = locked.get(f.id);
    if (!entry) {
      errors.push(`${LOCK}: ${f.id} is not locked`);
      continue;
    }
    for (const key of LOCKED) {
      if (entry[key] !== f[key]) {
        errors.push(
          `${f.id}: ${key} is ${JSON.stringify(f[key])}, the lock says ${JSON.stringify(entry[key])}`,
        );
      }
    }
  }
}

/** The cells of a markdown table row. */
const cellsOf = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
const isRow = (line) => line.trim().startsWith('|');
const isSeparator = (line) => /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/.test(line.trim());

/** Every markdown table of a text: header cells and rows of cells. */
export function tablesOf(text) {
  const lines = text.split('\n');
  const tables = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!isRow(lines[i]) || !isSeparator(lines[i + 1])) continue;
    const header = cellsOf(lines[i]).map((c) => c.toLowerCase());
    const rows = [];
    let j = i + 2;
    for (; j < lines.length && isRow(lines[j]); j++) rows.push(cellsOf(lines[j]));
    tables.push({ header, rows, line: i + 1 });
    i = j - 1;
  }
  return tables;
}

/** The items of a cell that lists proofs or tests: split on commas, semicolons and <br>. */
export const itemsOf = (cell) =>
  cell
    .split(/,|;|<br\s*\/?>/i)
    .map((s) =>
      s
        .trim()
        .replace(/^`+|`+$/g, '')
        .trim(),
    )
    .filter(Boolean);

function threatModelProblems(root, findings, errors) {
  if (!isFile(root, THREAT_MODEL)) {
    errors.push(`${THREAT_MODEL} is missing`);
    return;
  }
  const want = ['boundary', 'threat', 'control', 'proof'];
  const table = tablesOf(readFileSync(join(root, THREAT_MODEL), 'utf8')).find(
    (t) => t.header.join() === want.join(),
  );
  if (!table) {
    errors.push(`${THREAT_MODEL} has no table with the columns ${want.join(', ')}`);
    return;
  }
  if (table.rows.length === 0) errors.push(`${THREAT_MODEL}: the boundary table has no row`);
  const ids = new Set(findings.map((f) => f.id));
  for (const row of table.rows) {
    const proofs = itemsOf(row[3] ?? '');
    if (proofs.length === 0) errors.push(`${THREAT_MODEL}: "${row[0]}" names no proof`);
    for (const proof of proofs) {
      const ok = ID.test(proof) ? ids.has(proof) : isFile(root, proof);
      if (!ok) {
        errors.push(
          `${THREAT_MODEL}: "${row[0]}": proof ${proof} is ${ID.test(proof) ? 'no finding' : 'no test file that exists'}`,
        );
      }
    }
  }
}

/** `--schema`. */
export function checkSchema(root = repoRoot) {
  const errors = [];
  const findings = readFindings(root, errors);
  lockProblems(root, findings, errors);
  threatModelProblems(root, findings, errors);
  return errors;
}

/** `--closed <step>`. */
export function checkClosed(root = repoRoot, step) {
  const errors = [];
  if (step !== 'S089' && step !== 'S090') return [`--closed needs S089 or S090, not ${step}`];
  const findings = readFindings(root, errors);
  for (const f of findings.filter((x) => x.step === step)) {
    if (!isText(f.closedBy)) {
      errors.push(`${f.id}: no closedBy`);
    } else if (!isFile(root, f.closedBy)) {
      errors.push(`${f.id}: closedBy ${f.closedBy} does not exist`);
    } else if (!readFileSync(join(root, f.closedBy), 'utf8').includes(f.id)) {
      errors.push(`${f.id}: ${f.closedBy} does not name ${f.id}`);
    }
  }
  lockProblems(root, findings, errors);
  return errors;
}

/** `--inventory`. */
export function checkInventory(root = repoRoot) {
  if (!isFile(root, INVENTORY)) return [`${INVENTORY} is missing`];
  const text = readFileSync(join(root, INVENTORY), 'utf8');
  const errors = [];
  const lines = text.replace(/\n$/, '').split('\n').length;
  if (lines > INVENTORY_MAX_LINES) {
    errors.push(`${INVENTORY} has ${lines} lines, at most ${INVENTORY_MAX_LINES}`);
  }
  const tables = tablesOf(text);
  if (tables.length !== 1)
    errors.push(`${INVENTORY} must hold one table, it holds ${tables.length}`);
  const table = tables[0];
  if (!table) return errors;
  const column = table.header.findIndex((h) => h.includes('test'));
  if (column < 0) {
    errors.push(`${INVENTORY}: the table has no test column`);
    return errors;
  }
  if (table.rows.length === 0) errors.push(`${INVENTORY}: the table has no row`);
  for (const row of table.rows) {
    const items = itemsOf(row[column] ?? '');
    if (items.length === 0)
      errors.push(`${INVENTORY}: "${row[0]}" has no test, "no test" or "not built"`);
    for (const item of items) {
      if (item === 'no test' || item === 'not built') continue;
      if (!exists(root, item)) errors.push(`${INVENTORY}: "${row[0]}": ${item} does not exist`);
    }
  }
  return errors;
}

/** Parses the command line: an optional root, then exactly one mode. */
export function parseArgs(argv) {
  const out = { root: repoRoot, mode: null, step: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--schema' || a === '--inventory') out.mode = a.slice(2);
    else if (a === '--closed') {
      out.mode = 'closed';
      out.step = argv[++i] ?? null;
    } else if (!a.startsWith('--')) out.root = a;
  }
  return out;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const { root, mode, step } = parseArgs(process.argv.slice(2));
  const run = {
    schema: () => [checkSchema(root), `${FINDINGS}, ${LOCK} and ${THREAT_MODEL} agree`],
    closed: () => [checkClosed(root, step), `every finding of ${step} is closed by its test`],
    inventory: () => [checkInventory(root), `every test path of ${INVENTORY} exists`],
  }[mode];
  if (!run) {
    console.error(
      'usage: node tools/checks/findings.mjs [root] --schema | --closed <step> | --inventory',
    );
    process.exit(1);
  }
  const [errors, ok] = run();
  finish('findings', errors, ok);
}
