// How a value is written into an address of LinkedIn (Rest.li). The code stays where advertising's wire
// has it, because the tests of that package let it import nothing; this package only hands it on, so
// that a wire of posting depends on no wire of advertising (docs/DECISIONS.md, TPO11S02a).
export { fields, list, literal, record, value, type Written } from '@erp/ads-wire-linkedin/restli';
