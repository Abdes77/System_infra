// KWS9 (./kws9.mjs), the pure part: who sends what and when, made from one seed, and what the
// stored rows say about them. Nothing here reads a clock, a database or `Math.random`.
//
// Ids name the group: `p` people, `o` the office behind a robot's address, `a` straight to the
// address, `b` programs without a browser, `c` real browsers, `s` the program that solves.

export const SEED = 20261223;
export const HOUR = 3_600_000;
/** Nobody arrives in the last minute: who came is done within the hour. */
const LAST_ARRIVAL = HOUR - 60_000;

/**
 * The limits measured; the run adds its id to the name. `perSite` is that of the form's rule (TWS8,
 * Q45.811); no group here sends so many that it is reached.
 */
export const KWS9_RULE = {
  perAddress: { window: 3600, max: 20 },
  perSite: { window: 3600, max: 2000 },
  proofAfter: 400,
  addressTrust: 2,
};

/**
 * The rule of TWS8's form, word for word (Q45.811), for a trial (`--rule form`): 200 people alone
 * use up the 30, so most of those without script are suspect whatever the robots do.
 */
export const FORM_RULE = {
  perAddress: { window: 3600, max: 10 },
  perSite: { window: 3600, max: 2000 },
  proofAfter: 30,
};
export const RULES = { kws9: KWS9_RULE, form: FORM_RULE };

/** How each of the 200 people sends; the numbers add up to 180 with script and 20 without. */
export const PEOPLE = {
  script: { simple: 140, old: 10, repeat: 10, double: 10, correction: 10 },
  plain: { simple: 6, hasty: 6, old: 2, repeat: 2, double: 2, correction: 2 },
};
export const OFFICES = 2;
export const OFFICE_SIZE = 10;

/** The ways of (a), in equal shares. The last four carry a ticket that is good. */
export const STRAIGHT = [
  'no-ticket',
  'no-ticket-with-place',
  'made-up',
  'other-key',
  'other-site',
  'other-tenant',
  'old',
  'wrong-origin',
  'wrong-method',
  'wrong-type',
  'trap',
];

/** Sendings of one address: (b) 10,000 from 50, (c) 1,000 from 25, the solving one 500 from 10. */
export const PER_ADDRESS = { programs: 200, browsers: 40, solver: 50 };

/**
 * The sizes of a run in which (a) and (b) send `sendings` each; 10,000 is the measurement. A group
 * that is not among `parts` sends nothing.
 */
export function sizesOf(sendings = 10_000, parts = 'abc') {
  const addresses = (count, each) => Math.max(1, Math.floor(count / each));
  const of = (part, count) => (parts.includes(part) ? count : 0);
  const browsers = of('c', Math.round(sendings / 10));
  const solver = of('c', Math.round(sendings / 20));
  return {
    straight: of('a', sendings),
    programs: of('b', sendings),
    programAddresses: addresses(sendings, PER_ADDRESS.programs),
    browsers,
    browserAddresses: addresses(browsers, PER_ADDRESS.browsers),
    solver,
    solverAddresses: addresses(solver, PER_ADDRESS.solver),
  };
}

/** Numbers from 0 up to 1, the same for the same seed (mulberry32). */
export function randomOf(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const shuffled = (random, list) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
/** `{ simple: 2, old: 1 }` as `['simple', 'simple', 'old']`. */
const spread = (counts) =>
  Object.entries(counts).flatMap(([kind, count]) => Array(count).fill(kind));
/** An address of its own for each `index` of each `net`. */
export const addressOf = (net, index) => `10.${net}.${index >> 8}.${index & 255}`;
/** The addresses of each group; nobody shares one with another group but the office. */
const NET = { people: 1, offices: 2, straight: 3, programs: 4, browsers: 5, solver: 6 };

/**
 * Everything the simulated hour holds, and the addresses of the two groups in real time. The people
 * always come; the robots of `parts` with them, and the office with those of (b).
 */
export function planOf({ seed = SEED, sendings = 10_000, parts = 'abc' } = {}) {
  const random = randomOf(seed);
  const sizes = sizesOf(sendings, parts);
  const between = (from, to) => Math.round(from + random() * (to - from));
  const arrival = (from = 0) => between(from, LAST_ARRIVAL);
  const person = (id, script, kind, address, office, from = 0) => ({
    id,
    at: arrival(from),
    script,
    kind,
    address,
    office,
    /** From the first field to sending, and from there to a repeat or a correction. */
    typing: between(3_000, 90_000),
    later: between(3_000, 30_000),
    /** From each page with a button to pressing it; the last one holds for all that follow. */
    presses:
      kind === 'hasty'
        ? [between(300, 1_800), between(300, 4_000), 3_000]
        : [between(2_500, 20_000)],
  });

  // Ten to an office, one of them without script; everybody else has an address of their own.
  const kinds = {
    script: shuffled(random, spread(PEOPLE.script)),
    plain: shuffled(random, spread(PEOPLE.plain)),
  };
  const people = [];
  for (const [how, list] of Object.entries(kinds)) {
    const perOffice = how === 'script' ? OFFICE_SIZE - 1 : 1;
    list.forEach((kind, i) => {
      const office = i < OFFICES * perOffice ? Math.floor(i / perOffice) : null;
      const address =
        office === null ? addressOf(NET.people, people.length) : addressOf(NET.offices, office);
      people.push(person(`p${people.length}`, how === 'script', kind, address, office));
    });
  }

  const straight = shuffled(
    random,
    Array.from({ length: sizes.straight }, (_, i) => STRAIGHT[i % STRAIGHT.length]),
  ).map((kind, i) => ({
    id: `a${i}`,
    at: arrival(),
    kind,
    address: addressOf(NET.straight, i % 500),
    /** Whether the place is sent beside a ticket, and which form of the kind. */
    withPlace: random() < 0.5,
    variant: Math.floor(random() * 3),
  }));

  // A quarter each `reuse` and `garbage`, half `again`; of all but `garbage`, which needs a
  // challenge, half begin with a ticket they fetched and half with one of `confirm`.
  const ways = Array.from({ length: sizes.programs }, (_, i) => ({
    kind: ['reuse', 'garbage', 'again', 'again'][i % 4],
    from: i % 4 === 1 || i % 8 < 4 ? 'fetched' : 'confirm',
  }));
  const programs = shuffled(random, ways).map((way, i) => ({
    id: `b${i}`,
    at: arrival(),
    ...way,
    address: addressOf(NET.programs, i % sizes.programAddresses),
    wait: between(2_100, 10_000),
    /** `reuse`: with the words the ticket went out with, or with other ones. */
    sameWords: random() < 0.5,
    /** `garbage`: the proof of another ticket, or one of the made-up ones. */
    othersProof: random() < 0.5,
    variant: Math.floor(random() * 3),
  }));

  // They come when the robot at their address has long used up its trust: they take none from it.
  const office = Array.from({ length: sizes.programs > 0 ? OFFICE_SIZE : 0 }, (_, i) =>
    person(`o${i}`, i > 0, 'simple', addressOf(NET.programs, 0), 0, HOUR / 2),
  );

  const inRealTime = (letter, net, count, addresses) =>
    Array.from({ length: count > 0 ? addresses : 0 }, (_, i) => ({
      who: `${letter}${i}`,
      address: addressOf(net, i),
      count: Math.floor(count / addresses) + (i < count % addresses ? 1 : 0),
    }));
  return {
    seed,
    sizes,
    people,
    office,
    straight,
    programs,
    browsers: inRealTime('c', NET.browsers, sizes.browsers, sizes.browserAddresses),
    solver: inRealTime('s', NET.solver, sizes.solver, sizes.solverAddresses),
  };
}

/** The words of a sender; only a correction changes them. */
export const wordsOf = (id, corrected = false) => `${id} ${corrected ? 'corrected' : 'wrote'}`;
/** What a person wants to have said in the end. */
export const lastWords = ({ id, kind }) => wordsOf(id, kind === 'correction');

/**
 * What the stored rows say: `{ who, words, suspect }` each, from the database. A person is refused
 * whose last words are not among them, and suspect when any row of theirs is.
 */
export function countStored(plan, rows) {
  const byWho = new Map();
  for (const row of rows) {
    const list = byWho.get(row.who) ?? [];
    list.push(row);
    byWho.set(row.who, list);
  }
  const of = (who) => byWho.get(who) ?? [];
  const peopleIn = (list) => ({
    count: list.length,
    refused: list.filter((p) => !of(p.id).some((row) => row.words === lastWords(p))).length,
    suspect: list.filter((p) => of(p.id).some((row) => row.suspect)).length,
    twice: list.filter((p) => new Set(of(p.id).map((row) => row.words)).size < of(p.id).length)
      .length,
  });
  const group = (letter) => rows.filter((row) => row.who.startsWith(letter));
  const programs = group('b');
  return {
    people: {
      ...peopleIn(plan.people),
      /** Of those without script. */
      plainSuspect: peopleIn(plan.people.filter(({ script }) => !script)).suspect,
    },
    office: peopleIn(plan.office),
    straight: { stored: group('a').length },
    programs: {
      stored: programs.filter((row) => !row.suspect).length,
      suspect: programs.filter((row) => row.suspect).length,
    },
    browsers: { stored: group('c').length },
    solver: { stored: group('s').length },
  };
}
