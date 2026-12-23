import { describe, expect, it } from 'vitest';
import {
  type MappedField,
  type MappedLead,
  mapLead,
} from '../../../src/advertising/leads/map-fields.ts';
import { leadAttack } from './attacks/cases.ts';
import { leadFixtures, UNNAMED } from './fixtures/read.ts';

const map = (fields: MappedField[], country: string | null = 'US', platform = 'meta') =>
  mapLead(platform, fields, { country, unnamed: UNNAMED });
const fields = (...pairs: [string, string][]) => pairs.map(([name, value]) => ({ name, value }));

describe.each(['meta', 'linkedin'] as const)('fixtures of %s', (platform) => {
  it.each(leadFixtures(platform))('$id: $title', ({ country, lead, expect: expected }) => {
    expect(map(lead.fields, country, platform)).toEqual(expected);
  });
});

describe('names of the questions', () => {
  it('compares without case, _, blanks and accents', () => {
    const out = map(
      fields(
        ['Nombre completo', 'Ana Ejemplo'],
        ['Correo Electronico', 'ana@example.com'],
        ['NÚMERO DE TELÉFONO', '+12025550140'],
        ['Código postal', '00000'],
        ['CIUDAD', 'Ciudad Ejemplo'],
        ['Mensaje', 'Hola'],
      ),
      null,
      'tiktok',
    );
    expect(out).toEqual({
      name: 'Ana Ejemplo',
      email: 'ana@example.com',
      phone: '+12025550140',
      postalCode: '00000',
      city: 'Ciudad Ejemplo',
      message: 'Hola',
      left: [],
    });
  });

  it('reads the English column headers of a file', () => {
    const out = map(
      fields(
        ['First name', 'Ann'],
        ['Last name', 'Example'],
        ['Email', 'ann@example.com'],
        ['Phone number', '+12025550141'],
        ['Zip code', '00001'],
        ['Company name', 'Example Ltd'],
      ),
      null,
      'tiktok',
    );
    expect(out).toMatchObject({
      name: 'Ann Example',
      email: 'ann@example.com',
      postalCode: '00001',
    });
    expect(out.phone).toBe('+12025550141');
    expect(out.left).toEqual(fields(['Company name', 'Example Ltd']));
  });

  it('joins first and last name, takes one of them alone, and prefers the full name', () => {
    expect(map(fields(['Nombre', 'Ana'], ['Apellidos', 'Ejemplo'])).name).toBe('Ana Ejemplo');
    expect(map(fields(['first_name', 'Ana'], ['email', 'a@example.com'])).name).toBe('Ana');
    expect(map(fields(['last_name', 'Ejemplo'])).name).toBe('Ejemplo');
    const both = map(fields(['first_name', 'A'], ['full_name', 'B C'], ['last_name', 'D']));
    expect(both.name).toBe('B C');
    expect(both.left).toEqual(fields(['first_name', 'A'], ['last_name', 'D']));
  });
});

describe('values', () => {
  it('keeps what was written, capitals and blanks too', () => {
    const out = map(fields(['full_name', ' Ann '], ['email', ' Ann.Berg@Example.COM ']));
    expect(out.name).toBe(' Ann ');
    expect(out.email).toBe(' Ann.Berg@Example.COM ');
  });

  it('takes a name of blanks only as no name, and keeps it in left', () => {
    const out = map(fields(['full_name', '   '], ['email', 'a@example.com']));
    expect(out.name).toBe('a@example.com');
    expect(out.left).toEqual(fields(['full_name', '   ']));
  });

  it('takes the next answer when the first of a meaning cannot be read', () => {
    const out = map(fields(['phone', 'call me'], ['phone_number', '(202) 555-0142']));
    expect(out.phone).toBe('+12025550142');
    expect(out.left).toEqual(fields(['phone', 'call me']));
  });

  it.each([
    '+12025550143 / +12025550144',
    '202-555-0143 / 202-555-0144',
    '+1 202 555 0143 ext. 5',
    '12',
    `${' '.repeat(100_000)}x`,
  ])('does not cut a phone number out of %#', (value) => {
    const out = map(fields(['phone', value]));
    expect(out.phone).toBeNull();
    expect(out.left).toEqual(fields(['phone', value]));
  });

  it('reads no national number with a country the library does not know', () => {
    expect(map(fields(['phone', '(202) 555-0145']), 'ZZ').phone).toBeNull();
    expect(map(fields(['phone', '(202) 555-0145']), 'us').phone).toBe('+12025550145');
  });

  it('does not guess while a question is known by name, also an unanswered one', () => {
    const out = map(fields(['email', ''], ['question_1', 'a@example.com']));
    expect(out.email).toBeNull();
    expect(out.left).toEqual(fields(['question_1', 'a@example.com']));
  });
});

describe('attack cases', () => {
  it('answers-7: a formula or a script is a name as written', () => {
    expect(leadAttack('answers-7').step).toBe('TADIS06a');
    for (const value of [
      '=HYPERLINK("https://example.org","x")',
      '<script>alert(1)</script>',
      "'; drop table x; --",
    ]) {
      const out = map(fields(['full_name', value], ['email', 'anna@example.com']));
      expect(out.name).toBe(value);
      expect(out.left).toEqual([]);
    }
  });

  it('answers-8: of two addresses the first is taken and the other kept', () => {
    expect(leadAttack('answers-8').step).toBe('TADIS06a');
    const pair = fields(['email', 'anna@example.com'], ['work_email', 'a.berg@example.org']);
    for (const list of [pair, [...pair].reverse()]) {
      const out = map(list);
      expect(out.email).toBe(list[0]?.value);
      expect(out.left).toEqual([list[1]]);
    }
  });

  it('answers-9: two unnamed addresses choose neither', () => {
    expect(leadAttack('answers-9').step).toBe('TADIS06a');
    const two = fields(
      ['question_1', 'anna@example.com'],
      ['question_2', 'boss@example.org'],
      ['question_3', '12'],
    );
    const first = map(two, 'US', 'linkedin');
    expect(first.email).toBeNull();
    expect(first.left).toEqual(two);
    const second = map(
      fields(['question_1', 'anna@example.com'], ['question_2', 'hello']),
      'US',
      'linkedin',
    );
    expect(second.email).toBe('anna@example.com');
  });

  it('answers-10: questions named like members of an object', () => {
    expect(leadAttack('answers-10').step).toBe('TADIS06a');
    const odd = fields(['constructor', 'a'], ['__proto__', 'b'], ['hasOwnProperty', 'c']);
    const out = map([...odd, ...fields(['full_name', 'Anna'])]);
    expect(out.name).toBe('Anna');
    expect(out.left).toEqual(odd);
  });

  it('answers-11: what cannot be read is kept, a national number is not guessed', () => {
    expect(leadAttack('answers-11').step).toBe('TADIS06a');
    const bad = fields(['phone', 'call me'], ['email', 'anna at example']);
    expect(map(bad, 'SE')).toMatchObject({ name: UNNAMED, email: null, phone: null, left: bad });
    const national = fields(['phone', '070-123 45 67']);
    expect(map(national, null)).toMatchObject({ phone: null, left: national });
    expect(map(national, 'SE').phone).toBe('+46701234567');
  });
});

/** A small seeded generator (mulberry32), so that a failing lead can be made again. */
function generator(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const QUESTIONS = [
  'full_name',
  'name',
  'First_Name',
  'last name',
  'email',
  'work_email',
  'phone',
  'phone_number',
  'post_code',
  'city',
  'message',
  'Mensaje',
  'Nombre',
  'Company name',
  'question_1',
  'question_2',
  '__proto__',
  'toString',
  '',
];
const VALUES = [
  '',
  ' ',
  'Anna',
  'anna@example.com',
  ' B@Example.org ',
  '+1 202 555 0146',
  '0012025550147',
  '(202) 555-0148',
  '070-123 45 67',
  '12',
  'call me',
  '=1+1',
  'a\u0000b\n',
  'x'.repeat(3000),
];

/** The members a value may stand in; a phone number is compared by its digits. */
function holds(out: MappedLead, value: string): boolean {
  const members = [out.name, out.email, out.postalCode, out.city, out.message];
  if (members.some((member) => member === value || member?.includes(value))) return true;
  const digits = value.replace(/^\s*00/, '').replace(/\D/g, '');
  return out.phone !== null && digits !== '' && out.phone.endsWith(digits.replace(/^0/, ''));
}

describe('2,000 generated leads', () => {
  it('keeps every value and throws for none', () => {
    const random = generator(20261222);
    const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)] as T;
    for (let n = 0; n < 2000; n += 1) {
      // A value of its own per field, so that one cannot stand in for another.
      const list = Array.from({ length: Math.floor(random() * 9) }, (_, i) => {
        const value = pick(VALUES);
        const unique = value === 'Anna' || value === 'call me' ? `${value} ${n}-${i}` : value;
        return { name: pick(QUESTIONS), value: unique };
      });
      const out = map(list, pick(['US', 'SE', null]), pick(['meta', 'linkedin', 'tiktok']));
      const why = `lead ${n}: ${JSON.stringify(list)}`;
      // Every answer that was given is in `left` as it stood, or in a member.
      const rest = list.filter((field) => field.value !== '');
      for (const entry of out.left) {
        const at = rest.findIndex((f) => f.name === entry.name && f.value === entry.value);
        expect(at, why).toBeGreaterThanOrEqual(0);
        rest.splice(at, 1);
      }
      for (const { value } of rest) expect(holds(out, value), why).toBe(true);
      // Each member takes one answer, the name up to two (first and last).
      const taken = [out.email, out.phone, out.postalCode, out.city, out.message].filter(
        (member) => member !== null,
      );
      expect(rest.length - taken.length, why).toBeGreaterThanOrEqual(0);
      expect(rest.length - taken.length, why).toBeLessThanOrEqual(2);
      expect(out.name.trim(), `lead ${n}`).not.toBe('');
    }
  });
});
