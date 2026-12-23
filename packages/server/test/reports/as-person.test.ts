// T10BS09, property 2 of the review list of design part 10, section 5 (T10B): the export builds
// only through the person's store. No file on the path of an export names `systemPolicy` or
// imports `@erp/records/system` (or the records package's `system.ts` by a relative path): the
// report code, the export job, the print loader and builder, and the access they build the
// person's store with. That the file is made with the roles the person holds when the job runs,
// and that the output's `perm_version` is the build's, is proven through the API in
// `test/procedures/reports.test.ts` ("builds the file with the roles the person holds…").
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));

/** Every `.ts` file under `dir`, recursively. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path);
    return path.endsWith('.ts') ? [path] : [];
  });
}

/** The files of the export path: the design's list, and the access they build the store with. */
const EXPORT_PATH = [
  ...filesUnder(join(SRC, 'reports')),
  join(SRC, 'jobs/reports-export.ts'),
  join(SRC, 'reporting-as-of.ts'),
  join(SRC, 'print/load.ts'),
  join(SRC, 'print/build.ts'),
  join(SRC, 'print/access.ts'),
  join(SRC, 'notifications/recipient.ts'),
  join(SRC, 'procedures/reports.ts'),
];

/** What reads as the system: the policy's name, or an import of the records package's `system`. */
const SYSTEM_READ = [
  /\bsystemPolicy\b/,
  /['"]@erp\/records\/system['"]/,
  /['"][./]+(?:[\w-]+\/)*records\/src\/system(?:\.ts)?['"]/,
];

const systemReadsOf = (text: string): string[] =>
  SYSTEM_READ.filter((pattern) => pattern.test(text)).map(String);

describe('the export builds through the person store only', () => {
  it('finds a read as the system in each form it looks for', () => {
    expect(systemReadsOf("import { systemPolicy } from '@erp/records/system';")).toHaveLength(2);
    expect(systemReadsOf("import { x } from '../../../records/src/system.ts';")).toHaveLength(1);
    expect(systemReadsOf('const p = systemPolicy();')).toHaveLength(1);
    expect(
      systemReadsOf("import { recipientAccess } from '../notifications/recipient.ts';"),
    ).toEqual([]);
  });

  it.each(EXPORT_PATH.map((path) => [relative(SRC, path), path]))(
    '%s names no systemPolicy and imports no @erp/records/system',
    (_, path) => {
      expect(systemReadsOf(readFileSync(path, 'utf8'))).toEqual([]);
    },
  );

  it('covers the report code and the export job', () => {
    const names = EXPORT_PATH.map((path) => relative(SRC, path));
    expect(names).toEqual(expect.arrayContaining(['reports/export.ts', 'jobs/reports-export.ts']));
  });
});
