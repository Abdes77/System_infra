// What the LinkedIn binding must do, as data (TADL2S01): one file per subject in `cases/`, worked
// out from the spec before the code. A step asks for its part by its own id. A later step that finds
// a hole adds `cases/more-<its id>.json`; every file of the folder is read.
import { readdirSync, readFileSync } from 'node:fs';

export type Case = Readonly<{
  /** `<file>-<n>` */
  id: string;
  /** The first step of the plan that can run it. */
  step: string;
  /** The requirement it comes from. */
  from: string;
  title: string;
  /** What each member means stands in `about` of the file. */
  given: Readonly<Record<string, unknown>>;
  expect: Readonly<Record<string, unknown>>;
}>;

/** The operations beside `wire.operations` (Q41.1586). */
export const EXTRAS = [
  'readState',
  'setRun',
  'deleteDraft',
  'setGroupTotal',
  'imageState',
  'tieConversion',
  'pageNames',
] as const;

const FOLDER = new URL('./cases/', import.meta.url);

/** The cases of one file, by its name without `.json`. */
export function casesOf(file: string): Case[] {
  const { cases }: { cases: Case[] } = JSON.parse(
    readFileSync(new URL(`${file}.json`, FOLDER), 'utf8'),
  );
  if (cases.length === 0) throw new Error(`cases/${file}.json holds no case`);
  return cases;
}

/** The cases of all files that name this step. */
export function casesFor(step: string): Case[] {
  const files = readdirSync(FOLDER).filter((name) => name.endsWith('.json'));
  const found = files
    .sort()
    .flatMap((name) => casesOf(name.slice(0, -'.json'.length)))
    .filter((one) => one.step === step);
  if (found.length === 0) throw new Error(`No case names the step ${step}`);
  return found;
}
