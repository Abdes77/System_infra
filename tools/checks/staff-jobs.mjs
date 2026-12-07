// Fails when a `defineJob({ ... name: 'staff.<...>' ... })` call is outside packages/server-admin:
// staff jobs run as the admin role and are written in staff code only (part-02 design, 2.7).
import { codeExtensions, finish, lineOf, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();
const call = /(?<![\w$.])defineJob\s*(?:<[^>()]*>)?\s*\(\s*\{/g;
const staffName = /(?:^|[,{\s])name\s*:\s*(['"`])staff\.[^'"`]*\1/;

// The text of the object literal that opens at `start` (the `{`), to its matching `}`.
function objectText(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return text.slice(start);
}

// Only the top level of the literal: a nested `name:` (a payload, a schedule) is not the job's.
function topLevel(object) {
  let depth = 0;
  let out = '';
  for (let i = 0; i < object.length; i++) {
    const c = object[i];
    const quote = c === "'" || c === '"' || c === '`';
    if (quote) {
      const from = i;
      for (i++; i < object.length && object[i] !== c; i++) if (object[i] === '\\') i++;
      if (depth === 1) out += object.slice(from, i + 1);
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
