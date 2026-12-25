// The import rule of the bindings (Q41.1508, 1): a binding returns steps and the core sends them, so no
// file below `platforms/<folder>/` holds a value of what sends or records. Types are free. Read from the
// syntax tree; what hides a name (a namespace, an `export *`, `require`, a dynamic import) counts as a
// value, and so does an import whose source is not a plain text.
import { dirname, join, normalize } from 'node:path';
import { parseSync } from '@swc/core';

export const PLATFORMS = 'packages/server/src/advertising/platforms/';

/** What a binding never takes a value of; the first group is the part of the transport. */
const TRANSPORT = /(?:^|\/)advertising\/transport(?:\/(.*))?$/;
const CLOSED =
  /(?:^|\/)advertising\/(?:core\/send(?:\.[cm]?[jt]s)?|changes(?:\/.*)?|managed\/door(?:\.[cm]?[jt]s)?)$/;
const EGRESS = /(?:^|\/)(?:@erp|packages)\/egress(?:\/|$)/;
/** What a file directly in `platforms/` may take of `transport/index.ts`: readiness asks it. */
const READINESS = ['platformAvailable', 'managerOf'];

interface Taken {
  /** null: not a plain text. */
  from: string | null;
  /** The values as the module exports them; `*` for all of them or for none by name. */
  names: string[];
}

interface Node {
  type?: string;
  value?: string;
  [key: string]: unknown;
}

/** The plain text of an import's source. */
function textOf(node: Node | undefined): string | null {
  if (node?.type === 'StringLiteral') return String(node.value);
  const quasis = node?.type === 'TemplateLiteral' ? (node.quasis as { cooked: string }[]) : [];
  return quasis.length === 1 ? (quasis[0]?.cooked ?? null) : null;
}

/** What is called, without brackets and without what only the compiler reads (`require!`, `as`). */
function calledBy(node: Node): Node {
  let called = node;
  while (
    /^(?:Parenthesis|TsNonNull|TsAs|TsSatisfies)Expression$|^TsTypeAssertion$/.test(
      String(called.type),
    )
  )
    called = called.expression as Node;
  if (called.type !== 'MemberExpression') return called;
  const property = called.property as Node;
  return property.type === 'Computed' ? (property.expression as Node) : property;
}

/** The value one specifier takes, null for a type. */
function takenBy(specifier: Node): string | null {
  if (specifier.isTypeOnly === true) return null;
  if (specifier.type === 'ImportDefaultSpecifier') return 'default';
  const named = (specifier.imported ?? specifier.orig ?? specifier.local) as Node | undefined;
  return /^(?:Im|Ex)portSpecifier$/.test(String(specifier.type)) ? String(named?.value) : '*';
}

/** What a file takes as a value, by import, re-export, `import = require`, `require` or a dynamic import. */
function valuesTaken(text: string, tsx: boolean): Taken[] {
  const out: Taken[] = [];
  const all = (source: unknown) => out.push({ from: textOf(source as Node), names: ['*'] });
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    const node = value as Node;
    if (node.type === 'ImportDeclaration' || node.type === 'ExportNamedDeclaration') {
      if (node.source && node.typeOnly !== true) {
        const specifiers = node.specifiers as Node[];
        const names = specifiers.map(takenBy).filter((name) => name !== null);
        // Without a specifier the module is run for what it does.
        if (specifiers.length === 0) all(node.source);
        else if (names.length > 0) out.push({ from: textOf(node.source as Node), names });
      }
    } else if (node.type === 'ExportAllDeclaration') {
      if (node.typeOnly !== true) all(node.source);
    } else if (node.type === 'TsImportEqualsDeclaration') {
      const { type, expression } = node.moduleRef as Node;
      if (type === 'TsExternalModuleReference' && node.isTypeOnly !== true) all(expression);
    } else if (node.type === 'CallExpression') {
      const called = calledBy(node.callee as Node);
      if (called.type === 'Import' || called.value === 'require')
        all((node.arguments as { expression: Node }[])[0]?.expression);
    }
    for (const inner of Object.values(node)) visit(inner);
  };
  visit(parseSync(text, { syntax: 'typescript', tsx, decorators: true }).body);
  return out;
}

/** What one file of `platforms/` takes that it must not; `file` is its path below the repository. */
export function bindingImportProblems(file: string, text: string): string[] {
  if (!file.startsWith(PLATFORMS)) return [];
  const free = file.slice(PLATFORMS.length).includes('/') ? [] : READINESS;
  const out: string[] = [];
  for (const { from, names } of valuesTaken(text, file.endsWith('x'))) {
    if (from === null) {
      out.push(`${file}: an import whose source is not a plain text`);
      continue;
    }
    // `send.ts?again` is the same file, run a second time.
    const path = from.replace(/[?#].*$/, '');
    const target = (path.startsWith('.') ? normalize(join(dirname(file), path)) : path).replace(
      /\/$/,
      '',
    );
    const transport = TRANSPORT.exec(target);
    if (!transport && !CLOSED.test(target) && !EGRESS.test(target)) continue;
    const isIndex = transport !== null && /^(?:index(?:\.[cm]?[jt]s)?)?$/.test(transport[1] ?? '');
    for (const name of names)
      if (!isIndex || !free.includes(name)) out.push(`${file}: ${name} from ${from}`);
  }
  return out;
}
