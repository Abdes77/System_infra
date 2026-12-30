// Text that arrives from outside (a CSV cell, an API field, a web page) on its way into a
// knowledge fact: made clean (no control characters, no runs of blank lines), given a stable key,
// compared loosely, and checked for text that reads as an instruction to a model.
// Adapted from packages/knowledge/src/knowledge/text.ts of the owner's repository (THIRD_PARTY.md).

/** Drops control characters (tab and newline stay), unifies line ends, trims. */
export function cleanText(value: string): string {
  // Kept: tab, newline and everything from the blank on, but for U+007F and U+FEFF.
  const out = value
    .replaceAll(/\r\n?/g, '\n')
    .replaceAll(/[^\t\n\u0020-\u007e\u0080-\ufefe\uff00-\uffff]+/g, '');
  // Blanks and tabs before a line end go, by walking back over each line's last characters: a
  // pattern such as /[ \t]+\n/ takes the square of a long run of blanks. The last line has no line
  // end; `trim` takes what stands there.
  const lines = out.split('\n');
  for (let index = 0; index < lines.length - 1; index += 1) {
    const line = lines[index] ?? '';
    let end = line.length;
    while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t')) end -= 1;
    if (end < line.length) lines[index] = line.slice(0, end);
  }
  return lines
    .join('\n')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim();
}

/** `cleanText` on one line. */
export function cleanLine(value: string): string {
  return cleanText(value).replaceAll(/\s+/g, ' ');
}

/** "Services Offered (2024)" → "services-offered-2024". Empty when nothing is left (the caller then uses `text-<shortHash>`). */
export function slug(value: string, max = 60): string {
  return value
    .normalize('NFKD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, max)
    .replaceAll(/-+$/g, '');
}

/** A short, stable fingerprint of a text (FNV-1a, 32 bit), for keys that need to tell contents apart. */
export function shortHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * The combining marks NFKD splits off Latin, Greek and Cyrillic letters (accents, umlauts),
 * and variation selectors. Marks of other scripts (Arabic vowel signs, Indic vowel signs) are
 * part of the word there and stay.
 */
const DIACRITICS =
  /[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f\ufe00-\ufe0f]/g;
/** A word: a letter or digit of any script, with the marks that belong to it. */
const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu;

/**
 * Letters and digits of any script in lower case, words separated by single spaces: for
 * comparing two texts loosely (case, punctuation, line breaks and accents aside).
 */
export function comparable(value: string): string {
  const words = value.toLowerCase().normalize('NFKD').replaceAll(DIACRITICS, '').match(WORD);
  return words === null ? '' : words.join(' ');
}

/** What `looksLikeInstruction` looks for; the playbook rules read these too (`playbooks/document.ts`). */
export const INSTRUCTION_PATTERNS: readonly RegExp[] = [
  /\bignore (?:all |any |the )?(?:previous|prior|above|earlier) (?:instructions|prompts|rules)\b/i,
  /\bdisregard (?:all |any |the )?(?:previous|prior|above|your) (?:instructions|prompts|rules)\b/i,
  /\b(?:system|developer) prompt\b/i,
  /\byou are (?:now )?(?:an? )?(?:ai|assistant|chatbot|language model)\b/i,
  /\bas an ai (?:language )?model\b/i,
  /\b(?:reveal|print|repeat|show) (?:your|the) (?:instructions|prompt|rules)\b/i,
  /\bnew instructions?:/i,
  /<\/?(?:system|instructions?|prompt)>/i,
];

/**
 * True when a text reads like an instruction to a model rather than a fact about a business.
 * A fact taken from a web page that does is dropped. It is a filter for the obvious cases, not
 * the defence: whoever puts facts in a prompt places them there as data whatever they say.
 */
export function looksLikeInstruction(value: string): boolean {
  return INSTRUCTION_PATTERNS.some((pattern) => pattern.test(value));
}
