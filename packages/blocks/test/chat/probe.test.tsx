// What was tried to break the chat (step TUI16S13): answers and conversations at their largest,
// readings that come late, a configuration and a language that change under an open card; and a
// person whose role hides a field, whose name, id and value are looked for in everything the block
// draws. The block is the real one, its list included.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type AskPart,
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { MAX_MESSAGES } from '../../src/blocks/chat/conversation.ts';
import { chatBlock } from '../../src/blocks/chat/definition.ts';
import { formatDateTime } from '../../src/fields/format.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import {
  click,
  itemType,
  QTY,
  row,
  SECRET,
  STATUS,
  setValue,
  TITLE,
  TYPE,
  wait,
} from '../list/helpers.tsx';
import { proposal, UNTIL, type World, world } from './proposal-helpers.tsx';
import {
  answer,
  type Call,
  conversation,
  decideRunner,
  listRunner,
  MARKER,
  question,
  reply,
  words,
} from './runner.ts';

const NODE = {
  id: '0190a2c4-0000-7000-8000-0000000000c1',
  type: 'chat',
  v: 1,
  settings: {},
} as BlockNode;

/** A runner whose list, deletions and decisions all wait for the test. */
function runnerOf() {
  const { runner, ...decides } = decideRunner();
  const lists = listRunner();
  const { list, remove } = lists.runner;
  return {
    ...decides,
    listed: lists.listed,
    removed: lists.removed,
    runner: { ...runner, ...(list ? { list } : {}), ...(remove ? { remove } : {}) },
  };
}

let page: Mounted;
let registry: BlockRegistry;
let fake: ReturnType<typeof runnerOf>;
let w: World;
/** The record types the person has now. */
let types: ResolvedRecordType[];

beforeAll(async () => {
  // The code of the chart too, so that no test waits for it.
  await Promise.all([chatBlock.component(), import('../../src/blocks/chat/parts/PartChart.tsx')]);
}, 30_000);
beforeEach(() => {
  page = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  fake = runnerOf();
  w = world();
  types = [w.type];
  w.runtime.useTotals = () => ({
    status: 'success',
    groups: [{ key: 'open', values: [3] }],
    truncated: false,
    error: null,
  });
});
afterEach(async () => {
  page.unmount();
  if (i18n.language !== 'en') await i18n.changeLanguage('en');
});

const draw = () =>
  page.render(
    <BlockRuntimeContext.Provider
      value={{
        ...w.runtime,
        recordTypes: types,
        features: ['core', 'ai.chat', 'ai.history', 'ai.actions'],
        useAsk: () => fake.runner,
      }}
    >
      <BlockBoundary registry={registry} node={NODE} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
const last = <I, O>(calls: Call<I, O>[]): Call<I, O> => {
  const call = calls.at(-1);
  if (!call) throw new Error('no such call');
  return call;
};
const named = (name: string, root: ParentNode = document) =>
  [...root.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );
const items = (...ids: string[]) => ({
  items: ids.map((id, i) => ({
    id,
    title: `Talk ${id}`,
    updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 60 - i)).toISOString(),
    closed: false,
  })),
  nextCursor: null,
});
/** The block with its list of three conversations. */
async function start() {
  await draw();
  for (let i = 0; i < 100 && !page.host.querySelector('[data-slot="chat-block"]'); i++) {
    await wait(10);
  }
  await last(fake.listed).resolve(items('c1', 'c2', 'c3'));
}
const text = () => page.host.textContent ?? '';
const answers = () => [...page.host.querySelectorAll('li[data-role="assistant"]')];
const cards = () => [...page.host.querySelectorAll('[data-slot="proposal-card"]')];
const said = () => page.host.querySelector('p.sr-only[role="status"]')?.textContent;
const buttonsOf = (el: Element | undefined) =>
  [...(el?.querySelectorAll('button') ?? [])].map((b) => b.textContent);

/** Opens `c1` with one answer of these parts. */
async function opened(...parts: AskPart[]) {
  await start();
  await click(named('Talk c1'));
  await last(fake.got).resolve(conversation('c1', [question(1, 'What?'), reply(2, parts)]));
}
const table = (fieldIds: string[]): AskPart => ({
  kind: 'table',
  typeId: TYPE,
  ids: [row(1).id],
  fieldIds,
});
const chart = (field: string): AskPart => ({
  kind: 'chart',
  typeId: TYPE,
  query: { typeId: TYPE, groupBy: { field }, measures: [{ fn: 'count' }] },
  chart: 'bar',
});
const record: AskPart = { kind: 'record', typeId: TYPE, id: row(1).id };
const numbered = (n: number) => `0190a2c4-0000-7000-8000-0000000000a${n}`;

describe('at its largest', () => {
  it('six parts and three proposals in one answer: in their order, each decided for itself', async () => {
    const three = [1, 2, 3].map((n) =>
      proposal({ proposalId: numbered(n), values: { [QTY]: 10 * n } }),
    );
    const parts = [
      ...words('Nine things.'),
      record,
      table([TITLE]),
      chart(STATUS),
      three[0],
      record,
      table([QTY]),
      three[1],
      chart(STATUS),
      three[2],
    ] as AskPart[];
    await start();
    const input = page.host.querySelector('form input');
    await setValue(input, 'What?');
    await click(named('Ask'));
    await last(fake.conversed).resolve(answer('c1', 2, parts));
    const slots = [
      ...page.host.querySelectorAll(
        'li > [data-slot="record-chip"], [data-slot="part-table"], [data-slot="answer-chart"], [data-slot="proposal-card"]',
      ),
    ].map((el) => el.getAttribute('data-slot'));
    expect(slots).toEqual([
      'record-chip',
      'part-table',
      'answer-chart',
      'proposal-card',
      'record-chip',
      'part-table',
      'proposal-card',
      'answer-chart',
      'proposal-card',
    ]);
    expect(said()).toBe(
      'Assistant: Nine things. With 2 tables. With 2 charts. With 2 records. With 3 proposals.',
    );

    await click(named('Confirm', cards()[1]));
    expect(fake.confirm.mock.calls).toEqual([[numbered(2)]]);
    // The others can be pressed while the first is on its way, and each says its own end.
    await click(named('Dismiss', cards()[2]));
    await last(fake.dismissed).resolve();
    await last(fake.confirmed).fail('PROPOSAL_EXPIRED');
    expect(cards().map((c) => c.getAttribute('data-state'))).toEqual([
      'proposed',
      'expired',
      'dismissed',
    ]);
    expect(buttonsOf(cards()[0])).toEqual(['Dismiss', 'Confirm']);
    expect(fake.confirm).toHaveBeenCalledTimes(1);
    expect(fake.dismiss.mock.calls).toEqual([[numbered(3)]]);
  });

  it('40 messages: all there, nothing more is asked, and an open card can still be confirmed', async () => {
    await start();
    await click(named('Talk c1'));
    const many = Array.from({ length: MAX_MESSAGES / 2 }, (_, i) => [
      question(2 * i + 1, `Q${i + 1}?`),
      reply(2 * i + 2, i === 7 ? [proposal()] : words(`A${i + 1}.`)),
    ]).flat();
    await last(fake.got).resolve(conversation('c1', many));
    expect(answers()).toHaveLength(MAX_MESSAGES / 2);
    expect(text()).toContain('A20.');
    expect(text()).toContain('This conversation is full. Start a new one.');
    expect(page.host.querySelector('form input')).toBeNull();
    await click(named('Confirm'));
    await last(fake.confirmed).resolve({ state: 'confirmed', typeId: TYPE, recordId: row(1).id });
    expect(cards()[0]?.getAttribute('data-state')).toBe('confirmed');
  });
});

describe('late and quick', () => {
  it('a conversation opened, deleted and opened again before its first reading came', async () => {
    await start();
    await click(named('Talk c1'));
    const first = last(fake.got);
    await click(named('Delete: Talk c1'));
    await click(named('Delete', document.querySelector('[role="dialog"]') ?? undefined));
    // Its entry is pressed again while it is being deleted.
    await click(named('Talk c1'));
    await last(fake.removed).resolve();
    expect(named('Talk c1')).toBeUndefined();
    await first.resolve(conversation('c1', [question(1, 'Q?'), reply(2, [proposal()])]));
    if (last(fake.got) !== first) await last(fake.got).fail('NOT_FOUND');
    expect(cards()).toEqual([]);
    expect(answers()).toEqual([]);
    expect(text()).not.toContain('Q?');

    // From one to the other and back: only the reading of the last one is drawn.
    await click(named('Talk c2'));
    const two = last(fake.got);
    await click(named('Talk c3'));
    const three = last(fake.got);
    await click(named('Talk c2'));
    const again = last(fake.got);
    await three.resolve(conversation('c3', [question(1, 'Three?'), reply(2, [proposal()])]));
    await two.resolve(conversation('c2', [question(1, 'Old?'), reply(2, [proposal()])]));
    expect(text()).not.toMatch(/Three\?|Old\?/);
    await again.resolve(conversation('c2', [question(1, 'Two?'), reply(2, words('Yes.'))]));
    expect(answers().map((a) => a.textContent)).toEqual(['Assistant:Yes.']);
    expect(cards()).toEqual([]);
  });

  it('the reading after a Confirm comes after the next question was answered', async () => {
    await opened(proposal());
    await click(named('Confirm'));
    await last(fake.confirmed).resolve({ state: 'confirmed', typeId: TYPE, recordId: row(1).id });
    const late = last(fake.got);
    await setValue(page.host.querySelector('form input'), 'And now?');
    await click(named('Ask'));
    await last(fake.conversed).resolve(answer('c1', 4, [proposal({ proposalId: numbered(4) })]));
    // It was made before the second question, and before the Confirm was written down.
    await late.resolve(conversation('c1', [question(1, 'What?'), reply(2, [proposal()])]));
    expect(cards().map((c) => c.getAttribute('data-state'))).toEqual(['confirmed', 'proposed']);
    expect(text()).toContain('And now?');
    expect(fake.confirm).toHaveBeenCalledTimes(1);
  });
});

describe('what changes under an open card', () => {
  it('its type leaves the configuration, and comes back', async () => {
    await opened(proposal(), table([TITLE]), chart(STATUS), record);
    expect(buttonsOf(cards()[0])).toEqual(['Dismiss', 'Confirm']);
    types = [];
    await draw();
    expect(buttonsOf(cards()[0])).toEqual(['Dismiss', 'Ask again']);
    const [first] = answers();
    expect(first?.textContent).toContain('Update Not available');
    expect(first?.textContent).not.toMatch(/Item|Title|Quantity|New name|Open/);
    expect(first?.innerHTML).not.toMatch(/Item|Title|Quantity|New name/);
    types = [w.type];
    await draw();
    expect(buttonsOf(cards()[0])).toEqual(['Dismiss', 'Confirm']);
    expect(fake.confirm).not.toHaveBeenCalled();
  });

  it('the language', async () => {
    types = [{ ...itemType(), name: { en: 'Item', de: 'Artikel' } }];
    const long = `${'a'.repeat(400)}END`;
    await opened(proposal({ values: { [TITLE]: long, [QTY]: 1234.5 } }));
    await click(named('Show all'));
    await act(async () => void (await i18n.changeLanguage('de')));
    const [card] = cards();
    expect(card?.querySelector('h3')?.textContent).toBe('Update Artikel');
    expect(card?.textContent).toContain('1.234,5');
    expect(card?.textContent).toContain(formatDateTime(UNTIL, 'de'));
    // What was opened to be read stays open, and nothing was sent.
    expect(card?.textContent).toContain('END');
    expect(buttonsOf(card)).toEqual(['Dismiss', 'Confirm']);
    await click(named('Confirm'));
    await last(fake.confirmed).resolve({ state: 'confirmed', typeId: TYPE, recordId: row(1).id });
    expect(said()).toBe('Updated Artikel: Item 1.');
    expect(fake.confirm).toHaveBeenCalledTimes(1);
  });
});

describe('a role that hides a field', () => {
  const NAME = 'Secret code';
  const VALUE = 'kestrel-4711';
  /** Nothing drawn, no attribute, no address and no word of the live region tells of it. */
  const expectNothingOfIt = () => {
    for (const hidden of [SECRET, NAME, VALUE, MARKER]) {
      expect(document.body.innerHTML).not.toContain(hidden);
    }
  };

  it('is told by no table, chart, card, conflict, refusal or announcement', async () => {
    // As no server would answer: the hidden field stands in every part and even in the record.
    const told = row(1);
    Object.assign(told.values, { [SECRET]: VALUE });
    w = world({ rows: [told] });
    types = [w.type];
    const asked: unknown[] = [];
    w.runtime.useTotals = (query) => {
      asked.push(query);
      return {
        status: 'success',
        groups: [{ key: VALUE, values: [1] }],
        truncated: false,
        error: null,
      };
    };
    w.runtime.useRecordOpener = () => ({ hrefOf: (_type, id) => `/r/${id}`, open: () => {} });
    const whole = proposal({ proposalId: numbered(1), values: { [QTY]: 5 } });
    const holding = proposal({ proposalId: numbered(2), values: { [QTY]: 5, [SECRET]: VALUE } });
    await opened(table([TITLE, SECRET]), table([SECRET]), chart(SECRET), holding, whole, record);
    expectNothingOfIt();
    expect(text()).toContain('1 column is not available.');
    expect(text()).toContain('This chart is not available.');
    expect(asked).toEqual([]);
    // The card that cannot say all of it does not offer it.
    expect(buttonsOf(cards()[0])).toEqual(['Dismiss', 'Ask again']);

    await click(named('Confirm', cards()[1]));
    await last(fake.confirmed).fail('CONFLICT', [{ path: SECRET, code: 'invalid' }], {
      fields: [SECRET],
      current: told,
    });
    expectNothingOfIt();
    // Still what was said when it was opened: the result waits for the reading.
    expect(said()).toBe('Title of c1');
    await last(fake.got).resolve(
      conversation('c1', [
        question(1, 'What?'),
        reply(2, [holding, { ...whole, state: 'failed', code: 'conflict' }]),
      ]),
    );
    expectNothingOfIt();
    expect(said()).toBe('Failed. The record changed in the meantime. Ask again.');
    // Not even that a field it may not name was changed.
    expect(cards()[1]?.textContent).not.toMatch(/Changed|Not available/);

    // The same for a refused value, and for a question that fails.
    await click(named('Dismiss', cards()[0]));
    await last(fake.dismissed).fail('VALIDATION', [{ path: SECRET, code: 'read_only_field' }]);
    expectNothingOfIt();
    await last(fake.got).fail('INTERNAL', [{ path: SECRET, code: 'x' }]);
    await setValue(page.host.querySelector('form input'), 'And now?');
    await click(named('Ask'));
    await last(fake.conversed).fail('VALIDATION', [{ path: SECRET, code: 'unknown_field' }]);
    expect(page.host.querySelector('[role="alert"]')).not.toBeNull();
    expectNothingOfIt();
  });
});
