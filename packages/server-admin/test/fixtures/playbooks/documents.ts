// The playbooks the scripted generations of `playbooks.test.ts` write (TKNW2S05). Roofing and pest
// control are the ones of `@erp/knowledge`'s own tests, ported there from the owner's repository
// (packages/knowledge/src/testing/playbook-fixtures.ts, THIRD_PARTY.md) with price norms in minor
// units of USD; house painting in Norway is written here, for a trade outside the United States with
// another currency. All by hand: the pages (reserved `.example` names) and figures are not research.
import type { PlaybookDocument } from '@erp/knowledge/playbooks';
import {
  PEST_CONTROL_PLAYBOOK,
  ROOFING_PLAYBOOK,
} from '../../../../knowledge/test/playbooks/fixtures.ts';
import type { PlaybookBrief } from '../../../src/playbooks/generate.ts';

export { PEST_CONTROL_PLAYBOOK, ROOFING_PLAYBOOK };

export const PAINTING_PLAYBOOK: PlaybookDocument = {
  commonJobs: [
    {
      name: 'Exterior repaint of a wooden house',
      scope:
        'Washing, scraping loose paint, priming bare wood and painting the cladding. Size depends on the wall area, the height, the condition of the old paint and the scaffolding.',
    },
    {
      name: 'Interior painting of rooms',
      scope:
        'Filling, sanding and painting walls, ceilings and woodwork. Size depends on the number of rooms, the state of the surfaces and how much furniture has to be covered.',
    },
    {
      name: 'Wallpapering and wallpaper removal',
      scope:
        'Taking down old wallpaper, evening out the wall and hanging new paper. Several old layers make the job larger.',
    },
    {
      name: 'Window and door refinishing',
      scope:
        'Sanding, puttying and painting frames, sashes and doors. Size depends on the number of openings and whether the wood is damaged.',
    },
  ],
  customerLanguage: [
    {
      phrase: 'the paint is peeling on the sunny side',
      meaning:
        'Worn exterior paint on the wall with the most sun. Ask when the house was last painted and whether bare wood shows.',
    },
    {
      phrase: 'there are black spots on the wall outside',
      meaning: 'Usually surface mould on the paint. Ask which side of the house it is on.',
    },
    {
      phrase: 'we take over the flat next month',
      meaning:
        'Interior painting with a fixed date before moving in. Ask for the date of the keys.',
    },
    {
      phrase: 'it just needs a fresh coat',
      meaning:
        'The customer expects a small job; the preparation decides. Ask for photos of the surfaces.',
    },
  ],
  urgencySignals: [
    {
      signal: 'Old paint that may contain lead is being sanded with children in the home',
      level: 'emergency',
    },
    { signal: 'Bare wood is open to the weather and autumn rain is close', level: 'urgent' },
    { signal: 'The home is handed over within two weeks', level: 'urgent' },
    { signal: 'Planning an exterior repaint for next summer', level: 'routine' },
  ],
  qualificationQuestions: [
    {
      question: 'Is it inside or outside?',
      why: 'Decides the season, the crew and the equipment.',
    },
    { question: 'What is the address of the property?', why: 'Service area and travel.' },
    {
      question: 'Roughly how large is the area to be painted?',
      why: 'The size decides whether a visit is needed before a quote.',
    },
    {
      question: 'When was it last painted, and is the paint loose anywhere?',
      why: 'Preparation is the largest part of the work.',
    },
    { question: 'Is there a date it has to be finished by?', why: 'Decides if the job fits.' },
  ],
  objections: [
    {
      objection: 'I can paint it myself.',
      response:
        'Many people do, and for one room it often goes well. For a whole house the preparation and the scaffolding are most of the work; the team can also take only that part.',
    },
    {
      objection: 'Another painter was cheaper.',
      response:
        'Compare what is included: washing, scraping, primer and the number of coats. A written scope makes the offers comparable.',
    },
    {
      objection: 'Can you promise it is done before the summer holiday?',
      response:
        'Outdoor work depends on dry weather, so nobody should promise a day. The team can say when the job could start and what would delay it.',
    },
  ],
  seasonalPatterns: [
    'Exterior painting runs from May to September, when the wood is dry and the nights are mild; the calendar fills up during spring.',
    'Interior work fills the winter months, with a rush before Christmas.',
  ],
  priceNorms: [
    {
      job: 'Exterior repaint of a detached wooden house',
      lowMinor: 6_000_000,
      highMinor: 16_000_000,
      currency: 'NOK',
      unit: 'per house',
      region: 'Norway',
      notes: 'Scaffolding and the state of the old paint move the price most. 2026 figures.',
    },
    {
      job: 'Interior painting of walls and ceiling',
      lowMinor: 20_000,
      highMinor: 45_000,
      currency: 'NOK',
      unit: 'per square metre',
      region: 'Oslo',
      notes: null,
    },
  ],
  permitsAndRegulations: [
    'Changing the colour of a listed house, or of one in a protected area, can need consent from the municipality.',
    'Paint and solvent residue is hazardous waste and goes to an approved collection point.',
  ],
  vocabulary: [
    { term: 'Primer', definition: 'The first coat, which makes the paint hold on bare wood.' },
    { term: 'Cladding', definition: 'The boards that cover the outside of the house.' },
    { term: 'Top coat', definition: 'The last coat, which gives the colour and the protection.' },
    { term: 'Filler', definition: 'A paste that evens out holes and cracks before painting.' },
    { term: 'Coverage', definition: 'How large an area one litre of paint covers.' },
  ],
  sources: [
    {
      title: 'Painting a wooden house: preparation and seasons',
      url: 'https://painters-association.example/no/exterior-wood',
    },
    {
      title: 'What painting costs in Norway',
      url: 'https://price-guide.example/no/painting?year=2026',
    },
    {
      title: 'Hazardous waste from households',
      url: 'https://environment-agency.example/no/hazardous-waste',
    },
  ],
};

export interface PlaybookFixture {
  brief: PlaybookBrief;
  document: PlaybookDocument;
}

const TODAY = '2026-11-12';

/** The segments KK5 counts. */
export const PLAYBOOK_FIXTURES: readonly PlaybookFixture[] = [
  {
    brief: {
      segment: { slug: 'roofing', name: 'Roofing', description: null },
      regions: ['Colorado, United States'],
      today: TODAY,
    },
    document: ROOFING_PLAYBOOK,
  },
  {
    brief: {
      segment: { slug: 'pest-control', name: 'Pest control', description: 'Homes and flats' },
      regions: [],
      today: TODAY,
    },
    document: PEST_CONTROL_PLAYBOOK,
  },
  {
    brief: {
      segment: { slug: 'house-painting', name: 'House painting', description: null },
      regions: ['Norway', 'Oslo'],
      today: TODAY,
    },
    document: PAINTING_PLAYBOOK,
  },
];
