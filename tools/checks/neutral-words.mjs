// Fails when an industry's word stands in the platform's code, catalogs, templates or tables
// (Q48.110). Words of an industry live in packages/industry-packs/packs/ and fixtures/ only.
//
// The list is neutral-words.json beside this file. A new part that needs a word for its own use
// adds it to the LIST, never to the exceptions: neutral-words-allow.json (read from the root that
// is checked) only excuses places that stood there already and are right, file by file, with the
// exact number of places of each word and a reason.
//
// Words are whole words, each also with `s` and `es`; names are cut at capitals and underscores
// (identifiers, SQL names and paths also at digits). A place is one word on one line. Comments,
// tests, other kinds of files, docs and autobuild are not read.
//
// Known limits (lib.mjs `tokens` stays as it is): `/\bcar\b/` is read as `bcar`; what follows
// `/[/*]/` or `//` inside a pattern or a JSX text is taken for a comment; a phrase in JSX text is
// not found, its single words are; `\x62` and `\u{62}` are not read; folders that `sourceFiles`
// skips (`build`, `dist`, `coverage` …) are not read; `es` on every word also hits `cares` and
// `vines`. A file of an area that is not valid UTF-8 fails the check, and its words are still
// searched.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeExtensions, finish, isTestPath, rootFromArgs, sourceFiles, tokens } from './lib.mjs';

// Where the check looks.
const AREAS = [
  ['packages/*/src', /^packages\/[^/]+\/src\//],
  ['apps/*/src', /^apps\/[^/]+\/src\//],
  ['packages/*/locales', /^packages\/[^/]+\/locales\//],
  ['packages/*/dictionaries', /^packages\/[^/]+\/dictionaries\//],
  ['templates', /^templates\//],
  ['packages/db/migrations', /^packages\/db\/migrations\//],
  ['packages/db/online', /^packages\/db\/online\//],
];
// What is not read inside those areas: a path, or a folder ending in `/`, and why.
// (The packs and fixtures of industry-packs and country-packs lie outside every area.)
const EXEMPT = [
  ['packages/industry-packs/src/icons.ts', 'names of icons: an icon may be called after a thing'],
  ['packages/site/src/examples/', 'invented companies of the website engine'],
  ['templates/crm/intake/fixtures/', "invented files of customers, the import's test data"],
];

const root = rootFromArgs();
const listPath = join(dirname(fileURLToPath(import.meta.url)), 'neutral-words.json');
const allowPath = 'tools/checks/neutral-words-allow.json';

// ---------- the list ----------

const list = JSON.parse(readFileSync(listPath, 'utf8'));
const all = [...list.words, ...list.phrases].map((w) => w.normalize('NFC').toLowerCase());
const given = new Set(all);
// `cars` is `car` with an `s`: it is said and counted as the shorter one.
const entries = [...given]
  .filter((w) => !['s', 'es'].some((e) => w.endsWith(e) && given.has(w.slice(0, -e.length))))
  .sort((a, b) => b.length - a.length);
const known = new Set(entries);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// One group for each entry, the longest first, so the longest that fits is the one said.
const wordRe = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${entries
    .map(
      (w) =>
        `(${w
          .split(/[\s-]+/)
          .map(escapeRe)
          .join('[\\s-]+')})`,
    )
    .join('|')})(?:es|s)?(?![\\p{L}\\p{N}])`,
  'giu',
);

// ---------- the search ----------

// Between a small and a capital letter; before the last capital of a run, unless that run only
// takes one small `s` (`VINs`); at underscores.
const cut = (s) =>
  s
    .replace(/(?<=\p{Ll})(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}(?!s(?!\p{Ll}))\p{Ll})/gu, ' ')
    .replaceAll('_', ' ');
const cutName = (s) => cut(s).replace(/\p{N}+/gu, ' $& ');

// Each different text is searched once: `{ word, down }`, `down` the line breaks before the hit.
const search = (prepare) => {
  const seen = new Map();
  return (raw) => {
    let found = seen.get(raw);
    if (!found) {
      const text = prepare(raw.normalize('NFC'));
      found = [...text.matchAll(wordRe)].map((m) => ({
        word: entries[m.findIndex((g, i) => i > 0 && g !== undefined) - 1],
        down: text.slice(0, m.index).split('\n').length - 1,
      }));
      seen.set(raw, found);
    }
    return found;
  };
};
const inName = search(cutName);
const inText = search(cut);

// An escape counts as a space, `\uXXXX` as the character it stands for; a quoted sign is itself.
const unescaped = (s) =>
  s.includes('\\')
    ? s.replace(/\\(u[0-9a-fA-F]{4}|u\{|x|\r?\n|[\s\S])/g, (whole, e) => {
        if (e.length === 5) {
          const c = String.fromCharCode(Number.parseInt(e.slice(1), 16));
          return c === '\n' ? ' ' : c;
        }
        if (e === 'x' || e === 'u{') return whole;
        if (e.endsWith('\n')) return '\n';
        return /[ntrbfv0]/.test(e) ? ' ' : e;
      })
    : s;

const lineFinder = (text) => {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return (at) => {
    let low = 0;
    let high = starts.length;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (starts[mid] <= at) low = mid;
      else high = mid;
    }
    return low + 1;
  };
};

// `tokens` knows ASCII identifiers only: take the letters and digits that touch one with it.
const wordChar = /^[\p{L}\p{M}\p{N}_$]$/u;
const restOfWord = /[\p{L}\p{M}\p{N}_$]*/uy;

function scanCode(text, add) {
  let end = 0;
  for (const t of tokens(text)) {
    if (t.string) {
      for (const h of inText(unescaped(t.text))) add(h, t.at, 'text');
    } else if (t.at >= end) {
      let start = t.at;
      while (start > end && wordChar.test(text[start - 1])) start--;
      restOfWord.lastIndex = t.at;
      restOfWord.exec(text);
      end = restOfWord.lastIndex;
      for (const h of inName(text.slice(start, end))) add(h, start, 'identifier');
    }
  }
}

// A JSON text has no line break inside a string, so keys and texts are read where they stand.
function scanJson(text, add) {
  for (const m of text.matchAll(/"([^"\\\n]*(?:\\.[^"\\\n]*)*)"/g)) {
    for (const h of inText(unescaped(m[1]))) add(h, m.index + 1, 'text');
  }
}

// Names and quoted texts of SQL, comments left out. A dollar-quoted body is SQL again. Only in
// `E'…'` does a backslash keep the quote after it from ending the text (`escape '\'` is whole).
const sqlPart =
  /(--[^\n]*)|(\/\*)|[eE]'([^'\\]*(?:(?:\\[\s\S]|'')[^'\\]*)*)'?|'([^']*(?:''[^']*)*)'?|"([^"]*(?:""[^"]*)*)"?|(\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$)|([\p{L}\p{N}_][\p{L}\p{M}\p{N}_$]*)/gu;

function scanSql(text, add, offset = 0) {
  const re = new RegExp(sqlPart);
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const [, , block, escaped, plain, name, dollar, bare] = m;
    const quoted = escaped ?? plain;
    if (block) {
      // PostgreSQL nests block comments.
      const mark = /\/\*|\*\//g;
      mark.lastIndex = re.lastIndex;
      let depth = 1;
      while (depth > 0) {
        const x = mark.exec(text);
        if (!x) break;
        depth += x[0] === '/*' ? 1 : -1;
      }
      re.lastIndex = depth > 0 ? text.length : mark.lastIndex;
    } else if (dollar) {
      const close = text.indexOf(dollar, re.lastIndex);
      const stop = close < 0 ? text.length : close;
      scanSql(text.slice(re.lastIndex, stop), add, offset + re.lastIndex);
      re.lastIndex = close < 0 ? text.length : close + dollar.length;
    } else if (quoted !== undefined) {
      for (const h of inText(unescaped(quoted))) add(h, offset + m.index + 1, 'text');
    } else if (name !== undefined || bare !== undefined) {
      for (const h of inName(name ?? bare)) add(h, offset + m.index, 'identifier');
    }
  }
}

const scannerOf = (rel) => {
  if (codeExtensions.some((x) => rel.endsWith(x))) return scanCode;
  if (rel.endsWith('.json')) return scanJson;
  if (rel.endsWith('.sql')) return scanSql;
  return null;
};

// ---------- the files ----------

const utf8 = new TextDecoder('utf-8', { fatal: true });
const anyBytes = new TextDecoder();
const exempt = (rel) => EXEMPT.some(([p]) => (p.endsWith('/') ? rel.startsWith(p) : rel === p));

// file -> word -> line -> kind of the first hit there
const found = new Map();
const errors = [];
const filled = new Set();
let count = 0;
for (const rel of sourceFiles(root, { folders: ['apps', 'packages', 'templates'] }).sort()) {
  const area = AREAS.find(([, re]) => re.test(rel));
  const scan = area && scannerOf(rel);
  if (!scan || isTestPath(rel) || exempt(rel)) continue;
  const bytes = readFileSync(join(root, rel));
  let text;
  try {
    text = utf8.decode(bytes);
  } catch (e) {
    if (!(e instanceof TypeError)) throw e;
    // one broken byte must not hide a file: it fails, and what can be read is searched
    errors.push(`${rel}: not valid UTF-8`);
    text = anyBytes.decode(bytes);
  }
  filled.add(area[0]);
  count++;
  const words = new Map();
  const put = (word, line, kind) => {
    if (!words.has(word)) words.set(word, new Map());
    if (!words.get(word).has(line)) words.get(word).set(line, kind);
  };
  for (const h of inName(rel)) put(h.word, 0, 'name');
  let lineAt;
  scan(text, (h, at, kind) => {
    lineAt ??= lineFinder(text);
    put(h.word, lineAt(at) + h.down, kind);
  });
  if (words.size > 0) found.set(rel, words);
}

if (existsSync(join(root, 'pnpm-workspace.yaml'))) {
  for (const [name] of AREAS) if (!filled.has(name)) errors.push(`no files in ${name}`);
}

// ---------- the exceptions ----------

function readAllow() {
  if (!existsSync(join(root, allowPath))) return [];
  let value;
  try {
    value = JSON.parse(readFileSync(join(root, allowPath), 'utf8'));
  } catch (e) {
    errors.push(`${allowPath}: not valid JSON (${e.message})`);
    return [];
  }
  if (Array.isArray(value)) return value;
  errors.push(`${allowPath}: must be a list of { file, words, reason }`);
  return [];
}

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const places = (rel, word) =>
  [...found.get(rel).get(word)].map(([line, kind]) => `${rel}:${line}: "${word}" (${kind})`);

const excused = new Map(); // file -> the words that are dealt with by its entry
const allow = readAllow();
allow.forEach((entry, i) => {
  const at = `${allowPath}: entry ${i}`;
  if (!isObject(entry) || typeof entry.file !== 'string' || entry.file === '') {
    errors.push(`${at} needs a file, words and a reason`);
    return;
  }
  const { file, words, reason } = entry;
  if (excused.has(file)) {
    errors.push(`${at}: the file ${file} stands twice`);
    return;
  }
  const done = new Set();
  excused.set(file, done);
  if (typeof reason !== 'string' || reason.trim() === '') errors.push(`${at} (${file}): no reason`);
  if (!isObject(words) || Object.keys(words).length === 0) {
    errors.push(`${at} (${file}): no words`);
    return;
  }
  for (const [word, n] of Object.entries(words)) {
    if (!known.has(word)) {
      errors.push(`${at} (${file}): "${word}" is not a word of the list in its short form`);
    } else if (!Number.isInteger(n) || n < 1) {
      errors.push(`${at} (${file}): the number of "${word}" must be a whole number of at least 1`);
    } else {
      done.add(word);
      const m = found.get(file)?.get(word)?.size ?? 0;
      if (m === 0) errors.push(`unused exception: ${file}: ${word}`);
      else if (m !== n) {
        errors.push(`exception for ${file}: ${word}: ${n} places, ${m} found`);
        if (m > n) errors.push(...places(file, word));
      }
    }
  }
});

for (const [rel, words] of found) {
  for (const word of words.keys()) {
    if (!excused.get(rel)?.has(word)) errors.push(...places(rel, word));
  }
}

finish('neutral-words', errors, `${count} files, ${allow.length} exceptions`);
