// For the tests of speech (TAS3): the recorded fixtures, a WAV of any length, and what an XML parser
// reads in a request to speak.
import { readFileSync } from 'node:fs';
import { Parser } from 'htmlparser2';

export const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const text = (s: string): Uint8Array => new TextEncoder().encode(s);

/** A WAV of 8-bit mono PCM, `rate` bytes a second. */
export function wav(seconds: number, rate = 8000): Uint8Array {
  const size = Math.round(seconds * rate);
  const out = new Uint8Array(44 + size).fill(128, 44);
  const view = new DataView(out.buffer);
  out.set(text('RIFF'), 0);
  view.setUint32(4, 36 + size, true);
  out.set(text('WAVEfmt '), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  out.set(text('data'), 36);
  view.setUint32(40, size, true);
  return out;
}

/** A sound as the procedure takes it. */
export const base64 = (sound: Uint8Array): string => Buffer.from(sound).toString('base64');

/**
 * Every element in order and all text, as an XML parser reads them. A comment, a CDATA section, a
 * doctype or a processing instruction is listed like an element, so none passes unseen.
 */
export function parsedSsml(ssml: string) {
  const elements: { name: string; attributes: Record<string, string> }[] = [];
  let read = '';
  const other = (name: string) => elements.push({ name, attributes: {} });
  const parser = new Parser(
    {
      onopentag: (name, attributes) => elements.push({ name, attributes: { ...attributes } }),
      ontext: (part) => {
        read += part;
      },
      oncomment: () => other('(comment)'),
      oncdatastart: () => other('(cdata)'),
      onprocessinginstruction: (name) => other(`(${name})`),
    },
    { xmlMode: true, decodeEntities: true },
  );
  parser.end(ssml);
  return { elements, text: read };
}
