// Registers the tests of the registry of packs. `registry.test.ts` (happy-dom) and
// `registry.node.test.ts` (node) both call it, so the two environments run the same cases.
import { describe, expect, it } from 'vitest';
import {
  createPackRegistry,
  type IndustryPack,
  PACKS,
  PackRegistryError,
  type PackRegistryIssue,
  shippedPacks,
} from '../src/index.ts';
import { samplePack } from '../src/testing.ts';

// biome-ignore lint/suspicious/noExplicitAny: test packs are changed by path, as JSON
type Doc = Record<string, any>;

const sample = (): Doc => samplePack() as unknown as Doc;

/** The sample with another key, another prefix and other field ids. */
function other(n: number): Doc {
  const text = JSON.stringify(samplePack()).replaceAll('sam_', `zz${'abcdefgh'[n]}_`);
  const pack = JSON.parse(text) as Doc;
  pack.key = `other_${n}`;
  pack.prefix = `zz${'abcdefgh'[n]}`;
  pack.fields.forEach((field: Doc, i: number) => {
    field.id = `01a2aa76-84c7-704b-97f${n}-${String(i).padStart(12, '0')}`;
  });
  return pack;
}

function refused(packs: unknown): PackRegistryError {
  try {
    createPackRegistry(packs as unknown[]);
  } catch (error) {
    expect(error).toBeInstanceOf(PackRegistryError);
    return error as PackRegistryError;
  }
  throw new Error('the packs were not refused');
}

const said = (pack: string, path: string, code: PackRegistryIssue['code']) => ({
  pack,
  path,
  code,
});

const everyFrozen = (value: unknown): boolean =>
  typeof value !== 'object' ||
  value === null ||
  (Object.isFrozen(value) && Object.values(value).every(everyFrozen));

export function registryCases(environment: 'node' | 'happy-dom'): void {
  const inEnvironment = () => expect(typeof window === 'undefined').toBe(environment === 'node');

  describe(`the registry of packs in ${environment}`, () => {
    it('registry: finds each pack by its key and keeps the order of the list', () => {
      inEnvironment();
      const registry = createPackRegistry([other(2), sample(), other(1)]);
      expect(registry.keys()).toEqual(['other_2', 'sample', 'other_1']);
      expect(registry.all().map((pack) => pack.key)).toEqual(registry.keys());
      expect(registry.get('sample')).toEqual(samplePack());
      expect(registry.get('sample')).toBe(registry.all()[1]);
      expect(createPackRegistry([]).keys()).toEqual([]);
    });

    it('registry: a key used twice is duplicate at the later pack', () => {
      inEnvironment();
      const second = other(1);
      second.key = 'sample';
      expect(refused([sample(), other(2), second]).issues).toEqual([
        said('sample', 'key', 'duplicate'),
      ]);
    });

    it('registry: a prefix used twice is duplicate at the later pack', () => {
      inEnvironment();
      const second = JSON.parse(JSON.stringify(other(1)).replaceAll('zzb', 'sam')) as Doc;
      expect(refused([sample(), second]).issues).toEqual([said('other_1', 'prefix', 'duplicate')]);
      expect(refused([second, sample()]).issues).toEqual([said('sample', 'prefix', 'duplicate')]);
    });

    it('registry: a field id used in two packs is duplicate at that field of the later pack', () => {
      inEnvironment();
      const second = other(1);
      second.fields[2].id = sample().fields[0].id;
      expect(refused([sample(), other(2), second]).issues).toEqual([
        said('other_1', 'fields[2].id', 'duplicate'),
      ]);
    });

    it('registry: the issues of one pack and between packs come together, in the order of the packs', () => {
      inEnvironment();
      const broken = other(2);
      broken.format = 2;
      const twice = other(1);
      twice.key = 'sample';
      const last = other(3);
      delete last.playbook;
      const error = refused([sample(), twice, broken, last]);
      expect(error.issues).toEqual([
        said('sample', 'key', 'duplicate'),
        said('other_2', 'format', 'format'),
        said('other_3', 'playbook', 'missing_member'),
      ]);
      expect(everyFrozen(error.issues)).toBe(true);
    });

    it('registry: the answers are frozen to the bottom and the same at every call', () => {
      inEnvironment();
      const registry = createPackRegistry([sample(), other(1)]);
      expect(Object.isFrozen(registry)).toBe(true);
      expect(registry.keys()).toBe(registry.keys());
      expect(registry.all()).toBe(registry.all());
      expect(registry.get('sample')).toBe(registry.get('sample'));
      expect(everyFrozen(registry.all())).toBe(true);
      expect(Object.isFrozen(registry.keys())).toBe(true);
    });

    it('registry: neither the given list nor a pack is changed or kept', () => {
      inEnvironment();
      const first = sample();
      const list = [first];
      const registry = createPackRegistry(list);
      expect(Object.isFrozen(list)).toBe(false);
      expect(Object.isFrozen(first)).toBe(false);
      expect(Object.isFrozen(first.name)).toBe(false);
      expect(first).toEqual(samplePack());
      expect(registry.get('sample')).not.toBe(first);
      first.name.en = 'Changed';
      list.push(other(1));
      expect(registry.get('sample')?.name.en).toBe(samplePack().name.en);
      expect(registry.keys()).toEqual(['sample']);
    });

    it('registry: an unknown key, __proto__ and constructor give null', () => {
      inEnvironment();
      const registry = createPackRegistry([sample()]);
      for (const key of ['nobody', '', '__proto__', 'constructor', 'toString', 'Sample']) {
        expect(registry.get(key), key).toBeNull();
      }
    });

    it('registry: a key of 500,000 characters names the pack by its place, in a short message', () => {
      inEnvironment();
      const long = sample();
      long.key = 'k'.repeat(500_000);
      const wide = sample();
      wide['m'.repeat(500_000)] = 1;
      const error = refused([long, wide]);
      expect(error.issues.map((issue) => issue.pack)).toEqual(['#0', 'sample']);
      expect(error.message.length).toBeLessThan(300);
    });

    it('registry: what is no array is a TypeError, and a hole is judged like undefined', () => {
      inEnvironment();
      for (const value of [undefined, null, 'packs', new Set(), { length: 0 }]) {
        expect(() => createPackRegistry(value as never)).toThrow(TypeError);
      }
      const holes = [sample()];
      holes[2] = other(1);
      const { issues } = refused(holes);
      expect(issues).toEqual(refused([sample(), undefined, other(1)]).issues);
      expect(issues.map((issue) => issue.pack)).toEqual(['#1']);
    });

    it('registry: a proxy that throws is an issue, and never another error', () => {
      inEnvironment();
      const fail = (): never => {
        throw new Error('no');
      };
      const throwing = new Proxy(
        {},
        { get: fail, ownKeys: fail, getOwnPropertyDescriptor: fail, getPrototypeOf: fail },
      );
      const { proxy, revoke } = Proxy.revocable({}, {});
      revoke();
      expect(refused([throwing, sample(), proxy]).issues).toEqual([
        said('#0', '', 'not_plain_data'),
        said('#2', '', 'not_plain_data'),
      ]);
    });

    it('registry: a proxy that lets everything through cannot be copied, said with all others', () => {
      inEnvironment();
      const twice = other(1);
      twice.key = 'other_2';
      const error = refused([new Proxy(sample(), {}), other(2), twice]);
      expect(error.issues).toEqual([
        said('sample', '', 'not_plain_data'),
        said('other_2', 'key', 'duplicate'),
      ]);
    });

    it('registry: the message names the number of issues and the first five, with short paths', () => {
      inEnvironment();
      const broken = sample();
      broken.modules = [0, 0, 0, 0, 0, 0, 0];
      broken['a'.repeat(64)] = 1;
      const error = refused([broken]);
      expect(error.issues).toHaveLength(8);
      expect(error.name).toBe('PackRegistryError');
      expect(error.message).toContain('8 issue(s)');
      expect(error.message).toContain(`sample ${'a'.repeat(60)}\u2026 unknown_member`);
      expect(error.message).not.toContain('a'.repeat(61));
      expect(error.message).toContain('sample modules[3] format');
      expect(error.message).not.toContain('modules[4]');
      expect(error.message).not.toContain(samplePack().description.en);
    });

    it('registry: the shipped registry is made once, of the files of PACKS', () => {
      inEnvironment();
      const registry = shippedPacks();
      expect(shippedPacks()).toBe(registry);
      expect(registry.all()).toEqual(PACKS as readonly IndustryPack[]);
    });
  });
}
