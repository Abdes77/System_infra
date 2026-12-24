// What a measuring process can read, by number: the damaged copies of a seed, the cases, or the
// stand-in readers.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_READ_LIMITS, readSource } from '../../src/index.ts';
import type { Case, Reader, WrittenCase } from '../cases/case.ts';
import { groupNames, groupOf, type Side } from '../cases/index.ts';
import { runCase } from '../cases/run.ts';
import { damagedCopy } from './damaged.ts';
import { shapeFault } from './shape.ts';
import { STAND_INS, type StandIn } from './stand-ins.ts';

/** The targets of KIMP10, for a file without ceilings of its own. */
export const MOST_MS = 5_000;
export const MOST_MB = 512;

export interface Input {
  readonly name: string;
  readonly maxMs: number;
  readonly maxPeakMb: number;
  readonly reader: Reader;
  /** Has `reader`, or what measures it, read the input once: what is wrong with the answer, or `null`. */
  check(reader: Reader): Promise<string | null>;
}

const checkShape = async (reader: Reader, input: Parameters<Reader>[0]) =>
  shapeFault(await reader(input), DEFAULT_READ_LIMITS);

const ceilings = ({
  maxMs = MOST_MS,
  maxPeakMb = MOST_MB,
}: Partial<Pick<Input, 'maxMs' | 'maxPeakMb'>>) => ({
  maxMs,
  maxPeakMb,
});

async function damagedInput(seed: number, n: number): Promise<Input> {
  const { name, fileName, bytes } = await damagedCopy(seed, n);
  return {
    name: `seed ${seed}, number ${n}, ${name}`,
    ...ceilings({}),
    reader: readSource,
    check: (reader) => checkShape(reader, { bytes, fileName }),
  };
}

/** Where `write-heavy.ts` puts the inputs of written cases. */
export const HEAVY = fileURLToPath(new URL('../../../../.tmp/timpr-heavy/', import.meta.url));

export interface CaseInput extends Input {
  readonly side: Side;
  /** Too large to be held beside its reader: its bytes come from a file, and it is read alone. */
  readonly isWritten: boolean;
}

function caseInput(
  group: (typeof groupNames)[number],
  side: Side,
  c: Case | WrittenCase,
): CaseInput {
  const isWritten = 'write' in c;
  const bytes = () => {
    if (!isWritten) return c.bytes();
    const path = `${HEAVY}${c.id}.bin`;
    if (!existsSync(path))
      throw new Error(`run "node test/damage/write-heavy.ts" first: no ${path}`);
    return new Uint8Array(readFileSync(path));
  };
  return {
    name: `${group} ${side} ${c.id}`,
    side,
    isWritten,
    ...ceilings(c),
    reader: groupOf(group).reader ?? readSource,
    check: (reader) => runCase({ ...c, bytes }, reader),
  };
}

/** Every case of every group, the written ones last. Low ceilings come before others raise the peak. */
export const CASES: readonly CaseInput[] = groupNames
  .flatMap((group) =>
    (['fixed', 'hostile'] as const).flatMap((side) =>
      groupOf(group)[side].map((c) => caseInput(group, side, c)),
    ),
  )
  .sort((a, b) => Number(a.isWritten) - Number(b.isWritten) || a.maxPeakMb - b.maxPeakMb);

const standIns = Object.entries<StandIn>(STAND_INS).map(
  ([name, standIn]): Input => ({
    name,
    ...ceilings(standIn),
    reader: standIn.reader,
    check: (reader) => checkShape(reader, { bytes: new Uint8Array() }),
  }),
);

/** `what`: `cases`, `stand-ins` or a seed. */
export async function inputOf(what: string, n: number): Promise<Input> {
  if (/^\d+$/.test(what)) return damagedInput(Number(what), n);
  const input = { cases: CASES, 'stand-ins': standIns }[what]?.[n];
  if (!input) throw new Error(`no input ${what} ${n}`);
  return input;
}
export const STAND_IN_COUNT = standIns.length;
