// KWS8 (./kws8.mjs), the pure part before the run: what happens in each history, made from one seed.
// A history is the same whichever run or worker plays it; only what several people, two queues and a
// kill do to each other in the same moment is left to chance.
//
// What has to come up often enough in every run is dealt out by the number of the history, not drawn:
// where a process is killed, and when a consent is taken back. All else is drawn.
import { randomOf } from './kws9-plan.mjs';

export const HISTORIES = 1_000;

/** Where the process of the websites can be killed, in the order a sending passes. */
export const ROUTE_SEAMS = ['read', 'change', 'row', 'commit', 'answer'] as const;
/** Where a process of the jobs can be killed, in the order an entry passes. */
export const JOB_SEAMS = ['a', 'b', 'c', 'd', 'done'] as const;
export const SEAMS = [...ROUTE_SEAMS, ...JOB_SEAMS] as const;
export type Seam = (typeof SEAMS)[number];

/** `site` and `jobs`: at a moment nobody chose, after `killAfterMs`. */
export type Kill = Seam | 'site' | 'jobs' | null;
/** One in each twenty histories. */
const KILLS: readonly Kill[] = [
  ...SEAMS,
  'site',
  'jobs',
  'site',
  'jobs',
  'site',
  'jobs',
  null,
  null,
  ...(['d', 'answer'] as const),
];

/**
 * When a consent is taken back: while a sending is between its door and its change, before the job,
 * after one of its parts, not yet committed when the last part starts, while that one is open, or
 * after it.
 */
export const MOMENTS = ['store', 'before', 'a', 'b', 'c', 'open', 'd', 'after'] as const;
export type Moment = (typeof MOMENTS)[number];

/** What a sender's own browser does with a sending. */
export type Manner =
  | 'once'
  /** The answer came and was lost on the way; the same words again. */
  | 'lost'
  /** The line broke after some milliseconds; the same words again. */
  | 'cut'
  /** The answer was lost, and the words are corrected before they are sent again. */
  | 'corrected'
  /** The button of the confirm page pressed twice; the script lets nobody do that. */
  | 'twice';

/** What somebody types. */
export interface Contact {
  name: string;
  email: string | null;
  phone: string | null;
}
export interface PlannedSending extends Contact {
  script: boolean;
  manner: Manner;
  /** After the person's start, or after the sending before. */
  waitMs: number;
  cutMs: number;
}
export interface PlannedPerson {
  /** The leads there are of this person before the history starts; the last is changed last. */
  known: Contact[];
  /** Has a visitor's id and said yes to everything. */
  visitor: boolean;
  /** Sends everything at the same time, from several windows. */
  atOnce: boolean;
  sendings: PlannedSending[];
}
export interface PlannedHold extends Contact {
  /** Whose visitor it is: the number of a person. */
  person: number;
  kind: 'booking' | 'order';
  suspect: boolean;
  end: 'release' | 'close' | 'stay';
}
export interface History {
  n: number;
  /** In a workspace whose day is over: the script solves a sum, and who has none is suspect. */
  crowded: boolean;
  people: PlannedPerson[];
  holds: PlannedHold[];
  kill: Kill;
  killAfterMs: number;
  /** The jobs run while people still send. */
  early: boolean;
  /**
   * Two queues work at the same time, and are brought to the part that looks for the lead together:
   * with two entries of one person, or with one and the same entry, as after an event that was
   * delivered twice. Null: one queue.
   */
  pair: 'person' | 'entry' | null;
  back: { moment: Moment; all: boolean } | null;
  /** What becomes of a lead, and when. */
  lead: { act: 'delete' | 'erase'; moment: 'before' | 'b' | 'c' | 'd' | 'after' } | null;
  /** For each suspect entry in turn: accepted below 0.6, discarded below 0.8, else left. */
  decide: number[];
}

const EMAIL_WAYS: readonly ((email: string) => string)[] = [
  (email) => email,
  (email) => email.toUpperCase(),
  (email) =>
    email.replace(/(^|[.@])([a-z])/g, (_, before, letter) => before + letter.toUpperCase()),
];
/** `+46701234567`, in the ways people write it with its country. */
const PHONE_WAYS: readonly ((phone: string) => string)[] = [
  (phone) => phone,
  (phone) =>
    `${phone.slice(0, 3)} ${phone.slice(3, 5)} ${phone.slice(5, 8)} ${phone.slice(8, 10)} ${phone.slice(10)}`,
  (phone) => `00${phone.slice(1)}`,
  (phone) => `0046 ${phone.slice(3, 5)}-${phone.slice(5, 8)} ${phone.slice(8)}`,
  (phone) => `(0046) ${phone.slice(3, 5)} ${phone.slice(5)}`,
  (phone) => `+46-${phone.slice(3, 5)}-${phone.slice(5)}`,
];
/** With the zero nobody dials behind a country; only people who fill in a form write it here. */
const WITH_ZERO = (phone: string): string =>
  `+46 (0)${phone.slice(3, 5)} ${phone.slice(5, 8)} ${phone.slice(8)}`;

const modulo = (n: number, by: number): number => ((n % by) + by) % by;

/** History `n` of the run with this seed. */
export function historyOf(seed: number, n: number): History {
  const random = randomOf((seed + Math.imul(n + 1, 0x9e3779b1)) >>> 0);
  const upTo = (count: number): number => Math.floor(random() * count);
  const chance = (share: number): boolean => random() < share;
  const pick = <T>(list: readonly T[]): T => list[upTo(list.length)] as T;

  const kill = KILLS[modulo(n + seed, KILLS.length)] as Kill;
  const turn = Math.floor(n / KILLS.length);
  const moment = MOMENTS[modulo(n + turn, MOMENTS.length * 2)];
  const back = moment === undefined ? null : { moment, all: chance(0.75) };

  const people: PlannedPerson[] = [];
  const own: { email: string; phone: string }[] = [];
  const count = 1 + upTo(6);
  for (let p = 0; p < count; p++) {
    const phone = `+4670${1_000_000 + n * 10 + p}`;
    const email = `h${n}.p${p}@people.example.test`;
    // A family: another address and the number of somebody who is here, too.
    const family = p > 0 && chance(0.2) ? (own[upTo(p)] as { phone: string }) : null;
    const who = { email, phone: family?.phone ?? phone };
    own.push(who);
    const name = `Person ${n} ${p}`;
    const wayOfLead = upTo(PHONE_WAYS.length);
    /** Never the way the lead has it. */
    const typedPhone = (): string => {
      const other = 1 + upTo(PHONE_WAYS.length);
      if (other === PHONE_WAYS.length) return WITH_ZERO(who.phone);
      const way = PHONE_WAYS[(wayOfLead + other) % PHONE_WAYS.length] as (p: string) => string;
      return way(who.phone);
    };
    const phoneOfLead = (PHONE_WAYS[wayOfLead] as (p: string) => string)(who.phone);

    const known: Contact[] = [];
    const how = random();
    if (how < 0.14) known.push({ name: `${name} known`, email: who.email, phone: null });
    else if (how < 0.28) known.push({ name: `${name} known`, email: null, phone: phoneOfLead });
    else if (how < 0.42)
      known.push({ name: `${name} known`, email: who.email, phone: phoneOfLead });
    else if (how < 0.5) {
      known.push({
        name: `${name} known`,
        email: (EMAIL_WAYS[2] as (e: string) => string)(who.email),
        phone: null,
      });
    } else if (how < 0.55) {
      known.push({ name: `${name} known`, email: who.email, phone: null });
      known.push({ name: `${name} known again`, email: who.email, phone: phoneOfLead });
    }

    const sendings: PlannedSending[] = [];
    const sends = 1 + upTo(3);
    const atOnce = sends > 1 && chance(0.4);
    // Who sends from several windows at once gives the same thing to be known by in each.
    const same = random();
    for (let s = 0; s < sends; s++) {
      const gives = atOnce ? same : random();
      const script = chance(0.6);
      const drawn = random();
      const manner: Manner =
        drawn < 0.45
          ? 'once'
          : drawn < 0.6
            ? 'lost'
            : drawn < 0.75
              ? 'cut'
              : drawn < 0.9
                ? 'corrected'
                : script
                  ? 'once'
                  : 'twice';
      sendings.push({
        name,
        email: gives < 0.7 ? pick(EMAIL_WAYS)(who.email) : null,
        phone: gives >= 0.4 ? typedPhone() : null,
        script,
        manner,
        waitMs: upTo(40),
        cutMs: upTo(60),
      });
    }
    // Somebody has to be there whose consent can be taken back.
    people.push({
      known,
      visitor: p === 0 && back !== null ? true : chance(0.6),
      atOnce,
      sendings,
    });
  }

  const holds: PlannedHold[] = [];
  for (let h = chance(0.3) ? 1 + upTo(2) : 0; h > 0; h--) {
    const person = upTo(count);
    const { name, email, phone } = (people[person] as PlannedPerson).sendings[0] as PlannedSending;
    const end = random();
    holds.push({
      person,
      name,
      email,
      phone,
      kind: chance(0.5) ? 'booking' : 'order',
      suspect: chance(0.3),
      end: end < 0.6 ? 'release' : end < 0.9 ? 'close' : 'stay',
    });
  }
  return {
    n,
    crowded: chance(0.2),
    people,
    holds,
    kill,
    killAfterMs: upTo(kill === 'site' ? 90 : 60),
    early: chance(0.4),
    pair: pick(['person', 'person', 'entry', null, null] as const),
    back,
    lead: chance(0.3)
      ? {
          act: chance(0.5) ? 'delete' : 'erase',
          moment: pick(['before', 'b', 'c', 'd', 'after'] as const),
        }
      : null,
    decide: Array.from({ length: 24 }, () => random()),
  };
}
