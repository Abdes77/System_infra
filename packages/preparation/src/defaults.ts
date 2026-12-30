// The two checklists a company finds at the start when no pack gives its own (design part 50, 10).
// Words of no trade, in English and Swedish.
import type { ChecklistDoc, ChecklistItem, LocalizedText } from './checklist.ts';

const t = (en: string, sv: string): LocalizedText => ({ en, sv });

/** A point that is fine or not: not fine needs a note, a fault a photo too. */
const check = (
  key: string,
  label: LocalizedText,
  more?: Partial<ChecklistItem>,
): ChecklistItem => ({
  key,
  kind: 'check',
  label,
  help: null,
  required: true,
  noteWhen: ['remark', 'fail'],
  photoWhen: ['fail'],
  ...more,
});

const arrival: ChecklistDoc = {
  format: 1,
  sections: [
    {
      key: 'outside',
      label: t('Outside', 'Utsida'),
      items: [
        {
          key: 'outside_photos',
          kind: 'photo',
          label: t('Photos from four sides', 'Foton från fyra sidor'),
          help: t(
            'One photo of the front, the back and each side.',
            'Ett foto framifrån, bakifrån och från vardera sidan.',
          ),
          required: true,
          photos: { least: 4, most: 20 },
        },
        check('outside_damage', t('No damage outside', 'Inga skador på utsidan')),
      ],
    },
    {
      key: 'inside',
      label: t('Inside', 'Insida'),
      items: [
        check('inside_condition', t('Condition inside', 'Skick på insidan')),
        check('inside_loose', t('Loose parts are there', 'Lösa delar finns med')),
      ],
    },
    {
      key: 'papers_keys',
      label: t('Papers and keys', 'Papper och nycklar'),
      items: [
        check('papers', t('Papers are there', 'Papper finns med')),
        {
          key: 'keys',
          kind: 'number',
          label: t('Number of keys', 'Antal nycklar'),
          help: null,
          required: true,
          number: { min: '0', max: '20', decimals: 0, measure: null },
        },
      ],
    },
    {
      key: 'reading',
      label: t('Reading', 'Avläsning'),
      items: [
        {
          key: 'usage_reading',
          kind: 'number',
          label: t('Meter reading', 'Mätarställning'),
          help: null,
          required: false,
          number: { min: '0', max: null, decimals: 1, measure: null },
          reading: 'usage',
        },
      ],
    },
  ],
};

const beforeHandover: ChecklistDoc = {
  format: 1,
  sections: [
    {
      key: 'condition',
      label: t('Condition', 'Skick'),
      items: [
        check('clean', t('Clean inside and outside', 'Ren in- och utvändigt')),
        check('faults_fixed', t('Known faults are put right', 'Kända fel är åtgärdade')),
        check('works', t('Everything works', 'Allt fungerar')),
        {
          key: 'handover_photos',
          kind: 'photo',
          label: t('Photos before handing over', 'Foton före överlämning'),
          help: null,
          required: false,
          photos: { least: 0, most: 20 },
        },
      ],
    },
    {
      key: 'papers_keys',
      label: t('Papers and keys', 'Papper och nycklar'),
      items: [
        check('papers', t('Papers are ready', 'Papper är klara')),
        check('keys', t('All keys are ready', 'Alla nycklar är klara')),
        {
          key: 'comments',
          kind: 'text',
          label: t('Anything else', 'Övrigt'),
          help: null,
          required: false,
        },
      ],
    },
  ],
};

export const NEUTRAL_CHECKLISTS: {
  key: 'neutral.arrival' | 'neutral.before_handover';
  name: LocalizedText;
  doc: ChecklistDoc;
}[] = [
  { key: 'neutral.arrival', name: t('Arrival check', 'Ankomstkontroll'), doc: arrival },
  {
    key: 'neutral.before_handover',
    name: t('Before handing over', 'Före överlämning'),
    doc: beforeHandover,
  },
];
