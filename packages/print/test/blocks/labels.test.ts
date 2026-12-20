// The labels of the print blocks (design part 10, 2.9 and 10.3, TF14): every settings property of
// every print definition has a `title` and an `x-label` that is a key of the screen catalog, and
// every paper text a definition asks `ctx.t` for is in the server's paper catalog.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { printBlockDefs } from '../../src/blocks/index.ts';

const root = join(import.meta.dirname, '..', '..');
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
const screen = read(join(root, '..', 'i18n', 'locales', 'en.json'));
const paper = read(join(root, '..', 'server', 'src', 'print', 'locales', 'en.json'));

/**
 * The text of `ns:a.b.c`. A key whose parent is a text too (`marginsMm` and `marginsMm.top`) is
 * stored flat in the catalog next to its parent, as i18next reads it.
 */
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

describe('the labels of the print blocks', () => {
  for (const def of printBlockDefs) {
    it(`${def.type} labels every setting with a catalog text of its title`, () => {
      const schema = z.toJSONSchema(def.settings, {
        io: 'input',
        unrepresentable: 'any',
      }) as Schema;
      const props = properties(schema, def.type);
      // A divider and a page break have no setting to label.
      if (['print.divider', 'print.pageBreak'].includes(def.type)) expect(props).toEqual([]);
      else expect(props.length).toBeGreaterThan(0);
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
    const dir = join(root, 'src', 'blocks');
    const keys = new Set<string>();
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
      const source = readFileSync(join(dir, file), 'utf8');
      for (const m of source.matchAll(/\bt\(\s*['"`]([a-z]+:[^'"`]+)['"`]/g))
        keys.add(m[1] as string);
    }
    expect(keys.size).toBeGreaterThan(0);
    for (const key of keys) {
      expect(text(paper, key), `${key} is not in the paper catalog`).toEqual(expect.any(String));
    }
  });
});
