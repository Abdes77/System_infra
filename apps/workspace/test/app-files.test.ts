// @vitest-environment node
// What this app takes from the client app and what it leaves out: the catalogs, the constants and
// the headers are the client's; the service worker, the manifest and the microphone are not here
// (docs/design/part-19.md 4.5).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin, UserConfig } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import workspaceConfig from '../vite.config';

const appDir = join(import.meta.dirname, '..');
const env = { command: 'build', mode: 'production' } as const;

const pluginNames = (config: UserConfig): string[] =>
  (config.plugins ?? []).flat(5).map((p) => (p as Plugin).name);

describe('the Vite configuration', () => {
  afterEach(() => {
    vi.doUnmock('../../client/vite.config');
    vi.resetModules();
  });

  it('serves the catalogs with the client’s own plugin, which writes en.json into the build', () => {
    const { plugins } = workspaceConfig(env) as UserConfig;
    const locales = (plugins ?? []).flat(5).find((p) => (p as Plugin).name === 'erp-locales');
    const files: string[] = [];
    const { generateBundle } = locales as unknown as {
      generateBundle(this: { emitFile(file: { fileName: string }): void }): void;
    };
    generateBundle.call({ emitFile: ({ fileName }) => files.push(fileName) });
    expect(files).toContain('locales/en.json');
  });

  it('has the constants the client app reads, no service worker, and no plugin that makes one', () => {
    const own = workspaceConfig(env) as UserConfig;
    // The names apps/client/src/env.d.ts declares; the client's own build is what sets them.
    expect(Object.keys(own.define ?? {}).sort()).toEqual([
      '__APP_ENV__',
      '__BUILD_ID__',
      '__SERVICE_WORKER__',
    ]);
    expect(own.define?.__SERVICE_WORKER__).toBe('false');
    expect(pluginNames(own)).toContain('erp-locales');
    expect(pluginNames(own).join(' ')).not.toMatch(/pwa|precache/);
  });

  it('fails with a clear message when the client has no such plugin', async () => {
    vi.resetModules();
    vi.doMock('../../client/vite.config', () => ({ default: () => ({ plugins: [[]] }) }));
    const { default: config } = await import('../vite.config');
    expect(() => config(env)).toThrow('has no plugin named "erp-locales"');
  });
});

describe('the files', () => {
  const read = (path: string): string => readFileSync(join(appDir, path), 'utf8');

  it('src holds no code of its own beside the start, the entry and the mark', () => {
    expect(readdirSync(join(appDir, 'src')).sort()).toEqual(['index.ts', 'main.tsx', 'marker.ts']);
  });

  it('index.html links no manifest', () => {
    expect(read('index.html')).not.toMatch(/manifest/);
  });

  it('vercel.json sends the client’s headers without camera, microphone, media, service worker and website chat', () => {
    interface Rule {
      source: string;
      headers: { key: string; value: string }[];
    }
    const own = JSON.parse(read('vercel.json')) as { headers: Rule[] };
    const client = JSON.parse(read('../client/vercel.json')) as { headers: Rule[] };
    const expected = client.headers
      // Files this app does not have: the service worker, and the chat of customers' websites.
      .filter(({ source }) => source !== '/sw.js' && source !== '/widget/v1/chat.js')
      .map((rule) => ({
        ...rule,
        headers: rule.headers.map(({ key, value }) => ({
          key,
          value: value
            .replace(" media-src 'self' blob:;", '')
            .replace('camera=(self)', 'camera=()')
            .replace('microphone=(self)', 'microphone=()'),
        })),
      }));
    expected
      .find(({ source }) => source === '/(.*)')
      ?.headers.push({ key: 'X-Robots-Tag', value: 'noindex, nofollow' });
    expect(own.headers).toEqual(expected);
    expect(own.headers.map(({ source }) => source)).toContain('/api/pay/(.*)');
  });
});
