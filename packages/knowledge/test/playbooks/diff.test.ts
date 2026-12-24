// Adapted from the `diffPlaybooks` cases of packages/knowledge/src/playbooks/document.test.ts of
// the owner's repository (THIRD_PARTY.md), with the price norms in minor units.
import { describe, expect, it } from 'vitest';

import {
  diffPlaybooks,
  PLAYBOOK_SECTIONS,
  type PlaybookDocument,
  summarizeDiff,
} from '../../src/playbooks/index.ts';
import { ROOFING_PLAYBOOK } from './fixtures.ts';

type Entry<S extends keyof PlaybookDocument> = PlaybookDocument[S][number];

const doc = (change: Partial<PlaybookDocument>): PlaybookDocument => ({
  ...ROOFING_PLAYBOOK,
  ...change,
});

describe('diffPlaybooks', () => {
  it('finds nothing between a document and itself', () => {
    const diff = diffPlaybooks(ROOFING_PLAYBOOK, structuredClone(ROOFING_PLAYBOOK));
    expect(diff.identical).toBe(true);
    expect(diff.changedSections).toEqual([]);
    expect(summarizeDiff(diff)).toBe('No changes');
    expect(diff.sections.map((section) => section.section)).toEqual([...PLAYBOOK_SECTIONS]);
  });

  it('tells added, removed, changed and reordered entries apart', () => {
    const [q1, q2, ...rest] = ROOFING_PLAYBOOK.qualificationQuestions as [
      Entry<'qualificationQuestions'>,
      Entry<'qualificationQuestions'>,
      ...Entry<'qualificationQuestions'>[],
    ];
    const after = doc({
      commonJobs: [
        ...ROOFING_PLAYBOOK.commonJobs.slice(1),
        { name: 'Skylight installation', scope: 'Cutting in and flashing a new skylight.' },
      ],
      objections: ROOFING_PLAYBOOK.objections.map((item, index) =>
        index === 0 ? { ...item, response: 'Often, yes. The team checks first.' } : item,
      ),
      qualificationQuestions: [q2, q1, ...rest],
      priceNorms: ROOFING_PLAYBOOK.priceNorms.map((norm, index) =>
        index === 0 ? { ...norm, highMinor: 210_000 } : norm,
      ),
      sources: ROOFING_PLAYBOOK.sources.map((source, index) =>
        // The same page written differently is the same source.
        index === 0 ? { ...source, url: `${source.url}/` } : source,
      ),
    });
    const diff = diffPlaybooks(ROOFING_PLAYBOOK, after);
    const section = (name: string) => diff.sections.find((entry) => entry.section === name);

    expect(diff.changedSections).toEqual([
      'commonJobs',
      'qualificationQuestions',
      'objections',
      'priceNorms',
      'sources',
    ]);
    expect(section('commonJobs')?.added).toEqual([after.commonJobs.at(-1)]);
    expect(section('commonJobs')?.removed).toEqual([ROOFING_PLAYBOOK.commonJobs[0]]);
    expect(section('commonJobs')?.unchanged).toBe(4);
    expect(section('objections')?.changed).toEqual([
      { before: ROOFING_PLAYBOOK.objections[0], after: after.objections[0] },
    ]);
    expect(section('qualificationQuestions')).toMatchObject({
      added: [],
      removed: [],
      changed: [],
      reordered: true,
    });
    expect(section('priceNorms')?.changed).toHaveLength(1);
    expect(section('sources')).toMatchObject({ added: [], removed: [], reordered: false });
    expect(section('sources')?.changed).toHaveLength(1);
    expect(summarizeDiff(diff)).toBe(
      'commonJobs (+1, -1); qualificationQuestions (reordered); objections (~1); priceNorms (~1); sources (~1)',
    );
  });

  it('tells price norms apart by job, unit and region: another currency is a change', () => {
    const [first, ...rest] = ROOFING_PLAYBOOK.priceNorms as [
      Entry<'priceNorms'>,
      ...Entry<'priceNorms'>[],
    ];
    const norms = (norm: Partial<Entry<'priceNorms'>>) =>
      diffPlaybooks(ROOFING_PLAYBOOK, doc({ priceNorms: [{ ...first, ...norm }, ...rest] }));
    expect(summarizeDiff(norms({ currency: 'EUR' }))).toBe('priceNorms (~1)');
    for (const other of [{ job: 'Patch' }, { unit: 'per hour' }, { region: 'Southeast' }]) {
      expect(summarizeDiff(norms(other))).toBe('priceNorms (+1, -1)');
    }
  });
});
