import type { BookingAnswer } from './answer.ts';
import type { BookingContent } from './index.tsx';

export const bookingSamples: readonly BookingContent[] = [
  {
    title: { en: 'Book a first meeting', ar: 'احجزوا لقاءً أول' },
    intro: {
      en: 'Half an hour, free of charge. You choose the time.',
      ar: 'نصف ساعة دون مقابل، وأنتم تختارون الوقت.',
    },
    meeting: { en: 'First meeting, 30 minutes', ar: 'لقاء أول، 30 دقيقة' },
    button: { en: 'Show free times', ar: 'عرض الأوقات المتاحة' },
  },
  {
    title: { en: 'Shall we come and look?', ar: 'هل نأتي للمعاينة؟' },
    intro: null,
    meeting: { en: 'A visit to your home', ar: 'زيارة إلى منزلكم' },
    button: { en: 'Find a time', ar: 'اختيار وقت' },
  },
];

const timeZone = 'Europe/Stockholm';
const ticket = 'ticket-of-an-example';
const bookingId = '01890a5d-ac96-774b-bcce-b302099a8058';
const place = {
  versionId: '01890a5d-ac96-774b-bcce-b302099a8057',
  pageKey: 'contact',
  sectionId: 'contact-booking',
};

/** One of each state. */
export const bookingAnswerSamples: readonly BookingAnswer[] = [
  { state: 'confirm', ask: 'times', ticket, place },
  { state: 'confirm', ask: 'cancel', bookingId, ticket, place },
  {
    state: 'times',
    timeZone,
    slots: [
      {
        id: '2027-03-15T08:00:00.000Z',
        startsAt: '2027-03-15T08:00:00.000Z',
        endsAt: '2027-03-15T08:30:00.000Z',
      },
      {
        id: '2027-03-16T12:30:00.000Z',
        startsAt: '2027-03-16T12:30:00.000Z',
        endsAt: '2027-03-16T13:00:00.000Z',
      },
    ],
  },
  {
    state: 'booked',
    timeZone,
    booking: {
      bookingId,
      startsAt: '2027-03-15T08:00:00.000Z',
      endsAt: '2027-03-15T08:30:00.000Z',
    },
    ticket,
    place,
  },
  { state: 'booked', booking: { bookingId, startsAt: null, endsAt: null } },
  { state: 'none' },
  { state: 'closed' },
  { state: 'call_us' },
  { state: 'cancelled' },
  { state: 'nothing' },
];
