// The legal-mention cases of the Swedish pack (T14SS05): each is one invoice's facts and the
// mention ids `legalMentions(packFor('SE').pack, facts)` answers, in pack order (the EU layer's
// four first, then the pack's own).
import type { PackFacts } from '../../src/index.ts';

/** A domestic invoice to a Swedish business, no F-tax; each case changes what it names. */
export const BASE_FACTS: PackFacts = {
  categories: ['S'],
  reasons: ['domestic'],
  kind: 'invoice',
  sellerCountry: 'SE',
  buyerBusiness: true,
  buyerEu: false,
  foreignCurrency: false,
  sellerFTax: false,
};

export interface MentionCase {
  name: string;
  facts: Partial<PackFacts>;
  ids: string[];
}

export const SE_MENTION_CASES: MentionCase[] = [
  { name: 'a domestic invoice without F-tax', facts: {}, ids: [] },
  { name: 'a domestic invoice with F-tax', facts: { sellerFTax: true }, ids: ['se-f-skatt'] },
  {
    name: 'EU reverse charge',
    facts: { categories: ['AE'], reasons: ['reverse_charge'], buyerEu: true },
    ids: ['eu-reverse-charge', 'se-reverse-charge'],
  },
  {
    name: 'EU services with AE chosen',
    facts: { categories: ['AE'], reasons: ['chosen'], buyerEu: true },
    ids: ['eu-reverse-charge', 'se-reverse-charge'],
  },
  {
    name: 'intra-EU goods with F-tax',
    facts: {
      categories: ['K'],
      reasons: ['intra_eu_goods'],
      buyerEu: true,
      sellerFTax: true,
    },
    ids: ['eu-intra-goods', 'se-f-skatt'],
  },
  {
    name: 'K chosen',
    facts: { categories: ['K'], reasons: ['chosen'], buyerEu: true },
    ids: ['eu-intra-goods'],
  },
  {
    name: 'an export',
    facts: { categories: ['G'], reasons: ['export'] },
    ids: ['eu-export'],
  },
  {
    name: 'G chosen',
    facts: { categories: ['G'], reasons: ['chosen'] },
    ids: ['eu-export'],
  },
  {
    name: 'an OSS sale',
    facts: { categories: ['S'], reasons: ['oss'], buyerBusiness: false, buyerEu: true },
    ids: ['eu-oss'],
  },
  {
    name: 'a reverse-charge credit note with F-tax',
    facts: {
      kind: 'credit_note',
      categories: ['AE'],
      reasons: ['reverse_charge'],
      buyerEu: true,
      sellerFTax: true,
    },
    ids: ['eu-reverse-charge', 'se-f-skatt', 'se-reverse-charge'],
  },
];

export interface BuyerFieldCase {
  name: string;
  facts: Partial<PackFacts>;
  fields: string[];
}

export const SE_BUYER_FIELD_CASES: BuyerFieldCase[] = [
  { name: 'a domestic invoice', facts: {}, fields: ['address'] },
  { name: 'a credit note', facts: { kind: 'credit_note' }, fields: ['address'] },
  {
    name: 'reverse charge',
    facts: { categories: ['AE'], reasons: ['reverse_charge'], buyerEu: true },
    fields: ['address', 'vatNumber'],
  },
  {
    name: 'intra-EU goods',
    facts: { categories: ['K'], reasons: ['intra_eu_goods'], buyerEu: true },
    fields: ['address', 'vatNumber'],
  },
];
