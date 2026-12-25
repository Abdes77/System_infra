// KIP1 of part 48: broken industry packs accepted and good ones refused. The broken ones are the
// 200 of `packs/broken.mjs`, the good ones the packs of the repository.
import {
  checkPack,
  createPackRegistry,
  PACKS,
  PackRegistryError,
  SECTIONS,
  WORDS,
} from '../../../packages/industry-packs/src/index.ts';
import { checkPackWith, demo } from '../../../packages/industry-packs/src/testing.ts';
import { brokenPacks } from './packs/broken.mjs';

export const id = 'KIP1';
export const track = 'TIP1';
export const title = 'Broken packs accepted and good ones refused';
export const figures = [
  { key: 'accepted', says: 'broken packs accepted of 200', atMost: 0 },
  { key: 'refused', says: 'good packs refused', atMost: 0 },
  { key: 'wrongReason', says: 'refused with another answer than expected', atMost: 0 },
];

const WANTED = 200;
const REQUIRED_PACKS = ['vehicles', 'boats', 'services'];
const known = { words: WORDS, sections: { ...SECTIONS, demo } };

export const checks = {
  checkPack,
  checkPackWith: (input, before, refs) => checkPackWith(known, input, before, refs),
};

const pairsOf = (issues) => JSON.stringify(issues.map(({ path, code }) => [path, code]));

/** Whether the good pack at `index` passes alone and against itself. */
function passes(check, pack) {
  try {
    return check(pack).length === 0 && check(pack, pack).length === 0;
  } catch {
    return false;
  }
}

/** The indexes of the packs the registry refuses, all of them judged in one call. */
function refusedByRegistry(packs) {
  try {
    createPackRegistry(packs);
    return [];
  } catch (error) {
    if (!(error instanceof PackRegistryError)) return packs.map((_, i) => i);
    const names = new Set(error.issues.map((issue) => issue.pack));
    return packs.flatMap((pack, i) => (names.has(pack?.key) || names.has(`#${i}`) ? [i] : []));
  }
}

/** `values` of the figure and, in words, every miss. */
export function judgePacks(checks, entries, packs) {
  const values = { accepted: 0, refused: 0, wrongReason: 0 };
  const misses = [];
  for (const { name, from, pack, before, refs, issues } of entries) {
    const check = from === 'attempts' ? checks.checkPackWith : checks.checkPack;
    let found;
    try {
      found = check(pack, before, refs);
      if (found.length === 0) {
        values.accepted += 1;
        misses.push(`accepted: ${name}`);
      } else if (pairsOf(found) !== pairsOf(issues)) {
        values.wrongReason += 1;
        misses.push(`wrong reason: ${name}: ${pairsOf(found)}, expected ${pairsOf(issues)}`);
      }
    } catch (error) {
      values.accepted += 1;
      misses.push(`accepted (threw ${error?.message}): ${name}`);
    }
  }
  const refused = new Set(refusedByRegistry(packs));
  for (const [i, pack] of packs.entries()) {
    if (!passes(checks.checkPack, pack)) refused.add(i);
  }
  values.refused = refused.size;
  for (const i of refused) misses.push(`good pack refused: ${packs[i]?.key ?? `#${i}`}`);
  return { values, misses };
}

export async function measure() {
  const entries = brokenPacks();
  if (entries.length !== WANTED) {
    throw new Error(`${entries.length} broken packs instead of ${WANTED}`);
  }
  const keys = PACKS.map((pack) => pack?.key);
  const absent = REQUIRED_PACKS.filter((key) => !keys.includes(key));
  if (absent.length > 0) throw new Error(`PACKS lacks ${absent.join(', ')}`);
  const { values, misses } = judgePacks(checks, entries, PACKS);
  const counts = ['attempts', ...REQUIRED_PACKS]
    .map((from) => `${entries.filter((entry) => entry.from === from).length} from ${from}`)
    .join(', ');
  const detail = [`${counts}; ${PACKS.length} good packs`, ...misses.slice(0, 5)].join('; ');
  return { values, detail };
}
