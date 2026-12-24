import type { HeroContent } from './index.tsx';

export const heroSamples: readonly HeroContent[] = [
  {
    title: {
      en: 'Bicycles repaired while you are at work',
      ar: 'نصلح دراجتك وأنت في عملك',
    },
    intro: {
      en: 'Leave your bicycle with us before nine and collect it after four. You get the price by text message before we begin.',
      ar: 'اترك دراجتك عندنا قبل التاسعة واستلمها بعد الرابعة. نرسل إليك السعر برسالة قصيرة قبل أن نبدأ.',
    },
    action: { label: { en: 'Book a repair', ar: 'احجز موعد إصلاح' }, to: 'book' },
    secondAction: { label: { en: 'See our prices', ar: 'اطّلع على الأسعار' }, to: 'prices' },
    picture: {
      image: 'bicycle-workshop',
      alt: {
        en: 'A mechanic adjusts the gears of a blue bicycle on a stand',
        ar: 'ميكانيكي يضبط تروس دراجة زرقاء على حامل',
      },
      width: 1800,
      height: 1200,
    },
  },
  {
    title: { en: 'Piano lessons in your own home', ar: 'دروس بيانو في منزلك' },
    intro: null,
    action: null,
    secondAction: null,
    picture: null,
  },
];
