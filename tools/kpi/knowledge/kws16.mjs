// KWS16, reading a business: name, address, phone, e-mail, hours, main colour and logo of the
// recorded websites of packages/server/test/knowledge/kws16/, read by the real jobs and compared
// with what a person reads there. The value is the right share in per cent; a wrong value weighs
// more than a missing one, so its share has a target of its own.
//
// The test counts and writes the counts to the file KWS16_COUNTS names. It fails only when the
// measuring breaks, which is no reading here: this throws. Folders `holdout-…` stand beside the
// measure in `detail` and in no target.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { measureSuite } from '../knowledge.mjs';
import { repoRoot } from '../lib.mjs';
import { defaultRun } from '../suite.mjs';

export const id = 'KWS16';
export const RIGHT = 90;
export const WRONG = 2;
export const target = `right values >= ${RIGHT} % of those asked, wrong values <= ${WRONG} % of those given`;
export const SUITE = 'packages/server/test/knowledge/kws16.test.ts';
export const SITES = join(repoRoot, 'packages', 'server', 'test', 'knowledge', 'kws16');

/** The number of folders of both groups. */
export function siteFolders(dir = SITES) {
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const holdout = names.filter((name) => name.startsWith('holdout-')).length;
  return { measure: names.length - holdout, holdout };
}

const share = (part, of) => (of === 0 ? 0 : (100 * part) / of);
const one = (value) => Math.round(value * 10) / 10;
const line = ({ sites, asked, given, right, missing, wrong }) =>
  `${sites} sites: ${right} of ${asked} right (${one(share(right, asked))} %), ` +
  `${wrong} of ${given} given wrong (${one(share(wrong, given))} %), ${missing} missing`;

/** The reading of the counts the test wrote; fewer sites than folders is none. */
export function readingOf(counts, folders) {
  for (const group of ['measure', 'holdout']) {
    const sites = counts?.[group]?.sites;
    if (typeof sites !== 'number' || sites < folders[group]) {
      throw new Error(`KWS16: ${sites ?? 'no'} of ${folders[group]} sites counted (${group})`);
    }
  }
  const { measure, holdout } = counts;
  if (!(measure.asked > 0)) throw new Error('KWS16: no value was asked');
  const right = share(measure.right, measure.asked);
  const wrong = share(measure.wrong, measure.given);
  return {
    value: one(right),
    pass: right >= RIGHT && wrong <= WRONG,
    detail: `${line(measure)}; holdout: ${holdout.sites === 0 ? 'none yet' : line(holdout)}`,
  };
}

/** Prints each missing and each wrong value. `run`, `dir` and `log` are seams for the tests. */
export async function measure({ run = defaultRun, dir = SITES, log = console.log } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'kws16-'));
  const file = join(folder, 'counts.json');
  const before = process.env.KWS16_COUNTS;
  process.env.KWS16_COUNTS = file;
  try {
    // It throws when a case did not run or the run failed outside its cases.
    const { value: failed, detail } = measureSuite([SUITE], { minCases: 1, run });
    if (failed > 0) throw new Error(`KWS16: ${detail}`);
    if (!existsSync(file)) throw new Error('KWS16: the test wrote no counts');
    const counts = JSON.parse(readFileSync(file, 'utf8'));
    const reading = readingOf(counts, siteFolders(dir));
    log(counts.text);
    return reading;
  } finally {
    if (before === undefined) delete process.env.KWS16_COUNTS;
    else process.env.KWS16_COUNTS = before;
    rmSync(folder, { recursive: true, force: true });
  }
}
