// The expected answers of `rates` (spec Q41.202 to Q41.204), checked against `../reference.ts`.
import type { Case } from './types.ts';

type Members = Record<string, unknown>;

const ZEROS = {
  days: 0,
  spendMinor: 0,
  impressions: 0,
  clicks: 0,
  leads: 0,
  customers: 0,
  valueMinor: 0,
};
const NULLS = {
  clickRate: null,
  leadRate: null,
  customerRate: null,
  costPerClick: null,
  costPerLead: null,
  costPerCustomer: null,
  returnOnSpend: null,
};

/** The rates of a `Totals` in which only the named members are not 0. */
const gives = (name: string, figures: Members, result: Members): Case => ({
  name: `rates: ${name}`,
  args: [{ ...ZEROS, ...figures }],
  result: { ...NULLS, ...result },
});
const refuses = (name: string, args: unknown[], path: string): Case => ({
  name: `rates: ${name}`,
  args,
  throws: `rates: ${path}`,
});

/** Every quotient of these is above 0; each case below takes one divisor away. */
const FULL = {
  days: 7,
  spendMinor: 7000,
  impressions: 10000,
  clicks: 200,
  leads: 8,
  customers: 2,
  valueMinor: 21000,
};
const FULL_RATES = {
  clickRate: 0.02,
  leadRate: 0.04,
  customerRate: 0.25,
  costPerClick: 35,
  costPerLead: 875,
  costPerCustomer: 3500,
  returnOnSpend: 3,
};

const WHOLES = ['spendMinor', 'impressions', 'clicks', 'valueMinor', 'days'];
const PARTS = ['leads', 'customers'];
const BAD: [name: string, value: unknown, members: string[]][] = [
  ['-1', -1, WHOLES],
  ['0.5', 0.5, WHOLES],
  ['the last number below 0', -5e-324, PARTS],
  ['MAX_SAFE_INTEGER + 1', 2 ** 53, [...WHOLES, ...PARTS]],
  ['NaN', Number.NaN, [...WHOLES, ...PARTS]],
  ['Infinity', Number.POSITIVE_INFINITY, [...WHOLES, ...PARTS]],
  ['null', null, [...WHOLES, ...PARTS]],
  ['undefined', undefined, [...WHOLES, ...PARTS]],
  ['a text', '1', [...WHOLES, ...PARTS]],
];

export const CASES: Case[] = [
  gives(
    'spec row 1',
    {
      days: 1,
      spendMinor: 123456,
      impressions: 48000,
      clicks: 960,
      leads: 37.5,
      customers: 6,
      valueMinor: 900000,
    },
    {
      clickRate: 0.02,
      leadRate: 0.039063,
      customerRate: 0.16,
      costPerClick: 128.6,
      costPerLead: 3292.16,
      costPerCustomer: 20576,
      returnOnSpend: 7.290047,
    },
  ),
  gives('spec row 2', {}, {}),
  refuses('spec row 3', [{ ...ZEROS, days: 1, spendMinor: 1, impressions: -1 }], 't.impressions'),

  // each divisor of 0 alone
  gives('every divisor above 0', FULL, FULL_RATES),
  gives(
    'no spending',
    { ...FULL, spendMinor: 0 },
    {
      ...FULL_RATES,
      costPerClick: 0,
      costPerLead: 0,
      costPerCustomer: 0,
      returnOnSpend: null,
    },
  ),
  gives('no impressions', { ...FULL, impressions: 0 }, { ...FULL_RATES, clickRate: null }),
  gives(
    'no clicks',
    { ...FULL, clicks: 0 },
    {
      ...FULL_RATES,
      clickRate: 0,
      leadRate: null,
      costPerClick: null,
    },
  ),
  gives(
    'no leads',
    { ...FULL, leads: 0 },
    {
      ...FULL_RATES,
      leadRate: 0,
      customerRate: null,
      costPerLead: null,
    },
  ),
  gives(
    'no customers',
    { ...FULL, customers: 0 },
    {
      ...FULL_RATES,
      customerRate: 0,
      costPerCustomer: null,
    },
  ),
  gives('no value', { ...FULL, valueMinor: 0 }, { ...FULL_RATES, returnOnSpend: 0 }),
  gives('the number of days changes nothing', { ...FULL, days: 0 }, FULL_RATES),

  // sizes and rounding
  gives(
    'rates above 1',
    { spendMinor: 1, impressions: 2, clicks: 3, leads: 4.5, customers: 9, valueMinor: 1 },
    {
      clickRate: 1.5,
      leadRate: 1.5,
      customerRate: 2,
      costPerClick: 0.333333,
      costPerLead: 0.222222,
      costPerCustomer: 0.111111,
      returnOnSpend: 1,
    },
  ),
  gives(
    'rounded up and down at the 6th decimal',
    {
      spendMinor: 3000000,
      impressions: 3000000,
      clicks: 1,
      leads: 1.5,
      customers: 1,
      valueMinor: 2,
    },
    {
      clickRate: 0, // 0.00000033…
      leadRate: 1.5,
      customerRate: 0.666667,
      costPerClick: 3000000,
      costPerLead: 2000000,
      costPerCustomer: 3000000,
      returnOnSpend: 0.000001, // 0.00000066…
    },
  ),
  gives(
    'from 4503599627.370496 on a quotient keeps its digits',
    { spendMinor: 1000000000000000, clicks: 3, leads: 200000, customers: 400000 },
    {
      leadRate: 66666.666667,
      customerRate: 2,
      costPerClick: 333333333333333.3, // steps of 0.0625
      costPerLead: 5000000000,
      costPerCustomer: 2500000000,
      returnOnSpend: 0,
    },
  ),

  // a quotient that is not finite (section 2 of the contract, point 1)
  gives(
    'the smallest number of leads',
    { spendMinor: 1, impressions: 1, clicks: 1, leads: 5e-324, customers: 1, valueMinor: 1 },
    {
      clickRate: 1,
      leadRate: 0,
      customerRate: null,
      costPerClick: 1,
      costPerLead: null,
      costPerCustomer: 1,
      returnOnSpend: 1,
    },
  ),
  gives(
    'the smallest number of customers',
    { spendMinor: 1, impressions: 1, clicks: 1, leads: 1, customers: 5e-324, valueMinor: 1 },
    {
      clickRate: 1,
      leadRate: 1,
      customerRate: 0,
      costPerClick: 1,
      costPerLead: 1,
      costPerCustomer: null,
      returnOnSpend: 1,
    },
  ),
  gives(
    'the smallest number of both, nothing spent',
    { clicks: 1, leads: 5e-324, customers: 5e-324 },
    { leadRate: 0, customerRate: 1, costPerClick: 0, costPerLead: 0, costPerCustomer: 0 },
  ),
  gives(
    'the largest power of 2 that is finite: 1 / 2^-1023',
    { spendMinor: 1, leads: 2 ** -1023, customers: 1 },
    {
      customerRate: 2 ** 1023,
      costPerLead: 2 ** 1023,
      costPerCustomer: 1,
      returnOnSpend: 0,
    },
  ),
  gives(
    'just past the finite numbers: 1 / 2^-1025',
    { spendMinor: 1, leads: 2 ** -1025, customers: 1 },
    { customerRate: null, costPerLead: null, costPerCustomer: 1, returnOnSpend: 0 },
  ),

  // -0 and extra members
  gives(
    '-0 in every member',
    {
      days: -0,
      spendMinor: -0,
      impressions: -0,
      clicks: -0,
      leads: -0,
      customers: -0,
      valueMinor: -0,
    },
    {},
  ),
  gives(
    '-0 clicks over impressions',
    { impressions: 5, clicks: -0, valueMinor: 5, spendMinor: -0 },
    { clickRate: 0 },
  ),
  gives(
    '-0 leads, value and spending over a divisor above 0',
    { spendMinor: 5, clicks: 5, leads: -0, valueMinor: -0 },
    { leadRate: 0, costPerClick: 1, returnOnSpend: 0 },
  ),
  gives(
    '-0 customers and spending over a divisor above 0',
    { spendMinor: -0, clicks: 5, leads: 5, customers: -0 },
    { leadRate: 1, customerRate: 0, costPerClick: 0, costPerLead: 0 },
  ),
  gives('extra members are ignored', { ...FULL, day: 5, clickRate: Number.NaN }, FULL_RATES),

  // the last accepted values
  gives(
    'MAX_SAFE_INTEGER in every member',
    {
      days: Number.MAX_SAFE_INTEGER,
      spendMinor: Number.MAX_SAFE_INTEGER,
      impressions: Number.MAX_SAFE_INTEGER,
      clicks: Number.MAX_SAFE_INTEGER,
      leads: Number.MAX_SAFE_INTEGER,
      customers: Number.MAX_SAFE_INTEGER,
      valueMinor: Number.MAX_SAFE_INTEGER,
    },
    {
      clickRate: 1,
      leadRate: 1,
      customerRate: 1,
      costPerClick: 1,
      costPerLead: 1,
      costPerCustomer: 1,
      returnOnSpend: 1,
    },
  ),
  gives(
    'MAX_SAFE_INTEGER over 1',
    {
      spendMinor: Number.MAX_SAFE_INTEGER,
      impressions: 1,
      clicks: 1,
      leads: 1,
      customers: 1,
      valueMinor: 1,
    },
    {
      clickRate: 1,
      leadRate: 1,
      customerRate: 1,
      costPerClick: 9007199254740991,
      costPerLead: 9007199254740991,
      costPerCustomer: 9007199254740991,
      returnOnSpend: 0,
    },
  ),

  // refusals
  refuses('no argument', [], 't'),
  refuses('t is null', [null], 't'),
  refuses('t is an array', [[]], 't'),
  refuses('t is a number', [5], 't'),
  ...BAD.flatMap(([name, value, members]) =>
    members.map((member) =>
      refuses(`${member} of ${name}`, [{ ...FULL, [member]: value }], `t.${member}`),
    ),
  ),

  // two bad values: the first one in the order of the contract is reported
  ...['spendMinor', 'impressions', 'clicks', 'leads', 'customers', 'valueMinor'].map(
    (member, i, all) => {
      const next = [...all, 'days'][i + 1] as string;
      return refuses(
        `${member} before ${next}`,
        [{ ...FULL, [next]: -1, [member]: -1 }],
        `t.${member}`,
      );
    },
  ),
];
