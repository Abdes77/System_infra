// The standard block set follows one pattern (docs/BLOCKS.md): every block is registered, names a
// feature key, migrates its settings, labels every setting with a catalog text so that the settings
// form can be generated, loads its component lazily, and reaches data only through the hooks.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isFeatureKey } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createRegistry, registerStandardBlocks, settingsJsonSchema } from '../src';
import { registerTemplateParts } from '../src/template-parts';

const root = join(import.meta.dirname, '..');
const blocksDir = join(root, 'src', 'blocks');
const catalog = JSON.parse(
  readFileSync(join(root, '..', 'i18n', 'locales', 'en.json'), 'utf8'),
) as Record<string, unknown>;

const registry = createRegistry();
registerStandardBlocks(registry);
const blocks = registry.list();
const parts = createRegistry();
registerTemplateParts(parts);

const STANDARD = ['board', 'button', 'chart', 'detail', 'figure', 'form', 'list', 'tabs', 'text'];

/** The catalog text of a key `records:list.settings.typeId`, or undefined. */
function catalogText(key: string): unknown {
  const [ns, path] = key.split(':') as [string, string];
  let at: unknown = catalog[ns];
  const parts = path.split('.');
  for (const [i, part] of parts.entries()) {
    const here = at as Record<string, unknown> | undefined;
    // As i18next does: a text beside a parent stands under its whole rest, `settings["marginsMm.top"]`.
    const rest = parts.slice(i).join('.');
    if (here && Object.hasOwn(here, rest)) return here[rest];
    at = here?.[part];
  }
  return at;
}

type Schema = Record<string, unknown>;

/** Every property of a JSON schema, at any depth, with its path. */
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

/** The source files of one block folder. */
function sources(type: string): [string, string][] {
  const dir = join(blocksDir, type);
  return readdirSync(dir)
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => [`${type}/${f}`, readFileSync(join(dir, f), 'utf8')]);
}

/**
 * Modules a block may import: the hooks come from inside the package, never an API client. Of
 * `@erp/db` only `/id` (`newId`, Web Crypto alone), as the import rules say.
 */
const ALLOWED_IMPORTS = new Set([
  '@dnd-kit/core',
  '@erp/config',
  '@erp/db/id',
  '@erp/i18n',
  '@erp/print/blocks/settings',
  // The report blocks draw the models that write the PDF: pure code, loaded with the component
  // (below: no definition brings it into the first load).
  '@erp/print/report/screen',
  '@erp/print/report/settings',
  '@erp/records/expr',
  '@erp/records/model',
  '@erp/ui',
  '@tanstack/react-table',
  'react',
  'react-querybuilder',
  'recharts',
  'zod',
]);

/**
 * What one file may import besides: the form evaluates the plans it is given (track TUI05), with the
 * entries that hold neither the parser nor a client (`blocks-formula-server` of
 * `.dependency-cruiser.cjs`). No other block file may.
 */
const ALLOWED_IN: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['form/formula.ts', new Set(['@erp/formula', '@erp/formula/eval', '@erp/records/formula'])],
]);

describe('the standard block set', () => {
  it('registers the nine standard block types and every block folder, one folder each', () => {
    const types = blocks.map((b) => b.type).sort();
    expect(types).toEqual(expect.arrayContaining(STANDARD));
    const folders = readdirSync(blocksDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    expect(folders).toEqual(types);
  });

  for (const def of blocks) {
    describe(def.type, () => {
      it('has the files of the pattern and a definition with a feature key and a migration', () => {
        const files = sources(def.type).map(([f]) => f);
        for (const f of ['settings.ts', 'definition.ts', 'Component.tsx']) {
          expect(files).toContain(`${def.type}/${f}`);
        }
        expect(isFeatureKey(def.feature)).toBe(true);
        expect(def.version).toBeGreaterThanOrEqual(1);
        expect(typeof def.migrate).toBe('function');
        expect(() => def.migrate({ unexpected: true }, 1)).toThrow();
      });

      it('labels every setting for the generated settings form', () => {
        const schema = settingsJsonSchema(def) as Schema;
        const props = properties(schema, def.type);
        expect(props.length).toBeGreaterThan(0);
        for (const [path, prop] of props) {
          expect(prop.title, `${path} has no title`).toEqual(expect.any(String));
          const key = prop['x-label'];
          expect(key, `${path} has no x-label`).toEqual(expect.any(String));
          expect(catalogText(key as string), `${path}: ${String(key)} is not in en.json`).toEqual(
            expect.any(String),
          );
        }
      });

      it('loads its component lazily', async () => {
        const mod = await def.component();
        expect(typeof mod.default).toBe('function');
        const definition = readFileSync(join(blocksDir, def.type, 'definition.ts'), 'utf8');
        expect(definition).toContain("component: () => import('./Component.tsx')");
      });

      it('reaches data only through the hooks and keeps no data of its own', () => {
        for (const [file, text] of sources(def.type)) {
          for (const [, spec] of text.matchAll(/from '([^']+)'/g)) {
            if (spec?.startsWith('.')) continue;
            const allowed =
              ALLOWED_IMPORTS.has(spec as string) || ALLOWED_IN.get(file)?.has(spec as string);
            expect(allowed, `${file} imports ${spec}`).toBe(true);
          }
          expect(text, `${file} calls fetch`).not.toMatch(/\bfetch\(|XMLHttpRequest|WebSocket/);
          expect(text, `${file} stores data`).not.toMatch(/localStorage|sessionStorage|indexedDB/);
          expect(text, `${file} loads code from data`).not.toMatch(/\beval\(|new Function\(/);
        }
      });

      it('takes built-in text from the catalog, not from literals in the markup', () => {
        for (const [file, text] of sources(def.type)) {
          if (!file.endsWith('.tsx')) continue;
          // Text between tags, and the attributes a reader hears, are never literal words.
          expect(text, `${file} has literal text`).not.toMatch(/>\s*[A-Za-z][A-Za-z ,.!?']*\s*</);
          expect(text, `${file} has a literal label`).not.toMatch(
            /(aria-label|placeholder|title|alt)="[A-Za-z]/,
          );
        }
      });
    });
  }

  it('no definition loads a report model or a printing half: it would be in the first load', () => {
    for (const def of blocks) {
      for (const file of ['definition.ts', 'settings.ts']) {
        const text = readFileSync(join(blocksDir, def.type, file), 'utf8');
        for (const [, spec] of text.matchAll(/from '(@erp\/print[^']*|[^']*\/report\/[^']*)'/g)) {
          expect(spec, `${def.type}/${file}`).toMatch(/^@erp\/print\/(blocks|report)\/settings$/);
        }
        // Nor the values, models and formats only a component or a print works with.
        for (const [, spec] of text.matchAll(
          /^(?:import|export) (?!type\b)[^;]*? from '([^']+)'/gm,
        )) {
          expect(spec, `${def.type}/${file}`).not.toMatch(
            /\/model\.ts$|\/rows\.ts$|\/print\.ts$|fields\/(format|printValue)/,
          );
        }
        // What a definition may load later: its component, its needs and its print.
        const later = [...text.matchAll(/\bimport\('([^']+)'\)/g)].map(([, spec]) => spec);
        expect(['./Component.tsx', './query.ts', './print.ts'], file).toEqual(
          expect.arrayContaining(later),
        );
      }
    }
  });

  it('every block that renders children declares a slot for them', () => {
    for (const def of blocks) {
      const component = readFileSync(join(blocksDir, def.type, 'Component.tsx'), 'utf8');
      const takesChildren = /export default function \w+\(\{[^}]*\bchildren\b/.test(component);
      if (takesChildren) expect(def.slots, def.type).toBe('children');
    }
  });

  it('the settings schemas are Zod schemas the builder can turn into JSON Schema', () => {
    for (const def of blocks) {
      expect(def.settings).toBeInstanceOf(z.ZodType);
      expect(settingsJsonSchema(def)).toMatchObject({ type: 'object' });
    }
  });
  it('every block of the gallery pages in e2e/fixtures/gallery has settings its block accepts', () => {
    const dir = join(root, '..', '..', 'e2e', 'fixtures', 'gallery');
    // The seed puts ids in for `$id:<key>`; here each key gets a UUID of its own.
    const ids = new Map<string, string>();
    const idOf = (ref: string) => {
      if (!ids.has(ref)) {
        ids.set(ref, `0190f200-0000-7000-8000-${String(ids.size + 1).padStart(12, '0')}`);
      }
      return ids.get(ref) as string;
    };
    const fill = (v: unknown): unknown => {
      if (typeof v === 'string') return v.startsWith('$id:') ? idOf(v) : v;
      if (Array.isArray(v)) return v.map(fill);
      if (v && typeof v === 'object') {
        return Object.fromEntries(
          Object.entries(v).map(([k, x]) => [k.startsWith('$id:') ? idOf(k) : k, fill(x)]),
        );
      }
      return v;
    };
    type Node = {
      id: string;
      type: string;
      settings: unknown;
      children?: Node[];
      slots?: Record<string, Node[]>;
    };
    const walk = (node: Node, file: string) => {
      // The inner blocks of a template are registered for the builder alone.
      const def = registry.get(node.type) ?? parts.get(node.type);
      expect(def, `${file}: ${node.type}`).toBeTruthy();
      const parsed = def?.settings.safeParse(fill(node.settings));
      expect(parsed?.success, `${file}: ${node.type} ${node.id} ${parsed?.error?.message}`).toBe(
        true,
      );
      if (node.children?.length)
        expect(def?.slots, `${file}: ${node.type} children`).toBe('children');
      for (const child of node.children ?? []) walk(child, file);
      for (const list of Object.values(node.slots ?? {})) for (const n of list) walk(n, file);
    };
    const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      walk((JSON.parse(readFileSync(join(dir, file), 'utf8')) as { root: Node }).root, file);
    }
  });
});
