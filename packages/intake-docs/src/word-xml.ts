// Goes through a part of a Word file, element by element, and keeps no tree: every element counts
// before anything is made of it. `htmlparser2` finds the tags; the names are told by their
// namespaces here, as Word does, whatever prefix the file writes.
import { Parser } from 'htmlparser2';
import type { DocErrorCode } from './types.ts';

/** Ends the reading with an answer. */
export class Stop extends Error {
  readonly code: DocErrorCode;
  constructor(code: DocErrorCode) {
    super(code);
    this.code = code;
  }
}

/** How many elements the parts that are read may still have, all together. */
export interface Budget {
  elements: number;
}

export interface Visitor {
  /** False leaves the element out with all that is in it. A function is called at its end. */
  open(element: XmlElement): (() => void) | false | undefined;
  /** In pieces. */
  text?(text: string): void;
}

/** The end of a namespace and the prefix it has here. Files that Word saves as "strict" have
 * another beginning and no year. */
const PREFIXES: ReadonlyMap<string, string> = new Map([
  ['wordprocessingml/main', 'w'],
  ['officeDocument/math', 'm'],
  ['officeDocument/relationships', 'r'],
  ['package/relationships', 'rels'],
  ['markup-compatibility', 'mc'],
  ['drawingml/main', 'a'],
  ['drawingml/wordprocessingDrawing', 'wp'],
  ['drawingml/chart', 'c'],
  ['drawingml/diagram', 'dgm'],
]);

/** `other` is known to Word and nothing to us, `strange` is not known to Word. */
function prefixOf(namespace: string): string {
  if (namespace === 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape')
    return 'wps';
  if (namespace === 'urn:schemas-microsoft-com:vml') return 'v';
  const office = /^http:\/\/(?:schemas\.openxmlformats\.org|purl\.oclc\.org\/ooxml)\/(.*)$/.exec(
    namespace,
  )?.[1];
  if (office) return PREFIXES.get(office.replace(/\/20\d\d(?=\/|$)/, '')) ?? 'other';
  return /^(?:http:\/\/schemas\.microsoft\.com\/office\/|urn:schemas-microsoft-com:)/.test(
    namespace,
  )
    ? 'other'
    : 'strange';
}

type Scope = ReadonlyMap<string, string>;
/** The prefix a file gives to a namespace, and ours for it. */
const NO_SCOPE: Scope = new Map([
  ['', 'strange'],
  ['xml', 'xml'],
]);

export class XmlElement {
  /** `w:p`, `mc:Choice`; `strange:x` when Word does not know its namespace. */
  readonly name: string;
  /** The element around it; `mc:Choice` and its like do not count as one. */
  readonly parent: XmlElement | null;
  /** The element around it, whatever it is. */
  readonly outer: XmlElement | null;
  /** As the file writes them. */
  readonly attributes: Readonly<Record<string, string | undefined>>;
  readonly scope: Scope;
  end: (() => void) | undefined;

  constructor(name: string, attributes: Record<string, string>, outer: XmlElement | null) {
    this.attributes = attributes;
    this.outer = outer;
    this.parent = outer?.name.startsWith('mc:') ? outer.parent : outer;
    this.scope = scopeOf(attributes, outer?.scope ?? NO_SCOPE);
    this.name = resolve(name, this.scope);
  }

  /** An attribute whose name has a namespace, such as `w:val`. */
  get(name: string): string | undefined {
    for (const key in this.attributes) {
      if (key.includes(':') && resolve(key, this.scope) === name) return this.attributes[key];
    }
    return undefined;
  }

  /** The namespace that a prefix of the file stands for, by our prefix. */
  meaning(prefix: string): string {
    return this.scope.get(prefix) ?? 'strange';
  }
}

function resolve(name: string, scope: Scope): string {
  const colon = name.indexOf(':');
  return `${scope.get(name.slice(0, Math.max(0, colon))) ?? 'strange'}:${name.slice(colon + 1)}`;
}

function scopeOf(attributes: Record<string, string>, outer: Scope): Scope {
  let scope: Map<string, string> | undefined;
  for (const key in attributes) {
    if (key !== 'xmlns' && !key.startsWith('xmlns:')) continue;
    scope ??= new Map(outer);
    scope.set(key.slice(6), prefixOf(attributes[key] as string));
  }
  return scope ?? outer;
}

/** No document has so many elements in each other; the parser gets slow long after. */
const MAX_DEPTH = 1_000;
/** Bytes read at once. */
const STEP = 65_536;

function decoderOf([a, b]: Uint8Array): TextDecoder {
  const isWide = (a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff);
  return new TextDecoder(isWide ? (a === 0xff ? 'utf-16le' : 'utf-16be') : 'utf-8', {
    fatal: true,
  });
}

/** Shows `visitor` the elements and the text of a part. Throws when it is no whole XML. */
export function walk(bytes: Uint8Array, budget: Budget, visitor: Visitor): void {
  let top: XmlElement | null = null;
  let depth = 0;
  /** How deep in an element that is left out. */
  let out = 0;
  /** Nothing came since the last start of an element. */
  let isFresh = false;
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        if (--budget.elements < 0 || ++depth > MAX_DEPTH) throw new Stop('too_large');
        isFresh = true;
        if (out > 0) {
          out++;
          return;
        }
        const element: XmlElement = new XmlElement(name, attributes, top);
        const end = visitor.open(element);
        if (end === false) out = 1;
        else {
          element.end = end ?? undefined;
          top = element;
        }
      },
      ontext(text) {
        isFresh = false;
        if (out === 0) visitor.text?.(text);
      },
      onclosetag(_, isImplied) {
        // An empty element ends itself; any other that has no end was cut off.
        if (isImplied && !isFresh) throw new Stop('corrupt');
        isFresh = false;
        depth--;
        if (out > 0) {
          out--;
          return;
        }
        const element = top as XmlElement;
        top = element.outer;
        element.end?.();
      },
      onprocessinginstruction(name) {
        // `<!DOCTYPE`: Word opens no such file.
        if (name.startsWith('!')) throw new Stop('corrupt');
      },
    },
    { xmlMode: true },
  );
  const decoder = decoderOf(bytes);
  for (let at = 0; at < bytes.length; at += STEP) {
    parser.write(decoder.decode(bytes.subarray(at, at + STEP), { stream: true }));
  }
  parser.end(decoder.decode());
}
