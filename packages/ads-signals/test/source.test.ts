// @vitest-environment node
// `src` uses nothing whose last digit or answer can differ between machines (spec Q41.210). The files
// are read as the tokens of `source-tokens.ts`.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { endsValue, opensBlock, type Token, tokens } from './source-tokens.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const MATH: ReadonlySet<string> = new Set(['abs', 'floor', 'ceil', 'min', 'max', 'sqrt']);
/** For the generators of test input, whose numbers must also be the same on every machine. */
const GENERATOR_MATH: ReadonlySet<string> = new Set(['floor', 'imul', 'min', 'max']);
const NUMBER_MEMBERS = new Set(['isInteger', 'isSafeInteger', 'isFinite', 'MAX_SAFE_INTEGER']);
/** `eval` and `Function` run text as code, which nothing here reads. */
const REFUSED_NAMES = new Set([
  'Intl',
  'performance',
  'process',
  'globalThis',
  'crypto',
  'eval',
  'Function',
]);
/** What stands for no comparison function as the first argument of `sort`. */
const NO_FUNCTION = new Set(['undefined', 'null', 'void', '.']);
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

  /** The value a `const` at `at` starts with, up to its `;`. A `=>` in its type is no `=`. */
  const initial = (at: number): Token[] => {
    const end = all.findIndex((_, k) => k > at && sign(k, ';'));
    const equals = all.findIndex((_, k) => k > at && sign(k, '=') && !sign(k + 1, '>'));
    return equals < 0 ? [] : all.slice(equals + 1, end < 0 ? undefined : end);
  };
  /** Whether it is `[]`, `{}`, `new Map()` or `new Map`: a constant of a file starts so only to be filled. */
  const isEmpty = (value: Token[]): boolean => {
    const text = value.map((part) => part.value).join(' ');
    if (value[0]?.kind === 'word') return /^new (?!Date\b)[^(]*(?:\( \))?$/.test(text);
    return value[0]?.kind === 'sign' && /^(?:\[ \]|\{ \})(?: as .*)?$/.test(text);
  };

  let depth = 0;
  /** For each open bracket whether it is that of a block or of a `for`, and not of a function or a value. */
  const blocks: boolean[] = [];
  for (const [at, token] of all.entries()) {
    const refuse = (what: string) => found.push(`${file}:${token.line} ${what}`);
    if (token.kind === 'sign') {
      if (['(', '[', '{'].includes(token.value)) {
        depth += 1;
        blocks.push(opensBlock(all, at));
      }
      if ([')', ']', '}'].includes(token.value)) {
        depth -= 1;
        blocks.pop();
      }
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
      // Not called on the spot (`[].sort.call(list)`), its arguments cannot be read.
      const first = sign(open, '(') ? callArguments(open)[0]?.[0] : undefined;
      if (!first || (first.kind !== 'text' && NO_FUNCTION.has(first.value))) {
        refuse(`${name} without a comparison function`);
      }
    }
    if (REFUSED_NAMES.has(name)) refuse(name);
    // `x['toF\u0069xed']` names a member too.
    if (quoted && name.includes('\\')) refuse(`the name ${name}`);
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
    if (name === 'static' && all[at + 1]?.kind === 'word') refuse('static');
    if (name === 'let' && depth === 0) refuse('let at the top level');
    // A `var` in a block belongs to the file as well.
    if (name === 'var' && blocks.every(Boolean)) refuse('var at the top level');
    if (name === 'const' && depth === 0 && isEmpty(initial(at))) {
      refuse('an empty constant at the top level');
    }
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

  it.each<[name: string, source: string, found: string]>([
    ['a name in a list of its own', 'const { sort } = a;', 'sort without a comparison function'],
    ['sort passed on', 'const a = [].sort.call([2, 1]);', 'sort without a comparison function'],
    ['sort with null', 'const a = [2].sort(null);', 'sort without a comparison function'],
    ['sort with void', 'const a = [2].sort(void 0);', 'sort without a comparison function'],
    [
      'sort with undefined as another type',
      'const a = [2].sort(undefined as any);',
      'sort without a comparison function',
    ],
    [
      'sort with what a list holds',
      'const a = [2].sort(...b);',
      'sort without a comparison function',
    ],
    ['text as code', 'const run = eval;', 'eval'],
    ['text as a function', 'const make = Function;', 'Function'],
    [
      'a member by a text with an escape',
      "const a = (1.5)['toF\\u0069xed'](2);",
      'the name toF\\u0069xed',
    ],
    ['a var in a block of the file', 'if (a) { var count = 0; }', 'var at the top level'],
    ['a var in a loop of the file', 'for (var i = 0; i < 3; i += 1) a(i);', 'var at the top level'],
    [
      'a var in try and in a bare block',
      'try { { var count = 0; } } catch {}',
      'var at the top level',
    ],
    [
      'a map to be filled',
      'const seen = new Map<string, number>();',
      'an empty constant at the top level',
    ],
    ['a set to be filled', 'export const seen = new Set;', 'an empty constant at the top level'],
    [
      'a list to be filled',
      'const seen: (() => void)[] = [];',
      'an empty constant at the top level',
    ],
    [
      'an object to be filled',
      'const seen: Record<string, number> = {};',
      'an empty constant at the top level',
    ],
    ['a static field', 'class A { static count = 0; }', 'static'],
  ])('refuses %s', (_name, source, found) => {
    expect(inFile(source)).toEqual([`src/a.ts:1 ${found}`]);
  });

  it('accepts a var of a function, a filled constant and an empty one inside a function', () => {
    const source = `
      function f(a) { if (a) { var b = 1; } for (var c = 0; c < 3; c += 1) b += c; return b; }
      const g = () => { var d = 1; return d; };
      const h = new Set(['a']); const i = [1]; const j = { static: 1 };
      function k() { const list = []; const map = new Map(); return [list, map].sort((x, y) => 0); }
    `;
    expect(inFile(source)).toEqual([]);
  });

  it('ends a comment where a line ends for the engine', () => {
    for (const end of ['\r', '\u2028', '\u2029', '\r\n']) {
      expect(inFile(`// note${end}const a = 2 ** 3;`)).toHaveLength(1);
    }
  });

  it('reads a regular expression after the condition of an if, which hides nothing', () => {
    const hidden = "if (a) /'/.test(b); const c = Math.exp(1); while (a) /'/.test(c);";
    expect(inFile(hidden)).toEqual(['src/a.ts:1 Math.exp']);
    expect(inFile('const a = f(1) / 2; const b = Math.exp(1) / 2;')).toHaveLength(1);
    expect(inFile('const a = b.if(1) / 2; const c = Math.exp(1) / 2;')).toHaveLength(1);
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
    // `Dat\\u0065` is the name `Date`; after a } a / may start a regular expression or divide.
    expect(() => inFile('const a = Dat\\u0065.now();')).toThrow('line 1: a \\ outside of a text');
    expect(() => inFile("if (a) {}\n/'/.test(b); Math.exp(1); /'/.test(c);")).toThrow(
      'line 2: a / after a }',
    );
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
