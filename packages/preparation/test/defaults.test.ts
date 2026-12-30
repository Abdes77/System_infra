// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  type ChecklistDoc,
  incomplete,
  type LocalizedText,
  NEUTRAL_CHECKLISTS,
  parseChecklistDoc,
} from '../src/index.ts';

const texts = (doc: ChecklistDoc): LocalizedText[] =>
  doc.sections.flatMap((s) => [
    s.label,
    ...s.items.flatMap((i) => [
      i.label,
      ...(i.help ? [i.help] : []),
      ...(i.options ?? []).map((o) => o.label),
      ...(i.number?.measure ? [i.number.measure] : []),
    ]),
  ]);

describe('the neutral checklists', () => {
  it('are the arrival check and the one before handing over', () => {
    expect(NEUTRAL_CHECKLISTS.map((c) => [c.key, c.name.en])).toEqual([
      ['neutral.arrival', 'Arrival check'],
      ['neutral.before_handover', 'Before handing over'],
    ]);
  });

  it.each(NEUTRAL_CHECKLISTS)('$key parses and is complete in both languages', ({ name, doc }) => {
    expect(parseChecklistDoc(doc)).toEqual(doc);
    for (const text of [name, ...texts(doc)]) {
      expect(Object.keys(text).sort()).toEqual(['en', 'sv']);
      expect(text.en?.trim()).toBeTruthy();
      expect(text.sv?.trim()).toBeTruthy();
      expect(`${text.en} ${text.sv}`).not.toMatch(/hull|boat|båt|vehicle|fordon|engine|motor/i);
    }
  });

  it("asks four photos of the outside at arrival, and a reading that is the unit's", () => {
    const arrival = NEUTRAL_CHECKLISTS[0];
    if (!arrival) throw new Error('no arrival check');
    expect(
      incomplete(arrival.doc, [], [], { photosPossible: true }).filter(
        (m) => m.missing === 'photo',
      ),
    ).toEqual([{ itemKey: 'outside_photos', missing: 'photo' }]);
    const items = arrival.doc.sections.flatMap((s) => s.items);
    expect(items.find((i) => i.key === 'outside_photos')?.photos?.least).toBe(4);
    expect(items.filter((i) => i.reading === 'usage')).toHaveLength(1);
  });
});
