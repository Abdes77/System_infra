// KUP10: own pages opened after a right, a field or a record type was taken away, each answer
// judged, and the server's time of `personal.pages.get` (docs/design/part-47.md section 12). The
// pages, the taking away and the judge are those of packages/server/test/personal/pages-gen.ts;
// pages-child.ts runs them.
import { p95 } from '../jobs.mjs';
import { onDatabase, tenth } from './shared.mjs';

export const id = 'KUP10';
export const target =
  'right, field or type taken away between saving and opening, 500 generated pages: 0 parts outside present rights; personal.pages.get <= 150 ms at p95';

export const P95_MAX_MS = 150;
export const PAGES = 500;
export const FULL_CALLS = 100;
export const LEAST_HIDDEN = 300;
/** Five roles, a field gone and a record type gone (`ROUNDS` of pages-gen.ts). */
export const ROUND_COUNT = 7;
const SEED = 4710;

/**
 * The reading. `found`: what pages-child.ts counted, `rounds` the pages with something hidden by
 * round, `ms` the times of the generated pages and of the one full page. Throws when too little was
 * looked at.
 */
export function kup10Reading(found) {
  const { answers, hidden, empty, leaks, hiddenSorts, missing, failures, rounds, ms } = found;
  if (answers < PAGES) throw new Error(`${answers} answers judged, fewer than ${PAGES}`);
  if (hidden < LEAST_HIDDEN) {
    throw new Error(`${hidden} pages with something hidden, fewer than ${LEAST_HIDDEN}`);
  }
  const names = Object.keys(rounds);
  const blind = names.filter((name) => !(rounds[name] > 0));
  if (names.length < ROUND_COUNT || blind.length > 0) {
    throw new Error(
      `${names.length} rounds of ${ROUND_COUNT}, without anything hidden: ${blind.join(', ') || 'none'}`,
    );
  }
  if (ms.pages.length < PAGES || ms.full.length < FULL_CALLS) {
    throw new Error(
      `${ms.pages.length} and ${ms.full.length} timed calls, fewer than ${PAGES} and ${FULL_CALLS}`,
    );
  }
  // Each by itself: among 600 the hundred calls of the full page would hardly reach the p95.
  const small = p95(ms.pages);
  const full = p95(ms.full);
  const value = Math.max(small, full);
  const pass =
    leaks === 0 &&
    hiddenSorts === 0 &&
    missing === 0 &&
    failures.length === 0 &&
    value <= P95_MAX_MS;
  const detail =
    `${answers} answers judged (each page with the right away and back), ${hidden} pages with ` +
    `something hidden (${names.map((name) => `${name} ${rounds[name]}`).join(', ')}), ${empty} with ` +
    `nothing left: ${leaks} leaks, ${hiddenSorts} hidden sorts, ${missing} missing, ` +
    `${failures.length} failures${failures.length ? ` (first: ${failures[0]})` : ''}; ` +
    `personal.pages.get p95 ${tenth(small)} ms over ${ms.pages.length} generated pages, ` +
    `${tenth(full)} ms over ${ms.full.length} calls of a page of 12 blocks (at most ${P95_MAX_MS})`;
  return { value: tenth(value), pass, detail };
}

export const measure = () =>
  onDatabase(id, async ({ say, child }) => {
    const pages = child('pages-child.ts');
    say(`saving ${PAGES} pages, then opening each with its right taken away`);
    const found = await pages.ask('run', { pages: PAGES, full: FULL_CALLS, seed: SEED });
    for (const { line } of pages.notes.filter((n) => n.kind === 'stage')) say(line);
    say(`${found.answers} answers judged`);
    await pages.end();
    return kup10Reading(found);
  });
