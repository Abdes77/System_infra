// @vitest-environment node
// Q41.1197: a plan is judged by `checkPlan` of `@erp/ads`, a text by `checkAdText` of `@erp/ads-text`. The
// two packages may not import each other, so their numbers are compared here. The same for an address: one
// that `checkPlan` takes must be one that Meta's wire sends.
import {
  type AdsPlatform,
  CAPABILITIES,
  type CampaignKind,
  checkPlan,
  type TextField,
} from '@erp/ads';
import { lengthRules, type TextKind } from '@erp/ads-text';
import { describe, expect, it } from 'vitest';
import { aContext, aPlanFor } from '../../../ads/test/plans.ts';
import { webLink } from '../../../ads-wire-meta/src/media.ts';

type Numbers = { min: number; max: number; chars: number };
const numbers = ({ min, max, chars }: Numbers): Numbers => ({ min, max, chars });

const KINDS: TextKind[] = ['search', 'performance_max', 'demand_gen', 'feed'];

/** `<platform> <kind> <field>` with its numbers, as the kernel has them. */
const ofPlans = new Map<string, Numbers>(
  (Object.keys(CAPABILITIES) as AdsPlatform[]).flatMap((platform) =>
    Object.entries(CAPABILITIES[platform].texts).flatMap(([kind, fields]) =>
      Object.entries(fields as Partial<Record<TextField, Numbers>>).map(
        ([field, rule]) => [`${platform} ${kind} ${field}`, numbers(rule)] as const,
      ),
    ),
  ),
);

/** The same of the text package: of several rules of a field the first counts, the others stand apart. */
const ofTexts = new Map<string, Numbers>();
const second: string[] = [];
for (const platform of Object.keys(CAPABILITIES) as AdsPlatform[]) {
  for (const kind of KINDS) {
    for (const rule of lengthRules(platform, kind)) {
      const pair = `${platform} ${kind} ${rule.field}`;
      if (ofTexts.has(pair)) second.push(`${pair}: ${rule.min} of at most ${rule.chars}`);
      else ofTexts.set(pair, numbers(rule));
    }
  }
}

describe('the lengths of texts', () => {
  const both = [...ofPlans.keys()].filter((pair) => ofTexts.has(pair));

  it('are compared for every pair both packages have', () => {
    expect(both).toHaveLength(26);
  });

  it.each(both)('are one: %s', (pair) => {
    expect(ofPlans.get(pair)).toEqual(ofTexts.get(pair));
  });

  it('have three second rules, which the text package alone holds', () => {
    expect(second.sort()).toEqual([
      'google demand_gen headlines: 1 of at most 30',
      'google performance_max descriptions: 1 of at most 60',
      'google performance_max headlines: 1 of at most 15',
    ]);
  });
});

/** The problems of the smallest plan for a kind whose ad leads to this address. */
function urlProblems(address: string, platform: AdsPlatform, kind: CampaignKind): string[] {
  const plan = aPlanFor(platform, kind, 'visits');
  const ad = plan.campaigns[0]?.adGroups[0]?.ads[0];
  if (ad === undefined) throw new Error('a plan without an ad');
  ad.finalUrl = address;
  return checkPlan(plan, aContext()).problems.map(({ code }) => code);
}

const SCHEMES = ['https://', 'HTTPS://', 'Https://', 'http://', 'https:/', 'https:', '//', ''];
const HOSTS = [
  'example.com',
  'www.example.com',
  'EXAMPLE.com',
  'example.com:443',
  'user@example.com',
  'example.com\\@evil.test',
  'exa mple.com',
  'evil.test',
];
/** What stands behind the host; `x` is each of `ODD` in turn. */
const TAILS = ['', '/', '/x', '/a/x?b=c', '?x', '/a?b=x', '#x', '/a#x'];
const ODD = [
  'roofs',
  'dächer',
  '屋',
  '😀',
  '\ud83d',
  '\ude00',
  ' ',
  '\u00a0',
  '\t',
  '\n',
  '\0',
  '\u007f',
  '\u0085',
  '\u2028',
  '\\',
  '@',
  '%41',
  '%',
  '{a}',
  '[a]',
  "'",
  '"',
  '<a>',
  '|',
];

describe('an address', () => {
  const addresses = [
    ...new Set(
      SCHEMES.flatMap((scheme) =>
        HOSTS.flatMap((host) =>
          TAILS.flatMap((tail) => ODD.map((odd) => `${scheme}${host}${tail.replace('x', odd)}`)),
        ),
      ),
    ),
  ];
  const isSent = (address: string): boolean => {
    try {
      return webLink(address) === address;
    } catch {
      return false;
    }
  };

  it('that a plan may have is one that the wire of Meta sends', () => {
    const accepted = addresses.filter(
      (address) => urlProblems(address, 'meta', 'feed').length === 0,
    );
    // Both answers are among them, else nothing was compared.
    expect(accepted).toContain('https://www.example.com/dächer');
    expect(accepted.length).toBeGreaterThan(100);
    expect(accepted.length).toBeLessThan(addresses.length / 2);
    expect(accepted.filter((address) => !isSent(address))).toEqual([]);
  });
});
