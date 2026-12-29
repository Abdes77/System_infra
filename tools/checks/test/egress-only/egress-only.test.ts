// Tests of the egress-only check (docs/design/part-08.md section 4.1, "Check"): what passes and
// what fails beyond the one-rule fixtures of `pnpm check:selftest`. Every case builds a temporary
// root, runs `node tools/checks/egress-only.mjs <root>` and reads its report.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../../packages/db/src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const repo = join(import.meta.dirname, '..', '..', '..', '..');
const checkFile = join(repo, 'tools', 'checks', 'egress-only.mjs');
// Built from pieces so a reader of this file never takes it for a call.
const F = 'fe' + 'tch';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function run(files: Record<string, string>): { ok: boolean; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'egress-only-'));
  roots.push(root);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  const r = spawnSync('node', [checkFile, root], { encoding: 'utf8' });
  return { ok: r.status === 0, out: `${r.stdout}${r.stderr}` };
}

const SRC = 'packages/server/src/x.ts';

describe('egress-only passes', () => {
  it.each([
    [
      'a method definition in an object',
      `export const app = {\n  ${F}(request: Request) {\n    return new Response(request.url);\n  },\n};\n`,
    ],
    [
      'a method in an interface',
      `export interface App {\n  ${F}(request: Request): Promise<Response>;\n}\n`,
    ],
    [
      'an async method of a class',
      `export class A {\n  async ${F}(r: Request) {\n    return r;\n  }\n}\n`,
    ],
    ['a function declaration', `export function ${F}(r: Request) {\n  return r;\n}\n`],
    [
      'a call on another object',
      `export const go = (app: { ${F}(r: Request): unknown }, r: Request) => app.${F}(r);\n`,
    ],
    ['a call in a line comment', `// we never ${F}('https://x.test') here\nexport const a = 1;\n`],
    [
      'a call in a block comment',
      `/**\n * Not ${F}('https://x.test'); new WebSocket(u); import('node:http')\n */\nexport const a = 1;\n`,
    ],
    ['a call inside a string', `export const msg = "${F}('https://x.test') failed";\n`],
    [
      'an import type of node:http',
      `import type { Server } from 'node:http';\nexport type S = Server;\n`,
    ],
    [
      'an import of type-only names',
      `import { type IncomingMessage, type Server } from 'node:http';\nexport type S = [Server, IncomingMessage];\n`,
    ],
    [
      'an unrelated node module',
      `import { isIP as _ } from 'node:url';\nimport { join } from 'node:path';\nexport const j = join;\n`,
    ],
    [
      'a module whose name starts like a banned one',
      `import kyber from 'kyber';\nimport gotcha from 'gotcha';\nexport const k = [kyber, gotcha];\n`,
    ],
  ])('%s', (_name, text) => {
    const r = run({ [SRC]: text });
    expect(r.out).toContain('egress-only ok');
    expect(r.ok).toBe(true);
  });

  it('leaves browser packages, browser app code, test folders and the gate itself alone', () => {
    const call = `export const go = () => ${F}('/api/rpc/x');\n`;
    const r = run({
      'packages/runtime/src/a.ts': call,
      'packages/blocks/src/a.tsx': call,
      'packages/ui/src/a.ts': call,
      'apps/client/src/a.ts': call,
      'packages/server/test/a.test.ts': call,
      'packages/server/test/deep/helper.ts': `import { setEgressForTests } from '../../src/adapters/egress.ts';\nsetEgressForTests({});\n`,
      'packages/egress/src/request.ts': `import https from 'node:https';\nexport const r = https;\n`,
      'packages/server/test/a.ts': `import { createTestEgress } from '@erp/egress/testing';\nexport const e = createTestEgress;\n`,
      'apps/client/e2e/a.spec.ts': `import { startTestServer } from '@erp/egress/testing';\nexport const s = startTestServer;\n`,
    });
    expect(r.out).toContain('egress-only ok');
  });

  it('leaves a file of the allow list alone, and reports how many files it read', () => {
    const r = run({
      'packages/server/src/adapters/email.ts': `export const send = () => ${F}('https://api.resend.com');\n`,
      'packages/server/src/b.ts': 'export const b = 1;\n',
      'tools/checks/egress-allow.json': JSON.stringify([
        { file: 'packages/server/src/adapters/email.ts', reason: 'Resend' },
      ]),
    });
    expect(r.ok).toBe(true);
    expect(r.out).toMatch(/egress-only ok: 2 files read, 1 server files checked/);
  });

  it('reads the seam only where it is defined', () => {
    const r = run({
      'packages/server/src/adapters/egress.ts':
        'export function setEgressForTests(_e: unknown): void {}\n',
    });
    expect(r.ok).toBe(true);
  });
});

// Second look (T08AS13): a folder or a file named like a test inside the source of a package or
// an app is source. Production code beside it can import it, so it would carry the test factory,
// the seam or a socket into production under a name the check used to skip.
describe('egress-only reads test-named files inside source as source', () => {
  const testing = `import { createTestEgress } from '@erp/egress/testing';\nexport const e = createTestEgress;\n`;
  it.each([
    [
      'the test factory in src/test/',
      'packages/server/src/test/helper.ts',
      testing,
      'helper.ts:1: import of @erp/egress/testing outside a test folder',
    ],
    [
      'the test factory in a nested __tests__ folder of src',
      'packages/server/src/connectors/__tests__/gate.ts',
      testing,
      'gate.ts:1: import of @erp/egress/testing outside a test folder',
    ],
    [
      'the test factory in src/a.test.ts',
      'packages/server/src/a.test.ts',
      testing,
      'a.test.ts:1: import of @erp/egress/testing outside a test folder',
    ],
    [
      'the test factory in a browser package, in src/e2e/',
      'packages/runtime/src/e2e/gate.ts',
      testing,
      'gate.ts:1: import of @erp/egress/testing outside a test folder',
    ],
    [
      'the test factory at the root of a package',
      'packages/server/setup.test.ts',
      testing,
      'setup.test.ts:1: import of @erp/egress/testing outside a test folder',
    ],
    [
      'the seam in src/test/',
      'packages/server/src/test/helper.ts',
      `import { setEgressForTests } from '../adapters/egress.ts';\nsetEgressForTests({});\n`,
      'helper.ts:1: setEgressForTests outside a test folder',
    ],
    [
      'a call in src/a.test.ts',
      'packages/server/src/a.test.ts',
      `export const go = () => ${F}('https://x.test');\n`,
      `a.test.ts:1: call of the global ${F}(`,
    ],
    [
      'a socket module in a test folder of an app server',
      'apps/client/server/test/raw.ts',
      `import https from 'node:https';\nexport const h = https;\n`,
      'raw.ts:1: import of node:https',
    ],
    [
      'a socket module in a spec file of the worker',
      'apps/worker/jobs/send.spec.ts',
      `import net from 'node:net';\nexport const n = net;\n`,
      'send.spec.ts:1: import of node:net',
    ],
  ])('%s', (_name, file, text, message) => {
    const r = run({ [file]: text });
    expect(r.ok).toBe(false);
    expect(r.out).toContain(message);
  });

  it('still leaves the test folder of a package or an app alone, at any depth', () => {
    const r = run({
      'packages/server/test/deep/down/gate.ts': testing,
      'packages/server/tests/gate.ts': testing,
      'apps/worker/test/gate.test.ts': `${testing}import net from 'node:net';\nexport const n = net;\n`,
      'apps/client/e2e/fixtures/gate.ts': testing,
    });
    expect(r.out).toContain('egress-only ok');
    expect(r.ok).toBe(true);
  });
});

describe('egress-only fails', () => {
  it.each([
    [
      'a call in a template expression',
      `export const u = \`\${await ${F}('https://x.test')}\`;\n`,
      `call of the global ${F}(`,
    ],
    [
      'an optional call',
      `export const r = ${F}?.('https://x.test');\n`,
      `call of the global ${F}(`,
    ],
    [
      'a call with type arguments',
      `export const r = ${F}<Response>('https://x.test');\n`,
      `call of the global ${F}(`,
    ],
    [
      'a call at the start of a line',
      `export async function a() {\n  ${F}('https://x.test').then(() => 1);\n}\n`,
      `x.ts:2: call of the global ${F}(`,
    ],
    [
      'a call continuing a line inside a ternary',
      `export const r = cond\n  ? ready &&\n    ${F}(u)\n  : null;\n`,
      `x.ts:3: call of the global ${F}(`,
    ],
    [
      'an arrow body on its own line inside a ternary',
      `export const s = (k: string) =>\n  k === 'a'\n    ? () =>\n        ${F}(k)\n    : undefined;\n`,
      `x.ts:4: call of the global ${F}(`,
    ],
    [
      'a call after a regex holding slashes',
      `export const r = /https?:\\/\\//; ${F}('https://x.test');\n`,
      `call of the global ${F}(`,
    ],
    ['global.fetch', `export const f = global.${F};\n`, `use of global.${F}`],
    ['self.fetch', `export const f = self.${F}('https://x.test');\n`, `use of self.${F}`],
    ['globalThis["fetch"]', `export const f = globalThis['${F}'];\n`, `use of globalThis['${F}']`],
    [
      'new EventSource(',
      `export const s = new EventSource('https://x.test');\n`,
      'new EventSource(',
    ],
    [
      'new globalThis.WebSocket(',
      `export const s = new globalThis.WebSocket('wss://x.test');\n`,
      'new WebSocket(',
    ],
    [
      'require of node:http',
      `const http = require('node:http');\nexport { http };\n`,
      'require of node:http',
    ],
    [
      'a side-effect import of undici',
      `import 'undici';\nexport const a = 1;\n`,
      'import of undici',
    ],
    ['a re-export from axios', `export { default as ax } from 'axios';\n`, 'import of axios'],
    [
      'a subpath of a banned package',
      `import { request } from 'undici/lib/api';\nexport { request };\n`,
      'import of undici/lib/api',
    ],
    [
      'a default import named type',
      `import type from 'node:https';\nexport { type };\n`,
      'import of node:https',
    ],
    [
      'a value beside a type-only name',
      `import https, { type Agent } from 'node:https';\nexport const a: Agent | null = null;\nexport { https };\n`,
      'import of node:https',
    ],
    [
      'a multi-line import of node:net',
      `import {\n  connect,\n  Socket,\n} from 'node:net';\nexport { connect, Socket };\n`,
      'x.ts:1: import of node:net',
    ],
    ['node:tls', `import tls from 'node:tls';\nexport { tls };\n`, 'import of node:tls'],
    [
      'got, node-fetch, superagent, cross-fetch',
      `import got from 'got';\nimport nf from 'node-fetch';\nimport sa from 'superagent';\nimport cf from 'cross-fetch';\nexport { got, nf, sa, cf };\n`,
      'import of cross-fetch',
    ],
    [
      '@erp/egress/src',
      `import { createEgress } from '@erp/egress/src/request.ts';\nexport { createEgress };\n`,
      'relative import into packages/egress/src/',
    ],
  ])('%s', (_name, text, expected) => {
    const r = run({ [SRC]: text });
    expect(r.ok).toBe(false);
    expect(r.out).toContain('egress-only check failed');
    expect(r.out).toContain(expected);
  });

  it('fails on @erp/egress/testing in a browser package or a type import, not only in server code', () => {
    const r = run({
      'packages/blocks/src/a.ts': `import type { TestServer } from '@erp/egress/testing';\nexport type T = TestServer;\n`,
      'apps/admin/src/b.ts': `const t = await import('@erp/egress/testing');\nexport { t };\n`,
    });
    expect(r.ok).toBe(false);
    expect(r.out).toContain('packages/blocks/src/a.ts:1: import of @erp/egress/testing');
    expect(r.out).toContain('apps/admin/src/b.ts:1: import of @erp/egress/testing');
  });

  it('fails on an allow list that is not a list of entries', () => {
    expect(run({ 'tools/checks/egress-allow.json': '{ "file": "x" }' }).out).toContain(
      'must be a list',
    );
    expect(run({ 'tools/checks/egress-allow.json': '[' }).out).toContain('not valid JSON');
    expect(run({ 'tools/checks/egress-allow.json': '[{ "reason": "r" }]' }).out).toContain(
      'names no file',
    );
  });

  it('checks apps/worker as a whole, and apps/*/api', () => {
    const call = `export const go = () => ${F}('https://x.test');\n`;
    const r = run({ 'apps/worker/jobs/a.ts': call, 'apps/client/api/b.ts': call });
    expect(r.out).toContain('apps/worker/jobs/a.ts:1');
    expect(r.out).toContain('apps/client/api/b.ts:1');
  });
});
