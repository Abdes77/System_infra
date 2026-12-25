// tools/deploy/regions.mjs (docs/design/part-31.md 2.8): on a temporary copy of the two vercel.json
// files, a hosting region rewrites only their `regions` line and nothing else; a region that is not
// three lowercase letters and a digit exits 2 and changes nothing. The committed files keep `fra1`.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runRegions, VERCEL_FILES, withRegion } from '../regions.mjs';

const repo = join(import.meta.dirname, '../../..');
const folders: string[] = [];
afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});

/** A temporary root with copies of both vercel.json files and one other file beside them. */
function copy(): string {
  const root = mkdtempSync(join(tmpdir(), 'deploy-regions-'));
  folders.push(root);
  for (const file of VERCEL_FILES) {
    mkdirSync(join(root, file, '..'), { recursive: true });
    copyFileSync(join(repo, file), join(root, file));
  }
  writeFileSync(join(root, 'apps/client/other.json'), '{ "regions": ["fra1"] }\n');
  return root;
}

const read = (root: string, file: string) => readFileSync(join(root, file), 'utf8');

describe('tools/deploy/regions.mjs', () => {
  it('lhr1 rewrites the regions of both files and nothing else', () => {
    const root = copy();
    const lines: string[] = [];
    expect(runRegions(['--region', 'lhr1', '--root', root], (l: string) => lines.push(l))).toBe(0);
    for (const file of VERCEL_FILES) {
      const before = read(repo, file).split('\n');
      const after = read(root, file).split('\n');
      expect(after).toHaveLength(before.length);
      const changed = after.flatMap((line, i) => (line === before[i] ? [] : [[before[i], line]]));
      expect(changed).toEqual([['  "regions": ["fra1"],', '  "regions": ["lhr1"],']]);
      expect(JSON.parse(read(root, file)).regions).toEqual(['lhr1']);
    }
    expect(read(root, 'apps/client/other.json')).toBe('{ "regions": ["fra1"] }\n');
    expect(lines).toEqual([
      'regions: apps/client/vercel.json now deploys its functions in lhr1',
      'regions: apps/admin/vercel.json now deploys its functions in lhr1',
    ]);
  });

  for (const region of ['LHR1', 'lhr', 'lhr12', 'lh1x']) {
    it(`refuses ${region} with exit 2 and changes nothing`, () => {
      const root = copy();
      const lines: string[] = [];
      expect(runRegions(['--region', region, '--root', root], (l: string) => lines.push(l))).toBe(
        2,
      );
      expect(lines[0]).toMatch(/is not a hosting region: three lowercase letters and a digit/);
      for (const file of VERCEL_FILES) expect(read(root, file)).toBe(read(repo, file));
    });
  }

  it('exits 2 for a missing region or an unknown option, 1 for a missing file', () => {
    expect(runRegions([], () => {})).toBe(2);
    expect(runRegions(['--region'], () => {})).toBe(2);
    expect(runRegions(['--region', 'lhr1', '--force'], () => {})).toBe(2);
    const root = copy();
    rmSync(join(root, 'apps/admin/vercel.json'));
    expect(runRegions(['--region', 'lhr1', '--root', root], () => {})).toBe(1);
    // The first file is not changed either when the second cannot be.
    expect(read(root, 'apps/client/vercel.json')).toBe(read(repo, 'apps/client/vercel.json'));
  });

  it('refuses a file whose regions list is not the one top-level list', () => {
    expect(() => withRegion('{ "a": 1 }', 'lhr1', 'x.json')).toThrow(/has no "regions" list/);
    expect(() =>
      withRegion('{ "regions": ["fra1"], "b": { "regions": ["fra1"] } }', 'lhr1', 'x.json'),
    ).toThrow(/2 "regions" lists, not one/);
    expect(() =>
      withRegion('{ "b": { "regions": ["fra1"] }, "regions": [] }', 'lhr1', 'x.json'),
    ).toThrow(/2 "regions" lists/);
    expect(
      withRegion('{\n  "regions": [\n    "fra1",\n    "cdg1"\n  ]\n}\n', 'arn1', 'x.json'),
    ).toBe('{\n  "regions": ["arn1"]\n}\n');
  });

  it('as a command: exit 2 for LHR1, exit 0 for lhr1', () => {
    const root = copy();
    const script = join(repo, 'tools/deploy/regions.mjs');
    let status = 0;
    try {
      execFileSync(process.execPath, [script, '--region', 'LHR1', '--root', root], {
        stdio: 'pipe',
      });
    } catch (e) {
      status = (e as { status: number }).status;
    }
    expect(status).toBe(2);
    execFileSync(process.execPath, [script, '--region=lhr1', `--root=${root}`], { stdio: 'pipe' });
    for (const file of VERCEL_FILES) expect(JSON.parse(read(root, file)).regions).toEqual(['lhr1']);
  });
});
