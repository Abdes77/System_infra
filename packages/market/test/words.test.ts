// @vitest-environment node
// The package serves any trade: no word of one industry stands in `src`, comments included.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const src = fileURLToPath(new URL('../src', import.meta.url));

const WORDS = [
  'boat',
  'yacht',
  'ship',
  'vessel',
  'car',
  'vehicle',
  'truck',
  'trailer',
  'caravan',
  'camper',
  'motorhome',
  'motorcycle',
  'tractor',
  'excavator',
  'aircraft',
  'engine',
  'hull',
  'chassis',
  'keel',
  'vin',
  'hin',
  'mileage',
  'odometer',
  'dealership',
];
const PATTERN = new RegExp(`(?<![A-Za-z])(${WORDS.join('|')})(s|es)?(?![A-Za-z])`, 'i');

const found = (text: string) => text.split('\n').filter((line) => PATTERN.test(line));

it('has no word of one industry in src', () => {
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) =>
    f.endsWith('.ts'),
  );
  expect(files).toContain('index.ts');
  expect(files.flatMap((f) => found(readFileSync(join(src, f), 'utf8')))).toEqual([]);
});

it('would find one', () => {
  expect(found('// for a Boat\nconst carry = 1;\nconst VIN = 2;\n')).toHaveLength(2);
});
