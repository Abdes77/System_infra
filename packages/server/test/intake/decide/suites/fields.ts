// The cases of fields.ts against an implementation given as an argument, called only inside `it`:
// see keys.ts beside this file.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type {
  FieldAnswer,
  FieldFacts,
  RecordAnswer,
  Stored,
} from '../../../../src/intake/decide/types.ts';
import { type Answer, type Facts, FIELD_CASES, RECORD_CASES } from '../cases/fields.ts';

export interface Fields {
  fieldHash(projectId: string, fieldId: string, value: Stored): string;
  decideField(projectId: string, f: FieldFacts): FieldAnswer;
  decideRecord(projectId: string, fields: readonly FieldFacts[]): RecordAnswer;
}

const PROJECT = 'project-1';

/** The base of a value (design D8), made here from its canonical JSON written out by hand. */
const baseOf = (projectId: string, fieldId: string, json: string): string =>
  createHash('sha256')
    .update(`${projectId}\n${fieldId}\n${json}`, 'utf8')
    .digest('hex')
    .slice(0, 16);

function factsOf(fieldId: string, { required, wins, source, here, base }: Facts): FieldFacts {
  return {
    fieldId,
    required,
    wins,
    source: source === null ? { read: false } : { read: true, value: source.value },
    here,
    base: base === null ? null : baseOf(PROJECT, fieldId, base),
  };
}

function answerOf(fieldId: string, { source, base: was }: Facts, answer: Answer): FieldAnswer {
  const json = answer.base === 'src' ? (source?.json ?? null) : was;
  return { ...answer, fieldId, base: json === null ? null : baseOf(PROJECT, fieldId, json) };
}

export function fieldsSuite({ fieldHash, decideField, decideRecord }: Fields): void {
  describe('Q40.608 fieldHash', () => {
    it('is bound to the project', () => {
      expect(fieldHash('project-1', 'name', 'Anna')).not.toBe(
        fieldHash('project-2', 'name', 'Anna'),
      );
    });
    it('is bound to the field', () => {
      expect(fieldHash(PROJECT, 'name', 'Anna')).not.toBe(fieldHash(PROJECT, 'alias', 'Anna'));
      // Where one ends and the next begins is part of the hash.
      expect(fieldHash('project-1', '2name', 'Anna')).not.toBe(
        fieldHash('project-12', 'name', 'Anna'),
      );
    });
    it('gives the empty value a hash of its own, another one per field', () => {
      const empty = fieldHash(PROJECT, 'name', null);
      expect(empty).toMatch(/^[0-9a-f]{16}$/);
      expect(empty).not.toBe(fieldHash(PROJECT, 'alias', null));
      for (const value of [0, false, 'Anna', ['a']]) {
        expect(fieldHash(PROJECT, 'name', value), String(value)).not.toBe(empty);
      }
    });
    it("tells the text 'null' from no value", () => {
      expect(fieldHash(PROJECT, 'name', 'null')).not.toBe(fieldHash(PROJECT, 'name', null));
    });
    it('tells a text from the number or boolean it spells', () => {
      expect(fieldHash(PROJECT, 'name', '7')).not.toBe(fieldHash(PROJECT, 'name', 7));
      expect(fieldHash(PROJECT, 'name', 'true')).not.toBe(fieldHash(PROJECT, 'name', true));
    });
    it('is one for money with its members in either order', () => {
      const one = fieldHash(PROJECT, 'price', { amount: 1050, currency: 'EUR' });
      expect(fieldHash(PROJECT, 'price', { currency: 'EUR', amount: 1050 })).toBe(one);
      expect(fieldHash(PROJECT, 'price', { amount: 1050, currency: 'USD' })).not.toBe(one);
      expect(fieldHash(PROJECT, 'price', { amount: 1051, currency: 'EUR' })).not.toBe(one);
    });
    it('is another one for a list in another order', () => {
      expect(fieldHash(PROJECT, 'tags', ['red', 'blue'])).not.toBe(
        fieldHash(PROJECT, 'tags', ['blue', 'red']),
      );
    });
    it('is 16 lower-case hexadecimal characters', () => {
      for (const value of ['Anna', 'ليلى', 0, true, ['a', 'b'], { amount: 1, currency: 'EUR' }]) {
        expect(fieldHash(PROJECT, 'name', value)).toMatch(/^[0-9a-f]{16}$/);
      }
    });
    it('is the beginning of the SHA-256 of the project, the field and the canonical JSON', () => {
      const values: [Stored, string][] = [
        ['Zoë "Z" Brinkhuis', '"Zoë \\"Z\\" Brinkhuis"'],
        [12.5, '12.5'],
        [false, 'false'],
        [null, 'null'],
        [['red', 'blue'], '["red","blue"]'],
        [{ currency: 'EUR', amount: 1050 }, '{"amount":1050,"currency":"EUR"}'],
      ];
      for (const [value, json] of values) {
        expect(fieldHash(PROJECT, 'name', value), json).toBe(baseOf(PROJECT, 'name', json));
      }
    });
  });

  for (const line of new Set(FIELD_CASES.map((c) => c.line))) {
    describe(`Q40.609 D5 line ${line}`, () => {
      for (const { name, facts, answer } of FIELD_CASES.filter((c) => c.line === line)) {
        it(name, () => {
          expect(decideField(PROJECT, factsOf('field-1', facts))).toEqual(
            answerOf('field-1', facts, answer),
          );
        });
      }
    });
  }

  describe('Q40.609 decideRecord', () => {
    for (const { name, outcome, fields } of RECORD_CASES) {
      it(name, () => {
        const facts = Object.freeze(fields.map((f) => factsOf(f.fieldId, f.facts)));
        expect(decideRecord(PROJECT, facts)).toEqual({
          outcome,
          answers: fields.map((f) => answerOf(f.fieldId, f.facts, f.answer)),
        });
      });
    }
  });
}
