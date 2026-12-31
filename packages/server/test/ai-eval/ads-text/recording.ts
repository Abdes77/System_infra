// The recording of answers to the `firstTry` briefs of `ads.text` (autobuild/SPEC.md Q41.314). An
// agent that sees only the rendered request writes each answer; nobody edits one. A round is
//   .tmp/ads-text/round-<n>/prompts/<number>.txt   the requests, not committed
//   recorded/round-<n>/manifest.json               number, case id and SHA-256 of each request
//   recorded/round-<n>/<number>.json               the answers, as they were written
//
//   pnpm exec tsx --tsconfig packages/server/tsconfig.json \
//     packages/server/test/ai-eval/ads-text/recording.ts render --round <n>
//   … check --round <n> [--from <a> --to <b>]
//   … assemble --round <n>
//
// Exits 0, 1 when something is missing or does not agree, 2 for a bad argument.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { z } from 'zod';
import { adsTextAnswer, firstRequest } from '../../../src/ai/ads-text/prompt.ts';
import type { AdsTextInput } from '../../../src/ai/ads-text/types.ts';
import { ADS_TEXT_CASES_DIR, loadAdsTextCases, readAdsTextCases } from './case.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..');

export interface RecordingFolders {
  /** The case files. */
  cases: string;
  /** Holds `round-<n>/` with the manifest and the answers. */
  recorded: string;
  /** Holds `round-<n>/prompts/`. */
  rendered: string;
}

export const RECORDING_FOLDERS: RecordingFolders = {
  cases: ADS_TEXT_CASES_DIR,
  recorded: join(import.meta.dirname, 'recorded'),
  rendered: join(ROOT, '.tmp', 'ads-text'),
};

const MANIFEST = 'manifest.json';
const manifestSchema = z.strictObject({
  round: z.number().int().positive(),
  requests: z
    .array(
      z.strictObject({
        number: z.string().regex(/^\d{3}$/),
        id: z.string(),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
      }),
    )
    .min(1),
});
export type RecordingManifest = z.output<typeof manifestSchema>;

/** Something is missing or does not agree: the message is what the command prints. */
export class RecordingError extends Error {}
/** A bad argument. */
class UsageError extends Error {}

const numberOf = (position: number): string => String(position).padStart(3, '0');
const roundDir = (parent: string, round: number): string => join(parent, `round-${round}`);

/** The request as its recording agent reads it: all of what the model gets, and nothing else. */
export function requestText(input: AdsTextInput): string {
  const { system, messages, output } = firstRequest(input);
  return [
    '=== SYSTEM ===',
    system,
    '',
    '=== USER ===',
    ...messages.map(({ content }) => content),
    '',
    '=== ANSWER (JSON Schema) ===',
    JSON.stringify(z.toJSONSchema(output), null, 2),
    '',
  ].join('\n');
}

/** The requests of today's `firstTry` cases, numbered in the order of their ids. */
function currentRequests(casesDir: string) {
  return loadAdsTextCases(casesDir)
    .filter((c) => c.firstTry)
    .map((c, at) => {
      const text = requestText(c.input);
      const sha256 = createHash('sha256').update(text, 'utf8').digest('hex');
      return { text, entry: { number: numberOf(at + 1), id: c.id, sha256 } };
    });
}

/** The manifest that today's cases and prompt give. */
export function currentManifest(
  round: number,
  casesDir: string = RECORDING_FOLDERS.cases,
): RecordingManifest {
  return { round, requests: currentRequests(casesDir).map(({ entry }) => entry) };
}

export function readManifest(
  round: number,
  recorded: string = RECORDING_FOLDERS.recorded,
): RecordingManifest {
  const path = join(roundDir(recorded, round), MANIFEST);
  if (!existsSync(path)) throw new RecordingError(`round ${round} has no manifest`);
  const manifest = manifestSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  if (manifest.round !== round) {
    throw new RecordingError(`the manifest of round ${round} names round ${manifest.round}`);
  }
  return manifest;
}

/** The highest round that has a manifest. */
export function newestRound(recorded: string = RECORDING_FOLDERS.recorded): number {
  const rounds = readdirSync(recorded)
    .filter((name) => /^round-[1-9]\d*$/.test(name) && existsSync(join(recorded, name, MANIFEST)))
    .map((name) => Number(name.slice('round-'.length)));
  if (rounds.length === 0) throw new RecordingError('no round has a manifest');
  return Math.max(...rounds);
}

/** Throws unless the round was rendered from the requests as they are today. */
function assertCurrent(manifest: RecordingManifest, current: RecordingManifest): void {
  if (isDeepStrictEqual(manifest, current)) return;
  const wanted = new Map(current.requests.map((entry) => [entry.number, entry]));
  const recorded = new Map(manifest.requests.map((entry) => [entry.number, entry]));
  const numbers = [...new Set([...recorded.keys(), ...wanted.keys()])]
    .filter((number) => !isDeepStrictEqual(recorded.get(number), wanted.get(number)))
    .sort();
  throw new RecordingError(
    `the requests of round ${manifest.round} are not the ones in its manifest (${numbers.join(', ')}): start a new round`,
  );
}

/**
 * Writes the requests of a round, and its manifest when it has none yet. A round whose manifest
 * holds other requests throws, and nothing is written. Gives the number of requests.
 */
export function render(round: number, folders: RecordingFolders = RECORDING_FOLDERS): number {
  const requests = currentRequests(folders.cases);
  if (requests.length === 0) throw new RecordingError('there is no firstTry case');
  const current: RecordingManifest = { round, requests: requests.map(({ entry }) => entry) };
  const dir = roundDir(folders.recorded, round);
  if (existsSync(join(dir, MANIFEST))) {
    assertCurrent(readManifest(round, folders.recorded), current);
  } else {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, MANIFEST), `${JSON.stringify(current, null, 2)}\n`);
  }
  const prompts = join(roundDir(folders.rendered, round), 'prompts');
  rmSync(prompts, { recursive: true, force: true });
  mkdirSync(prompts, { recursive: true });
  for (const { text, entry } of requests) writeFileSync(join(prompts, `${entry.number}.txt`), text);
  return requests.length;
}

type Answer = { ok: true; answer: unknown } | { ok: false; problem: string };

/** One recorded answer as it was written; the shape is the one of the request's JSON Schema. */
export function readAnswer(
  round: number,
  number: string,
  recorded: string = RECORDING_FOLDERS.recorded,
): Answer {
  const path = join(roundDir(recorded, round), `${number}.json`);
  if (!existsSync(path)) return { ok: false, problem: 'missing' };
  let answer: unknown;
  try {
    answer = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { ok: false, problem: 'not JSON' };
  }
  const parsed = adsTextAnswer.safeParse(answer);
  // Zod drops a member the schema does not name; the JSON Schema of the request allows none.
  return parsed.success && isDeepStrictEqual(parsed.data, answer)
    ? { ok: true, answer }
    : { ok: false, problem: 'wrong shape' };
}

/**
 * What is wrong with the answers `from` to `to` of a round (all without them), one line each. The
 * recording agent reads these lines, so they say nothing about the texts or the rules.
 */
export function check(
  round: number,
  range: { from?: number; to?: number } = {},
  recorded: string = RECORDING_FOLDERS.recorded,
): string[] {
  const numbers = readManifest(round, recorded).requests.map(({ number }) => number);
  const { from = 1, to = numbers.length } = range;
  if (from < 1 || to > numbers.length || from > to) {
    throw new UsageError(`the numbers of round ${round} are 001 to ${numberOf(numbers.length)}`);
  }
  const problems: string[] = [];
  for (const number of numbers) {
    if (Number(number) < from || Number(number) > to) continue;
    const read = readAnswer(round, number, recorded);
    if (!read.ok) problems.push(`${number}: ${read.problem}`);
  }
  const known = new Set([MANIFEST, ...numbers.map((number) => `${number}.json`)]);
  for (const name of readdirSync(roundDir(recorded, round)).sort()) {
    if (!known.has(name)) problems.push(`${name}: not a number of this round`);
  }
  return problems;
}

/**
 * Writes each recorded answer of a complete round, unchanged, into its case as `standIn`. Gives the
 * paths of the cases.
 */
export function assemble(round: number, folders: RecordingFolders = RECORDING_FOLDERS): string[] {
  const manifest = readManifest(round, folders.recorded);
  assertCurrent(manifest, currentManifest(round, folders.cases));
  const problems = check(round, {}, folders.recorded);
  if (problems.length > 0) throw new RecordingError(problems.join('\n'));
  const paths = new Map(readAdsTextCases(folders.cases).map((c) => [c.case.id, c.path]));
  return manifest.requests.map(({ number, id }) => {
    const path = paths.get(id) as string;
    const read = readAnswer(round, number, folders.recorded);
    if (!read.ok) throw new RecordingError(`${number}: ${read.problem}`);
    const { standIn: _, expect, note, ...head } = JSON.parse(readFileSync(path, 'utf8'));
    const filled = { ...head, standIn: [{ object: read.answer }], expect, note };
    writeFileSync(path, `${JSON.stringify(filled, null, 2)}\n`);
    return path;
  });
}

/** Lint checks the format of JSON files; only white space changes. */
function format(paths: readonly string[]): void {
  const run = spawnSync('pnpm', ['exec', 'biome', 'format', '--write', ...paths], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (run.status !== 0) throw new RecordingError(`biome format failed: ${run.stderr}`);
}

/** A whole number above zero, with leading zeros or without. */
function positive(value: string | undefined, name: string): number {
  if (value === undefined || !/^0*[1-9]\d{0,3}$/.test(value)) {
    throw new UsageError(`--${name} takes a number from 1`);
  }
  return Number(value);
}

function readArgs(argv: string[]) {
  const string = { type: 'string' } as const;
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      options: { round: string, from: string, to: string },
    });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
}

/** Runs one command and gives the line it prints. */
export function runRecording(
  argv: string[],
  folders: RecordingFolders = RECORDING_FOLDERS,
): string {
  const { values, positionals } = readArgs(argv);
  const [command] = positionals;
  if (positionals.length !== 1 || !['render', 'check', 'assemble'].includes(command ?? '')) {
    throw new UsageError('name one of render, check, assemble');
  }
  const round = positive(values.round, 'round');
  if (command !== 'check' && (values.from !== undefined || values.to !== undefined)) {
    throw new UsageError('--from and --to are for check');
  }
  if (command === 'render') return `round ${round}: ${render(round, folders)} requests written`;
  if (command === 'assemble') {
    const paths = assemble(round, folders);
    format(paths);
    return `round ${round}: ${paths.length} answers written into their cases`;
  }
  const range = {
    ...(values.from !== undefined && { from: positive(values.from, 'from') }),
    ...(values.to !== undefined && { to: positive(values.to, 'to') }),
  };
  const problems = check(round, range, folders.recorded);
  if (problems.length > 0) throw new RecordingError(problems.join('\n'));
  return `round ${round}: all answers asked for are there`;
}

if (process.argv[1]?.endsWith('ads-text/recording.ts')) {
  try {
    console.log(runRecording(process.argv.slice(2)));
  } catch (error) {
    if (!(error instanceof RecordingError || error instanceof UsageError)) throw error;
    console.error(error.message);
    process.exitCode = error instanceof UsageError ? 2 : 1;
  }
}
