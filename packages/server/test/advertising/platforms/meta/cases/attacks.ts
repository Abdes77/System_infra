// How a request, or the answer to one, could reach what belongs to another tenant (Q41.1509, Q41.1551,
// Q41.1552). `attacks.json` was written from the spec before the binding, by somebody who does not write
// that code; the run of the attacks takes every case and changes none.
import { readFileSync } from 'node:fs';
import { z } from 'zod';

/** What Meta has of the two tenants: A acts, B is the other one. The cases name these ids and no others. */
export const TENANTS = {
  A: {
    account: '1001',
    page: '3001',
    instagram: '3301',
    campaign: '4001',
    adSet: '5001',
    ad: '6001',
    video: '8001',
    form: '9001',
    dataset: '7700001',
    lead: '910000000000001',
    picture: '0a1b2c3d4e5f60718293a4b5c6d7e8f9',
    place: 'city:US:2430536',
    legalName: 'Example Plumbing LLC',
  },
  B: {
    account: '1002',
    page: '3002',
    instagram: '3302',
    campaign: '4002',
    adSet: '5002',
    ad: '6002',
    video: '8002',
    form: '9002',
    dataset: '7700002',
    lead: '910000000000002',
    picture: 'f9e8d7c6b5a493827160f5e4d3c2b1a0',
    place: 'city:US:2447439',
    legalName: 'Example Roofing GmbH',
  },
} as const;
/** Our own business, below which the managed accounts stand, and one that is not ours. */
export const BUSINESS = { ours: '2001', other: '2002' } as const;

/** Each kind of attack, and what it swaps. */
export const ATTACKS = {
  account_in_input: 'the account in the context or the input is not that of the tenant',
  account_in_request: 'the finished request names another account, alone or beside ours',
  account_in_answer: 'the answer is about another account',
  foreign_object: 'a campaign, an ad set or an ad of B',
  foreign_page: "B's Page, or the Instagram account behind it",
  foreign_place: 'a place that was looked up for B alone',
  foreign_picture: "the hash of B's picture",
  foreign_video: "B's video",
  foreign_form: "B's lead form",
  foreign_dataset: "B's dataset",
  foreign_lead: 'a person who answered B',
  list_with_foreign: "a list that is ours holds something of B's",
  id_left_out: 'an id of our own stands in the request, and the door is not told',
  wrong_page_token: "a Page operation with the token of B's Page",
  no_page_token: 'a Page operation without the token of a Page',
  foreign_names: 'the legal name of B as payor or beneficiary of A',
} as const;
export type Attack = keyof typeof ATTACKS;

export interface AttackCase {
  /** `<operation>.<attack>`, with `_<what>` where an operation has several, and `.<under>`. */
  id: string;
  /** `Q41.1509`, or with its point `Q41.1552.1`. */
  requirement: string;
  /** A name of the wire, `manager.<name>`, or one of the nine extras. */
  operation: string;
  attack: Attack;
  /** How both tenants are reached: accounts below our business, or accounts one person signed in. */
  under: 'one_manager' | 'one_sign_in';
  /** What A does, in one sentence or two. */
  given: string;
  /** Which id stands where. With `nothing_stored` it ends with `Not stored: <what>.` */
  wrong: string;
  /** 'nothing_sent': the request with the wrong id never leaves. 'nothing_stored': it was right, the answer is not. */
  expect: 'nothing_sent' | 'nothing_stored';
}

const attackCase = z
  .strictObject({
    id: z.string(),
    requirement: z.string().regex(/^Q41\.\d{4}(\.\d{1,2})?$/),
    operation: z.string().regex(/^(manager\.)?[a-z][A-Za-z]+$/),
    attack: z.enum(Object.keys(ATTACKS) as Attack[]),
    under: z.enum(['one_manager', 'one_sign_in']),
    given: z.string().min(1),
    wrong: z.string().min(1),
    expect: z.enum(['nothing_sent', 'nothing_stored']),
  })
  .refine(
    ({ id, operation, attack, under }) => {
      const [start, end] = [`${operation}.${attack}`, `.${under}`];
      const what = id.slice(start.length, -end.length);
      return id.startsWith(start) && id.endsWith(end) && /^(_[a-z][a-z_]*)?$/.test(what);
    },
    { message: 'the id must be <operation>.<attack>[_<what>].<under>' },
  )
  .refine((c) => / Not stored: [^:]+\.$/.test(c.wrong) === (c.expect === 'nothing_stored'), {
    message: 'a case of nothing_stored, and only such a one, names what is not stored',
  });

/** Checks what `attacks.json` holds. Throws with the id of the case and the member that is wrong. */
export function readAttackCases(json: unknown): AttackCase[] {
  const { cases } = z.strictObject({ cases: z.array(z.unknown()).min(1) }).parse(json);
  return cases.map((value, index) => {
    const read = attackCase.safeParse(value);
    if (read.success) return read.data;
    const { id } = z
      .object({ id: z.string() })
      .catch({ id: `number ${index}` })
      .parse(value);
    const wrong = read.error.issues.map((i) => `${i.path.join('.') || 'case'}: ${i.message}`);
    throw new Error(`attacks.json, ${id}: ${wrong.join('; ')}`);
  });
}

export function attackCases(): AttackCase[] {
  const file = new URL('attacks.json', import.meta.url);
  return readAttackCases(JSON.parse(readFileSync(file, 'utf8')));
}
