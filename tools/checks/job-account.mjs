// Fails when a tenant job does not say what it does for an account that does not pay
// (`packages/jobs/src/account.ts`; design part 49, 4.6): every `defineJob({ ... })` names
// `account: 'waits' | 'drops' | 'records' | 'settles'`. The jobs defined before the rule are named in one
// list, `packages/server/src/jobs/accounts.ts`; `job-account-listed.json` says how many such
// calls each of their files holds, so a new job in an old file must name its own. A staff job
// (queue `staff`) is not checked: staff work for a tenant in every billing stage. Test files
// define jobs of their own and are not read.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeExtensions, finish, lineOf, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();
// Also a call through a namespace (`jobs.defineJob({ ... })`).
const call = /(?<![\w$])defineJob\s*(?:<[^>()]*>)?\s*\(\s*\{/g;
// The spellings the check cannot read, refused outside `@erp/jobs` itself (review R5, SHOULD 4):
// a call whose argument is not an object literal (`defineJob(def)`), and another name for the
// function (`defineJob as dj`, `const dj = defineJob`, `{ defineJob: dj }`).
const opaqueCall = /(?<![\w$])defineJob\s*(?:<[^>()]*>)?\s*\(\s*(?![{\s])/g;
const alias =
  /(?<![\w$])defineJob\s+as\s+(?!defineJob\b)[\w$]+|=\s*(?:[\w$]+\.)?defineJob\s*[;,\n)]|(?<![\w$.])defineJob\s*:\s*[\w$]+\s*[,}]/g;
const ownPackage = (rel) => rel.startsWith('packages/jobs/src/');
const account = /(?:^|[,{\s])account\s*(?::|,|\})/;
const staffQueue = /(?:^|[,{\s])queue\s*:\s*(['"`])staff\1/;
const isTest = (rel) =>
  /(^|\/)(test|tests|e2e|fixtures)\//.test(rel) || /\.test\.[cm]?[jt]sx?$/.test(rel);

// When a string or a comment starts at `i`, the index of its last character; otherwise -1.
// Without this, an apostrophe in a comment would be read as the start of a string.
function skipNonCode(text, i) {
  const c = text[i];
  if (c === "'" || c === '"' || c === '`') {
    let j = i + 1;
    for (; j < text.length && text[j] !== c; j++) if (text[j] === '\\') j++;
    return j;
  }
  if (c === '/' && text[i + 1] === '/') {
    const end = text.indexOf('\n', i);
    return end === -1 ? text.length - 1 : end - 1;
  }
  if (c === '/' && text[i + 1] === '*') {
    const end = text.indexOf('*/', i + 2);
    return end === -1 ? text.length - 1 : end + 1;
  }
  return -1;
}

// The text of the object literal that opens at `start` (the `{`), to its matching `}`.
function objectText(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    const end = skipNonCode(text, i);
    if (end !== -1) i = end;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return text.slice(start);
}

// Only the top level of the literal: a nested `name:` (a payload, a schedule) is not the job's.
// Strings are kept, comments are dropped.
function topLevel(object) {
  let depth = 0;
  let out = '';
  for (let i = 0; i < object.length; i++) {
    const c = object[i];
    const end = skipNonCode(object, i);
    if (end !== -1) {
      if (depth === 1 && c !== '/') out += object.slice(i, end + 1);
      else if (depth === 1) out += ' ';
      i = end;
    } else if (c === '{' || c === '[' || c === '(') depth++;
    else if (c === '}' || c === ']' || c === ')') depth--;
    else if (depth === 1) out += c;
  }
  return out;
}

// The text with every string and comment blanked (same length, so indexes and lines stay).
function codeOnly(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const end = skipNonCode(text, i);
    if (end === -1) out += text[i];
    else {
      out += text.slice(i, end + 1).replace(/[^\n]/g, ' ');
      i = end;
    }
  }
  return out;
}

// The files of the jobs named in the server's list, with the number of calls each may hold
// without `account`. The fixtures bring their own list (`job-account-listed.json` in their root).
const here = dirname(fileURLToPath(import.meta.url));
const ownList = join(root, 'job-account-listed.json');
const listed = new Map(
  JSON.parse(
    readFileSync(existsSync(ownList) ? ownList : join(here, 'job-account-listed.json'), 'utf8'),
  ).map((e) => [e.file, e.jobs]),
);

const errors = [];
const files = sourceFiles(root, { extensions: codeExtensions, skip: isTest });
let calls = 0;
for (const rel of files) {
  const text = read(root, rel);
  const unnamed = [];
  for (const m of text.matchAll(call)) {
    const top = topLevel(objectText(text, m.index + m[0].length - 1));
    if (staffQueue.test(top)) continue;
    calls++;
    if (!account.test(top)) unnamed.push(lineOf(text, m.index));
  }
  if (!ownPackage(rel)) {
    const code = codeOnly(text);
    for (const m of code.matchAll(opaqueCall)) {
      if (/function\s+$/.test(code.slice(Math.max(0, m.index - 12), m.index))) continue;
      errors.push(
        `${rel}:${lineOf(text, m.index)}: defineJob takes an object literal here, so that the job's account can be read`,
      );
    }
    for (const m of code.matchAll(alias)) {
      errors.push(
        `${rel}:${lineOf(text, m.index)}: defineJob is called by its own name: no other name for it`,
      );
    }
  }
  const allowed = listed.get(rel) ?? 0;
  if (unnamed.length > allowed) {
    const where = unnamed.map((line) => `${rel}:${line}`).join(', ');
    errors.push(
      allowed === 0
        ? `${where}: a job does not name its account ('waits', 'drops', 'records' or 'settles')`
        : `${where}: ${unnamed.length} jobs name no account, the list holds ${allowed} of this file: a new job names its account ('waits', 'drops', 'records' or 'settles')`,
    );
  }
}
for (const [file] of listed) {
  if (!existsSync(join(root, file)))
    errors.push(`${file}: listed in job-account-listed.json, but gone`);
}
finish('job-account', errors, `${calls} jobs in ${files.length} files`);
