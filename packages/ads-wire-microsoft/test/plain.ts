// The search for plain e-mail addresses and telephone numbers in what the wire gives out.
import type { WireResult } from '../src/wire.ts';

/** Every way of writing a value that must not be found anywhere. */
export function plainForms({ email, phone }: Pick<WireResult, 'email' | 'phone'>): string[] {
  return [email, phone].flatMap((value) => {
    if (value === null) return [];
    const texts = [value, value.trim(), value.toLowerCase(), value.trim().toLowerCase()];
    return texts.flatMap((text) => [
      text,
      encodeURIComponent(text),
      Buffer.from(text, 'utf8').toString('base64').replace(/=+$/, ''),
    ]);
  });
}

/** The forms that stand in one of the texts. */
export const plainFound = (texts: readonly string[], forms: readonly string[]): string[] =>
  texts.flatMap((text) => forms.filter((form) => text.includes(form)));
