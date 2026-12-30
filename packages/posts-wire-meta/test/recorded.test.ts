// @vitest-environment node
// The KPI TPO10-K1: every request and notice of the package against what Meta's pages show. The cases are
// made by `recorded/run.ts`; `recorded/open.json` names exactly what no step has built yet.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { KEYS } from './recorded/keys.ts';
import { REQUESTS } from './recorded/requests.ts';
import { type Case, casesOf } from './recorded/run.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), 'recorded');

function filesOf(key: string): Record<string, string> {
  const dir = join(root, key);
  const names = existsSync(dir) ? readdirSync(dir) : [];
  return Object.fromEntries(names.map((name) => [name, readFileSync(join(dir, name), 'utf8')]));
}

const byKey = KEYS.flatMap((key) => {
  const entry = REQUESTS[key];
  return entry === undefined ? [] : [casesOf(key, entry, filesOf(key))];
});

for (const { name, run } of byKey.flat()) it(name, run);

it('open.json holds exactly the keys that are not built', () => {
  const open: unknown = JSON.parse(readFileSync(join(root, 'open.json'), 'utf8'));
  const missing = KEYS.filter((key) => REQUESTS[key] === undefined);
  expect([...(open as string[])].sort()).toEqual([...missing].sort());
});

it('every folder of recorded answers belongs to a key', () => {
  const folders = readdirSync(root, { withFileTypes: true }).filter((f) => f.isDirectory());
  expect(
    folders.map((f) => f.name).filter((name) => !(KEYS as readonly string[]).includes(name)),
  ).toEqual([]);
});

it('says how many keys hold', () => {
  const holds = ({ run }: Case) => {
    try {
      run();
      return true;
    } catch {
      return false;
    }
  };
  const whole = byKey.filter((cases) => cases.every(holds)).length;
  console.log(`TPO10-K1 recorded answers: ${whole} of ${KEYS.length}`);
  expect(whole).toBe(byKey.length);
});
