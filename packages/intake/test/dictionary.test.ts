// @vitest-environment node
// The rules D1 to D5 of the header dictionaries, on the real files and on made-up bad ones, and
// `loadDictionary`.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import en from '../dictionaries/en.json' with { type: 'json' };
import sv from '../dictionaries/sv.json' with { type: 'json' };
import { headerKey } from '../src/dictionary.ts';
import { type Dictionary, loadDictionary } from '../src/index.ts';
import differences from './language-differences.json' with { type: 'json' };

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILES: Record<'en' | 'sv', Dictionary> = { en, sv };
const EACH = Object.entries(FILES);

/** The concept names fixed by the step; the targets of the fixtures use them. */
const CONCEPTS = `
  person.full_name person.first_name person.middle_name person.last_name person.salutation
  person.email person.email_2 person.phone person.mobile person.phone_2 person.fax
  person.job_title person.department person.birthday person.gender person.language
  person.newsletter
  organisation.name organisation.number organisation.vat_number organisation.website
  organisation.industry organisation.employees organisation.turnover organisation.parent
  organisation.type
  address.full address.street address.street_2 address.postal_code address.city address.region
  address.country
  money.amount money.currency money.tax money.discount money.unit_price money.cost money.vat_rate
  item.name item.number item.quantity item.unit item.category
  record.id record.name record.type record.status record.stage record.pipeline
  record.probability record.source record.owner record.owner_email record.tags record.priority
  record.created_at record.updated_at record.start_at record.closed_at record.due_at
  record.last_activity_at record.next_activity_at record.lost_reason record.note
  record.description record.subject record.active
  web.linkedin web.facebook web.instagram`
  .trim()
  .split(/\s+/);

/** Words that mean several things by themselves (D2); `Name` and `Namn` are the two exceptions. */
const AMBIGUOUS = ['Number', 'Type', 'Date', 'Value', 'Title', 'Titel', 'Nummer', 'Typ', 'Datum'];

/** What is wrong with one language's file. */
function fileProblems(file: Dictionary): string[] {
  const problems: string[] = [];
  const seen = new Map<string, string>();
  for (const [concept, headers] of Object.entries(file)) {
    if (headers.length === 0) problems.push(`${concept} has no header`);
    for (const header of headers) {
      const key = headerKey(header);
      if (key === '' || header !== header.trim()) problems.push(`"${header}" is no header`);
      if (/^(field|column|col|falt|kolumn)\d*$/.test(key)) {
        problems.push(`"${header}" is a positional name`);
      }
      const other = seen.get(key);
      if (other === concept) problems.push(`"${header}" is listed twice under ${concept}`);
      else if (other) problems.push(`"${header}" is under ${other} and ${concept}`);
      else seen.set(key, concept);
    }
  }
  return problems;
}

/** Headers under different concepts in the two files without a reason, and reasons without use. */
function languageProblems(a: Dictionary, b: Dictionary, reasons: Record<string, string>): string[] {
  const inA = new Map(Object.entries(a).flatMap(([c, hs]) => hs.map((h) => [headerKey(h), c])));
  const named = new Map(Object.entries(reasons).map(([h, reason]) => [headerKey(h), reason]));
  const problems: string[] = [];
  for (const [concept, headers] of Object.entries(b)) {
    for (const header of headers) {
      const key = headerKey(header);
      const other = inA.get(key);
      if (other === undefined || other === concept) continue;
      if (!named.get(key)?.trim()) problems.push(`"${header}" is ${other} and ${concept}`);
      named.delete(key);
    }
  }
  for (const key of named.keys()) problems.push(`the reason for "${key}" is not needed`);
  return problems;
}

/** The concept a header stands for in one language. */
function conceptOf(file: Dictionary, header: string): string | undefined {
  const key = headerKey(header);
  return Object.keys(file).find((c) => file[c]?.some((h) => headerKey(h) === key));
}

describe('the header dictionaries', () => {
  it.each(EACH)('D1: %s has 60 concepts or more, each with a header', (_, file) => {
    expect(Object.keys(file).length).toBeGreaterThanOrEqual(60);
    expect(Object.values(file).filter((headers) => headers.length === 0)).toEqual([]);
  });

  it('D1: every fixed concept is in a file', () => {
    const present = new Set([...Object.keys(en), ...Object.keys(sv)]);
    expect(CONCEPTS.filter((c) => !present.has(c))).toEqual([]);
  });

  it('D1: spelling, accents and signs do not make another header', () => {
    expect(new Set(['E-mail', 'Email', 'e-mail', 'E_MAIL', ' e mail '].map(headerKey)).size).toBe(
      1,
    );
    expect(headerKey('Förnamn')).toBe('fornamn');
    expect(headerKey('Phone 2')).not.toBe(headerKey('Phone'));
  });

  it('D1: a repeated header, a positional name and an empty concept are refused', () => {
    expect(fileProblems({ 'person.email': ['E-mail', 'E_MAIL'] })).toHaveLength(1);
    expect(fileProblems({ 'person.email': ['Field 1'] })).toHaveLength(1);
    expect(fileProblems({ 'person.email': ['--'] })).toHaveLength(1);
    expect(fileProblems({ 'person.email': [] })).toEqual(['person.email has no header']);
  });

  it.each(EACH)('D2: %s has no header under two concepts', (_, file) => {
    expect(fileProblems(file)).toEqual([]);
  });

  it('D2: a header under two concepts is refused', () => {
    const bad = { 'person.mobile': ['Mobile'], 'person.phone': ['Phone', 'MOBILE'] };
    expect(fileProblems(bad)).toEqual(['"MOBILE" is under person.mobile and person.phone']);
  });

  it('D2: of the words with several meanings only Name and Namn are listed', () => {
    for (const [, file] of EACH) {
      expect(AMBIGUOUS.filter((word) => conceptOf(file, word) !== undefined)).toEqual([]);
    }
    expect(conceptOf(en, 'Name')).toBe('record.name');
    expect(conceptOf(sv, 'Namn')).toBe('record.name');
  });

  it('D2: a word that is an amount or a rate is not listed, nor one that only looks like a match', () => {
    // `Discount %` is the header `Discount` (D1): a rate must not be read as an amount of money.
    const rates = ['VAT %', 'Tax %', 'Discount %', 'Rebate %', 'Moms %', 'Rabatt %'];
    // `Arbetstitel` is a working title; `Tilltalsnamn` stands beside `Förnamn` in Swedish files.
    const others = ['Arbetstitel', 'Tilltalsnamn'];
    for (const [, file] of EACH) {
      expect([...rates, ...others].filter((word) => conceptOf(file, word) !== undefined)).toEqual(
        [],
      );
    }
    expect(conceptOf(en, 'Discount amount')).toBe('money.discount');
    expect(conceptOf(sv, 'Rabattbelopp')).toBe('money.discount');
  });

  it('D3: concept names are general and carry no record type of a template', () => {
    const objects = join(pkgRoot, '../../templates/crm/objects');
    const types = new Set<string>();
    for (const name of readdirSync(objects)) {
      const file = JSON.parse(readFileSync(join(objects, name), 'utf8')) as {
        objects: { kind: string; key: string }[];
      };
      for (const o of file.objects) if (o.kind === 'record_type') types.add(o.key);
    }
    expect(types.size).toBeGreaterThan(3);
    types.delete('note'); // `record.note` is a fixed concept: the free text of any record
    for (const [, file] of EACH) {
      for (const concept of Object.keys(file)) {
        expect(concept).toMatch(
          /^(person|organisation|address|money|item|record|web)\.[a-z_0-9]+$/,
        );
        const name = concept.slice(concept.indexOf('.') + 1);
        expect([name, ...name.split('_')].filter((word) => types.has(word))).toEqual([]);
      }
    }
  });

  it('D4: a header means the same in both files unless a reason is given', () => {
    expect(languageProblems(en, sv, differences)).toEqual([]);
  });

  it('D4: a header with two meanings is refused without a reason, a reason without use too', () => {
    const a = { 'item.unit': ['Slut'] };
    const b = { 'record.end_at': ['SLUT'] };
    expect(languageProblems(a, b, {})).toEqual(['"SLUT" is item.unit and record.end_at']);
    expect(languageProblems(a, b, { Slut: ' ' })).toHaveLength(1);
    expect(languageProblems(a, b, { Slut: 'another word in Swedish' })).toEqual([]);
    expect(languageProblems(a, a, { Slut: 'another word in Swedish' })).toHaveLength(1);
  });

  it('D4: abbreviations and English words in Swedish files are listed', () => {
    expect(conceptOf(en, 'Tel')).toBe('person.phone');
    expect(conceptOf(en, 'Mob')).toBe('person.mobile');
    expect(conceptOf(en, 'Addr')).toBe('address.full');
    expect(conceptOf(en, 'Zip')).toBe('address.postal_code');
    expect(conceptOf(sv, 'Org nr')).toBe('organisation.number');
    expect(conceptOf(sv, 'Postnr')).toBe('address.postal_code');
    expect(conceptOf(sv, 'Status')).toBe('record.status');
    expect(conceptOf(sv, 'Website')).toBe('organisation.website');
  });

  it('D5: headers about contacts and contracts stand under what they mean', () => {
    expect(conceptOf(en, 'Contact name')).toBe('person.full_name');
    expect(conceptOf(en, 'Contract start date')).toBe('record.start_at');
    expect(conceptOf(en, 'Contract end date')).toBe('record.end_at');
    expect(conceptOf(sv, 'Kontaktperson')).toBe('person.full_name');
    expect(conceptOf(sv, 'Avtalsdatum')).toBe('record.closed_at');
    expect(conceptOf(sv, 'Avtalets startdatum')).toBe('record.start_at');
  });
});

describe('loadDictionary', () => {
  it('load: one language gives its file', () => {
    expect({ ...loadDictionary(['en']) }).toEqual(en);
    expect({ ...loadDictionary(['sv']) }).toEqual(sv);
  });

  it('load: several languages are merged in the order given, each header once', () => {
    const both = loadDictionary(['en', 'sv']);
    expect(new Set(Object.keys(both))).toEqual(new Set([...Object.keys(en), ...Object.keys(sv)]));
    expect(both['person.fax']?.slice(0, en['person.fax'].length)).toEqual(en['person.fax']);
    expect(both['person.fax']).toContain('Faxnummer');
    expect(loadDictionary(['sv', 'en'])['person.fax']?.[1]).toBe('Faxnummer');
    for (const headers of Object.values(both)) {
      expect(new Set(headers.map(headerKey)).size).toBe(headers.length);
    }
    expect(loadDictionary(['en', 'sv', 'en'])).toEqual(both);
  });

  it('load: a regional tag means its language', () => {
    expect(loadDictionary(['sv-SE'])).toEqual(loadDictionary(['sv']));
    expect(loadDictionary(['EN_us', 'sv', 'sv-FI'])).toEqual(loadDictionary(['en', 'sv']));
  });

  it('load: an unknown language adds nothing', () => {
    for (const unknown of ['de', '', '-', 'english', 'constructor', '__proto__']) {
      expect(Object.keys(loadDictionary([unknown]))).toEqual([]);
    }
    expect(loadDictionary(['de', 'sv'])).toEqual(loadDictionary(['sv']));
  });

  it('load: no language gives an empty dictionary', () => {
    expect(Object.keys(loadDictionary([]))).toEqual([]);
  });

  it('load: the result has no prototype and cannot change the files', () => {
    const dictionary = loadDictionary(['en']);
    expect(Object.getPrototypeOf(dictionary)).toBeNull();
    expect(dictionary.constructor).toBeUndefined();
    const open = dictionary as Record<string, string[]>;
    expect(() => open['person.fax']?.push('X')).toThrow(TypeError);
    expect(() => {
      open['person.fax'] = [];
    }).toThrow(TypeError);
    expect(en['person.fax']).not.toContain('X');
    expect(loadDictionary(['en'])['person.fax']).toEqual(en['person.fax']);
  });
});
