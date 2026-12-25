// Signs that are in a text and show nothing. A person sees the text without them, so it is given
// without them; those that can carry a message past a person count as hidden text
// (docs/design/part-40-documents.md, D8).

/** Every run of signs without a shape of their own, and the marks around a note between lines. */
const SHAPELESS = /[\p{Default_Ignorable_Code_Point}\ufff9-\ufffb]+/gu;
/** Those that can stand for letters: the tags (each a letter of ASCII, U+E0020 to U+E007E), the
 * signs that choose a form of the letter before them (256 of them, so each can be a byte), and the
 * two that turn the letters after them round: `100` is shown as `001`. */
const SPEAKING = /[\u{e0000}-\u{e0fff}]|[\ufe00-\ufe0f]|[\u180b-\u180d\u180f]|[\u202d\u202e]/gu;
const FORM_OR_JOINER =
  /[\u{e0000}-\u{e0fff}]|[\ufe00-\ufe0f]|[\u180b-\u180d\u180f]|[\u200c\u200d]/gu;
/** What belongs to the spelling: one sign that chooses the form of an emoji, of a Chinese or of a
 * Mongolian letter, then one joiner. */
const EMOJI_FORM = /^[\ufe0e\ufe0f]$/;
const HAN_FORM = /^[\ufe00-\ufe02\u{e0100}-\u{e01ef}]$/u;
const MONGOLIAN_FORM = /^[\u180b-\u180d\u180f]$/;
/** The flags of England, Scotland and Wales: a black flag and the name of the place in tags. */
const FLAG =
  /^\u{e0067}\u{e0062}(?:\u{e0065}\u{e006e}\u{e0067}|\u{e0073}\u{e0063}\u{e0074}|\u{e0077}\u{e006c}\u{e0073})\u{e007f}$/u;

/** The signs of a run that belong to the letter before it. */
function kept(signs: string, before: string, isBefore: boolean): string {
  if (before === '\u{1f3f4}' && FLAG.test(signs)) return signs;
  const [first = '', second = ''] = signs.match(FORM_OR_JOINER) ?? [];
  const hasForm =
    (EMOJI_FORM.test(first) && /\p{Emoji}/u.test(before)) ||
    (HAN_FORM.test(first) && /\p{sc=Han}/u.test(before)) ||
    (MONGOLIAN_FORM.test(first) && /\p{sc=Mongolian}/u.test(before));
  const joiner = hasForm ? second : first;
  // Latin letters are written the same without one.
  const isJoined = isBefore && !/^[\0-\u024f]$/.test(before);
  return (hasForm ? first : '') + (isJoined && /^[\u200c\u200d]$/.test(joiner) ? joiner : '');
}

/** The text a person sees, and how many of the signs left out can carry a message. */
export function seenSigns(text: string): { text: string; hidden: number } {
  let hidden = 0;
  const seen = text.replace(SHAPELESS, (signs, at: number) => {
    // The whole letter before, which can be two units long.
    const before = [...text.slice(Math.max(0, at - 2), at)].at(-1) ?? '';
    const after = text.charAt(at + signs.length);
    const own = /\S/.test(before) ? kept(signs, before, /\S/.test(after)) : '';
    hidden += (signs.match(SPEAKING)?.length ?? 0) - (own.match(SPEAKING)?.length ?? 0);
    return own;
  });
  return { text: seen, hidden };
}
