// @vitest-environment node
// `src` uses nothing whose last digit or answer can differ between machines (spec Q41.210). The
// files are read as tokens: comments are dropped, and text inside strings, templates and regular
// expressions is no code. What cannot be read (an unfinished string) is an error, never skipped.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

interface Token {
  kind: 'word' | 'number' | 'text' | 'sign';
  /** The word or sign as written; the content of a text. */
  value: string;
  line: number;
}

/** Words after which a `/` starts a regular expression, not a division. */
const BEFORE_VALUE = new Set(
  'return typeof case in of new delete void throw instanceof else do await yield'.split(' '),
);
const NUMBER = /(?:0[xob][\da-f_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:e[+-]?\d+)?)n?/iy;
const WORD = /[\p{ID_Start}$_#][\p{ID_Continue}$]*/uy;
const REGEX = /\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/y;
const STRING = /'(?:\\[\s\S]|[^'\\\n])*'|"(?:\\[\s\S]|[^"\\\n])*"/y;

/** Whether a value ends at `at`: a `/` after it divides, and a `[` after it reads a member. */
function endsValue(all: Token[], at: number): boolean {
  const token = all[at];
  if (!token) return false;
  if (token.kind !== 'sign') {
    const before = all[at - 1];
    const isMember = before?.kind === 'sign' && ['.', '?.'].includes(before.value);
    return token.kind !== 'word' || isMember || !BEFORE_VALUE.has(token.value);
  }
  if (token.value === '++' || token.value === '--') return endsValue(all, at - 1);
  return [')', ']', '}'].includes(token.value);
}

export function tokens(source: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const lineAt = (at: number) => source.slice(0, at).split('\n').length;
  const add = (kind: Token['kind'], value: string, at: number) =>
    out.push({ kind, value, line: lineAt(at) });
  const match = (re: RegExp) => {
    re.lastIndex = i;
    return re.exec(source)?.[0];
  };
  const afterValue = () => endsValue(out, out.length - 1);

  /** A template from its backtick on: its text, and the tokens of every `${ }` in it. */
  const template = () => {
    const start = i;
    let text = '';
    i += 1;
    while (source[i] !== '`') {
      if (i >= source.length) throw new Error(`line ${lineAt(start)}: unfinished template`);
      if (source.startsWith('${', i)) {
        add('sign', '(', i);
        i += 2;
        code('}');
        add('sign', ')', i);
        i += 1;
      } else if (source[i] === '\\') {
        i += 2;
      } else {
        text += source[i];
        i += 1;
      }
    }
    i += 1;
    add('text', text, start);
  };

  /** Reads code up to the end, or up to the `}` that closes a template's `${`. */
  const code = (end?: '}') => {
    let open = 0;
    while (i < source.length) {
      const c = source[i] as string;
      if (/\s/.test(c)) {
        i += 1;
      } else if (source.startsWith('//', i)) {
        const next = source.indexOf('\n', i);
        i = next < 0 ? source.length : next;
      } else if (source.startsWith('/*', i)) {
        const close = source.indexOf('*/', i + 2);
        if (close < 0) throw new Error(`line ${lineAt(i)}: unfinished comment`);
        i = close + 2;
      } else if (c === '`') {
        template();
      } else if (c === "'" || c === '"') {
        const text = match(STRING);
        if (!text) throw new Error(`line ${lineAt(i)}: unfinished string`);
        add('text', text.slice(1, -1), i);
        i += text.length;
      } else if (c === '/' && !afterValue()) {
        const regex = match(REGEX);
        if (!regex) throw new Error(`line ${lineAt(i)}: unfinished regular expression`);
        add('text', regex, i);
        i += regex.length;
      } else if (
        /^![^=]/.test(source.slice(i, i + 2)) &&
        /\S/.test(source[i - 1] ?? ' ') &&
        afterValue()
      ) {
        i += 1; // `x!` of TypeScript says nothing at run time
      } else {
        const number = match(NUMBER);
        const word = number ? undefined : match(WORD);
        if (number || word) {
          add(number ? 'number' : 'word', (number ?? word) as string, i);
          i += (number ?? word)?.length as number;
          continue;
        }
        if (c === '}' && end && open === 0) return;
        if (c === '{') open += 1;
        if (c === '}') open -= 1;
        const double = ['**', '++', '--'].find((two) => source.startsWith(two, i));
        const sign = double ?? (/^\?\.(?!\d)/.test(source.slice(i, i + 3)) ? '?.' : c);
        add('sign', sign, i);
        i += sign.length;
      }
    }
    if (end) throw new Error('unfinished ${ in a template');
  };

  code();
  return out;
}

const MATH: ReadonlySet<string> = new Set(['abs', 'floor', 'ceil', 'min', 'max', 'sqrt']);
/** For the generators of test input, whose numbers must also be the same on every machine. */
const GENERATOR_MATH: ReadonlySet<string> = new Set(['floor', 'imul', 'min', 'max']);
const NUMBER_MEMBERS = new Set(['isInteger', 'isSafeInteger', 'isFinite', 'MAX_SAFE_INTEGER']);
const REFUSED_NAMES = new Set(['Intl', 'performance', 'process', 'globalThis', 'crypto']);
const REFUSED_MEMBERS =
  /^(?:toLocale\w*|localeCompare|toFixed|toPrecision|toDateString|toTimeString|getTimezoneOffset|[gs]et(?:FullYear|Year|Month|Date|Day|Hours|Minutes|Seconds|Milliseconds))$/;

/**
 * One line per refused thing in `source`; `file` is its path from the package (`src/day.ts`), `math` the
 * members of `Math` it may use.
 */
export function sourceViolations(file: string, source: string, math = MATH): string[] {
  const found: string[] = [];
  const all = tokens(source);
  const sign = (at: number, ...values: string[]) =>
    all[at]?.kind === 'sign' && values.includes(all[at].value);
  /** The member read from the name at `at`: `x.name`, `x?.name`, `x['name']`; else `undefined`. */
  const member = (at: number): string | undefined => {
    let next = at + 1;
    if (sign(next, '.', '?.')) {
      if (all[next + 1]?.kind === 'word') return all[next + 1]?.value;
      next += 1;
    }
    const text = all[next + 1];
    return sign(next, '[') && text?.kind === 'text' && sign(next + 2, ']') ? text.value : undefined;
  };
  /** The arguments of the call whose `(` is at `at`, each as its tokens. */
  const callArguments = (at: number): Token[][] => {
    const list: Token[][] = [[]];
    let depth = 0;
    for (let k = at + 1; k < all.length; k += 1) {
      if (sign(k, ')', ']', '}')) {
        if (depth === 0) break;
        depth -= 1;
      } else if (sign(k, '(', '[', '{')) depth += 1;
      if (depth === 0 && sign(k, ',')) list.push([]);
      else list.at(-1)?.push(all[k] as Token);
    }
    return list;
  };

  let depth = 0;
  for (const [at, token] of all.entries()) {
    const refuse = (what: string) => found.push(`${file}:${token.line} ${what}`);
    if (token.kind === 'sign') {
      if (['(', '[', '{'].includes(token.value)) depth += 1;
      if ([')', ']', '}'].includes(token.value)) depth -= 1;
      if (token.value === '**') refuse('**');
      continue;
    }
    // `x['name']`, `{ 'name': y }` and `{ ['name']: y }` name a member as `x.name` does; the text
    // of a list (`['name']`), of a choice (`a ? 'name' : 'other'`) or of both does not.
    const inBrackets = sign(at - 1, '[') && sign(at + 1, ']');
    const quoted =
      token.kind === 'text' &&
      ((inBrackets &&
        (endsValue(all, at - 2) ||
          sign(at - 2, '?.') ||
          (sign(at - 2, '{', ',') && sign(at + 2, ':')))) ||
        (sign(at - 1, '{', ',') && sign(at + 1, ':')));
    if (token.kind !== 'word' && !quoted) continue;
    const name = token.value;
    if (REFUSED_MEMBERS.test(name)) refuse(name);
    if (name === 'sort' || name === 'toSorted') {
      let open = quoted ? at + 2 : at + 1;
      if (sign(open, '?.')) open += 1;
      if (sign(open, '(')) {
        const [first] = callArguments(open) as [Token[]];
        if (first.length === 0 || (first.length === 1 && first[0]?.value === 'undefined')) {
          refuse(`${name} without a comparison function`);
        }
      }
    }
    if (REFUSED_NAMES.has(name)) refuse(name);
    if (quoted) {
      if (['Math', 'Date'].includes(name)) refuse(name);
      continue;
    }
    if (name === 'Math' && !math.has(member(at) ?? '')) refuse(`Math.${member(at) ?? '?'}`);
    if (name === 'Number' && !sign(at + 1, '(')) {
      const used = member(at);
      if (used !== undefined && !NUMBER_MEMBERS.has(used)) refuse(`Number.${used}`);
    }
    if (name === 'Date') {
      const isNew = all[at - 1]?.kind === 'word' && all[at - 1]?.value === 'new';
      let allowed = !isNew && member(at) === 'UTC';
      if (isNew && sign(at + 1, '(')) {
        const list = callArguments(at + 1);
        const first = list[0] as Token[];
        allowed =
          list.length === 1 &&
          first.length > 0 &&
          first.every((part) => part.kind !== 'text') &&
          !(first[0]?.value === '.');
      }
      if (!allowed || file !== 'src/day.ts')
        refuse(isNew ? 'new Date' : `Date.${member(at) ?? '?'}`);
    }
    if ((name === 'let' || name === 'var') && depth === 0) refuse(`${name} at the top level`);
  }
  return found;
}

function readTree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) Object.assign(out, readTree(full));
    else out[relative(pkgRoot, full).split(sep).join('/')] = readFileSync(full, 'utf8');
  }
  return out;
}

/** `§{` stands for the start of a hole in a template (lint refuses it inside a plain string). */
const hole = (source: string) => source.replaceAll('§', '$');

const inFile = (source: string, file = 'src/a.ts') => sourceViolations(file, source);

describe('source of packages/ads-signals/src', () => {
  it('has files and uses nothing refused', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['src/index.ts', 'src/day.ts']));
    expect(Object.entries(files).flatMap(([file, source]) => inFile(source, file))).toEqual([]);
  });

  it('accepts the allowed members', () => {
    const source = `
      const a = Math.abs(-1) + Math.floor(1.5) + Math.ceil(1.5) + Math.min(1, 2) + Math.max(1, 2);
      const b = Math.sqrt(2) * 3 / 4 % 5 - 1;
      const c = Number.isInteger(a) && Number.isSafeInteger(a) && Number.isFinite(b);
      const d = [a, b].sort((x, y) => x - y);
      function f() { let n = 0; var m = 1; for (let i = 0; i < 3; i += 1) n += i; return n + m; }
    `;
    expect(inFile(source)).toEqual([]);
  });

  const refused: [rule: string, source: string, found: string][] = [
    ['another Math member', 'const a = Math.pow(2, 3);', 'Math.pow'],
    ['Math.random', 'const a = Math.random();', 'Math.random'],
    ['a Math member by its text', "const a = Math['exp'](1);", 'Math.exp'],
    ['Math under another name', 'const { log } = Math;', 'Math.?'],
    ['another Number member', "const a = Number.parseFloat('1');", 'Number.parseFloat'],
    ['the power sign', 'const a = 2 ** 3;', '**'],
    ['the power sign with =', 'function f(a) { a **= 2; }', '**'],
    ['Date.now', 'const a = Date.now();', 'Date.now'],
    ['new Date without a value', 'const a = new Date();', 'new Date'],
    ['Intl', "const a = new Intl.NumberFormat('sv');", 'Intl'],
    ['toLocaleString', 'const a = (1).toLocaleString();', 'toLocaleString'],
    ['toLocaleUpperCase', "const a = 'i'.toLocaleUpperCase();", 'toLocaleUpperCase'],
    ['localeCompare', "const a = 'a'.localeCompare('b');", 'localeCompare'],
    ['toFixed', 'const a = (1.5).toFixed(2);', 'toFixed'],
    ['toFixed by its text', "const a = (1.5)['toFixed'](2);", 'toFixed'],
    ['toPrecision', 'const a = (1.5).toPrecision(2);', 'toPrecision'],
    ['a local time of a date', 'const f = (d) => d.getMonth();', 'getMonth'],
    ['sort without a function', 'const a = [2, 1].sort();', 'sort without a comparison function'],
    ['sort with undefined', 'const a = [1].sort(undefined);', 'sort without a comparison function'],
    ['toSorted without one', 'const a = [2].toSorted();', 'toSorted without a comparison function'],
    ['performance', 'const a = performance.now();', 'performance'],
    ['process', 'const a = process.env.TZ;', 'process'],
    ['globalThis', 'const a = globalThis;', 'globalThis'],
    ['crypto', 'const a = crypto.randomUUID();', 'crypto'],
    ['a let at the top level', 'export let count = 0;', 'let at the top level'],
    ['a var at the top level', 'var count = 0;', 'var at the top level'],
  ];
  it.each(refused)('refuses %s', (_rule, source, found) => {
    expect(inFile(source)).toEqual([`src/a.ts:1 ${found}`]);
  });

  it('accepts Date.UTC and new Date(n) in src/day.ts', () => {
    const source = 'const a = Date.UTC(2026, 0, 1); const b = new Date(Math.min(a, 5) * 2);';
    expect(inFile(source, 'src/day.ts')).toEqual([]);
  });

  it('refuses Date.UTC and new Date(n) in every other file', () => {
    expect(inFile('const a = Date.UTC(2026, 0, 1);')).toEqual(['src/a.ts:1 Date.UTC']);
    expect(inFile('const a = new Date(5);')).toEqual(['src/a.ts:1 new Date']);
    expect(inFile('const a = new Date(5);', 'src/sub/day.ts')).toHaveLength(1);
  });

  it.each([
    'new Date()',
    'new Date',
    "new Date('2026-01-01')",
    'new Date(`2026-01-01`)',
    hole('new Date(`§{year}-01-01`)'),
    'new Date(2026, 0, 1)',
    'new Date(...parts)',
    'Date.now()',
    "Date.parse('2026-01-01')",
    'Date()',
  ])('refuses %s in src/day.ts too', (expression) => {
    expect(inFile(`const a = ${expression};`, 'src/day.ts')).toHaveLength(1);
  });

  it('finds nothing in comments', () => {
    expect(inFile('// Math.pow(2, 3)\n/* let a = 2 ** 3;\n Date.now() */ const a = 1;')).toEqual(
      [],
    );
  });

  it('finds nothing in the text of strings, templates and regular expressions', () => {
    const source = [
      "const a = 'Math.pow(2 ** 3)';",
      'const b = "it\'s Date.now()";',
      hole('const c = `let x = Intl §{a} toFixed`;'),
      "const d = /process|crypto ** '/;",
    ].join('\n');
    expect(inFile(source)).toEqual([]);
  });

  it('tells the text of a list or a choice from the name of a member', () => {
    const source =
      "const a = ['Math', 'process']; const b = ['crypto']; const c = a ? 'Intl' : 'Date';";
    expect(inFile(source)).toEqual([]);
    expect(inFile("const a = b ? ['process'] : c ? ['toFixed'] : ['Date'];")).toEqual([]);
    expect(inFile("const a = { ['toFixed']: 1 };")).toEqual(['src/a.ts:1 toFixed']);
    expect(inFile("const { 'toFixed': a, ['toPrecision']: b } = c;")).toEqual([
      'src/a.ts:1 toFixed',
      'src/a.ts:1 toPrecision',
    ]);
    expect(inFile("const a = b?.['localeCompare']('c');")).toEqual(['src/a.ts:1 localeCompare']);
  });

  it('is not misled by comment signs, quotes and backticks inside text', () => {
    expect(inFile("const a = '/*'; const b = Math.exp(1); const c = '*/';")).toHaveLength(1);
    expect(inFile("const a = 'http://x'; const b = Math.exp(1);")).toHaveLength(1);
    expect(inFile("const a = 'it\\'s'; const b = Math.exp(1); const c = 'x';")).toHaveLength(1);
    expect(inFile("const a = /['\"`]/; const b = Math.exp(1); const c = /'/;")).toHaveLength(1);
    expect(inFile("const a = 4 / 2; const b = Math.exp(1) / 2; // it's")).toHaveLength(1);
  });

  it.each(['a++ / 2', 'a-- / 2', 'a! / 2', 'a[0]! / 2', 'a.of / 2', '`a` / 2', '2 / 2'])(
    'reads %s as a division, which hides nothing',
    (division) => {
      expect(inFile(`const b = ${division}; const c = Math.exp(1) / 3;`)).toEqual([
        'src/a.ts:1 Math.exp',
      ]);
    },
  );

  it('reads a regular expression after a sign or a word that no value ends with', () => {
    for (const before of ['=', '= !', '= a !==', '= a ||', '= typeof', '= a in']) {
      expect(inFile(`const b ${before} /Math.exp(1)/;`)).toEqual([]);
    }
  });

  it('reads the code inside a template', () => {
    expect(inFile(hole('const a = `x §{`y §{Math.exp(1)}`} }`;'))).toEqual(['src/a.ts:1 Math.exp']);
    expect(inFile(hole('const a = `§{[1].map((x) => { return { x }; })} Math.exp(1)`;'))).toEqual(
      [],
    );
  });

  it('names the line of the finding', () => {
    expect(inFile('/* 1\n2 */\nconst a = `\n`;\nconst b = 2 ** 3;')).toEqual(['src/a.ts:5 **']);
  });

  it('throws on what it cannot read', () => {
    expect(() => inFile("const a = 'x")).toThrow('line 1: unfinished string');
    expect(() => inFile('const a = `x')).toThrow('line 1: unfinished template');
    expect(() => inFile('/* x')).toThrow('line 1: unfinished comment');
  });
});

describe('source of the generators of test input', () => {
  const files = Object.entries(readTree(join(pkgRoot, 'test'))).filter(([file]) =>
    /^test\/(random|[^/]*generate[^/]*)\.ts$/.test(file),
  );

  it('uses nothing refused', () => {
    expect(files.map(([file]) => file).sort()).toEqual([
      'test/generate.ts',
      'test/random.ts',
      'test/split-generate.ts',
    ]);
    expect(
      files.flatMap(([file, source]) => sourceViolations(file, source, GENERATOR_MATH)),
    ).toEqual([]);
  });

  it.each([
    ['Math.random()', 'Math.random'],
    ['Math.sqrt(2)', 'Math.sqrt'],
    ['2 ** 3', '**'],
    ['Date.UTC(2026, 0, 1)', 'Date.UTC'],
    ['(1).toLocaleString()', 'toLocaleString'],
  ])('refuses %s', (expression, found) => {
    const source = `const a = Math.imul(2, 3) + ${expression};`;
    expect(sourceViolations('test/generate.ts', source, GENERATOR_MATH)).toEqual([
      `test/generate.ts:1 ${found}`,
    ]);
    expect(sourceViolations('src/a.ts', source)).toContain('src/a.ts:1 Math.imul');
  });
});
