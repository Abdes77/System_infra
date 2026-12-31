// The words of the audit log page: every code `audit-words.ts` names has its text in the English
// catalog, the catalog holds none the file does not name, and a code without a text has no key.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS, AUDIT_KINDS, actionKey, kindKey } from '../src/views/access/audit-words.ts';

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));

const textAt = (key: string | null): unknown =>
  key?.split('.').reduce<unknown>((node, part) => (node as never)?.[part], en.access);

describe.each([
  ['action', AUDIT_ACTIONS, actionKey],
  ['kind', AUDIT_KINDS, kindKey],
] as const)('the %s codes', (group, codes, keyOf) => {
  it('each have a text in en.json', () => {
    for (const code of codes) expect(textAt(keyOf(code)), code).toEqual(expect.any(String));
  });

  it('are the only ones with a text', () => {
    expect(Object.keys(en.access.audit[group]).sort()).toEqual(
      codes.map((code) => code.replaceAll('.', '_')).sort(),
    );
  });

  it('each have a text of their own, so two choices of a filter never look the same', () => {
    const texts = codes.map((code) => textAt(keyOf(code)));
    expect(texts.filter((text, at) => texts.indexOf(text) !== at)).toEqual([]);
  });

  it('have no key for a code nobody named', () => {
    expect(keyOf('unheard.of')).toBeNull();
    expect(keyOf('toString')).toBeNull();
  });
});

describe('the groups the page must name', () => {
  it.each([
    'record.update',
    'member.add',
    'invitation.create',
    'roles.assign',
    'org_unit.create',
    'user_group.create',
    'config.publish',
    'signin.policy_set',
    'signin.network_set',
    'staff_access.start',
    'file.upload.complete',
    'import.start',
    'audit.export',
    'payments.refund',
    'settings.module.set',
  ])('%s has a text', (code) => {
    expect(textAt(actionKey(code))).toEqual(expect.any(String));
  });
});
