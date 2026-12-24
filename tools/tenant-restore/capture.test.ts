// What a capture of the fake restore source leaves out (`PER_TEST_SCHEMAS`): the schemas test files
// make for themselves, and never one of the product. No database here; that a real capture holds
// every other schema is in packages/db/test/snapshot.test.ts.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCRATCH_QUEUE_PREFIX } from '../../packages/db/src/testing.ts';
import { excludedSchemas, PER_TEST_SCHEMAS } from './capture.ts';

const root = join(import.meta.dirname, '..', '..');
const left = (name: string, patterns: readonly string[] = PER_TEST_SCHEMAS): boolean =>
  patterns.some((p) => new RegExp(`^(${p})$`).test(name));

/** The schemas the migrations and the migration runner make, read from the files. */
function productSchemas(): string[] {
  const names = new Set(['public', 'meta']);
  const dir = join(root, 'packages/db/migrations');
  for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.sql')) continue;
    const text = readFileSync(join(dir, file), 'utf8');
    for (const m of text.matchAll(/create\s+schema\s+(?:if\s+not\s+exists\s+)?"?([a-z_]\w*)/gi))
      names.add(String(m[1]).toLowerCase());
  }
  return [...names].sort();
}

describe('the schemas a capture leaves out', () => {
  it('are the ones test files make', () => {
    for (const name of [
      `${SCRATCH_QUEUE_PREFIX}1798087224_0a1b2c3d`,
      'meta_t_0a1b2c3d',
      't_0a1b2c3d',
      'meta_td_0a1b2c3d',
      't_rstguards_0a1b2c3d4e',
      'tenant_selftest',
    ])
      expect(left(name), name).toBe(true);
  });

  it('are none of the product, and none of an unknown name', () => {
    const product = productSchemas();
    expect(product).toEqual(expect.arrayContaining(['tenant', 'platform', 'jobs', 'pgboss']));
    expect(product.filter((name) => left(name))).toEqual([]);
    for (const name of ['pgboss_v2', 'pgboss_t', 'tenant_part', 't_records', 'meta_t_new', 'other'])
      expect(left(name), name).toBe(false);
  });

  it('mean the same to pg_dump, whose patterns read . * ? and $ in another way', () => {
    for (const p of PER_TEST_SCHEMAS) expect(p, p).not.toMatch(/[.*?$"\\A-Z]/);
  });

  it('do not take the schema a caller asks to keep, and still take the others', () => {
    const own = excludedSchemas(['t_rstguards_0a1b2c3d4e']);
    expect(left('t_rstguards_0a1b2c3d4e', own)).toBe(false);
    expect(own).toHaveLength(PER_TEST_SCHEMAS.length - 1);
    expect(excludedSchemas()).toEqual([...PER_TEST_SCHEMAS]);
  });
});
