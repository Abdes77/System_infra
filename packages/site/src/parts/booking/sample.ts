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

const values = {
  slot: '2027-03-15T08:00Z',
  name: 'Alva Exempel',
  email: 'alva@home.example.test',
  phone: '+46 70 123 45 67',
  note: 'The gate is open.\nRing twice.',
};
const from = 'https://www.example.test/contact';

/** One of each state. */
export const bookingAnswerSamples: readonly BookingAnswer[] = [
  { state: 'confirm', ask: 'book', values, ticket, place, from },
  {
    state: 'errors',
    timeZone,
    values: { ...values, email: 'alva@' },
    errors: [
      { field: 'slot', code: 'required' },
      { field: 'name', code: 'required' },
      { field: 'email', code: 'bad_email' },
      { field: 'phone', code: 'bad_phone' },
      { field: 'note', code: 'too_long' },
    ],
    ticket,
    place,
  },
  {
    state: 'taken',
    timeZone,
    values,
    slots: [
      {
        id: '2027-03-15T09:00Z',
        startsAt: '2027-03-15T09:00:00.000Z',
        endsAt: '2027-03-15T09:30:00.000Z',
      },
      {
        id: '2027-03-15T10:00Z',
        startsAt: '2027-03-15T10:00:00.000Z',
        endsAt: '2027-03-15T10:30:00.000Z',
      },
    ],
    ticket,
    place,
  },
  { state: 'taken', slots: [] },
  { state: 'again', ticket, place },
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
