import { describe, expect, it } from 'vitest';

import { CORE_CATEGORIES, isKnowledgeCategory, KNOWLEDGE_CATEGORIES } from '../src/categories.ts';
import * as root from '../src/index.ts';

describe('knowledge categories', () => {
  it('are the fourteen, in order', () => {
    expect([...KNOWLEDGE_CATEGORIES]).toEqual([
      'services',
      'service_area',
      'hours',
      'licenses',
      'warranties',
      'financing',
      'team',
      'brands',
      'reviews',
      'differentiators',
      'pricing',
      'policies',
      'faq',
      'other',
    ]);
  });

  it('recognises a category and nothing else', () => {
    for (const c of KNOWLEDGE_CATEGORIES) expect(isKnowledgeCategory(c)).toBe(true);
    for (const x of ['', 'Services', 'toString', 'other ', null, undefined, 3, {}]) {
      expect(isKnowledgeCategory(x)).toBe(false);
    }
  });

  it('has six core categories, all categories', () => {
    expect([...CORE_CATEGORIES]).toEqual([
      'services',
      'service_area',
      'hours',
      'licenses',
      'warranties',
      'financing',
    ]);
    for (const c of CORE_CATEGORIES) expect(isKnowledgeCategory(c)).toBe(true);
  });

  it('is exported from the package root as well', () => {
    expect(root.KNOWLEDGE_CATEGORIES).toBe(KNOWLEDGE_CATEGORIES);
    expect(root.CORE_CATEGORIES).toBe(CORE_CATEGORIES);
  });
});
