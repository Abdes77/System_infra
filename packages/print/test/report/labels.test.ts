// The labels of the report blocks (design part 10, 10.3, TF14): every settings property of every
// report definition has a `title` and an `x-label` that is a key of the screen catalog, and every
// paper text a definition asks `ctx.t` for is in the server's paper catalog.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SYSTEM_FIELDS } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { reportDefs } from '../../src/report/index.ts';

const root = join(import.meta.dirname, '..', '..');
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
const screen = read(join(root, '..', 'i18n', 'locales', 'en.json'));
const paper = read(join(root, '..', 'server', 'src', 'print', 'locales', 'en.json'));

/** The text of `ns:a.b.c`; a key whose parent is a text too is stored flat next to its parent. */
function text(catalog: Record<string, unknown>, key: string): unknown {
  const [ns, path] = key.split(':') as [string, string];
  const find = (node: unknown, parts: string[]): unknown => {
    if (parts.length === 0) return node;
    if (node === null || typeof node !== 'object') return undefined;
    for (let n = parts.length; n >= 1; n--) {
      const head = parts.slice(0, n).join('.');
      if (Object.hasOwn(node, head)) {
        const found = find((node as Record<string, unknown>)[head], parts.slice(n));
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };
  return find(catalog[ns], path.split('.'));
}

type Schema = Record<string, unknown>;

function properties(
  schema: Schema,
  path: string,
  out: [string, Schema][] = [],
): [string, Schema][] {
  const props = schema.properties as Record<string, Schema> | undefined;
  for (const [name, prop] of Object.entries(props ?? {})) {
    out.push([`${path}.${name}`, prop]);
    properties(prop, `${path}.${name}`, out);
  }
  for (const key of ['items', 'additionalProperties', 'anyOf', 'oneOf', 'allOf']) {
    const sub = schema[key];
    const list = Array.isArray(sub) ? sub : sub && typeof sub === 'object' ? [sub] : [];
    for (const s of list as Schema[]) properties(s, path, out);
  }
  return out;
}

describe('the labels of the report blocks', () => {
  for (const def of reportDefs) {
    it(`${def.type} labels every setting with a catalog text of its title`, () => {
      const schema = z.toJSONSchema(def.settings, {
        io: 'input',
        unrepresentable: 'any',
      }) as Schema;
      const props = properties(schema, def.type);
      expect(props.length).toBeGreaterThan(0);
      for (const [path, prop] of props) {
        expect(prop.title, `${path} has no title`).toEqual(expect.any(String));
        const key = prop['x-label'];
        expect(key, `${path} has no x-label`).toEqual(expect.any(String));
        expect(text(screen, key as string), `${path}: ${String(key)} is not in en.json`).toBe(
          prop.title,
        );
      }
    });
  }

  it('finds every paper text of the definitions in the server catalog', () => {
    const dir = join(root, 'src', 'report');
    const keys = new Set<string>();
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
      const source = readFileSync(join(dir, file), 'utf8');
      for (const m of source.matchAll(/'(reports:[A-Za-z][A-Za-z0-9.]*)'/g))
        keys.add(m[1] as string);
    }
    // The texts built from a name: a system field, a measure function, a notice reason.
    for (const id of Object.keys(SYSTEM_FIELDS)) keys.add(`reports:field.${id}`);
    for (const fn of ['count', 'sum', 'avg']) keys.add(`reports:measure.${fn}`);
    for (const reason of ['leftOut', 'firstRows', 'hidden', 'calculated', 'tooSlow', 'refused'])
      keys.add(`reports:notice.${reason}`);
    expect(keys.size).toBeGreaterThan(30);
    for (const key of keys) {
      expect(text(paper, key), `${key} is not in the paper catalog`).toEqual(expect.any(String));
    }
  });
});
