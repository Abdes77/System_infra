// @vitest-environment node
// Every pack of the repository, by its place in the list of `packs/index.ts`: a new pack joins
// these cases by itself. The shipped registry is asked only inside a case, so that one broken pack
// fails its cases and not the whole file.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FILES } from '../packs/index.ts';
import {
  checkPack,
  ICON_NAMES,
  shippedPacks,
  WORD_FORMS,
  WORD_KEYS,
  wordsFor,
} from '../src/index.ts';

const PACKS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'packs');
const jsonFiles = () => readdirSync(PACKS_DIR).filter((name) => name.endsWith('.json'));

describe('the packs of the repository', () => {
  for (const [place, file] of FILES.entries()) {
    it(`shipped: pack ${place + 1} of the list is good, named by its key and has every word and icon`, () => {
      expect(checkPack(file)).toEqual([]);
      const { key } = file as { key: string };
      expect(JSON.parse(readFileSync(join(PACKS_DIR, `${key}.json`), 'utf8'))).toEqual(file);
      const pack = shippedPacks().get(key);
      expect(pack).toEqual(file);
      for (const language of ['en', 'sv']) {
        const words = wordsFor(pack, language);
        for (const word of WORD_KEYS) {
          for (const form of WORD_FORMS) {
            expect(words[word]?.[form], `${language} ${word}.${form}`).toMatch(/\S/);
          }
        }
      }
      for (const unitClass of pack?.unit?.classes ?? []) {
        expect(ICON_NAMES).toContain(unitClass.icon);
      }
    });
  }

  it('shipped: the list', () => {
    const list = readFileSync(join(PACKS_DIR, 'index.ts'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    const imported = [...list.matchAll(/from '\.\/([^']+\.json)'/g)].map((m) => m[1] as string);
    expect(imported.sort()).toEqual(jsonFiles().sort());
    expect(FILES).toHaveLength(imported.length);
  });
});
