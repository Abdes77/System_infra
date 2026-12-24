// Readers that do what no reader may, one for each way to fail, to prove that the measuring notices
// it. In between stand good ones, since a fault may not be counted against the file after it.
import { writeSync } from 'node:fs';
import type { ReadResult } from '../../src/index.ts';
import type { Reader } from '../cases/case.ts';

const RIGHT: ReadResult = {
  ok: true,
  bundle: { kind: 'csv', tables: [{ name: 't', columns: ['a'], rows: [['1']] }] },
  notices: [],
};
const MB = 1_048_576;
/** Kept until the process ends; written to, since memory that was only asked for is not used. */
const held: unknown[] = [];

const busyFor = (ms: number) => {
  const end = performance.now() + ms;
  while (performance.now() < end);
};

const fillHeap = () => {
  for (let i = 0; i < 600; i++) held.push(new Array(MB / 8).fill(i + 0.5));
};
/** Whether `worker.ts` was started for one input: its arguments are what, from and to. */
const isAlone = () => Number(process.argv[4]) - Number(process.argv[3]) === 1;

export interface StandIn {
  reader: Reader;
  maxMs?: number;
  maxPeakMb?: number;
}

export const STAND_INS = {
  'right first': { reader: async () => RIGHT },
  'loops for ever': {
    reader: async () => {
      for (;;);
    },
  },
  'right after a loop': { reader: async () => RIGHT },
  'holds 600 MB of objects': {
    reader: async () => {
      fillHeap();
      return RIGHT;
    },
  },
  'holds 600 MB outside the heap': {
    reader: async () => {
      held.push(Buffer.alloc(600 * MB, 1));
      return RIGHT;
    },
  },
  'holds 300 MB, as it may': {
    reader: async () => {
      held.push(Buffer.alloc(300 * MB, 1));
      return RIGHT;
    },
  },
  'right and small after 300 MB of another': { reader: async () => RIGHT, maxPeakMb: 200 },
  'right, over its memory': {
    reader: async () => {
      held.push(Buffer.alloc(300 * MB, 1));
      return RIGHT;
    },
    maxPeakMb: 200,
  },
  'right, over its time': {
    reader: async () => {
      busyFor(300);
      return RIGHT;
    },
    maxMs: 200,
  },
  throws: {
    reader: async () => {
      throw new TypeError('from a package');
    },
  },
  'throws after it answered': {
    reader: async () => {
      setImmediate(() => {
        throw new Error('late');
      });
      return RIGHT;
    },
  },
  'leaves a rejected promise behind': {
    reader: async () => {
      void Promise.reject(new Error('unheard'));
      return RIGHT;
    },
  },
  'ends the process': { reader: async () => process.exit(0) },
  'gives a row too short': {
    reader: async () => ({
      ...RIGHT,
      bundle: { kind: 'csv', tables: [{ name: 't', columns: ['a', 'b'], rows: [['1']] }] },
    }),
  },
  'right last': { reader: async () => RIGHT },
  // Every process holds more than 1 MB, so this one is read once more by itself.
  'loops when it is read alone': {
    reader: async () => {
      while (isAlone());
      return RIGHT;
    },
    maxPeakMb: 1,
  },
  'right in between': { reader: async () => RIGHT },
  'fills the heap when it is read alone': {
    reader: async () => {
      if (isAlone()) fillHeap();
      else held.push(Buffer.alloc(600 * MB, 1));
      return RIGHT;
    },
  },
  // As a process whose memory the system still writes to a file: what it died of is said already.
  'is long in dying of a full heap': {
    reader: async () => {
      writeSync(
        2,
        'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n',
      );
      for (;;);
    },
  },
  // The last of its process: no other read follows that could hear it.
  'throws a while after it answered': {
    reader: async () => {
      setTimeout(() => {
        throw new Error('too late');
      }, 5);
      return RIGHT;
    },
  },
} satisfies Record<string, StandIn>;
