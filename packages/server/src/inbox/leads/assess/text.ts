// Matching a service by its words (TINB4S05). Ported from the owner's Customer-Support repository,
// `packages/leads/src/assess/text.ts`
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code).
// Changes: only `words` and `mentions`; the source's `plain`, `asData`, `listOf` and `usd` are
// `dataShort`, `listOf` and `amountText` of `../../ai/prompt/text.ts`, and `optionLabel` reads a
// settings registry this platform does not have.

/** Lower case words of three letters or more, with a plural "s" taken off. */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3)
    .map((word) =>
      word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word,
    );
}

/** Words too general to tell one service from another. */
const GENERIC = new Set([
  'and',
  'the',
  'for',
  'new',
  'service',
  'repair',
  'replacement',
  'replace',
  'install',
  'installation',
  'work',
  'job',
  'home',
  'house',
]);

/** True when every telling word of `entry` occurs in `text` ("roof repair" in "leaking roof repair"). */
export function mentions(text: string, entry: string): boolean {
  const have = new Set(words(text));
  const telling = words(entry).filter((word) => !GENERIC.has(word));
  const wanted = telling.length > 0 ? telling : words(entry);
  return wanted.length > 0 && wanted.every((word) => have.has(word));
}
