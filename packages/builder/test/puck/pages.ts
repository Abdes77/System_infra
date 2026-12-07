// The pages the Puck tests run on: every page of the config fixtures and of the CRM template,
// plus the stored-format check that stands in for a review (R57, SPEC section 4).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type ConfigDoc, type PageBody, parseConfigDoc } from '@erp/config';

// `pnpm test` runs from the repository root.
const ROOT = process.cwd();

export interface NamedPage {
  name: string;
  body: PageBody;
}

function pagesIn(file: string, doc: unknown): NamedPage[] {
  const objects = ((doc as { doc?: { objects?: unknown[] }; objects?: unknown[] }).doc?.objects ??
    (doc as { objects?: unknown[] }).objects ??
    []) as { kind?: string; key?: string; body?: PageBody }[];
  return objects.flatMap((o) =>
    o.kind === 'page' && o.body ? [{ name: `${file}:${o.key}`, body: o.body }] : [],
  );
}

/** Every page of `packages/config/fixtures` and of `templates/crm`. */
export function allPages(): NamedPage[] {
  const out: NamedPage[] = [];
  const fixtures = join(ROOT, 'packages/config/fixtures/v1');
  for (const f of readdirSync(fixtures).filter((n) => n.endsWith('.json'))) {
    out.push(...pagesIn(f, JSON.parse(readFileSync(join(fixtures, f), 'utf8'))));
  }
  const crm = join(ROOT, 'templates/crm/objects');
  for (const f of readdirSync(crm).filter((n) => n.endsWith('.json'))) {
    out.push(...pagesIn(`crm/${f}`, JSON.parse(readFileSync(join(crm, f), 'utf8'))));
  }
  return out;
}

const ID = '0190f200-0000-7000-8000-00000000ffff';

/** The strict check of `@erp/config`: the page as a stored object must parse, unknown keys refused. */
export function strictIssues(body: PageBody): string[] {
  const doc: ConfigDoc = {
    schemaVersion: 1,
    objects: [{ id: ID, kind: 'page', key: 'x_checked', rev: 1, body }],
  };
  try {
    parseConfigDoc(JSON.parse(JSON.stringify(doc)));
    return [];
  } catch (e) {
    const issues = (e as { issues?: { path: string; code: string }[] }).issues ?? [];
    return issues.length > 0 ? issues.map((i) => `${i.path}: ${i.code}`) : [String(e)];
  }
}

const EDITOR_KEYS = ['zones', 'root', 'content', 'props', 'readOnly'];

/**
 * The keys of an editor library's format that must not appear in what is stored, anywhere but in
 * a block's `settings` (opaque: a filter there has a `root` of its own). Two keys of the format
 * itself are named `root`: the page body's block tree and the top of a `visibleWhen` expression.
 */
export function editorKeys(value: unknown, path = '', allowRoot = false): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => editorKeys(v, `${path}[${i}]`));
  if (typeof value !== 'object' || value === null) return [];
  const found: string[] = [];
  for (const [key, inner] of Object.entries(value)) {
    const here = path ? `${path}.${key}` : key;
    if (EDITOR_KEYS.includes(key) && !(allowRoot && key === 'root')) found.push(here);
    if (key === 'settings') continue;
    found.push(...editorKeys(inner, here, key === 'visibleWhen'));
  }
  return found;
}

/** The page body as it would be stored, checked both ways; returns every problem found. */
export function storedProblems(body: PageBody): string[] {
  return [...strictIssues(body), ...editorKeys(body, '', true).map((k) => `editor key ${k}`)];
}
