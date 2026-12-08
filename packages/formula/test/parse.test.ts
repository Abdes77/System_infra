// @vitest-environment node
// `parseFormula` against the corpus and the grammar of docs/FORMULAS.md ("Grammar", "The tree",
// "Limits", "Issue codes and positions").
import { describe, expect, it } from 'vitest';
import { parseFormula, stripPositions } from '../src/parse/index.ts';
import { lexFormula } from '../src/parse/lexer.ts';
import { parseTokens } from '../src/parse/parser.ts';
import type { Node } from '../src/types.ts';
import { loadCorpus } from './corpus-format.ts';

const PARSE_CODES = new Set(['syntax', 'too_long', 'too_complex', 'too_deep']);

/** The tree of a formula that must parse. */
function tree(src: string): Node {
  const r = parseFormula(src);
  if (!r.ok) throw new Error(`${src}: ${JSON.stringify(r.issues)}`);
  return r.ast;
}

/** A compact form of a tree: `(op l r)`, `(-a)`, `F(a; b | where)`. */
function sx(n: Node): string {
  switch (n.k) {
    case 'num':
      return n.v;
    case 'text':
      return JSON.stringify(n.v);
    case 'bool':
      return n.v ? 'T' : 'F';
    case 'blank':
      return 'BLANK';
    case 'name':
      return n.path.join('.');
    case 'un':
      return `(${n.op} ${sx(n.a)})`;
    case 'bin':
      return `(${n.op} ${sx(n.l)} ${sx(n.r)})`;
    case 'call':
      return `${n.fn}(${n.args.map(sx).join('; ')}${n.where ? ` | ${sx(n.where)}` : ''})`;
    default:
      return `?${n.k}`;
  }
}

const shape = (src: string) => sx(tree(src));
const issue = (src: string) => {
  const r = parseFormula(src);
  return r.ok ? null : r.issues;
};

describe('parseFormula on the corpus', () => {
  const corpus = loadCorpus();

  it('has examples', () => {
    expect(corpus.length).toBeGreaterThan(300);
  });

  it('gives exactly the expected parse issue, and parses every other example', () => {
    const failures: string[] = [];
    for (const ex of corpus) {
      const r = parseFormula(ex.formula);
      const expected = 'issues' in ex.expected ? ex.expected.issues[0] : undefined;
      if (expected !== undefined && PARSE_CODES.has(expected.code)) {
        const want = {
          ok: false,
          issues: [{ code: expected.code, from: expected.from, to: expected.to }],
        };
        if (JSON.stringify(r) !== JSON.stringify(want)) {
          failures.push(`${ex.name}: ${JSON.stringify(r)}`);
        }
      } else if (!r.ok) {
        failures.push(`${ex.name}: ${JSON.stringify(r.issues)}`);
      }
    }
    expect(failures).toEqual([]);
  });
});

describe('the tree', () => {
  it('gives literals, names and positions', () => {
    expect(parseFormula(' 12.50 ')).toEqual({
      ok: true,
      ast: { k: 'num', v: '12.50', at: [1, 6] },
    });
    expect(tree('007')).toEqual({ k: 'num', v: '007', at: [0, 3] });
    expect(tree('TRUE')).toEqual({ k: 'bool', v: true, at: [0, 4] });
    expect(tree('FALSE')).toEqual({ k: 'bool', v: false, at: [0, 5] });
    expect(tree('BLANK')).toEqual({ k: 'blank', at: [0, 5] });
    expect(tree('customer.region.name')).toEqual({
      k: 'name',
      path: ['customer', 'region', 'name'],
      at: [0, 20],
    });
    expect(tree('"a😀"')).toEqual({ k: 'text', v: 'a😀', at: [0, 5] });
  });

  it('reads "" as one quote and nothing else as an escape', () => {
    expect(tree('""')).toEqual({ k: 'text', v: '', at: [0, 2] });
    expect(tree('""""')).toEqual({ k: 'text', v: '"', at: [0, 4] });
    expect(tree('"say ""hi"""').v).toBe('say "hi"');
    expect(tree('"a\\b"')).toMatchObject({ k: 'text', v: 'a\\b' });
    expect(tree('"line\nbreak"')).toMatchObject({ k: 'text', v: 'line\nbreak' });
    expect(issue('"a""')).toEqual([{ code: 'syntax', from: 3, to: 4 }]);
  });

  it('leaves enclosing parentheses out of a node and keeps inner ones', () => {
    expect(tree('((1 + 2))').at).toEqual([2, 7]);
    const product = tree('(1 + 2) * x');
    expect(product.at).toEqual([0, 11]);
    expect(product.k === 'bin' && product.l.at).toEqual([1, 6]);
    expect(tree('-(1)').at).toEqual([0, 4]);
    expect(tree('NOT (a)').at).toEqual([0, 7]);
    expect(tree('F(1, (2))').at).toEqual([0, 9]);
  });

  it('gives operators and calls their positions', () => {
    expect(tree('a + b * c')).toEqual({
      k: 'bin',
      op: '+',
      l: { k: 'name', path: ['a'], at: [0, 1] },
      r: {
        k: 'bin',
        op: '*',
        l: { k: 'name', path: ['b'], at: [4, 5] },
        r: { k: 'name', path: ['c'], at: [8, 9] },
        at: [4, 9],
      },
      at: [0, 9],
    });
    expect(tree('NOT -x')).toEqual({
      k: 'un',
      op: 'not',
      a: { k: 'un', op: '-', a: { k: 'name', path: ['x'], at: [5, 6] }, at: [4, 6] },
      at: [0, 6],
    });
    expect(tree('FOO()')).toEqual({ k: 'call', fn: 'FOO', args: [], at: [0, 5] });
  });

  it('strips positions from every node', () => {
    expect(stripPositions(tree('COUNT(task WHERE -a = "x", 2) OR NOT b'))).toEqual({
      k: 'bin',
      op: 'or',
      l: {
        k: 'call',
        fn: 'COUNT',
        args: [
          { k: 'name', path: ['task'] },
          { k: 'num', v: '2' },
        ],
        where: {
          k: 'bin',
          op: '=',
          l: { k: 'un', op: '-', a: { k: 'name', path: ['a'] } },
          r: { k: 'text', v: 'x' },
        },
      },
      r: { k: 'un', op: 'not', a: { k: 'name', path: ['b'] } },
    });
  });
});

describe('precedence and associativity', () => {
  it('OR is weakest and grouped from the start', () => {
    expect(shape('a OR b OR c')).toBe('(or (or a b) c)');
    expect(shape('a OR b AND c')).toBe('(or a (and b c))');
    expect(shape('a AND b OR c')).toBe('(or (and a b) c)');
  });

  it('AND binds tighter than OR and is grouped from the start', () => {
    expect(shape('a AND b AND c')).toBe('(and (and a b) c)');
    expect(shape('a AND NOT b')).toBe('(and a (not b))');
  });

  it('NOT is a prefix over comparisons and may repeat', () => {
    expect(shape('NOT a AND b')).toBe('(and (not a) b)');
    expect(shape('NOT a = b')).toBe('(not (= a b))');
    expect(shape('NOT NOT a')).toBe('(not (not a))');
    expect(shape('NOT (a) = b')).toBe('(not (= a b))');
    expect(shape('NOT(a) = b')).toBe('(= NOT(a) b)');
    expect(issue('TRUE = NOT FALSE')).toEqual([{ code: 'syntax', from: 7, to: 10 }]);
    expect(issue('1 + NOT a')).toEqual([{ code: 'syntax', from: 4, to: 7 }]);
    expect(issue('- NOT a')).toEqual([{ code: 'syntax', from: 2, to: 5 }]);
  });

  it('every comparison is grouped from the start and weaker than &', () => {
    for (const op of ['=', '<>', '<', '<=', '>', '>=']) {
      expect(shape(`a ${op} b ${op} c`)).toBe(`(${op} (${op} a b) c)`);
      expect(shape(`a & b ${op} c & d`)).toBe(`(${op} (& a b) (& c d))`);
    }
    expect(shape('1 < 2 = TRUE')).toBe('(= (< 1 2) T)');
    expect(shape('a<=b')).toBe('(<= a b)');
    expect(shape('a<>b')).toBe('(<> a b)');
    expect(issue('1 => 2')).toEqual([{ code: 'syntax', from: 3, to: 4 }]);
  });

  it('& is weaker than + and - and grouped from the start', () => {
    expect(shape('a & b & c')).toBe('(& (& a b) c)');
    expect(shape('1 + 2 & 3')).toBe('(& (+ 1 2) 3)');
    expect(shape('1 & 2 - 3')).toBe('(& 1 (- 2 3))');
  });

  it('+ and - share a level and are grouped from the start', () => {
    expect(shape('10 - 4 - 3')).toBe('(- (- 10 4) 3)');
    expect(shape('a - b + c')).toBe('(+ (- a b) c)');
    expect(shape('a + b - c')).toBe('(- (+ a b) c)');
    expect(shape('a + b * c')).toBe('(+ a (* b c))');
    expect(shape('a / b - c')).toBe('(- (/ a b) c)');
  });

  it('* and / share a level and are grouped from the start', () => {
    expect(shape('a / b / c')).toBe('(/ (/ a b) c)');
    expect(shape('a / b * c')).toBe('(* (/ a b) c)');
    expect(shape('a * b / c')).toBe('(/ (* a b) c)');
  });

  it('unary - is strongest and may repeat', () => {
    expect(shape('-2 * 3')).toBe('(* (- 2) 3)');
    expect(shape('2 * -3')).toBe('(* 2 (- 3))');
    expect(shape('--a')).toBe('(- (- a))');
    expect(shape('1 - -a')).toBe('(- 1 (- a))');
    expect(shape('-(a + b)')).toBe('(- (+ a b))');
    expect(issue('+1')).toEqual([{ code: 'syntax', from: 0, to: 1 }]);
  });

  it('parentheses group', () => {
    expect(shape('a * (b + c)')).toBe('(* a (+ b c))');
    expect(shape('(a OR b) AND c')).toBe('(and (or a b) c)');
    expect(shape('a - (b - c)')).toBe('(- a (- b c))');
  });
});

describe('calls and WHERE', () => {
  it('keeps a WHERE of the first argument as call.where', () => {
    expect(shape('COUNT(task WHERE status = "Open")')).toBe('COUNT(task | (= status "Open"))');
    expect(shape('F(a WHERE b AND c, d, e)')).toBe('F(a; d; e | (and b c))');
    expect(shape('F(G(a WHERE b) WHERE c)')).toBe('F(G(a | b) | c)');
    expect(shape('F(1, 2, 3)')).toBe('F(1; 2; 3)');
  });

  it('refuses WHERE anywhere else, at that WHERE', () => {
    expect(issue('WHERE')).toEqual([{ code: 'syntax', from: 0, to: 5 }]);
    expect(issue('F(WHERE a)')).toEqual([{ code: 'syntax', from: 2, to: 7 }]);
    expect(issue('F(1, 2 WHERE a)')).toEqual([{ code: 'syntax', from: 7, to: 12 }]);
    expect(issue('F(1 WHERE a WHERE b)')).toEqual([{ code: 'syntax', from: 12, to: 17 }]);
    expect(issue('(1 WHERE a)')).toEqual([{ code: 'syntax', from: 3, to: 8 }]);
  });

  it('refuses empty arguments at the token after the gap', () => {
    expect(issue('FOO(1,,2)')).toEqual([{ code: 'syntax', from: 6, to: 7 }]);
    expect(issue('FOO(,1)')).toEqual([{ code: 'syntax', from: 4, to: 5 }]);
    expect(issue('FOO(1,)')).toEqual([{ code: 'syntax', from: 6, to: 7 }]);
  });

  it('needs the ( directly after a function name', () => {
    expect(issue('SUM (1)')).toEqual([{ code: 'syntax', from: 0, to: 3 }]);
    expect(issue('SUM')).toEqual([{ code: 'syntax', from: 0, to: 3 }]);
    expect(issue('1 + IF')).toEqual([{ code: 'syntax', from: 4, to: 6 }]);
    expect(shape('NOT(a)')).toBe('NOT(a)');
    expect(shape('NOT (a)')).toBe('(not a)');
    expect(shape('AND(a, b)')).toBe('AND(a; b)');
    expect(shape('TRUE()')).toBe('TRUE()');
    expect(issue('a AND(b)')).toEqual([{ code: 'syntax', from: 2, to: 5 }]);
    expect(issue('a OR(b)')).toEqual([{ code: 'syntax', from: 2, to: 4 }]);
    expect(issue('sum(1)')).toEqual([{ code: 'syntax', from: 3, to: 4 }]);
  });
});

describe('case rules', () => {
  it('reads keywords in upper case only', () => {
    expect(tree('true')).toMatchObject({ k: 'name', path: ['true'] });
    expect(tree('blank')).toMatchObject({ k: 'name', path: ['blank'] });
    for (const word of ['where', 'and', 'or', 'not']) expect(shape(word)).toBe(word);
    // `and` is a name, so it cannot join two operands.
    expect(issue('a and b')).toEqual([{ code: 'syntax', from: 2, to: 5 }]);
  });

  it('reads lower-case words as names, dotted with no spaces', () => {
    expect(tree('__proto__')).toMatchObject({ k: 'name', path: ['__proto__'] });
    expect(tree('constructor')).toMatchObject({ k: 'name', path: ['constructor'] });
    expect(tree('_x.y_1.z9')).toMatchObject({ k: 'name', path: ['_x', 'y_1', 'z9'] });
    expect(issue('customer .name')).toEqual([{ code: 'syntax', from: 9, to: 10 }]);
  });

  it('refuses mixed case, unknown upper-case words and keywords with dots, as the whole word', () => {
    expect(issue('Title')).toEqual([{ code: 'syntax', from: 0, to: 5 }]);
    expect(issue('True')).toEqual([{ code: 'syntax', from: 0, to: 4 }]);
    expect(issue('1 + customer.Name')).toEqual([{ code: 'syntax', from: 4, to: 17 }]);
    expect(issue('ABC')).toEqual([{ code: 'syntax', from: 0, to: 3 }]);
    expect(issue('TRUE.x')).toEqual([{ code: 'syntax', from: 0, to: 6 }]);
    expect(issue('Sum(1)')).toEqual([{ code: 'syntax', from: 0, to: 3 }]);
    expect(issue('A.B(1)')).toEqual([{ code: 'syntax', from: 0, to: 3 }]);
  });
});

describe('characters and the first unexpected token', () => {
  it('reports a character that starts no token, both units outside the basic plane', () => {
    expect(issue('1 + 😀')).toEqual([{ code: 'syntax', from: 4, to: 6 }]);
    expect(issue('a + 1')).toEqual([{ code: 'syntax', from: 1, to: 2 }]);
    expect(issue('café')).toEqual([{ code: 'syntax', from: 3, to: 4 }]);
  });

  it('reports every ASCII character that starts no token', () => {
    const starts = /[0-9A-Za-z_" \t\r\n=<>&+\-*/(),]/;
    for (let code = 0; code < 128; code++) {
      const c = String.fromCharCode(code);
      if (starts.test(c)) continue;
      expect(issue(`1 + ${c}`), JSON.stringify(c)).toEqual([{ code: 'syntax', from: 4, to: 5 }]);
    }
  });

  it('reports the first problem from the start of the text', () => {
    expect(issue('1 2 @')).toEqual([{ code: 'syntax', from: 2, to: 3 }]);
    expect(issue('@ 1 2')).toEqual([{ code: 'syntax', from: 0, to: 1 }]);
    expect(issue('1 + (')).toEqual([{ code: 'syntax', from: 5, to: 5 }]);
    expect(issue('\t\n')).toEqual([{ code: 'syntax', from: 2, to: 2 }]);
  });

  it('never throws, whatever the text', () => {
    const alphabet = [
      '(',
      ')',
      ',',
      '-',
      'NOT ',
      'a',
      'F(',
      '"',
      '""',
      ' ',
      '1',
      '.',
      'WHERE ',
      '😀',
      '\ud800',
      '+',
      'AND ',
    ];
    let seed = 7;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed;
    };
    for (let i = 0; i < 3000; i++) {
      let src = '';
      const len = next() % 60;
      for (let j = 0; j < len; j++) src += alphabet[next() % alphabet.length];
      const r = parseFormula(src);
      if (!r.ok) {
        expect(r.issues).toHaveLength(1);
        const [first] = r.issues;
        expect(first?.from).toBeGreaterThanOrEqual(0);
        expect(first?.to).toBeLessThanOrEqual(src.length);
      }
    }
  });
});

describe('limits', () => {
  it('takes 4,000 characters and refuses 4,001 before lexing', () => {
    expect(parseFormula(`"${'a'.repeat(3998)}"`).ok).toBe(true);
    expect(parseFormula(`${' '.repeat(3999)}1`).ok).toBe(true);
    expect(issue(`"${'a'.repeat(3999)}"`)).toEqual([{ code: 'too_long', from: 0, to: 4001 }]);
    expect(issue(`${' '.repeat(4000)}1`)).toEqual([{ code: 'too_long', from: 0, to: 4001 }]);
    expect(issue('@'.repeat(4001))).toEqual([{ code: 'too_long', from: 0, to: 4001 }]);
  });

  it('takes 500 nodes and refuses 501 after parsing', () => {
    // 1 + 249 numbers and 249 sums: 500 nodes; with one more number and sum: 502.
    const ok = `-1${'+1'.repeat(249)}`;
    expect(parseFormula(ok).ok).toBe(true);
    const over = `1${'+1'.repeat(250)}`;
    expect(issue(over)).toEqual([{ code: 'too_complex', from: 0, to: over.length }]);
    // A call and its WHERE condition count: the call, `a`, `b` and 497 numbers are 500 nodes.
    const calls = `F(a WHERE b${', 1'.repeat(497)})`;
    expect(parseFormula(calls).ok).toBe(true);
    const callsOver = `F(a WHERE b${', 1'.repeat(498)})`;
    expect(issue(callsOver)).toEqual([{ code: 'too_complex', from: 0, to: callsOver.length }]);
    // A syntax error wins over the count.
    expect(issue(`1${'+1'.repeat(250)}+`)).toEqual([{ code: 'syntax', from: 502, to: 502 }]);
  });

  it('takes depth 32 and stops at the token that opens level 33', () => {
    expect(parseFormula(`${'('.repeat(32)}1${')'.repeat(32)}`).ok).toBe(true);
    expect(issue(`${'('.repeat(33)}1${')'.repeat(33)}`)).toEqual([
      { code: 'too_deep', from: 32, to: 33 },
    ]);
    expect(parseFormula(`${'-'.repeat(32)}1`).ok).toBe(true);
    expect(issue(`${'-'.repeat(33)}1`)).toEqual([{ code: 'too_deep', from: 32, to: 33 }]);
    expect(parseFormula(`${'NOT '.repeat(32)}a`).ok).toBe(true);
    expect(issue(`${'NOT '.repeat(33)}a`)).toEqual([{ code: 'too_deep', from: 128, to: 131 }]);
    expect(parseFormula(`${'F('.repeat(32)}1${')'.repeat(32)}`).ok).toBe(true);
    expect(issue(`${'F('.repeat(33)}1${')'.repeat(33)}`)).toEqual([
      { code: 'too_deep', from: 65, to: 66 },
    ]);
    // Mixed: 16 times `-(` is 32 levels; the next `-` opens level 33.
    expect(issue(`${'-('.repeat(16)}-1${')'.repeat(16)}`)).toEqual([
      { code: 'too_deep', from: 32, to: 33 },
    ]);
    // Binary operators add no level.
    expect(parseFormula(`1 + (1 + ${'('.repeat(31)}1${')'.repeat(32)}`).ok).toBe(true);
    expect(
      parseFormula(`${'('.repeat(32)}1${')'.repeat(32)} + ${'('.repeat(32)}1${')'.repeat(32)}`).ok,
    ).toBe(true);
  });

  it('ends 2,000 nested parentheses and 3,999 minus signs in too_deep without an exception', () => {
    expect(issue(`${'('.repeat(2000)}1${')'.repeat(1999)}`)).toEqual([
      { code: 'too_deep', from: 32, to: 33 },
    ]);
    expect(issue('('.repeat(2000))).toEqual([{ code: 'too_deep', from: 32, to: 33 }]);
    expect(issue(`${'-'.repeat(3999)}1`)).toEqual([{ code: 'too_deep', from: 32, to: 33 }]);
    expect(issue('-'.repeat(3999))).toEqual([{ code: 'too_deep', from: 32, to: 33 }]);
    expect(issue(`${'-'.repeat(4000)}1`)).toEqual([{ code: 'too_long', from: 0, to: 4001 }]);
    expect(issue(`${'NOT '.repeat(999)}a`)).toEqual([{ code: 'too_deep', from: 128, to: 131 }]);
  });

  it('bounds depth in the parser itself, whatever the length', () => {
    const outcome = parseTokens(lexFormula(`${'('.repeat(50000)}1`));
    expect(outcome.ok).toBe(false);
    expect(!outcome.ok && outcome.kind).toBe('too_deep');
    expect(!outcome.ok && outcome.token?.startOffset).toBe(32);
  });
});
