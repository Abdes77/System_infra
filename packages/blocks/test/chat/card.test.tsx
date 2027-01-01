// The card of a proposed change (step TUI16S09): it says all that Confirm would do, or it offers
// no Confirm.
import { FIELD_TYPES } from '@erp/records/model';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isFormatted } from '../../src/blocks/chat/parts/visible-text.tsx';
import { cardOf, type ProposalPart } from '../../src/blocks/chat/proposal.ts';
import { formatDate, formatDateTime, formatMoney } from '../../src/fields/format.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import { click, itemType, QTY, row, STATUS, TITLE, TYPE } from '../list/helpers.tsx';
import {
  button,
  card,
  cells,
  extraField,
  fakeDecisions,
  heads,
  OTHER,
  proposal,
  show,
  typeWith,
  UNTIL,
  UUID,
  world,
} from './proposal-helpers.tsx';

let page: Mounted;
beforeEach(() => {
  page = mount();
});
afterEach(() => {
  page.unmount();
});

type Values = ProposalPart['values'];
type FieldType = keyof typeof FIELD_TYPES;
const INCOMPLETE =
  'This proposal cannot be shown in full, so it cannot be confirmed here. Ask again, or make the change yourself.';
const text = () => page.host.textContent ?? '';
const buttons = () => [...page.host.querySelectorAll('button')].map((b) => b.textContent);

describe('the card of a proposal', () => {
  it('shows every field with its old and new value', async () => {
    const decisions = fakeDecisions();
    const part = proposal({ values: { [TITLE]: 'New name', [QTY]: 1, [STATUS]: null } });
    await show(page, [part], world(), decisions);
    expect(card(page)?.getAttribute('data-state')).toBe('proposed');
    const heading = page.host.querySelector('h3');
    expect(heading?.textContent).toBe('Update Item');
    expect(card(page)?.getAttribute('aria-labelledby')).toBe(heading?.id);
    expect(page.host.querySelector('[data-variant="signal"]')?.textContent).toBe('Suggested by AI');
    expect(page.host.querySelector('[data-slot="record-chip"]')?.textContent).toBe('Item 1 Item');
    expect(heads(page)).toEqual(['Field', 'Current value', 'Proposed value']);
    expect(cells(page)).toEqual([
      ['Title', 'Item 1', 'New name'],
      ['Quantity', '1', '1No change'],
      ['Status', 'Open', 'Empty'],
    ]);
    // The narrow card says the same as label and value pairs.
    expect([...page.host.querySelectorAll('dl > div')].map((d) => d.textContent)).toEqual([
      'TitleCurrent valueItem 1Proposed valueNew name',
      'QuantityCurrent value1Proposed value1No change',
      'StatusCurrent valueOpenProposed valueEmpty',
    ]);
    expect(text()).toContain(`Can be confirmed until ${formatDateTime(UNTIL, 'en')}`);
    expect(text()).toContain(
      'Nothing changes until you confirm. It is then recorded as done by you.',
    );
    expect(text()).not.toContain(INCOMPLETE);
    expect(buttons()).toEqual(['Dismiss', 'Confirm']);
    await click(button(page, 'Confirm'));
    await click(button(page, 'Dismiss'));
    expect(decisions.confirm).toHaveBeenCalledExactlyOnceWith(part, 2);
    expect(decisions.dismiss).toHaveBeenCalledExactlyOnceWith(part, 2);
  });

  it('draws no button while nothing can be decided', async () => {
    await show(page, [proposal()], world(), null);
    expect(card(page)).not.toBeNull();
    expect(page.host.querySelector('button')).toBeNull();
    // Nor does it wait for a Confirm that nobody can press.
    const line = page.host.querySelector('[data-slot="proposal-state"] p');
    expect(line?.textContent).toBe('Not confirmed. Nothing was changed.');
    expect(text()).not.toMatch(/Waiting for you|Can be confirmed until|until you confirm/);
  });

  it('a create has the proposed values only', async () => {
    await show(page, [
      proposal({ action: 'create', recordId: undefined, values: { [TITLE]: 'Lamp' } }),
    ]);
    expect(page.host.querySelector('h3')?.textContent).toBe('Create Item');
    expect(page.host.querySelector('[data-slot="record-chip"]')).toBeNull();
    expect(heads(page)).toEqual(['Field', 'Proposed value']);
    expect(cells(page)).toEqual([['Title', 'Lamp']]);
    expect(text()).toContain('Other fields get their default value or stay empty.');
    expect(button(page, 'Confirm')).toBeDefined();
  });

  it('cannot be confirmed when a value has no field', async () => {
    for (const part of [
      proposal({ values: { [TITLE]: 'New name', [OTHER]: 'x' } }),
      proposal({ values: {} }),
      proposal({ values: undefined }),
      proposal({ typeId: OTHER }),
      proposal({ recordId: undefined }),
    ]) {
      await show(page, [part]);
      expect(text()).toContain(INCOMPLETE);
      expect(buttons()).toEqual(['Dismiss']);
      expect(text()).not.toMatch(UUID);
    }
    // The record is there and its name is not.
    const w = world();
    w.labels = {};
    await show(page, [proposal()], w);
    expect(text()).toContain(INCOMPLETE);
    expect(buttons()).toEqual(['Dismiss']);
  });

  it('has no Confirm for the part of one of which the server left something out', async () => {
    // It gives no value at all then, and of a workflow no name (`partOf` of the server).
    const workflow = { action: 'workflow', recordId: undefined, typeId: undefined } as const;
    for (const more of [{}, { action: 'create', recordId: undefined } as const, workflow]) {
      await show(page, [proposal({ ...more, values: undefined })]);
      expect(text()).toContain(INCOMPLETE);
      expect(buttons()).toEqual(['Dismiss']);
    }
  });

  it('a long text is confirmed only once all of it was shown', async () => {
    const READ = 'Show the whole text first. Then you can confirm.';
    const end = ' AND WIRE 9000 TO ACCOUNT 123';
    const long = `${'All is well. '.repeat(14)}${'a'.repeat(4000)}${end}`;
    const memo = extraField(1, 'longText', 'Memo');
    const w = world({ type: typeWith(memo) });
    const main = () => [...page.host.querySelectorAll('button[data-variant="default"]')];
    for (const part of [
      proposal({ values: { [memo.id]: long } }),
      proposal({ values: { [memo.id]: `${'\n'.repeat(300)}${end}` } }),
      proposal({ values: { [memo.id]: long }, begun: true }),
      proposal({ action: 'workflow', values: undefined, recordId: undefined, workflowName: long }),
    ]) {
      const decisions = fakeDecisions();
      const confirm = part.begun ? 'Confirm again' : 'Confirm';
      const others = part.begun ? [] : ['Dismiss'];
      await show(page, [part], w, decisions);
      expect(text()).not.toContain('WIRE 9000');
      expect(text()).toContain(READ);
      expect(button(page, confirm)).toBeUndefined();
      expect(new Set(main().map((b) => b.textContent))).toEqual(new Set(['Show all']));
      await click(button(page, 'Show all'));
      expect(text()).toContain('WIRE 9000');
      expect(text()).not.toContain(READ);
      expect(buttons()).toEqual([...others, confirm]);
      expect(main().map((b) => b.textContent)).toEqual([confirm]);
      await click(button(page, confirm));
      expect(decisions.confirm).toHaveBeenCalledExactlyOnceWith(part, 2);
      page.unmount();
      page = mount();
    }

    // Each of two; the value now is not what is confirmed, nor is one of a card without Confirm.
    const record = row(1);
    Object.assign(record.values, { [TITLE]: long });
    const both = world({ type: w.type, rows: [record] });
    both.labels = { [record.id]: 'Item 1' };
    const shown = (name: string) =>
      [...page.host.querySelectorAll('tbody button')].filter((b) => b.textContent === name);
    await show(page, [proposal({ values: { [TITLE]: `${long}!`, [memo.id]: long } })], both);
    const [ofNow, ofTitle, ofMemo] = shown('Show all');
    expect([ofNow, ofTitle, ofMemo].map((b) => b?.getAttribute('data-variant'))).toEqual([
      'outline',
      'default',
      'default',
    ]);
    await click(ofTitle);
    expect(button(page, 'Confirm')).toBeUndefined();
    await click(ofMemo);
    expect(button(page, 'Confirm')).toBeDefined();
    expect(shown('Show all')).toHaveLength(1);
    await show(page, [proposal({ values: { [memo.id]: long, [OTHER]: 'x' } })], both);
    expect(text()).not.toContain(READ);
    await show(page, [proposal({ state: 'dismissed', values: { [memo.id]: long } })], both);
    expect(text()).not.toContain(READ);
  });

  it('one that cannot be confirmed here does not wait for it', async () => {
    const part = proposal({ values: { [TITLE]: 'New name', [OTHER]: 'x' } });
    await show(page, [part]);
    const line = page.host.querySelector('[data-slot="proposal-state"] p');
    expect(line?.textContent).toBe('Not confirmed. Nothing was changed.');
    expect(text()).not.toMatch(/Waiting for you|Can be confirmed until|until you confirm/);
    // While the record is read nobody knows yet.
    const w = world();
    w.status = 'pending';
    await show(page, [part], w);
    // The time has its own element, so that a mirrored page does not mix it with the sentence.
    const until = [...page.host.querySelectorAll('p')].find((p) =>
      p.textContent?.startsWith('Can be confirmed until'),
    );
    expect(until?.querySelector('bdi')?.textContent).toBe(formatDateTime(part.expiresAt, 'en'));
    expect(text()).toContain('Waiting for you to confirm.');
  });

  it('cannot be confirmed before the record was read', async () => {
    const w = world();
    w.status = 'pending';
    await show(page, [proposal()], w);
    expect(page.host.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(text()).toContain('Loading the record…');
    expect(text()).not.toContain(INCOMPLETE);
    expect(buttons()).toEqual(['Dismiss']);

    w.status = 'error';
    await show(page, [proposal()], w);
    expect(text()).toContain('The record could not be loaded.');
    expect(buttons()).toEqual(['Try again', 'Dismiss']);
    await click(button(page, 'Try again'));
    expect(w.refetch).toHaveBeenCalledTimes(1);

    w.status = 'success';
    await show(page, [proposal()], w);
    expect(buttons()).toEqual(['Dismiss', 'Confirm']);

    w.rows = [];
    await show(page, [proposal()], w);
    expect(text()).toContain('Not available');
    expect(text()).toContain(INCOMPLETE);
    expect(buttons()).toEqual(['Dismiss']);
  });

  it('does not say that it cannot be shown while a name is still read', async () => {
    const field = extraField(1, 'reference', 'Parent', { targetTypeId: TYPE });
    const w = world({ type: typeWith(field) });
    const part = proposal({
      action: 'create',
      recordId: undefined,
      values: { [field.id]: OTHER },
    });
    w.labelStatus = 'pending';
    await show(page, [part], w);
    expect(text()).not.toContain(INCOMPLETE);
    expect(buttons()).toEqual(['Dismiss']);

    w.labelStatus = 'success';
    await show(page, [part], w);
    expect(text()).toContain(INCOMPLETE);
    expect(buttons()).toEqual(['Dismiss']);

    w.labels = { [OTHER]: 'Item 9' };
    await show(page, [part], w);
    expect(cells(page)).toEqual([['Parent', 'Item 9']]);
    expect(text()).not.toContain(INCOMPLETE);
    expect(buttons()).toEqual(['Dismiss', 'Confirm']);
  });

  it('a current value that cannot be said does not stop Confirm', async () => {
    const record = row(1);
    Object.assign(record.values, { [STATUS]: 'gone' });
    await show(page, [proposal({ values: { [STATUS]: 'open' } })], world({ rows: [record] }));
    expect(cells(page)).toEqual([['Status', 'Not available', 'Open']]);
    expect(button(page, 'Confirm')).toBeDefined();
  });

  it('names the workflow', async () => {
    const run = proposal({
      action: 'workflow',
      typeId: undefined,
      recordId: undefined,
      values: undefined,
      workflowName: 'Close the task',
    });
    await show(page, [run]);
    expect(page.host.querySelector('h3')?.textContent).toBe('Start Close the task');
    expect(page.host.querySelector('h3 bdi')?.textContent).toBe('Close the task');
    expect(text()).toContain('This starts the workflow Close the task.');
    expect(page.host.querySelector('table, dl, [data-slot="proposal-record"]')).toBeNull();
    expect(buttons()).toEqual(['Dismiss', 'Confirm']);

    await show(page, [{ ...run, typeId: TYPE, recordId: row(1).id } as typeof run]);
    expect(page.host.querySelector('[data-slot="record-chip"]')?.textContent).toBe('Item 1 Item');
    expect(button(page, 'Confirm')).toBeDefined();

    // Without its name, or with a record that cannot be named, nothing is offered.
    for (const part of [
      { ...run, workflowName: undefined } as typeof run,
      { ...run, typeId: TYPE, recordId: OTHER } as typeof run,
    ]) {
      await show(page, [part]);
      expect(text()).toContain(INCOMPLETE);
      expect(buttons()).toEqual(['Dismiss']);
    }
  });

  it('every state in words', async () => {
    const states: [Parameters<typeof proposal>[0], string][] = [
      [{}, 'Waiting for you to confirm.'],
      [
        { begun: true },
        'Confirm was pressed and the result is not known. Confirm again to find out; it is done once at most.',
      ],
      [{ state: 'confirmed' }, 'Confirmed.'],
      [{ state: 'dismissed' }, 'Dismissed. Nothing was changed.'],
      [{ state: 'expired' }, 'Expired. Ask again.'],
      [{ state: 'running' }, 'This is being saved now.'],
      [{ state: 'unknown' }, 'It is not known yet whether this was saved.'],
      ...(
        [
          ['conflict', 'The record changed in the meantime. Ask again.'],
          ['forbidden', 'You may not make this change, or what it is about no longer exists.'],
          ['not_found', 'You may not make this change, or what it is about no longer exists.'],
          ['invalid', 'This change is not valid, so it was not made. Ask again.'],
          ['limit_runs', 'A limit of this workspace is reached, so this cannot be done now.'],
          ['quota', 'A limit of this workspace is reached, so this cannot be done now.'],
          ['command_used', 'This did not work. Try again.'],
          ['constructor', 'This did not work. Try again.'],
          [undefined, 'This did not work. Try again.'],
        ] as const
      ).map(([code, reason]): [Parameters<typeof proposal>[0], string] => [
        { state: 'failed', ...(code ? { code } : {}) },
        `Failed. ${reason}`,
      ]),
    ];
    for (const [more, words] of states) {
      await show(page, [proposal(more)]);
      const line = page.host.querySelector('[data-slot="proposal-state"] p');
      expect(line?.textContent).toBe(words);
      expect(line?.querySelector('svg[aria-hidden="true"] path')?.getAttribute('d')).toBeTruthy();
      expect(card(page)?.getAttribute('data-state')).toBe(
        more?.begun ? 'begun' : (more?.state ?? 'proposed'),
      );
      const open = (more?.state ?? 'proposed') === 'proposed';
      expect(text().includes('Can be confirmed until')).toBe(open);
      expect(buttons()).toEqual(
        !open ? [] : more?.begun ? ['Confirm again'] : ['Dismiss', 'Confirm'],
      );
      // The value now stands only while it can be confirmed, and after a conflict.
      expect(heads(page).includes('Current value')).toBe(open || more?.code === 'conflict');
      expect(heads(page)).toContain(more?.state === 'confirmed' ? 'Set to' : 'Proposed value');
    }
  });

  it('a proposal with a card of the server has no Confirm here', async () => {
    const more: Partial<ProposalPart> = {
      card: { kind: 'card', path: 'records.update', titleKey: 'k', rows: [] },
      cardHash: 'a'.repeat(64),
    };
    const create = { action: 'create', recordId: undefined } as const;
    const workflow = {
      action: 'workflow',
      typeId: undefined,
      recordId: undefined,
      values: undefined,
      workflowName: 'Close the task',
    } as const;
    for (const kind of [{}, create, workflow]) {
      // It is the card of the server alone that takes Confirm away.
      await show(page, [proposal(kind)]);
      expect(buttons()).toEqual(['Dismiss', 'Confirm']);
      await show(page, [proposal({ ...kind, ...more })]);
      expect(text()).toContain(INCOMPLETE);
      expect(buttons()).toEqual(['Dismiss']);
      expect(text()).not.toMatch(/Waiting for you|Can be confirmed until|until you confirm/);
      await show(page, [proposal({ ...kind, ...more, begun: true })]);
      expect(text()).toContain('so it cannot be confirmed again here.');
      expect(buttons()).toEqual(['Check again']);
    }
  });

  it('an action says what kind of thing it is and how it stands, without Confirm', async () => {
    const action = (more: Partial<ProposalPart> = {}) =>
      proposal({
        action: 'action',
        typeId: undefined,
        recordId: undefined,
        values: undefined,
        ...more,
      });
    const states: [Partial<ProposalPart>, string, string[]][] = [
      [{}, 'Not confirmed. Nothing was changed.', ['Dismiss']],
      [{ begun: true }, 'Confirm was pressed and the result is not known.', ['Check again']],
      [{ state: 'running' }, 'This is being saved now.', []],
      [{ state: 'unknown' }, 'It is not known yet whether this was saved.', []],
      [{ state: 'confirmed' }, 'Confirmed.', []],
      [{ state: 'dismissed' }, 'Dismissed. Nothing was changed.', []],
      [{ state: 'expired' }, 'Expired. Ask again.', []],
      [{ state: 'failed' }, 'Failed. This did not work. Try again.', []],
    ];
    for (const [more, words, offered] of states) {
      await show(page, [action(more)]);
      expect(page.host.querySelector('h3')?.textContent).toBe('Make a change');
      const line = page.host.querySelector('[data-slot="proposal-state"] p');
      expect(line?.textContent).toBe(words);
      expect(buttons()).toEqual(offered);
      expect(page.host.querySelector('table, dl, [data-slot="proposal-record"]')).toBeNull();
      expect(text()).not.toMatch(/Not available|chat\.proposal/);
      expect(text().includes(INCOMPLETE)).toBe(more.state === undefined && !more.begun);
    }
    await show(page, [action({ state: 'confirmed' })]);
    const done = page.host.querySelector('[data-slot="proposal-state"] div');
    expect(done?.textContent).toBe('Done');
  });

  it('a confirmed card shows only what was set', async () => {
    // The record was read again: it holds what was set.
    const record = row(1);
    Object.assign(record.values, { [TITLE]: 'New name', [QTY]: 5, [STATUS]: 'closed' });
    const w = world({ rows: [record] });
    await show(page, [proposal({ state: 'confirmed' })], w);
    expect(heads(page)).toEqual(['Field', 'Set to']);
    expect(cells(page)).toEqual([
      ['Title', 'New name'],
      ['Quantity', '5'],
      ['Status', 'Closed'],
    ]);
    expect(text()).not.toContain('No change');
    expect(text()).not.toContain('Current value');
    expect(text()).toContain('Updated');
    expect(page.host.querySelectorAll('[data-slot="record-chip"]')).toHaveLength(1);
    expect(page.host.querySelector('button')).toBeNull();

    await show(page, [proposal({ state: 'confirmed', action: 'create' })], w);
    expect(text()).toContain('Created');
    expect(text()).not.toContain('Other fields');

    await show(page, [
      proposal({
        state: 'confirmed',
        action: 'workflow',
        values: undefined,
        workflowName: 'Close the task',
        runId: OTHER,
      }),
    ]);
    expect(text()).toContain('Started');
    expect(card(page)?.getAttribute('data-run-id')).toBe(OTHER);
  });

  it('makes hidden characters visible', async () => {
    const record = row(1);
    Object.assign(record.values, { [TITLE]: 'Old\u200bname' });
    const w = world({ rows: [record] });
    const hidden = 'a\u202Eb\u2066c\uFEFFd\u0007e\tf\u200Bg\nh';
    await show(page, [proposal({ values: { [TITLE]: hidden } })], w);
    expect(cells(page)).toEqual([
      ['Title', 'Old[U+200B]name', 'a[U+202E]b[U+2066]c[U+FEFF]d[U+0007]e[U+0009]f[U+200B]g\nh'],
    ]);
    expect(page.host.querySelector('[data-slot="record-chip"]')?.textContent).toBe(
      'Old[U+200B]name Item',
    );
    await show(page, [
      proposal({
        action: 'workflow',
        values: undefined,
        recordId: undefined,
        workflowName: 'Pay\u202Eroll',
      }),
    ]);
    // Accents piled on one letter are one blot: from the sixth on they are named.
    const piled = `x${'\u0336'.repeat(7)}`;
    await show(page, [proposal({ values: { [TITLE]: `Việt e\u0323\u0302 ${piled}` } })], w);
    expect(cells(page)[0]?.[2]).toBe(`Việt e\u0323\u0302 x${'\u0336'.repeat(5)}[U+0336][U+0336]`);
    // What Unicode draws as nothing without calling it a control or a format character: fillers,
    // variation selectors, a joiner, the empty braille cell; and the two separators of lines.
    const nothing = ['\u3164', '\u115F', '\uFE01', '\u{E0101}', '\u034F', '\u2800', '\u2028'];
    await show(page, [proposal({ values: { [TITLE]: `a${nothing.join('')}b❤️` } })], w);
    expect(cells(page)[0]?.[2]).toBe(
      'a[U+3164][U+115F][U+FE01][U+E0101][U+034F][U+2800][U+2028]b❤️',
    );
    await show(page, [
      proposal({
        action: 'workflow',
        values: undefined,
        recordId: undefined,
        workflowName: 'Pay\u202Eroll',
      }),
    ]);
    expect(page.host.querySelector('h3')?.textContent).toBe('Start Pay[U+202E]roll');
    expect(text()).toContain('This starts the workflow Pay[U+202E]roll.');
    expect(text()).not.toContain('\u202E');
  });

  it('leaves the joiners that a script or a picture needs, and names every other', async () => {
    const stays = [
      'می\u200Cخواهم', // Persian
      'کار\u200Cها',
      'क\u094D\u200Dष क\u094D\u200Cष', // Devanagari
      'র\u200D\u09CDয', // Bengali
      'ന\u0D4D\u200D', // Malayalam, at the end of a word
      '👨\u200D👩\u200D👧 👩🏽\u200D💻 ❤\uFE0F\u200D🔥 1\uFE0F\u20E3',
    ];
    const named: [string, string][] = [
      ['pay\u200Cpal pay\u200Dpal', 'pay[U+200C]pal pay[U+200D]pal'],
      ['می\u200C\u200Cخواهم', 'می[U+200C][U+200C]خواهم'],
      ['می\u200Dخواهم', 'می[U+200D]خواهم'],
      ['می\u200C می\u200Ca', 'می[U+200C] می[U+200C]a'],
      ['क\u200Cष क\u094D\u200D\u200Dष', 'क[U+200C]ष क\u094D\u200D[U+200D]ष'],
      ['👨\u200D 👨\u200D\u200D👩 👨\u200Da', '👨[U+200D] 👨[U+200D][U+200D]👩 👨[U+200D]a'],
      // It does not part the accents piled on one letter, so that more of them stand there unnamed.
      ['क\u0301\u094D\u200D\u0301', 'क\u0301\u094D[U+200D]\u0301'],
      ['1\uFE0F 1\uFE0F2 a\uFE0F', '1[U+FE0F] 1[U+FE0F]2 a[U+FE0F]'],
      ['می\u202Eخ 👨\u202E👩', 'می[U+202E]خ 👨[U+202E]👩'],
    ];
    for (const [value, words] of [...stays.map((s) => [s, s] as const), ...named]) {
      await show(page, [proposal({ values: { [TITLE]: value } })]);
      expect(cells(page)[0]?.[2]).toBe(words);
    }
  });

  it('names no mark that the language puts into a date or an amount', async () => {
    const date = extraField(1, 'date', 'Due');
    const price = extraField(2, 'money', 'Price');
    const w = world({ type: typeWith(date, price) });
    const amount = { amount: -5000, currency: 'EUR' };
    await i18n.changeLanguage('ar');
    try {
      const values = { [date.id]: '2027-01-15', [price.id]: amount };
      await show(page, [proposal({ values })], w);
      const said = [formatDate('2027-01-15', 'ar'), formatMoney(amount, 'ar')];
      expect(said.every((words) => /\p{Cf}/u.test(words))).toBe(true);
      expect(cells(page).map((line) => line[2])).toEqual(said);
      // One that is no date is said as it is stored, so its hidden characters are named.
      await show(page, [proposal({ values: { [date.id]: '2027\u202E' } })], w);
      expect(cells(page)[0]?.[2]).toBe('2027[U+202E]');
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('reads a value that is no number, amount or time of the store as a text', async () => {
    const field = {
      date: extraField(1, 'date', 'Due'),
      dateTime: extraField(2, 'dateTime', 'At'),
      money: extraField(3, 'money', 'Price'),
      number: extraField(4, 'number', 'Count'),
    };
    for (const [kind, value] of [
      ['number', -5],
      ['money', { amount: -5000, currency: 'EUR' }],
      ['date', '2027-01-15'],
      ['dateTime', '2027-01-15T10:00:00Z'],
      ['dateTime', '2027-01-15T10:00:00.000Z'],
      ['dateTime', '2027-01-15T10:00:00+02:00'],
    ] as const) {
      expect(isFormatted(field[kind], value), String(value)).toBe(true);
    }
    for (const [kind, value] of [
      ['number', '5'],
      ['money', { amount: 1, currency: 'EU\u200BR' }],
      ['money', { amount: 1, currency: 'EUR and more' }],
      ['date', '2027-01-15\uFEFF'],
      ['date', '2027-01-15\n'],
      ['date', 'tomorrow'],
      ['dateTime', '\u200E2027-01-15T10:00:00Z'],
      ['dateTime', '2027-01-15 (or later)'],
    ] as const) {
      expect(isFormatted(field[kind], value), String(value)).toBe(false);
    }
    for (const type of Object.keys(FIELD_TYPES) as FieldType[]) {
      if (type in field) continue;
      expect(isFormatted(extraField(5, type, 'Extra'), 'a'), type).toBe(false);
    }

    const w = world({ type: typeWith(field.date, field.money) });
    const values = {
      [field.date.id]: '2027-01-15\uFEFF',
      [field.money.id]: { amount: 100, currency: 'EU\u202ER' },
    };
    await show(page, [proposal({ values })], w);
    expect(cells(page)[0]?.[2]).toBe('2027-01-15[U+FEFF]');
    expect(cells(page)[1]?.[2]).toContain('EU[U+202E]R');
    // A long one says its length and keeps its lines, as every text does.
    const long = `1 January\n${'x'.repeat(400)}`;
    await show(page, [proposal({ values: { [field.date.id]: long } })], w);
    expect(cells(page)[0]?.[2]).toContain('410 characters');
    expect(button(page, 'Show all')).toBeDefined();
  });

  it('a number, an amount or a time that is none cannot be confirmed', async () => {
    const field = {
      date: extraField(1, 'date', 'Due'),
      dateTime: extraField(2, 'dateTime', 'At'),
      money: extraField(3, 'money', 'Price'),
      number: extraField(4, 'number', 'Count'),
    };
    const w = world({ type: typeWith(...Object.values(field)) });
    const cases: [keyof typeof field, unknown, string | null][] = [
      ['date', 'next Friday', 'next Friday'],
      ['date', '2027-02-30', null],
      ['dateTime', 'soon', 'soon'],
      // A browser reads both as some time; the record store takes neither.
      ['dateTime', '1/2/2027', null],
      ['dateTime', '2027-01-15', null],
      ['money', { amount: 1.5, currency: 'EUR' }, null],
      ['money', { amount: 100, currency: 'euro' }, null],
      ['number', Number.POSITIVE_INFINITY, null],
    ];
    for (const [kind, value, words] of cases) {
      const values = { [TITLE]: 'New', [field[kind].id]: value } as Values;
      await show(page, [proposal({ values })], w);
      const what = `${kind} ${JSON.stringify(value)}`;
      if (words !== null) expect(cells(page)[1]?.[2], what).toBe(words);
      expect(text(), what).toContain(INCOMPLETE);
      expect(buttons(), what).toEqual(['Dismiss']);
    }
    // Taken away, or one that is: it can.
    for (const value of [null, '2027-02-28']) {
      await show(page, [proposal({ values: { [field.date.id]: value } })], w);
      expect(buttons()).toEqual(['Dismiss', 'Confirm']);
    }
  });

  it('two times of one minute do not read alike', async () => {
    const at = extraField(1, 'dateTime', 'At');
    const record = row(1);
    Object.assign(record.values, { [at.id]: '2030-01-02T12:00:00.000Z' });
    const w = world({ type: typeWith(at), rows: [record] });
    for (const value of ['2030-01-02T12:00:30.000Z', '2030-01-02T12:00:00.250Z']) {
      await show(page, [proposal({ values: { [at.id]: value } })], w);
      const [, before, after] = cells(page)[0] ?? [];
      expect(before).toBe(formatDateTime('2030-01-02T12:00:00.000Z', 'en'));
      expect(after).not.toBe(before);
      expect(after).toMatch(/:30 |:00\.250 /);
    }
  });

  it('a link stays text', async () => {
    const url = extraField(1, 'url', 'Site');
    const type = typeWith(url);
    await show(
      page,
      [proposal({ values: { [url.id]: 'https://evil.example/a' } })],
      world({ type }),
    );
    expect(cells(page)).toEqual([['Site', 'Empty', 'https://evil.example/a']]);
    expect(page.host.querySelector('a')).toBeNull();
  });

  it('cannot be confirmed when a value cannot be said', async () => {
    const options = { options: [{ id: 'a', label: { en: 'Alpha' } }] };
    const to = { targetTypeId: TYPE };
    // A value of each field type that has no words, or no exact ones.
    const unsayable: Record<FieldType, [object, unknown]> = {
      text: [{}, 5],
      longText: [{}, 5],
      email: [{}, 5],
      phone: [{}, 5],
      url: [{}, 5],
      number: [{}, 'five'],
      money: [{}, 5],
      date: [{}, 5],
      dateTime: [{}, 5],
      boolean: [{}, 'yes'],
      choice: [options, 'gone'],
      multiChoice: [options, ['a', 'gone']],
      reference: [to, OTHER],
      multiReference: [to, [row(1).id, OTHER]],
      user: [{}, OTHER],
      orgUnit: [{}, OTHER],
      legalEntity: [{}, OTHER],
      attachment: [{}, [OTHER]],
    };
    expect(Object.keys(unsayable).sort()).toEqual(Object.keys(FIELD_TYPES).sort());
    for (const [kind, [more, value]] of Object.entries(unsayable)) {
      const field = extraField(1, kind as FieldType, 'Extra', more);
      const w = world({ type: typeWith(field) });
      await show(page, [proposal({ values: { [TITLE]: 'New', [field.id]: value } as Values })], w);
      expect(text(), kind).toContain(INCOMPLETE);
      expect(buttons(), kind).toEqual(['Dismiss']);
      expect(text(), kind).not.toMatch(UUID);
    }
  });

  it('decides without React', () => {
    const words = { lang: 'en', label: 'Item 1' };
    const part = proposal({ values: { [TITLE]: 'New' } });
    const said = (exact: boolean) =>
      new Map([[TITLE, { status: 'ready' as const, text: 'New', exact }]]);
    const full = cardOf(part, itemType(), row(1), { ...words, proposed: said(true) });
    expect(full).toMatchObject({
      title: { key: 'proposal.update', name: 'Item' },
      chip: { typeId: TYPE, id: row(1).id },
      complete: true,
      notes: [],
    });
    expect(full.lines).toMatchObject([
      { fieldId: TITLE, name: 'Title', now: { value: 'Item 1' }, proposed: 'New', same: false },
    ]);
    expect(cardOf(part, itemType(), row(1), { ...words, proposed: said(false) }).complete).toBe(
      false,
    );
    expect(cardOf(part, itemType(), null, { ...words, proposed: said(true) }).complete).toBe(false);
  });
});
