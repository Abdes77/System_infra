// A page with a form that asks one question of each kind, for the tests of the part and its script.
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import {
  FORM_ANSWER,
  type FormAnswer,
  type FormContent,
  type FormQuestion,
  renderPage,
  type SiteDoc,
} from '../../src/index.ts';
import { FULL_LEGAL } from '../parts/page-with.ts';
import { testBase } from '../render/read.ts';

const all = (en: string, sv: string, ar: string) => ({ en, sv, ar });

/** Text, long text, choice, yes or no, date; the first and the third must be answered. */
export const QUESTIONS: FormQuestion[] = [
  { kind: 'text', label: all('Street', 'Gata', 'الشارع'), required: true, options: null },
  { kind: 'longText', label: all('More', 'Mer', 'المزيد'), required: false, options: null },
  {
    kind: 'choice',
    label: all('About', 'Gäller', 'الموضوع'),
    required: true,
    options: [all('A roof', 'Ett tak', 'سقف'), all('A door', 'En dörr', 'باب')],
  },
  { kind: 'yesNo', label: all('Urgent?', 'Bråttom?', 'مستعجل؟'), required: false, options: null },
  {
    kind: 'date',
    label: all('Which day?', 'Vilken dag?', 'أي يوم؟'),
    required: false,
    options: null,
  },
];

export const CONTENT: FormContent = {
  title: all('Write to us', 'Skriv till oss', 'اكتبوا إلينا'),
  intro: null,
  message: true,
  questions: QUESTIONS,
  button: all('Send it', 'Skicka det', 'أرسلوها'),
  thanks: all('It is here.', 'Det är framme.', 'وصلت.'),
};

export function formPage(
  language: 'en' | 'sv' | 'ar',
  given: {
    answer?: FormAnswer;
    preview?: boolean;
    content?: FormContent;
    variant?: string;
  } = {},
): string {
  const [example] = EXAMPLE_SITES;
  if (example === undefined) throw new Error('no example');
  const title = all('A page', 'En sida', 'صفحة');
  const section = {
    id: 's1',
    part: 'form',
    variant: given.variant ?? 'simple',
    content: given.content ?? CONTENT,
    facts: [],
  };
  const doc: SiteDoc = {
    ...example.doc,
    languages: ['en', 'sv', 'ar'],
    legal: FULL_LEGAL,
    nav: [],
    footer: [],
    pages: [
      {
        key: 'home',
        path: '/',
        title,
        description: title,
        noindex: false,
        sections: [section],
      },
      {
        key: 'privacy',
        path: '/privacy',
        title,
        description: title,
        noindex: true,
        sections: [
          {
            id: 'l1',
            part: 'legal',
            variant: 'privacy',
            content: { title: null, extra: null },
            facts: [],
          },
        ],
      },
    ],
  };
  return renderPage({
    doc,
    pageKey: 'home',
    language,
    data: given.answer ? { s1: { [FORM_ANSWER]: given.answer } } : {},
    base: testBase({ preview: given.preview ?? false }),
  });
}
