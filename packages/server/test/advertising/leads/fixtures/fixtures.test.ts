import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type LeadFixture, type LeadPlatform, leadFixtures, UNNAMED } from './read.ts';

const PLATFORMS: LeadPlatform[] = ['meta', 'google', 'linkedin', 'tiktok'];
const root = new URL('../../../../../../', import.meta.url);
const json = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));

/** The members of a lead as the wire's own fixture shows them. */
const members = (platform: LeadPlatform): string[] => {
  // TikTok's answers are steps of a file task; the leads stand in the one that brings the file.
  const name = platform === 'tiktok' ? 'answer-csv' : 'answer';
  const file = json(`packages/ads-wire-${platform}/test/fixtures/listLeads/${name}.json`);
  return Object.keys((file.value ?? file.answer?.value ?? file.expected.value).items[0]).sort();
};

/** Which part of a name a question asks for, or null; compared without case, `_` and blanks. */
const namePart = (question: string): string | null => {
  const plain = question.toLowerCase().replace(/[_\s]/g, '');
  return SPANISH_NAMES.get(plain) ?? /^(full|first|last|)name$/.exec(plain)?.[1] ?? null;
};

/** TikTok's Spanish column headers of a name. */
const SPANISH_NAMES: ReadonlyMap<string, string> = new Map([
  ['nombrecompleto', 'full'],
  ['nombre', 'first'],
  ['apellidos', 'last'],
]);

const digits = (value: string) => value.replace(/\D/g, '');

/** Whether an answer of a person stands somewhere in the expected result. */
function stands({ expect: out }: LeadFixture, name: string, value: string): boolean {
  if (value === '') return true;
  // `name` counts for a name only: it also repeats the e-mail or the phone where there is none.
  const texts = [
    namePart(name) === null ? null : out.name,
    out.email,
    out.postalCode,
    out.city,
    out.message,
    out.phone,
  ];
  if (texts.includes(value) || out.left.some((l) => l.name === name && l.value === value)) {
    return true;
  }
  const words = `${out.name}`.split(' ');
  if (['first', 'last'].includes(namePart(name) ?? ''))
    return value.split(' ').every((w) => words.includes(w));
  // A number: by its digits, without `00` or the national `0`.
  const number = digits(value).replace(/^0{1,2}/, '');
  return /^\+?[\d\s()./-]+$/.test(value) && number !== '' && !!out.phone?.endsWith(number);
}

describe.each(PLATFORMS)('lead fixtures of %s', (platform) => {
  const cases = leadFixtures(platform);

  it('has 14 cases and more, each with an id of its own', () => {
    expect(cases.length).toBeGreaterThanOrEqual(14);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(new Set(cases.map((c) => `${c.lead.id} ${c.lead.at}`)).size).toBe(cases.length);
  });

  it('names a wire fixture, its page and the date read there', () => {
    for (const c of cases) {
      const [path = '', page, read, ...rest] = c.source.split('; ');
      expect(path, c.id).toMatch(`packages/ads-wire-${platform}/test/fixtures/listLeads/`);
      expect(rest, c.id).toEqual([]);
      const file = json(path);
      // TikTok's wire keeps the page and the date under `source`.
      const wire = file.source ?? file;
      expect([page, read], c.id).toEqual([wire.page, `read ${wire.read}`]);
    }
  });

  it('holds leads with the members of a lead of the wire and no other', () => {
    for (const c of cases) {
      expect(Object.keys(c).sort(), c.id).toEqual([
        'country',
        'expect',
        'id',
        'lead',
        'source',
        'title',
      ]);
      expect(Object.keys(c.lead).sort(), c.id).toEqual(members(platform));
      for (const field of c.lead.fields)
        expect(Object.keys(field), c.id).toEqual(['name', 'value']);
      expect(Object.keys(c.expect).sort(), c.id).toEqual([
        'city',
        'email',
        'left',
        'message',
        'name',
        'phone',
        'postalCode',
      ]);
    }
  });

  it('drops nothing a person wrote', () => {
    for (const c of cases) {
      for (const { name, value } of c.lead.fields) {
        expect(stands(c, name, value), `${c.id}: ${name}`).toBe(true);
      }
    }
  });

  it('expects every answer once: in its member or in left', () => {
    for (const c of cases) {
      const { email, phone, postalCode, city, message, left } = c.expect;
      const members = [email, phone, postalCode, city, message].filter((value) => value !== null);
      const answers = c.lead.fields.filter((field) => field.value !== '');
      const names = answers.filter((field) => namePart(field.name) !== null);
      expect(members.length + names.length + left.length, c.id).toBe(answers.length);
    }
  });

  it('expects the e-mail, else the phone, else the given text where there is no name', () => {
    for (const c of cases) {
      const named = c.lead.fields.some((f) => namePart(f.name) !== null && f.value !== '');
      if (!named) expect(c.expect.name, c.id).toBe(c.expect.email ?? c.expect.phone ?? UNNAMED);
    }
  });

  it('expects nothing a person did not write', () => {
    for (const c of cases) {
      const { name, email, phone, postalCode, city, message, left } = c.expect;
      const values = c.lead.fields.map((field) => field.value);
      for (const text of [email, postalCode, city, message]) {
        if (text !== null) expect(values, c.id).toContain(text);
      }
      // `left` is a part of the fields, in their order.
      let from = 0;
      for (const entry of left) {
        const at = c.lead.fields.findIndex(
          (f, i) => i >= from && f.name === entry.name && f.value === entry.value,
        );
        expect(at, `${c.id}: left ${entry.name}`).toBeGreaterThanOrEqual(0);
        from = at + 1;
      }
      if (phone !== null) expect(phone, c.id).toMatch(/^\+\d+$/);
      expect(name, c.id).not.toBe('');
      const known = [...values, phone, UNNAMED];
      const joined = name.split(' ').every((word) => values.includes(word));
      expect(known.includes(name) || joined, c.id).toBe(true);
    }
  });

  it('holds no real person, address or number', () => {
    for (const c of cases) {
      const text = [...c.lead.fields.map((f) => f.value), JSON.stringify(c.expect)].join(' | ');
      for (const [, domain] of text.matchAll(/(?:@|\(at\))([a-z0-9.-]+)/gi)) {
        if (domain !== 'cmd') expect(domain, c.id).toMatch(/^example\.(com|test)$/);
      }
      for (const [number] of text.matchAll(/(?:\+|\(|\b)\d[\d ().-]{7,}\d/g)) {
        expect(digits(number).replace(/^00/, ''), c.id).toMatch(/^1?20255501\d\d$/);
      }
    }
  });

  it('has the cases every platform needs', () => {
    const some = (test: (c: LeadFixture) => boolean) => expect(cases.some(test)).toBe(true);
    const phone = (c: LeadFixture) => c.lead.fields.find((f) => /^phone/i.test(f.name))?.value;
    some((c) => c.expect.name === c.expect.email);
    some((c) => c.expect.name === UNNAMED);
    some((c) => phone(c)?.startsWith('+') === true && c.expect.phone !== null);
    some((c) => phone(c)?.startsWith('00') === true && c.expect.phone !== null);
    some((c) => /^[(2]/.test(phone(c) ?? '') && c.country !== null && c.expect.phone !== null);
    some((c) => /^[(2]/.test(phone(c) ?? '') && c.country === null && c.expect.phone === null);
    some((c) => phone(c) === 'ask at the front desk');
    some((c) => c.expect.left.some((l) => l.name === 'email' && c.expect.email === null));
    some((c) => c.expect.name.startsWith('='));
    some((c) => c.lead.fields.length === 60);
    some((c) => c.lead.fields.some((f) => f.value.length === 3000));
    some((c) => /\p{Cc}/u.test(c.expect.message ?? ''));
  });
});

describe('what one platform alone does', () => {
  it('has all six questions of Meta, several answers, an empty one and an own question', () => {
    const cases = leadFixtures('meta');
    const names = (c: LeadFixture) => c.lead.fields.map((f) => f.name);
    expect(
      cases.some(
        (c) => names(c).includes('Message') && c.lead.fields.length === 6 && !c.expect.left.length,
      ),
    ).toBe(true);
    // The keys `createLeadForm` of the wire makes our own form with.
    const keys = ['full_name', 'email', 'phone', 'postal_code', 'city', 'message'];
    expect(cases.some((c) => names(c).join() === keys.join() && !c.expect.left.length)).toBe(true);
    expect(cases.some((c) => c.expect.left.some((l) => l.value.includes(', ')))).toBe(true);
    expect(cases.some((c) => c.lead.fields.some((f) => f.value === ''))).toBe(true);
  });

  it('has question ids only, a test lead and one lead id twice for LinkedIn', () => {
    const cases = leadFixtures('linkedin');
    const only = cases.filter(
      (c) => c.lead.fields.length && c.lead.fields.every((f) => /^question_\d+$/.test(f.name)),
    );
    expect(only.some((c) => c.expect.email !== null)).toBe(true);
    expect(only.some((c) => c.expect.phone !== null)).toBe(true);
    expect(only.some((c) => c.expect.left.filter((l) => l.value.includes('@')).length === 2)).toBe(
      true,
    );
    expect(only.some((c) => !c.expect.email && !c.expect.phone)).toBe(true);
    expect(cases.some((c) => c.lead.test)).toBe(true);
    expect(new Set(cases.map((c) => c.lead.id)).size).toBe(cases.length - 1);
  });
});

describe('what Google and TikTok alone do', () => {
  const names = (c: LeadFixture) => c.lead.fields.map((f) => f.name);

  it('has lower case names, work names, an own question, a click id, no ad group and no ad', () => {
    const cases = leadFixtures('google');
    for (const name of ['full_name', 'phone_number', 'work_email']) {
      expect(
        cases.some((c) => names(c).includes(name)),
        name,
      ).toBe(true);
    }
    expect(cases.some((c) => c.expect.left.some((l) => l.name.endsWith('?')))).toBe(true);
    expect(cases.some((c) => c.lead.clickId !== null)).toBe(true);
    for (const c of cases) expect([c.lead.adGroupId, c.lead.adId], c.id).toEqual([null, null]);
  });

  it('has English and Spanish column headers, a free question and no click id', () => {
    const cases = leadFixtures('tiktok');
    for (const name of ['Name', 'Phone number', 'Email', 'Nombre completo', 'Correo electrónico']) {
      expect(
        cases.some((c) => names(c).includes(name)),
        name,
      ).toBe(true);
    }
    expect(cases.some((c) => c.expect.left.some((l) => l.name.endsWith('?')))).toBe(true);
    for (const c of cases) expect(c.lead.clickId, c.id).toBeNull();
  });
});
