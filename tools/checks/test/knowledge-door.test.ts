// The knowledge-door check: facts are read by `readKnowledge` only. What passes (comments, tests,
// other tables, types, the listed files), the ways round that no fixture shows, and each fixture
// failing for its one reason.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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
