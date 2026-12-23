// Where a provider invoice ships to (T15US04a). Pure.
import { describe, expect, it } from 'vitest';
import { type ShipToInput, shipToOf } from '../../../../src/invoicing/us-tax/ship-to.ts';

const EMPTY = { country: null, line1: null, city: null, region: null, postalCode: null };
const address = (over: Partial<ShipToInput> = {}): ShipToInput => ({ ...EMPTY, ...over });
const CUSTOMER = address({
  country: 'US',
  line1: '2 Customer Road',
  city: 'Albany',
  region: 'NY',
  postalCode: '12207',
});

describe('shipToOf', () => {
  it('takes all five from the invoice when it has any, the empty ones too', () => {
    expect(shipToOf(address({ city: 'Austin' }), CUSTOMER)).toEqual({
      from: 'invoice',
      shipTo: { ...EMPTY, city: 'Austin' },
    });
  });

  it('keeps the group of an invoice with only a country, and puts no country in', () => {
    expect(shipToOf(address({ country: 'DE' }), CUSTOMER)).toEqual({
      from: 'invoice',
      shipTo: { ...EMPTY, country: 'DE' },
    });
    expect(shipToOf(address({ line1: 'x' }), CUSTOMER).shipTo.country).toBeNull();
  });

  it('takes all five from the customer when the invoice has none', () => {
    const invoice = address({ country: '', line1: '  ', city: '\t', region: undefined });
    expect(shipToOf(invoice, CUSTOMER)).toEqual({ from: 'customer', shipTo: CUSTOMER });
  });

  it('gives a value back as it is, not trimmed, and white space only as null', () => {
    expect(shipToOf(address({ line1: ' 1 Main St ', city: '   ' }), null).shipTo).toEqual({
      ...EMPTY,
      line1: ' 1 Main St ',
    });
  });

  it('answers none without a customer and with an empty one', () => {
    for (const customer of [null, address(), address({ city: ' ' })]) {
      expect(shipToOf(address(), customer)).toEqual({ from: 'none', shipTo: EMPTY });
    }
  });

  it('changes no input', () => {
    const invoice = Object.freeze(address({ city: '' }));
    const customer = Object.freeze({ ...CUSTOMER });
    shipToOf(invoice, customer);
    expect([invoice.city, customer]).toEqual(['', CUSTOMER]);
  });
});
