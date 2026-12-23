// Shared by the files of this folder: the shipped `us` pack, a buyer, a line and the fake tax
// provider over a folder of the caller's own. No database, no network.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type CountryPack, packFor } from '@erp/country-packs';
import { fakeTaxProvider } from '../../../../src/adapters/tax-provider-fake.ts';
import {
  planUsTax,
  type UsTaxBuyer,
  type UsTaxLine,
  type UsTaxPlan,
  type UsTaxPlanInput,
} from '../../../../src/invoicing/us-tax/plan.ts';
import { taxRequestOf } from '../../../../src/invoicing/us-tax/request.ts';

export const ACCOUNT = 'acct_rulesTest0001';
export const TAX_DATE = '2026-06-15';

export function usPack(): CountryPack {
  const answer = packFor('US');
  if (!answer.ok) throw new Error('the us pack is shipped');
  return answer.pack;
}

export const REGISTRATIONS: UsTaxPlanInput['registrations'] = ['CA', 'NY', 'TX'].map((region) => ({
  country: 'US',
  region,
  scheme: 'us_sales_tax',
}));

export function buyer(over: Partial<UsTaxBuyer> = {}): UsTaxBuyer {
  return {
    country: 'US',
    line1: '1 Test Street',
    city: 'Testville',
    region: 'CA',
    postalCode: '94103',
    vatNumber: null,
    vatValid: null,
    taxExempt: false,
    ...over,
  };
}

export function line(over: Partial<UsTaxLine> = {}): UsTaxLine {
  return {
    id: 'line-1',
    net: 10_000,
    quantity: '1',
    supply: 'goods',
    taxClass: null,
    ...over,
  };
}

export function plan(input: Partial<UsTaxPlanInput> = {}) {
  return planUsTax({
    pack: usPack(),
    registrations: REGISTRATIONS,
    buyer: buyer(),
    lines: [line()],
    ...input,
  });
}

export function okPlan(input: Partial<UsTaxPlanInput> = {}): UsTaxPlan {
  const result = plan(input);
  if (!result.ok) throw new Error(`plan refused: ${JSON.stringify(result.issues)}`);
  return result;
}

export async function fakeStore() {
  const dir = await mkdtemp(join(tmpdir(), 'us-tax-rules-'));
  const provider = fakeTaxProvider({ dir, now: () => new Date(`${TAX_DATE}T12:00:00Z`) });
  return {
    async calculate(taxPlan: UsTaxPlan, to: UsTaxBuyer) {
      const request = taxRequestOf(taxPlan, { currency: 'USD', taxDate: TAX_DATE, buyer: to });
      const answer = await provider.calculate(ACCOUNT, request);
      if (!answer.ok) throw new Error(answer.detail);
      return answer;
    },
    remove: () => rm(dir, { recursive: true, force: true }),
  };
}
