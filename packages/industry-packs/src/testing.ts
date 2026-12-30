// @erp/industry-packs/testing: one invented good pack and the modules it fits, for the tests of this
// package and of the tracks that read packs. Test code only; nothing else in `src` imports this file.
import list from '../fixtures/attempts.json' with { type: 'json' };
import { attemptsFrom, demo } from './attempts.ts';
import type { IndustryPack, ModuleRef } from './types.ts';

export { checkPackWith } from './check/index.ts';
export { schemaRules } from './sections/schema-rules.ts';
export { demo };

/** The attempts of `fixtures/attempts.json`, each with the whole answer it has to get. */
export const attempts = () => attemptsFrom(list, samplePack);

/**
 * A good pack of an invented industry that lends machines, in English and Swedish; a new value on
 * every call, which a test may change. It uses every member of the format at least once:
 *
 * - classes `sam_transporter` (distance) and `sam_lift` (hours, storable);
 * - fields on `unit`: `sam_power` (both classes), `sam_supply` (a choice, `sam_lift` only) and
 *   `sam_remark` (no class); `sam_place` on `work_order`;
 * - identifiers `sam_frame` (with a check digit) and `sam_inventory` (without).
 */
export function samplePack(): IndustryPack {
  return {
    format: 1,
    key: 'sample',
    prefix: 'sam',
    name: { en: 'Machine lending', sv: 'Maskinutlåning' },
    description: {
      en: 'For those who lend machines by the day and look after them in between.',
      sv: 'För den som lånar ut maskiner per dag och sköter om dem däremellan.',
    },
    words: {
      unit: {
        en: {
          one: 'machine',
          many: 'machines',
          a: 'a machine',
          the: 'the machine',
          theMany: 'the machines',
        },
        sv: {
          one: 'maskin',
          many: 'maskiner',
          a: 'en maskin',
          the: 'maskinen',
          theMany: 'maskinerna',
        },
      },
    },
    ai: {
      about: {
        en: 'They lend machines to builders and households, check each one when it comes back and sell the older ones.',
        sv: 'De lånar ut maskiner till byggare och hushåll, kontrollerar varje maskin när den kommer tillbaka och säljer de äldre.',
      },
      avoid: { en: ['gadget', 'bargain'], sv: ['pryl', 'fynd'] },
    },
    playbook: 'machine-lending',
    modules: ['unit', 'work'],
    roleSets: [
      {
        key: 'yard',
        name: { en: 'Yard', sv: 'Gård' },
        roles: ['unit.unit_stock', 'work.work_crew'],
      },
    ],
    unit: {
      identifiers: [
        {
          key: 'sam_frame',
          name: { en: 'Frame number', sv: 'Ramnummer' },
          pattern: '^[A-HJ-NPR-Z0-9]{17}$',
          check: 'iso3779',
          scan: true,
          retired: false,
        },
        {
          key: 'sam_inventory',
          name: { en: 'Inventory number', sv: 'Inventarienummer' },
          pattern: '^[A-Z]{2}[0-9]{4,6}$',
          scan: false,
        },
      ],
      classes: [
        {
          key: 'sam_transporter',
          name: { en: 'Transporter', sv: 'Transportör' },
          namePlural: { en: 'Transporters', sv: 'Transportörer' },
          icon: 'machine',
          measure: 'distance',
          measureUnit: 'km',
          identifiers: ['sam_frame', 'sam_inventory'],
          main: 'sam_frame',
          fields: ['sam_power'],
          required: [],
          publicFields: ['maker', 'model', 'sam_power'],
          storable: false,
          retired: false,
        },
        {
          key: 'sam_lift',
          name: { en: 'Lift', sv: 'Lift' },
          namePlural: { en: 'Lifts', sv: 'Liftar' },
          icon: 'tool',
          measure: 'hours',
          measureUnit: 'h',
          identifiers: ['sam_inventory'],
          main: 'sam_inventory',
          fields: ['sam_power', 'sam_supply'],
          required: ['sam_supply'],
          publicFields: ['title', 'pictures', 'usage_amount', 'sam_supply'],
          storable: true,
        },
      ],
      states: {
        words: { in_preparation: { en: 'Being checked', sv: 'Kontrolleras' } },
        hidden: ['reserved'],
        forbidden: [['received', 'for_sale']],
      },
      equipment: [
        {
          key: 'sam_harness',
          name: { en: 'Safety harness', sv: 'Säkerhetssele' },
          group: 'safety',
          important: true,
          retired: false,
        },
        {
          key: 'sam_case',
          name: { en: 'Carrying case', sv: 'Bärväska' },
          group: 'transport',
          important: false,
        },
      ],
    },
    fields: [
      {
        id: '01a2aa76-84c7-704b-97f4-c5230520f94d',
        on: 'unit',
        key: 'sam_power',
        type: 'number',
        name: { en: 'Power', sv: 'Effekt' },
        order: 210,
        group: 'technical',
        unitOf: { en: 'kW', sv: 'kW' },
        indexed: true,
        retired: false,
      },
      {
        id: '01a2aa76-850d-7193-8eaa-9f37a263203b',
        on: 'unit',
        key: 'sam_supply',
        type: 'choice',
        name: { en: 'Power supply', sv: 'Strömförsörjning' },
        order: 220,
        group: 'technical',
        options: [
          { id: 'battery', label: { en: 'Battery', sv: 'Batteri' } },
          { id: 'mains', label: { en: 'Mains', sv: 'Elnät' } },
          { id: 'hand', label: { en: 'By hand', sv: 'För hand' }, retired: true },
        ],
        unitOf: null,
      },
      {
        id: '01a2aa76-8554-70fd-afcd-986265cd90bc',
        on: 'unit',
        key: 'sam_remark',
        type: 'longText',
        name: { en: 'Remark', sv: 'Anmärkning' },
        order: 230,
        group: null,
        unitOf: null,
      },
      {
        id: '01a2aa76-8594-721b-af39-adab218207e1',
        on: 'work_order',
        key: 'sam_place',
        type: 'text',
        name: { en: 'Place of work', sv: 'Arbetsplats' },
        order: 210,
        group: null,
        unitOf: null,
      },
    ],
    sections: { suppliers: { register: [] } },
  };
}

/** The modules `samplePack` names, with its types and the roles of its role set; new on each call. */
export function sampleModules(): ModuleRef[] {
  return [
    {
      key: 'unit',
      types: { '01a2aa76-85cf-744b-bbe9-1b9f6b0b63c8': 'unit' },
      extensible: { unit: { class: 'class' } },
      roles: ['unit_stock'],
    },
    {
      key: 'work',
      types: { '01a2aa76-8619-725a-b803-b110f24e9111': 'work_order' },
      extensible: { work_order: { class: null } },
      roles: ['work_crew'],
    },
  ];
}
