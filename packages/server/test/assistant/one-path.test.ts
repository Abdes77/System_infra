// One path to every save of the assistant (TAS1S08): a proposal is carried out by `confirmProposal` and
// by nothing else. The source is searched for a second one: a call of `performAction` or of `runAction`
// with an approval outside it, and a write of records or a tool that saves in a file of the assistant.
import { existsSync, globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseSync } from '@swc/core';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
/** Every source file of the server by its path below `src`. */
const FILES = new Map(
  globSync('**/*.ts', { cwd: SRC })
    .map((path) => path.replaceAll('\\', '/'))
    .sort()
    .map((path) => [path, readFileSync(`${SRC}${path}`, 'utf8')] as const),
);

type Node = { type?: string } & Record<string, unknown>;
interface Call {
  /** What is called: `runAction`, `ctx.store.create`; a part that is no name is `?`. */
  callee: string;
  args: Node[];
  /** The named functions around it, the outermost first. */
  within: string[];
}

/** The name an expression reads: `a.b.c`, through `?.`, `!`, casts and brackets. */
function nameOf(node: Node | undefined): string {
  switch (node?.type) {
    case 'Identifier':
      return String(node.value);
    case 'MemberExpression': {
      const property = node.property as Node;
      const name =
        property.type === 'Computed' ? textOf(property.expression as Node) : property.value;
      return `${nameOf(node.object as Node)}.${String(name)}`;
    }
    case 'OptionalChainingExpression':
      return nameOf(node.base as Node);
    case 'CallExpression':
      return nameOf(node.callee as Node);
    case 'ParenthesisExpression':
    case 'TsNonNullExpression':
    case 'TsAsExpression':
    case 'AwaitExpression':
      return nameOf((node.expression ?? node.argument) as Node);
    default:
      return '?';
  }
}
const textOf = (node: Node): string => (node.type === 'StringLiteral' ? String(node.value) : '?');

/** Every text literal below a node. */
function textsIn(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(textsIn);
  if (typeof node !== 'object' || node === null) return [];
  const at = node as Node;
  if (at.type === 'StringLiteral') return [String(at.value)];
  if (at.type === 'TemplateElement') return [String(at.raw)];
  return Object.values(at).flatMap(textsIn);
}

/** The calls of a file, and the names that are read without being called. */
function callsOf(text: string): { calls: Call[]; handedOn: string[] } {
  const calls: Call[] = [];
  const handedOn: string[] = [];
  const definedBy = (node: Node): Node | undefined => {
    if (node.type === 'FunctionDeclaration') return node.identifier as Node;
    if (node.type === 'VariableDeclarator' && node.init) return node.id as Node;
    if (node.type === 'ClassMethod' || node.type === 'MethodProperty') return node.key as Node;
    return undefined;
  };
  const walk = (node: unknown, within: string[]): void => {
    if (Array.isArray(node)) {
      for (const one of node) walk(one, within);
      return;
    }
    if (typeof node !== 'object' || node === null) return;
    const at = node as Node;
    // An import, an export of another file's names and a type run nothing; a new name hides a call.
    if (at.type === 'ImportDeclaration' || (at.type === 'ExportNamedDeclaration' && at.source)) {
      for (const each of at.specifiers as { imported?: Node; exported?: Node; orig?: Node }[]) {
        const renamed = each.imported ?? (each.exported && each.orig);
        if (renamed) handedOn.push(String(renamed.value));
      }
      return;
    }
    if (/^Ts(Type|Interface|Function)/.test(at.type ?? '')) return;
    if (at.type === 'Identifier') handedOn.push(String(at.value));
    const defined = definedBy(at);
    const inside = defined ? [...within, String(defined.value ?? '?')] : within;
    // A call in an optional chain (`store?.create()`) has no type of its own.
    const isCall = at.type === 'CallExpression' || (at.callee && at.arguments && !at.type);
    if (isCall && at.type !== 'NewExpression') {
      const args = (at.arguments as { expression: Node }[]).map(({ expression }) => expression);
      calls.push({ callee: nameOf(at.callee as Node), args, within });
    }
    for (const [key, child] of Object.entries(at)) {
      if (child === defined) continue;
      if (isCall && key === 'callee' && (child as Node).type === 'Identifier') continue;
      walk(child, inside);
    }
  };
  walk(parseSync(text, { syntax: 'typescript', target: 'es2022' }).body, []);
  return { calls, handedOn };
}

/** Where a proposal's action is carried out, or an action is run with an approval, as `path: function`. */
function runsOf(path: string, text: string): string[] {
  if (!/performAction|runAction/.test(text)) return [];
  const { calls, handedOn } = callsOf(text);
  const at = calls.flatMap(({ callee, args, within }) => {
    if (callee === 'performAction') return [`${path}: ${within[0]} performAction`];
    if (callee !== 'runAction') return [];
    const approval = args[3];
    // Only the word itself is known to be harmless.
    const isNone = approval !== undefined && textOf(approval) === 'none';
    return isNone ? [] : [`${path}: ${within[0]} runAction`];
  });
  // A function handed on is called by somebody this search does not see.
  const loose = handedOn.filter((name) => name === 'performAction' || name === 'runAction');
  return [...at, ...loose.map((name) => `${path}: hands on ${name}`)];
}

/** The files of the assistant, `sort-file.ts` of TAS2 as soon as it is there. */
const ours = [...FILES].filter(([path]) => path.startsWith('assistant/'));

const WRITE =
  /(^|\.)(create|update|remove|delete|restore|createMany|updateMany|bulk\w*|import\w*)$/;
/** The writes of the record store in a file: a write of anything called `store`, or held as one. */
function storeWritesOf(path: string, text: string): string[] {
  return callsOf(text).calls.flatMap(({ callee, within }) =>
    /(^|\.)\w*[sS]tore\./.test(callee) && WRITE.test(callee)
      ? [`${path}: ${within[0]} ${callee}`]
      : [],
  );
}
/** Each `commitChange` of a file that is about records. */
function recordCommitsOf(path: string, text: string): string[] {
  return callsOf(text).calls.flatMap(({ callee, args, within }) => {
    if (callee !== 'commitChange') return [];
    return textsIn(args[1]).some((text) => /^record(\.|$)/.test(text))
      ? [`${path}: ${within[0]} commitChange`]
      : [];
  });
}

describe('one path', () => {
  it('only `confirmProposal` carries out an action with an approval', () => {
    const found = [...FILES].flatMap(([path, text]) => runsOf(path, text));
    expect(found).toEqual([
      // Called by `confirmProposal` alone, see below.
      'ai/actions.ts: runProposed runAction',
      'ai/actions.ts: confirmProposal performAction',
    ]);
    const callers = callsOf(FILES.get('ai/actions.ts') as string)
      .calls.filter(({ callee }) => callee === 'runProposed')
      .map(({ within }) => within[0]);
    expect(callers).toEqual(['confirmProposal']);
  });

  it('only the switch says `permit`, and only these confirm in its name', () => {
    const named = [...FILES].flatMap(([path, text]) =>
      callsOf(text).calls.flatMap(({ callee, args, within }) =>
        callee === 'confirmProposal' && textsIn(args[2]).includes('switch')
          ? [`${path}: ${within[0]}`]
          : [],
      ),
    );
    expect(named).toEqual(['assistant/turns/autosave.ts: finishUnasked']);
  });

  it('no file of the assistant writes a record', () => {
    expect(ours.length).toBeGreaterThan(20);
    expect(ours.some(([path]) => path === 'assistant/sort-file.ts')).toBe(
      existsSync(`${SRC}assistant/sort-file.ts`),
    );
    for (const [path, text] of ours) {
      expect(storeWritesOf(path, text)).toEqual([]);
      expect(recordCommitsOf(path, text)).toEqual([]);
    }
  });

  it('every `execute` of a tool, a registered one too, is run by the one wrapper', () => {
    // The files that make tools: each is looked at above, wherever it stands.
    const makers = [...FILES].filter(([, text]) =>
      /registerAssistantTools\(|\bAssistantTool\b/.test(text),
    );
    expect(makers.map(([path]) => path)).toContain('assistant/turns/tools.ts');
    for (const [path, text] of makers) {
      expect(storeWritesOf(path, text)).toEqual([]);
      expect(recordCommitsOf(path, text)).toEqual([]);
    }
    const executed = ours.flatMap(([path, text]) =>
      callsOf(text).calls.flatMap(({ callee, within }) =>
        /\.execute$/.test(callee) ? [`${path}: ${within[0]}`] : [],
      ),
    );
    expect(executed).toEqual(['assistant/turns/tools.ts: perform']);
  });

  it.each<[string, (path: string, text: string) => string[], string]>([
    ['performAction', runsOf, 'async function save() { await performAction(ctx, id, action); }'],
    [
      'runAction, confirmed',
      runsOf,
      "const save = () => runAction(ctx, path, input, 'confirmed');",
    ],
    [
      'runAction, permit',
      runsOf,
      "const save = () => runAction(ctx, path, input, 'permit', deps);",
    ],
    ['runAction, a variable', runsOf, 'const save = () => runAction(ctx, path, input, approval);'],
    ['runAction, handed on', runsOf, 'const save = later(runAction);'],
    ['runAction, under another name', runsOf, "import { runAction as go } from './run.ts';"],
    [
      'runAction, of a whole module',
      runsOf,
      "const save = () => run.runAction(ctx, p, i, 'permit');",
    ],
    ['the store', storeWritesOf, 'const save = () => ctx.store.create(typeId, { values });'],
    ['a store by another name', storeWritesOf, 'const save = () => myStore.update(typeId, id, v);'],
    [
      'commitChange',
      recordCommitsOf,
      "const save = () => commitChange(db, { action: 'record.update', object });",
    ],
  ])('a second caller is found: %s', (_name, search, sample) => {
    expect(search('sample.ts', sample)).toHaveLength(1);
  });

  it('a read is none', () => {
    const sample = "const read = () => runAction(ctx, path, input, 'none');";
    expect(runsOf('sample.ts', sample)).toEqual([]);
    expect(storeWritesOf('sample.ts', 'const a = () => ctx.store.get(typeId, id);')).toEqual([]);
  });
});
