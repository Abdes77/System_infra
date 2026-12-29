// Writes the fixture exports into `files/` and `expected/`, which are committed:
// pnpm exec tsx templates/crm/intake/fixtures/write.ts
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXPORTS } from './index.ts';
import { writtenFiles } from './make/frame.ts';

const here = dirname(fileURLToPath(import.meta.url));

for (const made of EXPORTS) {
  // A file the maker no longer gives must not stay behind.
  rmSync(join(here, 'files', made.id), { recursive: true, force: true });
  let bytes = 0;
  for (const { path, content } of writtenFiles(made)) {
    const file = join(here, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    bytes += content.length;
  }
  console.log(`${made.id}: ${made.tables.length} tables, ${bytes} bytes`);
}
