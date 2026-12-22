// The cases of gate.ts against an implementation given as an argument, called only inside `it`:
// see keys.ts beside this file.
import { describe, expect, it } from 'vitest';
import type { GateAnswer, GateCounts, GateFacts } from '../../../../src/intake/decide/types.ts';
import { GATE_CASES } from '../cases/gate.ts';

export interface Gate {
  judgeRun(counts: GateCounts, facts: GateFacts): GateAnswer;
}

export function gateSuite({ judgeRun }: Gate): void {
  describe('Q40.611 judgeRun', () => {
    for (const { name, objects, openHolds = 0, answer } of GATE_CASES) {
      it(name, () => {
        const facts = Object.freeze({ openHolds });
        // The order of the objects changes nothing; the function has no business changing them.
        for (const list of [objects, [...objects].reverse()]) {
          const counts = Object.freeze({
            objects: Object.freeze(list.map((o) => Object.freeze({ ...o }))),
          });
          expect(judgeRun(counts, facts)).toEqual(answer);
        }
      });
    }
  });
}
