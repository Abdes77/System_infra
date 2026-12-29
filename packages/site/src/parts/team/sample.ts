import type { TeamContent } from './index.tsx';

export const teamSamples: readonly TeamContent[] = [
  {
    title: { en: 'Who will come to you', ar: 'من سيأتي إليكم' },
    intro: {
      en: 'Two of us do the work, and you can reach either of us directly.',
      ar: 'يقوم بالعمل اثنان منا، ويمكنكم التواصل مع أي منهما مباشرة.',
    },
    members: [
      {
        name: 'Elin Sandberg',
        role: { en: 'Gardener', ar: 'بستانية' },
        text: {
          en: 'Looks after fruit trees and old roses.',
          ar: 'تعتني بالأشجار المثمرة والورود القديمة.',
        },
        picture: {
          image: 'garden-elin',
          alt: { en: 'Elin Sandberg with pruning shears', ar: 'إيلين ساندبري ومعها مقص التقليم' },
          width: 1200,
          height: 1200,
        },
        phone: '+46 31 390 06 21',
        email: 'elin@garden.example.com',
      },
      {
        name: 'Yusuf Demir',
        role: { en: 'Stonework', ar: 'أعمال الحجر' },
        text: null,
        picture: null,
        phone: null,
        email: 'yusuf@garden.example.com',
      },
    ],
  },
  {
    title: { en: 'Our baker', ar: 'خبازنا' },
    intro: null,
    members: [{ name: 'Nour', role: null, text: null, picture: null, phone: null, email: null }],
  },
];
