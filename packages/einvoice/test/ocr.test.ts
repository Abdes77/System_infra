import { describe, expect, it } from 'vitest';
import { ocrOk, swedishOcr } from '../src/index.ts';
import { luhnDigit, luhnOk } from '../src/luhn.ts';

describe('luhn', () => {
  it('checks and makes the check digit', () => {
    expect(luhnOk('5560360793')).toBe(true);
    expect(luhnOk('5560360794')).toBe(false);
    expect(luhnDigit('556036079')).toBe('3');
    expect(luhnOk('')).toBe(false);
    expect(luhnOk('12a')).toBe(false);
  });
});

describe('swedishOcr', () => {
  it('adds the check digit and, when asked, the length digit', () => {
    expect(swedishOcr('12345')).toBe('123455');
    expect(swedishOcr('12345', { lengthDigit: true })).toBe('1234574');
    expect(swedishOcr('0')).toBe('00');
    expect(swedishOcr('1', { lengthDigit: true })).toBe('133');
    expect(swedishOcr('4711')).toBe('47118');
  });
  it('allows at most 25 digits', () => {
    expect(swedishOcr('9'.repeat(23), { lengthDigit: true })).toBe(`${'9'.repeat(23)}52`);
    expect(swedishOcr('9'.repeat(24))).toBe(`${'9'.repeat(24)}4`);
    expect(() => swedishOcr('9'.repeat(24), { lengthDigit: true })).toThrow(RangeError);
    expect(() => swedishOcr('9'.repeat(25))).toThrow(RangeError);
  });
  it('refuses anything but digits', () => {
    for (const s of ['', '12a', '1 2', '-1']) expect(() => swedishOcr(s)).toThrow(RangeError);
  });
});

describe('ocrOk', () => {
  it('checks the Luhn digit', () => {
    expect(ocrOk('123455')).toBe(true);
    expect(ocrOk('123456')).toBe(false);
    expect(ocrOk('00')).toBe(true);
    expect(ocrOk('0')).toBe(false);
  });
  it('checks the length digit when asked', () => {
    expect(ocrOk('1234574', { lengthDigit: true })).toBe(true);
    expect(ocrOk('1234566')).toBe(true);
    expect(ocrOk('1234566', { lengthDigit: true })).toBe(false);
  });
  it('refuses other text and never throws', () => {
    for (const s of ['12 3455', ' 123455', '', `${'9'.repeat(25)}5`]) expect(ocrOk(s)).toBe(false);
    expect(ocrOk(`${'9'.repeat(24)}4`)).toBe(true);
    expect(ocrOk(null as unknown as string)).toBe(false);
  });
  it('round-trips', () => {
    for (const d of ['1', '98765', '1'.repeat(23)]) {
      expect(ocrOk(swedishOcr(d))).toBe(true);
      expect(ocrOk(swedishOcr(d, { lengthDigit: true }), { lengthDigit: true })).toBe(true);
    }
  });
});
