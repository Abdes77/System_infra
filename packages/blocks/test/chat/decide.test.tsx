// Deciding a proposed change (step TUI16S10): a press is sent once and with the proposal's id only,
// and the card says what the server answered, in whatever order the answers, the readings, the
// other tab and the clock come. The block is the real one; the view its hook gives is noted, so
// that a test opens and rereads a conversation as the list does.
import type { BlockNode } from '@erp/config';
import { act, StrictMode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
import type { ProposalPart } from '../../src/blocks/chat/proposal.ts';
import type { ConversationView } from '../../src/blocks/chat/useConversation.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { click, QTY, row, STATUS, setValue, TITLE, TYPE, wait } from '../list/helpers.tsx';
import {
  button as anyButton,
  card,
  cells,
  OTHER,
  proposal,
  type World,
  world,
} from './proposal-helpers.tsx';
import {
  answer,
  type Call,
  conversation,
  decideRunner,
  MARKER,
  question,
  reply,
  words,
} from './runner.ts';

const noted = vi.hoisted(() => ({ view: null as unknown }));
vi.mock('../../src/blocks/chat/useConversation.ts', async (original) => {
  const real = await original<typeof import('../../src/blocks/chat/useConversation.ts')>();
  return {
    ...real,
    useConversation: () => {
      const view = real.useConversation();
      noted.view = view;
      return view;
    },
  };
});
const now = () => noted.view as ConversationView;

const NODE = {
  id: '0190a2c4-0000-7000-8000-0000000000c1',
  type: 'chat',
  v: 1,
  settings: {},
} as BlockNode;
const ID = proposal().proposalId;
const DONE = { state: 'confirmed' as const, typeId: TYPE, recordId: row(1).id, version: 2 };
const UNKNOWN = 'It is not known whether this was done.';
const LIMIT = 'A limit of this workspace is reached, so this cannot be done now.';
const CHANGED = 'This record changed after the proposal was made.';
const UNTIL_CONFIRMED = 'Nothing changes until you confirm.';

let page: Mounted;
let registry: BlockRegistry;
let fake: ReturnType<typeof decideRunner>;
let w: World;

beforeAll(async () => {
  await chatBlock.component();
});
beforeEach(() => {
  page = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  fake = decideRunner();
  w = world();
});
afterEach(() => {
  page.unmount();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const draw = () =>
  page.render(
    <StrictMode>
      <BlockRuntimeContext.Provider
        value={{
          ...w.runtime,
          features: ['core', 'ai.chat', 'ai.history', 'ai.actions'],
          useAsk: () => fake.runner,
        }}
      >
        <BlockBoundary registry={registry} node={NODE} emit={() => {}} />
      </BlockRuntimeContext.Provider>
    </StrictMode>,
  );
const last = <I, O>(calls: Call<I, O>[]): Call<I, O> => {
  const call = calls.at(-1);
  if (!call) throw new Error('no such call');
  return call;
};
const holding = (id: string, parts: AskPart[], more = {}) =>
  conversation(id, [question(1, 'Rename it?'), reply(2, parts, more)]);
const withheld = (id = 'c1') => holding(id, [], { withheld: true });
/** The next reading brings the answer with this proposal. */
const reads = (more: Partial<ProposalPart> = {}) =>
  last(fake.got).resolve(holding('c1', [proposal(more)]));
const open = (id: string) => act(async () => now().open(id));
/** A conversation that was opened and holds one proposal. */
async function start(more: Partial<ProposalPart> = {}) {
  await draw();
  for (let i = 0; i < 100 && !page.host.querySelector('[data-slot="chat-block"]'); i++) {
    await wait(10);
  }
  await open('c1');
  await reads(more);
}
const button = (name: string) => anyButton(page, name);
const buttons = () => [...(card(page)?.querySelectorAll('button') ?? [])].map((b) => b.textContent);
const main = () => card(page)?.querySelector('button[data-variant="default"]')?.textContent;
const text = () => page.host.textContent ?? '';
const cardText = () => card(page)?.textContent ?? '';
const line = () => card(page)?.querySelector<HTMLElement>('[data-slot="proposal-state"] p');
const decided = () =>
  [...page.host.querySelectorAll('[data-slot="proposal-decided"]')].map((p) => p.textContent);
const said = () => page.host.querySelector('p.sr-only[role="status"]')?.textContent;
/** Everything the live region says from now on. */
function listen() {
  const heard: (string | null)[] = [];
  const region = page.host.querySelector('p.sr-only[role="status"]');
  if (!region) throw new Error('no live region');
  const watch = new MutationObserver(() => {
    if (region.textContent) heard.push(region.textContent);
  });
  watch.observe(region, { childList: true, characterData: true, subtree: true });
  return heard;
}

describe('one press', () => {
  it('two presses call confirm once', async () => {
    await start();
    const confirm = button('Confirm') as HTMLElement;
    // In one frame, before anything is drawn again.
    await act(async () => {
      confirm.click();
      confirm.click();
    });
    expect(fake.confirmed).toHaveLength(1);
    expect(buttons()).toEqual(['Dismiss', 'Confirming…']);
    for (const b of card(page)?.querySelectorAll('button') ?? []) expect(b.disabled).toBe(true);
    expect(card(page)?.getAttribute('aria-busy')).toBe('true');
    // It may be done any moment now.
    expect(cardText()).not.toContain(UNTIL_CONFIRMED);
    expect(cardText()).not.toContain('Waiting for you to confirm.');

    // The answer is shown at once, before the conversation was read again.
    await last(fake.confirmed).resolve(DONE);
    expect(line()?.textContent).toBe('Confirmed.');
    expect(buttons()).toEqual([]);
    expect(card(page)?.getAttribute('aria-busy')).toBe('false');
    expect(fake.got).toHaveLength(2);
    await reads({ state: 'confirmed' });
    expect(line()?.textContent).toBe('Confirmed.');
    expect(cells(page)[0]).toEqual(['Title', 'New name']);
    expect(fake.confirmed).toHaveLength(1);
    expect(fake.got).toHaveLength(2);
  });

  it('sends nothing but the id of the proposal', async () => {
    await start();
    await click(button('Confirm'));
    await last(fake.confirmed).fail('QUOTA_EXCEEDED');
    await reads();
    await click(button('Dismiss'));
    expect(buttons()).toEqual(['Dismissing…', 'Confirm']);
    expect(fake.confirm.mock.calls).toEqual([[ID]]);
    expect(fake.dismiss.mock.calls).toEqual([[ID]]);
  });

  it('confirm and dismiss at once', async () => {
    for (const [first, second, calls] of [
      ['Confirm', 'Dismiss', [1, 0]],
      ['Dismiss', 'Confirm', [0, 1]],
    ] as const) {
      fake = decideRunner();
      await start();
      const [a, b] = [button(first), button(second)] as HTMLElement[];
      await act(async () => {
        a?.click();
        b?.click();
      });
      expect([fake.confirmed.length, fake.dismissed.length]).toEqual(calls);
      page.unmount();
      page = mount();
    }
  });

  it('a create names the record it made', async () => {
    w.labels = { [OTHER]: 'Lamp' };
    await start({ action: 'create', recordId: undefined, values: { [TITLE]: 'Lamp' } });
    await click(button('Confirm'));
    await last(fake.confirmed).resolve({ ...DONE, recordId: OTHER });
    expect(card(page)?.querySelector('[data-slot="record-chip"]')?.textContent).toBe('Lamp Item');
    expect(said()).toBe('Created Item: Lamp.');
  });

  it('attack 7: presses that meet', async () => {
    // Every button of the card in one frame, twice: one call, and one more changes nothing.
    await start();
    const all = [button('Confirm'), button('Dismiss'), button('Confirm'), button('Dismiss')];
    await act(async () => {
      for (const b of all) b?.click();
    });
    expect([fake.confirmed.length, fake.dismissed.length]).toEqual([1, 0]);
    await last(fake.confirmed).resolve(DONE);
    await act(async () => {
      for (const b of all) b?.click();
    });
    expect([fake.confirmed.length, fake.dismissed.length]).toEqual([1, 0]);
    page.unmount();
    page = mount();
    fake = decideRunner();

    // The other tab confirmed: a dismiss is refused and the card turns to what is.
    await start();
    await click(button('Dismiss'));
    await last(fake.dismissed).fail('PROPOSAL_NOT_OPEN');
    await reads({ state: 'confirmed' });
    expect(line()?.textContent).toBe('Confirmed.');
    expect(cardText()).toContain('This proposal can no longer be confirmed or dismissed.');
    expect(cardText()).not.toContain('Nothing was changed');
    expect(buttons()).toEqual([]);

    // Both tabs confirm: the server answers the same to the second one.
    await open('c1');
    await reads();
    expect(line()?.textContent).toBe('Confirmed.');

    // After the hour, and after the access changed.
    page.unmount();
    page = mount();
    fake = decideRunner();
    await start();
    await click(button('Confirm'));
    await last(fake.confirmed).fail('PROPOSAL_EXPIRED');
    expect(line()?.textContent).toBe('Expired. Ask again.');
    await reads({ state: 'expired' });
    expect(cardText().match(/expired/gi)).toHaveLength(1);
    expect(fake.confirmed).toHaveLength(1);

    page.unmount();
    page = mount();
    fake = decideRunner();
    await start();
    await click(button('Confirm'));
    await last(fake.confirmed).fail('CONVERSATION_CLOSED');
    await last(fake.got).resolve(conversation('c1', [], true));
    expect(card(page)).toBeNull();
    expect(text()).toContain('This conversation ended because your access changed.');

    // After the record was deleted: refused, and nothing says that it was done.
    page.unmount();
    page = mount();
    fake = decideRunner();
    await start();
    await click(button('Confirm'));
    w.rows = [];
    w.labels = {};
    await last(fake.confirmed).fail('FORBIDDEN');
    await reads({ state: 'failed', code: 'not_found' });
    expect(line()?.textContent).toBe(
      'Failed. You may not make this change, or what it is about no longer exists.',
    );
    expect(cardText()).not.toContain('Item 1');
    expect(buttons()).toEqual(['Ask again']);

    // After the conversation was deleted, in another tab: the card goes, whatever was pressed.
    page.unmount();
    page = mount();
    fake = decideRunner();
    w = world();
    await start();
    await click(button('Confirm'));
    await last(fake.confirmed).fail('NOT_FOUND');
    await last(fake.got).fail('NOT_FOUND');
    expect(card(page)).toBeNull();
    expect(text()).toContain('This conversation no longer exists.');
    expect(fake.confirmed).toHaveLength(1);
  });
});

describe('what the server answers', () => {
  it('every answer of the server', async () => {
    type Row = [
      code: string,
      /** What the reading after it brings. */
      then: Partial<ProposalPart>,
      state: string,
      note: string | null,
      offered: string[],
    ];
    const rows: Row[] = [
      [
        'CONFLICT',
        { state: 'failed', code: 'conflict' },
        'Failed. The record changed in the meantime. Ask again.',
        null,
        ['Ask again'],
      ],
      [
        'FORBIDDEN',
        { state: 'failed', code: 'forbidden' },
        'Failed. You may not make this change, or what it is about no longer exists.',
        null,
        ['Ask again'],
      ],
      [
        'VALIDATION',
        { state: 'failed', code: 'invalid' },
        'Failed. This change is not valid, so it was not made. Ask again.',
        null,
        ['Ask again'],
      ],
      [
        'PROPOSAL_LIMIT',
        { state: 'failed', code: 'limit_runs' },
        `Failed. ${LIMIT}`,
        null,
        ['Ask again'],
      ],
      ['PROPOSAL_EXPIRED', { state: 'expired' }, 'Expired. Ask again.', null, ['Ask again']],
      ['QUOTA_EXCEEDED', {}, 'Waiting for you to confirm.', LIMIT, ['Dismiss', 'Confirm']],
      [
        'TENANT_READ_ONLY',
        {},
        'Waiting for you to confirm.',
        'This workspace is read-only until the payment is made. Questions cannot be asked now.',
        ['Dismiss', 'Confirm'],
      ],
      [
        'PROPOSAL_NOT_OPEN',
        { state: 'dismissed' },
        'Dismissed. Nothing was changed.',
        'This proposal can no longer be confirmed or dismissed.',
        [],
      ],
    ];
    for (const [code, then, state, note, offered] of rows) {
      await start();
      await click(button('Confirm'));
      await last(fake.confirmed).fail(code);
      if (code !== 'PROPOSAL_NOT_OPEN') expect(line()?.textContent, code).toBe(state);
      await reads(then);
      expect(line()?.textContent, code).toBe(state);
      const notes = [...(card(page)?.querySelectorAll('p') ?? [])].map((p) => p.textContent);
      if (note !== null) expect(notes, code).toContain(note);
      expect(cardText(), code).not.toContain(UNKNOWN);
      expect(buttons(), code).toEqual(offered);
      expect(said(), code).toBe(
        then.state ? [state, note].filter(Boolean).join(' ') : (note ?? ''),
      );
      expect(page.host.innerHTML, code).not.toContain(MARKER);
      page.unmount();
      page = mount();
      fake = decideRunner();
    }

    // Refusals after which the card is gone, whatever they say before the reading is there.
    const gone: [string, string, () => Promise<void>, string][] = [
      [
        'CONVERSATION_CLOSED',
        'This conversation ended because your access changed. Start a new one.',
        () => last(fake.got).resolve(conversation('c1', [], true)),
        'This conversation ended because your access changed. Start a new one.',
      ],
      [
        'PROPOSAL_WITHHELD',
        'This answer uses records you may no longer read. Ask again.',
        () => last(fake.got).resolve(withheld()),
        'This answer uses records you may no longer read, so it is not shown.',
      ],
      [
        'NOT_FOUND',
        'You may not make this change, or what it is about no longer exists.',
        () => last(fake.got).fail('NOT_FOUND'),
        'This conversation no longer exists. Start a new one.',
      ],
    ];
    for (const [code, first, reading, then] of gone) {
      await start();
      await click(button('Confirm'));
      await last(fake.confirmed).fail(code);
      expect(line()?.textContent, code).toBe(first);
      await reading();
      expect(card(page), code).toBeNull();
      expect(text(), code).toContain(then);
      expect(decided(), code).toEqual([]);
      page.unmount();
      page = mount();
      fake = decideRunner();
    }

    // A support session or a preview began: the cards go and the conversation is kept no more.
    await start();
    await click(button('Confirm'));
    await last(fake.confirmed).fail('HISTORY_UNAVAILABLE');
    expect(now().kept).toBe(false);
    expect(card(page)).toBeNull();
    expect(decided()).toEqual(['This proposal can no longer be confirmed or dismissed.']);
    expect(said()).toBe('This proposal can no longer be confirmed or dismissed.');
    expect(fake.got).toHaveLength(1);
  });

  it('a refusal that is not about the change says neither that it is not valid nor that the record changed', async () => {
    const FAILED = 'This did not work. Try again.';
    const untrue = /not valid|record changed|no longer be confirmed/;
    const workflow = {
      action: 'workflow',
      typeId: undefined,
      recordId: undefined,
      values: undefined,
      workflowName: 'Close the task',
    } as const;
    const rows: [
      Partial<ProposalPart>,
      () => Promise<void>,
      Partial<ProposalPart>,
      string,
      string[],
    ][] = [
      // The workspace lost a feature: the server did not even look at the proposal.
      [
        {},
        () =>
          last(fake.confirmed).fail('VALIDATION', [{ path: 'proposalId', code: 'feature_off' }]),
        {},
        'Waiting for you to confirm.',
        ['Dismiss', 'Confirm'],
      ],
      [
        workflow,
        () => last(fake.confirmed).fail('CONFLICT', undefined, { reason: 'command_used' }),
        { ...workflow, state: 'failed', code: 'command_used' },
        `Failed. ${FAILED}`,
        ['Ask again'],
      ],
    ];
    for (const [part, refuse, then, state, offered] of rows) {
      await start(part);
      await click(button('Confirm'));
      await refuse();
      expect(line()?.textContent).toBe(FAILED);
      expect(cardText()).not.toMatch(untrue);
      await reads(then);
      expect(line()?.textContent).toBe(state);
      expect(cardText().split(FAILED)).toHaveLength(2);
      expect(cardText()).not.toMatch(untrue);
      expect(buttons()).toEqual(offered);
      page.unmount();
      page = mount();
      fake = decideRunner();
    }
    // What is wrong with a value of it still says so.
    await start();
    await click(button('Confirm'));
    await last(fake.confirmed).fail('VALIDATION', [{ path: `values.${TITLE}`, code: 'required' }]);
    expect(line()?.textContent).toContain('This change is not valid');
  });

  it('a locked workspace, a session that ended or a sign-in too weak did nothing, and the card says why', async () => {
    for (const [code, why] of [
      ['TENANT_LOCKED', 'This workspace is locked.'],
      ['UNAUTHENTICATED', 'This did not work. Try again.'],
      ['SIGNIN_REQUIRED', 'This did not work. Try again.'],
    ] as const) {
      await start();
      await click(button('Confirm'));
      await last(fake.confirmed).fail(code);
      // The reading is refused as well.
      await last(fake.got).fail(code);
      expect(line()?.textContent, code).toBe('Waiting for you to confirm.');
      expect(cardText(), code).toContain(why);
      expect(cardText(), code).not.toContain(UNKNOWN);
      expect(buttons(), code).toEqual(['Dismiss', 'Confirm']);
      expect(said(), code).toBe(why);
      page.unmount();
      page = mount();
      fake = decideRunner();
    }
  });

  it('a workspace that is being moved says so, and nothing it does not know', async () => {
    const MOVING = 'This workspace is being moved. Try again in a minute.';
    const moved = async () => {
      await start();
      await click(button('Confirm'));
      await last(fake.confirmed).fail('TENANT_MOVING');
    };
    // The move can begin in the middle of the work, so this answer does not say what was done.
    await moved();
    await last(fake.got).fail('TENANT_MOVING');
    expect(line()?.textContent).toBe(UNKNOWN);
    expect(cardText()).toContain(MOVING);
    expect(cardText()).not.toContain('Nothing changes');
    expect(buttons()).toEqual(['Check again']);
    expect(said()).toBe(`${UNKNOWN} ${MOVING}`);
    // The next reading knows.
    for (const [then, state, note, offered] of [
      [{}, 'Waiting for you to confirm.', MOVING, ['Dismiss', 'Confirm']],
      [{ begun: true }, 'Confirm was pressed', MOVING, ['Confirm again']],
      [{ state: 'confirmed' }, 'Confirmed.', null, []],
    ] as const) {
      page.unmount();
      page = mount();
      fake = decideRunner();
      await moved();
      await reads(then);
      expect(line()?.textContent).toContain(state);
      expect(cardText()).not.toContain(UNKNOWN);
      if (note) expect(cardText()).toContain(note);
      else expect(cardText()).not.toContain(MOVING);
      expect(buttons()).toEqual(offered);
    }
  });

  it('stays open after a quota', async () => {
    await start();
    await click(button('Confirm'));
    await last(fake.confirmed).fail('QUOTA_EXCEEDED');
    // Until the conversation was read again nothing can be pressed.
    expect((button('Confirm') as HTMLButtonElement).disabled).toBe(true);
    await reads();
    expect(cardText()).toContain(LIMIT);
    await click(button('Confirm'));
    expect(cardText()).not.toContain(LIMIT);
    await last(fake.confirmed).resolve(DONE);
    expect(fake.confirmed).toHaveLength(2);
    expect(line()?.textContent).toBe('Confirmed.');
  });

  it('a read-only refusal of a begun one leaves only Confirm again', async () => {
    await start();
    await click(button('Confirm'));
    await last(fake.confirmed).fail('TENANT_READ_ONLY');
    await reads({ begun: true });
    expect(buttons()).toEqual(['Confirm again']);
    expect(cardText()).toContain('This workspace is read-only');
  });

  it('a dismiss that met the Confirm of another tab says only that it is begun', async () => {
    await start();
    await click(button('Dismiss'));
    await last(fake.dismissed).fail('PROPOSAL_NOT_OPEN');
    await reads({ begun: true });
    expect(cardText()).not.toContain('can no longer be confirmed');
    expect(line()?.textContent).toContain('Confirm again to find out');
    expect(said()).toBe(line()?.textContent);
    expect(buttons()).toEqual(['Confirm again']);
  });

  it('says that the outcome is not known', async () => {
    for (const code of [undefined, 'UNKNOWN', 'INTERNAL_SERVER_ERROR']) {
      await start();
      await click(button('Confirm'));
      await last(fake.confirmed).fail(code);
      expect(line()?.textContent).toBe(UNKNOWN);
      expect(cardText()).not.toMatch(/failed|did not work|Nothing changes/i);

      // The reading fails too: all that is offered is to read it again.
      await last(fake.got).fail();
      expect(card(page)?.getAttribute('data-state')).toBe('unknown');
      expect(line()?.textContent).toBe(UNKNOWN);
      expect(said()).toBe(UNKNOWN);
      expect(buttons()).toEqual(['Check again']);
      expect(cardText()).not.toMatch(/failed|did not work|Nothing changes/i);
      await click(button('Check again'));
      expect(fake.confirmed).toHaveLength(1);
      expect(fake.got).toHaveLength(3);
      expect(buttons()).toEqual(['Check again']);
      await last(fake.got).fail();
      expect(said()).toBe(UNKNOWN);
      await click(button('Check again'));
      await reads({ state: 'confirmed' });
      expect(line()?.textContent).toBe('Confirmed.');
      expect(cardText()).not.toContain(UNKNOWN);
      expect(said()).toBe('Updated Item: Item 1.');
      page.unmount();
      page = mount();
      fake = decideRunner();
    }
  });

  it('after a lost answer the card shows what the reading brings', async () => {
    // Nothing had begun when it was read: it can be pressed, and the outcome stays unknown.
    await start();
    await click(button('Confirm'));
    await last(fake.confirmed).fail();
    await reads();
    expect(cardText()).toContain(UNKNOWN);
    expect(cardText()).not.toContain(UNTIL_CONFIRMED);
    expect(buttons()).toEqual(['Dismiss', 'Confirm']);

    // Begun: said once, no Dismiss, and Confirm again finishes it.
    await click(button('Confirm'));
    await last(fake.confirmed).fail();
    await reads({ begun: true });
    expect(cardText()).toContain('Confirm was pressed and the result is not known.');
    expect(cardText()).not.toContain(UNKNOWN);
    expect(buttons()).toEqual(['Confirm again']);
    await click(button('Confirm again'));
    expect(buttons()).toEqual(['Confirming…']);
    await last(fake.confirmed).resolve(DONE);
    expect(line()?.textContent).toBe('Confirmed.');
  });

  it('a card that can no longer be confirmed says nothing it does not know', async () => {
    await start();
    await click(button('Confirm'));
    await last(fake.confirmed).fail();
    w.rows = [];
    await reads();
    // Neither that it waits for a confirm it does not offer, nor that nothing was changed.
    expect(line()?.textContent).toBe(UNKNOWN);
    expect(cardText().split(UNKNOWN)).toHaveLength(2);
    expect(cardText()).not.toMatch(/Waiting for you|Nothing was changed|Can be confirmed until/);
    expect(button('Confirm')).toBeUndefined();
    expect(said()).toBe(UNKNOWN);
  });

  it('a conversation opened again shows how it was read, not that the last reading failed', async () => {
    await start();
    await click(button('Confirm'));
    await last(fake.confirmed).fail();
    await last(fake.got).fail();
    expect(buttons()).toEqual(['Check again']);
    await open('c1');
    await reads();
    expect(line()?.textContent).toBe('Waiting for you to confirm.');
    expect(cardText()).toContain(UNKNOWN);
    expect(buttons()).toEqual(['Dismiss', 'Confirm']);
  });

  it('a lost answer does not hide what a reading brought meanwhile', async () => {
    await start();
    await click(button('Confirm'));
    await act(async () => void now().reread());
    await reads({ state: 'confirmed' });
    await last(fake.confirmed).fail();
    await last(fake.got).fail();
    expect(line()?.textContent).toBe('Confirmed.');
    expect(cardText()).not.toContain(UNKNOWN);
    expect(buttons()).toEqual([]);
  });

  it('a confirmed answer is not undone by an older read', async () => {
    await start();
    const older = now().reread();
    const read = last(fake.got);
    await click(button('Confirm'));
    await last(fake.confirmed).resolve(DONE);
    expect(fake.got).toHaveLength(3);
    await read.resolve(holding('c1', [proposal()]));
    await older;
    expect(line()?.textContent).toBe('Confirmed.');
    expect(buttons()).toEqual([]);
    // Neither when its own reading fails.
    await last(fake.got).fail();
    expect(line()?.textContent).toBe('Confirmed.');
    expect(buttons()).toEqual([]);
  });

  it('a refusal is not undone by an older read either', async () => {
    await start();
    const older = now().reread();
    const read = last(fake.got);
    await click(button('Confirm'));
    await last(fake.confirmed).fail('CONFLICT');
    await read.resolve(holding('c1', [proposal()]));
    await older;
    expect(line()?.textContent).toContain('Failed.');
    expect(button('Confirm')).toBeUndefined();
    await reads({ state: 'failed', code: 'conflict' });
    expect(buttons()).toEqual(['Ask again']);
  });
});

describe('a begun card says only what is true', () => {
  it('does not say that nothing changes until it is confirmed', async () => {
    await start({ begun: true });
    expect(card(page)?.getAttribute('data-state')).toBe('begun');
    expect(cardText()).toContain('Can be confirmed until');
    expect(cardText()).not.toContain('Nothing changes');
    expect(buttons()).toEqual(['Confirm again']);
  });

  it('one that cannot be shown in full is only read again', async () => {
    const values = { [TITLE]: 'New name', [OTHER]: 'x' };
    await start({ begun: true, values });
    expect(line()?.textContent).toBe('Confirm was pressed and the result is not known.');
    expect(cardText()).toContain(
      'This proposal cannot be shown in full, so it cannot be confirmed again here.',
    );
    // Neither is offered, so neither is said.
    expect(cardText()).not.toMatch(/Confirm again|Ask again|make the change yourself/);
    expect(cardText()).not.toContain('Can be confirmed until');
    expect(buttons()).toEqual(['Check again']);
    await click(button('Check again'));
    expect(fake.confirm).not.toHaveBeenCalled();
    await reads({ begun: true, values });
    expect(buttons()).toEqual(['Check again']);
    expect(said()).toBe('Confirm was pressed and the result is not known.');
    await click(button('Check again'));
    await reads({ state: 'confirmed' });
    expect(line()?.textContent).toBe('Confirmed.');
    expect(said()).toBe('Updated Item: Item 1.');
  });
});

describe('the hour', () => {
  it('the hour ends while the card is open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    await start({ expiresAt });
    expect(fake.got).toHaveLength(1);
    await act(async () => void vi.advanceTimersByTime(59_000));
    expect(fake.got).toHaveLength(1);
    expect(button('Confirm')).toBeDefined();
    // The browser's clock alone says nothing: the card waits for the reading.
    await act(async () => void vi.advanceTimersByTime(2_500));
    expect(fake.got).toHaveLength(2);
    expect(button('Confirm')).toBeDefined();
    await reads({ expiresAt, state: 'expired' });
    expect(line()?.textContent).toBe('Expired. Ask again.');
    expect(buttons()).toEqual(['Ask again']);
    expect(fake.confirm).not.toHaveBeenCalled();
  });

  it('is read once, also where the clock of the browser is wrong', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const past = new Date(Date.now() - 600_000).toISOString();
    await start({ expiresAt: past });
    await act(async () => void vi.advanceTimersByTime(1_500));
    expect(fake.got).toHaveLength(2);
    await reads({ expiresAt: past });
    await act(async () => void vi.advanceTimersByTime(3_600_000));
    expect(fake.got).toHaveLength(2);
    expect(button('Confirm')).toBeDefined();
    // A date far away waits no longer than the bound, and nothing after the block is gone.
    await open('c2');
    await last(fake.got).resolve(
      holding('c2', [proposal({ expiresAt: '2099-01-01T00:00:00.000Z' })]),
    );
    await act(async () => void vi.advanceTimersByTime(64 * 60_000));
    expect(fake.got).toHaveLength(3);
    await act(async () => void vi.advanceTimersByTime(2 * 60_000));
    expect(fake.got).toHaveLength(4);
  });

  it('no timer is left when the block goes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await start({ expiresAt: new Date(Date.now() + 60_000).toISOString() });
    page.unmount();
    vi.advanceTimersByTime(120_000);
    expect(fake.got).toHaveLength(1);
    page = mount();
  });
});

describe('changed meanwhile', () => {
  const change = async (values: Record<string, unknown>) => {
    const next = row(1);
    Object.assign(next.values, values);
    w.rows = [next];
    await draw();
  };

  it('changed meanwhile offers to ask again', async () => {
    await start();
    expect(main()).toBe('Confirm');
    expect(cardText()).toContain('Can be confirmed until');
    // Another field of the record is no reason: the server merges it.
    await change({ [OTHER]: 'x' });
    expect(cardText()).not.toContain(CHANGED);

    await change({ [QTY]: 7 });
    expect(cardText().split(CHANGED)).toHaveLength(2);
    expect(cells(page)[1]).toEqual(['Quantity', '7Changed', '5']);
    expect(cells(page)[0]).toEqual(['Title', 'Item 1', 'New name']);
    expect(buttons()).toEqual(['Dismiss', 'Confirm', 'Ask again']);
    expect(main()).toBe('Ask again');
    expect(cardText()).not.toContain('Can be confirmed until');
    // The server decides: Confirm is still there and is sent.
    await click(button('Confirm'));
    expect(fake.confirmed).toHaveLength(1);
  });

  it('a value that became the proposed one is no change', async () => {
    await start({ values: { [TITLE]: 'New name' } });
    await change({ [TITLE]: 'New name' });
    expect(cells(page)).toEqual([['Title', 'New nameChanged', 'New nameNo change']]);
    expect(buttons()).toEqual(['Dismiss', 'Confirm']);
    expect(main()).toBeUndefined();
  });

  it('a changed value that is the proposed one is no reason to ask again', async () => {
    // The server refuses only a changed field that would get another value.
    await start();
    await change({ [TITLE]: 'New name' });
    expect(cardText()).toContain(CHANGED);
    expect(cardText()).toContain('Can be confirmed until');
    expect(buttons()).toEqual(['Dismiss', 'Confirm']);
    expect(main()).toBeUndefined();
    await change({ [TITLE]: 'New name', [QTY]: 7 });
    expect(main()).toBe('Ask again');
  });

  it('a value that was changed and put back is still refused by the server', async () => {
    await start();
    await change({ [QTY]: 7 });
    await change({});
    expect(cells(page)[1]).toEqual(['Quantity', '1Changed', '5']);
    expect(cardText()).toContain(CHANGED);
    expect(main()).toBe('Ask again');
  });

  it('its own write is not somebody else’s', async () => {
    await start();
    await click(button('Confirm'));
    await change({ [TITLE]: 'New name', [QTY]: 5, [STATUS]: 'closed' });
    expect(cardText()).not.toContain(CHANGED);
    await last(fake.confirmed).fail();
    expect(cardText()).not.toContain(CHANGED);
    await reads({ begun: true });
    expect(cardText()).not.toContain(CHANGED);
    expect(buttons()).toEqual(['Confirm again']);
  });

  it('a conflict shows the values now and which of them changed', async () => {
    await start();
    await click(button('Confirm'));
    await change({ [QTY]: 7 });
    await last(fake.confirmed).fail('CONFLICT', undefined, { fields: [QTY], current: w.rows[0] });
    await reads({ state: 'failed', code: 'conflict' });
    expect(line()?.textContent).toBe('Failed. The record changed in the meantime. Ask again.');
    expect(cells(page)).toEqual([
      ['Title', 'Item 1', 'New name'],
      ['Quantity', '7Changed', '5'],
      ['Status', 'Open', 'Closed'],
    ]);
    expect(buttons()).toEqual(['Ask again']);
    expect(main()).toBe('Ask again');
  });
});

describe('asking again', () => {
  it('ask again sends the question of the answer', async () => {
    await start({ state: 'expired' });
    button('Ask again')?.focus();
    await click(button('Ask again'));
    // The button goes while the question is on its way; the focus stays in the card.
    expect(document.activeElement).toBe(line());
    expect(fake.conversed).toHaveLength(1);
    const { input } = last(fake.conversed);
    expect(input).toEqual({
      conversationId: 'c1',
      messageId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      text: 'Rename it?',
    });
    // While it is on its way it cannot be asked again.
    expect(button('Ask again')).toBeUndefined();
    const second = proposal({ proposalId: OTHER });
    await last(fake.conversed).resolve(answer('c1', 4, [second]));
    const cards = [...page.host.querySelectorAll('[data-slot="proposal-card"]')];
    expect(cards.map((c) => c.getAttribute('data-state'))).toEqual(['expired', 'proposed']);
    expect(fake.confirm).not.toHaveBeenCalled();

    // Once more is a question of its own.
    await click(button('Ask again'));
    expect(last(fake.conversed).input.messageId).not.toBe(input.messageId);
  });

  it('is offered for one that is not complete, and never in a full conversation', async () => {
    await start({ values: { [OTHER]: 'x' } });
    expect(buttons()).toEqual(['Dismiss', 'Ask again']);
    expect(main()).toBeUndefined();
    await open('c1');
    const many = Array.from({ length: MAX_MESSAGES / 2 }, (_, i) => [
      question(2 * i + 1, 'q'),
      reply(2 * i + 2, i === 0 ? [proposal({ state: 'expired' })] : words('a')),
    ]).flat();
    await last(fake.got).resolve(conversation('c1', many));
    expect(now().state).toBe('full');
    expect(card(page)).not.toBeNull();
    expect(button('Ask again')).toBeUndefined();
  });
});

describe('a card that goes', () => {
  it('a card of a deleted conversation does nothing', async () => {
    for (const [settle, reading] of [
      ['resolve', 'gone'],
      ['fail', 'gone'],
      ['resolve', 'closed'],
    ] as const) {
      await start();
      const confirm = button('Confirm') as HTMLElement;
      await click(confirm);
      await act(async () => void now().reread());
      if (reading === 'gone') await last(fake.got).fail('NOT_FOUND');
      else await last(fake.got).resolve(conversation('c1', [], true));
      expect(card(page)).toBeNull();
      const shown = page.host.innerHTML;
      const calls = fake.got.length;
      if (settle === 'resolve') await last(fake.confirmed).resolve(DONE);
      else await last(fake.confirmed).fail('NOT_FOUND');
      expect(page.host.innerHTML).toBe(shown);
      expect(said()).toBe('');
      expect(fake.got).toHaveLength(calls);
      // The button that is gone sends nothing.
      await click(confirm);
      expect(fake.confirmed).toHaveLength(1);
      page.unmount();
      page = mount();
      fake = decideRunner();
    }
  });

  it('a withheld answer still says that it was confirmed', async () => {
    // The change moved the record out of reach.
    await start();
    const heard = listen();
    await click(button('Confirm'));
    await last(fake.confirmed).resolve(DONE);
    await last(fake.got).resolve(withheld());
    expect(card(page)).toBeNull();
    expect(decided()).toEqual(['Confirmed.']);
    expect(text()).toContain('This answer uses records you may no longer read');
    expect(text()).not.toMatch(/Item|New name|Updated/);
    // Said once; the name that was said goes from the page with the answer.
    expect(heard).toEqual(['Updated Item: Item 1.']);

    // Another conversation shows nothing of it, and the first one again does.
    await open('c2');
    await last(fake.got).resolve(withheld('c2'));
    expect(decided()).toEqual([]);
    await open('c1');
    await last(fake.got).resolve(withheld());
    expect(decided()).toEqual(['Confirmed.']);
  });

  it('a withheld answer that drew on many records says that its workflow was confirmed', async () => {
    await start({
      action: 'workflow',
      typeId: undefined,
      recordId: undefined,
      values: undefined,
      workflowName: 'Close the task',
    });
    await click(button('Confirm'));
    await last(fake.confirmed).resolve({ state: 'confirmed', runId: OTHER });
    expect(said()).toBe('Started Close the task.');
    await last(fake.got).resolve(withheld());
    expect(decided()).toEqual(['Confirmed.']);
    expect(page.host.innerHTML).not.toContain('Close the task');
    expect(page.host.innerHTML).not.toContain(OTHER);
  });

  it('a withheld answer says what was dismissed, and what is not known', async () => {
    await start();
    await click(button('Dismiss'));
    await last(fake.dismissed).resolve();
    await last(fake.got).resolve(withheld());
    expect(decided()).toEqual(['Dismissed. Nothing was changed.']);
    page.unmount();
    page = mount();
    fake = decideRunner();

    await start();
    await click(button('Confirm'));
    await last(fake.confirmed).fail();
    await last(fake.got).resolve(withheld());
    expect(decided()).toEqual([UNKNOWN]);
    expect(said()).toBe(UNKNOWN);
  });

  it('says it without a name when the answer goes before the name is there', async () => {
    await start();
    w.labelStatus = 'pending';
    w.labels = {};
    await click(button('Confirm'));
    await last(fake.confirmed).resolve(DONE);
    // Still what was said when it was opened.
    expect(said()).toBe('Title of c1');
    await last(fake.got).resolve(withheld());
    expect(said()).toBe('Confirmed.');
  });

  it('a session that keeps nothing any more still says what was confirmed', async () => {
    await start();
    await click(button('Confirm'));
    await last(fake.confirmed).resolve(DONE);
    await last(fake.got).fail('HISTORY_UNAVAILABLE');
    expect(card(page)).toBeNull();
    expect(decided()).toEqual(['Confirmed.']);
  });

  it('a session that keeps nothing any more says of each card only what is known', async () => {
    const notKept = 'This proposal can no longer be confirmed or dismissed.';
    // A press on its way when another call ends the keeping, then its answer.
    for (const [settle, then] of [
      ['resolve', 'Confirmed.'],
      ['fail', UNKNOWN],
    ] as const) {
      await start();
      await click(button('Confirm'));
      await act(async () => void now().reread());
      await last(fake.got).fail('HISTORY_UNAVAILABLE');
      expect(decided()).toEqual(['Sent. Waiting for the answer.']);
      if (settle === 'resolve') await last(fake.confirmed).resolve(DONE);
      else await last(fake.confirmed).fail();
      expect(decided()).toEqual([then]);
      expect(said()).toBe(then);
      page.unmount();
      page = mount();
      fake = decideRunner();
    }
    for (const [part, then] of [
      [{ begun: true }, 'Confirm was pressed and the result is not known.'],
      [{}, notKept],
    ] as const) {
      await start(part);
      await act(async () => void now().reread());
      await last(fake.got).fail('HISTORY_UNAVAILABLE');
      expect(decided()).toEqual([then]);
      page.unmount();
      page = mount();
      fake = decideRunner();
    }
  });

  it('an answer for a conversation that was left draws nothing', async () => {
    for (const settle of ['resolve', 'fail'] as const) {
      await start();
      await click(button('Confirm'));
      await open('c2');
      await last(fake.got).resolve(conversation('c2', [question(1, 'Two?'), reply(2, words('x'))]));
      const shown = page.host.innerHTML;
      const calls = fake.got.length;
      if (settle === 'resolve') await last(fake.confirmed).resolve(DONE);
      else await last(fake.confirmed).fail();
      expect(page.host.innerHTML).toBe(shown);
      expect(fake.got).toHaveLength(calls);
      page.unmount();
      page = mount();
      fake = decideRunner();
    }
  });

  it('a long text is not asked for again while its Confirm is on its way', async () => {
    const READ = 'Show the whole text first. Then you can confirm.';
    const long = { values: { [TITLE]: `${'a'.repeat(400)} THE END` } };
    await start(long);
    expect(cardText()).toContain(READ);
    await click(button('Show all'));
    await click(button('Confirm'));
    // The person looks at another conversation and comes back: the card is drawn anew.
    await open('c2');
    await last(fake.got).resolve(conversation('c2', [question(1, 'Two?'), reply(2, words('x'))]));
    await open('c1');
    await reads(long);
    expect(line()?.textContent).toBe('Sent. Waiting for the answer.');
    expect(cardText()).not.toContain(READ);
    expect(button('Confirm')).toBeUndefined();
    expect(button('Confirming…')?.disabled).toBe(true);
    // Refused, it can be pressed again: then all of it is shown first, as on any new card.
    await last(fake.confirmed).fail('TENANT_READ_ONLY');
    await reads(long);
    expect(cardText()).toContain(READ);
    expect(new Set(buttons())).toEqual(new Set(['Show all', 'Dismiss']));
    expect(fake.confirmed).toHaveLength(1);
  });

  it('a conversation is not deleted while a press on one of its cards waits for its answer', async () => {
    const remove = vi.fn(async () => {});
    const items = ['c1', 'c2'].map((id) => ({
      id,
      title: `Title of ${id}`,
      updatedAt: '2026-01-01T00:00:00.000Z',
      closed: false,
    }));
    fake.runner = { ...fake.runner, list: async () => ({ items, nextCursor: null }), remove };
    const dialog = () => document.querySelector('[role="dialog"]');
    const inDialog = (name: string) =>
      [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
    const askToDelete = (id: string) =>
      click(page.host.querySelector(`button[aria-label="Delete: Title of ${id}"]`));
    const SENT = 'Sent. Waiting for the answer.';
    await start();
    await click(button('Confirm'));
    // Another one can go.
    await askToDelete('c2');
    expect(inDialog('Delete')?.disabled).toBe(false);
    await click(inDialog('Cancel'));
    await wait(10);
    await askToDelete('c1');
    expect(inDialog('Delete')?.disabled).toBe(true);
    expect(dialog()?.textContent).toContain(SENT);
    await click(inDialog('Delete'));
    expect(remove).not.toHaveBeenCalled();
    await last(fake.confirmed).resolve(DONE);
    // The card behind the question says what was done, and the person decides anew.
    expect(line()?.textContent).toBe('Confirmed.');
    expect(dialog()?.textContent).not.toContain(SENT);
    await click(inDialog('Delete'));
    expect(remove).toHaveBeenCalledExactlyOnceWith('c1');
    await wait(10);
    expect(dialog()).toBeNull();
  });

  it('an answer after the block is gone throws nothing', async () => {
    const errors = vi.spyOn(console, 'error');
    for (const settle of ['resolve', 'fail'] as const) {
      await start();
      await click(button('Confirm'));
      page.unmount();
      if (settle === 'resolve') await last(fake.confirmed).resolve(DONE);
      else await last(fake.confirmed).fail('HISTORY_UNAVAILABLE');
      expect(fake.got).toHaveLength(1);
      page = mount();
      fake = decideRunner();
    }
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('announcement and focus', () => {
  it('says the result once, a second time for a second decision', async () => {
    await start();
    const heard = listen();
    await click(button('Dismiss'));
    await last(fake.dismissed).resolve();
    await reads({ state: 'dismissed' });
    expect(heard).toEqual(['Dismissed. Nothing was changed.']);
    await open('c2');
    expect(said()).toBe('');
  });

  it('says an old result no more when its conversation is opened again', async () => {
    await start();
    await click(button('Confirm'));
    await last(fake.confirmed).resolve(DONE);
    await reads({ state: 'confirmed' });
    expect(said()).toBe('Updated Item: Item 1.');
    const heard = listen();
    await open('c2');
    await last(fake.got).resolve(conversation('c2', [question(1, 'Two?'), reply(2, words('x'))]));
    await open('c1');
    await reads({ state: 'confirmed' });
    expect(said()).toBe('Title of c1');
    // Nor after a new one was begun in between.
    await act(async () => now().startNew());
    await open('c1');
    await reads({ state: 'confirmed' });
    expect(heard).toEqual(['Title of c2', 'Title of c1', 'Title of c1']);
  });

  it('moves the focus to the state when the buttons go, only from them', async () => {
    await start();
    button('Dismiss')?.focus();
    await click(button('Dismiss'));
    await last(fake.dismissed).resolve();
    expect(document.activeElement).toBe(line());
    page.unmount();
    page = mount();
    fake = decideRunner();

    // Somebody who writes meanwhile is left alone.
    await start();
    button('Confirm')?.focus();
    await click(button('Confirm'));
    const input = page.host.querySelector('input');
    input?.focus();
    await setValue(input, 'Next');
    await last(fake.confirmed).resolve(DONE);
    expect(document.activeElement).toBe(input);
  });

  it('keeps the focus in the card when a reading takes the button away', async () => {
    await start();
    button('Confirm')?.focus();
    await act(async () => void now().reread());
    await reads({ state: 'expired' });
    expect(document.activeElement).toBe(line());
  });

  it('keeps the focus of a browser that takes it from a disabled button', async () => {
    await start();
    button('Confirm')?.focus();
    await click(button('Confirm'));
    (document.activeElement as HTMLElement).blur();
    await last(fake.confirmed).fail('QUOTA_EXCEEDED');
    await reads();
    expect(document.activeElement).toBe(button('Confirm'));

    await click(button('Confirm'));
    (document.activeElement as HTMLElement).blur();
    await last(fake.confirmed).resolve(DONE);
    expect(document.activeElement).toBe(line());
    // The card goes with the answer: the message keeps the focus.
    await last(fake.got).resolve(withheld());
    expect(document.activeElement?.getAttribute('data-role')).toBe('assistant');
  });
});
