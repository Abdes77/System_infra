// For the tests of speech (TAS3): the recorded fixtures, a WAV of any length, a WebM of any shape,
// and what an XML parser reads in a request to speak.
import { readFileSync } from 'node:fs';
import { Parser } from 'htmlparser2';

export const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

export const text = (s: string): Uint8Array => new TextEncoder().encode(s);
export const cat = (...parts: (Uint8Array | number[])[]): Uint8Array =>
  new Uint8Array(Buffer.concat(parts.map((p) => Uint8Array.from(p))));
/** `head` made `size` bytes long by repeating `unit` after it, zeros at the very end. */
export function pad(head: Uint8Array, size: number, unit: number[] = [0]): Uint8Array {
  const out = new Uint8Array(size);
  out.set(head);
  const room = size - head.length;
  const body = Buffer.alloc(room - (room % unit.length), Uint8Array.from(unit));
  out.set(body, head.length);
  return out;
}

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

export const uint32 = (n: number): number[] => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
export const float64 = (n: number): Uint8Array => {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setFloat64(0, n);
  return out;
};
/** An element of a WebM: its id, its size in four bytes, its content. */
export function element(id: number[], ...content: (Uint8Array | number[])[]): Uint8Array {
  const body = cat(...content);
  return cat(id, uint32(0x10000000 | body.length), body);
}
export const SOUND_TRACK = element(
  [0xae],
  element([0xd7], [1]),
  element([0x73, 0xc5], [1]),
  element([0x83], [2]),
  element([0x86], text('A_OPUS')),
  element([0xe1], element([0xb5], float64(48_000)), element([0x9f], [1])),
);
export const PICTURE_TRACK = element(
  [0xae],
  element([0xd7], [2]),
  element([0x73, 0xc5], [2]),
  element([0x83], [1]),
  element([0x86], text('V_VP8')),
  element([0xe0], element([0xb0], [64]), element([0xba], [64])),
);
/**
 * A WebM as a browser records it: a segment of unknown size, a block of `blockBytes` for every
 * 20 ms. Without `claims` (seconds) its header names no length, as Chromium's.
 */
export function webm(o: {
  seconds: number;
  blockBytes: number;
  claims?: number;
  tracks?: Uint8Array[];
}): Uint8Array {
  const clusters: Uint8Array[] = [];
  for (let second = 0; second < o.seconds; second++) {
    const blocks = Array.from({ length: 50 }, (_, i) => {
      const at = i * 20;
      return element([0xa3], [0x81, at >> 8, at & 255, 0x80], new Uint8Array(o.blockBytes));
    });
    clusters.push(
      element([0x1f, 0x43, 0xb6, 0x75], element([0xe7], uint32(second * 1000)), ...blocks),
    );
  }
  return cat(
    element([0x1a, 0x45, 0xdf, 0xa3], element([0x42, 0x82], text('webm'))),
    [0x18, 0x53, 0x80, 0x67, 0x01, 255, 255, 255, 255, 255, 255, 255],
    element(
      [0x15, 0x49, 0xa9, 0x66],
      element([0x2a, 0xd7, 0xb1], uint32(1_000_000)),
      ...(o.claims === undefined ? [] : [element([0x44, 0x89], float64(o.claims * 1000))]),
    ),
    element([0x16, 0x54, 0xae, 0x6b], ...(o.tracks ?? [SOUND_TRACK])),
    ...clusters,
  );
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
