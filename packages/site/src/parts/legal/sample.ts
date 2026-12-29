import type { LegalContent } from './index.tsx';

export const legalSamples: readonly LegalContent[] = [
  {
    title: { en: 'About the company and your data', ar: 'عن الشركة وبياناتكم' },
    extra: {
      en: '## When you order\n\nWe keep the invoice for as long as the bookkeeping law says, with your name and address on it.\n\nThe workshop is insured with **Exempel Försäkring**.',
      ar: '## عندما تطلبون منا عملًا\n\nنحتفظ بالفاتورة، وعليها اسمكم وعنوانكم، طوال المدة التي ينص عليها قانون المحاسبة.\n\nالورشة مؤمَّنة لدى **Exempel Försäkring**.',
    },
  },
  { title: null, extra: null },
];
