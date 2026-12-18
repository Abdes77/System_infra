// The compiler of a script (design part 19, 2.7 and 4.1): `@swc/core` parses the TypeScript
// source, a walk over the whole syntax tree refuses what a script may not contain (imports other
// than the SDK's types, dynamic imports and `require`, code built from text, any export but one
// default function), then `transformSync` writes ES2022 with the type-only import removed. No
// type check: the sandbox, not the type checker, is the safety boundary.
import { createHash } from 'node:crypto';
import { parseSync, transformSync } from '@swc/core';
import type { CompileDiagnostic } from './types.ts';

export type CompileResult =
  | { ok: true; js: string; sha256: string; diagnostics: CompileDiagnostic[] }
  | { ok: false; diagnostics: CompileDiagnostic[] };

/** Fixed limits of design 2.9 that the compiler enforces (UTF-8 bytes). */
const SOURCE_BYTES = 102_400;
const COMPILED_BYTES = 204_800;
/** The one module a script may import from, and only its types. */
const SDK_MODULE = '@erp/script-sdk';

type Span = { start: number; end: number };
type AstNode = { type: string; span?: Span; [key: string]: unknown };
/** A diagnostic before its position is known: `offset` is a UTF-8 byte offset into the source. */
type Pending = { code: string; message: string; offset: number };

const isNode = (v: unknown): v is AstNode =>
  typeof v === 'object' && v !== null && typeof (v as { type?: unknown }).type === 'string';

/** Compiles one script, or answers every diagnostic it has. */
export function compileScript(source: string): CompileResult {
  if (Buffer.byteLength(source, 'utf8') > SOURCE_BYTES) {
    return refuse('too_large', `the source is over ${SOURCE_BYTES} bytes`);
  }
  // swc drops a leading byte order mark before it counts offsets; so do we.
  const text = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;

  // swc's native parser recurses without a guard: a script nested a few thousand levels deep
  // overflows the thread's stack and ends the whole process (SIGSEGV), so a cheap scan of the
  // tokens refuses one before swc sees it.
  const deep = nesting(text);
  if (deep) return { ok: false, diagnostics: positions(text, [deep]) };

  let module: AstNode;
  try {
    module = parseSync(text, { syntax: 'typescript' }) as unknown as AstNode;
  } catch (e) {
    return { ok: false, diagnostics: [syntaxDiagnostic(e, text)] };
  }

  const pending: Pending[] = [];
  const base = moduleBase(text, module);
  const at = (node: AstNode | undefined) => Math.max(0, (node?.span?.start ?? base) - base);
  checkExports(module, pending, at);
  walk(module, pending, at);
  if (pending.length > 0) return { ok: false, diagnostics: positions(text, pending) };

  let js: string;
  try {
    js = transformSync(text, {
      swcrc: false,
      configFile: false,
      isModule: true,
      sourceMaps: false,
      inputSourceMap: false,
      jsc: { parser: { syntax: 'typescript' }, target: 'es2022' },
      module: { type: 'es6' },
    }).code;
  } catch (e) {
    return { ok: false, diagnostics: [syntaxDiagnostic(e, text)] };
  }
  if (Buffer.byteLength(js, 'utf8') > COMPILED_BYTES) {
    return refuse('too_large', `the compiled script is over ${COMPILED_BYTES} bytes`);
  }
  const sha256 = createHash('sha256').update(js, 'utf8').digest('hex');
  return { ok: true, js, sha256, diagnostics: [] };
}

function refuse(code: string, message: string): CompileResult {
  return { ok: false, diagnostics: [{ code, message, line: 1, column: 1 }] };
}

/**
 * swc's spans are byte offsets into a source map that may hold earlier files; the module's span
 * starts at its first token (after leading whitespace and comments, a `#!` line included). The
 * file's own start is that offset less the bytes of the leading trivia.
 */
function moduleBase(text: string, module: AstNode): number {
  const body = module.body;
  if (!Array.isArray(body) || body.length === 0 || !module.span) return 1;
  return module.span.start - Buffer.byteLength(text.slice(0, leadingTrivia(text)), 'utf8');
}

/** The index of the first token: whitespace and comments skipped; a `#!` line is a token. */
function leadingTrivia(text: string): number {
  let i = 0;
  while (i < text.length) {
    if (/\s/u.test(text[i] ?? '')) i++;
    else if (text.startsWith('//', i)) {
      while (i < text.length && !/[\n\r\u2028\u2029]/u.test(text[i] ?? '')) i++;
    } else if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
    } else break;
  }
  return i;
}

/** The module's top level: exactly one `export default` of a function, nothing else exported. */
function checkExports(
  module: AstNode,
  out: Pending[],
  at: (node: AstNode | undefined) => number,
): void {
  const body = Array.isArray(module.body) ? module.body.filter(isNode) : [];
  let defaults = 0;
  const shape = (node: AstNode, message: string) =>
    out.push({ code: 'export_shape', message, offset: at(node) });
  for (const item of body) {
    switch (item.type) {
      case 'ExportDefaultDeclaration':
      case 'ExportDefaultExpression': {
        defaults++;
        const value = unwrap(
          (item.type === 'ExportDefaultDeclaration' ? item.decl : item.expression) as unknown,
        );
        if (defaults > 1) shape(item, 'a script has exactly one export default');
        else if (
          !isNode(value) ||
          (value.type !== 'FunctionExpression' && value.type !== 'ArrowFunctionExpression')
        ) {
          shape(item, 'the export default must be a function or an arrow function');
        }
        break;
      }
      case 'ExportNamedDeclaration':
        // `export … from` is refused as an import by the walk.
        if (!item.source) shape(item, 'a script exports nothing but its default function');
        break;
      case 'ExportDeclaration':
      case 'TsExportAssignment':
      case 'TsNamespaceExportDeclaration':
        shape(item, 'a script exports nothing but its default function');
        break;
    }
  }
  if (defaults === 0) {
    out.push({
      code: 'export_shape',
      message: 'a script has one export default of a function',
      offset: 0,
    });
  }
}

/** Parentheses and type assertions around a value do not change what it is. */
function unwrap(value: unknown): unknown {
  let v = value;
  for (let i = 0; i < 1000 && isNode(v); i++) {
    if (
      v.type === 'ParenthesisExpression' ||
      v.type === 'TsAsExpression' ||
      v.type === 'TsSatisfiesExpression' ||
      v.type === 'TsNonNullExpression' ||
      v.type === 'TsTypeAssertion' ||
      v.type === 'TsConstAssertion'
    ) {
      v = v.expression;
    } else break;
  }
  return v;
}

/**
 * The name a callee is reached by, where the syntax tree shows it: `name`, `a.name`, `a['name']`,
 * `(0, name)`, `name!`, `(name as X)`, `a?.name`. Undefined for anything else.
 */
function calleeName(callee: unknown): string | undefined {
  let v = callee;
  for (let i = 0; i < 1000 && isNode(v); i++) {
    switch (v.type) {
      case 'Identifier':
        return typeof v.value === 'string' ? v.value : undefined;
      case 'ParenthesisExpression':
      case 'TsAsExpression':
      case 'TsSatisfiesExpression':
      case 'TsNonNullExpression':
      case 'TsTypeAssertion':
      case 'TsConstAssertion':
      case 'TsInstantiation':
        v = v.expression;
        break;
      case 'SequenceExpression': {
        const list = Array.isArray(v.expressions) ? v.expressions : [];
        v = list[list.length - 1];
        break;
      }
      case 'OptionalChainingExpression':
        v = v.base;
        break;
      case 'MemberExpression': {
        const prop = v.property;
        if (!isNode(prop)) return undefined;
        if (prop.type === 'Identifier')
          return typeof prop.value === 'string' ? prop.value : undefined;
        if (prop.type === 'Computed') return staticString(prop.expression);
        return undefined;
      }
      default:
        return undefined;
    }
  }
  return undefined;
}

/** The member expression a callee is, through parentheses, type assertions and `?.`. */
function unwrapChain(callee: unknown): unknown {
  let v = unwrap(callee);
  for (let i = 0; i < 1000 && isNode(v) && v.type === 'OptionalChainingExpression'; i++) {
    v = unwrap(v.base);
  }
  return v;
}

/** A string literal, or a template without substitutions. */
function staticString(value: unknown): string | undefined {
  const v = unwrap(value);
  if (!isNode(v)) return undefined;
  if (v.type === 'StringLiteral') return typeof v.value === 'string' ? v.value : undefined;
  if (v.type === 'TemplateLiteral' && Array.isArray(v.expressions) && v.expressions.length === 0) {
    const quasis = Array.isArray(v.quasis) ? v.quasis.filter(isNode) : [];
    return quasis.map((q) => String(q.cooked ?? q.raw ?? '')).join('');
  }
  return undefined;
}

const DYNAMIC = 'a script loads no code: no dynamic import and no require';
const EVALUATED = 'a script builds no code from text: no eval and no Function';

/** Checks a called or constructed callee by its name. */
function checkCallee(callee: unknown, out: Pending[], offset: number): void {
  if (isNode(callee) && callee.type === 'Import') {
    out.push({ code: 'dynamic_import', message: DYNAMIC, offset });
    return;
  }
  let name = calleeName(callee);
  // `eval.call(…)`, `Function.apply(…)`, `require.bind(…)(…)`: the function reached through its
  // own `call`, `apply` or `bind`.
  if (name === 'call' || name === 'apply' || name === 'bind') {
    const member = unwrapChain(callee);
    if (isNode(member) && member.type === 'MemberExpression') name = calleeName(member.object);
  }
  if (name === 'require') out.push({ code: 'dynamic_import', message: DYNAMIC, offset });
  else if (name === 'eval' || name === 'Function') {
    out.push({ code: 'eval_not_allowed', message: EVALUATED, offset });
  }
}

/** Visits every node of the tree (iteratively: a deep tree cannot overflow the stack). */
function walk(root: AstNode, out: Pending[], at: (node: AstNode | undefined) => number): void {
  const stack: AstNode[] = [root];
  while (stack.length > 0) {
    const node = stack.pop() as AstNode;
    switch (node.type) {
      case 'ImportDeclaration': {
        const from = isNode(node.source) ? node.source.value : undefined;
        if (node.typeOnly !== true || from !== SDK_MODULE) {
          out.push({
            code: 'import_not_allowed',
            message: `a script imports nothing but \`import type { … } from '${SDK_MODULE}'\``,
            offset: at(node),
          });
        }
        break;
      }
      case 'TsImportEqualsDeclaration':
      case 'ExportAllDeclaration':
        out.push({
          code: 'import_not_allowed',
          message: `a script imports nothing but \`import type { … } from '${SDK_MODULE}'\``,
          offset: at(node),
        });
        break;
      case 'ExportNamedDeclaration':
        if (node.source) {
          out.push({
            code: 'import_not_allowed',
            message: 'a script re-exports nothing',
            offset: at(node),
          });
        }
        break;
      case 'TsImportType':
        out.push({ code: 'dynamic_import', message: DYNAMIC, offset: at(node) });
        break;
      case 'CallExpression':
      case 'OptionalCallExpression':
      case 'NewExpression':
        checkCallee(node.callee, out, at(node));
        break;
      case 'TaggedTemplateExpression':
        checkCallee(node.tag, out, at(node));
        break;
    }
    // The children: typed nodes found at any depth below this node's own values. swc wraps some
    // of them in objects without a type (`{ spread, expression }` arguments, a class method's
    // `function` with its `params` and `decorators`), so untyped objects and arrays are searched
    // too, however deep, until a typed node is found.
    const children: AstNode[] = [];
    const values: unknown[] = Object.entries(node)
      .filter(([key]) => key !== 'span')
      .map(([, value]) => value)
      .reverse();
    while (values.length > 0) {
      const value = values.pop();
      if (isNode(value)) children.push(value);
      else if (Array.isArray(value)) {
        for (let i = value.length - 1; i >= 0; i--) values.push(value[i]);
      } else if (typeof value === 'object' && value !== null) {
        const inner = Object.entries(value).filter(([key]) => key !== 'span');
        for (let i = inner.length - 1; i >= 0; i--) values.push((inner[i] as [string, unknown])[1]);
      }
    }
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i] as AstNode);
  }
}

/** Turns byte offsets into 1-based lines and columns in one pass over the source. */
function positions(text: string, pending: Pending[]): CompileDiagnostic[] {
  const sorted = pending
    .map((p, i) => ({ p, i }))
    .sort((a, b) => a.p.offset - b.p.offset || a.i - b.i)
    .map((x) => x.p);
  const out: CompileDiagnostic[] = [];
  let bytes = 0;
  let index = 0;
  let line = 1;
  let column = 1;
  for (const p of sorted) {
    while (index < text.length && bytes < p.offset) {
      const cp = text.codePointAt(index) ?? 0;
      const units = cp > 0xffff ? 2 : 1;
      bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
      index += units;
      const crlf = cp === 0x0d && text.charCodeAt(index) === 0x0a;
      if (cp === 0x0a || cp === 0x2028 || cp === 0x2029 || (cp === 0x0d && !crlf)) {
        line++;
        column = 1;
      } else column += units;
    }
    out.push({ code: p.code, message: p.message, line, column });
  }
  return out;
}

/**
 * swc reports a syntax error as text: a first line with the message, a header `,-[line:column]`
 * where the snippet has more than one line, and the numbered source lines with a `^` under the
 * error. The line and column come from the numbered line above the first `^`, else the header,
 * else 1/1. swc counts that column in display width, so it is turned into UTF-16 code units of
 * the source line (`utf16Column`).
 */
function syntaxDiagnostic(error: unknown, source: string): CompileDiagnostic {
  const text = String(
    typeof error === 'object' && error !== null && 'message' in error
      ? (error as { message: unknown }).message
      : error,
  );
  const lines = text.split('\n');
  const first = lines.find((l) => l.trim() !== '') ?? 'syntax error';
  const message = first.trim().replace(/^x\s+/, '') || 'syntax error';
  let line = 1;
  let column = 1;
  const header = /,-\[(\d+):(\d+)\]/.exec(text);
  if (header) {
    line = Number(header[1]);
    column = Number(header[2]);
  }
  for (let i = 1; i < lines.length; i++) {
    const marker = /^\s*:( *)\^/.exec(lines[i] ?? '');
    if (!marker) continue;
    for (let j = i - 1; j >= 0; j--) {
      const numbered = /^\s*(\d+) \|/.exec(lines[j] ?? '');
      if (!numbered) continue;
      line = Number(numbered[1]);
      // The `:` of the marker line stands under the `|`, and the code starts two places after
      // it: the spaces between the `:` and the `^` are the column.
      column = Math.max(1, (marker[1] ?? '').length);
      break;
    }
    break;
  }
  return { code: 'syntax', message, line, column: utf16Column(source, line, column) };
}

/**
 * Display width of one code point as swc's error report draws it (Rust `unicode-width`): 0 for
 * control characters, combining marks, format characters (zero-width space, soft hyphen,
 * variation selectors) and Hangul medial and final jamo; 2 for East Asian wide and full-width
 * characters and emoji shown as pictures; 1 for everything else. A tab is handled by the caller.
 */
function displayWidth(cp: number): number {
  const ch = String.fromCodePoint(cp);
  if (/[\p{Cc}\p{Mn}\p{Me}\p{Cf}]/u.test(ch) || (cp >= 0x1160 && cp <= 0x11ff)) return 0;
  if (/\p{Emoji_Presentation}/u.test(ch)) return 2;
  const wide =
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3041 && cp <= 0x33ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xa000 && cp <= 0xa4cf) ||
    (cp >= 0xa960 && cp <= 0xa97f) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x2fffd) ||
    (cp >= 0x30000 && cp <= 0x3fffd);
  return wide ? 2 : 1;
}

/** Tabs advance to the next multiple of 4 in swc's report. */
const TAB_STOP = 4;

/**
 * Turns swc's 1-based display column on `line` (lines split at `\n` only, as swc numbers them)
 * into the 1-based UTF-16 column of the source line.
 */
function utf16Column(text: string, line: number, column: number): number {
  const lines = text.split('\n');
  const source = lines[line - 1];
  if (source === undefined) return column;
  let width = 0;
  let index = 0;
  while (index < source.length) {
    const cp = source.codePointAt(index) ?? 0;
    const w = cp === 0x09 ? TAB_STOP - (width % TAB_STOP) : displayWidth(cp);
    // A zero-width character belongs to the one before it: the column is the next visible one.
    if (width >= column - 1 && w > 0) return index + 1;
    width += w;
    index += cp > 0xffff ? 2 : 1;
  }
  // Past the end (a marker after the last character): one column per width left.
  return index + 1 + Math.max(0, column - 1 - width);
}

/**
 * The nesting budget of a script, counted before swc parses it. swc 1.16.30 overflows an 8 MB
 * stack at about 3,000 levels of brackets, `if` or `a<a<…` (about 1,500 on a 4 MB thread), and at
 * about 30,000 operators of one chain; 500 leaves a wide margin and no real script comes near it.
 */
const NESTING_LIMIT = 500;
/** Binary operators of one chain nest far more cheaply: each counts 1/20 of a level. */
const FLAT_PER_LEVEL = 20;
/** A source this short cannot nest deep enough to matter: swc reports its own syntax errors. */
const SMALL_SOURCE = 2_000;

/** Words that nest the expression or statement after them. */
const NESTING_WORDS = new Set([
  'if',
  'for',
  'while',
  'with',
  'do',
  'else',
  'new',
  'extends',
  'typeof',
  'void',
  'delete',
  'await',
  'yield',
  'keyof',
  'infer',
]);
/** Words whose parenthesis is a statement's condition: a regular expression may follow it. */
const CONDITION_WORDS = new Set(['if', 'while', 'for', 'with', 'switch', 'catch']);
/** Reserved words after which an expression (so a regular expression) starts. */
const BEFORE_EXPRESSION = new Set([
  'return',
  'typeof',
  'instanceof',
  'in',
  'new',
  'delete',
  'void',
  'throw',
  'case',
  'do',
  'else',
  'extends',
  'yield',
  'await',
  'export',
  'default',
]);
/** Words that only start a statement: on a new line they end the statement before them. */
const STATEMENT_WORDS = new Set([
  'const',
  'let',
  'var',
  'return',
  'throw',
  'export',
  'import',
  'interface',
  'enum',
  'break',
  'continue',
  'debugger',
]);
/** Words that may stand before `function` or `class` in a declaration. */
const MODIFIERS = new Set(['export', 'default', 'async', 'declare', 'abstract']);
/** Assignment operators (each nests the assignment after it). */
const ASSIGNMENTS = new Set([
  '=',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '**=',
  '<<=',
  '>>=',
  '>>>=',
  '&=',
  '|=',
  '^=',
  '&&=',
  '||=',
  '??=',
]);
/** Punctuators, longest first. */
const PUNCTUATORS = [
  '>>>=',
  '...',
  '===',
  '!==',
  '**=',
  '<<=',
  '>>=',
  '>>>',
  '&&=',
  '||=',
  '??=',
  '=>',
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '??',
  '?.',
  '++',
  '--',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '&=',
  '|=',
  '^=',
  '<<',
  '>>',
  '**',
];

/**
 * What a `{` opened: a statement block or a declaration's body (a regular expression may follow
 * it and it ends the statement), an arrow's body (a regular expression may follow), a function
 * expression's or method's body, an object or a type (a division follows), or a template's `${`.
 */
type Brace = 'block' | 'decl' | 'arrow' | 'body' | 'expr' | 'subst';
type Frame = {
  open: '(' | '[' | '{' | '${';
  brace: Brace | 'cond' | 'other';
  /** Nesting tokens since the frame's statement or list item began. */
  nest: number;
  /** `<` since the frame's statement began (a type's arguments are separated by commas). */
  angle: number;
  /** Binary operators since the frame's statement or list item began. */
  flat: number;
  /** A `function` or `class` keyword at this level waiting for its body. */
  pending?: 'decl' | 'body';
  /** Within `case …:` the number of `?` still waiting for their `:`; -1 outside. */
  caseQuestions: number;
};

const isLineBreak = (c: number) => c === 0x0a || c === 0x0d || c === 0x2028 || c === 0x2029;
const isSpace = (c: number) =>
  c === 0x20 ||
  c === 0x09 ||
  c === 0x0b ||
  c === 0x0c ||
  (c >= 0x80 && /\s/u.test(String.fromCharCode(c)));
const isWordChar = (c: number) =>
  (c >= 0x30 && c <= 0x39) ||
  (c >= 0x41 && c <= 0x5a) ||
  (c >= 0x61 && c <= 0x7a) ||
  c === 0x5f ||
  c === 0x24 ||
  c === 0x5c ||
  c === 0x23 ||
  (c >= 0x80 && !isSpace(c) && !isLineBreak(c));
const isDigit = (c: number) => c >= 0x30 && c <= 0x39;

/**
 * Scans the tokens of `text` (strings, comments, templates and regular expressions told apart as
 * a JavaScript lexer does) and estimates how deep swc will nest: every open bracket, plus in each
 * of them the tokens that nest the expression after them (`=>`, `?`, `:`, `<`, assignments, `**`,
 * unary operators, `if`, `new`, …) since its statement or list item began, plus a twentieth of its
 * binary operators. Answers a `too_large` diagnostic where the estimate passes the limit, a
 * `syntax` one where the tokens do not match in a source long enough to matter, else undefined.
 */
function nesting(text: string): Pending | undefined {
  const at = (index: number) => Buffer.byteLength(text.slice(0, index), 'utf8');
  const frames: Frame[] = [
    { open: '{', brace: 'block', nest: 0, angle: 0, flat: 0, caseQuestions: -1 },
  ];
  let sumNest = 0;
  let sumFlat = 0;
  let top = frames[0] as Frame;
  // The previous token: its text, whether it ends an expression (a `/` after it divides), whether
  // a statement starts after it, and whether a declaration may start after it.
  let prev = '';
  let beforePrev = '';
  let prevWord = false;
  let prevDotted = false;
  let exprEnd = false;
  let stmtStart = true;
  let declStart = true;
  let lastClosed: Frame | undefined;
  let resetPending = false;
  let labelCandidate = false;
  let newline = false;
  const n = text.length;
  let i = 0;

  const too = (index: number): Pending => ({
    code: 'too_large',
    message: `the script nests deeper than ${NESTING_LIMIT} levels`,
    offset: at(index),
  });
  const broken = (index: number, message: string): Pending | undefined =>
    Buffer.byteLength(text, 'utf8') > SMALL_SOURCE
      ? { code: 'syntax', message, offset: at(index) }
      : undefined;
  const over = () => frames.length + sumNest + Math.floor(sumFlat / FLAT_PER_LEVEL) > NESTING_LIMIT;
  const reset = (f: Frame, keepAngle: boolean) => {
    sumNest -= f.nest + (keepAngle ? 0 : f.angle);
    sumFlat -= f.flat;
    f.nest = 0;
    f.flat = 0;
    if (!keepAngle) f.angle = 0;
  };
  const nest = () => {
    top.nest++;
    sumNest++;
  };
  const push = (open: Frame['open'], brace: Frame['brace']) => {
    top = { open, brace, nest: 0, angle: 0, flat: 0, caseQuestions: -1 };
    frames.push(top);
  };
  const pop = (): Frame => {
    const f = frames.pop() as Frame;
    sumNest -= f.nest + f.angle;
    sumFlat -= f.flat;
    top = frames[frames.length - 1] as Frame;
    return f;
  };
  /** Scans template text from `from`; answers the index after it, or -1 when it never ends. */
  const template = (from: number): number => {
    let j = from;
    while (j < n) {
      const c = text.charCodeAt(j);
      if (c === 0x5c) j += 2;
      else if (c === 0x60) return j + 1;
      else if (c === 0x24 && text.charCodeAt(j + 1) === 0x7b) {
        push('${', 'subst');
        return j + 2;
      } else j++;
    }
    return -1;
  };

  if (text.startsWith('#!')) while (i < n && !isLineBreak(text.charCodeAt(i))) i++;

  while (i < n) {
    const c = text.charCodeAt(i);
    if (isLineBreak(c)) {
      newline = true;
      i++;
      continue;
    }
    if (isSpace(c)) {
      i++;
      continue;
    }
    const start = i;
    const next = text.charCodeAt(i + 1);
    if (c === 0x2f && next === 0x2f) {
      while (i < n && !isLineBreak(text.charCodeAt(i))) i++;
      continue;
    }
    if (c === 0x2f && next === 0x2a) {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) return broken(start, 'a comment is not closed');
      if (/[\n\r\u2028\u2029]/u.test(text.slice(i, end))) newline = true;
      i = end + 2;
      continue;
    }

    // One token from here. Words and the token kinds below set `token` and the state after it.
    let token: string;
    let isWord = false;
    let nextExprEnd = false;
    let nextStmt = false;
    let nextDecl = false;
    let closed: Frame | undefined;

    if (resetPending) {
      resetPending = false;
      if (!(text.startsWith('else', i) && !isWordChar(text.charCodeAt(i + 4)))) reset(top, false);
    }

    if (c === 0x27 || c === 0x22) {
      let j = i + 1;
      while (j < n && text.charCodeAt(j) !== c) {
        const d = text.charCodeAt(j);
        if (d === 0x5c) j += 2;
        // U+2028 and U+2029 may stand in a string (ES2019); only CR and LF end it.
        else if (d === 0x0a || d === 0x0d) return broken(start, 'a string is not closed');
        else j++;
      }
      if (j >= n) return broken(start, 'a string is not closed');
      i = j + 1;
      token = '"';
      nextExprEnd = true;
    } else if (c === 0x60) {
      const depth = frames.length;
      i = template(i + 1);
      if (i < 0) return broken(start, 'a template is not closed');
      token = '`';
      // Ended: the template is a value. Stopped at `${`: an expression starts.
      nextExprEnd = frames.length === depth;
    } else if (c === 0x2f && !exprEnd) {
      let j = i + 1;
      let inClass = false;
      while (j < n) {
        const d = text.charCodeAt(j);
        if (isLineBreak(d)) return broken(start, 'a regular expression is not closed');
        if (d === 0x5c) {
          j += 2;
          continue;
        }
        if (d === 0x2f && !inClass) break;
        if (d === 0x5b) inClass = true;
        else if (d === 0x5d) inClass = false;
        j++;
      }
      if (j >= n) return broken(start, 'a regular expression is not closed');
      i = j + 1;
      while (i < n && isWordChar(text.charCodeAt(i))) i++;
      token = '/re/';
      nextExprEnd = true;
    } else if (isDigit(c) || (c === 0x2e && isDigit(next))) {
      while (i < n && (isWordChar(text.charCodeAt(i)) || text.charCodeAt(i) === 0x2e)) i++;
      token = '0';
      nextExprEnd = true;
    } else if (isWordChar(c) || c === 0x40) {
      if (c === 0x40) i++;
      while (i < n && isWordChar(text.charCodeAt(i))) i++;
      token = text.slice(start, i);
      isWord = c !== 0x40;
      if (!isWord) {
        // A decorator's `@`: what follows it is a name.
      } else if (prevDotted) {
        nextExprEnd = true;
      } else {
        if (newline && STATEMENT_WORDS.has(token)) reset(top, false);
        if (NESTING_WORDS.has(token)) nest();
        if (token === 'function' || token === 'class') top.pending = declStart ? 'decl' : 'body';
        if (token === 'case' && top.brace === 'block') top.caseQuestions = 0;
        nextExprEnd = !BEFORE_EXPRESSION.has(token);
        nextStmt = token === 'else' || token === 'do';
        nextDecl = nextStmt || (declStart && MODIFIERS.has(token));
      }
    } else if (c === 0x28 || c === 0x5b || c === 0x7b) {
      i++;
      if (c === 0x28) {
        const cond =
          !prevDotted && (CONDITION_WORDS.has(prev) || (prev === 'await' && beforePrev === 'for'));
        push('(', cond ? 'cond' : 'other');
        nextStmt = false;
      } else if (c === 0x5b) {
        push('[', 'other');
      } else {
        let brace: Brace;
        const typePosition = ['extends', 'implements', '<', ',', ':', '=', '|', '&', '?'].includes(
          prev,
        );
        if (top.pending !== undefined && !typePosition) {
          brace = top.pending;
          top.pending = undefined;
        } else if (prev === '=>') brace = 'arrow';
        else if (prev === ')') brace = lastClosed?.brace === 'cond' ? 'block' : 'body';
        else if (['else', 'do', 'try', 'finally', 'catch'].includes(prev) && !prevDotted) {
          brace = 'block';
        } else if (stmtStart) brace = 'block';
        else if (prevWord && !BEFORE_EXPRESSION.has(prev) && prev !== 'default') brace = 'decl';
        else brace = 'expr';
        push('{', brace);
        nextStmt = brace !== 'expr';
        nextDecl = nextStmt;
      }
      token = String.fromCharCode(c);
    } else if (c === 0x29 || c === 0x5d || c === 0x7d) {
      i++;
      const want = c === 0x29 ? '(' : c === 0x5d ? '[' : '{';
      if (frames.length <= 1 || (top.open !== want && !(want === '{' && top.open === '${'))) {
        return broken(start, 'the brackets do not match');
      }
      closed = pop();
      token = String.fromCharCode(c);
      if (closed.open === '${') {
        const depth = frames.length;
        i = template(i);
        if (i < 0) return broken(start, 'a template is not closed');
        token = '`';
        nextExprEnd = frames.length === depth;
      } else if (c === 0x29) {
        nextExprEnd = closed.brace !== 'cond';
        nextStmt = closed.brace === 'cond';
        nextDecl = nextStmt;
      } else if (c === 0x5d) {
        nextExprEnd = true;
      } else {
        nextExprEnd = closed.brace === 'body' || closed.brace === 'expr';
        nextStmt = closed.brace === 'block' || closed.brace === 'decl';
        nextDecl = nextStmt;
        if (nextStmt) resetPending = true;
      }
    } else {
      token = PUNCTUATORS.find((p) => text.startsWith(p, i)) ?? text[i] ?? '';
      if (token === '?.' && isDigit(text.charCodeAt(i + 2))) token = '?';
      i += token.length;
      nextExprEnd = false;
      if (token === ';') {
        top.pending = undefined;
        resetPending = true;
        nextStmt = true;
        nextDecl = true;
      } else if (token === ',') {
        reset(top, true);
      } else if (token === '.' || token === '?.') {
        // A member name follows.
      } else if (token === ':') {
        if (top.caseQuestions > 0) {
          top.caseQuestions--;
          nest();
        } else if (top.caseQuestions === 0 || (prev === 'default' && top.brace === 'block')) {
          top.caseQuestions = -1;
          nextStmt = true;
          nextDecl = true;
        } else {
          nest();
          if (labelCandidate) {
            nextStmt = true;
            nextDecl = true;
          }
        }
      } else if (token === '?') {
        if (top.caseQuestions >= 0) top.caseQuestions++;
        nest();
      } else if (token === '<') {
        top.angle++;
        sumNest++;
      } else if (token === '!' && exprEnd) {
        nextExprEnd = true;
      } else if ((token === '++' || token === '--') && exprEnd) {
        nextExprEnd = true;
      } else if ((token === '+' || token === '-') && exprEnd) {
        top.flat++;
        sumFlat++;
      } else if (
        token === '=>' ||
        token === '**' ||
        token === '...' ||
        token === '!' ||
        token === '~' ||
        token === '+' ||
        token === '-' ||
        token === '++' ||
        token === '--' ||
        ASSIGNMENTS.has(token)
      ) {
        nest();
      } else if (token !== '@') {
        top.flat++;
        sumFlat++;
      }
    }

    if (over()) return too(start);
    labelCandidate = isWord && stmtStart && !prevDotted;
    prevDotted = token === '.' || token === '?.';
    beforePrev = prev;
    prev = token;
    prevWord = isWord;
    exprEnd = nextExprEnd;
    stmtStart = nextStmt;
    declStart = nextDecl;
    lastClosed = closed;
    newline = false;
  }
  return undefined;
}
