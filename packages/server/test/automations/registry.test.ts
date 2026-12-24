// The registry of automations, the hashes of versions, and the list of definitions, which must run
// nothing when it is imported (TSI1S05).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AutomationDef, defineAutomation } from '@erp/automations';
import { afterEach, describe, expect, it } from 'vitest';
import { tokens } from '../../../ads-signals/test/source-tokens.ts';
import {
  type AutomationServer,
  automationByKey,
  baseSha256,
  contentSha256,
  registerAutomation,
  registeredAutomations,
  resetAutomationsForTests,
} from '../../src/automations/index.ts';
import * as server from '../../src/index.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

const definition = (key: string): AutomationDef =>
  defineAutomation({
    key,
    format: 1,
    unit: 'case',
    parts: [{ key: 'prompt', purpose: 'What is asked', kind: 'text', maxChars: 100 }],
    base: { prompt: 'Ask' },
    acts: [],
    limits: [],
    figures: [
      { key: 'kept', type: 'share', better: 'more', after: 24, names: 'winner', early: true },
    ],
  });
const code: AutomationServer = { results: async () => [] };

describe('the registry', () => {
  afterEach(resetAutomationsForTests);

  it('takes the same definition again, and throws for another one with its key', () => {
    const def = definition('t.one');
    registerAutomation(def, code);
    registerAutomation(def, code);
    expect(registeredAutomations()).toEqual([{ def, server: code }]);
    expect(automationByKey('t.one')).toEqual({ def, server: code });
    expect(() => registerAutomation(definition('t.one'), code)).toThrow('"t.one"');
    expect(automationByKey('t.one')?.def).toBe(def);
  });

  it('knows only what was registered', () => {
    registerAutomation(definition('t.one'), code);
    registerAutomation(definition('t.two'), code);
    expect(registeredAutomations().map((a) => a.def.key)).toEqual(['t.one', 't.two']);
    expect(automationByKey('t.three')).toBeUndefined();
    resetAutomationsForTests();
    expect(registeredAutomations()).toEqual([]);
  });
});

describe('the hashes', () => {
  it('are those of the parts, whatever their order', () => {
    // sha256 of {"a":1,"b":["x"]}
    const known = 'fd5e92badbe24726f55b88132dd5fa1ceec0efd960b3bcd44f527b4bcc84af34';
    expect(contentSha256({ b: ['x'], a: 1 })).toBe(known);
    expect(contentSha256({ a: 2, b: ['x'] })).not.toBe(known);
  });

  it('of a base tell the same content under two formats apart', () => {
    const content = { prompt: 'Ask' };
    expect(baseSha256({ format: 1, content })).not.toBe(baseSha256({ format: 2, content }));
    expect(baseSha256({ format: 1, content })).toMatch(/^[0-9a-f]{64}$/);
  });
});

/** What a file imports when it runs: everything but `import type` and `export type`. */
function importsOf(file: string): string[] {
  const all = tokens(readFileSync(file, 'utf8'));
  const found: string[] = [];
  let onlyTypes = false;
  for (const [at, { kind, value }] of all.entries()) {
    if (kind !== 'word') continue;
    const next = all[at + 1];
    if (value === 'import' || value === 'export') onlyTypes = next?.value === 'type';
    if ((value === 'import' || value === 'require') && next?.value === '(') {
      found.push(all[at + 2]?.value ?? '?');
    } else if ((value === 'import' || value === 'from') && next?.kind === 'text' && !onlyTypes) {
      found.push(next.value);
    }
  }
  return found;
}

/** Everything `file` loads, itself or through a file it imports, but `@erp/automations` (pure). */
function reaches(file: string, seen = new Set<string>()): string[] {
  if (seen.has(file)) return [];
  seen.add(file);
  return importsOf(file).flatMap((name) => {
    if (name === '@erp/automations') return [];
    const target = join(dirname(file), name);
    return name.startsWith('.') && existsSync(target)
      ? reaches(target, seen)
      : [`${relative(root, file)}: ${name}`];
  });
}

describe('definitions.ts', () => {
  const folder = join(root, 'packages/server/src/automations');

  it('loads nothing that runs, directly or through a file it imports', () => {
    expect(reaches(join(folder, 'definitions.ts'))).toEqual([]);
  });

  it('would be found out: the walk sees what hash.ts loads, itself and through another file', () => {
    expect(reaches(join(folder, 'hash.ts')).sort()).toEqual([
      'packages/server/src/automations/hash.ts: @erp/workflow',
      'packages/server/src/hash.ts: node:crypto',
    ]);
  });

  it('is what the admin app reads: every key once, every definition sound', () => {
    const { AUTOMATION_DEFINITIONS } = server;
    expect(server.contentSha256).toBe(contentSha256);
    expect(new Set(AUTOMATION_DEFINITIONS.map((d) => d.key)).size).toBe(
      AUTOMATION_DEFINITIONS.length,
    );
    for (const def of AUTOMATION_DEFINITIONS) expect(() => defineAutomation(def)).not.toThrow();
  });
});
