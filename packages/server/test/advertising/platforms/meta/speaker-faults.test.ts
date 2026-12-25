// @vitest-environment node
// The proof that the check finds what it is there for (Q41.1504): a renamed member, an amount in a wrong
// unit, a dropped page of a list and a swapped id, each planted in a copy of the wire.
import {
  metaAds,
  metaInstagram,
  metaLeadSubscription,
  type WireRequest,
  type WireResponse,
  wire,
} from '@erp/ads-wire-meta';
import { describe, expect, it } from 'vitest';
import {
  FAULTS,
  faultyOperation,
  faultyWire,
  type MetaFault,
  type Planted,
  placesInAnswer,
  placesInRequest,
  plant,
} from './faults.ts';
import { type AnyOperation, allOperations, type WireFixture, wireFixtures } from './fixtures.ts';
import { metaSpeaker } from './speaker.ts';
import { checkSpeaker } from './speaker-check.ts';

const check = (operations: ReadonlyMap<string, AnyOperation>) =>
  checkSpeaker(metaSpeaker, operations);
const folderOf = (name: string) => name.replace('manager.', '');
/** The operations at which something was found: a finding begins with the folder of its fixture. */
const foundAt = (findings: readonly string[]) => [
  ...new Set(findings.map((one) => one.split(/[/:]/)[0])),
];

// Every place where a fault can stand, from what the wire sends and what it reads.

const recorded = ({ response }: WireFixture): WireResponse => ({
  status: response?.status ?? 200,
  headers: response?.headers ?? {},
  body: new TextEncoder().encode(response?.bodyText ?? JSON.stringify(response?.body)),
});
const AMOUNTS = ['daily_budget', 'lifetime_budget', 'spend_cap', 'amount_spent', 'spend'];
/** An amount that a request asks for stands in its answer, also where no recorded answer has one. */
function amountsAsked({ url }: WireRequest): Planted[] {
  const fields = (new URL(url).searchParams.get('fields') ?? '').split(',');
  return AMOUNTS.filter((member) => fields.includes(member)).map((member) => ({
    ...{ fault: 'budget_unit', side: 'answer', member },
  }));
}
function placesAt(fixture: WireFixture, operation: AnyOperation, fault: MetaFault): Planted[] {
  const { kind, ctx, input } = fixture;
  if (kind === 'build') {
    const request = operation.build(ctx, input);
    return [
      ...placesInRequest(fault, request),
      ...(fault === 'budget_unit' ? amountsAsked(request) : []),
    ];
  }
  // Errors too: a wire that lost the text of an error, or the field Meta blames, must show as well.
  return placesInAnswer(fault, operation, ctx, input, recorded(fixture));
}
function placesOf(name: string, operation: AnyOperation, fault: MetaFault): Planted[] {
  const all = wireFixtures
    .filter((one) => one.operation === name)
    .flatMap((one) => placesAt(one, operation, fault));
  return [...new Map(all.map((at) => [`${at.side} ${at.member}`, at])).values()];
}
interface Row {
  name: string;
  fault: MetaFault;
  operation: AnyOperation;
  places: Planted[];
}
const ROWS: Row[] = FAULTS.flatMap((fault) =>
  [...allOperations].map(([name, operation]) => ({
    ...{ name, fault, operation, places: placesOf(name, operation, fault) },
  })),
).filter(({ places }) => places.length > 0);
const having = (fault: MetaFault) =>
  ROWS.filter((row) => row.fault === fault).map(({ name }) => name);

const LISTS = [
  ...['listAccounts', 'listIdentities', 'listObjects', 'findByMarker', 'readFigures'],
  ...['listLeadForms', 'listLeads', 'listConversions'],
  ...['manager.findAccounts', 'manager.identityState', 'readSpendByCountry', 'readPageFields'],
];
const WITH_AMOUNTS = [
  ...['listAccounts', 'getAccount', 'listObjects', 'getObject', 'findByMarker', 'readFigures'],
  ...['createCampaign', 'createAdGroup', 'setBudget', 'setBid', 'setAccountCap', 'sendResults'],
  ...['manager.findAccounts', 'readSpendByCountry', 'readAccountCounter'],
];

describe('the wire as it is', () => {
  it('gives no finding', () => {
    expect(check(allOperations)).toEqual([]);
  });
  it('has the faults to plant in the operations that hold such a member', () => {
    expect(having('dropped_page').sort()).toEqual([...LISTS].sort());
    expect(having('budget_unit').sort()).toEqual([...WITH_AMOUNTS].sort());
    expect(having('write_without_read')).toEqual(['subscribeLeads']);
    // Every request names an account, a business, a Page or an object, or its answer does.
    for (const fault of ['renamed_member', 'swapped_id'] as const) {
      expect(having(fault).sort()).toEqual([...allOperations.keys()].sort());
    }
  });
});

describe('a wire with one fault everywhere', () => {
  it.each(FAULTS)('%s is found at each operation that has a place for it', (fault) => {
    const faulty = faultyWire(wire, fault);
    const extras = Object.entries({ ...metaAds, ...metaInstagram, ...metaLeadSubscription }).map(
      ([name, one]) => [name, faultyOperation(one as unknown as AnyOperation, fault)] as const,
    );
    const operations = new Map<string, AnyOperation>([
      ...(Object.entries(faulty.operations) as [string, AnyOperation][]),
      ...Object.entries(faulty.manager ?? {}).map(
        ([name, one]) => [`manager.${name}`, one as unknown as AnyOperation] as const,
      ),
      ...extras,
    ]);
    expect([...operations.keys()].sort()).toEqual([...allOperations.keys()].sort());
    expect(foundAt(check(operations)).sort()).toEqual(having(fault).map(folderOf).sort());
  });
  it('is a copy: the wire itself stays as it is', () => {
    const { ctx, input, request } = wireFixtures.find(
      ({ operation, kind }) => operation === 'setBudget' && kind === 'build',
    ) as WireFixture;
    const setBudget = (from: typeof wire) =>
      (from.operations.setBudget as unknown as AnyOperation).build(ctx, input);
    const before = setBudget(wire);
    expect(setBudget(faultyWire(wire, 'budget_unit')).body).not.toBe(before.body);
    expect(setBudget(wire)).toEqual(before);
    expect(JSON.parse(String(before.body))).toEqual(request?.body);
  });
});

describe('a wire with one fault at one place', () => {
  const rows = ROWS.map((row): [MetaFault, string, Row] => [row.fault, row.name, row]);
  it.each(rows)('%s in %s is found, whichever member it is', (_fault, name, row) => {
    for (const at of row.places) {
      const found = check(new Map([[name, plant(row.operation, at)]]));
      expect(foundAt(found), `${at.side}, ${at.member}`).toEqual([folderOf(name)]);
    }
  });
});
