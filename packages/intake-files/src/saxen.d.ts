// `saxen` ships no types; this declares the part the package uses. A file of `src` that imports
// `saxen` starts with `/// <reference path="./saxen.d.ts" />`, so that the type check of a
// package importing @erp/intake-files finds this file too.
declare module 'saxen' {
  type DecodeEntities = (text: string) => string;

  export class Parser {
    /** `getAttrs` parses the attributes only when it is called. */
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
    on(event: 'cdata' | 'attention' | 'comment', callback: (text: string) => void): this;
    on(event: 'error' | 'warn', callback: (error: Error) => void): this;
    /** Ends the parse at the current token. */
    stop(): void;
    /** Parses a whole document. Without an `error` listener a fault is thrown. */
    parse(xml: string): Error | null;
    /** Parses the next piece of a document; `end` follows the last piece. */
    write(xml: string): this;
    end(): Error | null;
  }
}
