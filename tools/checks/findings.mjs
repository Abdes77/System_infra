// The security findings tool (the threat model of S088 and the fix steps S089 and S090 work from
// it). `node tools/checks/findings.mjs [root] <mode>`, one mode per call:
//   --schema         docs/security/findings.json is valid, docs/security/findings.lock.json holds
//                    per finding its id, step, severity and fix exactly as the findings file, and
//                    every proof in the boundary table of docs/THREAT_MODEL.md (columns boundary,
//                    threat, control, proof) is a test path that exists or a finding id that exists
//                    (a test path names one file: a folder, or a path with a note after it, fails)
//                    Every proof a finding names is there: the files of `closedBy` and `test`, and
//                    in them the cases `test` names (`TINB attack 11`, `K1 case 7`,
//                    `case "<words of its title>"`), outside comments and not skipped
//   --closed <step>  every finding of the step has `closedBy` naming a test file that exists and
//                    contains the finding's id, and nothing but `closedBy` differs from the lock;
//                    <step> is S089, S090 or a step id of the chain (P00S10, T01S03, T02AS03,
//                    TS9S03, TF14S01, T12BS07, T01AS05a, TSEC1S04, TFR1S01), never `open` or `accepted`
//   --report         docs/BUILD_REPORT.md tells what the findings file says: its table with the
//                    columns finding, severity, title, state has one row per finding with the
//                    finding's severity and state (closed, accepted or open), the line
//                    `- Security: ...` is the summary of the findings, nothing says "none is
//                    open" while one is, and the checklist item an open finding cites exists in
//                    docs/HUMAN_TODO.md; and the proofs are there, as under --schema (this is the
//                    mode `pnpm check` runs)
//   --report --write first rewrites the `- Security:` line, the severity cells and the state
//                    cells that are wrong, and adds the rows that are missing, from the findings
//                    file (the same input gives the same output), then checks as --report does
//   --inventory      every test path in docs/security/inventory.md exists, and the file has one
//                    table of at most 80 lines
//
// findings.json is an array of findings: `id` (F-01, F-02, ... or F-<track id>-1), `title`, `severity` (critical,
// high, medium, low), `boundary`, `where`, `fix`, `test`, `step` (accepted, open, S089, S090 or a
// step id of the chain), `reason` (required when accepted or open), optional `closedBy`. An
// `open` finding has a reason that contains `docs/HUMAN_TODO.md item <n.n>` and no `closedBy`;
// a finding with a step id of the chain has `closedBy`. Closing an open finding: `step` becomes
// the id of the closing step, `reason` goes, `closedBy` names a test file that contains the
// finding's id, and the lock gets the same `step`. `accepted` is allowed for severity
// `low`; for a risk the spec itself accepts, with a reason that starts with
// "accepted by the spec: " and names the section (§); and at any severity with the exact reason
// "needs owner-approved contract change". findings.lock.json is an array of
// `{ id, step, severity, fix }`, one per finding.
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { finish, repoRoot } from './lib.mjs';

export const FINDINGS = 'docs/security/findings.json';
export const LOCK = 'docs/security/findings.lock.json';
export const THREAT_MODEL = 'docs/THREAT_MODEL.md';
export const INVENTORY = 'docs/security/inventory.md';
export const INVENTORY_MAX_LINES = 80;

export const SEVERITIES = ['critical', 'high', 'medium', 'low'];
export const STEPS = ['accepted', 'open', 'S089', 'S090'];
/** The id of a step of the chain: P00S10, T01S03, T02AS03, TS9S03, TF14S01, T12BS07, T01AS05a,
 *  and of a repair track: TSEC1S04, TFR1S01 (up to three letters after the T). */
export const STEP_ID = /^(P\d{2}|T[A-Z]{0,3}\d{1,2}[A-Z]?|T[A-Z]{1,4})S\d{2,3}[a-z]*$/;
export const isStepId = (v) =>
  typeof v === 'string' && (v === 'S089' || v === 'S090' || STEP_ID.test(v));
export const BUILD_REPORT = 'docs/BUILD_REPORT.md';
export const HUMAN_TODO = 'docs/HUMAN_TODO.md';
const TODO_ITEM = /docs\/HUMAN_TODO\.md item (\d+\.\d+)/;
export const CONTRACT_CHANGE = 'needs owner-approved contract change';
export const SPEC_ACCEPTS = 'accepted by the spec: ';
/** `F-01`, or with the track id in it (`F-TINB2-1`; autobuild/COORDINATION.md section 7). */
const ID = /^F-(?:\d{2,}|T[A-Z0-9]{1,6}-\d+)$/;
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
  if (isText(f.id) && !ID.test(f.id)) out.push(`${at}: id must look like F-01 or F-TINB2-1`);
  if (isText(f.severity) && !SEVERITIES.includes(f.severity)) {
    out.push(`${at}: severity must be one of ${SEVERITIES.join(', ')}`);
  }
  if (isText(f.step) && !STEPS.includes(f.step) && !STEP_ID.test(f.step)) {
    out.push(`${at}: step must be one of ${STEPS.join(', ')} or a step id of the chain`);
  }
  if (f.closedBy !== undefined && !isText(f.closedBy)) out.push(`${at}: closedBy must be a path`);
  if (f.reason !== undefined && !isText(f.reason)) out.push(`${at}: reason must be text`);
  if (f.step === 'open') {
    if (!isText(f.reason) || !TODO_ITEM.test(f.reason)) {
      out.push(
        `${at}: an open finding needs a reason that contains "docs/HUMAN_TODO.md item <n.n>"`,
      );
    }
    if (f.closedBy !== undefined) out.push(`${at}: an open finding has no closedBy`);
  }
  if (isText(f.step) && STEP_ID.test(f.step) && !isText(f.closedBy)) {
    out.push(`${at}: a finding of step ${f.step} needs closedBy`);
  }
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

/**
 * The items of a cell that lists proofs or tests: split on commas, semicolons and <br>. An item is
 * its whole text without the outer backticks, so a note after a path, or a second path in the
 * same item, makes it no path and it fails (docs/DECISIONS.md, T07D review repair).
 */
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
      // A proof is one test file that exists: a folder is no proof (docs/DECISIONS.md).
      const ok = ID.test(proof) ? ids.has(proof) : isFile(root, proof);
      if (!ok) {
        errors.push(
          `${THREAT_MODEL}: "${row[0]}": proof ${proof} is ${ID.test(proof) ? 'no finding' : 'no test file that exists'}`,
        );
      }
    }
  }
}

/** The path of a test file in a text. */
const TEST_PATH = /[\w@.-]+(?:\/[\w@.()[\]-]+)+\.(?:test|spec)\.[cm]?[jt]sx?\b/g;

/**
 * The cases a finding's `test` names, as the texts to look for: `TINB attack 11`,
 * `attack-revoked-early`, `K1 case 7` (also `K1 cases 7 and 8`) and `case "<words of its title>"`.
 */
export function namedCases(text) {
  const out = [
    ...[...text.matchAll(/\b[A-Z][A-Z0-9]* attack \d+\b|\battack-[a-z][a-z0-9-]*[a-z0-9]/g)].map(
      (m) => m[0],
    ),
    ...[...text.matchAll(/\bcase "([^"]+)"/g)].map((m) => m[1]),
  ];
  for (const m of text.matchAll(/\b(K\d+) cases? (\d+)((?:(?:, | and )\d+)*)/g)) {
    for (const n of [m[2], ...(m[3].match(/\d+/g) ?? [])]) out.push(`${m[1]} case ${n}`);
  }
  return [...new Set(out)];
}

// The text of a source file without its comments, to the end of the line or in a block, read
// outside strings: a string that holds the marks of a comment (a glob, an address) stays whole.
function withoutComments(text) {
  let out = '';
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      out += c;
      if (c === '\\') out += text[++i] ?? '';
      else if (c === quote || (c === '\n' && quote !== '`')) quote = '';
    } else if (c === '/' && text[i + 1] === '/') {
      while (i + 1 < text.length && text[i + 1] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 1;
      out += ' ';
    } else {
      if (c === "'" || c === '"' || c === '`') quote = c;
      out += c;
    }
  }
  return out;
}

// `code` without the calls that are skipped: `it.skip(...)`, `describe.skip(...)` and all in it,
// `.todo(...)`, `.skip.each(...)(...)`, `xit(...)`, `xdescribe(...)`.
function withoutSkipped(code) {
  const start =
    /\b(?:(?:it|test|describe)(?:\.\w+)*\.(?:skip|todo)(?:\.\w+)*|x(?:it|test|describe))\s*\(/g;
  let out = '';
  let from = 0;
  for (let m = start.exec(code); m; m = start.exec(code)) {
    let i = m.index + m[0].length - 1;
    // The call, and a second one after it (`.each(table)(title, fn)`).
    for (let calls = 0; calls < 2 && code[i] === '('; calls++) {
      let depth = 0;
      let quote = '';
      for (; i < code.length; i++) {
        const c = code[i];
        if (quote) {
          if (c === '\\') i++;
          else if (c === quote || (c === '\n' && quote !== '`')) quote = '';
        } else if (c === "'" || c === '"' || c === '`') quote = c;
        else if (c === '(') depth++;
        else if (c === ')' && --depth === 0) break;
      }
      i++;
    }
    out += code.slice(from, m.index);
    from = Math.min(i, code.length);
    start.lastIndex = from;
  }
  return out + code.slice(from);
}

/** Whether `name` stands in code: not in a comment, nor in a case or a group that is skipped. */
function inCode(text, name) {
  const code = withoutSkipped(withoutComments(text));
  for (let at = code.indexOf(name); at !== -1; at = code.indexOf(name, at + 1)) {
    // `attack 2` is not named by `attack 26`, nor F-3 by F-37.
    if (!/[\w-]/.test(code[at - 1] ?? '') && !/\d/.test(code[at + name.length] ?? '')) return true;
  }
  return false;
}

/**
 * The proofs a finding names that are gone: a test file of `closedBy` or `test`, a case `test`
 * names that no file of the finding holds, and the finding itself in `closedBy` when no named case
 * stands in for it (an id left in a comment proves nothing once its case is deleted).
 */
export function proofProblems(root, findings) {
  const out = [];
  for (const f of findings) {
    if (findingProblems(f, 0).length > 0) continue; // named already
    const test = f.test;
    const paths = [
      ...new Set([...(isText(f.closedBy) ? [f.closedBy] : []), ...(test.match(TEST_PATH) ?? [])]),
    ];
    for (const p of paths) if (!isFile(root, p)) out.push(`${f.id}: the test file ${p} is gone`);
    const texts = new Map(
      paths.filter((p) => isFile(root, p)).map((p) => [p, readFileSync(join(root, p), 'utf8')]),
    );
    const cases = namedCases(test);
    for (const name of cases) {
      if (![...texts.values()].some((text) => inCode(text, name))) {
        out.push(
          `${f.id}: the case "${name}" is in none of its test files (${paths.join(', ') || 'it names none'})`,
        );
      }
    }
    const closing = texts.get(f.closedBy);
    if (closing !== undefined && !inCode(closing, f.id) && !cases.some((n) => inCode(closing, n))) {
      out.push(
        `${f.id}: no case of ${f.closedBy} names it, nor does \`test\` name one there (case "<title>")`,
      );
    }
  }
  return out;
}

/** `--schema`. */
export function checkSchema(root = repoRoot) {
  const errors = [];
  const findings = readFindings(root, errors);
  lockProblems(root, findings, errors);
  threatModelProblems(root, findings, errors);
  errors.push(...proofProblems(root, findings));
  return errors;
}

/** `--closed <step>`. */
export function checkClosed(root = repoRoot, step) {
  const errors = [];
  if (!isStepId(step)) {
    return [`--closed needs S089, S090 or a step id of the chain (like T01S03), not ${step}`];
  }
  const findings = readFindings(root, errors);
  const sound = [];
  for (const f of findings.filter((x) => x.step === step)) {
    if (!isText(f.closedBy)) {
      errors.push(`${f.id}: no closedBy`);
    } else if (!isFile(root, f.closedBy)) {
      errors.push(`${f.id}: closedBy ${f.closedBy} does not exist`);
    } else if (!readFileSync(join(root, f.closedBy), 'utf8').includes(f.id)) {
      errors.push(`${f.id}: ${f.closedBy} does not name ${f.id}`);
    } else sound.push(f);
  }
  errors.push(...proofProblems(root, sound));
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

/** `closed`, `accepted` or `open`: the state of a finding as the build report names it. */
export function stateOf(finding) {
  if (isText(finding.closedBy)) return 'closed';
  return finding.step === 'accepted' ? 'accepted' : 'open';
}

/** The line `- Security: ...` of the build report, from the findings. */
export function summaryLine(findings) {
  const of = (state) => findings.filter((f) => stateOf(f) === state);
  const open = of('open');
  const tail =
    open.length === 0 ? 'none open' : `${open.length} open (${open.map((f) => f.id).join(', ')})`;
  return `- Security: ${findings.length} findings, ${of('closed').length} closed by a test, ${of('accepted').length} accepted, ${tail}.`;
}

/** What the state cell of a finding's row says. */
function stateCell(f) {
  const state = stateOf(f);
  if (state === 'closed') return `closed by ${f.step} (\`${f.closedBy}\`)`;
  if (state === 'accepted') return `accepted: ${f.reason}`;
  return `open: ${isText(f.reason) ? f.reason : `not closed by ${f.step}`}`;
}

const firstWord = (cell) => (/^[A-Za-z]+/.exec(cell ?? '') ?? [''])[0].toLowerCase();
const REPORT_COLUMNS = ['finding', 'severity', 'title', 'state'];
const OPEN_WORDING = /\bnone\b[^.|]*\bopen\b/i;
const REGENERATE = 'to regenerate: node tools/checks/findings.mjs --report --write';

/** The table of findings in the report text: `tablesOf` plus the index of each row's line. */
function findingsTable(lines) {
  const text = lines.join('\n');
  const table = tablesOf(text).find((t) => t.header.join() === REPORT_COLUMNS.join());
  return table ? { ...table, first: table.line + 1 } : undefined;
}

/** `--report`. */
export function checkReport(root = repoRoot) {
  const errors = [];
  const findings = readFindings(root, errors);
  if (errors.length === 0) {
    if (!isFile(root, BUILD_REPORT)) errors.push(`${BUILD_REPORT} is missing`);
    else reportProblems(root, findings, readFileSync(join(root, BUILD_REPORT), 'utf8'), errors);
  }
  if (errors.length > 0) errors.push(REGENERATE);
  // Not repaired by writing the report again.
  errors.push(...proofProblems(root, findings));
  return errors;
}

function reportProblems(root, findings, text, errors) {
  const lines = text.split('\n');
  const table = findingsTable(lines);
  if (!table) {
    errors.push(`${BUILD_REPORT} has no table with the columns ${REPORT_COLUMNS.join(', ')}`);
  } else {
    const by = new Map(findings.map((f) => [f.id, f]));
    const rowsOf = new Map();
    for (const row of table.rows) {
      if (!by.has(row[0])) errors.push(`row ${row[0]} names no finding`);
      else rowsOf.set(row[0], [...(rowsOf.get(row[0]) ?? []), row]);
    }
    for (const f of findings) {
      const rows = rowsOf.get(f.id) ?? [];
      if (rows.length === 0) errors.push(`${f.id} has no row in the findings table`);
      else if (rows.length > 1) errors.push(`${f.id} has more than one row`);
      else {
        const [, severity, , state] = rows[0];
        if (severity !== f.severity) {
          errors.push(
            `${f.id}: the report says severity ${severity}, the findings file says ${f.severity}`,
          );
        }
        if (firstWord(state) !== stateOf(f)) {
          errors.push(
            `${f.id}: the report says "${firstWord(state)}", the findings file says ${stateOf(f)}`,
          );
        }
      }
    }
  }
  const summaries = lines.filter((l) => l.startsWith('- Security:'));
  const want = summaryLine(findings);
  if (summaries.length !== 1 || summaries[0] !== want) {
    errors.push(`the summary line should read: ${want}`);
  }
  const open = findings.filter((f) => stateOf(f) === 'open');
  if (open.length > 0) {
    lines.forEach((l, i) => {
      if (OPEN_WORDING.test(l)) {
        errors.push(
          `line ${i + 1} says none is open, but ${open.map((f) => f.id).join(', ')} are open`,
        );
      }
    });
  }
  const todo = isFile(root, HUMAN_TODO) ? readFileSync(join(root, HUMAN_TODO), 'utf8') : undefined;
  for (const f of open) {
    const item = TODO_ITEM.exec(f.reason ?? '')?.[1];
    if (!item) continue;
    if (todo === undefined) errors.push(`${f.id}: ${HUMAN_TODO} is missing`);
    else if (!todo.split('\n').some((l) => l.startsWith(`${item} `))) {
      errors.push(`${f.id}: ${HUMAN_TODO} has no item ${item}`);
    }
  }
}

/**
 * `--report --write`: rewrites the summary line, the wrong severity and state cells and the
 * missing rows of the report from the findings file; changes nothing else. Returns whether the
 * file changed. A report or findings file that cannot be read is left for `checkReport`.
 */
export function writeReport(root = repoRoot) {
  const errors = [];
  const findings = readFindings(root, errors);
  if (errors.length > 0 || !isFile(root, BUILD_REPORT)) return false;
  const before = readFileSync(join(root, BUILD_REPORT), 'utf8');
  const lines = before.split('\n');
  const summaries = lines
    .map((l, i) => (l.startsWith('- Security:') ? i : -1))
    .filter((i) => i >= 0);
  if (summaries.length === 1) lines[summaries[0]] = summaryLine(findings);
  const table = findingsTable(lines);
  if (table) {
    const by = new Map(findings.map((f) => [f.id, f]));
    const seen = new Set();
    table.rows.forEach((row, k) => {
      const f = by.get(row[0]);
      if (!f) return;
      seen.add(f.id);
      const cells = [...row];
      if (cells[1] !== f.severity) cells[1] = f.severity;
      if (firstWord(cells[3]) !== stateOf(f)) cells[3] = stateCell(f);
      if (cells.join('\u0000') !== row.join('\u0000')) {
        lines[table.first + k] = `| ${cells.join(' | ')} |`;
      }
    });
    const added = findings
      .filter((f) => !seen.has(f.id))
      .map((f) => `| ${f.id} | ${f.severity} | ${f.title} | ${stateCell(f)} |`);
    if (added.length > 0) lines.splice(table.first + table.rows.length, 0, ...added);
  }
  const after = lines.join('\n');
  if (after === before) return false;
  writeFileSync(join(root, BUILD_REPORT), after);
  return true;
}

/** Parses the command line: an optional root, then exactly one mode. */
export function parseArgs(argv) {
  const out = { root: repoRoot, mode: null, step: null, write: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--schema' || a === '--inventory' || a === '--report') out.mode = a.slice(2);
    else if (a === '--write') out.write = true;
    else if (a === '--closed') {
      out.mode = 'closed';
      out.step = argv[++i] ?? null;
    } else if (!a.startsWith('--')) out.root = a;
  }
  return out;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const { root, mode, step, write } = parseArgs(process.argv.slice(2));
  const run = {
    schema: () => [checkSchema(root), `${FINDINGS}, ${LOCK} and ${THREAT_MODEL} agree`],
    closed: () => [checkClosed(root, step), `every finding of ${step} is closed by its test`],
    inventory: () => [checkInventory(root), `every test path of ${INVENTORY} exists`],
    report: () => {
      if (write && writeReport(root)) console.log(`findings: ${BUILD_REPORT} rewritten`);
      return [checkReport(root), `${BUILD_REPORT} tells what ${FINDINGS} says`];
    },
  }[mode];
  if (!run || (write && mode !== 'report')) {
    console.error(
      'usage: node tools/checks/findings.mjs [root] --schema | --closed <step> | --inventory | --report [--write]',
    );
    process.exit(1);
  }
  const [errors, ok] = run();
  finish('findings', errors, ok);
}
