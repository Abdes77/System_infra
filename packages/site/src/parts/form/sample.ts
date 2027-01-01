import type { FormAnswer, FormContent } from './index.tsx';

export const formSamples: readonly FormContent[] = [
  {
    title: { en: 'Tell us what you need', ar: 'أخبرونا بما تحتاجون إليه' },
    intro: {
      en: 'Two or three sentences are enough. We ask about the rest when we talk.',
      ar: 'تكفي جملتان أو ثلاث، وسنسألكم عن الباقي حين نتحدث.',
    },
    message: true,
    button: { en: 'Send the enquiry', ar: 'إرسال الطلب' },
    thanks: {
      en: 'Thank you. Your enquiry has reached us.',
      ar: 'شكرًا لكم. وصل طلبكم إلينا.',
    },
  },
  {
    title: { en: 'Shall we call you?', ar: 'هل نتصل بكم؟' },
    intro: null,
    message: false,
    button: { en: 'Call me', ar: 'اتصلوا بي' },
    thanks: null,
  },
];

const values = {
  name: 'Maja Exempel',
  email: 'maja@home.example.com',
  phone: '',
  message: 'Good morning,\n\nthe gate no longer closes. Can you have a look at it?',
};
const place = {
  versionId: '01890a5d-ac96-774b-bcce-b302099a8057',
  pageKey: 'contact',
  sectionId: 'contact-form',
};
const ticket = 'ticket-of-an-example';
const from = 'https://site.example.com/contact?utm_source=letter';

/** One of each state. */
export const formAnswerSamples: readonly FormAnswer[] = [
  { state: 'confirm', values, errors: [], ticket, place, from },
  {
    state: 'errors',
    values: { ...values, name: '', email: 'maja@home' },
    errors: [
      { field: 'name', code: 'required' },
      { field: 'email', code: 'bad_email' },
    ],
    ticket,
    place,
    from,
  },
  { state: 'too_many' },
  { state: 'sent' },
];
