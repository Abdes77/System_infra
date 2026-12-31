import { describe, expect, it } from 'vitest';
import { withoutChance } from './without-ids.ts';

// The search of the tests that say a short number is nowhere in an answer
// (`procedures/number-pattern-access.test.ts` and others): it must find a planted number in every
// place that is no id and no fraction of a second.
const ID = '01a2c1cf-b726-7736-aee0-8141b72019f6';
const TIME = '2026-12-29T16:13:09.201Z';

describe('withoutChance', () => {
  it.each<[string, unknown]>([
    ['a number', 2019],
    ['a text', '2019'],
    ['a date', '2019-07-04'],
    ['a date answered as a time', '2019-07-04T00:00:00.000Z'],
    ['a pattern number', 'INV-2019-07-0001'],
    ['in a list', [1, [2019]]],
    ['a key', { 2019: null }],
    ['in a longer number', '9201900'],
    ['after an id', `${ID}2019`],
    ['before an id', `2019${ID}`],
    ['between two ids', `${ID}|2019|${ID}`],
    ['the end of an id alone', 'aee0-8141b72019f6'],
    ['after a time', `${TIME} 2019`],
    ['before a time', `2019 ${TIME}`],
  ])('leaves a planted 2019: %s', (_, leak) => {
    expect(withoutChance(JSON.stringify(leak))).toContain('2019');
    const answer = { rows: [{ id: ID, updatedAt: TIME, values: { [ID]: leak } }] };
    expect(withoutChance(JSON.stringify(answer))).toContain('2019');
  });

  it.each<[string, unknown]>([
    ['an id', ID],
    ['an id in capitals', ID.toUpperCase()],
    ['an id as a key', { [ID]: [ID] }],
    ['the fraction of a second', '2026-12-29T16:13:09.720193Z'],
    ['the fraction as PostgreSQL writes it', '2026-12-29 16:13:09.720193+00'],
  ])('takes out a 2019 that is chance: %s', (_, chance) => {
    expect(JSON.stringify(chance)).toContain('2019');
    expect(withoutChance(JSON.stringify(chance))).not.toContain('2019');
  });
});
