// @vitest-environment node
// Named histories of tests, played with the real functions: no event may break a rule of design 5.7. They are the shortest
// ones that show a planted fault of KTB6, and every history in which the proof once found a broken rule (`fault` null;
// `node tools/kpi/experiment-rules.mjs --only KTB6` adds those). The engine and the judge are the ones of the proof.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FAULTS } from '../../../tools/kpi/experiment-rules/faults.mjs';
import { PARTS, play } from '../../../tools/kpi/experiment-rules/histories.mjs';

interface Named {
  name: string;
  fault: keyof typeof FAULTS | null;
  rule: number;
  events: { type: string }[];
}

const histories: Named[] = JSON.parse(
  readFileSync(new URL('./histories.json', import.meta.url), 'utf8'),
);

describe('named histories', () => {
  it('have names of their own, and one for each planted fault', () => {
    expect(new Set(histories.map(({ name }) => name)).size).toBe(histories.length);
    const faults = histories.flatMap(({ fault }) => fault ?? []);
    expect(faults.sort()).toEqual(Object.keys(FAULTS).sort());
  });

  it.each(histories)('$name: no rule is broken', ({ events }) => {
    expect(play(events)).toBeNull();
  });

  it.each(histories.filter(({ fault }) => fault !== null))(
    '$name: planted, rule $rule is broken',
    ({ fault, rule, events }) => {
      const { plant } = FAULTS[fault as keyof typeof FAULTS];
      expect(play(events, plant(PARTS))).toMatchObject({ rule });
      // Nothing in it can be left out.
      for (let i = 0; i < events.length; i += 1) {
        expect(play(events.toSpliced(i, 1), plant(PARTS))?.rule).not.toBe(rule);
      }
    },
  );
});
