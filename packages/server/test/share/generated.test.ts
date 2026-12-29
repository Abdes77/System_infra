// The generated proof that a shared link shows only what its viewer may see (track TAS5, step
// TAS5S13r): 5,000 pairs of a stored screen and a viewer, opened by `openShared` and judged by
// tables written by hand (`viewers.ts`). All of them run always: they take seconds.
//
// The 5,000 pairs need 834 screens, and fewer than 500 of those still hold a planted marker once
// stored (the title, where many are planted, is not stored). So further pairs follow: the next
// screens of the same seed that hold one, until 500 stored screens with a marker are judged. They
// count for leaks in the same four numbers and for that threshold, not for `pairs=5000`.
import { beforeAll, describe, expect, it } from 'vitest';
import { openShared } from '../../src/share/open.ts';
import { REFERENCE_PATHS } from '../assistant/screens-gen.ts';
import { contextOf, WORLD_ROLES } from '../assistant/screens-support.ts';
import {
  asRow,
  type Cut,
  judgePairs,
  keepHiddenColumns,
  markedPairs,
  newTally,
  type Pair,
  pairs,
} from './viewers.ts';

const PARTS = 25;
const PART = 200;
const PAIRS = PARTS * PART;
/** Stored screens with a planted marker that are judged in all. */
const MARKED = 500;
const FURTHER_PARTS = 6;

/** A row as a store gives it: what is in it concerns no screen. */
const ROW = {
  ownerId: null,
  createdAt: '2026-01-05T09:00:00.000Z',
  createdBy: null,
  updatedAt: '2026-01-05T09:00:00.000Z',
  updatedBy: null,
  version: 1,
  values: {},
};

/** A shared link opened by a member who is not its owner. */
const open: Cut = ({ role, stored }) =>
  openShared({ ...contextOf(role), features: stored.features }, asRow(stored.screen), false);

describe('generated viewers', () => {
  const tally = newTally();
  /** The further pairs, of screens with a marker: judged apart, as they are none of the 5,000. */
  const more = newTally();
  let further: Pair[] = [];

  // The screens are made once, so that each part below is timed for its opening and judging.
  beforeAll(() => {
    const marked = pairs(0, PAIRS).filter(({ stored }) => stored.marked);
    further = markedPairs(PAIRS, MARKED - new Set(marked.map(({ stored }) => stored.number)).size);
  }, 60_000);

  it.each(Array.from({ length: PARTS }, (_, i) => i))(
    'each viewer gets only what they may see: part %i of 200 pairs',
    async (part) => {
      const before = tally.failures.length;
      await judgePairs(pairs(part * PART, PART), open, tally);
      expect(tally.failures.slice(before, before + 10)).toEqual([]);
    },
  );

  it.each(Array.from({ length: FURTHER_PARTS }, (_, i) => i))(
    'nor from further screens that hold a marker: part %i of 6',
    async (part) => {
      const size = Math.ceil(further.length / FURTHER_PARTS);
      const before = more.failures.length;
      await judgePairs(further.slice(part * size, (part + 1) * size), open, more);
      expect(more.failures.slice(before, before + 10)).toEqual([]);
    },
  );

  it('the proof is not empty', () => {
    expect(tally.pairs).toBe(PAIRS);
    expect(more.pairs, 'further pairs judged').toBe(further.length);
    for (const role of WORLD_ROLES) {
      expect(tally.roles.get(role), `pairs of ${role}`).toBeGreaterThanOrEqual(500);
    }
    const rare = REFERENCE_PATHS.filter((path) => (tally.paths.get(path) ?? 0) < 20);
    expect(rare, 'paths hidden from their viewer in fewer than 20 pairs').toEqual([]);
    expect(tally.kept, 'pairs that keep a block').toBeGreaterThanOrEqual(500);
    // Something a cut must take: a text of the sender, and a marker planted by the generator.
    expect(tally.worded.size, 'stored screens with a text').toBeGreaterThanOrEqual(500);
    const marked = new Set([...tally.marked, ...more.marked]);
    expect(marked.size, 'stored screens with a marker').toBeGreaterThanOrEqual(MARKED);
  });

  it('prints the reading: no type, field, text or value that the viewer may not see', () => {
    const count = tally.pairs;
    // What leaked in the 5,000 pairs and in the further ones together.
    const types = tally.types + more.types;
    const fields = tally.fields + more.fields;
    const texts = tally.texts + more.texts;
    const values = tally.values + more.values;
    const marked = new Set([...tally.marked, ...more.marked]).size;
    process.stdout.write(
      `TAS5 KPI viewers: pairs=${count} types=${types} fields=${fields} texts=${texts} values=${values}\n` +
        `TAS5 KPI viewers marked: screens=${marked} further_pairs=${more.pairs}\n`,
    );
    expect(count).toBe(PAIRS);
    expect({ types, fields, texts, values }).toEqual({ types: 0, fields: 0, texts: 0, values: 0 });
    expect([...tally.failures, ...more.failures].slice(0, 10)).toEqual([]);
  });
});

/** A cut that is wrong on purpose, made from the real one: the judge must see what it lets through. */
describe('the judge of the viewers notices', () => {
  const judged = async (cut: Cut) => judgePairs(pairs(0, PART), cut, newTally());

  it("texts, when the sender's words are not left out", async () => {
    const tally = await judged(({ role, stored }) =>
      openShared({ ...contextOf(role), features: stored.features }, asRow(stored.screen), true),
    );
    expect(tally.texts).toBeGreaterThan(0);
  });

  it('fields, when a hidden column is kept', async () => {
    const tally = await judged(async (pair) => keepHiddenColumns(pair, await open(pair)));
    expect(tally.fields).toBeGreaterThan(0);
  });

  it('values, when the record a person does not read is kept', async () => {
    const tally = await judged(({ role, stored }) => {
      const context = contextOf(role);
      // A store that says every record asked about can be read.
      const getMany: typeof context.store.getMany = async (typeId, ids) =>
        ids.map((id) => ({ ...ROW, id, typeId }));
      const store = { ...context.store, getMany };
      return openShared(
        { ...context, store, features: stored.features },
        asRow(stored.screen),
        false,
      );
    });
    expect(tally.values).toBeGreaterThan(0);
  });
});
