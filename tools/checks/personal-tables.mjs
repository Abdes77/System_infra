// The wall between two users of one tenant is code (docs/design/part-47.md section 3, points 3 and
// 4): row-level security separates tenants only. This check fails when
// 1. a file outside the allowed places names a personal table, by its SQL name in a string,
//    template or `.sql` file, or by its Drizzle export name in code;
// 2. a statement on a personal table inside `packages/{server,records}/src/personal/` takes
//    neither its condition nor its columns from `ownRows` or `ownColumns` (makers.ts and
//    person.ts aside, which hold the statements that go by no one user), or takes them for a
//    table the statement does not name (`ownRows('personal_users', …)` on the shares would go by
//    the person a page is shown to); the same holds for a text that is more than a table's bare
//    name in one of the files that may name the tables (packages/db/src/personal.ts, the table
//    lists): they are no place for a statement that goes by nobody (TUP5S09);
// 3. `personalUser` is used outside makers.ts, @erp/db and tests, or a maker of makers.ts outside
//    the one file its map names, or makers.ts exports a function no list names; and when one of the
//    three functions of person.ts, which go by a record, or `exportPersonal`, which goes by the
//    member it is given, is used outside the files of its list;
// 4. a file that calls `defineWebhookEvent` holds a topic `personal.` or takes a name of personal
//    code;
// 5. access code (permissions, the resolver, the record store, the request context and the
//    folders that decide or copy record data) imports personal code; a listed folder that is gone
//    fails too;
// 6. the list of tables here differs from the closed map of packages/db/src/personal.ts.
//
// What it cannot see, since it reads text and runs nothing:
// - a table name, a topic, a module path or an export name put together from pieces, written with
//   escapes or taken from a constant of another file, and a member read by a computed name
//   (`db[name]`);
// - a wrong user given to `ownRows`, a table asked of it that is no plain text (a variable), a
//   function of the same name that is not the one of @erp/db,
//   a parameter that has the name of a condition outside it, a condition changed afterwards
//   (`own.text = …`, `where += …`), and one that is there but does not bind the statement (in one
//   branch, after `or`, or for one of two joined tables);
// - SQL that the database runs by itself (a function or view of a migration), and a statement
//   on every table of a list (`TENANT_TABLES`, the catalog): the export, the restore, the move and
//   the deletion of a tenant read and write the personal tables without naming one;
// - a Drizzle statement in the file that defines the tables, and anything in `tools/kpi/personal/`
//   and the migrations, which may name them freely;
// - personal code reached through a file in between, which is neither access code nor personal;
// - a maker that the one file allowed to import it passes on under another name, and
//   `personalUser` when @erp/db itself does so;
// - code behind a quote, a backtick or a comment sign in JSX text, which it takes for a string or
//   a comment.
import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import {
  codeExtensions,
  finish,
  isTestPath,
  lineOf,
  read,
  repoRoot,
  rootFromArgs,
  sourceFiles,
} from './lib.mjs';

const root = rootFromArgs();

const SQL_TABLES = [
  'personal_users',
  'personal_layouts',
  'personal_fields',
  'personal_values',
  'personal_pages',
  'personal_page_shares',
];
const camel = (name) => name.replace(/_(\w)/g, (_, c) => c.toUpperCase());
const DRIZZLE = new Set(SQL_TABLES.map(camel));
// Unquoted names of SQL do not mind the case. A longer word that holds one is no hit.
const SQL_NAME = new RegExp(`(?<![\\w$])(${SQL_TABLES.join('|')})(?![\\w$])`, 'gi');

const MAP_FILE = 'packages/db/src/personal.ts';
const MAKERS = 'packages/server/src/personal/makers.ts';
const PERSON = 'packages/records/src/personal/person.ts';
const PERSONAL_FOLDERS = ['packages/server/src/personal/', 'packages/records/src/personal/'];
const STATEMENT_EXEMPT = [MAKERS, PERSON];
const NAMING_FILES = [
  'packages/db/src/tenant-tables.ts',
  'packages/db/src/schema/tenant.ts',
  MAP_FILE,
  'packages/db/src/copy/policies.ts',
];
const NAMING_FOLDERS = ['packages/db/migrations/', 'tools/kpi/personal/'];

/** Which file may import which maker. A new maker or importer is a line here, and is reviewed. */
const MAKER_IMPORTERS = {
  sweepUser: ['packages/server/src/personal/sweep.ts'],
  forgetUser: ['packages/server/src/personal/forget.ts'],
  sharedPageOwner: [],
  resetUser: [],
  exportUser: ['packages/server/src/personal/export.ts'],
};
/** The other functions makers.ts may export: the two judging makers and its statements. */
const MAKERS_OTHER = ['personalCaller', 'personalReader', 'sweepPage', 'stampSwept'];

/**
 * Functions that hand out or delete the own things of whoever is named, without asking anybody's
 * access: the file they stand in, the one index that passes them on, each by its own name, and which
 * file may use which. A new one is a line here, and is reviewed.
 */
const LISTED_FUNCTIONS = [
  {
    file: PERSON,
    index: 'packages/records/src/index.ts',
    importers: {
      personalOnRecord: ['packages/server-admin/src/procedures/personal-data.ts'],
      // Nobody yet: T12I's erasure of a record, and its list that is run again after a restore.
      erasePersonalOnRecord: [],
      erasePersonalOnRecordIn: [],
    },
  },
  {
    // It wraps the maker `exportUser`: free for all, it would open what that maker's list closes.
    file: 'packages/server/src/personal/export.ts',
    index: 'packages/server/src/index.ts',
    importers: { exportPersonal: ['packages/server-admin/src/procedures/personal-data.ts'] },
    // A parameter of the same name, about the rule `export`; @erp/config cannot import @erp/server.
    others: ['packages/config/src/resolve.ts'],
  },
];

// Personal code: these places of the four packages.
const PERSONAL_CODE =
  /^packages\/(db\/src\/personal(\.[cm]?[jt]s|\/|$)|(config|records|server)\/src\/personal(\.[cm]?[jt]s|\/|$))/;
const PERSONAL_PACKAGE_PATH = /^@erp\/(db|config|records|server)\/(.*\/)?personal([./]|$)/;
const PERSONAL_PACKAGES = ['db', 'config', 'records', 'server'];

/** Access code: a trailing slash is a folder. */
const ACCESS_CODE = [
  'packages/permissions/',
  'packages/config/src/resolve.ts',
  'packages/records/src/store/',
  'packages/server/src/context.ts',
  // Every folder that decides what a caller gets, or copies record data to another place. The last
  // nine since TUP5S09, `finance` and `intake` since the merge of main 5067f0a71 (stored document
  // files, staged rows), `activity`, `middleware` (it builds the context every access decision reads)
  // and `notifications` (record text in mails) since the review of TUP5S09: none of them imported
  // personal code, and none has a reason to.
  ...[
    'activity',
    'ai',
    'assistant',
    'comments',
    'datasources',
    'device',
    'experiments',
    'feed',
    'finance',
    'import-schedules',
    'imports',
    'intake',
    'jobs',
    'knowledge',
    'middleware',
    'notifications',
    'offline',
    'portal',
    'print',
    'reports',
    'shell',
    'totals',
    'voice',
    'webhooks',
    'workflows',
  ].map((name) => `packages/server/src/${name}/`),
  'packages/server/src/procedures/search.ts',
  'packages/server/src/procedures/csv.ts',
];
const ACCESS_EXEMPT = [
  'packages/server/src/jobs/personal-sweep.ts',
  'packages/server/src/assistant/rules/personal.ts',
];

const isTest = (rel) => isTestPath(rel) || (rel.startsWith('tools/') && /\/test\//.test(rel));

// ---------- reading code: tokens with their punctuation, templates with their holes ----------

const WORD = /[A-Za-z_$][\w$]*/y;
const PUNCT = /===|!==|=>|==|!=|<=|>=|\S/y;
const REGEX = /\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/y;
const BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'throw', 'yield', 'await']);

const sticky = (pattern, text, at) => {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0];
};

/**
 * The tokens of `text` in order, comments and regular expressions left out: `{ t, v, at }` with
 * `t` one of `id`, `str`, `punct`. A template is one `str` whose `v` is its text without the
 * holes; the tokens of the holes follow it, and `holes` names their ranges in the list.
 */
function lex(text) {
  const out = [];
  const regexMayStart = () => {
    const last = out.at(-1);
    if (last === undefined) return true;
    if (last.t === 'str') return false;
    if (last.t === 'id') return BEFORE_REGEX.has(last.v);
    // Behind a digit it is a division: `1 / n`.
    return !/[)\]}<\d]/.test(last.v);
  };
  /** A quoted string that closes on its line, or null. */
  const quoted = (i) => {
    const q = text[i];
    for (let j = i + 1; j < text.length && text[j] !== '\n'; j++) {
      if (text[j] === '\\') j++;
      else if (text[j] === q) return { v: text.slice(i + 1, j), end: j + 1 };
    }
    return null;
  };
  const template = (i) => {
    const token = { t: 'str', v: '', at: i, holes: [], template: true };
    out.push(token);
    let j = i + 1;
    while (j < text.length && text[j] !== '`') {
      if (text[j] === '\\') {
        token.v += text.slice(j, j + 2);
        j += 2;
      } else if (text[j] === '$' && text[j + 1] === '{') {
        const from = out.length;
        j = code(j + 2, true);
        token.holes.push([from, out.length]);
        token.v += ' ';
      } else token.v += text[j++];
    }
    return j + 1;
  };
  /** Reads from `i`; with `hole`, up to and past the brace that closes it. */
  const code = (i, hole) => {
    let depth = 0;
    while (i < text.length) {
      const c = text[i];
      if (/\s/.test(c)) i++;
      else if (c === '/' && text[i + 1] === '/') {
        while (i < text.length && text[i] !== '\n') i++;
      } else if (c === '/' && text[i + 1] === '*') {
        const end = text.indexOf('*/', i + 2);
        i = end === -1 ? text.length : end + 2;
      } else if (c === '`') i = template(i);
      else if ((c === "'" || c === '"') && quoted(i) !== null) {
        const found = quoted(i);
        out.push({ t: 'str', v: found.v, at: i });
        i = found.end;
      } else if (c === '/' && regexMayStart() && sticky(REGEX, text, i)) {
        i += sticky(REGEX, text, i).length;
      } else if (/[A-Za-z_$]/.test(c)) {
        const v = sticky(WORD, text, i);
        out.push({ t: 'id', v, at: i });
        i += v.length;
      } else {
        const v = sticky(PUNCT, text, i);
        if (v === '{') depth++;
        if (v === '}') {
          if (hole && depth === 0) return i + 1;
          depth--;
        }
        out.push({ t: 'punct', v, at: i });
        i += v.length;
      }
    }
    return i;
  };
  code(0, false);
  return out;
}

// ---------- imports and re-exports ----------

/**
 * The names of `{ a, b as c, type d }`, whose `{` is at `i`: each with the name it has in the
 * other module, the one it gets (`as`), whether it is a type, and its token. `end` is behind the `}`.
 */
function braceNames(tokens, i) {
  const names = [];
  let element = [];
  let j = i + 1;
  for (; j < tokens.length; j++) {
    const { v } = tokens[j];
    if (v !== ',' && v !== '}') {
      element.push(tokens[j]);
      continue;
    }
    const type = element[0]?.v === 'type' && element.length > 1 && element[1].v !== 'as';
    const token = element[type ? 1 : 0];
    if (token) names.push({ name: token.v, as: element.at(-1).v, type, token });
    element = [];
    if (v === '}') break;
  }
  return { names, end: j + 1 };
}

/**
 * Every import and re-export: `{ spec, at, form, names, namespace, type }`. `form` is `import`,
 * `export` or `dynamic` (also `require`). A spec that is no plain string is left out.
 */
function moduleUses(tokens) {
  const uses = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.t !== 'id' || tokens[i - 1]?.v === '.') continue;
    const add = (form, spec, more) => {
      if (spec?.t === 'str') uses.push({ form, spec: spec.v, at: token.at, names: [], ...more });
    };
    if (token.v === 'require' && tokens[i + 1]?.v === '(') add('dynamic', tokens[i + 2]);
    if (token.v !== 'import' && token.v !== 'export') continue;
    if (token.v === 'import' && tokens[i + 1]?.v === '(') add('dynamic', tokens[i + 2]);
    else if (token.v === 'import' && tokens[i + 1]?.t === 'str') add('import', tokens[i + 1]);
    else {
      let j = i + 1;
      const type = tokens[j]?.v === 'type' && !['from', ',', '='].includes(tokens[j + 1]?.v);
      if (type) j++;
      // `export const …`, `export function …` and the like take nothing from another module.
      if (token.v === 'export' && !['{', '*'].includes(tokens[j]?.v)) continue;
      let names = [];
      let namespace = null;
      let star = false;
      for (; j < tokens.length && tokens[j].v !== ';'; j++) {
        if (tokens[j].v === '{') {
          const found = braceNames(tokens, j);
          names = found.names;
          j = found.end - 1;
          // A list without `from` ends here.
          if (tokens[j + 1]?.v !== 'from') break;
        } else if (tokens[j].v === '*') {
          star = true;
          if (tokens[j + 1]?.v === 'as') namespace = tokens[j + 2]?.v ?? null;
        } else if (tokens[j].v === 'from' && tokens[j + 1]?.t === 'str') break;
        else if (tokens[j].v === '(' || tokens[j].v === '=') break;
      }
      const more = { names, namespace, star, type };
      if (tokens[j]?.v === 'from') add(token.v, tokens[j + 1], more);
      else if (token.v === 'export' && names.length > 0) {
        uses.push({ form: 'export', spec: null, at: token.at, ...more });
      }
    }
  }
  return uses;
}

/** The path from the root an import means, or null for a package name. */
const target = (rel, spec) =>
  spec.startsWith('.') ? posix.normalize(posix.join(posix.dirname(rel), spec)) : null;

const isPersonalSpec = (rel, spec) =>
  PERSONAL_CODE.test(target(rel, spec) ?? spec) || PERSONAL_PACKAGE_PATH.test(spec);

const isMakersSpec = (rel, spec) =>
  /(^|\/)personal\/makers(\.[cm]?[jt]s)?$/.test(target(rel, spec) ?? spec);

/** What the four packages export from their personal code, by their index files. */
function personalNames() {
  const names = new Map();
  for (const name of PERSONAL_PACKAGES) {
    const index = `packages/${name}/src/index.ts`;
    const base = existsSync(join(root, index)) ? root : repoRoot;
    if (!existsSync(join(base, index))) continue;
    const text = read(base, index);
    const found = moduleUses(lex(text)).filter(
      (u) => u.form === 'export' && u.spec !== null && isPersonalSpec(index, u.spec),
    );
    for (const use of found) {
      if (!use.star) continue;
      errors.push(
        `${index}:${lineOf(text, use.at)}: exports personal code whole; name each export, so that access code can be held to it`,
      );
    }
    names.set(`@erp/${name}`, new Set(found.flatMap((u) => u.names.map((n) => n.as))));
  }
  return names;
}

/** Where a file takes something from personal code: `{ at, what }`. */
function personalUses(rel, tokens, uses, exported) {
  const out = [];
  for (const use of uses) {
    if (use.spec === null) continue;
    if (isPersonalSpec(rel, use.spec)) {
      out.push({ at: use.at, what: use.spec });
      continue;
    }
    const names = exported.get(use.spec);
    if (!names) continue;
    for (const n of use.names) {
      if (names.has(n.name)) out.push({ at: n.token.at, what: `${n.name} of ${use.spec}` });
    }
    // Through a namespace or a dynamic import the name stands somewhere else in the file: as a
    // member, or taken out by `const { name } = db`.
    if (use.form !== 'dynamic' && !use.namespace) continue;
    for (const [i, t] of tokens.entries()) {
      const used = t.t === 'id' || tokens[i - 1]?.v === '[';
      if (used && names.has(t.v)) out.push({ at: t.at, what: `${t.v} of ${use.spec}` });
    }
  }
  return out;
}

// ---------- the statements of the personal folders ----------

/** For each token, the positions of the braces that stand open around it, outermost first. */
function blocksOf(tokens) {
  const open = [];
  return tokens.map((token, i) => {
    if (token.t === 'punct' && token.v === '}') open.pop();
    const at = [...open];
    if (token.t === 'punct' && token.v === '{') open.push(i);
    return at;
  });
}

const OWN_MAKERS = new Set(['ownRows', 'ownColumns']);
const callsOwn = (tokens, i) => OWN_MAKERS.has(tokens[i]?.v) && tokens[i + 1]?.v === '(';
/** The table the call of the two at `i` asks for, in lower case; null when it is no plain text. */
const askedTable = (tokens, i) => {
  const arg = tokens[i + 2];
  return arg?.t === 'str' && !arg.holes?.length ? arg.v.trim().toLowerCase() : null;
};
/** A text that is a table's name and nothing more, with or without the schema. */
const BARE_NAME = new RegExp(`^\\s*(tenant\\.)?(${SQL_TABLES.join('|')})\\s*$`, 'i');

const DECLARES = new Set(['const', 'let', 'var']);

/**
 * Every declaration and assignment of a name, in order: `{ name, i, own, declared }`, `i` its place,
 * `own` when from the two. A declaration with a type or of a loop (`const own: T`, `const own of`)
 * is not followed: its name does not count, and hides one of the same name outside.
 */
function assignments(tokens) {
  const out = [];
  for (const [i, token] of tokens.entries()) {
    const next = tokens[i + 1];
    if (DECLARES.has(token.v) && token.t === 'id' && next?.t === 'id' && tokens[i + 2]?.v !== '=') {
      out.push({ name: next.v, i: i + 1, own: false, declared: true });
    }
    if (token.v !== '=' || token.t !== 'punct') continue;
    const own = callsOwn(tokens, i + 1);
    const table = own ? askedTable(tokens, i + 1) : null;
    let j = i - 1;
    if (tokens[j]?.v === '}') {
      // `const { text, columns: c } = ownRows(…)`: the names that are bound, the parameters aside.
      const names = [];
      for (j--; j >= 0 && tokens[j].v !== '{'; j--) {
        if (tokens[j].t !== 'id' || tokens[j + 1]?.v === ':') continue;
        const key = tokens[j - 1]?.v === ':' ? tokens[j - 2]?.v : tokens[j].v;
        names.push({ name: tokens[j].v, own: own && key !== 'params' });
      }
      const declared = DECLARES.has(tokens[j - 1]?.v);
      out.push(...names.map((n) => ({ ...n, i, declared, table })));
    } else if (tokens[j]?.t === 'id' && tokens[j - 1]?.v !== '.') {
      out.push({ name: tokens[j].v, i, own, declared: DECLARES.has(tokens[j - 1]?.v), table });
    }
  }
  return out;
}

/**
 * Whether a hole of the template at `at` takes the call of `ownRows` or `ownColumns`, or a name
 * whose last assignment that can be seen there, inside a function, is from one of them and which
 * nothing in that function sets to something else afterwards, be it in one branch. `yes` only when
 * the table that was asked for is one the template names (or cannot be read: a variable); `other`
 * names a table that was asked for and is not in the statement.
 */
function takesOwn(tokens, at, blocks, assigned) {
  const template = tokens[at];
  const named = new Set(
    [...template.v.replace(/\\./gs, ' ').matchAll(SQL_NAME)].map((m) => m[1].toLowerCase()),
  );
  const visible = (a) => a.i < at && blocks[a.i].every((b) => blocks[at].includes(b));
  const spoils = (a, last) =>
    a.name === last.name &&
    !a.own &&
    !a.declared &&
    a.i > last.i &&
    blocks[last.i].every((b) => blocks[a.i].includes(b));
  let other = null;
  const fits = (table) => {
    if (table === null || named.has(table)) return true;
    other ??= table;
    return false;
  };
  const yes = (template.holes ?? []).some(([from, to]) => {
    for (let i = from; i < to; i++) {
      if (callsOwn(tokens, i)) {
        if (fits(askedTable(tokens, i))) return true;
        continue;
      }
      if (tokens[i].t !== 'id' || tokens[i - 1]?.v === '.') continue;
      // The parameters are no condition and no columns.
      if (tokens[i + 1]?.v === '.' && tokens[i + 2]?.v === 'params') continue;
      const last = assigned.findLast((a) => a.name === tokens[i].v && visible(a));
      if (!last?.own || blocks[last.i].length === 0) continue;
      if (!assigned.some((a) => spoils(a, last)) && fits(last.table)) return true;
    }
    return false;
  });
  return { yes, other };
}

// ---------- the rules ----------

const errors = [];
const NEEDED =
  /personal|sweepUser|forgetUser|sharedPageOwner|resetUser|exportUser|defineWebhookEvent/i;

/** The closed map of @erp/db and the list here name the same tables. */
function checkMap() {
  if (!existsSync(join(root, MAP_FILE))) return;
  const text = read(root, MAP_FILE);
  const map = /\bOWNER_COLUMN\b[^=]*=\s*Object\.freeze\(\{([^}]*)\}\)/.exec(text);
  const there = [...(map?.[1] ?? '').matchAll(/^\s*['"]?(\w+)['"]?\s*:/gm)].map((m) => m[1]);
  const differ = [
    ...there.filter((t) => !SQL_TABLES.includes(t)),
    ...SQL_TABLES.filter((t) => !there.includes(t)),
  ];
  if (differ.length > 0) {
    errors.push(
      `${MAP_FILE}:${lineOf(text, map?.index ?? 0)}: the map OWNER_COLUMN and the list of tools/checks/personal-tables.mjs differ in ${differ.join(', ')}`,
    );
  }
}

/** In the workspace itself every listed place exists, so that a rename cannot open one. */
function checkPlaces() {
  if (!existsSync(join(root, 'pnpm-workspace.yaml'))) return;
  for (const place of [...ACCESS_CODE, MAP_FILE, MAKERS]) {
    if (!existsSync(join(root, place))) {
      errors.push(
        `${place.replace(/\/$/, '')}:1: is gone: put its new place into the lists of tools/checks/personal-tables.mjs`,
      );
    }
  }
}

function checkSql(text, add) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  const code = text.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, blank);
  for (const m of code.matchAll(SQL_NAME)) {
    add(m.index, `names the personal table ${m[1]}; SQL on it belongs to a migration`);
  }
}

function checkMakersExports(tokens, add) {
  const known = new Set([...Object.keys(MAKER_IMPORTERS), ...MAKERS_OTHER]);
  const judge = (name, at) => {
    if (!known.has(name)) {
      add(at, `exports ${name}, which no list of tools/checks/personal-tables.mjs names`);
    }
  };
  for (const [i, token] of tokens.entries()) {
    if (token.v !== 'export' || token.t !== 'id') continue;
    let j = i + 1;
    if (['interface', 'type'].includes(tokens[j]?.v)) continue;
    if (tokens[j]?.v === 'async') j++;
    const v = tokens[j]?.v;
    if (['function', 'const', 'let', 'var', 'class'].includes(v)) {
      if (tokens[j + 1]?.v === '*') j++;
      judge(tokens[j + 1]?.v, token.at);
    } else if (v === '{') {
      for (const n of braceNames(tokens, j).names) {
        if (n.type) continue;
        judge(n.name, token.at);
        // A maker keeps its name, by which its importers are judged.
        if (n.as !== n.name) add(token.at, `exports ${n.name} under another name, ${n.as}`);
      }
    } else judge(v, token.at);
  }
}

function checkImporters(rel, tokens, uses, add) {
  // `personalUser` in any form: imported, renamed, re-exported or read from a namespace.
  if (rel !== MAKERS && !rel.startsWith('packages/db/src/')) {
    const types = new Set(
      uses.flatMap((u) => u.names.filter((n) => u.type || n.type).map((n) => n.token)),
    );
    for (const [i, t] of tokens.entries()) {
      const used = t.t === 'id' || tokens[i - 1]?.v === '[';
      if (used && t.v === 'personalUser' && !types.has(t)) {
        add(t.at, `uses personalUser; a PersonalUser is made by ${MAKERS} alone`);
      }
    }
  }
  if (rel === MAKERS) return;
  for (const use of uses) {
    const fromMakers = use.spec !== null && isMakersSpec(rel, use.spec);
    if (fromMakers && (use.form === 'dynamic' || use.star)) {
      add(use.at, `takes ${MAKERS} whole; import the one maker by its name`);
    }
    for (const n of use.names) {
      if (!Object.hasOwn(MAKER_IMPORTERS, n.name) || use.type || n.type) continue;
      if (use.form === 'export' && (fromMakers || MAKER_IMPORTERS[n.name].includes(rel))) {
        add(n.token.at, `passes the maker ${n.name} on; it stays with its one importer`);
      } else if (fromMakers && !MAKER_IMPORTERS[n.name].includes(rel)) {
        const may = MAKER_IMPORTERS[n.name].join(', ') || 'no file';
        add(
          n.token.at,
          `imports the maker ${n.name}, which ${may} may import (the map of tools/checks/personal-tables.mjs)`,
        );
      }
    }
  }
}

/** The functions of a list ask nobody's access: each has its own few files. */
function checkListedFunctions({ file, index, importers, others = [] }, rel, tokens, uses, add) {
  if (rel === file || others.includes(rel)) return;
  const ending = file.slice(file.indexOf('/personal/') + 1).replace(/\.ts$/, '');
  const isFile = (spec) => {
    if (spec === null) return false;
    const path = (target(rel, spec) ?? spec).replace(/\.[cm]?[jt]s$/, '');
    return path === ending || path.endsWith(`/${ending}`);
  };
  const types = new Set(
    uses.flatMap((u) => u.names.filter((n) => u.type || n.type).map((n) => n.token)),
  );
  for (const use of uses) {
    if (isFile(use.spec) && (use.form === 'dynamic' || use.star)) {
      add(use.at, `takes ${file} whole; import the one function by its name`);
    }
    for (const n of use.names) {
      if (use.form !== 'export' || types.has(n.token)) continue;
      if (!Object.hasOwn(importers, n.name)) continue;
      if (rel !== index || n.as !== n.name) {
        add(n.token.at, `passes ${n.name} on; ${index} alone does, by its own name`);
      }
    }
  }
  if (rel === index) return;
  // In any form: imported, renamed, or read from a namespace.
  for (const [i, t] of tokens.entries()) {
    const used = t.t === 'id' || tokens[i - 1]?.v === '[';
    if (!used || types.has(t) || !Object.hasOwn(importers, t.v)) continue;
    const may = importers[t.v];
    if (may.includes(rel)) continue;
    add(
      t.at,
      `uses ${t.v}, which ${may.join(', ') || 'no file'} may import (the map of tools/checks/personal-tables.mjs)`,
    );
  }
}

const isBarred = (rel) =>
  !ACCESS_EXEMPT.includes(rel) &&
  ACCESS_CODE.some((p) => (p.endsWith('/') ? rel.startsWith(p) : rel === p));

function checkCode(rel, text, exported, add) {
  const tokens = lex(text);
  const uses = moduleUses(tokens);
  const inFolder = PERSONAL_FOLDERS.some((f) => rel.startsWith(f));
  const mayName =
    NAMING_FILES.includes(rel) || NAMING_FOLDERS.some((f) => rel.startsWith(f)) || inFolder;
  const statements = inFolder && !STATEMENT_EXEMPT.includes(rel);
  // A file that may name the tables is no place for a statement that goes by nobody.
  const namesOnly = NAMING_FILES.includes(rel);
  const blocks = statements || namesOnly ? blocksOf(tokens) : [];
  const assigned = statements || namesOnly ? assignments(tokens) : [];
  /** The failure of a statement at `i` that is not bound to its user, if it is one. */
  const judgeStatement = (i, token, name) => {
    const { yes, other } = takesOwn(tokens, i, blocks, assigned);
    if (yes) return;
    add(
      token.at,
      other === null
        ? `a statement on ${name} without ownRows or ownColumns (in a hole of the template, or a name assigned from one in the same function)`
        : `a statement on ${name} with the rows of ${other}: ownRows and ownColumns are asked for the table the statement names`,
    );
  };

  for (const [i, token] of tokens.entries()) {
    // A Drizzle name stands in code, or as a computed member.
    const drizzle = (token.t === 'id' || tokens[i - 1]?.v === '[') && DRIZZLE.has(token.v);
    // An escape such as `\n` right before a name is no letter of it.
    const sql =
      token.t === 'str' ? [...token.v.replace(/\\./gs, ' ').matchAll(SQL_NAME)][0]?.[1] : undefined;
    const name = drizzle ? token.v : sql;
    // The table that `ownRows` or `ownColumns` is asked for is no statement.
    const asked = !token.template && tokens[i - 1]?.v === '(' && callsOwn(tokens, i - 2);
    if (name === undefined || (mayName && asked)) continue;
    if (!mayName) {
      add(
        token.at,
        `names the personal table ${name}; it belongs to ${PERSONAL_FOLDERS.join(' or ')}`,
      );
    } else if (statements && drizzle) {
      add(
        token.at,
        `uses ${name}: a statement here is SQL text with its rows from ownRows or ownColumns`,
      );
    } else if (statements) {
      judgeStatement(i, token, name);
    } else if (namesOnly && !drizzle && !BARE_NAME.test(token.v)) {
      judgeStatement(i, token, name);
    }
  }

  if (rel === MAKERS) checkMakersExports(tokens, add);
  checkImporters(rel, tokens, uses, add);
  for (const list of LISTED_FUNCTIONS) checkListedFunctions(list, rel, tokens, uses, add);

  const webhook = tokens.some((t) => t.t === 'id' && t.v === 'defineWebhookEvent');
  const barred = isBarred(rel);
  if (!webhook && !barred) return;
  const taken = personalUses(rel, tokens, uses, exported);
  if (barred) {
    for (const use of taken) add(use.at, `access code imports personal code: ${use.what}`);
  }
  if (webhook) {
    for (const use of taken) add(use.at, `a webhook event takes from personal code: ${use.what}`);
    for (const t of tokens) {
      if (t.t === 'str' && t.v.startsWith('personal.')) {
        add(
          t.at,
          'no webhook event is registered for a personal. topic: a receiver would learn who changes their own app',
        );
      }
    }
  }
}

checkMap();
checkPlaces();
const exported = personalNames();
const files = sourceFiles(root, {
  folders: ['apps', 'packages', 'tools', 'templates'],
  extensions: [...codeExtensions, '.sql'],
  // The checks and their fixtures name everything.
  skip: (rel) => rel === 'tools/checks',
});
for (const rel of files) {
  if (isTest(rel)) continue;
  const text = read(root, rel);
  // Access code and the personal folders are read whole: what they take from personal code, or from
  // a file beside them, need not say so.
  const whole = isBarred(rel) || PERSONAL_FOLDERS.some((f) => rel.startsWith(f));
  if (!whole && !NEEDED.test(text)) continue;
  const add = (at, what) => errors.push(`${rel}:${lineOf(text, at)}: ${what}`);
  if (!rel.endsWith('.sql')) checkCode(rel, text, exported, add);
  else if (!NAMING_FOLDERS.some((f) => rel.startsWith(f))) checkSql(text, add);
}
finish('personal-tables', [...new Set(errors)], `${files.length} files`);
