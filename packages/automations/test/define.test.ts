// @vitest-environment node
// `defineAutomation`: one random fault in a sound definition makes it throw.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { AutomationDef } from '../src/index.ts';
import { defineAutomation } from '../src/index.ts';
import { change, load } from './cases/load.ts';

const { definitions } = load('starts.json');
const reply = () => structuredClone(definitions.reply) as AutomationDef;

const FAULTS: readonly (readonly [string, unknown])[] = [
  ['key', 'Inbox'],
  ['format', 0],
  ['unit', 'week'],
  ['parts', []],
  ['parts.0.key', 'Prompt'],
  ['parts.1.key', 'prompt'],
  ['parts.0.kind', 'html'],
  ['parts.0.maxChars', 8001],
  ['parts.1.maxItems', 0],
  ['parts.2.min', 2],
  ['parts.2.max', Number.POSITIVE_INFINITY],
  ['parts.2.decimals', 7],
  ['parts.3.of', []],
  ['base.prompt', 'See www.firma'],
  ['base.warmth', 2],
  ['base.extra', 1],
  ['acts', ['send_message']],
  ['limits.0.act', 'refund'],
  ['limits.0.kind', 'sometimes'],
  ['limits.0.op', 'above'],
  ['limits.1.value', { fixed: '10' }],
  ['limits.3.why', '  '],
  ['limits.3.value', { staff: true }],
  ['limits.3.value', { fixed: true, staff: true }],
  ['limits.4.value', { fixed: ['email', 1] }],
  ['quietEnds', ['a', 'b', 'c']],
  ['failureCodes', 'answer_not_readable'],
  ['failureCodes', ['a', 'a']],
  ['failureCodes', ['']],
  ['failureCodes', ['answer-1']],
  ['failureCodes', ['a'.repeat(41)]],
  ['figures', []],
  ['figures.0.names', 'winner'],
  ['figures.0.after', 73],
  ['figures.1.after', 0],
  ['figures.1.key', 'grade'],
];

describe('defineAutomation', () => {
  it('accepts the start that the faults are put into', () => {
    expect(() => defineAutomation(reply())).not.toThrow();
  });

  it('throws on a definition with one fault put in, and names the automation', async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...FAULTS), ([path, value]) => {
        const def = reply();
        change(def, path, structuredClone(value));
        const name = path === 'key' ? String(value) : def.key;
        expect(() => defineAutomation(def)).toThrow(`defineAutomation "${name}"`);
      }),
      { seed: 44102, numRuns: 300 },
    );
  });

  it('names the automation also when the definition holds itself', () => {
    const def = reply() as unknown as Record<string, unknown>;
    def.base = def;
    expect(() => defineAutomation(def as unknown as AutomationDef)).toThrow(
      'defineAutomation "inbox.reply',
    );
  });

  it('returns a copy and leaves the object of the caller as it was', () => {
    const def = reply();
    const defined = defineAutomation(def);
    expect(defined).not.toBe(def);
    expect(Object.isFrozen(def)).toBe(false);
    expect(Object.isFrozen(def.limits[0])).toBe(false);
    expect(Object.isFrozen(defined.limits[0]?.value)).toBe(true);
    expect(def).toEqual(definitions.reply);
  });

  it('takes the codes of a failure that the automation names', () => {
    const failureCodes = ['answer_not_readable', 'answer_empty'];
    expect(defineAutomation({ ...reply(), failureCodes }).failureCodes).toEqual(failureCodes);
  });

  it('keeps the function upgrade', () => {
    const upgrade = () => null;
    expect(defineAutomation({ ...reply(), upgrade }).upgrade).toBe(upgrade);
  });
});
