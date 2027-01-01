// What a refused publish says to a person: the text of the catalog for the codes it has one for
// (each once), then the technical list; without such a code the error's own message, as before.
import { describe, expect, it } from 'vitest';
import en from '../../../i18n/locales/en.json';
import { describeError, publishIssueText } from '../../src/store.ts';

const texts = en.builder.publishIssue;
const t = (key: string, values: Record<string, string> = {}) =>
  texts[key.replace('publishIssue.', '') as keyof typeof texts]
    .replace('{{field}}', values.field ?? '')
    .replace('{{role}}', values.role ?? '');
const said = (codes: string[]) =>
  describeError(
    {
      message: 'Invalid input',
      data: { issues: codes.map((code) => ({ path: 'objects.1', code })) },
    },
    (issue) => publishIssueText(t, issue, (id) => (id === '7' ? 'Total' : undefined)),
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
  it('says who may hold a role and what to do (QU23.38)', () => {
    expect(said(['portal_role_grant'])).toBe(
      'A role for customers cannot hold permissions of members. (objects.1: portal_role_grant)',
    );
    expect(said(['audience_changed'])).toBe(
      'Who holds a role cannot be changed once it was published. Make a new role. (objects.1: audience_changed)',
    );
  });
  it("is the error's own message for any other code", () => {
    expect(said(['last_admin'])).toBe('Invalid input (objects.1: last_admin)');
  });

  it('names the field a refusal is about, by its name in the draft or else by its id', () => {
    const at = (path: string, message = 'field_shown') =>
      describeError(
        { data: { issues: [{ path, code: 'exceeds_own_rights', message }] } },
        (issue) => publishIssueText(t, issue, (id) => (id === '7' ? 'Total' : undefined)),
      );
    expect(at('objects.7')).toContain('in the field “Total”, which is hidden from you');
    expect(at('objects.7', 'field_hidden')).toContain('The field “Total” is hidden from you');
    expect(at('objects.7', 'field_returning')).toContain('The field “Total” was removed earlier');
    expect(at('objects.8')).toContain('in the field “8”');
    expect(at('objects.7', 'field_cascades')).toContain('through the field “Total”');
    expect(at('objects.7', 'role_still_held')).toContain('The role “Total” was removed earlier');
  });
});
