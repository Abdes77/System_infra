// The block `settings` on a module that keeps its settings itself (design part 60, 4.6 and 4.9):
// the same fields as one form, saved together with the version the person began with.
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SettingInfo } from '../../src';
import { settingsBlock } from '../../src/blocks/settings/definition.ts';
import { en } from './catalog.ts';
import {
  accessProblems,
  begin,
  button,
  card,
  click,
  emitted,
  fail,
  host,
  input,
  keep,
  leave,
  NUMBER,
  note,
  open,
  opened,
  pending,
  readModule,
  refusal,
  type SetAllInput,
  serverSetAll,
  settle,
  shop,
  stub,
  TEXT,
  tabStops,
  type,
} from './stand-in.tsx';

const LIST = {
  kind: 'list',
  item: TEXT,
  itemLabelKey: null,
  minItems: 0,
  maxItems: 5,
  unique: false,
} as const;
const SETTINGS: SettingInfo[] = [
  {
    key: 'reply',
    field: TEXT,
    labelKey: 'shell:navigation.desktop',
    helpKey: 'shell:navigation.desktopHelp',
    elsewhere: { href: '/settings/mail', labelKey: 'shell:moduleSettings.chooseByName' },
  },
  { key: 'days', field: NUMBER, labelKey: 'shell:navigation.mobile' },
  { key: 'names', field: LIST, labelKey: 'shell:navigation.members' },
];
const whole = () => {
  const one = shop('mail').whole;
  if (!one) throw new Error('not bound');
  return one;
};
/** A colleague saves the whole form. */
const colleague = (values: Record<string, unknown>) =>
  Object.assign(whole(), {
    values: { ...whole().values, ...values },
    version: whole().version === null ? null : (whole().version as number) + 1,
  });
/** The module is read again, as after any event of the runtime. */
const readAgain = async () => {
  await act(async () => void readModule('mail'));
  await settle();
};

beforeAll(async () => {
  await settingsBlock.component();
});
beforeEach(() => {
  begin();
  keep('mail', {
    whole: {
      settings: SETTINGS,
      values: { reply: 'a@b.test', days: 7, names: ['Ada', 'Bo'] },
      version: 4,
    },
  });
});
afterEach(leave);

const SAVE = 'Save: mail';
const UNDO = 'Undo: mail';
const save = () => click(button(SAVE));
/** What a reader hears after the name of the field. */
const helpOf = (key: string) =>
  document.getElementById(input(key).getAttribute('aria-describedby') ?? '')?.textContent;
const conflictAt = (key: string) => card(key).querySelector('[data-slot="setting-conflict"]');

describe('the form of a module that keeps its settings itself', () => {
  it('has the same fields, one "Save" and one "Undo", and no source and no reset', async () => {
    await open('mail');
    expect(input('reply').value).toBe('a@b.test');
    expect(input('days').value).toBe('7');
    expect(card('reply').textContent).toContain(en.shell.navigation.desktopHelp);
    expect(helpOf('reply')).toBe(en.shell.navigation.desktopHelp);
    const buttons = [...host().querySelectorAll('button')].map((one) => one.textContent);
    expect(buttons.filter((text) => text === 'Save' || text === 'Undo')).toEqual(['Save', 'Undo']);
    expect(host().querySelector('[data-slot="setting-source"], [data-source]')).toBeNull();
    expect(host().textContent).not.toContain('inherited');
    expect(button(SAVE).disabled).toBe(true);
    expect(button(UNDO).disabled).toBe(true);
    await click(host().querySelector<HTMLElement>('a[href="/settings/mail"]'));
    expect(opened).toHaveBeenCalledWith('/settings/mail');
    expect(accessProblems(host())).toEqual([]);
  });

  it('saves what was typed together, with the version it was read with', async () => {
    await open('mail');
    await type(input('reply'), 'c@d.test');
    await type(input('days'), '9');
    await save();
    expect(stub.setAll.mock.calls).toEqual([
      [{ module: 'mail', values: { reply: 'c@d.test', days: 9 }, expectedVersion: 4 }],
    ]);
    expect(note()).toBe('Saved.');
    expect(button(SAVE).disabled).toBe(true);
    expect(emitted.mock.calls).toEqual([['saved', { module: 'mail' }]]);
    // The next one names the new version.
    await type(input('days'), '10');
    expect(note()).toBe('');
    await save();
    expect(stub.setAll.mock.calls[1]?.[0]).toMatchObject({
      values: { days: 10 },
      expectedVersion: 5,
    });
  });

  it('`keys`: the settings that are not shown are neither drawn nor sent', async () => {
    await open('mail', { keys: ['names', 'nothing', 'days'] });
    expect(
      [...host().querySelectorAll<HTMLElement>('[data-setting]')].map((one) => one.dataset.setting),
    ).toEqual(['names', 'days']);
    await type(input('days'), '9');
    await save();
    expect(stub.setAll.mock.calls[0]?.[0].values).toEqual({ days: 9 });
    expect(whole().values).toEqual({ reply: 'a@b.test', days: 9, names: ['Ada', 'Bo'] });
  });

  it('keeps what is typed when it is read again; what was not touched follows', async () => {
    await open('mail');
    await type(input('reply'), 'mine@b.test');
    await type(input('days'), '1,000');
    colleague({ days: 30, names: ['Cy'] });
    await readAgain();
    expect(input('reply').value).toBe('mine@b.test');
    expect(input('days').value).toBe('1,000');
    expect(card('names').querySelectorAll('input')).toHaveLength(1);
    expect(button(SAVE).disabled).toBe(true);
    await type(input('days'), '12');
    // It was begun before the colleague saved, so the save meets the choice and writes nothing.
    await save();
    expect(stub.setAll.mock.calls[0]?.[0].expectedVersion).toBe(4);
    expect(whole().values).toMatchObject({ reply: 'a@b.test', days: 30 });
  });

  it('"Undo" drops everything typed, also unreadable text, and the focus stays', async () => {
    await open('mail');
    await type(input('days'), '1,000');
    await type(input('reply'), 'x');
    expect(button(SAVE).disabled).toBe(true);
    button(UNDO).focus();
    await click(button(UNDO));
    expect(input('days').value).toBe('7');
    expect(input('reply').value).toBe('a@b.test');
    expect(host().querySelector('[data-slot="setting-problem"]')).toBeNull();
    expect(button(UNDO).disabled).toBe(true);
    expect(document.activeElement).toBe(card('reply').querySelector('h3'));
    expect(stub.setAll).not.toHaveBeenCalled();
    await type(input('days'), '8');
    expect(button(SAVE).disabled).toBe(false);
  });

  it('a value typed and taken back leaves nothing to save and follows what is stored', async () => {
    await open('mail');
    await type(input('reply'), 'x');
    await type(input('reply'), 'a@b.test');
    expect(button(SAVE).disabled).toBe(true);
    colleague({ reply: 'theirs@b.test' });
    await readAgain();
    expect(input('reply').value).toBe('theirs@b.test');
    // What is typed from now on stands on the newest version.
    await type(input('reply'), 'y');
    await save();
    expect(stub.setAll.mock.calls[0]?.[0].expectedVersion).toBe(5);
    expect(note()).toBe('Saved.');
  });

  it('two quick clicks send once, and while it is on its way the form waits', async () => {
    const wait = pending<undefined>();
    stub.setAll.mockReturnValue(wait.promise);
    await open('mail');
    await type(input('days'), '9');
    await act(async () => {
      button(SAVE).click();
      button(SAVE).click();
    });
    expect(stub.setAll).toHaveBeenCalledTimes(1);
    expect(input('reply').disabled).toBe(true);
    await act(async () => wait.reject(new Error('offline')));
    await settle();
    expect(refusal()).toBe('Not saved. Try again.');
    expect(input('days').value).toBe('9');
    expect(emitted).not.toHaveBeenCalled();
  });
});

describe('a conflict', () => {
  const meet = async () => {
    await open('mail');
    await type(input('reply'), 'mine@b.test');
    await type(input('days'), '9');
    colleague({ reply: 'theirs@b.test', days: 30, names: ['Cy'] });
    await save();
  };

  it('shows the newest value at each setting that differs; "Use mine" saves the whole form', async () => {
    await meet();
    expect(input('reply').value).toBe('mine@b.test');
    expect(input('reply', '-newest').value).toBe('theirs@b.test');
    expect(input('days', '-newest').value).toBe('30');
    expect(input('days', '-newest').disabled).toBe(true);
    // Nobody typed here: the newest value is on screen already.
    expect(conflictAt('names')).toBeNull();
    expect(refusal()).toContain('someone else changed these settings');
    expect(button(SAVE)).toBeUndefined();
    expect(accessProblems(host())).toEqual([]);
    // Working on a value does not take the choice away; one that is the newest is no difference.
    await type(input('days'), '30');
    expect(conflictAt('days')).toBeNull();
    await type(input('reply'), 'mine.too@b.test');
    await click(button('Use mine'));
    expect(stub.setAll.mock.calls[1]?.[0]).toEqual({
      module: 'mail',
      values: { reply: 'mine.too@b.test' },
      expectedVersion: 5,
    });
    expect(whole().values).toEqual({ reply: 'mine.too@b.test', days: 30, names: ['Cy'] });
    expect(note()).toBe('Saved.');
    expect(refusal()).toBe('');
  });

  it('a second press on "Save" never lands on "Use mine"', async () => {
    await open('mail');
    await type(input('reply'), 'mine@b.test');
    colleague({ reply: 'theirs@b.test' });
    const pressed = button(SAVE);
    pressed.focus();
    await click(pressed);
    expect(button('Use mine')).not.toBe(pressed);
    expect(document.activeElement).toBe(card('reply').querySelector('h3'));
    await click(pressed);
    expect(stub.setAll).toHaveBeenCalledTimes(1);
  });

  it('"Use theirs" drops the whole form and writes nothing', async () => {
    await meet();
    button('Use theirs').focus();
    await click(button('Use theirs'));
    expect(input('reply').value).toBe('theirs@b.test');
    expect(input('days').value).toBe('30');
    expect(stub.setAll).toHaveBeenCalledTimes(1);
    expect(refusal()).toBe('');
    expect(button(SAVE).disabled).toBe(true);
    expect(document.activeElement).toBe(card('reply').querySelector('h3'));
  });

  it('ends at the last value that differs, also beside one a colleague stored as well', async () => {
    await open('mail');
    await type(input('reply'), 'same@b.test');
    await type(input('days'), '9');
    colleague({ reply: 'same@b.test', days: 30 });
    await save();
    expect(conflictAt('reply')).toBeNull();
    expect(input('days', '-newest').value).toBe('30');
    await type(input('days'), '30');
    expect(button('Use mine')).toBeUndefined();
    expect(refusal()).toBe('');
  });

  it('there is none where a colleague stored the very same value beside another one', async () => {
    await open('mail');
    await type(input('reply'), 'same@b.test');
    colleague({ reply: 'same@b.test', names: ['Cy'] });
    // Refused for its version; what was typed is in force all the same.
    await save();
    expect(button('Use mine')).toBeUndefined();
    expect(refusal()).toBe('');
    expect(note()).toBe('Saved.');
    expect(whole().values).toMatchObject({ reply: 'same@b.test', names: ['Cy'] });
  });

  it('ends when every value typed is the newest', async () => {
    await meet();
    await type(input('reply'), 'theirs@b.test');
    await type(input('days'), '30');
    expect(button('Use mine')).toBeUndefined();
    expect(refusal()).toBe('');
    await type(input('days'), '31');
    expect(refusal()).toBe('');
    await save();
    expect(note()).toBe('Saved.');
  });

  it('no old value is shown as the newest when it cannot be read', async () => {
    await open('mail');
    await type(input('reply'), 'mine@b.test');
    colleague({ reply: 'theirs@b.test' });
    stub.get.mockRejectedValue(new Error('no'));
    await save();
    expect(refusal()).toContain('someone else changed these settings');
    expect(conflictAt('reply')).toBeNull();
    expect(input('reply').value).toBe('mine@b.test');
    expect(button(SAVE).disabled).toBe(false);
  });

  it('"Use mine" that failed is not asked for again', async () => {
    await meet();
    stub.setAll.mockRejectedValueOnce(new Error('offline'));
    await click(button('Use mine'));
    expect(refusal()).toBe('Not saved. Try again.');
    await save();
    expect(stub.setAll.mock.calls[2]?.[0].expectedVersion).toBe(5);
    expect(note()).toBe('Saved.');
  });

  it('a module without a version has none: the last save wins', async () => {
    whole().version = null;
    await open('mail');
    await type(input('reply'), 'mine@b.test');
    colleague({ reply: 'theirs@b.test' });
    await readAgain();
    expect(input('reply').value).toBe('mine@b.test');
    await save();
    expect(stub.setAll.mock.calls[0]?.[0].expectedVersion).toBeNull();
    expect(note()).toBe('Saved.');
    expect(whole().values.reply).toBe('mine@b.test');
  });
});

describe('a refusal', () => {
  it('stands at its setting and place until that one is changed', async () => {
    stub.setAll.mockRejectedValueOnce(
      fail('VALIDATION', {
        issues: [
          { path: 'days', code: 'too_big' },
          { path: 'names.1', code: 'duplicate' },
        ],
      }),
    );
    await open('mail');
    await type(input('days'), '9');
    await save();
    expect(note()).toBe('Not saved. Check the value.');
    expect(input('days').getAttribute('aria-invalid')).toBe('true');
    expect(card('days').textContent).toContain('This is too large or too long.');
    const [first, second] = card('names').querySelectorAll('input');
    expect(first?.getAttribute('aria-invalid')).toBeNull();
    expect(second?.getAttribute('aria-invalid')).toBe('true');
    expect(accessProblems(host())).toEqual([]);
    await type(input('days'), '8');
    expect(input('days').getAttribute('aria-invalid')).toBeNull();
    expect(second?.getAttribute('aria-invalid')).toBe('true');
    expect(note()).toBe('Not saved. Check the value.');
    await type(second as HTMLInputElement, 'Cy');
    expect(note()).toBe('');
    await save();
    expect(whole().values).toMatchObject({ days: 8, names: ['Ada', 'Cy'] });
  });

  it('without a setting it belongs to says "not saved"', async () => {
    stub.setAll.mockRejectedValue(fail('VALIDATION'));
    await open('mail');
    await type(input('days'), '9');
    await save();
    expect(refusal()).toBe('Not saved. Try again.');
    expect(note()).toBe('');
  });

  it('keeps what was typed when the workspace became read-only', async () => {
    stub.setAll.mockImplementation(async (_: SetAllInput) => {
      stub.person.readOnly = true;
      throw fail('TENANT_READ_ONLY');
    });
    await open('mail');
    await type(input('days'), '9');
    await save();
    expect(refusal()).toBe(en.shell.moduleSettings.readOnly);
    expect(input('days').value).toBe('9');
    expect(input('days').disabled).toBe(true);
    for (const one of host().querySelectorAll('button')) expect(one.disabled).toBe(true);
  });

  it('readable and not editable, as the answer says: the values with "Ask an admin"', async () => {
    whole().canEdit = false;
    await open('mail');
    expect(host().textContent).toContain('Ask an admin');
    expect(input('reply').value).toBe('a@b.test');
    for (const one of host().querySelectorAll('input')) expect(one.disabled).toBe(true);
    expect(button(SAVE)).toBeUndefined();
    expect(accessProblems(host())).toEqual([]);
  });
});

describe('the keyboard alone', () => {
  it('types, undoes and saves, and the focus stays with the setting', async () => {
    stub.setAll.mockImplementation(serverSetAll);
    await open('mail', { keys: ['reply', 'days'] });
    await type(input('days'), '9');
    expect(
      tabStops().map((one) => one.id || one.getAttribute('aria-label') || one.textContent),
    ).toEqual([
      'Choose members by name',
      'module-setting-reply',
      'module-setting-days',
      SAVE,
      UNDO,
    ]);
    // Enter or space on a native button is a click on what has the focus.
    tabStops()[3]?.focus();
    await click(document.activeElement as HTMLElement);
    expect(note()).toBe('Saved.');
    expect(document.activeElement).toBe(card('days').querySelector('h3'));
  });

  it('after a refusal the focus is where something is wrong, when its button is gone', async () => {
    await open('mail');
    await type(input('reply'), 'mine@b.test');
    colleague({ reply: 'theirs@b.test' });
    await save();
    stub.setAll.mockRejectedValueOnce(
      fail('VALIDATION', { issues: [{ path: 'days', code: 'too_big' }] }),
    );
    button('Use mine').focus();
    await click(button('Use mine'));
    expect(document.activeElement).toBe(card('days').querySelector('h3'));
  });
});
