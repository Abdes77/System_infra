// What no question of a form may ask for: a password, a card number, a national identity number or
// a file. The part has no such kind of question, so only the words can ask for one. The list is
// short and in three languages; it stops an honest mistake and is no judge of every wording.

/** Lower case, without marks and signs that are not seen, one blank between words. */
const folded = (text: string): string =>
  ` ${text
    .normalize('NFKD')
    .replace(/[\p{M}\p{Default_Ignorable_Code_Point}\u{640}]/gu, '')
    .toLowerCase()
    .replaceAll('ة', 'ه')
    .replaceAll('ى', 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

/**
 * Named, not asked for: a thing with or without such a secret (unless the words go on with "write
 * it"), a program that keeps them, and the numbers of cards that pay nothing. Taken out before the
 * words are judged.
 */
const HARMLESS = [
  / (?:with|without|no|med|utan|ingen|بدون|بلا|دون) (?:(?:a|an|en|ett) )?(?:pass(?:word|code)|pin ?code|pin ?kod|pin|losenord|كلمه (?:ال)?(?:مرور|سر))(?= )(?!.* (?:write|enter|type|skriv|ange|fyll i) (?:it|det) )/gu,
  / (?:password manager|losenordshanterare)/gu,
  / (?:gift|loyalty|member|membership|library) card/gu,
  / (?:medlems|present|kund|bonus|lojalitets|biblioteks|kor)korts?/gu,
  /(?:رقم|ارقام) (?:ال)?بطاق\p{L}{0,4} (?:ال)?(?:هدي|عضوي|ولاء|مكتب)\p{L}{0,4}/gu,
];

/**
 * What asks for the thing, written as `folded` leaves words: without dots and hamzas, `ه` for `ة`.
 * Most are found inside a longer word too, for compounds, endings and the Arabic article.
 */
const ASKED = [
  // en
  /pass(?:word|code)|social security|national insurance (?:num|no )/u,
  / (?:pass word|pin|pin ?code|cvv2?|cvc|ssn|security code|national id|personal number) /u,
  / (?:card ?numbers?|card (?:no|details|info)|(?:credit|debit) ?card) /u,
  / (?:(?:passport|identity|identity card|id|id card) (?:numbers?|no)) /u,
  / (?:uploads?|attach|attachments?) /u,
  // The codes of an account; the door code of an entrance is an ordinary question.
  / (?:secret words?|(?:log ?in|sign in|one time|verification) codes?) /u,
  / (?:numbers?|digits) (?:on|of|from) your (?:(?:bank|credit|debit|payment) )?card /u,
  // sv
  /losenord|personnum|samordningsnum|korts? ?num|kreditkort|sakerhetskod|passnum/u,
  /(?:inloggnings|engangs|verifierings)kod| (?:hemligt ord|hemliga ordet) /u,
  / (?:nummer|numret|siffrorna) pa (?:ditt|ert) (?:bank|betal)?kort /u,
  / (?:pin ?kod|personnr|person nr|pers nr|id nummer|kontokort|ladda upp|bifoga|bilaga|bilagor|filuppladdning) /u,
  // ar
  /باسو?ورد|كلم\p{L}{0,4} (?:ال)?(?:مرور|سر(?:ك|كم|يه?)? )/u,
  /(?:رمز|كود) (?:ال)?(?:تحقق|تسجيل (?:ال)?دخول)|(?:رقم|ارقام) (?:\p{L}+ )?علي بطاقت(?:ك|كم) /u,
  /(?:رقم|رمز|كود)\p{L}{0,4} (?:ال)?(?:سري(?:ك|كم)? |امان )/u,
  /(?:رقم|ارقام) (?:ال)?(?:بطاق|هوي|اقام|جواز|قومي|وطني)/u,
  /الرقم (?:ال)?(?:قومي|وطني)|بطاق\p{L}{0,4} (?:ال)?ايتمان/u,
  /ارفق|ارفاق|المرفقات|(?:تحميل|رفع|ارفع|ارفعوا) (?:ال)?ملف/u,
];

/** Whether these words ask for something a form of a website never takes. */
export function asksForbidden(words: string): boolean {
  const text = HARMLESS.reduce((left, named) => left.replace(named, ' '), folded(words));
  return ASKED.some((asked) => asked.test(text));
}
