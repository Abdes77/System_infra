// The legal form of a business (Q39.104): what its name, Norway's register and a Swedish number say.
// The function gives the form and nothing else: a number it is given may be a personal one.
import forms from './data/legal-forms.json' with { type: 'json' };
import { foldText } from './internal/words.ts';
import type { LegalForm, LegalFormFacts } from './types.ts';

type Vote = Exclude<LegalForm, 'unknown'>;

/** The codes of Norway's register that say the form; any other code says nothing here. */
const NORWAY: Record<string, Vote> = {
  AS: 'legal_person',
  ASA: 'legal_person',
  SA: 'legal_person',
  STI: 'legal_person',
  BA: 'legal_person',
  ENK: 'sole_trader',
};

const OUTER_SIGNS = /^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu;
/** `s.a.r.l`, `d/b/a`: from three letters on, since `A.B. Berg` has the initials of a person. */
const SPELLED_OUT = /^\p{L}(?:[./]\p{L}){2,}$/u;
/** `T / A`: spaces around a stroke between two single letters. */
const WIDE_STROKE = /(?<![^\s(])(\p{L}) ?\/ ?(?=\p{L}(?![\p{L}\p{M}\p{N}]))/gu;

/**
 * The words of a name between spaces, commas and brackets. Not `wordsOf`, which would find the
 * ending `as` in `shop.as` and `Tre-As`.
 */
function nameWords(name: string): string[] {
  return foldText(name)
    .replace(WIDE_STROKE, '$1/')
    .split(/[\s,;()[\]"|]+/)
    .map((part) => part.replace(OUTER_SIGNS, ''))
    .filter((word) => word !== '')
    .map((word) => (SPELLED_OUT.test(word) ? word.replace(/[./]/g, '') : word));
}

/** Do the words hold a phrase of the `|`-separated list, at a place that `allowed` accepts? */
function holds(words: string[], list: string, allowed: (start: number, end: number) => boolean) {
  return list.split('|').some((joined) => {
    const phrase = joined.split(' ');
    return words.some(
      (_, start) =>
        allowed(start, start + phrase.length) &&
        phrase.every((word, i) => words[start + i] === word),
    );
  });
}

function nameVotes(name: string, country: keyof typeof forms): Vote[] {
  const lists = forms[country];
  const words = nameWords(name);
  // `T/A` parts a trade name from the name of whoever trades: neither is the whole name of a firm.
  // `AS under stiftelse`, `SARL en formation`: no legal person yet, those who found it answer.
  if (holds(words, lists.nobody, () => true)) return [];
  // An ending needs a name beside it.
  const atEnd = (start: number, end: number) => start > 0 && end === words.length;
  const atEdge = (start: number, end: number) =>
    atEnd(start, end) || (start === 0 && end < words.length);
  const votes: Vote[] = [];
  if (holds(words, lists.legalPerson, atEdge) || holds(words, lists.legalPersonAtEnd, atEnd)) {
    votes.push('legal_person');
    // Beside that ending the words for a sole trader contradict it in the middle too.
    if (holds(words, lists.soleTrader, () => true)) votes.push('sole_trader');
  }
  if (holds(words, lists.soleTrader, atEdge) || holds(words, lists.soleTraderAtEnd, atEnd)) {
    votes.push('sole_trader');
  }
  return votes;
}

/** Six and four digits, a dash of any kind or a space between them, after `foldText`. */
const TEN = '(\\d{6}) ?[-\u2010\u2012\u2013\u2212]? ?(\\d{4})';
const SWEDISH = new RegExp(`^(?:16|18|19|20)? ?${TEN}$`);
const SWEDISH_VAT = new RegExp(`^se ?${TEN} ?[-\u2010\u2012\u2013\u2212]? ?01$`);

/**
 * The first digit is the group: 2 the state, 5 AB, 7 and 8 associations and foundations, 9 HB and
 * KB. Not 6, simple partnerships of persons (they get such a number too), 1, estates, and 3,
 * branches from abroad; 0 and 4 are no group, and ten digits that begin with 0 are a telephone.
 */
const LEGAL_GROUP = /^[25789]/;

/** The Luhn check: every second digit from the first counts twice, by the sum of its digits. */
function checks(ten: string): boolean {
  let sum = 0;
  for (const [i, digit] of [...ten].entries()) {
    const value = Number(digit) * (i % 2 === 0 ? 2 : 1);
    sum += value > 9 ? value - 9 : value;
  }
  return sum % 10 === 0;
}

function swedishVotes(number: string): Vote[] {
  const text = foldText(number);
  const match = SWEDISH.exec(text) ?? SWEDISH_VAT.exec(text);
  if (!match) return [];
  const ten = `${match[1]}${match[2]}`;
  if (!checks(ten)) return [];
  // The third digit begins the month of a personal number, so it is 0 or 1 there.
  if (Number(ten[2]) < 2) return ['sole_trader'];
  return LEGAL_GROUP.test(ten) ? ['legal_person'] : [];
}

/** Votes for both forms, or none: `unknown`, which closes. */
export function legalFormOf(facts: LegalFormFacts): LegalForm {
  const { name, country, registerForm, numbers } = facts;
  if (!Object.hasOwn(forms, country)) return 'unknown';
  const votes = new Set(nameVotes(name, country as keyof typeof forms));
  if (country === 'NO' && registerForm !== null && Object.hasOwn(NORWAY, registerForm)) {
    votes.add(NORWAY[registerForm] as Vote);
  }
  if (country === 'SE') for (const vote of numbers.flatMap(swedishVotes)) votes.add(vote);
  const [first] = votes;
  return first && votes.size === 1 ? first : 'unknown';
}
