// The one escaping function of the HTML builder (design part 10, section 2.9): every text that
// reaches a document goes through it, and only into element content or a double-quoted
// attribute value. It never writes into `<style>`, a tag name or an attribute name.

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** A character HTML forbids in a document: C0 controls other than tab, LF, FF and CR, and DEL. */
function forbidden(code: number): boolean {
  return code <= 0x08 || code === 0x0b || (code >= 0x0e && code <= 0x1f) || code === 0x7f;
}

/** The text without the characters HTML forbids and without lone surrogates. */
export function withoutForbidden(text: string): string {
  let out = '';
  let from = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    let drop = forbidden(code);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        i += 1;
        continue;
      }
      drop = true;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      drop = true;
    }
    if (drop) {
      out += text.slice(from, i);
      from = i + 1;
    }
  }
  return from === 0 ? text : out + text.slice(from);
}

/**
 * Escapes `&`, `<`, `>`, `"` and `'`, and drops U+0000 to U+0008, U+000B, U+000E to U+001F,
 * U+007F and lone surrogates. A value that is not a string gives the empty string.
 */
export function escapeHtml(text: string): string {
  if (typeof text !== 'string') return '';
  return withoutForbidden(text).replace(/[&<>"']/g, (c) => ESCAPES[c] ?? '');
}
