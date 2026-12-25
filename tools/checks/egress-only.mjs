// The gate is the only way out (docs/design/part-08.md section 4.1, "Check"). In server code
// (`packages/<name>/src` of every package but the browser ones, `apps/*/server`, `apps/*/api`,
// `apps/worker`) it fails on a call of the global fetch, a WebSocket or EventSource, an import of
// a network or process module, a relative import into packages/egress/src/ and a use of the
// egress test seams, outside packages/egress/src and the files of tools/checks/egress-allow.json.
// In every package and app it fails on an import of @erp/egress/testing outside test code, and
// it fails on an allow entry without a reason or whose file does not exist. Test code is what
// stands in the test folder of a package or an app, never a file inside its source.
// The mail clients `imapflow` and `nodemailer` (and their subpaths) are banned with the other
// network packages, and outside test code they may be loaded by one file only,
// packages/server/src/adapters/mail-socket.ts (design part 36 D6), even from a file of the allow
// list or a browser package. `node:module` (createRequire) and `process.getBuiltinModule` would
// load any of these past the import rules, so server code may use neither; elsewhere a call with
// a mail client's name as its argument (`createRequire(import.meta.url)('nodemailer')`) fails.
// The browser code of a public site is no server code: it asks our own address, and the headers of
// its pages let it reach nothing else. Exactly these places of packages/site are left out:
// src/client/**, src/parts/<key>/client.ts, src/parts/chat/browser.ts and src/parts/chat/browser/**
// (the check `site-script` holds what they may import). Because nothing here reads them, server code
// may not import from them either: a `fetch` there would run on the server. Only `import type` may,
// because `import { type A }` still loads the file (`verbatimModuleSyntax`).
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import {
  codeExtensions,
  finish,
  isTestPath,
  lineOf,
  read,
  rootFromArgs,
  sourceFiles,
} from './lib.mjs';

const root = rootFromArgs();
const ALLOW_FILE = 'tools/checks/egress-allow.json';
const EGRESS_SRC = 'packages/egress/src/';
const SEAM_HOME = 'packages/server/src/adapters/egress.ts';
// The one file that may load the mail clients (design part 36 D6).
const MAIL_HOME = 'packages/server/src/adapters/mail-socket.ts';
const MAIL_PACKAGES = ['imapflow', 'nodemailer'];
// Browser packages: their fetch calls the platform's own API (design 4.1).
const BROWSER_PACKAGES = new Set(['ui', 'i18n', 'blocks', 'blocks-staff', 'runtime', 'builder']);
const BUILTINS = ['http', 'https', 'http2', 'net', 'tls', 'dgram', 'child_process', 'module'];
const BANNED_BUILTINS = new Set([...BUILTINS, ...BUILTINS.map((m) => `node:${m}`)]);
const BANNED_PACKAGES = [
  'undici',
  'axios',
  'got',
  'node-fetch',
  'ky',
  'superagent',
  'cross-fetch',
  ...MAIL_PACKAGES,
];
const GLOBALS = '(?:globalThis|global|self|window)';

const errors = [];

// ---- the allow list ----

function readAllow() {
  const full = join(root, ALLOW_FILE);
  if (!existsSync(full)) return [];
  let list;
  try {
    list = JSON.parse(readFileSync(full, 'utf8'));
  } catch (err) {
    errors.push(`${ALLOW_FILE}: not valid JSON (${err.message})`);
    return [];
  }
  if (!Array.isArray(list)) {
    errors.push(`${ALLOW_FILE}: must be a list of { "file", "reason" }`);
    return [];
  }
  const files = [];
  list.forEach((entry, i) => {
    const file = typeof entry?.file === 'string' ? entry.file.trim() : '';
    const label = `${ALLOW_FILE}: entry ${i + 1}${file ? ` (${file})` : ''}`;
    if (file === '') {
      errors.push(`${label} names no file`);
      return;
    }
    if (typeof entry.reason !== 'string' || entry.reason.trim() === '') {
      errors.push(`${label} has no reason`);
    }
    if (!existsSync(join(root, file))) errors.push(`${label}: file does not exist`);
    files.push(file);
  });
  return files;
}

// ---- which file is what ----

const SITE_BROWSER =
  /^packages\/site\/src\/(client\/.*|parts\/[^/]+\/client\.ts|parts\/chat\/browser\.ts|parts\/chat\/browser\/.*)$/;

/** True for a relative import of a file in a browser place of a site, with or without its ending. */
function reachesIntoSiteBrowser(rel, spec) {
  if (!spec.startsWith('.')) return false;
  const target = posix.normalize(posix.join(posix.dirname(rel), spec)).replace(/\.js$/, '.ts');
  return [target, `${target}.ts`, `${target}/index.ts`].some((file) => SITE_BROWSER.test(file));
}

/** Server code the network rules read. */
function inServerScope(rel) {
  if (SITE_BROWSER.test(rel)) return false;
  const [top, name, sub] = rel.split('/');
  if (top === 'packages') return sub === 'src' && !BROWSER_PACKAGES.has(name);
  if (top === 'apps') return name === 'worker' || sub === 'server' || sub === 'api';
  return false;
}

// ---- a small lexer: comments out, and a copy with string and regex contents out ----

/**
 * Returns two copies of `text` of the same length (so indexes and lines stay): `code` has
 * comments blanked; `bare` also has the contents of strings, templates and regex literals
 * blanked (the code inside `${...}` is kept).
 */
function lex(text) {
  const code = [];
  const bare = [];
  const n = text.length;
  let i = 0;
  let prev = '';
  const keep = (ch) => {
    code.push(ch);
    bare.push(ch);
  };
  const literal = (ch) => {
    code.push(ch);
    bare.push(ch === '\n' ? '\n' : ' ');
  };
  const comment = (ch) => {
    const b = ch === '\n' ? '\n' : ' ';
    code.push(b);
    bare.push(b);
  };
  const regexMayStart = () => {
    if (prev === '' || '(,=:[!&|?{};+-*%<>~^'.includes(prev)) return true;
    const tail = code.slice(-12).join('');
    return /\b(return|typeof|case|do|else|in|of|void|yield|await|delete|throw|new)\s*$/.test(tail);
  };
  const quoted = (q) => {
    keep(text[i++]);
    while (i < n) {
      const c = text[i];
      if (c === '\\') {
        literal(text[i++]);
        if (i < n) literal(text[i++]);
      } else if (c === '\n') {
        return;
      } else if (c === q) {
        keep(text[i++]);
        return;
      } else literal(text[i++]);
    }
  };
  const regex = () => {
    const start = i;
    let inClass = false;
    let j = i + 1;
    for (; j < n; j++) {
      const c = text[j];
      if (c === '\n') return false;
      if (c === '\\') j++;
      else if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) break;
    }
    if (j >= n) return false;
    keep(text[start]);
    for (i = start + 1; i < j; i++) literal(text[i]);
    keep(text[i++]);
    while (i < n && /[a-z]/i.test(text[i])) keep(text[i++]);
    return true;
  };
  const template = () => {
    keep(text[i++]);
    while (i < n) {
      const c = text[i];
      if (c === '\\') {
        literal(text[i++]);
        if (i < n) literal(text[i++]);
      } else if (c === '`') {
        keep(text[i++]);
        return;
      } else if (c === '$' && text[i + 1] === '{') {
        keep(text[i++]);
        keep(text[i++]);
        prev = '{';
        codeUntil(true);
        if (i < n) keep(text[i++]);
      } else literal(text[i++]);
    }
  };
  const codeUntil = (closeOnBrace) => {
    let depth = 0;
    while (i < n) {
      const c = text[i];
      const d = text[i + 1];
      if (c === '/' && d === '/') {
        while (i < n && text[i] !== '\n') comment(text[i++]);
      } else if (c === '/' && d === '*') {
        comment(text[i++]);
        comment(text[i++]);
        while (i < n && !(text[i] === '*' && text[i + 1] === '/')) comment(text[i++]);
        if (i < n) {
          comment(text[i++]);
          comment(text[i++]);
        }
      } else if (c === "'" || c === '"') {
        quoted(c);
        prev = c;
      } else if (c === '`') {
        template();
        prev = '`';
      } else if (c === '/' && regexMayStart() && regex()) {
        prev = '/';
      } else {
        if (closeOnBrace && c === '{') depth++;
        if (closeOnBrace && c === '}') {
          if (depth === 0) return;
          depth--;
        }
        keep(c);
        if (!/\s/.test(c)) prev = c;
        i++;
      }
    }
  };
  codeUntil(false);
  return { code: code.join(''), bare: bare.join('') };
}

// ---- what a file imports ----

/** Every module a file loads: { spec, index, how, typeOnly, erased }; erased: not loaded at all. */
function importsOf(code) {
  const out = [];
  const stat = /(?<![\w$.])(import|export)\s+([^;=()'"`]*?)\bfrom\s*(['"])([^'"\n]+)\3/g;
  for (const m of code.matchAll(stat)) {
    const typeOnly = typeOnlyClause(m[2]);
    const erased = typeOnly && !m[2].trim().startsWith('{');
    out.push({ spec: m[4], index: m.index, how: 'import', typeOnly, erased });
  }
  for (const m of code.matchAll(/(?<![\w$.])import\s*(['"])([^'"\n]+)\1/g)) {
    out.push({ spec: m[2], index: m.index, how: 'import', typeOnly: false });
  }
  for (const m of code.matchAll(/(?<![\w$.])import\s*\(\s*(['"`])([^'"`\n]+)\1/g)) {
    out.push({ spec: m[2], index: m.index, how: 'import()', typeOnly: false });
  }
  for (const m of code.matchAll(/(?<![\w$])require\s*\(\s*(['"`])([^'"`\n]+)\1/g)) {
    out.push({ spec: m[2], index: m.index, how: 'require', typeOnly: false });
  }
  return out;
}

/** `type X`, `type { A }`, `type * as N`, or `{ type A, type B }`: erased, no call path. */
function typeOnlyClause(clause) {
  const c = clause.trim();
  if (/^type\s+\S/.test(c) && !/^type\s+from$/.test(c)) return true;
  const braces = /^\{([^}]*)\}$/.exec(c);
  if (!braces) return false;
  const specs = braces[1]
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');
  return specs.length > 0 && specs.every((s) => /^type\s+\S/.test(s));
}

function bannedModule(spec) {
  if (BANNED_BUILTINS.has(spec)) return true;
  return BANNED_PACKAGES.some((p) => spec === p || spec.startsWith(`${p}/`));
}

/** A call with a mail client's name as its argument: `x('nodemailer')`, `f(a)('imapflow/x')`. */
const MAIL_LOADER = new RegExp(
  `(?:([\\w$]+)|[)\\]])\\s*\\(\\s*(['"\`])((?:${MAIL_PACKAGES.join('|')})(?:/[^'"\`\\n]*)?)\\2\\s*[,)]`,
  'g',
);

function mailModule(spec) {
  return MAIL_PACKAGES.some((p) => spec === p || spec.startsWith(`${p}/`));
}

function reachesIntoEgress(rel, spec) {
  if (/^@erp\/egress\/src(\/|$)/.test(spec)) return true;
  if (!spec.startsWith('.')) return false;
  const target = posix.normalize(posix.join(posix.dirname(rel), spec));
  return `${target}/`.startsWith(EGRESS_SRC);
}

// ---- calls ----

/** True when the `fetch(` at `index` of `bare` opens a method or function definition. */
function isDefinition(bare, index, openParen) {
  const lineStart = bare.lastIndexOf('\n', index) + 1;
  const before = bare.slice(lineStart, index);
  if (/(^|[^\w$])function\s*\*?\s*$/.test(before)) return true;
  // A member starts a line or follows `{`, `;` or `,` of an object, class or type literal.
  const member =
    /(^|[{;,])\s*((public|private|protected|static|async|readonly|override|get|set)\s+)*$/;
  if (!member.test(before)) return false;
  // At the start of a line, a call continuing an expression (`a &&`, `? () =>`, `x =`, `(`)
  // is no member, even when a ternary's `:` follows it on the next line.
  const prevLine = bare.slice(0, lineStart).trimEnd();
  if (before.trim() === '' && /(?:[?:=([&|+\-*/%!~^<]|=>)$/.test(prevLine)) return false;
  let depth = 0;
  let j = openParen;
  for (; j < bare.length; j++) {
    if (bare[j] === '(') depth++;
    else if (bare[j] === ')' && --depth === 0) break;
  }
  const after = bare.slice(j + 1).match(/^\s*(\S)/);
  return after !== null && (after[1] === '{' || after[1] === ':');
}

function networkCalls(rel, text, code, bare) {
  const at = (index, what) => errors.push(`${rel}:${lineOf(text, index)}: ${what}`);
  const fetchCall = /(?<![\w$.])fetch\s*(?:<[^<>()]*>)?\s*(?:\?\.)?\s*\(/g;
  for (const m of bare.matchAll(fetchCall)) {
    if (!isDefinition(bare, m.index, m.index + m[0].length - 1)) {
      at(m.index, 'call of the global fetch( (calls go through @erp/egress)');
    }
  }
  const viaGlobal = new RegExp(`(?<![\\w$.])${GLOBALS}\\s*(?:\\?\\.|\\.)\\s*fetch\\b`, 'g');
  for (const m of bare.matchAll(viaGlobal)) {
    at(m.index, `use of ${m[0].replace(/\s+/g, '')} (calls go through @erp/egress)`);
  }
  const viaIndex = new RegExp(
    `(?<![\\w$.])${GLOBALS}\\s*(?:\\?\\.)?\\s*\\[\\s*(['"\`])fetch\\1\\s*\\]`,
    'g',
  );
  for (const m of code.matchAll(viaIndex)) {
    at(m.index, `use of ${m[0].replace(/\s+/g, '')} (calls go through @erp/egress)`);
  }
  const sockets = new RegExp(
    `(?<![\\w$.])new\\s+(?:${GLOBALS}\\s*\\.\\s*)?(WebSocket|EventSource)\\b`,
    'g',
  );
  for (const m of bare.matchAll(sockets))
    at(m.index, `new ${m[1]}( (calls go through @erp/egress)`);
  for (const m of bare.matchAll(/(?<![\w$])getBuiltinModule\s*\(/g)) {
    at(m.index, 'getBuiltinModule( (loads a module past this check; calls go through @erp/egress)');
  }
  for (const m of bare.matchAll(/(?<![\w$])setEgressForTests\b/g)) {
    if (rel !== SEAM_HOME) at(m.index, 'setEgressForTests outside a test folder');
  }
  for (const m of bare.matchAll(/(?<![\w$])setMailSocketForTests\b/g)) {
    at(m.index, 'setMailSocketForTests outside a test folder');
  }
  for (const imp of importsOf(code)) {
    if (reachesIntoEgress(rel, imp.spec)) {
      at(imp.index, `relative import into ${EGRESS_SRC} ('${imp.spec}'); import @erp/egress`);
    } else if (!imp.erased && reachesIntoSiteBrowser(rel, imp.spec)) {
      at(imp.index, `${imp.how} of ${imp.spec}, browser code of a site, in server code`);
    } else if (!imp.typeOnly && bannedModule(imp.spec)) {
      at(imp.index, `${imp.how} of ${imp.spec} (calls go through @erp/egress)`);
    }
  }
}

// ---- the run ----

const allowed = new Set(readAllow());
const files = sourceFiles(root, { extensions: codeExtensions });
let checked = 0;
for (const rel of files) {
  const test = isTestPath(rel);
  const text = read(root, rel);
  const { code, bare } = lex(text);
  if (!test) {
    for (const imp of importsOf(code)) {
      if (imp.spec === '@erp/egress/testing' || imp.spec.startsWith('@erp/egress/testing/')) {
        errors.push(
          `${rel}:${lineOf(text, imp.index)}: import of @erp/egress/testing outside a test folder`,
        );
      }
    }
  }
  const scanned = !test && inServerScope(rel) && !rel.startsWith(EGRESS_SRC) && !allowed.has(rel);
  if (!test && rel !== MAIL_HOME) {
    // A loader that is no import or require: `createRequire(import.meta.url)('nodemailer')`, or
    // `load('imapflow')` with `load` from createRequire. Outside server code, and in the files of
    // the allow list, `node:module` is not banned, so the call is what gives it away.
    for (const m of code.matchAll(MAIL_LOADER)) {
      if (m[1] === 'import' || m[1] === 'require') continue; // read by importsOf
      errors.push(`${rel}:${lineOf(text, m.index)}: load of ${m[3]} outside ${MAIL_HOME}`);
    }
  }
  if (!test && !scanned && rel !== MAIL_HOME) {
    // The mail clients outside their one file, where the network rules below do not read.
    for (const imp of importsOf(code)) {
      if (!imp.typeOnly && mailModule(imp.spec)) {
        errors.push(
          `${rel}:${lineOf(text, imp.index)}: ${imp.how} of ${imp.spec} outside ${MAIL_HOME}`,
        );
      }
    }
  }
  if (!scanned) continue;
  checked++;
  networkCalls(rel, text, code, bare);
}
finish(
  'egress-only',
  errors,
  `${files.length} files read, ${checked} server files checked for outward calls, ` +
    `${allowed.size} allowed in ${ALLOW_FILE}`,
);
