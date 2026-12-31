import type { ContactContent } from './index.tsx';

export const contactSamples: readonly ContactContent[] = [
  {
    title: { en: 'Come in or call', ar: 'زورونا أو اتصلوا بنا' },
    intro: {
      en: 'We pick up the telephone ourselves between eight and five, and answer e-mails the same day.',
      ar: 'نرد على الهاتف بأنفسنا من الثامنة إلى الخامسة، ونجيب عن الرسائل في اليوم نفسه.',
    },
    address: 'Exempelgatan 14\n411 00 Göteborg',
    phone: '+46 31 390 06 14',
    email: 'hello@workshop.example.com',
    map: 'https://maps.example.com/?q=Exempelgatan+14',
  },
  {
    title: { en: 'Write to us', ar: 'اكتبوا إلينا' },
    intro: null,
    address: null,
    phone: null,
    email: 'post@studio.example.com',
    map: null,
  },
];
