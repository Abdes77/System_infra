// Escaping and a fixed-order XML writer. The caller builds a tree of `XmlNode` in schema order
// with `leaf` and `el`; `writeXml` prints it. No output holds an empty element: `leaf` and `el`
// drop empty and white-space-only values (PEPPOL-EN16931-R008 treats them as empty).

export type XmlNode = {
  readonly name: string;
  readonly attrs: readonly (readonly [string, string])[];
  readonly text: string | null;
  readonly children: readonly XmlNode[];
};

const NAME = /^[A-Za-z_][A-Za-z0-9_.-]*(:[A-Za-z_][A-Za-z0-9_.-]*)?$/;
const BLANK = /^[ \t\n\r]*$/;

/** The type of a value as a message names it (`null`, `array`, `number`, ...). */
function kind(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

/** The attributes of `name` that are given: null, undefined and white-space-only values are left out. */
function attrList(
  name: string,
  attrs: Record<string, string | null | undefined> | null | undefined,
): [string, string][] {
  const list: [string, string][] = [];
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined) continue;
      if (typeof v !== 'string') {
        throw new RangeError(`attribute ${k} of ${name} must be text, got ${kind(v)}`);
      }
      if (!BLANK.test(v)) list.push([k, v]);
    }
  }
  return list;
}

function hex(code: number): string {
  return `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
}

/**
 * Escapes `text` for an element or attribute value; throws a RangeError on a character XML 1.0
 * forbids (naming its code point) and on a value that is not a string.
 */
export function escapeXml(text: string): string {
  if (typeof text !== 'string') {
    throw new RangeError(`escapeXml needs text, got ${kind(text)}`);
  }
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0) as number;
    switch (c) {
      case 0x26:
        out += '&amp;';
        continue;
      case 0x3c:
        out += '&lt;';
        continue;
      case 0x3e:
        out += '&gt;';
        continue;
      case 0x22:
        out += '&quot;';
        continue;
      case 0x27:
        out += '&apos;';
        continue;
      case 0x09:
        out += '&#9;';
        continue;
      case 0x0a:
        out += '&#10;';
        continue;
      case 0x0d:
        out += '&#13;';
        continue;
    }
    const forbidden = c < 0x20 || (c >= 0xd800 && c <= 0xdfff) || c === 0xfffe || c === 0xffff;
    if (forbidden) throw new RangeError(`character ${hex(c)} is not allowed in XML 1.0`);
    out += ch;
  }
  return out;
}

/**
 * An element with text, or `null` when `text` is absent (null, undefined) or white space only.
 * Attributes of that kind are left out. Text or an attribute value that is not a string is a
 * RangeError naming the element: a number or an object is never printed as some text.
 */
export function leaf(
  name: string,
  text: string | null | undefined,
  attrs?: Record<string, string | null | undefined>,
): XmlNode | null {
  if (text === null || text === undefined) return null;
  if (typeof text !== 'string') throw new RangeError(`${name} must be text, got ${kind(text)}`);
  if (BLANK.test(text)) return null;
  return { name, attrs: attrList(name, attrs), text, children: [] };
}

/** An element with the non-empty children in the order given, or `null` when none is left. */
export function el(
  name: string,
  attrs: Record<string, string | null | undefined> | null,
  ...children: (XmlNode | null | undefined | false)[]
): XmlNode | null {
  const kept: XmlNode[] = [];
  for (const c of children) if (c) kept.push(c);
  if (kept.length === 0) return null;
  return { name, attrs: attrList(name, attrs), text: null, children: kept };
}

function checkName(name: string): void {
  if (!NAME.test(name)) throw new RangeError(`invalid XML name ${JSON.stringify(name)}`);
}

function writeNode(node: XmlNode, depth: number, lines: string[]): void {
  checkName(node.name);
  const seen = new Set<string>();
  let attrs = '';
  for (const [k, v] of node.attrs) {
    checkName(k);
    if (seen.has(k)) throw new RangeError(`duplicate attribute ${k} on ${node.name}`);
    seen.add(k);
    attrs += ` ${k}="${escapeXml(v)}"`;
  }
  const pad = '  '.repeat(depth);
  if (node.children.length > 0) {
    if (node.text !== null) throw new RangeError(`element ${node.name} has text and children`);
    lines.push(`${pad}<${node.name}${attrs}>`);
    for (const child of node.children) writeNode(child, depth + 1, lines);
    lines.push(`${pad}</${node.name}>`);
    return;
  }
  if (node.text === null || BLANK.test(node.text)) {
    throw new RangeError(`element ${node.name} would be empty`);
  }
  lines.push(`${pad}<${node.name}${attrs}>${escapeXml(node.text)}</${node.name}>`);
}

/** The document: declaration, one element per line, two spaces per level, line feeds, a final line feed. */
export function writeXml(root: XmlNode): string {
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  writeNode(root, 0, lines);
  return `${lines.join('\n')}\n`;
}
