// The mail clients in the egress-only check (step TINBS04, design part 36 D6): `imapflow` and
// `nodemailer`, with their subpaths, load only in packages/server/src/adapters/mail-socket.ts;
// every form of loading is refused elsewhere (import, re-export, import(), require,
// createRequire, getBuiltinModule), even in a file of the allow list or a browser package.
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
const HOME = 'packages/server/src/adapters/mail-socket.ts';
const ALLOW = 'tools/checks/egress-allow.json';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function run(files: Record<string, string>): { ok: boolean; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'egress-mail-'));
  roots.push(root);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  const r = spawnSync('node', [checkFile, root], { encoding: 'utf8' });
  return { ok: r.status === 0, out: `${r.stdout}${r.stderr}` };
}

const allowList = (...files: string[]) =>
  JSON.stringify(files.map((file) => ({ file, reason: 'test entry' })));

describe('egress-only and the mail clients', () => {
  it('passes the mail clients in mail-socket.ts with its allow entry', () => {
    const r = run({
      [HOME]: `import { ImapFlow } from 'imapflow';\nimport nodemailer from 'nodemailer';\nimport MailComposer from 'nodemailer/lib/mail-composer';\nimport { isIP } from 'node:net';\nexport const all = [ImapFlow, nodemailer, MailComposer, isIP];\n`,
      [ALLOW]: allowList(HOME),
    });
    expect(r.out).toContain('egress-only ok');
    expect(r.ok).toBe(true);
  });

  it('passes type-only imports and test folders', () => {
    const r = run({
      'packages/server/src/inbox/types.ts': `import type { ImapFlowOptions } from 'imapflow';\nexport type O = ImapFlowOptions;\n`,
      'packages/server/test/inbox/fake.ts': `import nodemailer from 'nodemailer';\nexport const n = nodemailer;\n`,
    });
    expect(r.out).toContain('egress-only ok');
    expect(r.ok).toBe(true);
  });

  it.each([
    ['an import', `import { ImapFlow } from 'imapflow';\n`, 'x.ts:1: import of imapflow'],
    [
      'a subpath',
      `import MailComposer from 'nodemailer/lib/mail-composer';\n`,
      'x.ts:1: import of nodemailer/lib/mail-composer',
    ],
    ['a re-export', `export * from 'nodemailer';\n`, 'x.ts:1: import of nodemailer'],
    ['a named re-export', `export { ImapFlow } from 'imapflow';\n`, 'x.ts:1: import of imapflow'],
    [
      'a dynamic import',
      `export const m = await import('imapflow');\n`,
      'x.ts:1: import() of imapflow',
    ],
    [
      'a template dynamic import',
      'export const m = await import(`nodemailer`);\n',
      'x.ts:1: import() of nodemailer',
    ],
    [
      'a require',
      `const n = require('nodemailer');\nexport { n };\n`,
      'x.ts:1: require of nodemailer',
    ],
    [
      'createRequire',
      `import { createRequire } from 'node:module';\nexport const n = createRequire(import.meta.url)('nodemailer');\n`,
      'x.ts:1: import of node:module',
    ],
    [
      'getBuiltinModule',
      `export const net = process.getBuiltinModule('node:net');\n`,
      'x.ts:1: getBuiltinModule(',
    ],
    [
      'the mail seam outside a test folder',
      `import { setMailSocketForTests } from './adapters/mail-socket.ts';\nsetMailSocketForTests(null);\n`,
      'x.ts:2: setMailSocketForTests outside a test folder',
    ],
  ])('fails on %s in server code', (_name, text, expected) => {
    const r = run({ 'packages/server/src/x.ts': text });
    expect(r.out).toContain('egress-only check failed');
    expect(r.out).toContain(expected);
    expect(r.ok).toBe(false);
  });

  it('fails on the mail clients in a file of the allow list other than mail-socket.ts', () => {
    const other = 'packages/server/src/adapters/email-provider.ts';
    const r = run({
      [other]: `import nodemailer from 'nodemailer';\nexport const n = nodemailer;\n`,
      [HOME]: `export const x = 1;\n`,
      [ALLOW]: allowList(other, HOME),
    });
    expect(r.out).toContain(`${other}:1: import of nodemailer outside ${HOME}`);
    expect(r.ok).toBe(false);
  });

  it('fails on the mail clients in a browser package and in client app code', () => {
    const r = run({
      'packages/ui/src/mail.ts': `import { ImapFlow } from 'imapflow';\nexport const I = ImapFlow;\n`,
      'apps/client/src/mail.ts': `const n = require('nodemailer/lib/smtp-transport');\nexport { n };\n`,
    });
    expect(r.out).toContain(`packages/ui/src/mail.ts:1: import of imapflow outside ${HOME}`);
    expect(r.out).toContain(
      `apps/client/src/mail.ts:1: require of nodemailer/lib/smtp-transport outside ${HOME}`,
    );
    expect(r.ok).toBe(false);
  });

  it('fails on a createRequire loader outside server code and in a file of the allow list', () => {
    const allowedFile = 'packages/server/src/adapters/email-provider.ts';
    const loader = `import { createRequire } from 'node:module';\nconst load = createRequire(import.meta.url);\nexport const n = load('nodemailer');\nexport const i = createRequire(import.meta.url)("imapflow/lib/x");\n`;
    const r = run({
      'packages/ui/src/mail.ts': loader,
      'packages/server/scripts/mail.ts': loader,
      [allowedFile]: loader,
      [HOME]: `export const x = 1;\n`,
      [ALLOW]: allowList(allowedFile, HOME),
    });
    for (const file of [
      'packages/ui/src/mail.ts',
      'packages/server/scripts/mail.ts',
      allowedFile,
    ]) {
      expect(r.out).toContain(`${file}:3: load of nodemailer outside ${HOME}`);
      expect(r.out).toContain(`${file}:4: load of imapflow/lib/x outside ${HOME}`);
    }
    expect(r.ok).toBe(false);
  });

  it('fails on the mail clients in a test-named file inside source', () => {
    const r = run({
      'packages/server/src/test/mail.ts': `import nodemailer from 'nodemailer';\nexport const n = nodemailer;\n`,
    });
    expect(r.out).toContain('packages/server/src/test/mail.ts:1: import of nodemailer');
    expect(r.ok).toBe(false);
  });
});
