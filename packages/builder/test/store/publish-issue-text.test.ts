// What a refused publish says to a person: the text of the catalog for the codes it has one for
// (each once), then the technical list; without such a code the error's own message, as before.
import { describe, expect, it } from 'vitest';
import en from '../../../i18n/locales/en.json';
import { describeError, publishIssueText } from '../../src/store.ts';

const texts = en.builder.publishIssue;
const t = (key: string) => texts[key.replace('publishIssue.', '') as keyof typeof texts];
const said = (codes: string[]) =>
  describeError(
    {
      message: 'Invalid input',
      data: { issues: codes.map((code) => ({ path: 'objects.1', code })) },
    },
    (code) => publishIssueText(t, code),
  );

describe('the text of a refused publish', () => {
  it('is that of the catalog, each once, before the technical list', () => {
    expect(said(['invalid_formula', 'invalid_formula'])).toBe(
      `${texts.invalid_formula} (objects.1: invalid_formula, objects.1: invalid_formula)`,
    );
    expect(said(['invalid_formula', 'exceeds_own_rights'])).toContain(
      `${texts.invalid_formula} ${texts.exceeds_own_rights} (`,
    );
  });
  it("is the error's own message for any other code", () => {
    expect(said(['last_admin'])).toBe('Invalid input (objects.1: last_admin)');
  });
});
