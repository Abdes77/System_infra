// `node test/make-fixtures.ts [outDir]`: writes the file of every fixed case as
// `<outDir>/<group>/<id>.bin`, by default into `test/fixtures`. The bytes are the same on every
// run. Hostile files are not written: `test/cases` makes them in memory from the same modules.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GroupName } from './cases/index.ts';
import type { Maker } from './make/bytes.ts';
import * as csv from './make/csv.ts';
import * as json from './make/json.ts';
import * as kind from './make/kind.ts';
import * as vcard from './make/vcard.ts';
import * as xlsx from './make/xlsx.ts';
import * as zip from './make/zip.ts';

const FIXED: Record<GroupName, Record<string, Maker>> = {
  kind: kind.fixed,
  csv: csv.fixed,
  xlsx: xlsx.fixed,
  vcard: vcard.fixed,
  json: json.fixed,
  zip: zip.fixed,
  // Hostile only.
  limits: {},
  heavy: {},
};

export const committedDir = fileURLToPath(new URL('./fixtures', import.meta.url));

export function makeFixtures(outDir: string): void {
  for (const [group, makers] of Object.entries(FIXED)) {
    if (Object.keys(makers).length) mkdirSync(join(outDir, group), { recursive: true });
    for (const [id, make] of Object.entries(makers))
      writeFileSync(join(outDir, group, `${id}.bin`), make());
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  makeFixtures(resolve(process.argv[2] ?? committedDir));
