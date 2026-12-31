// The knowledge-door check: facts are read by `readKnowledge` only. What passes (comments, tests,
// other tables, types, the listed files), the ways round that no fixture shows, and each fixture
// failing for its one reason.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const script = join(import.meta.dirname, '..', 'knowledge-door.mjs');
const fixtures = join(import.meta.dirname, '..', 'fixtures', 'knowledge-door');
const HINT = 'read facts with readKnowledge (docs/HOWTO.md, "Read the knowledge base")';
const SRC = 'packages/server/src';
const ALLOW = 'tools/checks/knowledge-door-allow.json';
let root: string;

const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
const allow = (outside: unknown[], inside: unknown[] = []) =>
  put(ALLOW, JSON.stringify({ outside, inside }, null, 2));

const run = (at = root) => spawnSync('node', [script, at], { encoding: 'utf8' });
const errorLines = (stderr: string) =>
  stderr
    .split('\n')
    .filter((l) => l.startsWith('  '))
    .map((l) => l.trim());
/** `file:line` of each failure. */
const places = (stderr: string) =>
  errorLines(stderr)
    .map((l) => l.split(':').slice(0, 2).join(':'))
    .sort();

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'knowledge-door-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('knowledge-door check', () => {
  it('passes comments, tests, the playbook table, types and the way through the door', () => {
    put(
      `${SRC}/inbox/a.ts`,
      "// select * from tenant.knowledge_items; import { coreFacts } from '../knowledge/index.ts'\n" +
        '/* searchReader, assistantReader, listItems */\n' +
        "export const q = 'select 1 from tenant.knowledge_playbook_overrides';\n" +
        "export const lock = 'x:knowledge_items';\n" +
        "import type { KnowledgeFact } from '../knowledge/index.ts';\n" +
        "import type * as k from '../knowledge/index.ts';\n" +
        "import { readKnowledge, advertisingReader, type KnowledgeAsk } from '../knowledge/index.ts';\n" +
        "export type I = typeof import('../knowledge/items.ts');\n" +
        'export const re = /["\'`]/g;\n',
    );
    const direct =
      "import { coreFacts } from '../src/knowledge/index.ts';\n" +
      "export const q = 'select 1 from tenant.knowledge_items';\n";
    put('packages/server/test/a.ts', direct);
    put('apps/web/e2e/a.ts', direct);
    put('packages/db/src/schema.ts', "export const t = 'tenant.knowledge_items';\n");
    put(
      `${SRC}/knowledge/index.ts`,
      "export { coreFacts } from './retrieve.ts';\n" +
        "export { assistantReader } from './readers.ts';\n",
    );
    put(
      `${SRC}/knowledge/readers.ts`,
      'export const assistantReader = defineKnowledgeReader({});\n' +
        'export const searchReader = defineKnowledgeReader({});\n',
    );
    const r = run();
    expect(r.stderr).toBe('');
    expect(r.stdout).toMatch(/^knowledge-door ok: \d+ files/);
    expect(r.status).toBe(0);
  });

  it('passes what a listed file of each side uses', () => {
    put(
      `${SRC}/procedures/knowledge.ts`,
      "import { listItems } from '../knowledge/items.ts';\n" +
        "import { searchReader } from '../knowledge/readers.ts';\n" +
        'export const list = () => [listItems, searchReader];\n',
    );
    put(`${SRC}/knowledge/read.ts`, "export const q = 'from tenant.knowledge_items';\n");
    allow(
      [
        {
          file: `${SRC}/procedures/knowledge.ts`,
          names: ['listItems', 'searchReader'],
          reason: 'r',
        },
      ],
      [{ file: `${SRC}/knowledge/read.ts`, reason: 'r' }],
    );
    const r = run();
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });

  it('fails the ways round: other paths, other forms and other files', () => {
    const files: Record<string, string> = {
      // The package's index handing on, by star or by name.
      [`${SRC}/index.ts`]: "export * from './knowledge/index.ts';\n",
      [`${SRC}/domain.ts`]: "export { listSources as all } from './knowledge/sources.ts';\n",
      'apps/admin/server/a.ts':
        "import { readItem } from '../../../packages/server/src/knowledge/items.ts';\n",
      'apps/web/server/b.ts':
        "import { readImages } from '@erp/server/src/knowledge/profile.ts';\n",
      'apps/web/api/c.cjs': "const k = require('../../../packages/server/src/knowledge');\n",
      [`${SRC}/inbox/d.ts`]: "export * as k from '../knowledge/index.ts';\n",
      [`${SRC}/inbox/e.ts`]: 'export const q = `update tenant.knowledge_profile set x`;\n',
      [`${SRC}/inbox/f.ts`]: 'export const q = "from \\"tenant\\".\\"knowledge_images\\"";\n',
      [`${SRC}/inbox/g.ts`]:
        "import * as db from '@erp/db';\nexport const t = db.knowledgeItems;\n",
      [`${SRC}/inbox/h.ts`]: "const { knowledgeProfile } = await import('@erp/db');\n",
      // A folder named like a test inside the source is source.
      [`${SRC}/inbox/test/i.ts`]: "import { readSource } from '../../knowledge/sources.ts';\n",
      // After a regular expression with a quote, the file is still read.
      [`${SRC}/inbox/j.ts`]:
        "export const re = /'/g;\nexport const q = 'from tenant.knowledge_sources';\n",
      [`${SRC}/knowledge/k.ts`]: "import { knowledgeItems } from '@erp/db';\n",
    };
    for (const [rel, text] of Object.entries(files)) put(rel, text);
    const r = run();
    expect(r.status).toBe(1);
    const second = [`${SRC}/inbox/g.ts`, `${SRC}/inbox/j.ts`];
    expect(places(r.stderr)).toEqual(
      Object.keys(files)
        .map((rel) => `${rel}:${second.includes(rel) ? 2 : 1}`)
        .sort(),
    );
    for (const line of errorLines(r.stderr)) expect(line.endsWith(HINT), line).toBe(true);
  });

  it('fails what index.ts may not export and a listed file may not hand on', () => {
    put(
      `${SRC}/knowledge/index.ts`,
      "export { defineKnowledgeReader, assertKnowledgeReader } from './readers.ts';\n" +
        "export { readHooks } from './read.ts';\n" +
        "export { listItems as every } from './items.ts';\n" +
        "export { searchReader } from './readers.ts';\n",
    );
    put(
      `${SRC}/procedures/knowledge.ts`,
      "import { listItems } from '../knowledge/items.ts';\nexport { listItems };\n",
    );
    allow([{ file: `${SRC}/procedures/knowledge.ts`, names: ['listItems'], reason: 'r' }]);
    const r = run();
    expect(r.status).toBe(1);
    expect(places(r.stderr)).toEqual(
      [1, 1, 2, 3, 4]
        .map((n) => `${SRC}/knowledge/index.ts:${n}`)
        .concat(`${SRC}/procedures/knowledge.ts:2`),
    );
  });

  it('fails a guarded name that is hidden behind another one', () => {
    const lines: Record<string, [string, number[]]> = {
      // The list of all readers holds the two insiders without naming them.
      [`${SRC}/inbox/a.ts`]: [
        "import { KNOWLEDGE_READERS } from '../knowledge/readers.ts';\n" +
          "export const r = KNOWLEDGE_READERS.find((x) => x.key === 'search');\n",
        [1],
      ],
      [`${SRC}/inbox/b.ts`]: ["import { readHooks } from '../knowledge/read.ts';\n", [1]],
      // Files of the folder that do not say "knowledge" themselves.
      [`${SRC}/knowledge/c.ts`]: ["export { listItems as every } from './items.ts';\n", [1]],
      [`${SRC}/knowledge/d.ts`]: [
        "import { listItems as li } from './items.ts';\n" +
          'export { li };\nexport const all = li;\nexport default li;\n',
        [2, 3, 4],
      ],
      [`${SRC}/knowledge/e.ts`]: ["export * as store from './items.ts';\n", [1]],
      [`${SRC}/knowledge/f.ts`]: ["import * as store from './items.ts';\nexport { store };\n", [2]],
      [`${SRC}/knowledge/g.ts`]: [
        "import { defineKnowledgeReader as d } from './readers.ts';\nd({});\n",
        [2],
      ],
      // Through a constant, a cast or brackets.
      [`${SRC}/knowledge/h.ts`]: [
        "import { listItems } from './items.ts';\nconst some = (listItems as unknown)!;\n" +
          'const all = some;\nexport { all };\nexport const every = listItems as unknown;\n' +
          'export default (listItems satisfies unknown);\n',
        [4, 5, 6],
      ],
      // The list of all readers, also in a file of the folder.
      [`${SRC}/knowledge/i.ts`]: [
        "import { KNOWLEDGE_READERS as l } from './readers.ts';\n" +
          'export const r = l.find((x) => !x.toModel);\n',
        [1],
      ],
      [`${SRC}/knowledge/index.ts`]: [
        "import { readHooks as h } from './read.ts';\nexport { h };\n" +
          "export { assistantReader as helper } from './readers.ts';\n" +
          "export { KNOWLEDGE_READERS } from './readers.ts';\n",
        [2, 3, 4],
      ],
      [`${SRC}/procedures/knowledge.ts`]: [
        "import { listItems as li } from '../knowledge/items.ts';\n" +
          "import { searchReader as s } from '../knowledge/readers.ts';\n" +
          'export { li };\nexport const reader = s;\n',
        [3, 4],
      ],
    };
    for (const [rel, [text]] of Object.entries(lines)) put(rel, text);
    const names = ['listItems', 'searchReader'];
    allow([{ file: `${SRC}/procedures/knowledge.ts`, names, reason: 'r' }]);
    const r = run();
    expect(r.status).toBe(1);
    expect(places(r.stderr)).toEqual(
      Object.entries(lines)
        .flatMap(([rel, [, at]]) => at.map((n) => `${rel}:${n}`))
        .sort(),
    );
  });

  it('fails a way in by a name that package.json gives to a file of the folder (F-4542)', () => {
    put(
      'packages/server/package.json',
      JSON.stringify({
        name: '@erp/server',
        exports: {
          '.': './src/index.ts',
          './facts': './src/knowledge/items.ts',
          './k/*': { import: './src/knowledge/*.ts' },
          './dir/': './src/knowledge/',
          './testing': './src/testing.ts',
        },
        imports: { '#facts': './src/knowledge/items.ts', '#far': '@erp/server/facts' },
      }),
    );
    // None of these files says "knowledge".
    const files: Record<string, string> = {
      'apps/worker/src/a.ts': "import { listItems } from '@erp/server/facts';\n",
      'apps/worker/src/b.ts': "import * as store from '@erp/server/facts';\n",
      'packages/server-admin/src/c.ts': "export { readImages } from '@erp/server/k/profile';\n",
      'packages/server-admin/src/d.ts': "const k = await import('@erp/server/dir/items.ts');\n",
      [`${SRC}/inbox/e.ts`]: "import { listItems as all } from '#facts';\n",
      [`${SRC}/inbox/f.ts`]: "import { readProfile } from '#far';\n",
    };
    for (const [rel, text] of Object.entries(files)) put(rel, text);
    // A name that leads elsewhere passes, and `#facts` is a name inside its own package only.
    put(
      'apps/worker/src/ok.ts',
      "import { seedTenant } from '@erp/server/testing';\nimport { listItems } from '@erp/server';\n" +
        "import { readItem } from '#facts';\n",
    );
    const r = run();
    expect(r.status).toBe(1);
    expect(places(r.stderr)).toEqual(
      Object.keys(files)
        .map((rel) => `${rel}:1`)
        .sort(),
    );
    expect(r.stderr).toContain('apps/worker/src/a.ts:1: names listItems of the knowledge folder');
    expect(r.stderr).toContain("import() of the knowledge folder ('@erp/server/dir/items.ts')");
  });

  it('fails a file that holds or hands on @erp/db whole and so its knowledge tables', () => {
    const files: Record<string, string> = {
      [`${SRC}/a.ts`]: "export * from '@erp/db';\n",
      [`${SRC}/b.ts`]: "export * as db from '@erp/db';\n",
      [`${SRC}/c.ts`]: "import * as db from '@erp/db'; const { knowledgeItems } = db;\n",
      [`${SRC}/d.ts`]: "const db = await import('@erp/db'); db['knowledgeItems'];\n",
      [`${SRC}/e.ts`]: "import * as db from '@erp/db'; db[`knowledgeImages`];\n",
      [`${SRC}/knowledge/e.ts`]: "import * as db from '@erp/db'; db.knowledgeItems;\n",
    };
    for (const [rel, text] of Object.entries(files)) put(rel, text);
    // Without a knowledge table in it, the whole module may be held.
    put(
      `${SRC}/ok.ts`,
      "import * as db from '@erp/db'; // knowledge\nexport const n = db.newId;\n",
    );
    const r = run();
    expect(r.status).toBe(1);
    expect(places(r.stderr)).toEqual(Object.keys(files).map((rel) => `${rel}:1`));
  });

  it('names the line of the file for SQL with line breaks of either form', () => {
    put(
      `${SRC}/a.ts`,
      "export const a = 'select 1\\n\\n from tenant.knowledge_items';\n" +
        'export const b = `select 1\n  from tenant.knowledge_items`;\n',
    );
    const r = run();
    expect(places(r.stderr)).toEqual([`${SRC}/a.ts:1`, `${SRC}/a.ts:3`]);
  });

  it('keeps searchReader to its one file, whatever the list says', () => {
    put(`${SRC}/inbox/a.ts`, "import { searchReader } from '../knowledge/readers.ts';\n");
    allow([{ file: `${SRC}/inbox/a.ts`, names: ['searchReader'], reason: 'r' }]);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`${SRC}/inbox/a.ts:1: uses searchReader`);
  });

  it('fails an exception without a reason, for a file that is gone, or no longer used', () => {
    put(`${SRC}/a.ts`, "import { listItems } from './knowledge/items.ts';\n");
    put(`${SRC}/knowledge/quiet.ts`, 'export {};\n');
    allow(
      [
        { file: `${SRC}/a.ts`, names: ['listItems'], reason: ' ' },
        { file: `${SRC}/gone.ts`, names: ['listItems'], reason: 'r' },
      ],
      [{ file: `${SRC}/knowledge/quiet.ts`, reason: 'r' }],
    );
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`the outside entry of ${SRC}/a.ts has no reason`);
    expect(r.stderr).toContain(`the outside entry of ${SRC}/gone.ts: file does not exist`);
    expect(r.stderr).toContain(`${SRC}/knowledge/quiet.ts no longer holds SQL of the tables`);
    expect(errorLines(r.stderr)).toHaveLength(3);
  });

  it('fails each fixture for its one reason', () => {
    const cases = readdirSync(fixtures, { withFileTypes: true }).filter((e) => e.isDirectory());
    expect(cases.length).toBeGreaterThanOrEqual(12);
    for (const c of cases) {
      const r = run(join(fixtures, c.name));
      expect(r.status, c.name).toBe(1);
      const expected = readFileSync(join(fixtures, c.name, 'expect.txt'), 'utf8').trim();
      expect(errorLines(r.stderr), c.name).toEqual([expected]);
    }
  });
});
