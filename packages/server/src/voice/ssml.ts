// The request body for text to speech (TAS3S01): a text is only ever character data of one voice
// element, never markup, whatever it contains.
import { escapeXml } from '@erp/einvoice';
import type { Voice } from './voices.ts';

/** Every code point XML 1.0 forbids; with the `u` flag a lone surrogate is one of them. */
const FORBIDDEN = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;

/** The text without the characters XML 1.0 forbids: what is really spoken. */
export const spokenText = (text: string): string => text.replace(FORBIDDEN, '');

export function ssmlOf(text: string, voice: Voice): string {
  return (
    '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" ' +
    `xml:lang="${escapeXml(voice.locale)}"><voice name="${escapeXml(voice.voice)}">` +
    `${escapeXml(spokenText(text))}</voice></speak>`
  );
}
