// The compiler of a script (design part 19, 2.7 and 4.1): `@swc/core` parses the TypeScript
// source, a walk over the whole syntax tree refuses what a script may not contain (imports other
// than the SDK's types, dynamic imports and `require`, code built from text, any export but one
// default function), then `transformSync` writes ES2022 with the type-only import removed. No
// type check: the sandbox, not the type checker, is the safety boundary.
import { createHash } from 'node:crypto';
import { parseSync, transformSync } from '@swc/core';

export interface CompileDiagnostic {
  code: string;
  message: string;
  /** 1-based line. */
  line: number;
  /** 1-based column, counted in UTF-16 code units of the line (as editors count). */
  column: number;
}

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

  let module: AstNode;
  try {
    module = parseSync(text, { syntax: 'typescript' }) as unknown as AstNode;
  } catch (e) {
    return { ok: false, diagnostics: [syntaxDiagnostic(e)] };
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
    return { ok: false, diagnostics: [syntaxDiagnostic(e)] };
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
  const name = calleeName(callee);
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
    const children: AstNode[] = [];
    for (const [key, value] of Object.entries(node)) {
      if (key === 'span') continue;
      if (Array.isArray(value)) {
        for (const item of value) {
          if (isNode(item)) children.push(item);
          // Arguments are wrapped: `{ spread, expression }` without a type.
          else if (typeof item === 'object' && item !== null) {
            for (const inner of Object.values(item)) if (isNode(inner)) children.push(inner);
          }
        }
      } else if (isNode(value)) children.push(value);
      else if (typeof value === 'object' && value !== null) {
        for (const inner of Object.values(value)) if (isNode(inner)) children.push(inner);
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
 * else 1/1.
 */
function syntaxDiagnostic(error: unknown): CompileDiagnostic {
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
  return { code: 'syntax', message, line, column };
}
