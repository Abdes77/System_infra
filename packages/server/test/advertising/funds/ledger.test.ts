/** The ledger against its expected results of TADYS02, which take the implementation as a parameter. */
import { describe, it } from 'vitest';
import {
  ledgerView,
  planBooking,
  planSpend,
  stateFor,
} from '../../../src/advertising/funds/ledger.ts';
import type { LedgerApi } from '../../../src/advertising/funds/types.ts';
import { ledgerCases } from './ledger.cases.ts';
import { ledgerProperties } from './ledger.properties.ts';

const RUNS = 300;
const ledger: LedgerApi = { ledgerView, stateFor, planBooking, planSpend };

describe('ledger: cases', () => {
  it.each(ledgerCases(ledger))('$name', ({ run }) => run());
});

describe('ledger: properties', () => {
  it.each(ledgerProperties(ledger, RUNS))('$name', ({ run }) => run());
});
