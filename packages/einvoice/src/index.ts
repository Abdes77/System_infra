// @erp/einvoice stands alone: relative imports only, each naming its file with the `.ts` extension,
// and no `node:` module (browser-safe). Plain `node` loads this file by type stripping, so use
// only erasable TypeScript: no `enum`, no `namespace`, no constructor parameter properties;
// `import type` / `export type` for types. Add each new name here by name, never as a star export.

export type {
  EInvoice,
  Line,
  Party,
  PaymentMeans,
  TaxCategory,
  TaxRow,
  Totals,
} from './model.ts';
export { ocrOk, swedishOcr } from './ocr.ts';
export type { ParticipantId } from './participant.ts';
export { parseParticipantId, participantOf } from './participant.ts';
export type { RuleIssue } from './rules.ts';
export { checkInvoice, RULE_IDS } from './rules.ts';
export { CUSTOMIZATION_ID, PROFILE_ID, toUbl } from './ubl.ts';
export { escapeXml } from './xml.ts';
