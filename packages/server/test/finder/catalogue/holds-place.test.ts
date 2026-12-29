// The form of a place id, and whether the release in use has a place at a position (TLFCS23): what
// staff hear when they take a business out.
import { describe, expect, it } from 'vitest';
import { packCountry } from '../../../../../tools/finder/country-index.mjs';
import { inventedRows } from '../../../../../tools/finder/invented/rows.mjs';
import type { CataloguePlace } from '../../../src/finder/catalogue/format';
import { createCatalogueReader, isPlaceId } from '../../../src/finder/catalogue/index';
import { fileName, inventedCatalogue, memoryStore, readerOptions } from './support';

const invented = inventedCatalogue();
const storeOf = (files = invented.files) => {
  const store = memoryStore(files);
  return { store, reader: createCatalogueReader(readerOptions(store, invented.release)) };
};
const at = ({ id, country, lat, lng }: CataloguePlace) => ({ id, country, lat, lng });

describe('isPlaceId', () => {
  it('is true for every id of the fixture, which has the form of the open data', () => {
    const ids = [...inventedRows({ places: 500 })].map((row) => (row as { id: string }).id);
    expect(ids.length).toBeGreaterThanOrEqual(500);
    expect(ids.filter((id) => !isPlaceId(id))).toEqual([]);
    expect(invented.places.every(({ id }) => isPlaceId(id))).toBe(true);
  });

  it('is false for another spelling, a part of one, and what merely holds one', () => {
    const id = invented.places[0]?.id as string;
    for (const other of [
      '',
      id.toUpperCase().replace(/^./, 'A'),
      id.replaceAll('-', ''),
      id.slice(1),
      `${id}0`,
      ` ${id}`,
      `${id}\n`,
      `${id}\n${id}`,
      `${id}\u200b`,
      `{${id}}`,
      id.replace(/^./, 'g'),
      '1001',
      'Storgatan 1',
    ])
      expect(isPlaceId(other), JSON.stringify(other)).toBe(false);
  });
});

describe('holdsPlace', () => {
  it('finds every place where the catalogue has it, reading the index and the square there', async () => {
    const { store, reader } = storeOf();
    for (const place of invented.places.filter((_, n) => n % 40 === 0)) {
      store.asked.length = 0;
      expect(await reader.holdsPlace(at(place)), place.id).toBe(true);
      // On the edge of a square a neighbour may be read too.
      const squares = store.asked.map(fileName).filter((name) => /^\d/.test(name));
      expect(squares.length, place.id).toBeLessThanOrEqual(2);
    }
  });

  it('is false for an id nobody has, and for a place that lies elsewhere', async () => {
    const { reader } = storeOf();
    const [place] = invented.places as [CataloguePlace];
    expect(
      await reader.holdsPlace({ ...at(place), id: '00000000-0000-4000-8000-00000000ffff' }),
    ).toBe(false);
    expect(await reader.holdsPlace({ ...at(place), lat: 0, lng: 0 })).toBe(false);
    const other = invented.places.find(({ country }) => country !== place.country);
    expect(await reader.holdsPlace({ ...at(place), country: other?.country as string })).toBe(
      false,
    );
  });

  it('looks through all parts of a square that was cut by id', async () => {
    const [base] = invented.places as [CataloguePlace];
    const places = Array.from({ length: 5_001 }, (_, n) => ({
      ...base,
      id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    }));
    const { release, countries } = invented;
    const country = countries.find((one) => one === base.country) as string;
    const files = new Map<string, Uint8Array>(
      packCountry({ release, country, places }).map(({ key, bytes }) => [key, bytes]),
    );
    const { reader } = storeOf(files);
    for (const place of [places[0], places[5_000]] as CataloguePlace[])
      expect(await reader.holdsPlace(at(place)), place.id).toBe(true);
    expect(await reader.holdsPlace({ ...at(base), id: `${places[0]?.id.slice(0, -4)}9999` })).toBe(
      false,
    );
  });

  it('finds a place on the edge of a square, also by the unrounded position of the open data', async () => {
    const [base] = invented.places as [CataloguePlace];
    const { release } = invented;
    // The west edge of column 141 at zoom 8, and the south edge of a row there, to six places.
    const lng = 18.28125;
    const lat =
      Math.round((Math.atan(Math.sinh(Math.PI * (1 - (2 * 75) / 256))) * 180e6) / Math.PI) / 1e6;
    const onEdge = { ...base, lat, lng };
    // A neighbour on each side, so that the squares there have files of their own.
    const places = [onEdge].concat(
      [0.2, -0.2].flatMap((north) =>
        [0.2, -0.2].map((east, n) => ({
          ...base,
          id: `00000000-0000-4000-8000-0000000000${north > 0 ? 'a' : 'b'}${n}`,
          lat: lat + north,
          lng: lng + east,
        })),
      ),
    );
    const country = base.country;
    const { reader } = storeOf(
      new Map(
        packCountry({ release, country, places }).map(({ key, bytes }): [string, Uint8Array] => [
          key,
          bytes,
        ]),
      ),
    );
    for (const north of [-4e-7, 0, 4e-7])
      for (const east of [-4e-7, 0, 4e-7])
        expect(
          await reader.holdsPlace({ ...at(onEdge), lat: lat + north, lng: lng + east }),
          `${north} ${east}`,
        ).toBe(true);
  });

  it('is no answer but an error: no release, a country it does not have, a file that is gone', async () => {
    const { store, reader } = storeOf(new Map(invented.files));
    const place = invented.places[0] as CataloguePlace & { square: string };
    const missing = { code: 'catalogue_missing' };
    await expect(reader.holdsPlace({ ...at(place), country: 'FI' })).rejects.toMatchObject(missing);
    for (const key of store.files.keys())
      if (fileName(key) === place.square) store.files.delete(key);
    await expect(reader.holdsPlace(at(place))).rejects.toMatchObject(missing);
    const none = createCatalogueReader({ store, inUse: async () => null });
    await expect(none.holdsPlace(at(place))).rejects.toMatchObject(missing);
  });
});
