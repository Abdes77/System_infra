// The automation `knowledge.extract` as data (track TSI1, docs/design/part-44.md section 5.1): the
// three texts of its request a version may hold, and the limits and figures it is judged by. The
// rest of the request is fixed in `model.ts`; what runs is in `automation-run.ts` and `extract.ts`.
// The admin app reads this file through ../automations/definitions.ts, so it imports nothing that
// runs.
import { defineAutomation } from '@erp/automations';

export const KNOWLEDGE_EXTRACT = defineAutomation({
  key: 'knowledge.extract',
  format: 1,
  // One page: of a website of the tenant, or a public page or a page of a file (`unitOfRun`), whose
  // runs are counted and nothing more.
  unit: 'case',
  parts: [
    {
      key: 'look_for',
      purpose: 'The kinds of fact to look for, one per line',
      kind: 'text',
      maxChars: 3000,
    },
    { key: 'wording', purpose: 'How to word a fact', kind: 'text', maxChars: 600 },
    {
      key: 'tool_hint',
      purpose: 'The description of the tool that takes the facts',
      kind: 'text',
      maxChars: 300,
    },
  ],
  base: {
    look_for: `- services: what the business does and does not do
- service_area: cities, counties, postal codes or regions it serves
- hours: opening hours, emergency availability
- licenses: licences, insurance, bonding, certifications
- warranties: warranties and guarantees, with their terms
- financing: financing and payment plans
- team: who runs the business, how long it has operated, its people
- brands: brands and manufacturers it sells, installs or services
- reviews: ratings and awards the page reports (not individual customers' words)
- differentiators: what the business says sets it apart
- pricing: prices, fees and current offers the page states, with their conditions
- policies: cancellation, payment methods, estimates, scheduling rules
- faq: a question the page answers
- other: anything else a customer might ask about`,
    wording: 'give a short title, the fact in one to three plain sentences',
    tool_hint:
      'Records the facts the page states about the business. Call it once; an empty list is a valid answer.',
  },
  acts: ['store_fact'],
  limits: [
    {
      code: 'facts_per_page',
      kind: 'output',
      act: 'store_fact',
      fact: 'place',
      op: 'at_most',
      value: { staff: true },
    },
    {
      code: 'fact_not_on_page',
      kind: 'output',
      act: 'store_fact',
      fact: 'on_page',
      op: 'is',
      value: { fixed: true },
    },
    {
      code: 'other_page',
      kind: 'never',
      act: 'store_fact',
      fact: 'same_page',
      op: 'is',
      why: 'The tenant, the source and the page are fixed when the run begins, before the model is asked, and code compares them with those the facts are written to.',
      value: { fixed: true },
    },
  ],
  figures: [
    // The facts of the page that are still there, unedited, after two weeks.
    { key: 'kept_facts', type: 'ratio', better: 'more', after: 336, names: 'winner' },
    { key: 'grade', type: 'grade', better: 'more', after: 24, early: true },
  ],
  toolNames: ['service_area', 'record_facts'],
});
