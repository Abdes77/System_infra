// The segments `{= <formula> }` of a print text (design part 10, decision 2.16). Small glue, used
// by `print.text` and by the e-mail subject. A `{=` without its closing brace is plain text, and
// so is an empty formula `{= }`. Braces nest, and a `}` inside a formula string ("...", with ""
// for a quote) does not close the segment.

export type TextSegment = { text: string } | { formula: string };

/** Formula segments one text may hold. */
export const TEXT_SEGMENTS_MAX = 20;

/** The index of the brace that closes a segment whose formula starts at `from`, or -1. */
function closeOf(text: string, from: number): number {
  let depth = 0;
  // A doubled quote ends the string and begins it again at once, which is the same as staying in it.
  let quoted = false;
  for (let k = from; k < text.length; k++) {
    const c = text[k];
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === '{') depth++;
    else if (!quoted && c === '}' && depth-- === 0) return k;
  }
  return -1;
}

/** The text split into plain text and formulas, in order; neighbouring plain text is joined. */
export function textSegments(text: string): TextSegment[] {
  const out: TextSegment[] = [];
  let plain = '';
  let i = 0;
  while (i < text.length) {
    const at = text.indexOf('{=', i);
    if (at < 0) {
      plain += text.slice(i);
      break;
    }
    const end = closeOf(text, at + 2);
    if (end < 0) {
      plain += text.slice(i);
      break;
    }
    const formula = text.slice(at + 2, end).trim();
    if (formula === '') {
      plain += text.slice(i, end + 1);
    } else {
      plain += text.slice(i, at);
      if (plain !== '') out.push({ text: plain });
      plain = '';
      out.push({ formula });
    }
    i = end + 1;
  }
  if (plain !== '') out.push({ text: plain });
  return out;
}

/** The formulas of a text, in order. */
export function textFormulas(text: string): string[] {
  return textSegments(text).flatMap((s) => ('formula' in s ? [s.formula] : []));
}
