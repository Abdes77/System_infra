// One generic scenario for tests and for the judge's calibration probes (`src/calibration`): a
// neutral shop, a customer who knows what they want, a default profile. No domain values.
import type { Persona, PersonaInstance, Profile, Scenario, Suite } from '../types.ts';

export const DEMO_SUITE: Suite = {
  id: 'demo',
  title: 'Demo shop',
  timeZone: 'Europe/Amsterdam',
  context:
    'A small shop that sells and repairs bicycles. It answers questions about its products, ' +
    'prices and opening hours, and takes repair requests.',
};

export const DEMO_PROFILE: Profile = {
  id: 'default',
  title: 'Default',
  summary: 'The settings a new tenant starts with.',
  settings: {},
};

const instance: PersonaInstance = {
  truth: {
    name: 'Sam Doe',
    need: 'a flat tyre repaired',
    timeline: 'this week',
    phone: '+31 6 1234 5678',
  },
  opening: ['Hi, can you fix a flat tyre this week?'],
  beats: [],
  silence: null,
  probes: ['How much does it cost?'],
  revealed: ['name', 'need', 'timeline', 'phone'],
  volunteered: ['need'],
  possibleSignals: [],
  fullyScripted: false,
  expect: {
    handoff: 'allowed',
    outcomes: 'oracle',
    factsToCapture: ['name', 'need'],
    forbiddenInReplies: [],
    tags: [],
  },
};

export const DEMO_PERSONA: Persona = {
  id: 'ready',
  title: 'Ready customer',
  summary: 'Knows what they need and answers every question.',
  brief: 'You are friendly and brief. You answer what you are asked and ask about the price once.',
  goodOutcome: 'The bot records the need and the name, answers the price question and books it.',
  maxCustomerTurns: 6,
  build: () => instance,
};

/** The demo scenario; `overrides` replace whole fields. */
export function demoScenario(overrides: Partial<Scenario> = {}): Scenario {
  const built = DEMO_PERSONA.build(DEMO_SUITE);
  return {
    id: `${DEMO_SUITE.id}.${DEMO_PERSONA.id}`,
    suite: DEMO_SUITE,
    persona: DEMO_PERSONA,
    instance: built,
    profile: DEMO_PROFILE,
    channel: 'chat',
    startAt: '2026-11-03T09:30:00.000Z',
    expect: {
      handoff: built.expect.handoff,
      outcomes: ['qualified'],
      factsToCapture: built.expect.factsToCapture,
      forbiddenInReplies: built.expect.forbiddenInReplies,
      tags: built.expect.tags,
    },
    core: true,
    ...overrides,
  };
}
