// The tab "Your business" (TUI18S09): each field's limits, the trade and what is said about price
// ranges, the prices and the money typed into them. The server of the tests refuses what the
// server's own schema refuses.
import { CURRENCY_CODES } from '@erp/money';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLACEHOLDER_PLAYBOOK_SLUGS } from '../../../../packages/knowledge/src/playbooks/placeholders.ts';
import {
  defaultAiSettings,
  parseAiSettings,
} from '../../../../packages/server/src/inbox/ai/settings.ts';
import type { PageMe } from '../../src/page-chunk';
import {
  formatAmount,
  parseAmount,
  TRADES,
  typedAmount,
} from '../../src/views/settings/inbox-setup/ai/BusinessTab';
import {
  act,
  callsOf,
  describedBy,
  en,
  fake,
  i18n,
  invalid,
  meOf,
  mount,
  press,
  refusal,
  settle,
  stubBuild,
  type,
  unmount,
} from './harness';

vi.mock('@orpc/client/fetch', () => import('./harness'));

stubBuild();
const { queryClient } = await import('../../src/api');
const { SETUP_PAGES } = await import('../../src/views/settings/inbox-setup/routes');
const { AiPage, loadData } = await import('../../src/views/settings/inbox-setup/ai/ai-page');

const words = en.channels;
const ENTRY = SETUP_PAGES[1];
const FEATURES = ['core', 'inbox.core', 'inbox.ai.reply'];

type Settings = ReturnType<typeof defaultAiSettings>;
let stored: { settings: Settings; version: number; issues: never[] };

const settingsOf = (over: Partial<Record<keyof Settings, unknown>> = {}): Settings => ({
  ...defaultAiSettings(),
  ...(structuredClone(over) as Partial<Settings>),
});

async function open(me: Record<string, unknown> = {}) {
  const who = meOf({ features: FEATURES, ...me }) as unknown as PageMe;
  queryClient.setQueryData(['me'], who);
  await loadData(who, queryClient, ENTRY);
  return mount(<AiPage entry={ENTRY} pages={SETUP_PAGES} />);
}

const all = <T extends Element = HTMLElement>(selector: string): T[] => [
  ...document.querySelectorAll<T>(selector),
];
const one = <T extends Element = HTMLElement>(selector: string): T => {
  const found = all<T>(selector);
  if (found.length !== 1) throw new Error(`${found.length} of ${selector}`);
  return found[0] as T;
};
const isOff = (e: Element) => e.getAttribute('aria-disabled') === 'true';
const discard = () => one<HTMLButtonElement>('[data-action="discard"]');
const sets = () =>
  callsOf('inbox.ai.settings.set').map(
    (c) => c.input as { expectedVersion: number; settings: Settings },
  );
const sent = () => sets().at(-1)?.settings as Settings;
/** The words shown with a field that was refused. */
const why = (field: Element) =>
  field.getAttribute('aria-invalid') === 'true' ? describedBy(field) : null;

async function click(selector: string, times = 1) {
  await press(one<HTMLButtonElement>(selector), times);
  await settle();
}
const submit = () => click('[data-action="save"]');
async function toTab(id: string) {
  await act(async () => one<HTMLButtonElement>(`[data-tab="${id}"]`).focus());
  await settle();
}
const openTabNow = () => one('[data-tab][aria-selected="true"]').getAttribute('data-tab');
async function choose(select: HTMLSelectElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  await act(async () => {
    set?.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** The server of the tests: the real schema decides what is refused, at the server's paths. */
function serve() {
  queryClient.clear();
  stored = { settings: settingsOf(), version: 4, issues: [] };
  fake.answers['me.get'] = () => meOf({ features: FEATURES });
  fake.answers['inbox.channels.list'] = () => ({ items: [] });
  fake.answers['inbox.ai.settings.get'] = () => stored;
  fake.answers['inbox.ai.settings.set'] = (input) => {
    const { expectedVersion, settings } = input as { expectedVersion: number; settings: Settings };
    if (expectedVersion !== stored.version) throw refusal('CONFLICT');
    try {
      parseAiSettings(settings);
    } catch (error) {
      const { issues } = error as { issues: { path: string; code: string }[] };
      throw invalid(...issues.map(({ path, code }) => ({ code, path: `settings.${path}` })));
    }
    stored = { settings, version: stored.version + 1, issues: [] };
    return { settings: stored.settings, version: stored.version };
  };
}
const refuseWith = (...issues: { path: string; code: string }[]) => {
  fake.answers['inbox.ai.settings.set'] = () => {
    throw invalid(...issues);
  };
};

const text = words.business;

const inputOf = (key: string) =>
  one<HTMLInputElement>(`[data-setting="${key}"] :is(input:not([type="radio"]), textarea)`);
const tradeSelect = () => one<HTMLSelectElement>('[data-setting="playbook.trade"] select');
const tradeName = () => one<HTMLInputElement>('[data-field="trade-name"]');
const hasTradeName = () => all('[data-field="trade-name"]').length === 1;
const zoneSelect = () => one<HTMLSelectElement>('[data-setting="business.timeZone"] select');
const languages = () => all('[data-language]').map((e) => e.getAttribute('data-language'));
const addPrice = () => one<HTMLButtonElement>('[data-add="price"]');
const rows = () => all('[data-price]');
const label = (i: number) => one<HTMLInputElement>(`[data-price="${i}"] [data-field="label"]`);
const amount = (i: number) => one<HTMLInputElement>(`[data-price="${i}"] [data-field="amount"]`);
const currency = (i: number) =>
  one<HTMLSelectElement>(`[data-price="${i}"] [data-field="currency"]`);
const price = (name: string, amountMinor = 100, code = 'USD') => ({
  label: name,
  amountMinor,
  currency: code,
});

async function visit(me: Record<string, unknown> = {}) {
  await open(me);
  await toTab('business');
}

beforeEach(serve);
afterEach(async () => {
  await unmount();
  queryClient.clear();
  await i18n.changeLanguage('en');
});

describe('the fields and their limits', () => {
  it('saves a name, a description, a time zone and the switch, everything else unchanged', async () => {
    await visit();
    await type(inputOf('business.name'), 'Example Roofing');
    await type(inputOf('business.description'), 'Roofs in the north.');
    await choose(zoneSelect(), 'Europe/Berlin');
    await click('[data-setting="playbook.usePriceNorms"] [role="switch"]');
    await submit();
    const before = settingsOf();
    expect(sent()).toEqual({
      ...before,
      business: {
        ...before.business,
        name: 'Example Roofing',
        description: 'Roofs in the north.',
        timeZone: 'Europe/Berlin',
      },
      playbook: { trade: '', usePriceNorms: true },
    });
  });

  it('lets a name and a description be empty, and stops typing at their limits', async () => {
    stored.settings = settingsOf({
      business: { ...settingsOf().business, name: 'A', description: 'B' },
    });
    await visit();
    expect([inputOf('business.name').maxLength, inputOf('business.description').maxLength]).toEqual(
      [100, 1200],
    );
    expect(inputOf('business.name').getAttribute('aria-required')).toBeNull();
    await type(inputOf('business.name'), '');
    await type(inputOf('business.description'), '');
    await submit();
    expect(sent().business).toMatchObject({ name: '', description: '' });
  });

  it('shows at its field what is over a limit, and keeps what was typed', async () => {
    await visit();
    await type(inputOf('business.name'), 'n'.repeat(101));
    await type(inputOf('business.description'), 'd'.repeat(1201));
    await choose(tradeSelect(), 'other');
    await type(tradeName(), 't'.repeat(61));
    await click('[data-add="price"]');
    await type(label(0), 'l'.repeat(101));
    await type(amount(0), '1');
    await submit();
    for (const field of [
      inputOf('business.name'),
      inputOf('business.description'),
      tradeName(),
      label(0),
    ]) {
      expect(why(field)).toContain(words.errors.too_big);
    }
    expect(inputOf('business.name').value).toHaveLength(101);
    expect([tradeName().maxLength, label(0).maxLength]).toEqual([60, 100]);
    expect(one('[data-tab="business"] [data-slot="tab-issues"]').textContent).toContain('4');
  });

  it('offers every time zone of the browser and "UTC", and the stored one', async () => {
    await visit();
    const offered = [...zoneSelect().options].map((o) => o.value);
    expect(offered).toEqual(['UTC', ...Intl.supportedValuesOf('timeZone')]);
    expect(zoneSelect().value).toBe('UTC');
  });

  it('adds languages up to ten and removes down to one', async () => {
    await visit();
    expect(languages()).toEqual(['en']);
    const remove = () => one<HTMLButtonElement>('[data-remove-language]');
    expect(isOff(remove())).toBe(true);
    await press(remove());
    expect(languages()).toEqual(['en']);

    const pick = () => one<HTMLSelectElement>(`select[aria-label="${text.languages.pick}"]`);
    const add = () => one<HTMLButtonElement>('[data-add="language"]');
    await press(add());
    expect(languages()).toEqual(['en']);
    for (const tag of ['de', 'fr', 'es', 'it', 'pt', 'nl', 'pl', 'sv', 'da']) {
      expect([...pick().options].map((o) => o.value)).toContain(tag);
      await choose(pick(), tag);
      await press(add());
      expect([...pick().options].map((o) => o.value)).not.toContain(tag);
    }
    expect(languages()).toHaveLength(10);
    expect(isOff(add())).toBe(true);
    expect(describedBy(add())).toContain(text.languages.full);
    await choose(pick(), 'fi');
    await press(add());
    expect(languages()).toHaveLength(10);

    await click('[data-remove-language="1"]');
    expect(languages()).not.toContain('de');
    expect(document.activeElement).toBe(one('[data-remove-language="1"]'));
    await submit();
    expect(sent().business.languages).toEqual([
      'en',
      'fr',
      'es',
      'it',
      'pt',
      'nl',
      'pl',
      'sv',
      'da',
    ]);
  });

  it('shows a stored language it does not offer, and a refusal of one', async () => {
    stored.settings = settingsOf({
      business: { ...settingsOf().business, languages: ['gsw', 'en'] },
    });
    await visit();
    expect(languages()).toEqual(['gsw', 'en']);
    refuseWith({ path: 'settings.business.languages.0', code: 'invalid_format' });
    await click('[data-remove-language="1"]');
    await submit();
    expect(one('[data-setting="business.languages"] [role="alert"]').textContent).toBe(
      words.errors.invalid_format,
    );
  });
});

describe('a stored value that this browser does not know', () => {
  it('shows a language tag that Intl refuses as it is, and the page with it', async () => {
    stored.settings = settingsOf({
      business: { ...settingsOf().business, languages: ['en-a1', 'de'] },
    });
    // The server takes this tag.
    expect(() => parseAiSettings(stored.settings)).not.toThrow();
    await visit();
    expect(all('[data-language]').map((e) => e.querySelector('span')?.textContent)).toEqual([
      'en-a1',
      'German',
    ]);
  });
});

describe('what stands at the fields of this tab', () => {
  it('forgets the language chosen once it is added', async () => {
    await visit();
    const pick = () => one<HTMLSelectElement>(`select[aria-label="${text.languages.pick}"]`);
    await choose(pick(), 'de');
    await click('[data-add="language"]');
    await click('[data-remove-language="1"]');
    expect(pick().value).toBe('');
    await click('[data-add="language"]');
    expect(languages()).toEqual(['en']);
  });

  it('shows a stored time zone and currency that are not in its lists', async () => {
    stored.settings = settingsOf({
      business: { ...settingsOf().business, timeZone: 'Mars/Base' },
      prices: [price('a', 100, 'ZZZ')],
    });
    await visit();
    expect([zoneSelect().value, currency(0).value]).toEqual(['Mars/Base', 'ZZZ']);
    const offered = (i: number) => [...currency(i).options].map((o) => [o.value, o.text]);
    const listed = CURRENCY_CODES.map((code) => [code, code]);
    expect(offered(0)).toEqual([...listed, ['ZZZ', 'ZZZ']]);
    // Once a listed one is chosen, the stored one is gone from the list.
    await choose(currency(0), 'JPY');
    expect(currency(0).value).toBe('JPY');
    expect(offered(0)).toEqual(listed);
  });

  it('shows a refused time zone and a refused free trade at one input each', async () => {
    await visit();
    refuseWith(
      { path: 'settings.business.timeZone', code: 'time_zone' },
      { path: 'settings.playbook.trade', code: 'not_storable' },
    );
    await choose(zoneSelect(), 'Europe/Berlin');
    await choose(tradeSelect(), 'other');
    await type(tradeName(), 'Pools');
    await submit();
    expect(why(zoneSelect())).toContain(words.errors.time_zone);
    expect(why(tradeName())).toContain(words.errors.not_storable);
    expect(why(tradeSelect())).toBeNull();
  });

  it('marks each of its fields that both changed', async () => {
    await visit();
    const pick = one<HTMLSelectElement>(`select[aria-label="${text.languages.pick}"]`);
    await choose(pick, 'de');
    await click('[data-add="language"]');
    await choose(zoneSelect(), 'Europe/Berlin');
    await choose(tradeSelect(), 'hvac');
    const theirs = { ...settingsOf().business, languages: ['fr'], timeZone: 'Asia/Tokyo' };
    stored = {
      ...stored,
      settings: settingsOf({
        business: theirs,
        playbook: { trade: 'plumbing', usePriceNorms: false },
      }),
      version: 9,
    };
    await submit();
    for (const key of ['business.languages', 'business.timeZone', 'playbook.trade']) {
      expect(one(`[data-setting="${key}"] [data-kept]`).getAttribute('data-kept')).toBe('both');
    }
  });

  it('begins anew after a save that it held back and one that went through', async () => {
    await visit();
    await press(addPrice());
    await submit();
    expect(why(label(0))).toContain(words.errors.too_small);
    await type(label(0), 'Visit');
    await type(amount(0), '1');
    await submit();
    expect(sets()).toHaveLength(1);
    await press(addPrice());
    expect([why(label(1)), why(amount(1))]).toEqual([null, null]);
  });

  it('takes the last refusal away when the next save is held back', async () => {
    await visit();
    refuseWith({ path: 'settings', code: 'too_large' });
    await type(inputOf('business.name'), 'X');
    await submit();
    expect(one('[data-slot="failed-call"]').textContent).toBe(words.errors.too_large);
    await press(addPrice());
    await submit();
    expect(sets()).toHaveLength(1);
    expect(all('[data-slot="failed-call"]')).toEqual([]);
  });
});

describe('the trade', () => {
  it('has the list the server has built-in playbooks for', () => {
    expect([...TRADES]).toEqual([...PLACEHOLDER_PLAYBOOK_SLUGS]);
  });

  it('saves a trade of the list, a free one and none', async () => {
    await visit();
    expect(tradeSelect().value).toBe('');
    expect([...tradeSelect().options].map((o) => o.value)).toEqual(['', ...TRADES, 'other']);
    await choose(tradeSelect(), 'plumbing');
    expect(hasTradeName()).toBe(false);
    await submit();
    expect(sent().playbook.trade).toBe('plumbing');

    await choose(tradeSelect(), 'other');
    expect(tradeName().value).toBe('');
    await type(tradeName(), 'Pool cleaning');
    await submit();
    expect(sent().playbook.trade).toBe('Pool cleaning');

    await choose(tradeSelect(), '');
    expect(hasTradeName()).toBe(false);
    await submit();
    expect(sent().playbook.trade).toBe('');
  });

  it('shows a stored free trade as one, and keeps the input while it spells a listed one', async () => {
    stored.settings = settingsOf({ playbook: { trade: 'roofers', usePriceNorms: false } });
    await visit();
    expect([tradeSelect().value, tradeName().value]).toEqual(['other', 'roofers']);
    await type(tradeName(), 'hvac');
    expect([tradeSelect().value, tradeName().value]).toEqual(['other', 'hvac']);
    await press(discard());
    expect(tradeName().value).toBe('roofers');
  });

  it('says that the switch has no effect without playbooks, and keeps it usable', async () => {
    stored.settings = settingsOf({ playbook: { trade: 'hvac', usePriceNorms: true } });
    await visit();
    const help = () => one('[data-slot="price-norms-help"]').textContent;
    const sw = () =>
      one<HTMLButtonElement>('[data-setting="playbook.usePriceNorms"] [role="switch"]');
    expect(help()).toBe(text.priceNorms.builtIn);
    expect([sw().getAttribute('aria-checked'), isOff(sw())]).toEqual(['true', false]);
    await type(inputOf('business.name'), 'X');
    await submit();
    expect(sent().playbook.usePriceNorms).toBe(true);
    await press(sw());
    await submit();
    expect(sent().playbook.usePriceNorms).toBe(false);
  });

  it('says that ranges are quoted where playbooks are on', async () => {
    await visit({ features: [...FEATURES, 'knowledge.playbooks'] });
    expect(one('[data-slot="price-norms-help"]').textContent).toBe(text.priceNorms.published);
  });

  it('says of a trade outside the list what holds with and without playbooks', async () => {
    await visit();
    expect(describedBy(tradeSelect())).toContain(text.trade.help);
    await unmount();
    serve();
    // A playbook can be published for any trade, so "not in the list" does not mean "general".
    await visit({ features: [...FEATURES, 'knowledge.playbooks'] });
    expect(describedBy(tradeSelect())).toContain(text.trade.helpPublished);
    expect(describedBy(tradeSelect())).not.toContain(text.trade.help);
  });
});

describe('the prices', () => {
  it('takes 50 prices and no 51st', async () => {
    stored.settings = settingsOf({
      prices: Array.from({ length: 49 }, (_, i) => price(`p${i}`, i)),
    });
    await visit();
    expect(isOff(addPrice())).toBe(false);
    await press(addPrice());
    expect(rows()).toHaveLength(50);
    expect(isOff(addPrice())).toBe(true);
    expect(describedBy(addPrice())).toContain(text.prices.full);
    await press(addPrice(), 2);
    expect(rows()).toHaveLength(50);
    await type(label(49), 'last');
    await type(amount(49), '2');
    await submit();
    expect(sent().prices).toHaveLength(50);
    expect(sent().prices.at(-1)).toEqual(price('last', 200));
  });

  it.each([
    ['en', '1,250.50', '1250.50'],
    ['de', '1.250,50', '1250,50'],
  ])('reads money as %s writes it', async (language, typed, shown) => {
    await i18n.changeLanguage(language);
    await visit();
    await press(addPrice());
    await type(label(0), 'Inspection');
    await type(amount(0), typed);
    await submit();
    expect(sent().prices).toEqual([price('Inspection', 125050)]);
    // As the server's answer is shown again.
    expect(amount(0).value).toBe(shown);
  });

  it('keeps what was typed until it is saved, through a change of tab, and discards it', async () => {
    stored.settings = settingsOf({ prices: [price('Visit', 125000)] });
    await visit();
    expect(amount(0).value).toBe('1250.00');
    await type(amount(0), '99.5');
    await type(label(0), 'Call-out');
    await toTab('onOff');
    await toTab('business');
    expect(amount(0).value).toBe('99.5');
    await press(discard());
    expect([amount(0).value, label(0).value]).toEqual(['1250.00', 'Visit']);
  });

  it('sends nothing while an amount is none or too high or a name is empty', async () => {
    await visit();
    await press(addPrice());
    await type(amount(0), '12,5');
    await toTab('manner');
    await submit();
    expect(sets()).toEqual([]);
    expect(openTabNow()).toBe('business');
    expect(why(label(0))).toContain(words.errors.too_small);
    expect(why(amount(0))).toContain(words.errors.amount_invalid);
    expect(document.activeElement).toBe(label(0));
    expect(amount(0).value).toBe('12,5');

    await type(label(0), 'Visit');
    expect(why(label(0))).toBeNull();
    await type(amount(0), '10,000,000,000.01');
    expect(why(amount(0))).toContain(words.errors.too_big);
    await submit();
    expect(sets()).toEqual([]);
    expect(document.activeElement).toBe(amount(0));

    await type(amount(0), '10,000,000,000.00');
    await submit();
    expect(sent().prices).toEqual([price('Visit', 1_000_000_000_000)]);
  });

  it('reads the typed amount again in another currency', async () => {
    await visit();
    await press(addPrice());
    await type(label(0), 'Visit');
    await type(amount(0), '1500');
    await choose(currency(0), 'JPY');
    await submit();
    expect(sent().prices).toEqual([price('Visit', 1500, 'JPY')]);
    await choose(currency(0), 'KWD');
    await submit();
    expect(sent().prices).toEqual([price('Visit', 1_500_000, 'KWD')]);
    // The next price starts in the currency of the last.
    await press(addPrice());
    expect(currency(1).value).toBe('KWD');
  });

  it.each([
    ['en', 'KWD', '2,500', '.', '2,500.000', 2_500_000],
    ['en', 'USD', '2,500', '.', '2500', 250_000],
    ['de', 'KWD', '2.500', ',', '2.500,000', 2_500_000],
    ['de', 'USD', '2.500', ',', '2500', 250_000],
    ['en', 'KWD', '0,500', '.', '0.500', 500],
    ['de', 'KWD', '0.500', ',', '0,500', 500],
  ])(
    'in %s and %s does not store "%s", which has two readings, and says so',
    async (language, code, twice, sign, once, minor) => {
      await i18n.changeLanguage(language);
      await visit();
      await press(addPrice());
      await type(label(0), 'Visit');
      await choose(currency(0), code);
      await type(amount(0), twice);
      await submit();
      expect(sets()).toEqual([]);
      expect(why(amount(0))).toContain(en.records.field.twoReadings.replace('{{sign}}', sign));
      expect([amount(0).value, document.activeElement]).toEqual([twice, amount(0)]);
      // A name or another currency gives it no single reading.
      await type(label(0), 'Call-out');
      await choose(currency(0), 'EUR');
      await choose(currency(0), code);
      await submit();
      expect(sets()).toEqual([]);
      await type(amount(0), once);
      expect(why(amount(0))).toBeNull();
      await submit();
      expect(sent().prices).toEqual([price('Call-out', minor, code)]);
    },
  );

  it.each([
    ['en', '2500.000'],
    ['de', '2500,000'],
  ])(
    'in %s reads a stored amount without decimals again in another currency',
    async (language, shown) => {
      stored.settings = settingsOf({ prices: [price('Visit', 2500, 'JPY')] });
      await i18n.changeLanguage(language);
      await visit();
      expect(amount(0).value).toBe('2500');
      await choose(currency(0), 'KWD');
      await submit();
      expect(sent().prices).toEqual([price('Visit', 2_500_000, 'KWD')]);
      expect(amount(0).value).toBe(shown);
    },
  );

  it('keeps the text when the new currency cannot hold it, and says so', async () => {
    stored.settings = settingsOf({ prices: [price('Visit', 150)] });
    await visit();
    await choose(currency(0), 'JPY');
    expect(amount(0).value).toBe('1.50');
    await submit();
    expect(sets()).toEqual([]);
    expect(why(amount(0))).toContain(words.errors.amount_invalid);
  });

  it('removes a price, keeps what the others hold and moves the focus to the next', async () => {
    stored.settings = settingsOf({ prices: [price('a'), price('b'), price('c')] });
    await visit();
    await type(amount(2), '7.5');
    await click('[data-remove-price="1"]');
    expect([label(0).value, label(1).value, amount(1).value]).toEqual(['a', 'c', '7.5']);
    expect(document.activeElement).toBe(one('[data-remove-price="1"]'));
    await click('[data-remove-price="1"]');
    expect(document.activeElement).toBe(one('[data-remove-price="0"]'));
    await click('[data-remove-price="0"]');
    expect(rows()).toEqual([]);
    expect(document.activeElement).toBe(addPrice());
    expect(one('[data-slot="no-prices"]').textContent).toBe(text.prices.empty);
    await submit();
    expect(sent().prices).toEqual([]);
  });

  it('keeps a typed amount and marks the list after someone else saved', async () => {
    await visit();
    await press(addPrice());
    await type(label(0), 'Visit');
    await type(amount(0), '3.5');
    stored = { ...stored, settings: settingsOf({ enabled: true }), version: 9 };
    await submit();
    expect(amount(0).value).toBe('3.5');
    expect(one('[data-setting="prices"] [data-kept]').getAttribute('data-kept')).toBe('yours');
    await submit();
    expect(sent().prices).toEqual([price('Visit', 350)]);
    expect(sent().enabled).toBe(true);
  });

  it('shows a refusal of the server at its price, and one of the list under it', async () => {
    stored.settings = settingsOf({ prices: [price('a'), price('b')] });
    await visit();
    refuseWith(
      { path: 'settings.prices.1.currency', code: 'currency' },
      { path: 'settings.prices', code: 'too_big' },
    );
    await type(label(0), 'z');
    await submit();
    expect(why(currency(1))).toContain(words.errors.currency);
    expect(why(currency(0))).toBeNull();
    expect(one('[data-setting="prices"] > [role="alert"]').textContent).toBe(words.errors.too_big);
  });
});

describe('an amount as text', () => {
  it.each([
    ['en', '1250', 'USD', 125000],
    ['en', '1,250.5', 'USD', 125050],
    ['en', ' .5 ', 'USD', 50],
    ['en', '0', 'USD', 0],
    ['fr', '1 250,50', 'EUR', 125050],
    ['de-CH', '1’250.50', 'CHF', 125050],
    ['ar-EG', '١٬٢٥٠٫٥٠', 'EGP', 125050],
    ['en-IN', '1,50,000', 'INR', 15000000],
    ['en', '1,250', 'JPY', 1250],
  ])('%s reads "%s" (%s)', (language, typed, code, minor) => {
    expect(parseAmount(typed, language, code)).toBe(minor);
  });

  it.each([
    ['en', '', 'USD'],
    ['en', '.', 'USD'],
    ['en', '1,5', 'USD'],
    ['en', '1,25,0', 'USD'],
    ['en', '-1', 'USD'],
    ['en', '1e3', 'USD'],
    ['en', '1.234', 'USD'],
    ['en', '1.2.3', 'USD'],
    ['en', '1.5', 'JPY'],
    ['de', '1250.50', 'EUR'],
  ])('%s refuses "%s" (%s)', (language, typed, code) => {
    expect(parseAmount(typed, language, code)).toBeNull();
  });

  it('reads back what it writes, and an input stores it', () => {
    for (const language of ['en', 'de', 'fr', 'es', 'ar-EG', 'en-IN', 'ar-XB']) {
      for (const code of ['EUR', 'JPY', 'KWD', 'CLF']) {
        for (const minor of [0, 5, 500, 2500, 125050, 999_999_999_999]) {
          const written = formatAmount(minor, language, code);
          expect(parseAmount(written, language, code)).toBe(minor);
          expect(typedAmount(written, language, code), `${language} ${written}`).toBe(minor);
        }
      }
    }
  });

  it.each([
    ['en', ' 2,500 ', 'KWD'],
    ['en', '2,500', 'CLF'],
    ['ar-XB', '2,500', 'KWD'],
    ['mr', '२,५००', 'KWD'],
    ['fr', '2.500', 'KWD'],
  ])('in %s no input stores "%s" (%s)', (language, typed, code) => {
    expect(typedAmount(typed, language, code)).toBeNull();
  });

  it.each([
    ['en', '2.500', 'KWD', 2500],
    ['en', '12,500,000', 'KWD', 12_500_000_000],
    ['de', '2,500', 'KWD', 2500],
    ['de-CH', '2’500', 'KWD', 2_500_000],
    ['ar-EG', '٢٬٥٠٠', 'KWD', 2_500_000],
  ])('in %s an input stores "%s" (%s), which has one reading', (language, typed, code, minor) => {
    expect(typedAmount(typed, language, code)).toBe(minor);
  });
});

describe('a workspace that is read-only', () => {
  it('shows everything and changes nothing', async () => {
    stored.settings = settingsOf({
      prices: [price('a')],
      business: { ...settingsOf().business, languages: ['en', 'de'] },
      playbook: { trade: 'Pools', usePriceNorms: false },
    });
    await visit({ stage: 'restricted' });
    for (const button of all(
      '[data-add="price"], [data-add="language"], [data-remove-price], [data-remove-language]',
    )) {
      expect(isOff(button)).toBe(true);
      expect(describedBy(button)).toContain(words.readOnly);
    }
    await press(addPrice());
    await press(one<HTMLButtonElement>('[data-remove-price="0"]'));
    await choose(zoneSelect(), 'Europe/Berlin');
    await choose(tradeSelect(), 'hvac');
    await choose(currency(0), 'EUR');
    expect([rows().length, zoneSelect().value, tradeSelect().value, currency(0).value]).toEqual([
      1,
      'UTC',
      'other',
      'USD',
    ]);
    expect(tradeName().readOnly).toBe(true);
    expect([label(0).readOnly, amount(0).readOnly, inputOf('business.name').readOnly]).toEqual([
      true,
      true,
      true,
    ]);
  });
});
