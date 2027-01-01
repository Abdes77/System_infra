// The question before an operation runs (design part 60, 4.1, 4.3 and section 5), asked by the runtime's
// own `parts.question` on a page whose author wants it to say something else: who and what it names, and
// by which way; what is sent and what stands there; when the button works; every way to say no.
import { readFileSync } from 'node:fs';
import type { ModuleRow } from '@erp/blocks';
import type { ResolvedRole } from '@erp/config';
import type { CatalogueField, CatalogueOperation } from '@erp/module-registry/catalogue';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRuntimeCache } from '../../src/data/cache.ts';
import { WINDOW_CLASS } from '../../src/render/window-class.ts';
import { deferred, FakeApiError } from '../data/helpers.tsx';
import { button, click as clickOn, i18n, node, settle } from '../render/helpers.tsx';
import {
  blocks,
  type Drawn,
  drawPage,
  type Message,
  messages,
  operation,
  TEXT,
  texts,
} from './run-helpers.tsx';
import { type ViewServer, viewEntry, viewRow, viewServer } from './stand-in.ts';

/** The catalogue of the views, which the data layer loads once; `gate` holds it back. */
const catalogue = vi.hoisted(() => ({
  entries: [] as unknown[],
  gate: undefined as Promise<void> | undefined,
}));
vi.mock('../../../module-registry/src/catalogue.json', async () => {
  await catalogue.gate;
  return { default: catalogue.entries };
});
const SEATS = viewEntry('team.seats', {
  kind: 'one',
  labelKey: 'confirmt:seats',
  title: 'used',
  columns: {
    used: { type: 'number', labelKey: 'confirmt:used' },
    state: {
      type: 'choice',
      labelKey: 'confirmt:state',
      options: [{ value: 'low', labelKey: 'confirmt:low' }],
    },
    secret: { type: 'text', labelKey: 'confirmt:secret' },
    note: { type: 'text', labelKey: 'confirmt:note' },
  },
});
const TEAM = viewEntry('team.all');
const CLOSED = viewEntry('team.closed', { grant: 'nobody' });
const CLOSED_ONE = viewEntry('team.closedOne', { kind: 'one', grant: 'nobody' });
catalogue.entries.push(SEATS, TEAM, CLOSED, CLOSED_ONE);

i18n.addResourceBundle('en', 'confirmt', {
  remove: 'Remove member',
  removeTitle: 'Remove {{name}}?',
  removeText: '{{name}} loses access at once.',
  setRoles: 'Change roles',
  rolesTitle: 'Change the roles of {{name}}?',
  rolesText: 'From now on {{name}} has the roles below.',
  close: 'Close the workspace',
  closeTitle: 'Close it?',
  closeText: 'Nobody gets in any more.',
  archive: 'Archive',
  member: 'Member',
  roles: 'Roles',
  invitation: 'Invitation',
  note: 'Note',
  noteHelp: 'It is sent along.',
  noNote: 'No note',
  thing: 'Thing',
  seats: 'Seats after this',
  used: 'Used',
  state: 'State',
  low: 'Few left',
  secret: 'Secret',
  done: 'Done',
});

// ---------- operations ----------

const TEXT_FIELD = {
  kind: 'text',
  format: 'plain',
  multiline: false,
  minLength: 0,
  maxLength: 10000,
} as const;
const list = {
  kind: 'list',
  item: TEXT_FIELD,
  itemLabelKey: null,
  minItems: 0,
  maxItems: 50,
  unique: false,
} as const;
const optional = (inner: CatalogueField['field']) =>
  ({ kind: 'nullable', inner, nullLabelKey: 'confirmt:noNote' }) as const;
const USER = { field: TEXT_FIELD, labelKey: 'confirmt:member', names: 'person' } as const;
const NOTE = { field: TEXT_FIELD, labelKey: 'confirmt:note' } as const;

/** Asked first: not quiet, as `operation` makes it. */
const asked = (name: string, more: Partial<CatalogueOperation>) =>
  operation(name, { quiet: undefined, doneKey: 'confirmt:done', ...more });
const REMOVE = asked('remove', {
  labelKey: 'confirmt:remove',
  args: { userId: USER },
  row: { idArg: 'userId' },
  confirm: { titleKey: 'confirmt:removeTitle', textKey: 'confirmt:removeText', tone: 'danger' },
});
const SET_ROLES = asked('setRoles', {
  labelKey: 'confirmt:setRoles',
  args: { userId: USER, roleIds: { field: list, labelKey: 'confirmt:roles', names: 'role' } },
  row: { idArg: 'userId' },
  confirm: { titleKey: 'confirmt:rolesTitle', textKey: 'confirmt:rolesText' },
});
/** Without `confirm`, on a thing nothing can name. */
const ARCHIVE = asked('archive', {
  labelKey: 'confirmt:archive',
  args: { id: { field: TEXT_FIELD, labelKey: 'confirmt:thing' } },
  row: { idArg: 'id' },
});
const CLOSE = asked('close', {
  labelKey: 'confirmt:close',
  args: {},
  confirm: { titleKey: 'confirmt:closeTitle', textKey: 'confirmt:closeText' },
});
/** `entry` with more in its `confirm`. */
const confirming = (entry: CatalogueOperation, more: object): CatalogueOperation => ({
  ...entry,
  confirm: { ...(entry.confirm as NonNullable<CatalogueOperation['confirm']>), ...more },
});

// ---------- the workspace ----------

const ROLES = [
  { id: 'r-admin', key: 'admin', name: { en: 'Administrator' } },
  { id: 'r-view', key: 'view', name: { en: 'Viewer' } },
  { id: 'r-twin1', key: 'twin1', name: { en: 'Twin' } },
  { id: 'r-twin2', key: 'twin2', name: { en: 'Twin' } },
  { id: 'r-like1', key: 'like1', name: { en: 'Sales team' } },
  { id: 'r-like2', key: 'like2', name: { en: 'Sales  team\u200b ' } },
] as ResolvedRole[];
const LONG = 'x'.repeat(5000);
const PEOPLE: Record<string, [name: string, email: string]> = {
  'u-ada': ['Ada', 'ada@example.com'],
  'u-eve': ['Eve', 'eve@example.com'],
  'u-sam1': ['Sam', 'sam.one@example.com'],
  'u-sam2': ['Sam', 'sam.two@example.com'],
  'u-blank': [' \u200b', 'blank@example.com'],
  'u-markup': ['<b>Bo</b> {{name}} $t(common:save)', 'bo@example.com'],
  'u-hebrew': ['דנה', 'dana@example.com'],
  'u-turned': ['Ann\u202egnp', 'ann@example.com'],
  'u-long': [LONG, 'long@example.com'],
  'u-spaces': ['Ann  Lee', 'ann.lee@example.com'],
};
const peopleList = () =>
  vi.fn(async ({ ids = [] }: { ids?: string[] }) => ({
    people: ids.flatMap((id) => (PEOPLE[id] ? [{ id, name: PEOPLE[id][0] }] : [])),
  }));
const membersList = () =>
  vi.fn(async () => ({
    members: Object.entries(PEOPLE).map(([userId, [name, email]]) => ({ userId, name, email })),
    invitations: [{ id: 'i-1', email: 'new@example.com' }],
  }));

let people: ReturnType<typeof peopleList>;
let members: ReturnType<typeof membersList>;
let shown: Message[];
let drawn: Drawn | undefined;
beforeEach(() => {
  people = peopleList();
  members = membersList();
  shown = messages();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error');
  const now = performance.now.bind(performance);
  vi.spyOn(performance, 'now').mockImplementation(() => now() + ahead);
});
afterEach(async () => {
  await drawn?.app.unmount();
  drawn = undefined;
  blocks.clear();
  catalogue.gate = undefined;
  // React says here what it has against a drawing: a key that is missing, a tag in a wrong place.
  expect(vi.mocked(console.error).mock.calls.filter(([text]) => !/act\(/.test(text))).toEqual([]);
  vi.restoreAllMocks();
});

type Options = NonNullable<Parameters<typeof drawPage>[2]> & {
  mayList?: boolean;
  server?: ViewServer;
  ask?: string[];
};
/** The page with the button "Open" bound to `entry` by the values of `args`; answers the counted call. */
async function draw(
  entry: CatalogueOperation,
  args: Record<string, unknown> = {},
  { mayList = true, server, ask, ...options }: Options = {},
) {
  const call = vi.fn(async (procedure: string, input: unknown) =>
    procedure.startsWith('views.') ? server?.call(procedure, input) : null,
  );
  const action = {
    do: 'runOperation',
    operation: entry.name,
    args: Object.fromEntries(Object.entries(args).map(([name, value]) => [name, { value }])),
    ...(ask ? { ask } : {}),
  };
  drawn = await drawPage([entry], action, {
    label: 'Open',
    call,
    roles: ROLES,
    grants: { manageMembers: mayList },
    api: { people: { list: people }, members: { list: members } },
    ...options,
  });
  /** What was sent of operations: the views are read through the same function. */
  return () => call.mock.calls.filter(([procedure]) => !procedure.startsWith('views.'));
}
/** The run as a block of the page starts it. */
function runs(entry: CatalogueOperation, args: object, opts?: Parameters<Drawn['block']>[2]) {
  // In an object, so that the question is not waited for with its outcome.
  return { outcome: (drawn as Drawn).block(entry.name, { ...args }, opts) };
}

/** How far the clock is ahead: nobody waits in these tests for a person who reads. */
let ahead = 0;
/** A click of somebody who has read what stands there. */
const click = (on: Parameters<typeof clickOn>[0]) => {
  ahead += 1000;
  return clickOn(on);
};

const until = (what: () => void) => vi.waitFor(what);
const win = () => document.querySelector<HTMLElement>('[data-slot="operation-question"]');
const closed = () => until(() => expect(win()).toBeNull());
/** Waits for the question, and no longer than it needs to be drawn. */
async function stands(): Promise<HTMLElement> {
  await until(() => expect(win()).toBeTruthy());
  await settle();
  return win() as HTMLElement;
}
async function press(): Promise<HTMLElement> {
  const open = button('Open') as HTMLButtonElement;
  open.focus();
  await click(open);
  return stands();
}
const inWin = (label: string) =>
  [...(win()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
    (one) => one.textContent === label,
  ) as HTMLButtonElement;
const title = () => win()?.querySelector('[data-slot="dialog-title"]')?.textContent;
const textOf = () => win()?.querySelector('[data-slot="dialog-description"] > p')?.textContent;
const rowsIn = (slot: string) =>
  [...(win()?.querySelectorAll(`[data-slot="${slot}"] > div`) ?? [])].map((row) => [
    row.querySelector('dt')?.textContent,
    row.querySelector('dd')?.textContent,
  ]);
const rows = () => rowsIn('operation-values');
const preview = () => rowsIn('operation-preview');
const entries = () =>
  [...(win()?.querySelectorAll('[data-slot="operation-values"] li') ?? [])].map(
    (one) => one.textContent,
  );
const waits = () => win()?.querySelector('[role="status"]')?.textContent;
const works = (label: string) => inWin(label).getAttribute('aria-disabled') !== 'true';
async function type(value: string): Promise<void> {
  const field = win()?.querySelector('input') as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function pressEscape(): Promise<void> {
  await act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  });
  await settle();
}

// The first of the file: what holds it back is loaded once.
describe('the preview', () => {
  const WITH = confirming(REMOVE, { preview: 'team.seats' });
  const ADA = { userId: 'u-ada' };
  const ROW = viewRow('s', { used: 4, state: 'low', note: LONG, secret: 'hush' });

  it('waits for the catalogue, the code and the row, and then shows the row', async () => {
    const gate = deferred<void>();
    catalogue.gate = gate.promise;
    const server = viewServer([SEATS], { 'team.seats': [ROW] });
    server.hide('team.seats', ['secret']);
    const sent = await draw(WITH, ADA, { server });
    await press();
    expect(waits()).toBe('One moment: what will happen is being read.');
    expect(works('Remove member')).toBe(false);
    expect(win()?.textContent).not.toContain('cannot be shown');
    expect(server.count()).toBe(0);
    await click(inWin('Remove member'));
    expect(sent()).toEqual([]);

    await act(async () => gate.resolve());
    await until(() => expect(preview()).not.toEqual([]));
    expect(preview()).toEqual([
      ['Used', '4'],
      ['State', 'Few left'],
      ['Note', `${'x'.repeat(200)}…`],
    ]);
    expect(win()?.textContent).toContain('Seats after this');
    expect(server.requests[0]?.input).toEqual({ params: ADA });
    expect(waits()).toBe('');
    await click(inWin('Remove member'));
    await closed();
    expect(sent()).toEqual([['things.remove.procedure', ADA]]);
  });

  it('that failed holds the button until it is read again', async () => {
    const server = viewServer([SEATS], { 'team.seats': [ROW] });
    server.refuse('team.seats', new FakeApiError('INTERNAL_SERVER_ERROR'));
    const sent = await draw(WITH, ADA, { server });
    await press();
    await until(() => expect(waits()).toContain('could not be read, so this cannot be answered'));
    await click(inWin('Remove member'));
    expect(sent()).toEqual([]);
    server.refuse('team.seats', null);
    await click(inWin('Try again'));
    await until(() => expect(preview()).toHaveLength(4));
    expect(works('Remove member')).toBe(true);
  });

  it.each([
    ['of a view this person may not use', 'team.closedOne', [ROW]],
    ['of a view that answers no row', 'team.seats', []],
    ['of a name that is no view', 'team.nothing', []],
  ])('%s says that it cannot be shown, and the question can be answered', async (_, view, row) => {
    const server = viewServer([SEATS, CLOSED_ONE], { [view]: row });
    const sent = await draw(confirming(REMOVE, { preview: view }), ADA, { server });
    await press();
    await until(() => expect(win()?.textContent).toContain('A preview cannot be shown.'));
    expect(server.count('team.closedOne')).toBe(0);
    await click(inWin('Remove member'));
    await closed();
    expect(sent()).toHaveLength(1);
  });
});

describe('a button labelled "Open" that removes a member', () => {
  it('is asked first, by the name of the member and of what is done', async () => {
    const sent = await draw(REMOVE, { userId: 'u-ada' });
    const window = await press();
    expect(title()).toBe('Remove Ada (ada@example.com)?');
    expect(textOf()).toBe('Ada (ada@example.com) loses access at once.');
    expect(rows()).toEqual([['Member', 'Ada (ada@example.com)']]);
    expect(window.textContent).not.toContain('Open');
    expect(inWin('Remove member').dataset.variant).toBe('destructive');
    expect(sent()).toEqual([]);
    expect(people).toHaveBeenCalledExactlyOnceWith({ ids: ['u-ada'] });
    expect(members).toHaveBeenCalledTimes(1);

    await click(inWin('Remove member'));
    await closed();
    expect(sent()).toEqual([['things.remove.procedure', { userId: 'u-ada' }]]);
    expect(texts(shown)).toEqual(['Done']);
  });

  it('says which roles the page set, and to whom', async () => {
    await draw(SET_ROLES, { userId: 'u-eve', roleIds: ['r-view', 'r-admin', 'r-twin2', 'r-gone'] });
    await press();
    expect(title()).toBe('Change the roles of Eve (eve@example.com)?');
    expect(entries()).toEqual([
      'Viewer',
      'Administrator',
      'Twin (r-twin2)',
      'r-gone (this name could not be read)',
    ]);
  });

  it('tells two roles apart whose names only look the same', async () => {
    await draw(SET_ROLES, { userId: 'u-eve', roleIds: ['r-like1', 'r-like2'] });
    await press();
    expect(entries()).toEqual(['Sales team (r-like1)', 'Sales  team\u200b  (r-like2)']);
  });

  it('takes no name from the event, whosever row it carries', async () => {
    const payload = { id: 'u-eve', name: 'Eve', title: 'Eve', userId: 'u-eve' };
    await draw(REMOVE, { userId: 'u-ada' }, { payload });
    const window = await press();
    expect(title()).toBe('Remove Ada (ada@example.com)?');
    expect(window.textContent).not.toContain('Eve');
  });

  it('has the name read anew for each question', async () => {
    await draw(REMOVE, { userId: 'u-ada' });
    await press();
    await pressEscape();
    await closed();
    people.mockImplementation(async () => ({ people: [{ id: 'u-ada', name: 'Ada King' }] }));
    await press();
    expect(title()).toBe('Remove Ada King (ada@example.com)?');
    expect(people).toHaveBeenCalledTimes(2);
  });
});

describe('who a person is', () => {
  it.each([
    ['one of two with the same name', 'u-sam2', 'Sam (sam.two@example.com)'],
    ['nobody', 'u-nobody', 'u-nobody (this name could not be read)'],
    ['an id that reads as a name', 'Ada', 'Ada (this name could not be read)'],
    ['one without a name', 'u-blank', 'blank@example.com'],
    [
      'one whose name holds markup',
      'u-markup',
      '<b>Bo</b> {{name}} $t(common:save) (bo@example.com)',
    ],
    ['a name of another direction', 'u-hebrew', 'דנה (dana@example.com)'],
    ['a name that turns what follows', 'u-turned', 'Ann\ufffdgnp (ann@example.com)'],
    ['a name of 5,000 characters', 'u-long', `${'x'.repeat(200)}… (long@example.com)`],
  ])('%s', async (_, userId, name) => {
    await draw(REMOVE, { userId });
    await press();
    expect(title()).toBe(`Remove ${name}?`);
    expect(rows()).toEqual([['Member', name]]);
    expect(win()?.querySelector('b')).toBeNull();
    expect(works('Remove member')).toBe(true);
    // Each text of somebody else keeps its direction to itself.
    for (const one of win()?.querySelectorAll('dd bdi') ?? [])
      expect(name).toContain(one.textContent);
    expect(win()?.querySelectorAll('dd bdi').length).toBeGreaterThan(0);
  });

  it('without the right to read the members: the id beside the name, and nobody is asked', async () => {
    await draw(REMOVE, { userId: 'u-sam1' }, { mayList: false });
    await press();
    expect(title()).toBe('Remove Sam (u-sam1)?');
    expect(members).not.toHaveBeenCalled();
  });

  it('with members that could not be read, and with a client that has none', async () => {
    members.mockRejectedValue(new FakeApiError('FORBIDDEN'));
    await draw(REMOVE, { userId: 'u-sam1' });
    await press();
    expect(title()).toBe('Remove Sam (u-sam1)?');
    await drawn?.app.unmount();
    await draw(REMOVE, { userId: 'u-blank' }, { api: { people: { list: people } } });
    await press();
    expect(title()).toBe('Remove u-blank?');
  });

  it('waits for the name', async () => {
    const answer = deferred<{ people: { id: string; name: string }[] }>();
    people.mockImplementation(() => answer.promise);
    const sent = await draw(REMOVE, { userId: 'u-ada' });
    await press();
    expect(waits()).toBe('One moment: the names are being read.');
    expect(works('Remove member')).toBe(false);
    await click(inWin('Remove member'));
    expect(sent()).toEqual([]);
    expect(win()).toBeTruthy();
    await act(async () => answer.resolve({ people: [{ id: 'u-ada', name: 'Ada' }] }));
    await settle();
    expect(waits()).toBe('');
    expect(title()).toBe('Remove Ada (ada@example.com)?');
    expect(works('Remove member')).toBe(true);
  });

  it('says that a name could not be read, and the question can be answered', async () => {
    people.mockRejectedValue(new FakeApiError('INTERNAL_SERVER_ERROR'));
    const sent = await draw(REMOVE, { userId: 'u-ada' });
    await press();
    expect(title()).toBe('Remove u-ada (this name could not be read)?');
    await click(inWin('Remove member'));
    await closed();
    expect(sent()).toHaveLength(1);
  });

  it('an invitation is its address, and its id where that cannot be read', async () => {
    const revoke = asked('revoke', {
      labelKey: 'confirmt:remove',
      args: { id: { field: TEXT_FIELD, labelKey: 'confirmt:invitation', names: 'invitation' } },
      row: { idArg: 'id' },
    });
    await draw(revoke, { id: 'i-1' });
    await press();
    expect(textOf()).toBe('This will be done for new@example.com');
    expect(people).not.toHaveBeenCalled();
    await drawn?.app.unmount();
    await draw(revoke, { id: 'i-1' }, { mayList: false });
    await press();
    expect(rows()).toEqual([['Invitation', 'i-1 (this name could not be read)']]);
  });

  it('several are named one by one, in more than one reading when they are many', async () => {
    const ids = [...Array.from({ length: 100 }, (_, at) => `u-${at}`), 'u-ada'];
    const many = asked('many', {
      labelKey: 'confirmt:remove',
      args: { ids: { field: list, labelKey: 'confirmt:member', names: 'person' } },
    });
    await draw(many, { ids });
    await press();
    expect(people.mock.calls.map(([input]) => input.ids?.length)).toEqual([100, 1]);
    expect(entries()).toHaveLength(101);
    expect(entries().at(-1)).toBe('Ada (ada@example.com)');
    expect(textOf()).toBe('This will be done.');
  });
});

describe('the title of the row', () => {
  const ROW: ModuleRow = viewRow('u-ada', { name: 'Ada of the list' });
  const ask = async (
    row: ModuleRow,
    view?: string,
    { entry = REMOVE, mayList = true }: { entry?: CatalogueOperation; mayList?: boolean } = {},
  ) => {
    await draw(entry, {}, { server: viewServer([TEAM]), mayList });
    // The catalogue of the views is there, as on a page that shows one.
    await act(async () => void blocks.get('home')?.view('team.all'));
    await until(() => expect(blocks.get('home')?.view('team.all')).not.toBeNull());
    const idArg = entry.row?.idArg as string;
    runs(entry, { [idArg]: 'u-ada' }, { row, ...(view ? { view } : {}) });
    await act(async () => {});
    await stands();
  };

  it('names it when the block says which view the row came from', async () => {
    await ask(ROW, 'team.all');
    // A person chose that name, and a colleague may bear it: what nobody chooses stands beside it.
    expect(title()).toBe('Remove Ada of the list (ada@example.com)?');
    expect(rows()).toEqual([['Member', 'Ada of the list (ada@example.com)']]);
    expect(people).not.toHaveBeenCalled();
  });

  it('has the id beside a person whose address this person may not read', async () => {
    await ask(ROW, 'team.all', { mayList: false });
    expect(title()).toBe('Remove Ada of the list (u-ada)?');
    expect(members).not.toHaveBeenCalled();
  });

  it('names a thing no lookup knows, with its id in the row below', async () => {
    await ask(ROW, 'team.all', { entry: ARCHIVE });
    expect(textOf()).toBe('This will be done for Ada of the list');
    expect(rows()).toEqual([['Thing', 'Ada of the list (u-ada)']]);
    expect(members).not.toHaveBeenCalled();
  });

  it.each([
    ['without the view', ROW, undefined],
    ['with a view that is not for this person', ROW, 'team.closed'],
    ['with a view nobody knows', ROW, 'team.nothing'],
    ['with a row of another id', viewRow('u-eve', { name: 'Eve of the list' }), 'team.all'],
    ['with a hidden title', viewRow('u-ada', {}), 'team.all'],
    ['with an empty title', viewRow('u-ada', { name: ' ' }), 'team.all'],
  ])('%s the person is read', async (_, row, view) => {
    await ask(row, view);
    expect(title()).toBe('Remove Ada (ada@example.com)?');
  });
});

describe('when it is asked', () => {
  const QUIET = { confirm: undefined, quiet: true } as const;
  const PLAIN = { confirm: undefined } as const;
  it.each([
    ['ours', 'confirm', REMOVE, true, true],
    ['ours', 'neither', { ...REMOVE, ...PLAIN }, true, false],
    ['ours', 'quiet', { ...REMOVE, ...QUIET }, true, false],
    ['not ours', 'confirm', REMOVE, false, true],
    ['not ours', 'neither', { ...REMOVE, ...PLAIN }, false, true],
    ['not ours', 'quiet', { ...REMOVE, ...QUIET }, false, false],
  ] as const)('on a page that is %s, with %s', async (_, __, entry, ours, isAsked) => {
    const sent = await draw(entry, { userId: 'u-ada' }, { ours });
    for (const start of ['the button', 'a block']) {
      if (start === 'the button') await click(button('Open'));
      else await act(async () => void runs(entry, { userId: 'u-ada' }));
      if (isAsked) {
        await stands();
        expect(sent(), start).toHaveLength(start === 'the button' ? 0 : 1);
        await click(inWin('Remove member'));
        await closed();
      }
      await until(() => expect(sent(), start).toHaveLength(start === 'the button' ? 1 : 2));
      await settle();
      expect(win()).toBeNull();
    }
  });

  it('without `confirm`: the label, and the arg with its value where nothing names it', async () => {
    await draw(ARCHIVE, { id: 't-1' });
    await press();
    expect(title()).toBe('Archive');
    expect(textOf()).toBe('This will be done for Thing: t-1');
    expect(inWin('Archive').dataset.variant).toBe('default');
  });

  it('an operation somebody may not run never comes to a question', async () => {
    const sent = await draw({ ...REMOVE, grant: 'manageMembers' }, {}, { mayList: false });
    const { outcome } = runs(REMOVE, { userId: 'u-ada' });
    await expect(outcome).resolves.toEqual({ status: 'unavailable' });
    expect(win()).toBeNull();
    expect(people).not.toHaveBeenCalled();
    expect(sent()).toEqual([]);
    expect(texts(shown)).toEqual([TEXT.unavailable]);
  });

  it('a second question does not take the place of the one that stands', async () => {
    const sent = await draw(REMOVE, { userId: 'u-ada' });
    await press();
    const { outcome } = runs(REMOVE, { userId: 'u-eve' });
    await expect(outcome).resolves.toEqual({ status: 'cancelled' });
    expect(title()).toBe('Remove Ada (ada@example.com)?');
    await click(inWin('Remove member'));
    await closed();
    expect(sent()).toEqual([['things.remove.procedure', { userId: 'u-ada' }]]);
  });
});

describe('what is sent', () => {
  const ALL = asked('all', {
    labelKey: 'confirmt:archive',
    args: {
      long: { ...NOTE, helpKey: 'confirmt:noteHelp' },
      start: NOTE,
      typed: NOTE,
      role: { field: optional(TEXT_FIELD), labelKey: 'confirmt:roles', names: 'role' },
      none: { field: optional(TEXT_FIELD), labelKey: 'confirmt:note' },
      absent: { field: optional(TEXT_FIELD), labelKey: 'confirmt:secret' },
      empty: { field: optional(TEXT_FIELD), labelKey: 'confirmt:note' },
      flag: { field: { kind: 'boolean' }, labelKey: 'confirmt:state' },
      price: {
        field: { kind: 'money', currencies: null, min: null, max: null },
        labelKey: 'confirmt:used',
      },
      wait: {
        field: { kind: 'duration', unit: 'second', min: 0, max: 99999 },
        labelKey: 'confirmt:used',
      },
      part: {
        field: {
          kind: 'object',
          properties: [
            { name: 'a', labelKey: 'confirmt:thing', helpKey: null, field: TEXT_FIELD },
            { name: 'b', labelKey: 'confirmt:used', helpKey: null, field: list },
          ],
        },
        labelKey: 'confirmt:thing',
      },
    },
  });

  it('has a row for each value, whoever set or typed it', async () => {
    const values = {
      long: LONG,
      start: 'left as it was',
      role: 'r-admin',
      none: null,
      empty: '',
      flag: false,
      price: { amount: 123456, currency: 'EUR' },
      wait: 7200,
      part: { a: 'x', b: ['y', 'z'] },
    };
    const sent = await draw(ALL, values, { ask: ['start', 'typed'] });
    await click(button('Open'));
    const form = () => document.querySelector<HTMLElement>('[data-slot="operation-form"]');
    await until(() => expect(form()?.querySelector('form')).toBeTruthy());
    const field = form()?.querySelector('[data-arg="typed"] input') as HTMLInputElement;
    await act(async () => {
      const proto = HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, 'typed by hand');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(form()?.querySelector('button[type="submit"]'));
    await stands();
    expect(rows()).toEqual([
      ['Note', `${'x'.repeat(200)}…`],
      ['Note', 'left as it was'],
      ['Note', 'typed by hand'],
      ['Roles', 'Administrator'],
      ['Note', 'No note'],
      ['Note', 'Empty'],
      ['State', 'No'],
      ['Used', '€1,234.56'],
      ['Used', '2 Hours'],
      ['Thing', 'Thing: xUsed: yUsed: z'],
    ]);
    expect(entries()).toEqual(['Thing: x', 'Used: y', 'Used: z']);
    expect(win()?.textContent).toContain('It is sent along.');
    await click(inWin('Archive'));
    await closed();
    expect(sent()).toEqual([['things.all.procedure', { ...values, typed: 'typed by hand' }]]);
  });

  it('shows each entry of a value whose parts bear one label', async () => {
    const thing = (field: CatalogueField['field']) =>
      ({
        kind: 'object',
        properties: [{ name: 'a', labelKey: 'confirmt:thing', helpKey: null, field }],
      }) as const;
    const entry = asked('nested', {
      labelKey: 'confirmt:archive',
      args: { it: { field: thing(thing(list)), labelKey: 'confirmt:note' } },
    });
    await draw(entry, { it: { a: { a: ['x', 'x'] } } });
    await press();
    expect(entries()).toEqual(['Thing: Thing: x', 'Thing: Thing: x']);
  });

  it('shows a value that does not fit its field as it is', async () => {
    const args = { flag: 'yes, all', price: { amount: 1, currency: 'EUR', more: 2 }, role: 7 };
    const some = Object.keys(args);
    const entry = {
      ...ALL,
      args: Object.fromEntries(Object.entries(ALL.args).filter(([name]) => some.includes(name))),
    };
    await draw(entry);
    await act(async () => void runs(entry, args));
    await stands();
    expect(rows()).toEqual([
      ['Roles', '7'],
      ['State', 'yes, all'],
      ['Used', '{"amount":1,"currency":"EUR","more":2}'],
    ]);
  });
});

describe('`typed`', () => {
  const TYPED = { typed: true } as const;
  it.each([
    ['the name', confirming(REMOVE, TYPED), { userId: 'u-ada' }, 'Ada', 'ada', 'Remove member'],
    [
      'both spaces of a name',
      confirming(REMOVE, TYPED),
      { userId: 'u-spaces' },
      'Ann  Lee',
      'Ann Lee',
      'Remove member',
    ],
    [
      'the label where there is only an id',
      confirming(REMOVE, TYPED),
      { userId: 'u-nobody' },
      'Remove member',
      'u-nobody',
      'Remove member',
    ],
    [
      'the label where the name cannot be typed',
      confirming(REMOVE, TYPED),
      { userId: 'u-long' },
      'Remove member',
      LONG,
      'Remove member',
    ],
    [
      'the label of an operation without a row',
      confirming(CLOSE, TYPED),
      {},
      'Close the workspace',
      'Close it?',
      'Close the workspace',
    ],
  ])('asks for %s', async (_, entry, args, right, wrong, label) => {
    const sent = await draw(entry, args);
    await press();
    expect(win()?.querySelector('label')?.textContent).toBe(`Type “${right}” to go on`);
    for (const text of ['', wrong, `${right}.`]) {
      await type(text);
      expect(works(label), text).toBe(false);
      expect(waits()).toBe('The button works once the text is typed exactly as it is shown.');
      expect(inWin(label).getAttribute('aria-describedby')).toBe(
        win()?.querySelector('[role="status"]')?.id,
      );
      await click(inWin(label));
      expect(sent()).toEqual([]);
    }
    await type(`  ${right} `);
    expect(works(label)).toBe(true);
    await click(inWin(label));
    await closed();
    expect(sent()).toHaveLength(1);
  });
});

describe('the answer', () => {
  it('the focus starts at Cancel for what is dangerous, else at the button', async () => {
    await draw(REMOVE, { userId: 'u-ada' });
    await press();
    expect(document.activeElement).toBe(inWin('Cancel'));
    await drawn?.app.unmount();
    await draw(CLOSE);
    await press();
    expect(document.activeElement).toBe(inWin('Close the workspace'));
  });

  it.each([
    ['Cancel', () => click(inWin('Cancel'))],
    ['Escape', () => pressEscape()],
    ['the cross', () => click(win()?.querySelector('[data-slot="dialog-close"]'))],
    [
      'a click outside',
      () =>
        act(async () => {
          const outside = document.querySelector('[data-slot="dialog-overlay"]');
          outside?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
          outside?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        }),
    ],
  ])('%s is a no: nothing is called, and the focus is back', async (_, no) => {
    const sent = await draw(REMOVE, { userId: 'u-ada' });
    button('Open')?.focus();
    const { outcome } = runs(REMOVE, { userId: 'u-ada' });
    await stands();
    await no();
    await expect(outcome).resolves.toEqual({ status: 'cancelled' });
    await closed();
    expect(sent()).toEqual([]);
    expect(texts(shown)).toEqual([]);
    await until(() => expect(document.activeElement).toBe(button('Open')));
  });

  it('no press that belongs to the page is a yes: a held key, the second of a double click', async () => {
    const sent = await draw(CLOSE);
    await press();
    const yes = inWin('Close the workspace');
    for (const key of ['Enter', ' ']) {
      for (const repeat of [true, false]) {
        const held = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
        yes.dispatchEvent(held);
        expect(held.defaultPrevented).toBe(repeat);
      }
    }
    const press2 = (detail: number) =>
      act(async () => void yes.dispatchEvent(new MouseEvent('click', { bubbles: true, detail })));
    await press2(2);
    await settle();
    expect(win()).toBeTruthy();
    expect(sent()).toEqual([]);
    await press2(1);
    await closed();
    await settle();
    expect(sent()).toHaveLength(1);
  });

  it('a key pressed twice in the page is no yes, counted from when all of it can be read', async () => {
    const answer = deferred<{ people: { id: string; name: string }[] }>();
    people.mockImplementation(() => answer.promise);
    const sent = await draw(SET_ROLES, { userId: 'u-ada', roleIds: ['r-admin'] });
    await press();
    expect(document.activeElement).toBe(inWin('Change roles'));
    ahead += 1000;
    await act(async () => answer.resolve({ people: [{ id: 'u-ada', name: 'Ada' }] }));
    await settle();
    expect(works('Change roles')).toBe(true);
    // What the browser makes of Enter on a button: a click without a count.
    await clickOn(inWin('Change roles'));
    await settle();
    expect(win()).toBeTruthy();
    expect(sent()).toEqual([]);
    ahead += 1000;
    await clickOn(inWin('Change roles'));
    await closed();
    await settle();
    expect(sent()).toHaveLength(1);
  });

  it('a no brings the form back with what was typed, and a yes after it sends that', async () => {
    const entry = { ...REMOVE, args: { userId: USER, note: NOTE } };
    const sent = await draw(entry, { userId: 'u-ada' });
    const form = () => document.querySelector<HTMLElement>('[data-slot="operation-form"]');
    const field = () => form()?.querySelector('input') as HTMLInputElement;
    const submit = () => form()?.querySelector('button[type="submit"]') as HTMLButtonElement;
    const write = (value: string) =>
      act(async () => {
        const proto = HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field(), value);
        field().dispatchEvent(new Event('input', { bubbles: true }));
      });
    button('Open')?.focus();
    await click(button('Open'));
    await until(() => expect(form()?.querySelector('form')).toBeTruthy());
    await write('first');
    await click(submit());
    await stands();
    expect(rows()[1]).toEqual(['Note', 'first']);
    await pressEscape();
    await closed();
    await settle();
    expect(field().value).toBe('first');
    expect(field().disabled).toBe(false);
    expect(form()?.querySelector('[role="alert"]')).toBeNull();
    await until(() => expect(document.activeElement).toBe(submit()));
    expect(sent()).toEqual([]);

    await write('second');
    await click(submit());
    await stands();
    expect(rows()[1]).toEqual(['Note', 'second']);
    await click(inWin('Remove member'));
    await until(() => expect(form()).toBeNull());
    expect(sent()).toEqual([['things.remove.procedure', { userId: 'u-ada', note: 'second' }]]);
    await until(() => expect(document.activeElement).toBe(button('Open')));
  });

  it('at sign-out the question goes, and nothing is called', async () => {
    const sent = await draw(REMOVE, { userId: 'u-ada' });
    await press();
    await act(async () => clearRuntimeCache());
    await closed();
    await settle();
    expect(sent()).toEqual([]);
  });
});

describe('on a phone, in another language', () => {
  it('is the window of the runtime, in the texts of ar-XB, and says its values to a reader', async () => {
    const catalog = JSON.parse(readFileSync('packages/i18n/locales/ar-XB.json', 'utf8'));
    for (const namespace of ['common', 'modules', 'shell', 'records']) {
      i18n.addResourceBundle('ar-XB', namespace, catalog[namespace]);
    }
    await draw(ARCHIVE, { id: 't-1' }, { beside: [node('text', { text: 'beside' })] });
    await act(async () => void (await i18n.changeLanguage('ar-XB')));
    try {
      const window = await press();
      const own = WINDOW_CLASS.split(' ').filter((one) => /^(inset-0|h-dvh|sm:)/.test(one));
      for (const name of own) expect(window.classList.contains(name), name).toBe(true);
      expect(inWin(catalog.common.cancel)).toBeTruthy();
      expect(textOf()).toBe(
        catalog.modules.question.text.replace(
          '{{name}}',
          catalog.modules.question.labelled
            .replace('{{label}}', 'Thing')
            .replace('{{value}}', 't-1'),
        ),
      );
      const described = document.getElementById(window.getAttribute('aria-describedby') ?? '');
      expect(described?.querySelector('[data-slot="operation-values"]')?.textContent).toContain(
        't-1',
      );
    } finally {
      await act(async () => void (await i18n.changeLanguage('en')));
    }
  });
});
