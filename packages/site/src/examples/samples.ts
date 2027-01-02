// Well-formed contents of every part, for the tests, the measurements and the showcase; the
// generator of hostile documents starts from them where a schema has a rule across its fields.
// Invented companies and people. Texts in `en` and `ar`; the test `test/parts/conformance.test.ts`
// says what else a sample must hold.
import { areaSamples } from '../parts/area/sample.ts';
import { bookingAnswerSamples, bookingSamples } from '../parts/booking/sample.ts';
import { contactSamples } from '../parts/contact/sample.ts';
import { ctaSamples } from '../parts/cta/sample.ts';
import { faqSamples } from '../parts/faq/sample.ts';
import { formAnswerSamples, formSamples } from '../parts/form/sample.ts';
import { gallerySamples } from '../parts/gallery/sample.ts';
import { heroSamples } from '../parts/hero/sample.ts';
import { hoursSamples } from '../parts/hours/sample.ts';
import { legalSamples } from '../parts/legal/sample.ts';
import { quotesSamples } from '../parts/quotes/sample.ts';
import { servicesSamples } from '../parts/services/sample.ts';
import { teamSamples } from '../parts/team/sample.ts';
import { textSamples } from '../parts/text/sample.ts';

/** Part key -> contents its schema accepts, at least one with every member filled: one line a part. */
export const SAMPLES: Readonly<Record<string, readonly unknown[]>> = {
  area: areaSamples,
  booking: bookingSamples,
  contact: contactSamples,
  cta: ctaSamples,
  faq: faqSamples,
  form: formSamples,
  gallery: gallerySamples,
  hero: heroSamples,
  hours: hoursSamples,
  legal: legalSamples,
  quotes: quotesSamples,
  services: servicesSamples,
  team: teamSamples,
  text: textSamples,
};

/**
 * Loader key -> values as the server gives them (`PartDef.data`), at least one with every member:
 * one entry a loader. The generator puts hostile texts in place of theirs.
 */
export const DATA_SAMPLES: Readonly<Record<string, readonly unknown[]>> = {
  // No loader gives an answer, so no part names one in `data`: the server puts it into the page that
  // answers.
  'booking.answer': bookingAnswerSamples,
  'booking.open': [{ open: true }, { open: false }],
  'form.answer': formAnswerSamples,
  'profile.current': [
    {
      hours: [
        [{ from: '08:00', to: '17:00' }],
        [{ from: '08:00', to: '17:00' }],
        [
          { from: '08:00', to: '12:00' },
          { from: '13:00', to: '18:00' },
        ],
        [{ from: '08:00', to: '17:00' }],
        [{ from: '08:00', to: '15:00' }],
        [],
        [],
      ],
      phone: '+46 31 390 06 45',
      email: 'new@workshop.example.com',
      address: 'Exempelgatan 14, 411 00 Göteborg',
    },
    { address: 'Exempelgatan 16, 411 00 Göteborg' },
  ],
};
