// KINB10 (TINB4S06; autobuild/SPEC.md 6): on the source's labelled conversations, a lead comes out
// qualified or not as its label says in at least 95 % of the cases. Each case is one extraction
// (`extractLeadFacts` with a scripted model that records what the source's records, through the real
// seam) and one assessment (`assessLead`). The model is scripted, so this measures the plumbing and
// the rules (the quote check, the mapping, the scores), not how well a real model reads.
// `pnpm test` runs five cases; `INBOX_KPI=1` runs all of them. Both fail under the target.
//
// The label is the source's lead status. A second reading is printed beside it, by the source's
// routing (only `book_meeting` counts as qualified), and does not count: the routing says who
// follows up. In the source a lead routed `contact_later` has the status `qualified`.
import { newId } from '@erp/db/id';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { modelHooks } from '../../../src/adapters/model.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { assessLead } from '../../../src/inbox/leads/assess/assess.ts';
import { extractLeadFacts } from '../../../src/inbox/leads/fields.ts';
import { parseLeadSettings } from '../../../src/inbox/leads/settings.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import { callTools } from '../ai/conversations.ts';
import { testItem } from '../ai/fixtures.ts';
import {
  isQualified,
  LABELLED,
  type LabelledCase,
  LEFT_OUT,
  recordedFacts,
  SHORT_FORM,
} from './labelled.ts';

const FULL = process.env.INBOX_KPI === '1';
const TARGET = 0.95;

const { runtime, writeUsage } = inboxModelHooks;
beforeEach(() => {
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
});
afterEach(() => {
  modelHooks.languageModel = null;
  Object.assign(inboxModelHooks, { runtime, writeUsage });
});

/** Whether the lead of this case comes out qualified. */
async function qualified(tenantId: string, c: LabelledCase): Promise<boolean> {
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async () => callTools({ name: 'record_lead_facts', input: recordedFacts(c) }),
  });
  const settings = parseLeadSettings(c.settings ?? {});
  const { facts } = await extractLeadFacts({
    tenantId,
    history: c.customer.map((text, i) =>
      testItem('customer', text, `2026-11-03T17:${15 + i}:00.000Z`, { channel: c.channel }),
    ),
    settings,
    signal: new AbortController().signal,
    route: 'default',
    channelKind: c.channel,
  });
  return assessLead({ facts, settings, notAFit: c.notAFit ?? null }).qualified;
}

describe('KINB10: qualified or not as the label says', () => {
  it(`agrees with the labels of ${FULL ? 'every case' : `${SHORT_FORM} cases`} in at least 95 %`, async () => {
    const cases = FULL ? LABELLED : LABELLED.slice(0, SHORT_FORM);
    const tenantId = newId();
    const wrong: string[] = [];
    let asRouted = 0;
    for (const c of cases) {
      const ours = await qualified(tenantId, c);
      if (ours !== isQualified(c)) wrong.push(c.id);
      if (ours === (c.routing === 'book_meeting')) asRouted += 1;
    }
    const agreement = 1 - wrong.length / cases.length;
    const yes = cases.filter(isQualified).length;
    const percent = (share: number) => `${(share * 100).toFixed(1)}%`;
    console.log(
      `KINB10 n=${cases.length} (${yes} qualified, ${cases.length - yes} not) by lead status: agreement=${percent(agreement)} wrong=[${wrong.join(', ')}]; by routing (does not count, it says who follows up): ${percent(asRouted / cases.length)}`,
    );
    expect(cases).toHaveLength(FULL ? LABELLED.length : SHORT_FORM);
    expect(agreement, wrong.join(', ')).toBeGreaterThanOrEqual(TARGET);
  });

  it('the set holds at least 20 cases, each once, of both labels, and none that is left out', () => {
    const ids = LABELLED.map((c) => c.id);
    expect(ids.length).toBeGreaterThanOrEqual(20);
    expect(new Set(ids).size).toBe(ids.length);
    for (const some of [LABELLED, LABELLED.slice(0, SHORT_FORM)]) {
      expect(new Set(some.map(isQualified))).toEqual(new Set([true, false]));
    }
    expect(LEFT_OUT.filter((c) => ids.includes(c.id))).toEqual([]);
  });
});
