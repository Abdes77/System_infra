// The recordings of the live speech test (TAS3S07): what the manifests name is there, unchanged,
// a sound of a usable length, and nothing else lies beside it. This runs without any key.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSound } from '../../src/voice/sound.ts';

const MAIN = join(import.meta.dirname, '../live/fixtures/speech');
const BROWSER = join(MAIN, 'browser');
const LOCALES: Record<string, string> = { en: 'en-US', sv: 'sv-SE', de: 'de-DE', ar: 'ar-SA' };

type Entry = Record<string, string>;
const manifestOf = (folder: string): Entry[] =>
  JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'));
const filesOf = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name !== 'manifest.json')
    .map((e) => e.name)
    .sort();

describe.each([
  ['the recordings', MAIN, ['file', 'lang', 'locale', 'sentence', 'sha256']],
  ['what browsers send', BROWSER, ['file', 'from', 'sha256']],
])('%s', (_name, folder, keys) => {
  const manifest = manifestOf(folder);

  it('names every file of its folder, each once, and no other member', () => {
    expect(manifest.map((e) => e.file).sort()).toEqual(filesOf(folder));
    for (const entry of manifest) expect(Object.keys(entry).sort()).toEqual(keys);
  });

  it('has every file unchanged, a sound of 3 to 10 seconds', async () => {
    for (const { file, sha256 } of manifest) {
      const bytes = readFileSync(join(folder, file as string));
      expect(createHash('sha256').update(bytes).digest('hex'), file).toBe(sha256);
      const { seconds } = await readSound(bytes);
      expect(seconds, file).toBeGreaterThanOrEqual(3);
      expect(seconds, file).toBeLessThanOrEqual(10);
    }
  });
});

describe('the choice', () => {
  const main = manifestOf(MAIN);

  it('has 10 recordings in each of the four languages, with their locale and sentence', () => {
    for (const [lang, locale] of Object.entries(LOCALES)) {
      const of = main.filter((e) => e.lang === lang);
      expect(of, lang).toHaveLength(10);
      for (const entry of of) {
        expect(entry.locale).toBe(locale);
        expect(entry.sentence).not.toMatch(/^\s*$|\p{N}/u);
      }
    }
    expect(main).toHaveLength(40);
  });

  it('has a WebM and an MP4 made of recordings of the main folder', async () => {
    const browser = manifestOf(BROWSER);
    expect(browser).toHaveLength(2);
    const types = [];
    for (const { file, from } of browser) {
      expect(main.map((e) => e.file)).toContain(from);
      types.push((await readSound(readFileSync(join(BROWSER, file as string)))).contentType);
    }
    expect(types.sort()).toEqual(['audio/mp4', 'audio/webm']);
  });

  it('has no other folder, whose files no manifest would name', () => {
    const foldersOf = (folder: string) =>
      readdirSync(folder, { withFileTypes: true })
        .filter((e) => !e.isFile())
        .map((e) => e.name);
    expect(foldersOf(MAIN)).toEqual(['browser']);
    expect(foldersOf(BROWSER)).toEqual([]);
  });

  it('stays under 2.5 MB', () => {
    const paths = [MAIN, BROWSER].flatMap((d) => readdirSync(d).map((f) => join(d, f)));
    const bytes = paths.map((p) => statSync(p)).filter((s) => s.isFile());
    expect(bytes.reduce((sum, s) => sum + s.size, 0)).toBeLessThan(2_500_000);
  });
});
