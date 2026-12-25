// Text from outside made safe to place inside a delimited block of a prompt. Neutral: every part
// that puts such text before a model uses these, and this file imports nothing.
// Moved unchanged (TKNW2S01) from the prompt helpers ported from the owner's Customer-Support
// repository (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/ai/src/prompt/text.ts`; owner's own code;
// THIRD_PARTY.md).

/** Drops control characters other than tab, newline and carriage return. */
function withoutControlCharacters(value: string): string {
  let out = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127)) out += char;
  }
  return out;
}

/**
 * Text from outside (a message, a fact, a note) made safe to place inside a delimited block:
 * angle brackets become look-alikes so the text cannot close the block or open one of its own, and
 * control characters are dropped.
 */
export function dataText(value: string): string {
  return withoutControlCharacters(value)
    .replaceAll('<', '‹')
    .replaceAll('>', '›')
    .replaceAll(/\r\n?/g, '\n')
    .trim();
}

/** `dataText` on one line: for titles and attribute values. */
export function dataLine(value: string): string {
  return dataText(value).replaceAll(/\s+/g, ' ').replaceAll('"', "'");
}
