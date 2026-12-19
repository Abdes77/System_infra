// The grounds of a chat answer (T13DS02, design part 13 §2.24): the ids of the records the tools
// returned, by type, distinct, at most 200 in all; one more sets `overflow`. Pure, no database.
import { describe, expect, it } from 'vitest';
import { collectGrounds } from '../../src/ai/grounds.ts';
import { MAX_GROUNDS } from '../../src/ai/history.ts';

const DEAL = 'type-deal';
const PERSON = 'type-person';
const rows = (typeId: string, from: number, count: number) =>
  Array.from({ length: count }, (_, at) => ({ typeId, id: `${typeId}-${from + at}` }));

describe('collectGrounds', () => {
  it('starts empty', () => {
    expect(collectGrounds().result()).toEqual({ grounds: {}, overflow: false });
  });

  it('keeps ids by type, distinct, in the order first read', () => {
    const g = collectGrounds();
    g.add([
      { typeId: DEAL, id: 'd2' },
      { typeId: PERSON, id: 'p1' },
      { typeId: DEAL, id: 'd1' },
    ]);
    g.add([
      { typeId: DEAL, id: 'd2' },
      { typeId: PERSON, id: 'p1' },
      { typeId: PERSON, id: 'p2' },
    ]);
    expect(g.result()).toEqual({
      grounds: { [DEAL]: ['d2', 'd1'], [PERSON]: ['p1', 'p2'] },
      overflow: false,
    });
  });

  it('keeps 200 ids in all and sets overflow on the 201st distinct id', () => {
    const g = collectGrounds();
    g.add(rows(DEAL, 0, 150));
    g.add(rows(PERSON, 0, 50));
    // Ids already kept never overflow.
    g.add(rows(DEAL, 0, 150));
    let read = g.result();
    expect(read.overflow).toBe(false);
    expect(Object.values(read.grounds).flat()).toHaveLength(MAX_GROUNDS);

    g.add(rows(PERSON, 50, 1));
    read = g.result();
    expect(read.overflow).toBe(true);
    expect(read.grounds[DEAL]).toHaveLength(150);
    expect(read.grounds[PERSON]).toHaveLength(50);
    expect(read.grounds[PERSON]).not.toContain(`${PERSON}-50`);
  });

  it('takes its own bound', () => {
    const g = collectGrounds(2);
    g.add(rows(DEAL, 0, 3));
    expect(g.result()).toEqual({ grounds: { [DEAL]: [`${DEAL}-0`, `${DEAL}-1`] }, overflow: true });
  });
});
