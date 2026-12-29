// The package as one piece: every value on the list of `surface.test.ts` is there and works once,
// through the index and in the order in which it is used, from the plan to the answer.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FinderPlan, FinderPlanContext, FixedPart, GrantFacts } from '../src/index.ts';
import * as index from '../src/index.ts';
import { CASES_LAW } from './law.cases.ts';
import { GOOD_LETTERS } from './letters-good.ts';

/** The names on the list: rows like `  form: 'legalFormOf',`. */
const LISTED = [
  ...readFileSync(join(import.meta.dirname, 'surface.test.ts'), 'utf8').matchAll(
    /^ {2}\w+: '([\w ]+)',$/gm,
  ),
].flatMap(([, names = '']) => names.split(' '));

const used = new Set<string>();
/** The package, noting which of its values were taken. */
const finder = new Proxy(index, {
  get: (all, name, self) => {
    used.add(String(name));
    return Reflect.get(all, name, self);
  },
});

const plan: FinderPlan = {
  version: 1,
  language: 'sv-SE',
  sellsTo: 'businesses',
  searches: [
    {
      key: 'cafes',
      categories: ['cafe'],
      places: [{ country: 'SE', region: null, city: 'Lund', postalPrefix: null, radiusKm: 10 }],
    },
  ],
  exclude: { categories: [], names: [], domains: [] },
  questions: [{ key: 'windows', ask: 'Har ni skyltfönster?', wants: 'yes', weight: 3, must: true }],
  line: 500,
  offer: {
    what: 'Fönsterputs för kaféer',
    whyThem: 'Ni har stora fönster',
    facts: ['team', 'price', 'promise'],
    url: 'https://www.klarputs.example.com/kafe',
  },
};
const TODAY = '2026-12-01';

describe('one approach from end to end', () => {
  it('a plan is checked and has a hash', () => {
    const openCountries = finder.openCountries(['email'], CASES_LAW);
    expect(openCountries).toContain('SE');
    const ctx: FinderPlanContext = {
      categories: ['cafe'],
      openCountries,
      domains: ['klarputs.example.com'],
      facts: ['team', 'price', 'promise'],
      knownPlaces: [[true]],
      matching: finder.SHARE_RULE.minPlaces,
    };
    expect(finder.checkFinderPlan(plan, ctx)).toEqual({ plan, problems: [] });
    expect(finder.finderPlanHash(plan)).toMatch(/^[0-9a-f]{32}$/);
  });

  it('a business gets keys, form, address kind, score, and a letter that may leave', () => {
    const site = 'https://www.exempel-ett.se/om';
    const facts = { site, phone: null, name: 'Kafé Linden AB', postalCode: '222 22' };
    const business = { ...facts, country: 'SE', email: 'info@exempel-ett.se' };
    const keys = finder.keysOf(business);
    expect(keys[0]).toBe(`${finder.KEY_RULES[0]?.version}:d:exempel-ett.se`);
    expect(finder.allKeysOf(business)).toEqual(expect.arrayContaining(keys));
    expect(finder.orderOf('plan-1', keys[0] ?? '')).toBeGreaterThan(0);
    expect(finder.scoreOf(plan, { windows: 'yes' })).toMatchObject({ score: 1000, fit: true });

    const register = { registerForm: null, numbers: [] };
    const legalForm = finder.legalFormOf({ name: business.name, country: 'SE', ...register });
    const kind = finder.addressKindOf(business.email, site);
    const case_ = {
      channel: 'email' as const,
      countries: ['SE'],
      legalForm,
      address: { kind, domainIsSite: true },
      evidence: { url: site, seenOn: TODAY },
      siteSaysNo: false,
      today: TODAY,
    };
    const answer = finder.mayApproach(case_, CASES_LAW);
    if (!answer.ok) throw new Error(answer.because);
    expect(finder.mayApproach({ ...case_, siteSaysNo: true }, CASES_LAW).ok).toBe(false);
    // The table that ships says the same of this row, and has a text for every duty.
    expect(finder.lawRowOf('SE', 'email')?.duties).toEqual(answer.duties);
    expect(finder.LAW).toContain(finder.lawRowOf('SE', 'email'));

    const { draft, ctx } = GOOD_LETTERS.sv;
    expect(finder.checkLetter(draft, ctx)).toEqual([]);
    const language = finder.fixedLanguageOf('SE', plan.language);
    const sender = { legalName: 'Klarputs AB', postalAddress: 'Provgatan 1, 111 22 Provstad' };
    const found = { url: site, on: TODAY };
    const stopUrl = 'https://stop.example/a/1';
    const fixed: FixedPart = { country: 'SE', language, sender, found, stopUrl };
    const letter = finder.finishLetter(draft, answer.duties, fixed);
    expect(letter.subject).toBe(draft.subject);
    for (const part of [...draft.paragraphs, sender.postalAddress, site, stopUrl]) {
      expect(letter.text).toContain(part);
    }
    expect(finder.ruleHash('SE', 'email')).toMatch(/^[0-9a-f]{32}$/);

    const where = { kind: 'page' as const, ...found };
    const data = [{ kind: 'email' as const, value: business.email }];
    const page = finder.stopPage({ sender, data, found: where }, language, 'SE');
    const texts = finder.fixedTexts(language);
    expect(page.button).toBe(texts.stopPage.button);
    expect(page.data.join()).toContain(business.email);
    expect(finder.callerText(language, { sender, found: where })).toContain(texts.caller.no);
  });

  it('a mailbox sends it in its hours, and brakes', () => {
    expect(finder.mailboxAllowance(0)).toBe(5);
    expect(finder.brakeOf({ letters: 10, returned: [1, 2, 3], stopped: [] })).toBe('returned');
    const at = finder.sendAt('SE', null, `${TODAY}T03:00:00Z`, 'approach-1');
    expect(at).toMatch(/^2026-12-01T07:\d\d:\d\d\.000Z$/);
  });

  it('a share is decided, granted, held, charged and booked', () => {
    const share = finder.shareOf(
      {
        staffBp: null,
        measuredBp: null,
        running: true,
        sellsTo: plan.sellsTo,
        confirmedByStaff: true,
        channels: ['email'],
        openCountries: 8,
        matching: 5_000,
        monthBudgetMinor: 100_000,
        priceMinor: 900,
        monthCapacity: 200,
      },
      finder.SHARE_RULE,
    );
    expect(share).toEqual({ shareBp: 4_000, minor: 40_000, rule: 6 });

    let row = finder.emptyShare('2026-12');
    const send = (event: Parameters<typeof finder.shareStep>[1]) => {
      const { state, refused } = finder.shareStep(row, event);
      expect(refused).toBeNull();
      row = state;
    };
    const facts: GrantFacts = {
      paidDays: 31,
      budgetMinor: 100_000,
      ceilingMinor: null,
      accountsMinor: 60_000,
      receivedMinor: 100_000,
      committedMinor: 60_000,
      othersOpenMinor: 0,
    };
    send({ type: 'paid', paidDays: 31, plannedMinor: share.minor, wantedMinor: share.minor });
    send({ type: 'grant', facts });
    expect(row.grantedMinor).toBe(share.minor);
    send({ type: 'hold', approachId: 'a1', priceMinor: 900, paidDays: 31 });
    send({ type: 'charge', approachId: 'a1' });
    send({ type: 'book', minor: 900 });
    expect(finder.guardView([row], ['2026-12'], { '2026-12': 31 }, true)).toEqual({
      claimedMinor: 40_000,
      openMinor: 39_100,
    });
  });

  it('an answer is read without what it quotes', () => {
    const text = finder.newTextOf('Nej tack.\n\n> Svara stopp om ni inte vill ha brev.');
    expect(text).toBe('Nej tack.');
    expect(finder.answerMeans(text, 'sv')).toBe('refusal');
  });

  it('nothing on the list is missing or was left out above', () => {
    expect(LISTED).toHaveLength(30);
    expect(Object.keys(index).sort()).toEqual([...LISTED].sort());
    expect([...used].sort()).toEqual([...LISTED].sort());
  });
});
