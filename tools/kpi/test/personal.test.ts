// The runner of the KPIs of the personal layer (tools/kpi/personal.mjs), on a repository of the
// test's own with measures made for the case. No real measure runs here.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readKpi } from '../lib.mjs';
import { runPersonal, sourcesHash } from '../personal.mjs';

let root = '';
let said: string[] = [];
let failed: string[] = [];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kpi-personal-'));
  said = [];
  failed = [];
  put('autobuild/state.json', JSON.stringify({ current: { id: 'TUP5S99' } }));
  mkdirSync(join(root, 'docs'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function put(path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}
/** A file of the folder; the body of `measure` also notes that it ran. */
function measure(id: string, body: string, file = `${id.toLowerCase()}.mjs`): void {
  put(
    `tools/kpi/personal/${file}`,
    `import { appendFileSync } from 'node:fs';
export const id = '${id}';
export const target = 'target of ${id}';
export async function measure() {
  appendFileSync(${JSON.stringify(join(root, 'ran'))}, 'start ${id}\\n');
  await new Promise((resolve) => setTimeout(resolve, 5));
  appendFileSync(${JSON.stringify(join(root, 'ran'))}, 'end ${id}\\n');
  ${body}
}
`,
  );
}
const run = (...argv: string[]) =>
  runPersonal({
    argv,
    root,
    log: (line: string) => said.push(line),
    fail: (line: string) => failed.push(line),
  });
const text = (path: string) =>
  existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : '';
const ran = () => text('ran').split('\n').filter(Boolean);
const rows = () =>
  text('docs/KPI_LOG.md')
    .split('\n')
    .filter((line) => line.includes('KUP'));

const HIT = `return { value: 2, pass: true, detail: 'p95 2 ms' };`;
const MISS = `return { value: 9, pass: false, detail: 'p95 9 ms | of 300' };`;

describe('tools/kpi/personal.mjs', () => {
  it('kpi personal: every measure in turn, its reading and its row with the step and the sources', async () => {
    measure('KUP7', MISS);
    measure('KUP4', HIT);
    // A helper of the measures is no measure.
    put('tools/kpi/personal/shared.mjs', 'export const p95 = () => 1;\n');
    put('tools/kpi/personal/worker.ts', 'throw new Error("not loaded");\n');
    expect(await run()).toBe(0);
    expect(failed).toEqual([]);
    expect(ran()).toEqual(['start KUP4', 'end KUP4', 'start KUP7', 'end KUP7']);
    const sources = `sources ${sourcesHash(root)}`;
    expect(sources).toMatch(/^sources [0-9a-f]{16}$/);
    expect(readKpi(root)).toEqual({
      KUP4: { value: 2, target: 'target of KUP4', pass: true, detail: `p95 2 ms; ${sources}` },
      KUP7: {
        value: 9,
        target: 'target of KUP7',
        pass: false,
        detail: `p95 9 ms | of 300; ${sources}`,
      },
    });
    const day = new Date().toISOString().slice(0, 10);
    expect(rows().map((row) => row.replace(/^\| [0-9-]{10} /, `| ${day} `))).toEqual([
      `| ${day} | TUP5S99 | KUP4 | p95 2 ms; ${sources} | target met; target of KUP4 |`,
      `| ${day} | TUP5S99 | KUP7 | p95 9 ms / of 300; ${sources} | target missed; target of KUP7 |`,
    ]);
    expect(said).toHaveLength(2);
  });

  it('kpi personal --only: the ids named and no other; an unknown one measures nothing', async () => {
    measure('KUP4', HIT);
    measure('KUP7', HIT);
    measure('QUIET', HIT);
    expect(await run('--only', 'KUP7,QUIET')).toBe(0);
    expect(Object.keys(readKpi(root))).toEqual(['KUP7', 'QUIET']);
    rmSync(join(root, 'ran'));
    for (const argv of [
      ['--only', 'KUP4,KUP5'],
      ['--only', ''],
      ['--only'],
      ['--only', '../kup4'],
      ['--ony', 'KUP4'],
    ]) {
      expect(await run(...argv), argv.join(' ')).toBe(1);
    }
    expect(ran()).toEqual([]);
    expect(Object.keys(readKpi(root))).toEqual(['KUP7', 'QUIET']);
    expect(failed[0]).toBe('personal: unknown KPI "KUP5"; there are: KUP4, KUP7, QUIET');
  });

  it('kpi personal --gate: exits 1 when one misses, and still measures the rest', async () => {
    measure('KUP4', MISS);
    measure('KUP7', HIT);
    expect(await run('--gate')).toBe(1);
    expect(Object.keys(readKpi(root))).toEqual(['KUP4', 'KUP7']);
    expect(await run()).toBe(0);
    expect(await run('--only', 'KUP7', '--gate')).toBe(0);
    expect(await run('--gate', '--only', 'KUP4')).toBe(1);
  });

  it('kpi personal: a measure that throws or gives no reading records nothing and exits 1', async () => {
    measure('KUP1', `throw new Error('only 40 samples');`);
    measure('KUP2', `return { value: null, pass: true, detail: 'nothing seen' };`);
    measure('KUP3', `return { value: 1, detail: 'no verdict' };`);
    measure('KUP4', `return { value: 1, pass: true };`);
    measure('KUP5', '');
    measure('KUP7', HIT);
    expect(await run()).toBe(1);
    expect(Object.keys(readKpi(root))).toEqual(['KUP7']);
    expect(rows()).toHaveLength(1);
    expect(failed).toHaveLength(5);
    expect(failed[0]).toBe('KUP1: no reading, nothing recorded: only 40 samples');
  });

  it('kpi personal: nothing to measure exits 1, with and without --gate', async () => {
    expect(await run()).toBe(1);
    put('tools/kpi/personal/shared.mjs', 'export const p95 = () => 1;\n');
    expect(await run('--gate')).toBe(1);
    expect(existsSync(join(root, 'autobuild', 'kpi.json'))).toBe(false);
    expect(rows()).toEqual([]);
  });

  it('kpi personal: a file that is not named by its id, or is not whole, stops the run', async () => {
    measure('KUP4', HIT);
    measure('KUP7', HIT, 'kup8.mjs');
    expect(await run()).toBe(1);
    rmSync(join(root, 'tools/kpi/personal/kup8.mjs'));
    put('tools/kpi/personal/kup9.mjs', `export const id = 'KUP9';\nexport const target = 't';\n`);
    expect(await run('--only', 'KUP4')).toBe(1);
    expect(failed).toEqual([
      'personal: kup8.mjs says it is KUP7',
      'personal: kup9.mjs needs a target in words and a function measure',
    ]);
    expect(ran()).toEqual([]);
  });

  it('kpi personal sources: the hash of the listed files that exist, in the order of their paths', () => {
    const sha = (body: string) => createHash('sha256').update(body).digest('hex');
    const files = {
      'packages/config/src/personal/limits.ts': 'a',
      'packages/db/src/logs.ts': 'b',
      'packages/db/src/personal.ts': 'c',
      'packages/records/src/personal/person.ts': 'd',
      'packages/server/src/jobs/personal-sweep.ts': 'e',
      'packages/server/src/personal/deep/er.ts': 'f',
      'packages/server/src/personal/makers.ts': 'g',
      'packages/server/src/procedures/config.ts': 'h',
      'packages/server/src/procedures/me.ts': 'i',
      'tools/kpi/personal.mjs': 'j',
      'tools/kpi/personal/kup4.mjs': 'k',
    };
    // Written backwards: the order is that of the paths.
    for (const [path, body] of Object.entries(files).reverse()) put(path, body);
    const lines = (of: Record<string, string>) =>
      Object.entries(of).map(([path, body]) => `${path}\0${sha(body)}\n`);
    expect(sourcesHash(root)).toBe(sha(lines(files).join('')).slice(0, 16));
    // A file that is not listed changes nothing, each listed one does.
    const before = sourcesHash(root);
    put('packages/db/src/index.ts', 'x');
    expect(sourcesHash(root)).toBe(before);
    for (const path of Object.keys(files)) {
      put(path, 'changed');
      expect(sourcesHash(root), path).not.toBe(before);
      put(path, files[path as keyof typeof files]);
    }
    rmSync(join(root, 'packages/db/src/logs.ts'));
    const { 'packages/db/src/logs.ts': _gone, ...left } = files;
    expect(sourcesHash(root)).toBe(sha(lines(left).join('')).slice(0, 16));
  });
});
