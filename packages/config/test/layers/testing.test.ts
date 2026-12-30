// `composeStack` of `@erp/config/testing` (Q48.804), on the samples and the bases of the repository.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IndustryPack } from '@erp/industry-packs';
import { samplePack } from '@erp/industry-packs/testing';
import { describe, expect, it } from 'vitest';
import type { ConfigDoc, ConfigStack, RawLayer } from '../../src/contract.ts';
import { stackIssues } from '../../src/format/index.ts';
import { baseFolder, composeStack, moduleKeysIn, StackError } from '../../src/server/testing.ts';
import { sampleRefs } from './support.ts';

const SAMPLES = fileURLToPath(new URL('../../fixtures/modules', import.meta.url));
const opts = { folders: [SAMPLES], refs: sampleRefs };
const layersOf = (stack: ConfigStack) => stack.layers as RawLayer[];
const keysOf = (stack: ConfigStack) => layersOf(stack).map((l) => l.key);
const objectsOf = (stack: ConfigStack, layer: string) => {
  const found = layersOf(stack).find((l) => l.key === layer);
  if (!found) throw new Error(`no layer ${layer}`);
  return (found.doc as ConfigDoc).objects;
};
/** What a call throws: every fault, and the text a person reads. */
function refusalOf(call: () => unknown): StackError {
  try {
    call();
  } catch (error) {
    if (error instanceof StackError) return error;
    throw error;
  }
  throw new Error('nothing was thrown');
}

describe('composeStack', () => {
  it('composeStack: a root that holds a base and modules has the base, never the modules', () => {
    const root = mkdtempSync(join(tmpdir(), 'layers-'));
    try {
      for (const name of ['start', 'modules', 'notes']) mkdirSync(join(root, name));
      writeFileSync(join(root, 'start', 'template.json'), '{}');
      writeFileSync(join(root, 'modules', 'template.json'), '{}');
      expect(baseFolder(root)).toBe(join(root, 'start'));
      expect(baseFolder(root, 'start')).toBe(join(root, 'start'));
      for (const name of ['modules', 'notes', '../start']) {
        expect(refusalOf(() => baseFolder(root, name)).faults[0]?.code).toBe('unknown_base');
      }
      mkdirSync(join(root, 'second'));
      writeFileSync(join(root, 'second', 'template.json'), '{}');
      expect(refusalOf(() => baseFolder(root)).message).toContain('second, start');
    } finally {
      rmSync(root, { recursive: true });
    }
  });

  it('composeStack: a sample without refs is judged by the real lists', () => {
    const { faults } = refusalOf(() => composeStack(['alpha'], null, { folders: [SAMPLES] }));
    expect(faults).toContainEqual({ layer: 'alpha', path: 'file.rank', code: 'rank_changed' });
  });

  it('composeStack: alpha alone, composed and sound', () => {
    const stack = composeStack(['alpha'], null, opts);
    expect(keysOf(stack)).toEqual(['crm', 'alpha']);
    expect(stackIssues(stack)).toEqual([]);
    expect(stack.doc).toEqual({ schemaVersion: 2, objects: [] });
    const page = objectsOf(stack, 'alpha').find((o) => o.kind === 'page');
    expect(page?.body).toMatchObject({ title: { en: 'Units' } });
    // The button that needs beta is gone.
    expect(JSON.stringify(page)).not.toContain('"button"');
  });

  it('composeStack: alpha and beta', () => {
    const stack = composeStack(['alpha', 'beta'], undefined, opts);
    expect(keysOf(stack)).toEqual(['crm', 'alpha', 'beta']);
    expect(stackIssues(stack)).toEqual([]);
    expect(JSON.stringify(objectsOf(stack, 'alpha'))).toContain('"button"');
  });

  it('composeStack: beta alone names alpha', () => {
    const { faults, message } = refusalOf(() => composeStack(['beta'], null, opts));
    expect(faults).toMatchObject([
      { layer: 'beta', path: 'file.requires.alpha', code: 'requires' },
    ]);
    expect(message).toContain('beta needs the module alpha');
  });

  it('composeStack: with a pack its words, classes and fields', () => {
    const stack = composeStack(['alpha', 'beta'], samplePack(), opts);
    expect(keysOf(stack)).toEqual(['crm', 'alpha', 'beta', 'sample']);
    expect(stackIssues(stack)).toEqual([]);
    const alpha = objectsOf(stack, 'alpha');
    expect(alpha.find((o) => o.kind === 'record_type')?.body).toMatchObject({
      name: { en: 'Machine' },
    });
    const choice = alpha.find((o) => o.key === 'alpha_class')?.body as {
      options: { id: string }[];
    };
    expect(choice.options.map((o) => o.id)).toEqual(['sam_transporter', 'sam_lift', 'other']);
    expect(objectsOf(stack, 'sample').map((o) => o.key)).toEqual([
      'sam_power',
      'sam_supply',
      'sam_remark',
      'sam_place',
    ]);
    const without = composeStack(['alpha'], samplePack(), opts);
    expect(objectsOf(without, 'sample').map((o) => o.key)).not.toContain('sam_place');
  });

  it('composeStack: an unknown module, pack or base is named', () => {
    const { faults } = refusalOf(() => composeStack(['alpha', 'gamma', '../crm'], null, opts));
    expect(faults.map(({ layer, code }) => [layer, code])).toEqual([
      ['gamma', 'unknown_module'],
      ['../crm', 'unknown_module'],
    ]);
    expect(refusalOf(() => composeStack(['alpha'], 'nothing', opts)).faults).toMatchObject([
      { layer: 'nothing', code: 'unknown_pack' },
    ]);
    expect(refusalOf(() => composeStack([], null, { base: 'nothing' })).faults).toMatchObject([
      { layer: 'nothing', code: 'unknown_base' },
    ]);
    const twice = { ...opts, folders: [SAMPLES, SAMPLES] };
    expect(refusalOf(() => composeStack(['alpha'], null, twice)).faults).toMatchObject([
      { layer: 'alpha', code: 'duplicate_module' },
    ]);
    expect(moduleKeysIn(SAMPLES)).toEqual(['alpha', 'beta']);
    expect(moduleKeysIn(join(SAMPLES, 'nothing'))).toEqual([]);
  });

  it('composeStack: an unsound stack throws all issues, each with the object it is about', () => {
    // Two keys the fields of alpha have already: the pack is good, the stack is not.
    const taken: IndustryPack = structuredClone(samplePack());
    const [first, second] = taken.fields as unknown as { id: string }[];
    const alpha = objectsOf(composeStack(['alpha'], null, opts), 'alpha');
    const ids = ['alpha_title', 'alpha_note'].map((key) => alpha.find((o) => o.key === key)?.id);
    Object.assign(first as object, { id: ids[0] });
    Object.assign(second as object, { id: ids[1] });
    const { faults, message } = refusalOf(() => composeStack(['alpha'], taken, opts));
    for (const id of ids) {
      expect(faults).toContainEqual({
        layer: 'stack',
        path: `objects.${id}`,
        code: 'invalid_base',
      });
    }
    expect(message).toContain('(field sam_power) invalid_base');
    expect(message).toContain('(field sam_supply) invalid_base');
    const broken = { ...samplePack(), prefix: '', key: 'broken' };
    expect(refusalOf(() => composeStack(['alpha'], broken, opts)).faults[0]?.layer).toBe('broken');
  });

  it('composeStack: a module.json that holds no object is a fault of its module', () => {
    const root = mkdtempSync(join(tmpdir(), 'layers-'));
    try {
      mkdirSync(join(root, 'odd', 'objects'), { recursive: true });
      writeFileSync(join(root, 'odd', 'module.json'), 'null');
      const { faults } = refusalOf(() => composeStack(['odd'], null, { folders: [root] }));
      expect(faults).toEqual([{ layer: 'odd', path: 'file', code: 'invalid_shape' }]);
    } finally {
      rmSync(root, { recursive: true });
    }
  });

  it('composeStack: the order of the list does not matter, nor a key named twice', () => {
    const pack = samplePack();
    const stack = composeStack(['alpha', 'beta'], pack, opts);
    expect(composeStack(['beta', 'alpha', 'beta'], pack, opts)).toEqual(stack);
  });

  it('composeStack: loads by its public name, and the main entries do not hold it', async () => {
    const entry = await import('@erp/config/testing');
    expect(entry.composeStack).toBe(composeStack);
    expect(await import('../../src/index.ts')).not.toHaveProperty('composeStack');
    expect(await import('../../src/server/index.ts')).not.toHaveProperty('composeStack');
  });

  it('composeStack: a document of the answer cannot be written to', () => {
    const objects = objectsOf(composeStack([]), 'crm');
    expect(() => objects.pop()).toThrow(TypeError);
  });
});
