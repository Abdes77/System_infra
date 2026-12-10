// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { categoryNeedsExemption, EXEMPTION_CODES, TAX_CATEGORIES } from '../src/categories.ts';
import * as barrel from '../src/index.ts';
import type { TaxCategory } from '../src/types.ts';

describe('TAX_CATEGORIES', () => {
  it('lists the nine categories in the order of the design, frozen', () => {
    expect([...TAX_CATEGORIES]).toEqual(['S', 'Z', 'E', 'AE', 'K', 'G', 'O', 'L', 'M']);
    expect(Object.isFrozen(TAX_CATEGORIES)).toBe(true);
  });
});

describe('EXEMPTION_CODES', () => {
  it('holds the codes the starter sets and the design name', () => {
    for (const code of [
      'VATEX-EU-AE',
      'VATEX-EU-IC',
      'VATEX-EU-G',
      'VATEX-EU-O',
      'VATEX-EU-79-C',
      'VATEX-EU-132',
      'VATEX-EU-132-1A',
      'VATEX-EU-143-1A',
      'VATEX-EU-148-A',
      'VATEX-EU-151-1A',
      'VATEX-EU-309',
      'VATEX-EU-D',
      'VATEX-EU-F',
      'VATEX-EU-I',
      'VATEX-EU-J',
    ]) {
      expect(EXEMPTION_CODES).toContain(code);
    }
  });
  it('has only unique codes of the shape of the tax_codes column check, frozen', () => {
    expect(new Set(EXEMPTION_CODES).size).toBe(EXEMPTION_CODES.length);
    for (const code of EXEMPTION_CODES) {
      expect(code).toMatch(/^VATEX-[A-Z0-9-]{1,40}$/);
      expect(code.startsWith('VATEX-EU-')).toBe(true);
    }
    expect(Object.isFrozen(EXEMPTION_CODES)).toBe(true);
  });
});

describe('categoryNeedsExemption', () => {
  it('is true for E, AE, K, G and O only', () => {
    const needs = TAX_CATEGORIES.filter((c) => categoryNeedsExemption(c));
    expect(needs).toEqual(['E', 'AE', 'K', 'G', 'O']);
    for (const c of ['S', 'Z', 'L', 'M'] as TaxCategory[]) {
      expect(categoryNeedsExemption(c)).toBe(false);
    }
  });
});

describe('index', () => {
  it('exports the names of this file', () => {
    expect(barrel.TAX_CATEGORIES).toBe(TAX_CATEGORIES);
    expect(barrel.EXEMPTION_CODES).toBe(EXEMPTION_CODES);
    expect(barrel.categoryNeedsExemption).toBe(categoryNeedsExemption);
  });
});
