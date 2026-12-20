// The format chosen by name (T15XS10): `EINVOICE_FORMATS` is a frozen list of frozen entries, the
// default of `toUbl` is `peppol-bis-3` and writes the golden files byte for byte, and any other id
// is a RangeError naming it.
import { describe, expect, it } from 'vitest';
import { EINVOICE_FORMATS, toUbl } from '../src/index.ts';
import { SAMPLE_NAMES, SAMPLES } from './samples.ts';
import { readXml } from './xml-read.ts';

const PEPPOL = {
  id: 'peppol-bis-3',
  syntax: 'ubl',
  customizationId: 'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0',
  profileId: 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0',
};

describe('EINVOICE_FORMATS', () => {
  it('is exactly the Peppol BIS Billing 3.0 entry, frozen', () => {
    expect(EINVOICE_FORMATS).toEqual([PEPPOL]);
    expect(Object.isFrozen(EINVOICE_FORMATS)).toBe(true);
    for (const f of EINVOICE_FORMATS) expect(Object.isFrozen(f)).toBe(true);
  });

  it('peppol-bis-3 is the default and its identifiers head every document', () => {
    for (const name of SAMPLE_NAMES) {
      const doc = SAMPLES[name];
      if (!doc) throw new Error(`no sample ${name}`);
      const xml = toUbl(doc);
      expect(toUbl(doc, 'peppol-bis-3')).toBe(xml);
      expect(toUbl(doc, undefined)).toBe(xml);
      const root = readXml(xml).root;
      expect(root.children[0]?.text).toBe(PEPPOL.customizationId);
      expect(root.children[1]?.text).toBe(PEPPOL.profileId);
    }
  });

  it('refuses any other format id with a RangeError naming it', () => {
    const doc = SAMPLES['domestic-se'];
    if (!doc) throw new Error('no sample');
    for (const id of ['peppol-bis-2', 'PEPPOL-BIS-3', '', 'xrechnung', ' peppol-bis-3']) {
      expect(() => toUbl(doc, id)).toThrow(RangeError);
      expect(() => toUbl(doc, id)).toThrow(`format ${JSON.stringify(id)} is not written`);
    }
    for (const id of [null, 3]) {
      expect(() => toUbl(doc, id as unknown as string)).toThrow(
        `format ${JSON.stringify(id)} is not written (known: peppol-bis-3)`,
      );
    }
  });
});
