// @vitest-environment node
// KAD14: every fixture of Meta's pages against the operation it describes. Which operations are
// still open stands in `conformance/open.json`, and that list must be exactly true.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { metaAds } from '../src/dsa.ts';
import { metaInstagram } from '../src/instagram.ts';
import { metaLeadSubscription } from '../src/page-fields.ts';
import { manager, operations } from '../src/registry.ts';
import { type AnyOperations, EXTRA_EFFECTS, runConformance } from './conformance/run.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, 'fixtures');

function readTree(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) Object.assign(files, readTree(full));
    else files[relative(root, full).split(sep).join('/')] = readFileSync(full, 'utf8');
  }
  return files;
}

type Run = Parameters<typeof runConformance>;

const open: unknown = JSON.parse(readFileSync(join(here, 'conformance/open.json'), 'utf8'));
const files = existsSync(root) ? readTree(root) : {};

/** The fixtures of the extras go to their run; everything else, unknown folders too, to the other. */
const split = (all: Record<string, string>) => {
  const isExtra = ([path]: [string, string]) =>
    Object.hasOwn(EXTRA_EFFECTS, path.split('/')[0] ?? '');
  const entries = Object.entries(all);
  return {
    contract: Object.fromEntries(entries.filter((entry) => !isExtra(entry))),
    extras: Object.fromEntries(entries.filter(isExtra)),
  };
};

const contract = (mine: Run[1]) =>
  runConformance({ ...operations, ...manager } as AnyOperations, mine, open);
const extras = (mine: Run[1]) =>
  runConformance(
    { ...metaAds, ...metaInstagram, ...metaLeadSubscription } as AnyOperations,
    mine,
    { fixtures: [], code: [] },
    { effects: EXTRA_EFFECTS, label: 'KAD14 meta extras' },
  );

it('conformance: every fixture holds and open.json is exactly true', () => {
  const { problems, line } = contract(split(files).contract);
  console.log(line);
  expect(problems).toEqual([]);
  expect(line).toBe('KAD14 meta: 31 of 31 operations complete (100 %)');
});

it('conformance: every fixture of the extras holds', () => {
  const { problems, line } = extras(split(files).extras);
  console.log(line);
  expect(problems).toEqual([]);
  expect(line).toBe('KAD14 meta extras: 9 of 9 operations complete (100 %)');
});

it('conformance: a folder that belongs to neither run is a problem', () => {
  const stray = { ...files, 'readNothing/build.json': files['readDsaDefaults/build.json'] ?? '' };
  const parts = split(stray);
  expect([...contract(parts.contract).problems, ...extras(parts.extras).problems]).toEqual([
    'readNothing/build.json: not <operation>/<build|answer|error>[-<case>].json',
  ]);
});
