import type { QuotesContent } from './index.tsx';

export const quotesSamples: readonly QuotesContent[] = [
  {
    title: { en: 'What our customers wrote', ar: 'ما كتبه زبائننا' },
    quotes: [
      {
        text: {
          en: 'They came when they said they would, and left the garden tidier than they found it.',
          ar: 'جاؤوا في الموعد الذي حددوه، وتركوا الحديقة أكثر ترتيبًا مما وجدوها.',
        },
        who: 'Maria Lindqvist',
        source: { en: 'E-mail to us, May 2026', ar: 'رسالة إلينا، مايو 2026' },
      },
      {
        text: {
          en: 'The apple tree had not borne fruit for years. This autumn it did.',
          ar: 'لم تثمر شجرة التفاح منذ سنوات، وهذا الخريف أثمرت.',
        },
        who: 'P. Andersson',
        source: { en: 'Guest book', ar: 'سجل الزوار' },
      },
    ],
  },
  {
    title: null,
    quotes: [
      {
        text: { en: 'The best bread in the street.', ar: 'أطيب خبز في الشارع.' },
        who: null,
        source: null,
      },
    ],
  },
];
