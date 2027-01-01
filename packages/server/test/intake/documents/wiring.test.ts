// What the server needs to read tables out of documents (TIMPU2S01, Q40.430): the task
// `intake.extract`, the key `intake.documents`, `@erp/intake`, and no load of `@erp/intake-docs`.
import { readdirSync, readFileSync } from 'node:fs';
import { isFeatureKey } from '@erp/config';
import { loadDictionary } from '@erp/intake';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { taskSettings } from '../../../src/ai/tasks.ts';
import { LIMITS } from '../../../src/intake/documents/types.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

const source = new URL('../../../src/intake/documents/', import.meta.url);

describe('the wiring of the reading of documents', () => {
  it('wiring: the task intake.extract runs on the default model at high effort with 4000 output tokens', () => {
    vi.stubEnv('AI_TASK_OVERRIDES', '');
    expect(taskSettings('intake.extract')).toEqual({
      model: 'default',
      effort: 'high',
      maxOutputTokens: 4000,
    });
  });

  it('wiring: the feature key intake.documents exists', () => {
    expect(isFeatureKey('intake.documents')).toBe(true);
  });

  it('wiring: @erp/intake resolves from the server', () => {
    expect(loadDictionary(['en'])).toBeDefined();
  });

  it('wiring: LIMITS.outputTokens is the output limit of the task', () => {
    vi.stubEnv('AI_TASK_OVERRIDES', '');
    expect(LIMITS.outputTokens).toBe(taskSettings('intake.extract').maxOutputTokens);
  });

  it('wiring: src/intake/documents imports only types of @erp/intake-docs', () => {
    const files = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((f) =>
      f.endsWith('.ts'),
    );
    expect(files).toContain('types.ts');
    for (const file of files) {
      const text = readFileSync(new URL(file, source), 'utf8');
      // Every mention in quotes must belong to an `import type` or `export type` statement.
      const mentions = text.match(/['"]@erp\/intake-docs[^'"]*['"]/g) ?? [];
      const typed =
        text.match(/^(import|export) type\s[^;]*?from\s+['"]@erp\/intake-docs[^'"]*['"]/gm) ?? [];
      expect(typed.length, file).toBe(mentions.length);
    }
  });
});

const root = new URL('../../../../../', import.meta.url);

const foldersIn = (folder: string) =>
  readdirSync(new URL(`${folder}/`, root), { withFileTypes: true, encoding: 'utf8' });

/** The TypeScript files under these folders of the repository, without `node_modules`. */
function filesUnder(folder: string): string[] {
  let entries: ReturnType<typeof foldersIn>;
  try {
    entries = foldersIn(folder);
  } catch {
    return []; // an app without a server folder
  }
  return entries.flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    if (entry.name === 'node_modules' || entry.name === 'dist') return [];
    if (entry.isDirectory()) return filesUnder(path);
    return /\.[cm]?[tj]sx?$/.test(entry.name) ? [path] : [];
  });
}

const textOf = (path: string): string => readFileSync(new URL(path, root), 'utf8');

/** Every mention of the reader in quotes, and those of an `import type` or `export type`. */
const MENTIONS = /['"]@erp\/intake-docs[^'"]*['"]/g;
const TYPED = /^(import|export) type\s[^;]*?from\s+['"]@erp\/intake-docs[^'"]*['"]/gm;

describe('the wiring of the pictures of pages', () => {
  it('wiring: no source of the server or of an app loads the document reader', () => {
    const apps = foldersIn('apps')
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    const files = [
      ...['server', 'server-admin', 'jobs'].flatMap((name) => filesUnder(`packages/${name}/src`)),
      ...apps.flatMap((name) => [
        ...filesUnder(`apps/${name}/src`),
        ...filesUnder(`apps/${name}/server`),
      ]),
    ];
    expect(files).toContain('packages/server/src/intake/documents/pictures.ts');
    expect(files.length).toBeGreaterThan(500);
    for (const file of files) {
      const text = textOf(file);
      expect((text.match(TYPED) ?? []).length, file).toBe((text.match(MENTIONS) ?? []).length);
      expect(text, file).not.toMatch(/['"](@napi-rs\/canvas|pdfjs-dist)[^'"]*['"]/);
      expect(text, file).not.toMatch(/\bprocessRunner\b/);
    }
  });

  it('wiring: one file outside the package cuts pictures', () => {
    const own = import.meta.url.slice(root.href.length);
    const cutting = ['packages', 'tools', 'apps']
      .flatMap(filesUnder)
      .filter((file) => !file.startsWith('packages/intake-docs/') && file !== own)
      .filter((file) => {
        const text = textOf(file);
        return (
          text.includes('intake-docs') && /\b(drawPage|cutBands|wholeImage|cropPlace)\b/.test(text)
        );
      });
    expect(cutting).toEqual(['packages/server/test/intake/documents/page-source.ts']);
  });
});
