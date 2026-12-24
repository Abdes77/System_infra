// The pure part of a workspace's playbook overrides (TKNW2S03, Q37.22). Ported from the
// owner's Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/knowledge/src/playbooks/overrides.ts`; owner's own code; THIRD_PARTY.md). Changes: the
// reads and writes stay out; `applyOverrides` checks each stored content itself.
//
// A workspace replaces whole sections (its own objections, its own questions); everything it does
// not replace follows the segment's playbook, including later versions of it. The sources are not
// a section a workspace can replace: they say what the segment's document rests on.
import {
  PLAYBOOK_SECTIONS,
  type PlaybookDocument,
  type PlaybookSection,
  parsePlaybookSection,
} from './document.ts';

export type OverridableSection = Exclude<PlaybookSection, 'sources'>;

/** Every section but the sources, in document order. */
export const OVERRIDABLE_SECTIONS: readonly OverridableSection[] = PLAYBOOK_SECTIONS.filter(
  (section) => section !== 'sources',
);

export function isOverridableSection(value: string): value is OverridableSection {
  return (OVERRIDABLE_SECTIONS as readonly string[]).includes(value);
}

/**
 * The document with the valid overrides swapped in, and which sections they were. An override of
 * another section, or whose content breaks the schema or a rule (`parsePlaybookSection`), is
 * skipped: one bad row is neither obeyed nor silences the AI.
 */
export function applyOverrides(
  document: PlaybookDocument,
  overrides: readonly { readonly section: string; readonly content: unknown }[],
): { readonly document: PlaybookDocument; readonly overridden: readonly OverridableSection[] } {
  let merged = document;
  const overridden: OverridableSection[] = [];
  for (const { section, content } of overrides) {
    if (!isOverridableSection(section)) continue;
    const parsed = parsePlaybookSection(section, content);
    if (!parsed.ok) continue;
    merged = { ...merged, [section]: parsed.content };
    overridden.push(section);
  }
  return { document: merged, overridden };
}
