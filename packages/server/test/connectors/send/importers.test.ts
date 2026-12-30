// Who may import the one sender (autobuild/SPEC.md Q58.101, step TPO1S01). `sendThrough`, `exchange`
// and `sendAsPage` check no account, no host and no feature: their caller does. So only the doors
// that do so import anything of `connectors/send/`: the advertising transport, and for posting the
// files of `POSTING`, each only the parts named there (step TPO1S01b). The folder itself imports nothing of
// either, or it would not be neutral. The import statements of every source file of the packages and
// apps are read, as in `test/advertising/transport/importers.test.ts`; what kind of import it is, or
// which name it takes, does not matter here: any one counts, a type too.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from '@swc/core';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const SERVER = 'packages/server/src/';
const SEND = `${SERVER}connectors/send/`;
const TRANSPORT = `${SERVER}advertising/transport/`;
/** The door, and the two pure parts: none of them hands out an answer that is not clean, or a secret. */
const CLEAN = ['index.ts', 'request.ts', 'page-tokens.ts'].map((part) => `${SEND}${part}`);
/**
 * The files of posting that check whose channel it is before they send, one row a file, with the
 * parts it may take. Any other part, the folder's own path, and a path put together at run time,
 * wherever it leads, is a finding.
 */
const POSTING: Readonly<Record<string, readonly string[]>> = {
  [`${SERVER}posts/transport.ts`]: CLEAN,
  [`${SERVER}posts/uploads.ts`]: CLEAN,
};

interface Node {
  type?: string;
  value?: string;
  [key: string]: unknown;
}

/** Where every import and re-export of a text comes from; `*` for what is only known at run time. */
function sourcesOf(text: string, tsx: boolean): string[] {
  const out: string[] = [];
  const textOf = (node: Node | undefined): string => {
    const quasi = (node?.quasis as { raw: string }[] | undefined)?.map((q) => q.raw).join('*');
    // A name has a `value` too, its own.
    const literal = node?.type === 'StringLiteral' ? node.value : quasi;
    return String(literal ?? '*');
  };
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    const node = value as Node;
    const from = node.source as Node | null | undefined;
    if (
      from &&
      ['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(
        String(node.type),
      )
    )
      out.push(textOf(from));
    else if (node.type === 'TsImportType') out.push(textOf(node.argument as Node));
    else if (node.type === 'TsExternalModuleReference') out.push(textOf(node.expression as Node));
    else if (node.type === 'CallExpression') {
      const callee = node.callee as Node;
      if (callee.type === 'Import' || (callee.type === 'Identifier' && callee.value === 'require'))
        out.push(textOf((node.arguments as { expression: Node }[])[0]?.expression));
    }
    for (const inner of Object.values(node)) visit(inner);
  };
  visit(parseSync(text, { syntax: 'typescript', tsx, decorators: true }).body);
  return out;
}

const PARTS = readdirSync(join(ROOT, SEND));

/** Whether a path, in which `*` is a piece nobody knows, is or may be a file of the sender. */
function isSender(target: string): boolean {
  if (/(?:^|\/)connectors\/send(?:\/|$)/.test(target)) return true;
  // Nothing but an unknown piece: no path to compare.
  if (!target.includes('*') || !/\w/.test(target)) return false;
  const pieces = target.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
  const like = new RegExp(`(?:^|/)${pieces.join('.*')}$`);
  return PARTS.some((part) => like.test(`${SEND}${part}`));
}

/** What is wrong with the imports of one file; `file` is its path below the repository. */
function problems(file: string, text: string): string[] {
  const isPart = file.startsWith(SEND);
  const may = isPart || file.startsWith(TRANSPORT);
  const parts = POSTING[file];
  return sourcesOf(text, file.endsWith('x')).flatMap((from) => {
    const target = from.startsWith('.') ? normalize(join(dirname(file), from)) : from;
    if (isPart && /(?:^|[/-])(?:advertising|posts|ads)(?:[/-]|$)/.test(target))
      return [`${file}: the sender imports ${from}`];
    if (parts?.includes(target)) return [];
    if (parts !== undefined && target.includes('*'))
      return [`${file}: imports what is only known at run time`];
    return !may && isSender(target) ? [`${file}: imports ${from}`] : [];
  });
}

const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const SKIPPED = new Set(['node_modules', 'dist', '.next', '.turbo', 'coverage', 'out', 'build']);

function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED.has(entry.name)) yield* sources(path);
    } else if (SOURCE.test(entry.name)) yield path;
  }
}

const folders = (name: string): string[] =>
  readdirSync(join(ROOT, name), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(ROOT, name, entry.name));

describe('who may import the sender', () => {
  it('nobody but its doors, in every source file of the packages and apps', () => {
    const roots = [...folders('packages').map((dir) => join(dir, 'src')), ...folders('apps')];
    const found: string[] = [];
    const read: string[] = [];
    for (const root of roots) {
      let files: string[];
      try {
        files = [...sources(root)];
      } catch (error) {
        // A package without `src`.
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw error;
      }
      for (const path of files) {
        const file = relative(ROOT, path);
        read.push(file);
        const text = readFileSync(path, 'utf8');
        // Only a text with the folder's name, or an import that is put together, can take one:
        // parsing them all takes long.
        if (
          file.startsWith(SEND) ||
          file in POSTING ||
          /\bsend\b|(?:import|require)\s*\(\s*`/.test(text)
        )
          found.push(...problems(file, text));
      }
    }
    expect(found).toEqual([]);
    expect(read.length).toBeGreaterThan(1_000);
    for (const known of [`${SEND}send.ts`, `${TRANSPORT}connected.ts`, `${SERVER}cron.ts`])
      expect(read).toContain(known);
    for (const app of folders('apps')) {
      const name = `${relative(ROOT, app)}/`;
      expect(
        read.some((file) => file.startsWith(name)),
        name,
      ).toBe(true);
    }
  }, 60_000);

  it('the doors of advertising do import it, so the scan reads what it should', () => {
    const file = `${TRANSPORT}connected.ts`;
    const text = readFileSync(join(ROOT, file), 'utf8');
    expect(problems(file, text)).toEqual([]);
    expect(
      problems(`${SERVER}advertising/apply.ts`, text.replaceAll("'../../", "'../")),
    ).not.toEqual([]);
  });

  const PLACES = {
    'a workflow step': `${SERVER}workflows/steps.ts`,
    'a procedure': `${SERVER}procedures/posts.ts`,
    'the store of the channels': `${SERVER}posts/channels/store.ts`,
    'another folder with a transport.ts': `${SERVER}posts/channels/transport.ts`,
    'the rest of advertising': `${SERVER}advertising/changes/apply.ts`,
    'the connectors themselves': `${SERVER}connectors/index.ts`,
    'an app': 'apps/client/src/main.tsx',
  };
  /** A dynamic import of a template: written with quotes, since `no-eval` reads this file too. */
  const withTemplate = (path: string): string =>
    `const f = (x: string) => import('${path}');`.replaceAll("'", '`');
  /** One of a name, or of a text and a name; written with quotes around it for the same reason. */
  const withName = (path: string): string =>
    `const f = (x: string) => import("${path === '' ? '' : `'${path}' + `}x");`.replaceAll('"', '');
  const PLANTS: Record<string, (path: string) => string> = {
    'an import': (path) => `import { sendThrough } from '${path}';`,
    'another name': (path) => `import { exchange as go } from '${path}';`,
    'a type': (path) => `import type { Call } from '${path}';`,
    'a type in place': (path) => `export type C = import('${path}').Call;`,
    'for its effect': (path) => `import '${path}';`,
    'a namespace': (path) => `import * as sender from '${path}';`,
    'a re-export': (path) => `export { sendThrough as x } from '${path}';`,
    everything: (path) => `export * from '${path}';`,
    'everything under a name': (path) => `export * as sender from '${path}';`,
    'a dynamic import': (path) => `const f = async () => (await import('${path}')).exchange;`,
    'one with a template': (path) => withTemplate(path),
    'one put together': (path) => withTemplate(path.replace(/send\/(?=[\w-]+\.ts$)/, `$${'{x}'}/`)),
    require: (path) => `const sender = require('${path}');`,
  };
  const pathFrom = (file: string, part = 'send.ts'): string => {
    const path = relative(dirname(file), `${SEND}${part}`);
    return path.startsWith('.') ? path : `./${path}`;
  };

  describe.each(Object.entries(PLACES))('planted in %s', (_, file) => {
    it.each(Object.entries(PLANTS))('finds %s', (_name, plant) => {
      const text = `import { a } from './a.ts';\n${plant(pathFrom(file))}\nexport const b = a;\n`;
      expect(problems(file, text)).toHaveLength(1);
    });
  });

  it('finds every part of it, and a path through a package', () => {
    const file = PLACES['a workflow step'];
    expect(PARTS.length).toBeGreaterThan(5);
    for (const part of PARTS)
      expect(problems(file, `import { x } from '${pathFrom(file, part)}';`), part).toHaveLength(1);
    for (const path of ['@erp/server/connectors/send/send.ts', '@erp/server/src/connectors/send'])
      expect(problems(file, `import { x } from '${path}';`), path).toHaveLength(1);
  });

  it('leaves its doors and other modules alone', () => {
    for (const file of [`${TRANSPORT}page.ts`, `${SEND}page.ts`])
      for (const plant of Object.values(PLANTS))
        expect(problems(file, plant(pathFrom(file))), file).toEqual([]);
    const others = [
      `import { sendMail } from '../mail/send.ts';`,
      `import * as c from '../connectors/index.ts';`,
      `import { x } from '../connectors/sending.ts';`,
      withTemplate(`../locales/$${'{x}'}.json`),
      `const name = '../connectors/send/send.ts';`,
    ].join('\n');
    expect(problems(PLACES['a workflow step'], others)).toEqual([]);
  });

  describe.each(Object.keys(POSTING))('%s', (file) => {
    it.each(Object.entries(PLANTS))('may take its parts, and nothing else, by %s', (_, plant) => {
      const isPutTogether = plant('send/index.ts').includes('{x}');
      for (const part of PARTS) {
        const isFine = CLEAN.includes(`${SEND}${part}`) && !isPutTogether;
        expect(problems(file, plant(pathFrom(file, part))), part).toHaveLength(isFine ? 0 : 1);
      }
    });

    it('takes neither the folder, nor a part by another path, nor one known at run time only', () => {
      for (const path of [
        '../connectors/send',
        '../connectors/send/',
        '../connectors/send/index.js',
        '../connectors/send/index.ts?x',
        '@erp/server/src/connectors/send/index.ts',
      ])
        expect(problems(file, `import { x } from '${path}';`), path).toHaveLength(1);
      for (const text of [
        withName(''),
        withName('../connectors/send/'),
        `const f = (x: string) => require(x);`,
        withTemplate(`$${'{x}'}`),
        withTemplate(`./$${'{x}'}.ts`),
      ])
        expect(problems(file, text), text).toHaveLength(1);
      expect(problems(file, `import { x } from '../connectors/index.ts';`)).toEqual([]);
    });
  });

  it('finds what the sender itself may not take', () => {
    const file = `${SEND}send.ts`;
    for (const path of [
      '../../advertising/transport/platforms.ts',
      '../../advertising/index.ts',
      '../../posts/channels/store.ts',
      '@erp/posts',
      '@erp/ads-wire-meta',
    ])
      expect(problems(file, `import type { X } from '${path}';`), path).toHaveLength(1);
    expect(problems(file, `import { egress } from '../../adapters/egress.ts';`)).toEqual([]);
  });
});
