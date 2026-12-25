// What a lawyer approves of one country and channel, and the hash of it. The functions that make the
// texts come in as an argument: `fixed.ts` gives its own, a test gives changed ones.
import type {
  CallerFacts,
  Duty,
  FinderChannel,
  FinderLanguage,
  FixedPart,
  FoundWhere,
  LetterDraft,
  StopFacts,
  StopPage,
} from '../types.ts';
import { canonicalJson } from './canonical.ts';
import { DUTIES } from './duties.ts';
import { fnv1a128Hex } from './hash.ts';
import { languagesOf } from './languages.ts';

export interface RuleRender {
  texts(language: FinderLanguage): {
    letter: Record<string, string>;
    stopPage: Record<string, string>;
    caller: Record<string, string>;
  };
  complaint(country: string, language: FinderLanguage): string | null;
  finishLetter(draft: LetterDraft, duties: Duty[], fixed: FixedPart): unknown;
  stopPage(facts: StopFacts | null, language: FinderLanguage, country: string): StopPage;
  callerText(language: FinderLanguage, facts: CallerFacts): string[];
}

const SENDER = { legalName: 'Sample Sender', postalAddress: 'Sample Street 1, 00000 Sampletown' };
const FOUND: FoundWhere[] = [
  { kind: 'page', url: 'https://sample.example/about', on: '2026-01-02' },
  { kind: 'open_data', name: 'Sample Register', on: '2026-01-02' },
];
const DATA: StopFacts['data'] = [
  { kind: 'name', value: 'Sample Business' },
  { kind: 'address', value: 'Sample Road 2' },
  { kind: 'phone', value: '+0 000 000' },
  { kind: 'email', value: 'info@sample.example' },
  { kind: 'website', value: 'https://sample.example' },
];

/** The second and third argument of the hash; `row` is the law row as it is. */
export function ruleParts(country: string, channel: FinderChannel, render: RuleRender) {
  const texts: Record<string, object> = {};
  const rendered: Record<string, object> = {};
  for (const language of languagesOf(country)) {
    const { letter, stopPage, caller } = render.texts(language);
    const call = channel === 'call';
    texts[language] = {
      letter,
      stopPage,
      ...(call ? { caller } : {}),
      complaint: render.complaint(country, language),
    };
    rendered[language] = {
      // Alone, and below a text: how the lines are joined to the letter is approved too.
      letter: [[], ['Sample text one.', 'Sample text two.']].map((paragraphs) =>
        render.finishLetter(
          { subject: '', paragraphs, usedFacts: [], usedQuote: null },
          [...DUTIES],
          {
            country,
            language,
            sender: SENDER,
            found: { url: 'https://sample.example/about', on: '2026-01-02' },
            stopUrl: 'https://sample.example/stop',
          },
        ),
      ),
      stopPage: [...FOUND.map((found) => ({ sender: SENDER, data: DATA, found })), null].map(
        (facts) => render.stopPage(facts, language, country),
      ),
      ...(call
        ? { caller: FOUND.map((found) => render.callerText(language, { sender: SENDER, found })) }
        : {}),
    };
  }
  return { texts, rendered };
}

export function hashOfRule(row: unknown, texts: unknown, rendered: unknown): string {
  return fnv1a128Hex(canonicalJson({ row, texts, rendered }));
}
