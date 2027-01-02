// A person's own name, as they give it themselves once (`me.setName`, TUI04; docs/DECISIONS.md,
// "KEEPER own name"). It is the name of the account: it stands in every workspace of the person, in
// lists, mails and print. So it holds nothing that cannot be seen, turns no text around it, and is
// no address: a mail program would make a link of one.
import { holdsWebAddress } from '../share/plain-line.ts';
import { typedText } from '../typed-text.ts';

/** The longest name, in characters as the database counts them (migration 5940). */
export const OWN_NAME_MAX = 80;

/** Control characters, those that turn the direction of text, and halves of a surrogate pair. */
const REFUSED = /[\p{Cc}\p{Bidi_Control}\p{Cs}]/u;
/** An e-mail address anywhere in it, also in the wide form of its sign. */
const EMAIL = /\S@\S/u;

/** Why a typed name is refused; the client has a sentence for each. */
export type OwnNameRefusal = 'required' | 'too_long' | 'characters' | 'address';

/** Whether an account has no name: none, or one made only of what nobody sees. */
export const isNameless = (name: string): boolean => typedText(name) === null;

/** The name as it is kept: without space around it and with single spaces inside; or why not. */
export function ownNameOf(typed: string): { name: string } | { refusal: OwnNameRefusal } {
  if (isNameless(typed)) return { refusal: 'required' };
  if (REFUSED.test(typed)) return { refusal: 'characters' };
  const name = typed.trim().replace(/\s+/gu, ' ');
  if ([...name].length > OWN_NAME_MAX) return { refusal: 'too_long' };
  if (EMAIL.test(name.normalize('NFKC')) || holdsWebAddress(name)) return { refusal: 'address' };
  return { name };
}
