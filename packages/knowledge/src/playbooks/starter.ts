// The built-in starter playbook of a segment (TKNW2S03, Q37.22). Ported from the
// owner's Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/knowledge/src/playbooks/starter.ts`; owner's own code; THIRD_PARTY.md).
import { type PlaybookDocument, parsePlaybookDocument } from './document.ts';
import { placeholderPlaybook } from './placeholders.ts';

/**
 * A document to store and edit where nothing was generated: the built-in one of the trade, or the
 * general one. It holds no prices and no sources, so it is never complete and never mistaken for
 * research.
 */
export function starterPlaybook(segment: string): {
  readonly document: PlaybookDocument;
  /** The built-in document that was used: a trade's slug, or "general". */
  readonly basedOn: string;
} {
  const placeholder = placeholderPlaybook(segment);
  const parsed = parsePlaybookDocument(placeholder.document);
  if (!parsed.ok) {
    // The built-in documents are code; a failure here is a bug caught by the tests.
    throw new Error(`The built-in playbook "${placeholder.slug}" does not pass the checks.`);
  }
  return { document: parsed.document, basedOn: placeholder.slug };
}
