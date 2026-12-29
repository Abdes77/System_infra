// The attacks of the track on the parts of an answer (the spec's cases 1 to 6 and 8): only a part
// makes a card, and nothing a part or a text holds leads anywhere or names what the person may not
// see. Cases 7 and 9 need the presses (TUI16S10).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskPart } from '../../src';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { click, row, TITLE, TYPE } from '../list/helpers.tsx';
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
  });

  it('attack 8: a part of an unknown kind breaks nothing', async () => {
    await show(page, [{ kind: 'screen' } as unknown as AskPart, proposal()]);
    expect(page.host.textContent).toContain('This part cannot be shown.');
    expect(button(page, 'Confirm')).toBeDefined();
  });
});
