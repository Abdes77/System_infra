// Registers the tests of `answer.ts`. `answer.test.ts` (happy-dom) and `answer.node.test.ts` (node)
// both call it. The examples were written before the lists.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { answerMeans, newTextOf } from '../src/answer.ts';
import { LANGUAGES } from '../src/internal/languages.ts';
import type { AnswerMeaning, FinderLanguage } from '../src/types.ts';

type Example = [FinderLanguage, string, AnswerMeaning];
const EXAMPLES = readFileSync(join(import.meta.dirname, 'answer-examples.jsonl'), 'utf8')
  .split('\n')
  .filter((line) => line !== '')
  .map((line) => JSON.parse(line) as Example);

interface Forms {
  /** The answer as typed, and our own letter with its stop sentence. */
  answer: string;
  stop: string;
  gmail: string;
  apple: string;
  phone: string;
  /** From, and the further header lines of Outlook. */
  head: [string, string, string, string];
  original: string;
}

const FORMS: Record<FinderLanguage, Forms> = {
  sv: {
    answer: 'Nej tack.',
    stop: 'Vill ni inte ha fler brev? Ta bort oss genom att svara stopp.',
    gmail: 'Den tis 3 nov. 2026 kl 10:02 skrev Exempel AB <\nhej@exempel.se>:',
    apple: '3 nov. 2026 kl. 10:02 skrev Exempel AB <hej@exempel.se>:',
    phone: 'Den 3 nov. 2026 10:02 skrev hej@exempel.se:',
    head: ['Från: Exempel AB', 'Skickat: den 3 november 2026', 'Till: Anna', 'Ämne: Städning'],
    original: '-----Ursprungligt meddelande-----',
  },
  fi: {
    answer: 'Ei kiitos.',
    stop: 'Jos ette halua viestejä, vastatkaa stop, niin poistamme teidät.',
    gmail: 'ti 3. marrask. 2026 klo 10.02 Esimerkki Oy (hei@esimerkki.fi)\nkirjoitti:',
    apple: 'Esimerkki Oy <hei@esimerkki.fi> kirjoitti 3.11.2026 kello 10.02:',
    phone: 'hei@esimerkki.fi kirjoitti:',
    head: [
      'Lähettäjä: Esimerkki Oy',
      'Lähetetty: 3. marraskuuta 2026',
      'Vastaanottaja: Anna',
      'Aihe: Siivous',
    ],
    original: '-----Alkuperäinen viesti-----',
  },
  nb: {
    answer: 'Nei takk.',
    stop: 'Vil dere ikke ha flere brev? Svar stopp, så fjerner vi dere fra listen.',
    gmail: 'tir. 3. nov. 2026 kl. 10:02 skrev Eksempel AS <\nhei@eksempel.no>:',
    apple: '3. nov. 2026 kl. 10:02 skrev Eksempel AS <hei@eksempel.no>:',
    phone: 'Den 3. nov. 2026 10:02 skrev hei@eksempel.no:',
    head: ['Fra: Eksempel AS', 'Sendt: 3. november 2026', 'Til: Anna', 'Emne: Renhold'],
    original: '-----Opprinnelig melding-----',
  },
  fr: {
    answer: 'Non merci.',
    stop: 'Pour ne plus rien recevoir, répondez stop : ne nous contactez plus.',
    gmail: 'Le mar. 3 nov. 2026 à 10:02, Exemple SARL <\nsalut@exemple.fr> a écrit :',
    apple: 'Le 3 nov. 2026 à 10:02, Exemple SARL <salut@exemple.fr> a écrit :',
    phone: 'Le 3 nov. 2026 10:02, salut@exemple.fr a écrit :',
    head: ['De : Exemple SARL', 'Envoyé : 3 novembre 2026', 'À : Anna', 'Objet : Ménage'],
    original: "-----Message d'origine-----",
  },
  en: {
    answer: 'No thanks.',
    stop: 'If you would rather not hear from us, reply stop and we will remove you.',
    gmail: 'On Tue, Nov 3, 2026 at 10:02 AM Example Ltd <\nhello@example.com> wrote:',
    apple: 'On 3 Nov 2026, at 10:02, Example Ltd <hello@example.com> wrote:',
    phone: 'On 3 Nov 2026 10:02, hello@example.com wrote:',
    head: ['From: Example Ltd', 'Sent: 3 November 2026', 'To: Anna', 'Subject: Cleaning'],
    original: '-----Original Message-----',
  },
};

/** Whole messages and the new text of each. */
function messages(f: Forms): [string, string, string][] {
  const a = f.answer;
  const letter = ['Hi,', '', f.stop];
  const quoted = letter.map((line) => `> ${line}`).join('\n');
  const tight = letter.map((line) => `>>${line}`).join('\n');
  const header = f.head.join('\n');
  const bold = f.head.map((line) => line.replace(/^(\S+\s?:)/, '*$1*')).join('\n\n');
  const plain = letter.join('\n');
  return [
    ['Gmail, above', `${a}\n\n${f.gmail}\n\n${quoted}\n`, a],
    ['Gmail, below', `${f.gmail}\n${quoted}\n\n${a}`, a],
    ['Gmail, between', `${f.gmail}\n> Hi,\n${a}\n${tight}\nAnna`, `${a}\nAnna`],
    [
      'Outlook, header',
      `${a}\n\n________________________________\n${header}\n\n${plain}`,
      `${a}\n\n________________________________`,
    ],
    ['Outlook, original', `${a}\n${f.original}\n${bold}\n\n${plain}`, a],
    ['Apple Mail, above', `${a}\n\n> ${f.apple}\n> \n${quoted}`, a],
    ['Apple Mail, below', `${f.apple}\n\n${quoted}\n\n${a}`, a],
    ['telephone', `${a}\n\n${f.phone}\n\n${plain}`, a],
  ];
}

export function registerAnswerTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('answerMeans', () => {
    it.each(LANGUAGES)('has 100 examples in %s, at least 30 of each meaning', (language) => {
      const own = EXAMPLES.filter((example) => example[0] === language);
      expect(own).toHaveLength(100);
      for (const meaning of ['stop', 'refusal', 'other']) {
        expect(own.filter((example) => example[2] === meaning).length).toBeGreaterThanOrEqual(30);
      }
    });

    it.each(LANGUAGES)('reads every example in %s right', (language) => {
      const wrong = EXAMPLES.filter(
        ([of, text, meaning]) => of === language && answerMeans(newTextOf(text), of) !== meaning,
      );
      expect(wrong).toEqual([]);
    });

    it('reads all five lists whatever the language', () => {
      for (const language of [...LANGUAGES, null]) {
        expect(answerMeans('Please remove us', language)).toBe('stop');
        expect(answerMeans('Vi är inte intresserade', language)).toBe('refusal');
      }
    });

    it('counts a single no only alone or before a stop sign or comma', () => {
      for (const text of ['no', 'Nej!', 'Ei, ...', 'NEI.', 'Non, désolé']) {
        expect(answerMeans(text, null)).toBe('refusal');
      }
      for (const text of ['No idea yet', 'Non seulement', 'Nej men gärna', 'Ja. Nej.', 'No?']) {
        expect(answerMeans(text, null)).toBe('other');
      }
    });

    it('lets a stop win over a refusal, and takes the longest phrase at each place', () => {
      expect(answerMeans('No thanks. Remove us.', 'en')).toBe('stop');
      expect(answerMeans("Don't stop", 'en')).toBe('other');
      expect(answerMeans('Don’t stop, but stop emailing Bob', 'en')).toBe('stop');
      expect(answerMeans('unstoppable nonstop', 'en')).toBe('other');
      expect(answerMeans('', null)).toBe('other');
    });
  });

  describe('newTextOf', () => {
    const all = LANGUAGES.flatMap((language) =>
      messages(FORMS[language]).map(
        ([form, message, expected]) => [language, form, message, expected] as const,
      ),
    );

    it('has 40 whole messages', () => expect(all).toHaveLength(40));

    it.each(all)('%s, %s', (language, _form, message, expected) => {
      expect(answerMeans(FORMS[language].stop, language)).toBe('stop');
      for (const sent of [message, message.replaceAll('\n', '\r\n')]) {
        expect(newTextOf(sent)).toBe(expected);
      }
      expect(answerMeans(newTextOf(message), language)).toBe('refusal');
      const yes = message.replace(FORMS[language].answer, 'OK!');
      expect(answerMeans(newTextOf(yes), language)).toBe('other');
    });

    it.each([
      [
        'a forwarded letter',
        'See below\n---------- Forwarded message ---------\nFrom: a@b.se\nSubject: x\n\nstop',
        'See below',
      ],
      [
        'a forward with marks',
        'Begin forwarded message:\n\n> From: a@b.se\n> stop\n\nNo thanks',
        'No thanks',
      ],
      ['marks without an introduction', '  >stop\n> > stop\nNo\n>stop', 'No'],
      [
        'an introduction after a line of its own',
        'On 3/11/2026 we said no.\nOn 3 Nov 2026 a@b.se wrote:\n> stop',
        'On 3/11/2026 we said no.',
      ],
    ])('cuts %s', (_name, message, expected) => {
      expect(newTextOf(message)).toBe(expected);
    });

    it.each([
      'My boss wrote:\nNo thanks',
      'From: Monday we are closed.\nNo thanks',
      'Den 3 skrev jag nej',
      'On second thought:\nno',
    ])('keeps %j', (message) => {
      expect(newTextOf(message)).toBe(message);
    });

    it('gives an empty text for only a quote, which is other', () => {
      expect(newTextOf('> stop\n')).toBe('');
      expect(answerMeans(newTextOf(''), 'sv')).toBe('other');
    });

    it.each([
      ['200,000 characters', 'no problem '.repeat(20_000)],
      ['one long word', 'a'.repeat(200_000)],
      ['long blank and attribution-like lines', `On 2026 ${' '.repeat(200_000)}wrote`],
      ['many short lines', 'On 10:00 <\n'.repeat(20_000)],
      ['50,000 > signs', '>'.repeat(50_000)],
      ['50,000 quoted lines', '>\n'.repeat(50_000)],
    ])('takes under a second for %s', (_name, message) => {
      const start = performance.now();
      answerMeans(newTextOf(message), 'en');
      expect(performance.now() - start).toBeLessThan(1000);
    });
  });
}
