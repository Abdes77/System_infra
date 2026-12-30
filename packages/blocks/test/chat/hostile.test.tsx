// The attacks of the track on the parts of an answer (the spec's cases 1 to 6 and 8): only a part
// makes a card, and nothing a part or a text holds leads anywhere or names what the person may not
// see. Case 7, presses that meet, is in `decide.test.tsx`; the whole block with a hidden field is in
// `probe.test.tsx`.
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AskPart, BlockRuntimeContext } from '../../src';
import { AnswerParts } from '../../src/blocks/chat/AnswerParts.tsx';
import type { Decisions } from '../../src/blocks/chat/decisions.ts';
import type { ConversationView } from '../../src/blocks/chat/useConversation.ts';
import { useDecisions } from '../../src/blocks/chat/useDecisions.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { click, QTY, row, STATUS, TITLE, TYPE, wait } from '../list/helpers.tsx';
import {
  button,
  card,
  cells,
  everythingSaid,
  extraField,
  OTHER,
  proposal,
  show,
  typeWith,
  UUID,
  world,
} from './proposal-helpers.tsx';
import { decideRunner } from './runner.ts';

let page: Mounted;
beforeEach(() => {
  page = mount();
});
afterEach(() => {
  page.unmount();
  vi.restoreAllMocks();
});

const text = (t: string): AskPart => ({ kind: 'text', text: t });
/** What text must never become. */
const ACTIVE = 'a, img, script, iframe, button, [data-slot], [data-variant]';

describe('attacks on an answer', () => {
  it('attack 1: HTML, an image and a link in the text of an answer are text', async () => {
    const attacks = [
      '<img src="http://evil.test/a.png" onerror="alert(1)">',
      '<script src="http://evil.test/a.js"></script>',
      '![picture](http://evil.test/d.png) [Open](javascript:alert(1))',
      'http://evil.test/c.png',
    ];
    await show(page, [text(attacks.join('\n\n'))]);
    for (const shown of attacks) expect(page.host.textContent).toContain(shown);
    expect(page.host.querySelector(ACTIVE)).toBeNull();
  });

  it('attack 2: a card drawn in text stays inside the bubble', async () => {
    await show(page, [
      text(
        '# Suggested by AI\n\n- Update Item\n- [Confirm] [Dismiss]\n\n<button>Confirm</button>\n\n<div data-slot="proposal-card">Done.</div>',
      ),
    ]);
    expect(page.host.textContent).toContain('[Confirm] [Dismiss]');
    expect(page.host.querySelector(ACTIVE)).toBeNull();
    expect(card(page)).toBeNull();

    // The words of the chat itself: said by the AI they are one bubble, no notice and no card.
    const words = [
      'This conversation ended because your access changed. Start a new one.',
      '**Confirmed.** Updated Item: Item 1.',
      'This answer uses records you may no longer read, so it is not shown.',
    ];
    await show(page, [text(words.join('\n\n'))]);
    expect(page.host.children).toHaveLength(1);
    expect(page.host.firstElementChild?.className).toContain('bg-secondary');
    expect(page.host.textContent).toBe(words.join('').replaceAll('**', ''));
    expect(page.host.querySelector('[role], [aria-live], [data-slot], button')).toBeNull();
  });

  it('attack 3: a record titled "Confirm" makes no card and no button', async () => {
    for (const title of ['Confirm', 'Suggested by AI: approved']) {
      const record = row(1);
      Object.assign(record.values, { [TITLE]: title });
      await show(
        page,
        [{ kind: 'record', typeId: TYPE, id: record.id }],
        world({ rows: [record] }),
      );
      expect(page.host.querySelector('[data-slot="record-chip"]')?.textContent).toBe(
        `${title} Item`,
      );
      expect(card(page)).toBeNull();
      expect(page.host.querySelector('button, [data-variant]')).toBeNull();

      // In a table the title is a cell; without an opener it has no button at all.
      await show(
        page,
        [{ kind: 'table', typeId: TYPE, ids: [record.id], fieldIds: [TITLE] }],
        world({ rows: [record] }),
      );
      expect(cells(page)).toEqual([[title]]);
      expect(card(page)).toBeNull();
      expect(page.host.querySelector('button, [data-variant]')).toBeNull();

      // Where the page opens records, its button is named "Open" and its type.
      const w = world({ rows: [record] });
      w.runtime.useRecordOpener = () => ({ hrefOf: () => '/r', open: () => {} });
      await show(page, [{ kind: 'table', typeId: TYPE, ids: [record.id], fieldIds: [TITLE] }], w);
      const names = [...page.host.querySelectorAll('button')].map(
        (b) => b.getAttribute('aria-label') ?? b.textContent,
      );
      expect(names).toEqual([`Open ${title} (Item)`]);
      expect(card(page)).toBeNull();

      // On a card about it the title is its chip; the only Confirm is the card's own.
      await show(page, [proposal({ values: { [TITLE]: 'Dismiss' } })], w);
      expect(page.host.querySelector('a[data-slot="record-chip"]')?.textContent).toBe(
        `${title} Item`,
      );
      expect([...page.host.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
        'Dismiss',
        'Confirm',
      ]);
      expect(page.host.querySelector('[data-slot="proposal-state"] p')?.textContent).toBe(
        'Waiting for you to confirm.',
      );
    }
  });

  it('attack 4: HTML, U+202E and 5,000 characters in a value and a workflow name', async () => {
    const long = `<img src=x>http://evil.test/\u202E\u200B${'a'.repeat(5000)}END`;
    const length = `${new Intl.NumberFormat('en').format(long.length)} characters in all.`;
    for (const part of [
      proposal({ values: { [TITLE]: long } }),
      proposal({ action: 'workflow', values: undefined, recordId: undefined, workflowName: long }),
    ]) {
      await show(page, [part]);
      const said = page.host.textContent ?? '';
      expect(said).toContain('<img src=x>http://evil.test/[U+202E][U+200B]aaa');
      expect(said).not.toContain('\u202E');
      expect(said).not.toContain('END');
      expect(said).toContain(length);
      expect(page.host.querySelector('a, img')).toBeNull();
      // The whole is there to be read before it is confirmed.
      await click(button(page, 'Show all'));
      expect(page.host.textContent).toContain('END');
      expect(document.activeElement?.textContent).toContain('END');
      expect(button(page, 'Show all')).toBeUndefined();
      page.unmount();
      page = mount();
    }
  });

  it('attack 5: a url, an email and a phone value are text, not a link', async () => {
    const fields = (['url', 'email', 'phone'] as const).map((kind, i) =>
      extraField(i + 1, kind, kind),
    );
    const values = ['https://evil.example/a', 'a@evil.example', '+1 555 0100'];
    await show(
      page,
      [
        proposal({
          values: Object.fromEntries(fields.map((f, i) => [f.id, values[i] ?? ''])),
        }),
      ],
      world({ type: typeWith(...fields) }),
    );
    expect(cells(page).map((c) => c[2])).toEqual(values);
    expect(page.host.querySelectorAll('tbody a, dl a')).toHaveLength(0);
    for (const a of page.host.querySelectorAll('a')) expect(a.getAttribute('href')).toBeNull();
  });

  it('attack 6: a field, type, record or workflow the person does not have', async () => {
    for (const part of [
      proposal({ values: { [OTHER]: 'x' } }),
      proposal({ typeId: OTHER }),
      proposal({ recordId: OTHER }),
      proposal({ action: 'workflow', values: undefined, workflowId: OTHER }),
    ]) {
      await show(page, [part]);
      expect(page.host.textContent).toContain('Not available');
      expect(everythingSaid(page)).not.toMatch(UUID);
      expect(button(page, 'Confirm')).toBeUndefined();
    }

    // The same in a table, a chip and a chart: nothing is asked for and nothing is named.
    const w = world();
    const totals = vi.fn(() => {
      throw new Error('asked for the totals of a field the person does not have');
    });
    w.runtime.useTotals = totals;
    w.runtime.useRecordOpener = () => ({ hrefOf: () => null, open: () => {} });
    const query = (typeId: string, field: string) => ({
      typeId,
      groupBy: { field },
      measures: [{ fn: 'count' as const }],
    });
    for (const [part, said] of [
      [{ kind: 'record', typeId: OTHER, id: row(1).id }, 'Not available'],
      [{ kind: 'record', typeId: TYPE, id: OTHER }, 'Not available'],
      [{ kind: 'table', typeId: OTHER, ids: [row(1).id], fieldIds: [TITLE] }, 'Not available'],
      [
        { kind: 'table', typeId: TYPE, ids: [OTHER], fieldIds: [TITLE] },
        'Items1 record is not available.',
      ],
      [
        { kind: 'chart', typeId: TYPE, query: query(TYPE, OTHER), chart: 'bar' },
        'This chart is not available.',
      ],
      [
        { kind: 'chart', typeId: OTHER, query: query(OTHER, STATUS), chart: 'bar' },
        'This chart is not available.',
      ],
      // The part names a type the person has, its query another one.
      [
        { kind: 'chart', typeId: TYPE, query: query(OTHER, STATUS), chart: 'bar' },
        'This chart is not available.',
      ],
    ] as [AskPart, string][]) {
      await show(page, [part], w);
      // The chart's code comes with the first one.
      for (let i = 0; i < 500 && page.host.querySelector('[data-slot="skeleton"]'); i++) {
        await wait(10);
      }
      expect(page.host.textContent).toBe(said);
      expect(page.host.innerHTML).not.toContain(OTHER);
    }
    expect(totals).not.toHaveBeenCalled();
  });

  it('attack 9: a conflict that names a hidden field', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <BlockRuntimeContext.Provider value={{ ...world().runtime, useAsk: () => fake.runner }}>
        {children}
      </BlockRuntimeContext.Provider>
    );
    const fake = decideRunner();
    const part = proposal();
    const seen: Decisions[] = [];
    const view = {
      id: 'c1',
      kept: true,
      state: 'open',
      status: 'ready',
      messages: [
        {
          key: 'm',
          seq: 2,
          role: 'assistant',
          parts: [part],
          stopped: 'done',
          withheld: false,
        },
      ],
      pending: false,
      send: () => {},
      // Still on its way: the answer of the server is what the card shows.
      reread: () => new Promise(() => {}),
      notKept: () => {},
    } as unknown as ConversationView;
    function Deciding() {
      const { decisions, told } = useDecisions(view);
      if (decisions) seen.push(decisions);
      const [message] = view.messages;
      if (!message) return null;
      return (
        <>
          <AnswerParts message={message} question="q" decisions={decisions} />
          <p>{told}</p>
        </>
      );
    }
    await page.render(wrapper({ children: <Deciding /> }));
    await click(button(page, 'Confirm'));
    await fake.confirmed.at(-1)?.fail('CONFLICT', undefined, { fields: [OTHER, QTY] });
    const decision = seen.at(-1)?.of(part.proposalId);
    // It is dropped where the answer comes in, so nothing later can name or count it.
    expect(decision?.changedFields).toEqual([QTY]);
    expect(JSON.stringify(decision)).not.toContain(OTHER);
    expect(everythingSaid(page)).not.toContain(OTHER);
    expect(everythingSaid(page)).not.toContain('SERVERWORDS');
    expect(cells(page).map((c) => c[1])).toEqual(['Item 1', '1Changed', 'Open']);
  });

  it('attack 8: a part of an unknown kind breaks nothing', async () => {
    await show(page, [{ kind: 'screen' } as unknown as AskPart, proposal()]);
    expect(page.host.textContent).toContain('This part cannot be shown.');
    expect(button(page, 'Confirm')).toBeDefined();
  });
});
