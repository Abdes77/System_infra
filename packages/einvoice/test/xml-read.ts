// Test helper: a strict reader for exactly what `writeXml` (src/xml.ts) emits. It imports nothing.
// It throws an Error on anything else: a missing, different or second declaration, a raw `<`,
// `&` or `>` in a value, an unknown entity, a reference to a character XML 1.0 forbids, mismatched
// or unclosed tags, text mixed with elements, a second root, a comment, CDATA, a processing
// instruction, a self-closing tag, an empty element, a single-quoted attribute value, white space
// inside a tag other than the one space before each attribute.
// Settled details: a raw tab or line feed is accepted in the text of a childless element (returned
// as written) but not a raw carriage return; none of the three is accepted raw in an attribute value.

export type ReadNode = {
  name: string;
  attrs: [string, string][];
  text: string | null;
  children: ReadNode[];
};

const DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';
const NAME = /^[A-Za-z_][A-Za-z0-9_.-]*(:[A-Za-z_][A-Za-z0-9_.-]*)?$/;
/** The names `NAME` has passed: a document repeats its few. */
const goodNames = new Set<string>();
const NAME_START = /[A-Za-z_]/;
const NAME_REST = /[A-Za-z0-9_.:-]*/y;
const BLANK = /^[ \t\n\r]*$/;
const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function allowedCode(c: number): boolean {
  return (
    c === 0x09 ||
    c === 0x0a ||
    c === 0x0d ||
    (c >= 0x20 && c <= 0xd7ff) ||
    (c >= 0xe000 && c <= 0xfffd) ||
    (c >= 0x10000 && c <= 0x10ffff)
  );
}

// What `checkRaw` lets through, in one look: the loop below only runs to name what is wrong.
const CLEAN_TEXT = /^[\t\n\x20-\x3b=\x3f-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]*$/u;
const CLEAN_VALUE = /^[\x20-\x3b=\x3f-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]*$/u;

/** Checks the raw characters of a piece of text; `noWhite` also refuses raw tab, line feed, carriage return. */
function checkRaw(raw: string, where: string, noWhite: boolean): void {
  if ((noWhite ? CLEAN_VALUE : CLEAN_TEXT).test(raw)) return;
  for (const ch of raw) {
    const c = ch.codePointAt(0) as number;
    if (!allowedCode(c))
      throw new Error(
        `forbidden character U+${c.toString(16).toUpperCase().padStart(4, '0')} in ${where}`,
      );
    if (c === 0x0d || (noWhite && (c === 0x09 || c === 0x0a))) {
      throw new Error(
        `raw white space character U+${c.toString(16).toUpperCase().padStart(4, '0')} in ${where}`,
      );
    }
    if (c === 0x3c) throw new Error(`raw < in ${where}`);
    if (c === 0x3e) throw new Error(`raw > in ${where}`);
  }
}

function decode(raw: string, where: string, noWhite: boolean): string {
  checkRaw(raw.replace(/&[^&;]*;/g, ''), where, noWhite);
  let out = '';
  let i = 0;
  while (i < raw.length) {
    const amp = raw.indexOf('&', i);
    if (amp !== i) {
      out += amp < 0 ? raw.slice(i) : raw.slice(i, amp);
      if (amp < 0) break;
      i = amp;
    }
    const end = raw.indexOf(';', i);
    if (end < 0) throw new Error(`raw & in ${where}`);
    const ref = raw.slice(i + 1, end);
    i = end + 1;
    if (Object.hasOwn(NAMED, ref)) {
      out += NAMED[ref] as string;
      continue;
    }
    const m = /^#(?:([0-9]+)|x([0-9A-Fa-f]+))$/.exec(ref);
    if (!m) throw new Error(`unknown entity &${ref}; in ${where}`);
    const code =
      m[1] !== undefined ? Number.parseInt(m[1], 10) : Number.parseInt(m[2] as string, 16);
    if (!Number.isFinite(code) || code > 0x10ffff || !allowedCode(code)) {
      throw new Error(`reference to a forbidden character &${ref}; in ${where}`);
    }
    out += String.fromCodePoint(code);
  }
  return out;
}

class Reader {
  pos = 0;
  readonly s: string;
  constructor(s: string) {
    this.s = s;
  }

  fail(message: string): never {
    throw new Error(`${message} at offset ${this.pos}`);
  }

  skipWhite(): void {
    while (this.pos < this.s.length && ' \t\n\r'.includes(this.s[this.pos] as string)) {
      this.pos += 1;
    }
  }

  /** Reads `<name attr="v" ...>` at the position; `<` must be there. */
  openTag(): ReadNode {
    this.pos += 1; // <
    const first = this.s[this.pos];
    if (first === undefined) this.fail('unexpected end after <');
    if (first === '!' || first === '?')
      this.fail(`comment, CDATA or processing instruction (<${first})`);
    if (first === '/') this.fail('closing tag without an open element');
    const name = this.name();
    const attrs: [string, string][] = [];
    for (;;) {
      // `writeXml` puts exactly one space before each attribute and none before `>`.
      const ch = this.s[this.pos];
      if (ch === undefined) this.fail('unclosed tag');
      if (ch === '>') {
        this.pos += 1;
        return { name, attrs, text: null, children: [] };
      }
      if (ch === '/') this.fail('self-closing tag');
      if (ch !== ' ') this.fail('attribute without one space before it');
      this.pos += 1;
      const an = this.name();
      if (attrs.some(([k]) => k === an)) this.fail(`duplicate attribute ${an}`);
      if (this.s[this.pos] !== '=') this.fail('attribute without =');
      this.pos += 1;
      if (this.s[this.pos] !== '"') this.fail('attribute value not in double quotes');
      this.pos += 1;
      const end = this.s.indexOf('"', this.pos);
      if (end < 0) this.fail('unclosed attribute value');
      attrs.push([an, decode(this.s.slice(this.pos, end), `attribute ${an}`, true)]);
      this.pos = end + 1;
    }
  }

  name(): string {
    const start = this.pos;
    if (!NAME_START.test(this.s[this.pos] ?? '')) this.fail('name expected');
    NAME_REST.lastIndex = start;
    NAME_REST.test(this.s);
    this.pos = NAME_REST.lastIndex;
    const name = this.s.slice(start, this.pos);
    if (!goodNames.has(name)) {
      if (!NAME.test(name)) this.fail(`invalid name ${name}`);
      goodNames.add(name);
    }
    return name;
  }
}

/** Reads `text`; returns `{ root }` with unescaped values. Throws on anything `writeXml` does not emit. */
export function readXml(text: string): { root: ReadNode } {
  if (!text.startsWith(DECLARATION)) throw new Error('missing or different XML declaration');
  const r = new Reader(text);
  r.pos = DECLARATION.length;
  r.skipWhite();
  if (r.s[r.pos] !== '<') r.fail('root element expected');
  const root = r.openTag();
  const stack: ReadNode[] = [root];
  const raws: string[][] = [[]]; // raw text pieces of each open element
  let done = false;
  while (!done) {
    const top = stack[stack.length - 1] as ReadNode;
    const lt = r.s.indexOf('<', r.pos);
    if (lt < 0) r.fail(`element ${top.name} is not closed`);
    (raws[raws.length - 1] as string[]).push(r.s.slice(r.pos, lt));
    r.pos = lt;
    if (r.s[r.pos + 1] === '/') {
      const close = `</${top.name}>`;
      if (!r.s.startsWith(close, r.pos)) r.fail(`closing tag does not match <${top.name}>`);
      r.pos += close.length;
      const pieces = raws.pop() as string[];
      const joined = pieces.join('');
      if (top.children.length > 0) {
        for (const p of pieces)
          if (!BLANK.test(p)) throw new Error(`text mixed with elements in <${top.name}>`);
      } else {
        if (joined === '') throw new Error(`empty element <${top.name}>`);
        top.text = decode(joined, `text of <${top.name}>`, false);
      }
      stack.pop();
      if (stack.length === 0) done = true;
    } else {
      const child = r.openTag();
      // text before a child must be white space only
      for (const p of raws[raws.length - 1] as string[]) {
        if (!BLANK.test(p)) throw new Error(`text mixed with elements in <${top.name}>`);
      }
      top.children.push(child);
      stack.push(child);
      raws.push([]);
    }
  }
  r.skipWhite();
  if (r.pos < text.length) r.fail('content after the root element');
  return { root };
}
