// `saxen` ships no types; this declares the part the package uses. A file of `src` that imports
// `saxen` starts with `/// <reference path="./saxen.d.ts" />`, so that the type check of a
// package importing @erp/intake-files finds this file too.
declare module 'saxen' {
  type DecodeEntities = (text: string) => string;

  export class Parser {
    /**
     * Names of elements and attributes come with the prefix given here for their name space, whatever
     * the document calls it. An attribute in the default name space of its element comes without one.
     */
    ns(prefixes: Readonly<Record<string, string>>): this;
    /**
     * `getAttrs` parses the attributes only when it is called. Names keep their prefix (`x:row`)
     * and values their entities: `r="&#51;0"` is given as `&#51;0`, which `read-excel-file` reads
     * as 30, so pass every value through `decodeEntities` before judging it.
     */
    on(
      event: 'openTag',
      callback: (
        name: string,
        getAttrs: () => Record<string, string>,
        decodeEntities: DecodeEntities,
        selfClosing: boolean,
      ) => void,
    ): this;
    on(
      event: 'closeTag',
      callback: (name: string, decodeEntities: DecodeEntities, selfClosing: boolean) => void,
    ): this;
    on(event: 'text', callback: (text: string, decodeEntities: DecodeEntities) => void): this;
    on(
      event: 'cdata' | 'attention' | 'comment' | 'question',
      callback: (text: string) => void,
    ): this;
    on(event: 'error' | 'warn', callback: (error: Error) => void): this;
    /**
     * Ends `parse` at the current token. After `write` it does not end the document: a later
     * `write` still calls listeners and `end` reports a fault, so call neither after it.
     */
    stop(): void;
    /** Parses a whole document. Without an `error` listener a fault is thrown. */
    parse(xml: string): Error | null;
    /** Parses the next piece of a document; `end` follows the last piece. */
    write(xml: string): this;
    end(): Error | null;
  }
}
