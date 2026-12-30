// Frozen: the three case suites of this folder judge what they say (docs/contracts/configuration.md
// §12). Each case is run against its own wrong implementation and must fail, with a failed
// comparison and not with another error, and against the answer written in it, which must pass. No
// function of the product is judged here: the step that builds one hands it to its suite. And the
// types and codes the suites stand on (§3.1, §3.7, §7.16, §10.1).
import { chai, describe, expect, expectTypeOf, it } from 'vitest';
import {
  CONFIG_ISSUE_CODES,
  type ConfigIssueCode,
  type ConfigLayer,
  type LayersPlan,
  type Pin,
  planUpgrade,
  type RawLayer,
  stackIssues,
  type UpgradePlan,
} from '../../../src/index.ts';
import { composeCases, docOf, type LayerCase } from './compose-cases.ts';
import { pinIssuesCases, pinsCases } from './pins-cases.ts';
import { planCases } from './plan-cases.ts';

/** What `call` threw, or null. */
function thrownBy(call: () => void): unknown {
  try {
    call();
  } catch (error) {
    return error;
  }
  return null;
}

function failsWhenWrong<I>(name: string, least: number, cases: readonly LayerCase<I>[]): void {
  describe(name, () => {
    // Not `it.each`: its `$title` cuts a long title off.
    for (const c of cases) {
      it(`fails when wrong: ${c.title}`, () => {
        expect(thrownBy(() => c.run(c.wrong))).toBeInstanceOf(chai.AssertionError);
        if (c.right) c.run(c.right);
      });
    }
    it(`has at least ${least} cases, each with a title of its own`, () => {
      expect(cases.length).toBeGreaterThanOrEqual(least);
      expect(new Set(cases.map((c) => c.title)).size).toBe(cases.length);
      for (const c of cases) expect(c.title.startsWith(`${name}: `), c.title).toBe(true);
    });
  });
}
failsWhenWrong('compose', 24, composeCases);
failsWhenWrong('pins', 16, pinsCases);
failsWhenWrong('pin issues', 7, pinIssuesCases);
failsWhenWrong('plan', 17, planCases);

const TEMPLATE = '0190f480-0000-7000-8000-000000000001';
const raw = (version: number): RawLayer => ({
  templateId: TEMPLATE,
  version,
  doc: docOf(),
  kind: 'base',
  key: 'start',
  manifest: null,
  pack: null,
});

describe('the types and the codes', () => {
  it('types: a RawLayer is a ConfigLayer', () => {
    expectTypeOf<RawLayer>().toExtend<ConfigLayer>();
    expect(stackIssues({ layers: [raw(1)], doc: docOf() })).toEqual([]);
  });
  it('types: an UpgradePlan keeps its shape, and only a LayersPlan may come from nothing', () => {
    expectTypeOf<UpgradePlan['from']>().toEqualTypeOf<Pin>();
    expectTypeOf<LayersPlan['from']>().toEqualTypeOf<Pin | null>();
    expectTypeOf<
      Omit<LayersPlan, 'targets' | 'added' | 'requires' | 'widened' | 'from'>
    >().toEqualTypeOf<Omit<UpgradePlan, 'from'>>();
    const plan = planUpgrade({ layers: [raw(1)], doc: docOf() }, raw(2));
    expect(plan).toStrictEqual({
      from: { templateId: TEMPLATE, version: 1 },
      to: { templateId: TEMPLATE, version: 2 },
      pins: [{ templateId: TEMPLATE, version: 2 }],
      items: [],
      doc: docOf(),
      issues: [],
      draft: null,
      draftIssues: [],
    });
  });
  it('types: every new code is in CONFIG_ISSUE_CODES once', () => {
    const codes: ConfigIssueCode[] = [
      'invalid_order',
      'two_bases',
      'already_pinned',
      'not_a_pack',
      'pin_removed',
      'older_version',
      'layer_has_data',
      'requires',
    ];
    for (const code of codes) {
      expect(
        CONFIG_ISSUE_CODES.filter((c) => c === code),
        code,
      ).toEqual([code]);
    }
    expect(new Set(CONFIG_ISSUE_CODES).size).toBe(CONFIG_ISSUE_CODES.length);
  });
});
