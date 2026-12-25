// Q41.1504: four mistakes a wire can make, planted by wrapping the real operation: once in what it
// sends and once in what it reads. The check of the speaker must find each of the eight.
import type { WireResponse } from '@erp/ads-wire-linkedin';
import type { AnyOperation } from './fixture-check.ts';

type Members = Record<string, unknown>;
type Page = Members & { items: Members[] };

export interface Fault {
  mistake: string;
  /** The operation that has it. */
  operation: string;
  /** What the check says of it. */
  found: RegExp;
  plant(real: AnyOperation): AnyOperation;
}

/** Another input, as if the wire had taken the wrong member. */
const builds =
  (change: (input: Members) => Members) =>
  (real: AnyOperation): AnyOperation => ({
    ...real,
    build: (ctx, input) => real.build(ctx, change(input as Members)),
  });
/** Another text of the body. */
const sends =
  (change: (body: string) => string) =>
  (real: AnyOperation): AnyOperation => ({
    ...real,
    build: (ctx, input) => {
      const request = real.build(ctx, input);
      const body = change(String(request.body));
      if (body === request.body) throw new Error('Nothing is planted');
      return { ...request, body };
    },
  });
/** Another text of the answer, as if the wire looked for another name in it. */
const looksFor =
  (from: string, to: string) =>
  (real: AnyOperation): AnyOperation => ({
    ...real,
    parse: (ctx, input, response: WireResponse) => {
      const text = new TextDecoder().decode(response.body).replaceAll(`"${from}":`, `"${to}":`);
      return real.parse(ctx, input, { ...response, body: new TextEncoder().encode(text) });
    },
  });
/** Another value out of the right answer. */
const reads =
  (change: (value: Page) => unknown) =>
  (real: AnyOperation): AnyOperation => ({
    ...real,
    parse: (ctx, input, response) => {
      const answer = real.parse(ctx, input, response);
      return answer.ok && answer.value !== null
        ? { ok: true, value: change(answer.value as Page) }
        : answer;
    },
  });

export const FAULTS: readonly Fault[] = [
  {
    mistake: 'a renamed member in a request',
    operation: 'setBudget',
    found: /is not heard: .*These members cannot be set together here: dailyBudgets/,
    plant: sends((body) => body.replace('"dailyBudget"', '"dailyBudgets"')),
  },
  {
    mistake: 'a renamed member in an answer',
    operation: 'listObjects',
    found: /read .*"dailyMinor":null.*, given .*"dailyMinor":2000/,
    plant: looksFor('dailyBudget', 'dailyBudgetAmount'),
  },
  {
    mistake: 'a budget a hundred times too large in a request',
    operation: 'createAdGroup',
    found: /heard .*"dailyMinor":180000.*, asked .*"dailyMinor":1800\D/,
    plant: sends((body) =>
      body.replace(/("dailyBudget":\{"amount":")(\d+)\.(\d\d)"/, '$1$2$3.00"'),
    ),
  },
  {
    mistake: 'a budget a hundred times too large in an answer',
    operation: 'getObject',
    found: /read .*"dailyMinor":200000.*, given .*"dailyMinor":2000\D/,
    plant: reads((object) =>
      typeof object.dailyMinor === 'number'
        ? { ...object, dailyMinor: object.dailyMinor * 100 }
        : object,
    ),
  },
  {
    mistake: 'the second page of a list never asked for',
    operation: 'listLeads',
    found: /heard .*"cursor":null.*, asked .*"cursor":"2"/,
    plant: builds((input) => ({ ...input, cursor: null })),
  },
  {
    mistake: 'the next page of a list not read',
    operation: 'findByMarker',
    found: /read .*"nextCursor":null.*, given .*"nextCursor":"DgExampleToken_2"/,
    plant: reads((page) => ({ ...page, nextCursor: null })),
  },
  {
    mistake: 'the id of the parent in a request',
    operation: 'setStatus',
    found: /heard .*"id":"140000001".*, asked .*"id":"120000001"/,
    plant: builds((input) => ({ ...input, id: input.parentId ?? input.id })),
  },
  {
    mistake: 'the ids of two objects of an answer swapped',
    operation: 'listLeadForms',
    found: /read .*"id":"6083","name":"Quote \[gh78\]".*, given .*"id":"6755260984438374400"/,
    plant: reads((page) => ({
      ...page,
      items: page.items.map((item, at, all) => ({ ...item, id: all.at(at - 1)?.id })),
    })),
  },
];
