import type { AreaContent } from './index.tsx';

export const areaSamples: readonly AreaContent[] = [
  {
    title: { en: 'Where we work', ar: 'أين نعمل' },
    intro: {
      en: 'We drive up to half an hour from the workshop. Further away, ask us first.',
      ar: 'نصل إلى مسافة نصف ساعة بالسيارة من الورشة. أما أبعد من ذلك فاسألونا أولًا.',
    },
    places: ['Göteborg', 'Mölndal', 'Partille', 'Kungälv', 'Lerum'],
    map: 'https://maps.example.com/?q=Goteborg',
  },
  {
    title: { en: 'We deliver to', ar: 'نوصّل إلى' },
    intro: null,
    places: ['Centrum'],
    map: null,
  },
];
