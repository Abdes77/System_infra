// Fails when a `defineJob({ ... name: 'staff.<...>' ... })` call is outside packages/server-admin:
// staff jobs run as the admin role and are written in staff code only (part-02 design, 2.7).
import { codeExtensions, finish, lineOf, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();
const call = /(?<![\w$.])defineJob\s*(?:<[^>()]*>)?\s*\(\s*\{/g;
const staffName = /(?:^|[,{\s])name\s*:\s*(['"`])staff\.[^'"`]*\1/;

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

const errors = [];
const files = sourceFiles(root, {
  extensions: codeExtensions,
  skip: (rel) => rel.startsWith('packages/server-admin/'),
});
for (const rel of files) {
  const text = read(root, rel);
  for (const m of text.matchAll(call)) {
    const object = objectText(text, m.index + m[0].length - 1);
    if (staffName.test(topLevel(object))) {
      errors.push(
        `${rel}:${lineOf(text, m.index)}: a staff job is defined outside packages/server-admin`,
      );
    }
  }
}
finish('staff-jobs', errors, `${files.length} files`);
