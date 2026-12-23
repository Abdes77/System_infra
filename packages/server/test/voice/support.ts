// Sounds for the tests of speech (TAS3): the recorded fixtures and a WAV of any length.
import { readFileSync } from 'node:fs';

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
