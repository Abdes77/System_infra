// @vitest-environment node
// KIMP10 (autobuild/SPEC.md): every fixed and hostile file gives what its case says, and no damaged
// copy makes a read throw, take 5 s or take 512 MB. They are read by processes started for
// it (`damage/worker.ts`), so that a read that never ends or fills the memory is counted, not suffered.
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CASES, STAND_IN_COUNT } from './damage/inputs.ts';
import { kimp10 } from './damage/kimp10.ts';
import { inLanes, isGood, measure } from './damage/measure.ts';

/**
 * Not a longer time for a slow test: it starts some 40 processes and must live to report reads of 5 s
 * each. A read has its own 5 s, measured by `damage/measure.ts`; alone all of it takes 10 s.
 */
const PROCESSES_TIMEOUT = 120_000;

it(
  'KIMP10',
  async () => {
    const { figures, failures } = await kimp10();
    const { fixed, hostile, damaged } = figures;
    const file = new URL('../../../.tmp/timpr-kimp10.json', import.meta.url);
    mkdirSync(new URL('.', file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(figures)}\n`);
    console.log(
      [
        `KIMP10 fixed: ${fixed.passed} of ${fixed.total}`,
        `KIMP10 hostile: ${hostile.passed} of ${hostile.total}, ${hostile.overTime} over their time, ${hostile.overMemory} over their memory`,
        `KIMP10 damaged: ${damaged.files} files, ${damaged.exceptions} exceptions, ${damaged.overTime} over 5 s, ${damaged.overMemory} over 512 MB (slowest ${damaged.slowestMs} ms, peak ${damaged.peakMb} MB)`,
      ].join('\n'),
    );
    expect(failures).toEqual([]);
    expect(fixed.total + hostile.total).toBe(CASES.length);
    expect(fixed.passed).toBe(fixed.total);
    expect(hostile).toMatchObject({ passed: hostile.total, overTime: 0, overMemory: 0 });
    expect(damaged).toMatchObject({ files: 2_000, exceptions: 0, overTime: 0, overMemory: 0 });
  },
  PROCESSES_TIMEOUT,
);

describe('the measuring', () => {
  it(
    'counts each stand-in reader as what it is, and goes on behind it',
    async () => {
      // Killed sooner than a real reader, so that the test need not wait 5 s for the endless one.
      const half = Math.ceil(STAND_IN_COUNT / 2);
      const halves = await inLanes(2, [
        () => measure('stand-ins', 0, half, 2_000),
        () => measure('stand-ins', half, STAND_IN_COUNT, 2_000),
      ]);
      const readings = halves.flat();
      const judged = readings.map(({ name, isOverTime, isOverMemory, threw, wrong }) => [
        name,
        ...(isOverTime ? ['time'] : []),
        ...(isOverMemory ? ['memory'] : []),
        ...(threw !== undefined ? [threw] : []),
        ...(wrong !== undefined ? [wrong] : []),
      ]);
      expect(judged).toEqual([
        ['right first'],
        ['loops for ever', 'time'],
        ['right after a loop'],
        ['holds 600 MB of objects', 'memory'],
        ['holds 600 MB outside the heap', 'memory'],
        ['holds 300 MB, as it may'],
        ['right and small after 300 MB of another'],
        ['right, over its memory', 'memory'],
        ['right, over its time', 'time'],
        ['throws', 'TypeError: from a package'],
        ['throws after it answered', 'Error: late'],
        ['leaves a rejected promise behind', 'Error: unheard'],
        ['ends the process', 'the process ended by exit 0'],
        ['gives a row too short', 'a row of 1 cells'],
        ['right last'],
        ['loops when it is read alone', 'time'],
        ['right in between'],
        ['fills the heap when it is read alone', 'memory'],
        ['is long in dying of a full heap', 'memory'],
        ['throws a while after it answered', 'Error: too late'],
      ]);
      expect(readings.filter(isGood).map(({ name }) => name)).toEqual(
        judged.flatMap(([name, ...faults]) => (faults.length ? [] : [name])),
      );
      // The figure is of the file alone, not of the 300 MB before it.
      expect(readings[6]?.peakMb).toBeLessThan(200);
    },
    PROCESSES_TIMEOUT,
  );
});
