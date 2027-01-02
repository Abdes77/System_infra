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
    'member.name',
    'invitation.create',
    'roles.assign',
    'org_unit.create',
    'user_group.create',
    'config.publish',
    'config.provision',
    'config.upgrade',
    'signin.policy_set',
    'signin.network_set',
    'staff_access.start',
    'staff_access.export',
    'tenant.exported',
    'staff_access.audit_read',
    'staff_access.config_read',
    'staff_access.config_write',
    'staff_access.upgrade',
    'staff_access.job_retry',
    'staff_access.job_discard',
    'staff_access.storage_read',
    'staff_access.totals_read',
    'staff_access.totals_write',
    'staff_access.tests_read',
    'staff_access.tests_write',
    'staff_access.payments_read',
    'staff_access.payments_write',
    'file.upload.complete',
    'file.scan',
    'file.sweep.remove',
    'import.start',
    'records.import.done',
    'records.import.fail',
    'import_schedule.create',
    'import_schedule.remove',
    'audit.export',
    'report.exported',
    'payments.refund',
    'payments.accept',
    'payments.refund_cancelled',
    'billing.price',
    'settings.module.set',
    'portal.domain.removed',
  ])('%s has a text', (code) => {
    expect(textAt(actionKey(code))).toEqual(expect.any(String));
  });

  // The address of such a link opens the record for anybody who has it; a screen is shared by email
  // too, as a copy.
  it('a public link and a shared screen are called what they are', () => {
    expect(textAt(actionKey('portal.link.create'))).toBe('Public link made');
    expect(textAt(kindKey('portal_link'))).toBe('Public link');
    expect(textAt(actionKey('screen.share'))).toBe('Screen shared');
  });

  // The object of `records.exported`.
  it('the kind of an exported record type has a text', () => {
    expect(textAt(kindKey('type'))).toEqual(expect.any(String));
  });
});
