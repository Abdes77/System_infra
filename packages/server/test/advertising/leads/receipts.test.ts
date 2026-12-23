// The sealed answers of a lead and its row (TADIS10b, Q41.1623): each limit on both sides, hostile
// names and values, and a box that opens for one tenant and one receipt only.
import { randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type LeadField,
  MAX_FIELDS,
  MAX_NAME,
  MAX_VALUE,
  openLead,
  sealLead,
} from '../../../src/advertising/leads/receipts.ts';
import {
  openSecrets,
  SecretsUnavailableError,
  sealSecrets,
} from '../../../src/connectors/secret-box.ts';

const tenant = newId();
const receipt = newId();
const through = (fields: LeadField[]) =>
  openLead(tenant, receipt, sealLead(tenant, receipt, fields));
const one = (name: string, value: string) => through([{ name, value }]);

beforeEach(() => {
  vi.stubEnv('TENANT_SECRETS_KEYS', `t1:${randomBytes(32).toString('base64')}`);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('sealLead and openLead', () => {
  it('gives the fields back in their order, a name that stands twice too', () => {
    const fields = [
      { name: 'email', value: 'anna@example.com' },
      { name: 'choice', value: 'b' },
      { name: 'choice', value: 'a' },
      { name: '', value: '' },
    ];
    expect(through(fields)).toEqual({ fields, cut: false });
    expect(through([])).toEqual({ fields: [], cut: false });
  });

  it('keeps 50 fields and no more', () => {
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ name: `f${i + 1}`, value: `v${i + 1}` }));
    expect(through(many(MAX_FIELDS))).toEqual({ fields: many(50), cut: false });
    expect(through(many(MAX_FIELDS + 1))).toEqual({ fields: many(50), cut: true });
    expect(through(many(10_000))).toEqual({ fields: many(50), cut: true });
  });

  it.each([
    ['one unit', 'x'],
    ['two units', '\u{1F600}'],
  ])('keeps a name of 200 and a value of 2,000 characters of %s', (_, c) => {
    const whole = { name: c.repeat(MAX_NAME), value: c.repeat(MAX_VALUE) };
    expect(one(whole.name, whole.value)).toEqual({ fields: [whole], cut: false });
    expect(one(`${whole.name}${c}`, 'v')).toEqual({
      fields: [{ name: whole.name, value: 'v' }],
      cut: true,
    });
    expect(one('n', `${whole.value}${c}`)).toEqual({
      fields: [{ name: 'n', value: whole.value }],
      cut: true,
    });
  });

  it('never cuts a character in half', () => {
    const [field] = one('n', `x${'\u{1F600}'.repeat(3_000)}`).fields;
    expect(field?.value).toBe(`x${'\u{1F600}'.repeat(MAX_VALUE - 1)}`);
  });

  it('cuts a value of 1 MB, also one that is mostly control characters', () => {
    expect(one('email', 'a'.repeat(1_048_576)).fields[0]?.value).toBe('a'.repeat(MAX_VALUE));
    // Control characters do not count: they go before the text is measured.
    expect(one('n', `${'\u0000'.repeat(1_048_576)}Anna`)).toEqual({
      fields: [{ name: 'n', value: 'Anna' }],
      cut: false,
    });
  });

  it('removes every control character but line feed and tab, from names and values', () => {
    const all = Array.from({ length: 0xa0 }, (_, i) => String.fromCharCode(i)).join('');
    const printable = Array.from({ length: 0x7f - 0x20 }, (_, i) =>
      String.fromCharCode(0x20 + i),
    ).join('');
    // The carriage return stands behind the line feed here and becomes a line feed of its own.
    const left = `\t\n\n${printable}`;
    expect(one(all, all)).toEqual({ fields: [{ name: left, value: left }], cut: false });
    expect(one('n', 'one\r\ntwo\rthree').fields[0]?.value).toBe('one\ntwo\nthree');
  });

  it('puts a sign in the place of half a character, and leaves whole ones', () => {
    expect(one('a\ud83d', '\ude00 b \u{1F600} \ud83d')).toEqual({
      fields: [{ name: 'a\ufffd', value: '\ufffd b \u{1F600} \ufffd' }],
      cut: false,
    });
  });

  it('fits the 1 MiB of the column in the worst case', () => {
    for (const c of ['\ud800', '\\', '"', '\u{1F600}', '\n']) {
      const fields = Array.from({ length: 60 }, () => ({
        name: c.repeat(300),
        value: c.repeat(3_000),
      }));
      const box = sealLead(tenant, receipt, fields);
      expect(JSON.stringify(box, null, 1).length).toBeLessThan(1_048_576);
      expect(openLead(tenant, receipt, box).fields).toHaveLength(MAX_FIELDS);
    }
  });

  it('opens only for this tenant and this receipt, and says nothing of the content', () => {
    const box = sealLead(tenant, receipt, [{ name: 'email', value: 'zzyzx@example.com' }]);
    expect(JSON.stringify(box)).not.toContain('zzyzx');
    const attempts = [
      () => openLead(newId(), receipt, box),
      () => openLead(tenant, newId(), box),
      () => openLead(tenant, receipt, { ...box, data: box.data.replace(/^./, '_') }),
      () => openLead(tenant, receipt, {} as typeof box),
      () => openSecrets(tenant, receipt, box),
      () => openLead(tenant, receipt, sealSecrets(tenant, receipt, { lead: '{}' })),
      () => openLead(tenant, receipt, sealSecrets(tenant, `ads_lead:${receipt}`, { x: 'zzyzx' })),
    ];
    for (const attempt of attempts) {
      let error: unknown;
      try {
        attempt();
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(SecretsUnavailableError);
      expect(String(error)).not.toMatch(/zzyzx|email/);
    }
    expect(openLead(tenant, receipt, box).fields[0]?.value).toBe('zzyzx@example.com');
  });

  it('is sealed under the owner the spec names', () => {
    const box = sealLead(tenant, receipt, [{ name: 'a', value: 'b' }]);
    expect(openSecrets(tenant, `ads_lead:${receipt}`, box)).toEqual({
      lead: '{"cut":false,"fields":[{"name":"a","value":"b"}]}',
    });
  });

  it('does not seal without a key', () => {
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    expect(() => one('email', 'zzyzx@example.com')).toThrow(SecretsUnavailableError);
  });
});
