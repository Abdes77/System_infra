import type { FaqContent } from './index.tsx';

export const faqSamples: readonly FaqContent[] = [
  {
    title: { en: 'Questions we often hear', ar: 'أسئلة تتكرر علينا' },
    items: [
      {
        question: { en: 'How soon can you come?', ar: 'متى يمكنكم المجيء؟' },
        answer: {
          en: 'Usually within **two weeks**. In spring it can take longer, so [write to us](contact) early.',
          ar: 'خلال **أسبوعين** في العادة. وقد يطول الأمر في الربيع، لذا [اكتبوا إلينا](contact) مبكرًا.',
        },
      },
      {
        question: { en: 'What should I prepare?', ar: 'ماذا ينبغي أن أُحضّر؟' },
        answer: {
          en: 'Very little:\n\n- a clear way to the wall\n- the measurements you have\n- a picture or two',
          ar: 'القليل جدًا:\n\n- طريقًا خاليًا إلى الجدار\n- القياسات المتوفرة لديكم\n- صورة أو صورتين',
        },
      },
    ],
  },
  {
    title: { en: 'One question', ar: 'سؤال واحد' },
    items: [
      {
        question: { en: 'Do you work on Saturdays?', ar: 'هل تعملون أيام السبت؟' },
        answer: { en: 'No.', ar: 'لا.' },
      },
    ],
  },
];
