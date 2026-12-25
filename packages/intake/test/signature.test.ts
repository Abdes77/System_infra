// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { signatureHash, tableSignature } from '../src/index.ts';

const table = (...columns: string[]) => ({ name: 'T', columns, rows: [] });
const hash = (...columns: string[]) => signatureHash(tableSignature(table(...columns)));

describe('table signatures', () => {
  it('signature: the hash is SHA-256 in lower-case hexadecimal', () => {
    // The test vectors of FIPS 180 for "abc" and for the empty message.
    expect(signatureHash('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(signatureHash('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('signature: the hash is of the UTF-8 bytes', () => {
    // printf 'ö' | sha256sum
    expect(signatureHash('ö')).toBe(
      '6dbd11fd012e225b28a5d94a9b432bc491344f3e92158661be2ae5ae2b8b1ad8',
    );
  });

  it('signature: normalized names, sorted, one a line, repeats kept', () => {
    expect(tableSignature(table('Phone', 'E-Mail', 'Förnamn ', 'phone'))).toBe(
      'e mail\nfornamn\nphone\nphone',
    );
    expect(hash('Phone', 'Phone_')).not.toBe(hash('Phone'));
  });

  it('signature: names are sorted by code unit, not by a locale', () => {
    expect(tableSignature(table('ж', 'z', 'a b', 'ab', '1'))).toBe('1\na b\nab\nz\nж');
  });

  it('signature: the order of the columns does not matter', () => {
    expect(hash('Email', 'First name', 'City')).toBe(hash('City', 'Email', 'First name'));
  });

  it('signature: a changed, an added and a missing header change it', () => {
    const before = hash('Email', 'City');
    expect(hash('Email', 'Town')).not.toBe(before);
    expect(hash('Email', 'City', 'Note')).not.toBe(before);
    expect(hash('Email')).not.toBe(before);
  });

  it('signature: rows, the table name, capitals and accents do not matter', () => {
    const one = { name: 'A', columns: ['Förnamn', 'E-post'], rows: [['Anna', null]] };
    const two = { name: 'B', columns: ['FORNAMN', 'e_post'], rows: [] };
    expect(tableSignature(one)).toBe(tableSignature(two));
    expect(tableSignature(table())).toBe('');
  });
});
