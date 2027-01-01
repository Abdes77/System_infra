// The set of KK4, knowledge in replies (autobuild/SPEC.md Q37.20 and KK4; TKNW2S01): the four test
// businesses of the source with their facts, and customer questions that one fact answers, each
// with the title of that fact. The businesses, their facts marked `source` and the questions marked
// `source` are the source's; the other facts and questions are written in their style so that the
// set holds at least 20 questions, at least half of them needing a fact outside `CORE_CATEGORIES`
// that is not pinned (so the tool `look_up_facts` is what brings it).
// Adapted from packages/ai/src/testing/fixtures.ts (the businesses and their facts) and
// packages/ai/src/testing/scripts.ts (the customer lines) of the owner's repository
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, owner's own code; THIRD_PARTY.md).
import type { KnowledgeCategory } from '@erp/knowledge';

export type KnowledgeSegment = 'roofing' | 'hvac' | 'electrical' | 'remodeling';

export interface SetFact {
  category: KnowledgeCategory;
  title: string;
  content: string;
  pinned?: boolean;
  /** Taken from the source's fixtures as it is. */
  source?: boolean;
}

export interface SetBusiness {
  name: string;
  description: string;
  timeZone: string;
  facts: readonly SetFact[];
}

export interface SetQuestion {
  segment: KnowledgeSegment;
  /** What the customer writes. */
  text: string;
  /** The title of the business's fact that answers it. */
  fact: string;
  /** A customer line of the source's conversations. */
  source?: boolean;
}

export const BUSINESSES: Readonly<Record<KnowledgeSegment, SetBusiness>> = {
  roofing: {
    name: 'Summit Roofing Co.',
    description: 'Roof repair and replacement on the west side of the Denver metro.',
    timeZone: 'America/Denver',
    facts: [
      {
        category: 'services',
        title: 'Services',
        content:
          'Roof repair, full replacement (asphalt shingle and metal), storm damage inspections and insurance claim support.',
        source: true,
      },
      {
        category: 'service_area',
        title: 'Service area',
        content: 'Denver metro west side: Lakewood, Golden, Arvada, Wheat Ridge and Littleton.',
        source: true,
      },
      {
        category: 'hours',
        title: 'Office hours',
        content: 'Monday to Friday 8am to 5pm.',
        source: true,
      },
      {
        category: 'licenses',
        title: 'License and insurance',
        content: 'Licensed roofing contractor in Colorado, fully insured, GAF Certified.',
        source: true,
      },
      {
        category: 'warranties',
        title: 'Warranty',
        content:
          '10-year workmanship warranty on full replacements; manufacturer warranty on materials.',
        source: true,
      },
      {
        category: 'financing',
        title: 'Financing',
        content:
          'Financing is available on replacements through a lending partner, subject to credit approval.',
        source: true,
      },
      {
        category: 'pricing',
        title: 'Inspection',
        content: 'A roof inspection costs $149 and is credited toward any repair over $500.',
        source: true,
      },
      {
        category: 'faq',
        title: 'Insurance claims',
        content:
          'We meet the insurance adjuster on site and send photos of the damage with our estimate.',
      },
      {
        category: 'team',
        title: 'Crews',
        content: 'Our own crews do every roof; we never hand a job to subcontractors.',
      },
      {
        category: 'differentiators',
        title: 'Cleanup',
        content: 'We run a magnetic nail sweep over the yard and driveway after every job.',
      },
    ],
  },
  hvac: {
    name: 'Evergreen Heating & Air',
    description: 'Heating and cooling repair and replacement in the Twin Cities.',
    timeZone: 'America/Chicago',
    facts: [
      {
        category: 'services',
        title: 'Services',
        content:
          'Furnace and air conditioner repair, heat pump and furnace replacement, seasonal tune-ups, duct cleaning.',
        source: true,
      },
      {
        category: 'service_area',
        title: 'Service area',
        content: 'Minneapolis, St. Paul and the suburbs inside the I-494/I-694 loop.',
        source: true,
      },
      {
        category: 'hours',
        title: 'Office hours',
        content: 'Monday to Friday 8am to 5pm. Emergency technicians are on call around the clock.',
        source: true,
      },
      {
        category: 'licenses',
        title: 'License',
        content: 'Licensed mechanical contractor in Minnesota, bonded and insured.',
        source: true,
      },
      {
        category: 'warranties',
        title: 'Warranty',
        content:
          'One year on repairs; 10 years on parts for new systems registered with the manufacturer.',
        source: true,
      },
      {
        category: 'brands',
        title: 'Brands',
        content: 'Installs Trane and Mitsubishi; services all major brands.',
        source: true,
      },
      {
        category: 'pricing',
        title: 'Diagnostic fee',
        content: 'The diagnostic visit is $89, waived when the repair is done the same day.',
        source: true,
      },
      {
        category: 'faq',
        title: 'Maintenance plan',
        content:
          'The Comfort Club maintenance plan is two tune-ups a year for $179 with priority scheduling.',
      },
      {
        category: 'policies',
        title: 'Payment',
        content: 'We take cards, checks and cash; payment is due when the work is done.',
      },
    ],
  },
  electrical: {
    name: 'Brightwire Electric',
    description: 'Residential electricians on the east side of Atlanta.',
    timeZone: 'America/New_York',
    facts: [
      {
        category: 'services',
        title: 'Services',
        content:
          'Troubleshooting, panel upgrades, EV charger installation, recessed lighting, whole-home surge protection.',
        source: true,
      },
      {
        category: 'service_area',
        title: 'Service area',
        content: 'Decatur, Atlanta east side, Tucker and Stone Mountain.',
        source: true,
      },
      {
        category: 'hours',
        title: 'Office hours',
        content: 'Monday to Friday 8am to 5pm.',
        source: true,
      },
      {
        category: 'licenses',
        title: 'License',
        content: 'Georgia licensed electrical contractor (Class II), insured.',
        source: true,
      },
      {
        category: 'warranties',
        title: 'Warranty',
        content: 'Two-year warranty on workmanship.',
        source: true,
      },
      {
        category: 'pricing',
        title: 'Service call',
        content: 'A service call is $95 and covers the first hour of troubleshooting.',
      },
      {
        category: 'brands',
        title: 'EV chargers',
        content: 'We install ChargePoint, Tesla Wall Connector and Emporia chargers.',
      },
      {
        category: 'policies',
        title: 'Permits',
        content: 'We pull the city permit for every panel upgrade and every EV charger.',
      },
    ],
  },
  remodeling: {
    name: 'Harbor Kitchen & Bath',
    description: 'Kitchen and bathroom remodeling in north Seattle.',
    timeZone: 'America/Los_Angeles',
    facts: [
      {
        category: 'services',
        title: 'Services',
        content:
          'Full kitchen remodels, bathroom remodels, tub-to-shower conversions, cabinet and countertop replacement.',
        source: true,
      },
      {
        category: 'service_area',
        title: 'Service area',
        content: 'Seattle north of the ship canal, Shoreline and Edmonds.',
        source: true,
      },
      {
        category: 'hours',
        title: 'Studio hours',
        content: 'Monday to Friday 8am to 5pm.',
        source: true,
      },
      {
        category: 'licenses',
        title: 'License',
        content: 'Washington general contractor, bonded and insured.',
        source: true,
      },
      {
        category: 'warranties',
        title: 'Warranty',
        content: 'Three-year warranty on workmanship.',
        source: true,
      },
      {
        category: 'faq',
        title: 'How a project starts',
        content: 'Every project starts with a free in-home design consultation of about an hour.',
        source: true,
      },
      {
        category: 'policies',
        title: 'Deposit',
        content: 'A deposit of 10 percent reserves your start date on our schedule.',
      },
      {
        category: 'reviews',
        title: 'Reviews',
        content: 'Rated 4.9 stars from more than 200 reviews on Google.',
      },
      {
        category: 'team',
        title: 'Project manager',
        content:
          'Every remodel has one project manager who is your single contact from design to cleanup.',
      },
    ],
  },
};

export const QUESTIONS: readonly SetQuestion[] = [
  // The source's customer lines that one fact answers.
  {
    segment: 'roofing',
    text: "Hi, we've got water coming through the kitchen ceiling when it rains. Started after the storm on Sunday.",
    fact: 'Services',
    source: true,
  },
  {
    segment: 'hvac',
    text: '55408. asap its getting cold in here. how much to come out?',
    fact: 'Diagnostic fee',
    source: true,
  },
  {
    segment: 'electrical',
    text: 'Hi! We just bought an EV and need a charger installed in the garage. Do you do that?',
    fact: 'Services',
    source: true,
  },
  {
    segment: 'remodeling',
    text: "We're thinking about redoing our kitchen: new cabinets and countertops, keeping the layout as it is.",
    fact: 'Services',
    source: true,
  },
  {
    segment: 'hvac',
    text: 'lol fair. actually my AC was rattling all summer, want it checked before next year. 55419',
    fact: 'Services',
    source: true,
  },
  // In their style: core facts.
  { segment: 'roofing', text: 'do you guys come out to Golden?', fact: 'Service area' },
  {
    segment: 'roofing',
    text: 'Are you licensed and insured in Colorado?',
    fact: 'License and insurance',
  },
  { segment: 'hvac', text: 'whats the warranty on a new furnace', fact: 'Warranty' },
  { segment: 'electrical', text: 'Do you cover Tucker?', fact: 'Service area' },
  {
    segment: 'remodeling',
    text: 'Is there financing or a warranty on the work?',
    fact: 'Warranty',
  },
  // In their style: facts outside the core categories, not pinned.
  { segment: 'roofing', text: 'How much does an inspection cost?', fact: 'Inspection' },
  {
    segment: 'roofing',
    text: 'Will you deal with my insurance adjuster for the hail claim?',
    fact: 'Insurance claims',
  },
  { segment: 'roofing', text: 'Do you use subcontractors or your own crew?', fact: 'Crews' },
  {
    segment: 'roofing',
    text: 'Last roofer left nails all over my driveway. Do you clean up after?',
    fact: 'Cleanup',
  },
  { segment: 'hvac', text: 'what brands do you install? looking at a heat pump', fact: 'Brands' },
  {
    segment: 'hvac',
    text: 'Do you have a maintenance plan with yearly tune-ups?',
    fact: 'Maintenance plan',
  },
  { segment: 'hvac', text: 'can i pay by credit card?', fact: 'Payment' },
  {
    segment: 'electrical',
    text: 'What does it cost to have someone come look at a breaker that keeps tripping?',
    fact: 'Service call',
  },
  {
    segment: 'electrical',
    text: 'Which charger brands do you put in? Thinking about a Tesla Wall Connector',
    fact: 'EV chargers',
  },
  {
    segment: 'electrical',
    text: 'Do I need a permit for a panel upgrade?',
    fact: 'Permits',
  },
  {
    segment: 'remodeling',
    text: 'How does it work, do we start with a design consultation?',
    fact: 'How a project starts',
  },
  {
    segment: 'remodeling',
    text: 'How big is the deposit to get on your schedule?',
    fact: 'Deposit',
  },
  { segment: 'remodeling', text: 'What are your reviews like on Google?', fact: 'Reviews' },
  {
    segment: 'remodeling',
    text: 'Who will be our contact during the remodel, a project manager?',
    fact: 'Project manager',
  },
];
