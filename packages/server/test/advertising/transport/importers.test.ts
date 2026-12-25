// Who may send to an advertising platform (autobuild/SPEC.md Q41.420; docs/design/part-41.md A2):
// `sendWire`, `sendWireAsPage` and `sendDiscovery` only code of `advertising/`, `sendManager` and
// `sendForSlot` only TADM's folder `advertising/managed/`. No workflow, script, public API, staff procedure or app
// imports one of them, so none of them can name an operation of a platform. The import statements of
// every source file of the packages and apps are read; what hides a name (a namespace, an
// `export *`, a dynamic import) counts as if it took them all.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from '@swc/core';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const ADVERTISING = 'packages/server/src/advertising/';
const TRANSPORT = `${ADVERTISING}transport/`;
const MANAGED = `${ADVERTISING}managed/`;

const TENANT_DOORS = ['sendWire', 'sendWireAsPage', 'sendDiscovery'];
const MANAGED_DOORS = ['sendManager', 'sendForSlot'];
const DOORS = [...TENANT_DOORS, ...MANAGED_DOORS];
/** What code outside the transport may take of it beside the contract in `index.ts`. */
const OPEN_FILES = ['index.ts', 'managers-job.ts', 'platforms.ts', 'wire-types.ts'];

interface Taken {
  from: string;
  /** The names as the module exports them; `*` for all of them. */
  names: string[];
}

interface Node {
  type?: string;
  value?: string;
  [key: string]: unknown;
}

/** Every import and re-export of a text, dynamic ones and `require` too. */
function importsOf(text: string, tsx: boolean): Taken[] {
  const out: Taken[] = [];
  const nameOf = (node: unknown): string => String((node as Node | null)?.value ?? '*');
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    const node = value as Node;
    const from = (node.source as Node | null | undefined)?.value;
    if (node.type === 'ImportDeclaration' || node.type === 'ExportNamedDeclaration') {
      if (typeof from === 'string') {
        const names = (node.specifiers as Node[]).map((s) => {
          if (s.type === 'ImportSpecifier') return nameOf(s.imported ?? s.local);
          if (s.type === 'ExportSpecifier') return nameOf(s.orig);
          return s.type === 'ImportDefaultSpecifier' ? 'default' : '*';
        });
        out.push({ from, names });
      }
    } else if (node.type === 'ExportAllDeclaration') {
      out.push({ from: String(from), names: ['*'] });
    } else if (node.type === 'CallExpression') {
      const callee = node.callee as Node;
      const first = (node.arguments as { expression: Node }[])[0]?.expression;
      if (
        callee.type === 'Import' ||
        (callee.type === 'Identifier' && callee.value === 'require')
      ) {
        const quasi = (first?.quasis as { raw: string }[] | undefined)?.map((q) => q.raw).join('*');
        out.push({ from: String(first?.value ?? quasi ?? ''), names: ['*'] });
      }
    }
    for (const inner of Object.values(node)) visit(inner);
  };
  visit(parseSync(text, { syntax: 'typescript', tsx, decorators: true }).body);
  return out;
}

/** What is wrong with the imports of one file; `file` is its path below the repository. */
function problems(file: string, text: string): string[] {
  if (file.startsWith(TRANSPORT)) return [];
  const out: string[] = [];
  for (const { from, names } of importsOf(text, file.endsWith('x'))) {
    const target = from.startsWith('.') ? normalize(join(dirname(file), from)) : from;
    const inside = /(?:^|\/)advertising\/transport(?:\/(.*))?$/.exec(target);
    const all = inside !== null && names.includes('*');
    for (const door of DOORS) {
      if (!all && !names.includes(door)) continue;
      const home = MANAGED_DOORS.includes(door) ? MANAGED : ADVERTISING;
      if (!file.startsWith(home)) out.push(`${file}: ${door} from ${from}`);
    }
    const part = inside?.[1] ?? 'index.ts';
    if (inside !== null && !OPEN_FILES.includes(part))
      out.push(`${file}: ${part} of the transport`);
  }
  return out;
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

describe('who may send to a platform', () => {
  it('nobody outside advertising/, in every source file of the packages and apps', () => {
    const roots = [...folders('packages').map((dir) => join(dir, 'src')), ...folders('apps')];
    const found: string[] = [];
    const read: string[] = [];
    const naming = new RegExp(`${DOORS.join('|')}|advertising/transport|\\btransport\\b`);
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
        // Only a text that has one of the words can import one: parsing them all takes long.
        if (naming.test(text)) found.push(...problems(file, text));
      }
    }
    expect(found).toEqual([]);
    expect(read.length).toBeGreaterThan(1_000);
    for (const known of ['packages/server/src/cron.ts', `${TRANSPORT}index.ts`])
      expect(read).toContain(known);
    for (const app of folders('apps')) {
      const name = `${relative(ROOT, app)}/`;
      expect(
        read.some((file) => file.startsWith(name)),
        name,
      ).toBe(true);
    }
  }, 60_000);

  const WORKFLOW = 'packages/server/src/workflows/steps.ts';
  const TADS = `${ADVERTISING}changes/apply.ts`;
  const TADM = `${MANAGED}accounts.ts`;
  const from = (file: string) =>
    `./${relative(dirname(file), `${TRANSPORT}index.ts`)}`.replace('./..', '..');

  it.each([
    ['an import', (path: string) => `import { sendWire } from '${path}';`],
    ['another name', (path: string) => `import { sendWire as go } from '${path}';`],
    ['a name as text', (path: string) => `import { 'sendWire' as go } from '${path}';`],
    ['the Page door', (path: string) => `import { noteRate, sendWireAsPage } from '${path}';`],
    ['discovery', (path: string) => `import { sendDiscovery } from '${path}';`],
    ['a re-export', (path: string) => `export { sendWire } from '${path}';`],
    ['a re-export under a name', (path: string) => `export { sendWire as x } from '${path}';`],
    ['a namespace', (path: string) => `import * as ads from '${path}';`],
    ['everything', (path: string) => `export * from '${path}';`],
    ['everything under a name', (path: string) => `export * as ads from '${path}';`],
    ['a dynamic import', (path: string) => `const f = async () => (await import('${path}')).x;`],
    [
      'one with a template',
      (path: string) => `const f = () => import('${path}');`.replaceAll("'", '`'),
    ],
    ['require', (path: string) => `const ads = require('${path}');`],
  ])('finds %s, planted in a workflow', (_, plant) => {
    const text = `import { a } from './a.ts';\n${plant(from(WORKFLOW))}\nexport const b = a;\n`;
    expect(problems(WORKFLOW, text)).not.toEqual([]);
  });

  it('finds a door behind another module, and the parts of the transport', () => {
    expect(problems(WORKFLOW, `import { sendWire } from '../advertising/index.ts';`)).toEqual([
      `${WORKFLOW}: sendWire from ../advertising/index.ts`,
    ]);
    for (const part of ['connected', 'managed', 'own', 'page', 'managers', 'discovery', 'fake'])
      for (const file of [WORKFLOW, TADS, TADM]) {
        const path = from(file).replace('index.ts', `${part}.ts`);
        expect(problems(file, `import { x } from '${path}';`), `${part} ${file}`).toEqual([
          `${file}: ${part}.ts of the transport`,
        ]);
      }
  });

  it.each(MANAGED_DOORS)('%s is for advertising/managed/ alone', (door) => {
    const manager = (file: string) => `import { ${door} } from '${from(file)}';`;
    expect(problems(TADM, manager(TADM))).toEqual([]);
    expect(problems(TADS, manager(TADS))).toEqual([`${TADS}: ${door} from ${from(TADS)}`]);
    expect(problems(WORKFLOW, manager(WORKFLOW))).toHaveLength(1);
  });

  it('the doors of a tenant are for all of advertising/', () => {
    const tenant = (file: string) => `import { ${TENANT_DOORS.join(', ')} } from '${from(file)}';`;
    expect(problems(TADS, tenant(TADS))).toEqual([]);
    expect(problems(TADM, tenant(TADM))).toEqual([]);
    expect(problems(WORKFLOW, tenant(WORKFLOW))).toHaveLength(3);
    // A namespace would hide the two of `managed/`.
    expect(problems(TADS, `import * as ads from '${from(TADS)}';`)).toHaveLength(2);
  });

  it('leaves the rest of the contract and other modules alone', () => {
    const text = [
      `import { platformAvailable, type SendAnswer } from '${from(WORKFLOW)}';`,
      `import { adsManagersJob } from '../advertising/transport/managers-job.ts';`,
      `import * as mail from '../mail/transport.ts';`,
      `const name = 'sendWire';`,
    ].join('\n');
    expect(problems(WORKFLOW, text)).toEqual([]);
  });
});
