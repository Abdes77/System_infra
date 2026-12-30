// The name of the scratch template names what gives erp_ops its rights too (T12HS02a): an edit of
// ops-reach.ts, or of what it imports, must not leave a template with the old rights in use. So does
// the gate that decides its state (T12HS02b), and which databases a run flips by itself.
import { appendFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { dbTargets, localDbEnv } from '../../src/env.ts';
import { flipsByItself } from '../../src/migrate.ts';
import { reachGate } from '../../src/ops-reach.ts';
import { scratchTemplateName, scratchTemplateNameOf } from '../../src/testing.ts';

const PACKAGE = fileURLToPath(new URL('../..', import.meta.url));
let copy = '';
beforeAll(() => {
  copy = mkdtempSync(join(tmpdir(), 'erp-t12h-template-'));
  for (const folder of ['migrations', 'src']) {
    cpSync(join(PACKAGE, folder), join(copy, folder), { recursive: true });
  }
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => rmSync(copy, { recursive: true, force: true }));

it('an edit of ops-reach.ts, of a file it imports or of the runner names another template', () => {
  let name = scratchTemplateNameOf(copy);
  expect(name).toBe(scratchTemplateName());
  // `contract.ts` is imported by `role-check.ts` alone.
  for (const file of ['ops-reach.ts', 'role-check.ts', 'contract.ts', 'migrate.ts']) {
    appendFileSync(join(copy, 'src', file), '\n// edited\n');
    const edited = scratchTemplateNameOf(copy);
    expect(edited, file).toMatch(/^erp_tpl_[0-9a-f]{16}$/);
    expect(edited, file).not.toBe(name);
    name = edited;
  }
  // A file that gives no right leaves the template in use.
  appendFileSync(join(copy, 'src', 'touch.ts'), '\n// edited\n');
  expect(scratchTemplateNameOf(copy)).toBe(name);
});

it('another gate names another template, and only the word open opens it', () => {
  vi.stubEnv('OPS_REACH_GATE', undefined);
  const closed = scratchTemplateName();
  expect(reachGate()).toBe('closed');
  for (const value of ['closed', '', '1', 'true', 'OPEN']) {
    vi.stubEnv('OPS_REACH_GATE', value);
    expect([reachGate(), scratchTemplateName()], value).toEqual(['closed', closed]);
  }
  vi.stubEnv('OPS_REACH_GATE', 'open');
  expect(reachGate()).toBe('open');
  expect(scratchTemplateName()).not.toBe(closed);
  expect(scratchTemplateNameOf(PACKAGE)).toBe(scratchTemplateName());
});

it('a run flips by itself only at a loopback address, one of the eleven targets or a scratch database', () => {
  const flips = (target: string, url: string, gate: 'open' | 'closed' = 'open') =>
    flipsByItself({ gate, target, url });
  const at = (host: string, name: string) => `postgres://erp_migrator:x@${host}/${name}`;
  expect(dbTargets).toHaveLength(11);
  for (const target of dbTargets) {
    const url = localDbEnv(target).MIGRATOR_TENANT_DATABASE_URL ?? '';
    expect(flips(target, url), target).toBe(true);
    expect(flips(target, url, 'closed'), target).toBe(false);
    // The name of a target opens no database elsewhere, nor does an address without one.
    expect(flips(target, at('db.example.test:5432', 'erp_dev')), target).toBe(false);
    expect(flips('env', url), target).toBe(false);
  }
  const scratch = 'erp_t12h_flip_1766600000_0a1b2c3d';
  const building = 'erp_tpl_0123456789abcdef_new_4711';
  for (const name of [scratch, building]) {
    for (const host of ['localhost:5432', '127.0.0.1:6000', '[::1]', 'LOCALHOST']) {
      expect(flips('env', at(host, name)), `${host} ${name}`).toBe(true);
    }
    for (const host of [
      'db.example.test',
      '10.0.0.1',
      'localhost.example.test',
      '127.0.0.1.nip.test',
    ]) {
      expect(flips('env', at(host, name)), `${host} ${name}`).toBe(false);
    }
    expect(flips('env', at('localhost', name), 'closed')).toBe(false);
    expect(flips('env', `${at('localhost', name)}?host=db.example.test`)).toBe(false);
  }
  for (const name of [
    'erp',
    'erp_production',
    'erp_t12h_flip_1766600000',
    `x${scratch}`,
    `${scratch}x`,
  ]) {
    expect(flips('env', at('localhost', name)), name).toBe(false);
  }
});
