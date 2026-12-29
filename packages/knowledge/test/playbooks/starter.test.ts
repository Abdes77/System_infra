// Adapted from the starter case of packages/knowledge/src/playbooks/document.test.ts of the owner's
// repository (THIRD_PARTY.md).
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import {
  completenessIssues,
  PLACEHOLDER_PLAYBOOK_SLUGS,
  parsePlaybookDocument,
  placeholderPlaybook,
  starterPlaybook,
} from '../../src/playbooks/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

describe('starterPlaybook', () => {
  it.each([...PLACEHOLDER_PLAYBOOK_SLUGS, 'pest-control'])(
    'gives %s a document that can be stored but is not research',
    (segment) => {
      const starter = starterPlaybook(segment);
      expect(starter.document).toEqual(placeholderPlaybook(segment).document);
      expect(parsePlaybookDocument(starter.document).ok).toBe(true);
      // Without sources or prices, so never mistaken for a generated one.
      expect(starter.document.sources).toEqual([]);
      expect(starter.document.priceNorms).toEqual([]);
      expect(completenessIssues(starter.document).length).toBeGreaterThan(0);
    },
  );

  it('names the built-in document it used', () => {
    for (const slug of PLACEHOLDER_PLAYBOOK_SLUGS) expect(starterPlaybook(slug).basedOn).toBe(slug);
    expect(starterPlaybook('pest-control').basedOn).toBe('general');
  });
});

describe('a built-in document that breaks a rule', () => {
  afterEach(() => {
    vi.doUnmock('../../src/playbooks/placeholders.ts');
    vi.resetModules();
  });

  it('is an error, never a starter', async () => {
    const { document } = placeholderPlaybook('roofing');
    vi.resetModules();
    vi.doMock('../../src/playbooks/placeholders.ts', () => ({
      placeholderPlaybook: () => ({
        slug: 'roofing',
        document: { ...document, seasonalPatterns: ['A repair is $450 in spring.'] },
      }),
    }));
    const starter = await import('../../src/playbooks/starter.ts');
    expect(() => starter.starterPlaybook('roofing')).toThrow('"roofing" does not pass the checks');
  });
});
