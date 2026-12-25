// The invented rows as a catalogue on disk, in the layout of the local file store (`FILES_DIR`):
// rows, `toPlace`, `packCountry`. No DuckDB, no network. Run under `tsx`.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { packCountry } from '../country-index.mjs';
import datasets from '../datasets.json' with { type: 'json' };
import { toPlace } from '../place.mjs';
import { INVENTED_COUNTRIES, inventedRows } from './rows.mjs';

/** No real release has this name. */
export const INVENTED_RELEASE = '2000-01-01.0';

/**
 * Writes every file of the invented release under `<dir>/<key>`, in place of what an earlier call
 * wrote there.
 * @param {string} dir
 * @param {{ seed?: number, places?: number }} [options]
 * @returns {{ release: string, countries: string[], places: number }}
 */
export function writeInventedCatalogue(dir, options = {}) {
  const release = INVENTED_RELEASE;
  const countries = [...INVENTED_COUNTRIES];
  const byCountry = new Map(countries.map((country) => [country, []]));
  const rules = { countries, datasets };
  let places = 0;
  for (const row of inventedRows(options)) {
    const { place } = toPlace(row, rules);
    if (!place) continue;
    byCountry.get(place.country).push(place);
    places += 1;
  }

  // Fewer places than last time means fewer files: none of the old ones may stay.
  rmSync(join(dir, 'p/finder/places', release), { recursive: true, force: true });
  const made = new Set();
  for (const [country, own] of byCountry)
    for (const { key, bytes } of packCountry({ release, country, places: own })) {
      const path = join(dir, key);
      const folder = dirname(path);
      if (!made.has(folder)) {
        mkdirSync(folder, { recursive: true });
        made.add(folder);
      }
      writeFileSync(path, bytes);
    }
  return { release, countries, places };
}
