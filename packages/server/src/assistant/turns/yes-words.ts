// The words that are a "yes" (docs/design/part-46.md D8; track TAS1), by language. Data of the server
// and not of the catalog: that holds single texts, and English ones only, while a "yes" is understood in
// the user's own language. The whole message must be one entry, so no list holds a word that people also
// say for "I see" ("ok"), nor one with a second meaning (Arabic "أجل" is also "postpone").

const WORDS: Readonly<Record<string, readonly string[]>> = {
  en: ['yes', 'yes please', 'yes confirm', 'yes save it', 'yep', 'yeah', 'confirm'],
  sv: ['ja', 'ja tack', 'ja spara', 'japp', 'jo'],
  de: ['ja', 'ja bitte', 'ja speichern', 'jawohl'],
  ar: ['نعم', 'نعم من فضلك', 'نعم احفظ'],
};

const QUESTION = /[?\u061f\uff1f]/;
const LEFT_OUT = /[.!,\u060c]/g;

/**
 * Whether the whole message is a "yes" in the user's language or in English. No model is asked. Only the
 * letters A to Z have two forms here, so a sign that merely looks like a letter is none.
 */
export function isYes(message: string, lang: string): boolean {
  if (QUESTION.test(message)) return false;
  const said = message
    .replace(LEFT_OUT, '')
    .trim()
    .replace(/[A-Z]/g, (letter) => letter.toLowerCase());
  const [language = ''] = lang.toLowerCase().split('-');
  const own = Object.hasOwn(WORDS, language) ? WORDS[language] : undefined;
  return [...(own ?? []), ...(WORDS.en ?? [])].includes(said);
}
