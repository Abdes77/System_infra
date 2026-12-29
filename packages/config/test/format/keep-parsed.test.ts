// `keepParsed` (TVSP2S05c): a document named as one that never changes (a published template
// version) is checked by `parseConfigDoc` once; every other document is checked at each call.
import { describe, expect, it } from 'vitest';
import { keepParsed, parseConfigDoc } from '../../src/format/document.ts';
import { type ConfigDoc, ConfigFormatError } from '../../src/index.ts';

const ID = '0190f914-0000-7000-8000-000000000001';
/** A document with one navigation item, whose key a case may spoil. */
const docWith = (key: string, schemaVersion = 2) =>
  ({
    schemaVersion,
    objects: [{ id: ID, kind: 'nav_item', key, rev: 1, body: { label: { en: 'Home' }, order: 1 } }],
  }) as unknown as ConfigDoc;
const spoil = (doc: ConfigDoc) => {
  (doc.objects[0] as { key: string }).key = 'Not a key';
};

describe('keepParsed', () => {
  it('has the document checked once: the same answer after that, without a new check', () => {
    const doc = docWith('x_home');
    keepParsed(doc);
    const first = parseConfigDoc(doc);
    expect(first).toEqual(docWith('x_home'));
    // A kept document never changes; that this change is not seen shows there was no second check.
    spoil(doc);
    expect(parseConfigDoc(doc)).toBe(first);
  });

  it('answers a document of an older format with one migrated document, itself kept', () => {
    const doc = docWith('x_home', 1);
    keepParsed(doc);
    const first = parseConfigDoc(doc);
    expect(first.schemaVersion).toBe(2);
    expect(doc.schemaVersion).toBe(1);
    expect(parseConfigDoc(doc)).toBe(first);
    expect(parseConfigDoc(first)).toBe(first);
  });

  it('a kept document that fails the format rules throws at every call', () => {
    const doc = docWith('Not a key');
    keepParsed(doc);
    expect(() => parseConfigDoc(doc)).toThrow(ConfigFormatError);
    expect(() => parseConfigDoc(doc)).toThrow(ConfigFormatError);
  });

  it('a document that was not named is checked at every call', () => {
    const doc = docWith('x_home');
    expect(parseConfigDoc(doc)).toBe(doc);
    spoil(doc);
    expect(() => parseConfigDoc(doc)).toThrow(ConfigFormatError);
  });
});
