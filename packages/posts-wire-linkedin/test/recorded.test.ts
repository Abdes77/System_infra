// @vitest-environment node
// The KPI TPO11-K1: every request and notice of the package against what LinkedIn's pages show. The cases
// are made by `recorded/run.ts`; `recorded/open.json` names exactly what no step has built yet.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { filesOf, RECORDED } from './recorded/files.ts';
import { KEYS } from './recorded/keys.ts';
import { REQUESTS } from './recorded/requests.ts';
import { type Case, casesOf } from './recorded/run.ts';

const byKey = KEYS.flatMap((key) => {
  const entry = REQUESTS[key];
  return entry === undefined ? [] : [casesOf(key, entry, filesOf(key))];
});

for (const { name, run } of byKey.flat()) it(name, run);

it('open.json holds exactly the keys that are not built', () => {
  const open: unknown = JSON.parse(readFileSync(join(RECORDED, 'open.json'), 'utf8'));
  const missing = KEYS.filter((key) => REQUESTS[key] === undefined);
  expect([...(open as string[])].sort()).toEqual([...missing].sort());
});

it('every folder of recorded answers belongs to a key that is judged', () => {
  const folders = readdirSync(RECORDED, { withFileTypes: true }).filter((f) => f.isDirectory());
  expect(folders.map((f) => f.name).filter((name) => !Object.hasOwn(REQUESTS, name))).toEqual([]);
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
  console.log(`TPO11-K1 recorded answers: ${whole} of ${KEYS.length}`);
  expect(whole).toBe(byKey.length);
});
