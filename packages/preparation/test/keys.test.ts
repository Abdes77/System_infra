// @vitest-environment node
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type ChecklistDoc,
  type ChecklistItem,
  checklistSha256Input,
  type ItemKind,
  type LocalizedText,
  parseChecklistDoc,
  sameKeys,
} from '../src/index.ts';
import { doc, en, item } from './docs.ts';

const choice = (...options: [string, LocalizedText][]): ChecklistItem =>
  item('choice', { options: options.map(([key, label]) => ({ key, label })) });
const base = choice(['a', { en: 'Red', sv: 'Röd' }], ['b', en('Blue')]);

describe('sameKeys', () => {
  it('accepts a reworded item label, a new option, a removed one and another order', () => {
    const next = choice(['c', en('Green')], ['a', { en: ' Red ', sv: 'Röd' }]);
    next.label = en('Reworded');
    expect(sameKeys(doc(base), doc(next))).toEqual([]);
  });

  it('accepts a language added or dropped beside a common one', () => {
    const next = choice(['a', { en: 'Red', de: 'Rot' }], ['b', { en: 'Blue', sv: 'Blå' }]);
    expect(sameKeys(doc(base), doc(next))).toEqual([]);
  });

  it.each<[string, LocalizedText]>([
    ['another text in one common language', { en: 'Red', sv: 'Grön' }],
    ['another text in the only common language', { en: 'Green' }],
    ['no common language', { de: 'Red' }],
  ])('refuses an option with %s', (_name, label) => {
    expect(sameKeys(doc(base), doc(choice(['a', label], ['b', en('Blue')])))).toEqual([
      { path: 'sections.0.items.0.options.0.key', code: 'option_reused' },
    ]);
  });

  it('refuses another kind for an item key, also in another section', () => {
    const next = doc(item('text', {}, 'other'));
    next.sections.push({ key: 'n', label: en('N'), items: [item('text', {}, base.key)] });
    expect(sameKeys(doc(base), next)).toEqual([
      { path: 'sections.1.items.0.kind', code: 'kind_changed' },
    ]);
  });

  it('asks every earlier version, so a removed option never returns as something else', () => {
    const first = doc(base);
    const second = doc(choice(['b', en('Blue')], ['c', en('Green')]));
    const third = doc(choice(['a', en('Black')], ['b', en('Blue')]));
    expect(sameKeys(second, third)).toEqual([]);
    expect(sameKeys(first, third)).toHaveLength(1);
  });
});

// ---------- generated documents ----------

const word = fc.string({ minLength: 1, maxLength: 12 });
const text = fc.record({ en: word, sv: word }, { requiredKeys: ['en'] });
const state = fc.subarray(['remark', 'fail'] as ('remark' | 'fail')[]);

const anItem = fc
  .record(
    {
      kind: fc.constantFrom<ItemKind>('check', 'choice', 'number', 'text', 'date', 'photo'),
      label: text,
      help: fc.option(text),
      required: fc.boolean(),
      labels: fc.array(text, { minLength: 2, maxLength: 4 }),
      decimals: fc.constantFrom(0 as const, 1 as const, 2 as const, 3 as const),
      states: state,
      mayNotApply: fc.boolean(),
      least: fc.integer({ min: 0, max: 5 }),
    },
    {
      requiredKeys: ['kind', 'label', 'help', 'required', 'labels', 'decimals', 'states', 'least'],
    },
  )
  .map(
    ({ kind, labels, decimals, states, least, ...rest }): ChecklistItem => ({
      key: 'x',
      kind,
      ...rest,
      photos: { least, most: least + 1 },
      ...(kind === 'choice'
        ? { options: labels.map((label, i) => ({ key: `o${i}`, label })) }
        : {}),
      ...(kind === 'number' ? { number: { min: '-5', max: '1000', decimals, measure: null } } : {}),
      ...(kind === 'check' ? { photoWhen: states, noteWhen: states } : {}),
    }),
  );

const aDoc = fc
  .array(fc.array(anItem, { minLength: 1, maxLength: 5 }), { minLength: 1, maxLength: 4 })
  .map(
    (sections): ChecklistDoc => ({
      format: 1,
      sections: sections.map((items, s) => ({
        key: `s${s}`,
        label: en('S'),
        items: items.map((it_, i) => ({ ...it_, key: `i${s}_${i}` })),
      })),
    }),
  );

const itemsOf = (d: ChecklistDoc) => d.sections.flatMap((s) => s.items);

describe('generated documents', () => {
  it('parse, serialise, parse gives the same, and a document keeps its own keys', async () => {
    await fc.assert(
      fc.property(aDoc, (generated) => {
        const first = parseChecklistDoc(generated);
        const second = parseChecklistDoc(JSON.parse(checklistSha256Input(first)));
        expect(second).toEqual(first);
        expect(checklistSha256Input(second)).toBe(checklistSha256Input(first));
        expect(sameKeys(first, first)).toEqual([]);
      }),
    );
  });

  it('a changed kind is always found', async () => {
    await fc.assert(
      fc.property(aDoc, fc.nat(), (old, pick) => {
        const next = structuredClone(old);
        const all = itemsOf(next);
        const target = all[pick % all.length] as ChecklistItem;
        target.kind = target.kind === 'text' ? 'date' : 'text';
        expect(sameKeys(old, next).map((i) => i.code)).toEqual(['kind_changed']);
      }),
    );
  });

  it('a reused option key is always found', async () => {
    const withChoice = aDoc.filter((d) => itemsOf(d).some((i) => i.kind === 'choice'));
    await fc.assert(
      fc.property(withChoice, fc.nat(), fc.nat(), (old, pick, other) => {
        const next = structuredClone(old);
        const choices = itemsOf(next).filter((i) => i.options);
        const options = (choices[pick % choices.length] as ChecklistItem).options ?? [];
        const option = options[other % options.length];
        if (!option) throw new Error('no option');
        option.label = { en: `${option.label.en} else` };
        expect(sameKeys(old, next).map((i) => i.code)).toEqual(['option_reused']);
      }),
    );
  });
});
