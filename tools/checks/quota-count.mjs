// Every place that asks for the quota of records passes the counter that makes a small limit exact
// (docs/design/part-42.md 4.4, TOF1S07b). In `packages/server/src`:
//
//  1. A call of `quotaRefusal` or `checkQuota` whose key is `'records.count'`, a constant that is it
//     (`RECORDS_COUNT.key`), or not known from the source (a variable, `meta.quota`) has a `count`
//     in its first argument: an object literal, or a `const` of the same file that is one. Another
//     key passes: a literal, or `<CONSTANT>.key` of a quota `defineQuota` makes in this package.
//  2. In the folders of the two stores that write with no member behind them, `inbox` and
//     `schedule`, a `store.create(` has an `askForRecords(` before it in the same top-level
//     declaration.
//
// It reads source only: comments and texts are blanked first, so neither can look like a call.
// `limits/quota.ts` itself, which holds the two functions, is not read for rule 1.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { finish, lineOf, read, rootFromArgs, sourceFiles } from './lib.mjs';

const SRC = 'packages/server/src';
const RECORDS = 'records.count';
const OWN_FILE = `${SRC}/limits/quota.ts`;
const SYSTEM_FOLDERS = ['inbox', 'schedule'].map((name) => `${SRC}/${name}/`);

const root = rootFromArgs();
const errors = [];

/** What may stand before a `/` that begins a regular expression rather than a division. */
const BEFORE_REGEX = /(?:^|[(,=:[!&|?{};+\-*%~^<>]|=>|\breturn|\btypeof|\bcase)\s*$/;

/**
 * `text` with comments, the contents of strings and templates and regular expressions as blanks, the
 * same length, so every position is that of the source. The code inside `${ }` stays.
 */
function blanked(text) {
  const out = [...text];
  const blank = (from, to) => {
    for (let i = from; i < to; i++) if (out[i] !== '\n') out[i] = ' ';
  };
  /** For each open `${`, how many braces are open inside it. */
  const inTemplate = [];
  let i = 0;
  const template = (from) => {
    let at = from;
    while (at < text.length && text[at] !== '`' && !(text[at] === '$' && text[at + 1] === '{')) {
      at += text[at] === '\\' ? 2 : 1;
    }
    blank(from, Math.min(at, text.length));
    if (text[at] === '$') {
      inTemplate.push(0);
      return at + 2;
    }
    return at + 1;
  };
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '/' && (next === '/' || next === '*')) {
      const end = next === '/' ? text.indexOf('\n', i) : text.indexOf('*/', i + 2) + 2;
      const to = end < i + 2 ? text.length : end;
      blank(i, to);
      i = to;
    } else if (c === "'" || c === '"') {
      let at = i + 1;
      while (at < text.length && text[at] !== c && text[at] !== '\n')
        at += text[at] === '\\' ? 2 : 1;
      blank(i + 1, Math.min(at, text.length));
      i = at + 1;
    } else if (c === '`') {
      i = template(i + 1);
    } else if (c === '/' && BEFORE_REGEX.test(text.slice(Math.max(0, i - 40), i))) {
      let at = i + 1;
      let inClass = false;
      while (at < text.length && text[at] !== '\n' && (inClass || text[at] !== '/')) {
        if (text[at] === '[') inClass = true;
        else if (text[at] === ']') inClass = false;
        at += text[at] === '\\' ? 2 : 1;
      }
      blank(i, Math.min(at + 1, text.length));
      i = at + 1;
    } else if (inTemplate.length > 0 && c === '{') {
      inTemplate[inTemplate.length - 1]++;
      i++;
    } else if (inTemplate.length > 0 && c === '}') {
      if (inTemplate.at(-1) === 0) {
        inTemplate.pop();
        i = template(i + 1);
      } else {
        inTemplate[inTemplate.length - 1]--;
        i++;
      }
    } else i++;
  }
  return out.join('');
}

/** The parts between `open` (the position of a bracket) and its end, split at its own commas. */
function parts(code, open) {
  const found = [];
  let depth = 0;
  let from = open + 1;
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      depth--;
      if (depth === 0) {
        if (code.slice(from, i).trim() !== '') found.push([from, i]);
        return found;
      }
    } else if (c === ',' && depth === 1) {
      found.push([from, i]);
      from = i + 1;
    }
  }
  return found;
}

/** Whether the object literal that begins at `open` has a `count` of its own. */
const givesCount = (code, open) =>
  parts(code, open).some(([from, to]) => {
    const member = code.slice(from, to).trim();
    return (
      member === 'count' || (/^count\s*:/.test(member) && !/^count\s*:\s*undefined$/.test(member))
    );
  });

/** The key a `key:` of a definition or the second argument of a call names, or null: not known. */
function keyOf(source, quotas) {
  const literal = /^(['"])(.*)\1$/s.exec(source);
  if (literal) return literal[2];
  const fairUse = /^FAIR_USE\.(\w+)\.key$/.exec(source);
  if (fairUse) return fairUse[1] === 'recordsCount' ? RECORDS : `FAIR_USE.${fairUse[1]}`;
  const constant = /^(\w+)\.key$/.exec(source);
  return constant ? (quotas.get(constant[1]) ?? null) : null;
}

const files = existsSync(join(root, SRC))
  ? sourceFiles(root, { extensions: ['.ts', '.tsx', '.mts'], folders: [SRC] })
      .filter((rel) => !/\.(test|spec)\./.test(rel))
      .sort()
      .map((rel) => {
        const text = read(root, rel);
        return { rel, text, code: blanked(text) };
      })
  : [];
if (files.length === 0) errors.push(`${SRC} has no source file`);

/** The key of each quota by the name of its constant; null where two files disagree. */
const quotas = new Map();
for (const { text, code } of files) {
  for (const made of code.matchAll(/\bconst\s+(\w+)\s*=\s*defineQuota\(\s*\{/g)) {
    const open = made.index + made[0].length - 1;
    const member = parts(code, open).find(([from, to]) => /^\s*key\s*:/.test(code.slice(from, to)));
    const given = member
      ? text
          .slice(...member)
          .replace(/^[\s\S]*?\bkey\s*:/, '')
          .trim()
      : '';
    const key = keyOf(given, new Map());
    const name = made[1];
    quotas.set(name, quotas.has(name) && quotas.get(name) !== key ? null : key);
  }
}

let asked = 0;
for (const { rel, text, code } of files) {
  if (rel === OWN_FILE) continue;
  for (const call of code.matchAll(/(?<!\bfunction\s+)\b(quotaRefusal|checkQuota)\s*\(/g)) {
    const [context, key] = parts(code, call.index + call[0].length - 1);
    const named = key ? keyOf(text.slice(...key).trim(), quotas) : null;
    if (named !== null && named !== RECORDS) continue;
    asked++;
    const given = context ? code.slice(...context).trim() : '';
    let counts = false;
    if (given.startsWith('{')) counts = givesCount(code, code.indexOf('{', context[0]));
    else if (/^\w+$/.test(given)) {
      // The nearest `const` of this name before the call.
      const made = [
        ...code.slice(0, call.index).matchAll(new RegExp(`\\bconst\\s+${given}\\s*=\\s*`, 'g')),
      ].at(-1);
      const open = made ? made.index + made[0].length : -1;
      counts = open >= 0 && code[open] === '{' && givesCount(code, open);
    }
    if (!counts) {
      const what = named === null ? 'a key not known from the source' : `'${RECORDS}'`;
      errors.push(
        `${rel}:${lineOf(text, call.index)}: ${call[1]} asks for ${what} without \`count\``,
      );
    }
  }
}

let created = 0;
for (const { rel, text, code } of files) {
  if (!SYSTEM_FOLDERS.some((folder) => rel.startsWith(folder))) continue;
  for (const call of code.matchAll(/\bstore\s*(?:\?\.|\.)\s*create\s*\(/g)) {
    created++;
    // From the last line that begins at the margin with a declaration.
    const before = code.slice(0, call.index);
    const starts = [
      ...before.matchAll(/^(?:export\s+)?(?:async\s+|default\s+)*(?:function|const|let|class)\b/gm),
    ];
    const within = before.slice(starts.at(-1)?.index ?? 0);
    if (!/\baskForRecords\s*\(/.test(within)) {
      errors.push(
        `${rel}:${lineOf(text, call.index)}: a record is created without \`askForRecords\``,
      );
    }
  }
}

finish(
  'quota-count',
  errors,
  `${asked} questions for ${RECORDS} pass the counter, ${created} creates of the inbox and the schedule ask first`,
);
