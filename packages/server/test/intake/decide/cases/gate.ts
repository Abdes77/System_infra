// The gate of a run that nobody looks at (design D13, corrected by the design review: 10 or more
// emptied values that are more than half of all values to write stop too), written by hand from the
// design and the contract, never from an implementation.
//
// many_updates: more than 200 records and more than a quarter of the links, per object.
// many_cleared: more than 50 values and more than a tenth of the values, or 10 or more that are
//   more than half of them; per object and for all objects added up.
// many_new: more than 500 new records and more than a quarter of the links, per object.
// many_problems: more than 50 rows and more than a fifth of the rows; per object and added up.
// many_questions: more than 20,000 open holds of the project.
//
// The counts a rule does not look at are chosen so that taking the wrong one of them as the whole
// of a share gives another answer.
import type {
  GateAnswer,
  GateObjectCounts,
  GateReason,
} from '../../../../src/intake/decide/types.ts';

export interface GateCase {
  name: string;
  objects: readonly GateObjectCounts[];
  /** 0 when not given. */
  openHolds?: number;
  answer: GateAnswer;
}

/** The counts of one object: what is not said is 0. */
const object = (name: string, counts: Partial<GateObjectCounts>): GateObjectCounts => ({
  object: name,
  links: 0,
  updates: 0,
  creates: 0,
  values: 0,
  cleared: 0,
  rows: 0,
  problems: 0,
  ...counts,
});
const people = (counts: Partial<GateObjectCounts>) => object('people', counts);
const organisations = (counts: Partial<GateObjectCounts>) => object('organisations', counts);
const places = (counts: Partial<GateObjectCounts>) => object('places', counts);

/** `cleared` of `values` to write. */
const emptied = (cleared: number, values: number, rest: Partial<GateObjectCounts> = {}) => ({
  links: 100_000,
  rows: 100_000,
  values,
  cleared,
  ...rest,
});

const go: GateAnswer = { go: true };
const stop = (...reasons: GateReason[]): GateAnswer => ({ go: false, reasons });

/** An object that is over every number and share at once. */
const everything = {
  links: 400,
  updates: 300,
  creates: 600,
  values: 600,
  cleared: 400,
  rows: 900,
  problems: 300,
};

export const GATE_CASES: readonly GateCase[] = [
  { name: 'a run without any object goes', objects: [], answer: go },
  { name: 'an object with nothing in it goes', objects: [people({})], answer: go },

  // ---------- many_updates ----------
  {
    name: 'updates: exactly 200 records of 400 links, more than a quarter, goes',
    objects: [people({ links: 400, updates: 200, values: 200, rows: 100_000 })],
    answer: go,
  },
  {
    name: 'updates: 201 records of 400 links, one past 200, stops',
    objects: [people({ links: 400, updates: 201, values: 201, rows: 100_000 })],
    answer: stop('many_updates'),
  },
  {
    name: 'updates: 201 records of 804 links, exactly a quarter, goes',
    objects: [people({ links: 804, updates: 201, values: 201, rows: 201 })],
    answer: go,
  },
  {
    name: 'updates: 201 records of 803 links, just over a quarter, stops',
    objects: [people({ links: 803, updates: 201, values: 201, rows: 100_000 })],
    answer: stop('many_updates'),
  },
  {
    name: 'updates: no links at all, 200 records go',
    objects: [people({ updates: 200, values: 200, rows: 200 })],
    answer: go,
  },
  {
    name: 'updates: no links at all, 201 records stop',
    objects: [people({ updates: 201, values: 201, rows: 100_000 })],
    answer: stop('many_updates'),
  },

  // ---------- many_cleared, more than 50 and more than a tenth ----------
  {
    name: 'emptied: exactly 50 of 400 values, more than a tenth, goes',
    objects: [people(emptied(50, 400, { rows: 100, links: 100 }))],
    answer: go,
  },
  {
    name: 'emptied: 51 of 400 values, one past 50, stops',
    objects: [people(emptied(51, 400))],
    answer: stop('many_cleared'),
  },
  {
    name: 'emptied: 51 of 510 values, exactly a tenth, goes',
    objects: [people(emptied(51, 510, { rows: 60, links: 60 }))],
    answer: go,
  },
  {
    name: 'emptied: 51 of 509 values, just over a tenth, stops',
    objects: [people(emptied(51, 509))],
    answer: stop('many_cleared'),
  },
  {
    name: 'emptied: exactly 50 of 100 values, half and not more than 50, goes',
    objects: [people(emptied(50, 100))],
    answer: go,
  },
  {
    name: 'emptied: 51 of 100 values, over both rules, the reason comes once',
    objects: [people(emptied(51, 100))],
    answer: stop('many_cleared'),
  },
  {
    name: 'emptied: 1,000 of 100,000 values, far past 50 and a hundredth, goes',
    objects: [people(emptied(1_000, 100_000, { rows: 1_500, links: 1_500 }))],
    answer: go,
  },

  // ---------- many_cleared, 10 or more and more than half ----------
  {
    name: 'emptied: 9 of 9 values, all of them and fewer than 10, goes',
    objects: [people(emptied(9, 9))],
    answer: go,
  },
  {
    name: 'emptied: 10 of 10 values, at 10, stops',
    objects: [people(emptied(10, 10))],
    answer: stop('many_cleared'),
  },
  {
    name: 'emptied: 10 of 20 values, exactly half, goes',
    objects: [people(emptied(10, 20, { rows: 10, links: 10 }))],
    answer: go,
  },
  {
    name: 'emptied: 10 of 19 values, just over half, stops',
    objects: [people(emptied(10, 19))],
    answer: stop('many_cleared'),
  },
  {
    name: 'emptied: 11 of 21 values, one past 10 and just over half, stops',
    objects: [people(emptied(11, 21))],
    answer: stop('many_cleared'),
  },
  {
    name: 'emptied: 10 of 21 values, just under half, goes',
    objects: [people(emptied(10, 21, { rows: 10, links: 10 }))],
    answer: go,
  },

  // ---------- many_new ----------
  {
    name: 'new: exactly 500 records beside 100 links, goes',
    objects: [people({ links: 100, creates: 500, values: 500, rows: 100_000 })],
    answer: go,
  },
  {
    name: 'new: 501 records beside 100 links, one past 500, stops',
    objects: [people({ links: 100, creates: 501, values: 501, rows: 100_000 })],
    answer: stop('many_new'),
  },
  {
    name: 'new: 501 records beside 2,004 links, exactly a quarter, goes',
    objects: [people({ links: 2_004, creates: 501, values: 501, rows: 501 })],
    answer: go,
  },
  {
    name: 'new: 501 records beside 2,003 links, just over a quarter, stops',
    objects: [people({ links: 2_003, creates: 501, values: 501, rows: 100_000 })],
    answer: stop('many_new'),
  },
  {
    name: 'new: no links at all, 500 records go',
    objects: [people({ creates: 500, values: 500, rows: 500 })],
    answer: go,
  },
  {
    name: 'new: no links at all, 501 records stop',
    objects: [people({ creates: 501, values: 501, rows: 100_000 })],
    answer: stop('many_new'),
  },

  // ---------- many_problems ----------
  {
    name: 'problems: exactly 50 of 100 rows, more than a fifth, goes',
    objects: [people({ links: 100_000, rows: 100, problems: 50 })],
    answer: go,
  },
  {
    name: 'problems: 51 of 100 rows, one past 50, stops',
    objects: [people({ links: 100_000, rows: 100, problems: 51 })],
    answer: stop('many_problems'),
  },
  {
    name: 'problems: 51 of 255 rows, exactly a fifth, goes',
    objects: [people({ links: 10, rows: 255, problems: 51 })],
    answer: go,
  },
  {
    name: 'problems: 51 of 254 rows, just over a fifth, stops',
    objects: [people({ links: 100_000, rows: 254, problems: 51 })],
    answer: stop('many_problems'),
  },

  // ---------- many_questions ----------
  {
    name: 'questions: exactly 20,000 open holds go',
    objects: [people({ links: 100, rows: 100 })],
    openHolds: 20_000,
    answer: go,
  },
  {
    name: 'questions: 20,001 open holds stop',
    objects: [people({ links: 100, rows: 100 })],
    openHolds: 20_001,
    answer: stop('many_questions'),
  },
  {
    name: 'questions: the holds are those of the project, 20,001 stop a run without any object',
    objects: [],
    openHolds: 20_001,
    answer: stop('many_questions'),
  },

  // ---------- small numbers ----------
  {
    name: '20 records of 20 changed, new and with problems and 9 of 20 values emptied, goes',
    objects: [
      people({
        links: 20,
        updates: 20,
        creates: 20,
        values: 20,
        cleared: 9,
        rows: 20,
        problems: 20,
      }),
    ],
    answer: go,
  },

  // ---------- two objects under a number, their sum over it ----------
  {
    name: 'two objects, updates: 150 records of 200 links each, 300 in all, goes',
    objects: [
      people({ links: 200, updates: 150, values: 150, rows: 200 }),
      organisations({ links: 200, updates: 150, values: 150, rows: 200 }),
    ],
    answer: go,
  },
  {
    name: 'two objects, new: 300 records beside 400 links each, 600 in all, goes',
    objects: [
      people({ links: 400, creates: 300, values: 300, rows: 300 }),
      organisations({ links: 400, creates: 300, values: 300, rows: 300 }),
    ],
    answer: go,
  },
  {
    name: 'two objects, emptied: 30 of 100 values each, 60 of 200 in all, stops',
    objects: [people(emptied(30, 100)), organisations(emptied(30, 100))],
    answer: stop('many_cleared'),
  },
  {
    name: 'two objects, problems: 30 of 100 rows each, 60 of 200 in all, stops',
    objects: [people({ rows: 100, problems: 30 }), organisations({ rows: 100, problems: 30 })],
    answer: stop('many_problems'),
  },

  // ---------- the edges of emptied values in the sum ----------
  {
    name: 'sum emptied: 25 and 25 of 200 values each, exactly 50 of 400, goes',
    objects: [people(emptied(25, 200)), organisations(emptied(25, 200))],
    answer: go,
  },
  {
    name: 'sum emptied: 26 and 25 of 200 values each, 51 of 400, stops',
    objects: [people(emptied(26, 200)), organisations(emptied(25, 200))],
    answer: stop('many_cleared'),
  },
  {
    name: 'sum emptied: 51 of 510 values, exactly a tenth, goes',
    objects: [
      people(emptied(26, 255, { rows: 30, links: 30 })),
      organisations(emptied(25, 255, { rows: 30, links: 30 })),
    ],
    answer: go,
  },
  {
    name: 'sum emptied: 51 of 509 values, just over a tenth, stops',
    objects: [people(emptied(26, 255)), organisations(emptied(25, 254))],
    answer: stop('many_cleared'),
  },
  {
    name: 'sum emptied: 4 of 4 and 5 of 5 values, 9 of 9, goes',
    objects: [people(emptied(4, 4)), organisations(emptied(5, 5))],
    answer: go,
  },
  {
    name: 'sum emptied: 5 of 5 values twice, 10 of 10, stops',
    objects: [people(emptied(5, 5)), organisations(emptied(5, 5))],
    answer: stop('many_cleared'),
  },
  {
    name: 'sum emptied: 5 of 10 values twice, 10 of 20, exactly half, goes',
    objects: [people(emptied(5, 10)), organisations(emptied(5, 10))],
    answer: go,
  },
  {
    name: 'sum emptied: 5 of 10 and 5 of 9 values, 10 of 19, stops',
    objects: [people(emptied(5, 10)), organisations(emptied(5, 9))],
    answer: stop('many_cleared'),
  },
  {
    name: 'sum emptied: 6 of 11 and 5 of 10 values, 11 of 21, stops',
    objects: [people(emptied(6, 11)), organisations(emptied(5, 10))],
    answer: stop('many_cleared'),
  },
  {
    name: 'sum emptied: three objects with 17 of 40 values each, 51 of 120, stops',
    objects: [people(emptied(17, 40)), organisations(emptied(17, 40)), places(emptied(17, 40))],
    answer: stop('many_cleared'),
  },

  // ---------- the edges of problems in the sum ----------
  {
    name: 'sum problems: 25 of 50 rows twice, exactly 50, goes',
    objects: [people({ rows: 50, problems: 25 }), organisations({ rows: 50, problems: 25 })],
    answer: go,
  },
  {
    name: 'sum problems: 26 and 25 of 50 rows, 51 of 100, stops',
    objects: [people({ rows: 50, problems: 26 }), organisations({ rows: 50, problems: 25 })],
    answer: stop('many_problems'),
  },
  {
    name: 'sum problems: 51 of 255 rows, exactly a fifth, goes',
    objects: [people({ rows: 128, problems: 26 }), organisations({ rows: 127, problems: 25 })],
    answer: go,
  },
  {
    name: 'sum problems: 51 of 254 rows, just over a fifth, stops',
    objects: [people({ rows: 127, problems: 26 }), organisations({ rows: 127, problems: 25 })],
    answer: stop('many_problems'),
  },

  // ---------- one object beside a large healthy one ----------
  {
    name: 'a small object emptied, 10 of 10 values, beside a large healthy one, stops',
    objects: [
      people({ links: 100_000, updates: 100, values: 10_000, rows: 100_000 }),
      organisations({ links: 10, updates: 10, values: 10, cleared: 10, rows: 10 }),
    ],
    answer: stop('many_cleared'),
  },
  {
    name: 'a small object with 51 of 400 values emptied beside a large healthy one, stops',
    objects: [
      people({ links: 100_000, updates: 100, values: 10_000, rows: 100_000 }),
      organisations(emptied(51, 400)),
    ],
    answer: stop('many_cleared'),
  },
  {
    name: 'a small object with 9 of 9 values emptied beside a large healthy one, goes',
    objects: [
      people({ links: 100_000, updates: 100, values: 10_000, rows: 100_000 }),
      organisations({ links: 9, updates: 9, values: 9, cleared: 9, rows: 9 }),
    ],
    answer: go,
  },
  {
    name: 'a small object with 51 problems in 100 rows beside 100,000 good rows, stops',
    objects: [people({ rows: 100_000 }), organisations({ rows: 100, problems: 51 })],
    answer: stop('many_problems'),
  },
  {
    name: 'a small object with 201 of 400 links changed beside one with 100,000 links, stops',
    objects: [
      people({ links: 100_000, rows: 100_000 }),
      organisations({ links: 400, updates: 201, values: 201, rows: 400 }),
    ],
    answer: stop('many_updates'),
  },
  {
    name: 'a small object with 501 new beside 100 links, another with 100,000 links, stops',
    objects: [
      people({ links: 100_000, rows: 100_000 }),
      organisations({ links: 100, creates: 501, values: 501, rows: 601 }),
    ],
    answer: stop('many_new'),
  },

  // ---------- several reasons ----------
  {
    name: 'all five reasons at once, in order',
    objects: [people(everything)],
    openHolds: 20_001,
    answer: stop('many_updates', 'many_cleared', 'many_new', 'many_problems', 'many_questions'),
  },
  {
    name: 'two objects over every number give each reason once',
    objects: [people(everything), organisations(everything)],
    openHolds: 20_001,
    answer: stop('many_updates', 'many_cleared', 'many_new', 'many_problems', 'many_questions'),
  },
  {
    name: 'reasons come in the order of the rules, not of the objects',
    objects: [
      people({ rows: 100, problems: 51 }),
      organisations({ links: 400, updates: 201, values: 201, rows: 400 }),
    ],
    answer: stop('many_updates', 'many_problems'),
  },
  {
    name: 'three reasons, one of an object, one of another, one of the project',
    objects: [
      people({ links: 100, creates: 501, values: 501, rows: 501 }),
      organisations(emptied(10, 10)),
    ],
    openHolds: 20_001,
    answer: stop('many_cleared', 'many_new', 'many_questions'),
  },
];
