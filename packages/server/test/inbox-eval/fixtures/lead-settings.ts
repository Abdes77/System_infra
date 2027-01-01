// The qualification settings of the six evaluation businesses (TEVL2S07a, Q37.116): what each
// takes and does not take, as its facts say, the area of `./businesses.ts` and the budget floor
// where a customer of the set meets one. No `vitest` import: tsx loads this file too.
import { EvalConfigError, type Suite } from '@erp/ai-evals';
import {
  type InboxLeadSettings,
  type LeadRequirement,
  parseLeadSettings,
} from '../../../src/inbox/leads/settings.ts';
import { INBOX_BUSINESSES } from './businesses.ts';

interface Qualification {
  readonly offered: readonly string[];
  readonly notOffered: readonly string[];
  /** Required beside the four of every business. */
  readonly alsoRequired?: readonly LeadRequirement[];
  /** The smallest budget taken, in US cents. */
  readonly floorMinor?: number;
}

/** Without a way to reach the customer a lead would qualify on the job alone. */
const REQUIRED: readonly LeadRequirement[] = ['address', 'service', 'urgency', 'phone_or_email'];

// A label is matched by its telling words (`mentions`): "AC" is too short to be one, so an air
// conditioner is written out.
const QUALIFICATION: Readonly<Record<string, Qualification>> = {
  roofing: {
    offered: [
      'Roof leak repair',
      'Shingle repair',
      'Flashing repair',
      'Roof replacement',
      'Storm damage inspection',
      'Hail damage inspection',
      'Gutter replacement',
    ],
    notOffered: ['Flat commercial roofs', 'Solar panel installation', 'Chimney masonry'],
  },
  hvac: {
    offered: [
      'Furnace repair',
      'Air conditioner repair',
      'Furnace replacement',
      'Air conditioner replacement',
      'Heat pump replacement',
      'Ductless mini-split installation',
      'Seasonal tune-ups',
    ],
    notOffered: ['Duct cleaning', 'Boilers', 'Radiant floor heat', 'Commercial rooftop units'],
    // Its diagnostic visit, $89.
    floorMinor: 8_900,
  },
  plumbing: {
    offered: [
      'Leak repair',
      'Drain clearing',
      'Water heater repair',
      'Water heater replacement',
      'Tankless water heater',
      'Toilet installation',
      'Faucet installation',
      'Sump pumps',
      'Repiping',
    ],
    notOffered: ['Septic tank pumping', 'Well pumps', 'Lawn irrigation systems'],
  },
  electrical: {
    offered: [
      'Troubleshooting',
      'Electrical repair',
      'Panel upgrades',
      'EV charger installation',
      'Lighting',
      'Ceiling fans',
      'Surge protection',
      'Generator hookups',
    ],
    notOffered: ['Low-voltage work', 'Security cameras', 'Network cabling', 'Solar installations'],
  },
  remodeling: {
    offered: [
      'Kitchen remodel',
      'Bathroom remodel',
      'Tub-to-shower conversion',
      'Cabinet replacement',
      'Countertop replacement',
      'Tile work',
    ],
    notOffered: ['Home additions', 'Exterior work', 'Handyman jobs', 'Single-fixture swaps'],
    alsoRequired: ['decisionMaker'],
    // Its projects start at $10,000.
    floorMinor: 1_000_000,
  },
  pest_control: {
    offered: [
      'Ants',
      'Cockroaches',
      'Spiders',
      'Scorpions',
      'Wasps',
      'Hornets',
      'Rodent',
      'Mosquito',
      'Termite',
      'Quarterly pest control plan',
    ],
    notOffered: [
      'Wildlife removal',
      'Raccoons',
      'Squirrels',
      'Bats',
      'Snakes',
      'Bee hive relocation',
      'Bed bug heat treatments',
    ],
  },
};

const entries = (names: readonly string[]) => names.map((en) => ({ label: { en } }));

export function leadSettingsFor({ suite }: { readonly suite: Suite }): InboxLeadSettings {
  const business = INBOX_BUSINESSES.get(suite.id);
  const rules = QUALIFICATION[suite.id];
  if (business === undefined || rules === undefined) {
    throw new EvalConfigError(`No qualification settings for "${suite.id}".`);
  }
  return parseLeadSettings({
    requiredFacts: [...REQUIRED, ...(rules.alsoRequired ?? [])],
    services: { offered: entries(rules.offered), notOffered: entries(rules.notOffered) },
    serviceArea: {
      mode: 'postal_codes',
      postalCodes: business.area.zipCodes,
      states: business.area.states,
    },
    ...(rules.floorMinor === undefined
      ? {}
      : {
          budgetFloor: { amountMinor: rules.floorMinor, currency: 'USD' },
          budgetFloorAction: 'disqualify',
        }),
  });
}
