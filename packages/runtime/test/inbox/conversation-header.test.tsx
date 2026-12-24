// The header of the block `inboxConversation`, over the real data layer and the stand-in: whom the
// member talks to, who is responsible, the state of each conversation, and what happens when a
// change is refused, comes too late or gets no answer.
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, tick } from '../data/helpers.tsx';
import {
  type Access,
  fieldIdOf,
  i18n,
  type MountedBlock,
  mountBlock,
  typeIdOf,
} from '../mount-block.tsx';
import { REPEATS_MS } from './open-lead.tsx';
import { CONVERSATION_TYPE, createStandIn, LEAD_TYPE, type StandIn } from './stand-in.ts';

const NOW = Date.parse('2026-12-23T12:00:00.000Z');
const MINUTE = 60_000;
const GET = 'records.get';
const UPDATE = 'records.update';
const STATE = 'inbox.conversations.setStatus';
const ASSIGN = 'inbox.conversations.assign';
const NO_RIGHT =
  'You can see this but not change it. The person it belongs to, a manager or an administrator can.';
const CONFLICT = 'Somebody else changed this. You see the new value now.';

// The signed-in member and a colleague, with ids as a condition and the person picker take them.
const ME = '0190a2c4-0000-7000-8000-000000000a1e';
const BEA = '0190a2c4-0000-7000-8000-00000000be0a';
/** An id the people lookup does not know: who left the workspace. */
const GONE = '0190a2c4-0000-7000-8000-00000000901e';
const PEOPLE = [
  { id: ME, name: 'Alex' },
  { id: BEA, name: 'Bea' },
];

const lead = (key: string) => fieldIdOf('lead', key);
const conversation = (key: string) => fieldIdOf('inbox_conversation', key);

let mounted: MountedBlock | undefined;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  await act(async () => void (await i18n.changeLanguage('en')));
  vi.restoreAllMocks();
  vi.useRealTimers();
});

interface Options {
  access?: Access;
  /** Without a people lookup. */
  noPeople?: boolean;
  /** The lead comes from the page's variable `lead`, so that the page can open another. */
  byVariable?: boolean;
}

async function show(s: StandIn, leadId: string, options: Options = {}) {
  const list = async (input: { ids?: string[]; query?: string }) => ({
    people: PEOPLE.filter((p) =>
      input.ids
        ? input.ids.includes(p.id)
        : p.name.toLowerCase().startsWith((input.query ?? '').toLowerCase()),
    ),
  });
  const me = async () => {
    const answer = await s.api.me.get();
    return { ...answer, user: { ...answer.user, id: ME } };
  };
  mounted = await mountBlock({
    type: 'inboxConversation',
    settings: { leadId: options.byVariable ? { var: 'vars.lead' } : { value: leadId } },
    vars: { lead: leadId },
    api: {
      ...s.api,
      me: { get: me },
      people: options.noPeople ? undefined : { list },
    } as typeof s.api,
    features: s.features,
    ...(options.access ? { access: options.access } : {}),
  });
  await flush();
  return mounted;
}

type Kind = Parameters<StandIn['addConversation']>[1];
/** A lead with a conversation per kind; the customer wrote in each. */
function withLead(...kinds: Kind[]) {
  const s = createStandIn();
  const leadId = s.addLead('Ada Lovelace');
  const ids = kinds.map((kind, k) => {
    const id = s.addConversation(leadId, kind);
    s.addMessage(id, { at: NOW - (kinds.length - k) * MINUTE });
    return id;
  });
  return { s, leadId, ids, first: ids[0] as string };
}

/** The values of the lead or of a conversation as the server has them before the page opens. */
function setValues(
  holder: { row: { values: Record<string, unknown> } } | undefined,
  values: Record<string, unknown>,
): void {
  const row = holder?.row as { values: Record<string, unknown> };
  row.values = { ...row.values, ...values };
}
function setOwner(holder: { row: { ownerId: string | null } } | undefined, owner: string): void {
  const found = holder as { row: { ownerId: string | null } };
  found.row = { ...found.row, ownerId: owner };
}

const host = () => (mounted as MountedBlock).host;
const header = () => host().querySelector('[data-slot="inbox-header"]') as HTMLElement;
const wordsOf = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const heading = () => header().querySelector('h2');
const row = (id: string) =>
  header().querySelector(`li[data-conversation-id="${id}"]`) as HTMLElement;
const statesOf = (within: Element = header()) =>
  [...within.querySelectorAll('[data-state-badge]')].map(wordsOf);
/** The controls of the state. */
const stateControls = (within: Element = header()) => [
  ...within.querySelectorAll<HTMLButtonElement>('button[aria-label="Status"]'),
];
const stateControl = (within: Element = header()) => stateControls(within)[0] as HTMLButtonElement;
/** The person rows (the lead's assignee, a conversation's), as words. */
const people = (within: Element = header()) =>
  [...within.querySelectorAll('[data-slot="inbox-person"]')].map(wordsOf);
/** The button of an assignee, by whose it is. */
const personButton = (label: string, within: Element = header()) =>
  [...within.querySelectorAll<HTMLButtonElement>('[data-slot="inbox-person"] button')].find((b) =>
    wordsOf(b.parentElement).startsWith(label),
  ) as HTMLButtonElement;
const button = (name: string, within: Element = header()) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === name);
/** One of the choices an open assignee button offers. */
const choice = (name: string) =>
  button(name, header().querySelector('[data-slot="inbox-person-choices"]') as Element);
const notes = (within: Element = header()) =>
  [...within.querySelectorAll('p[tabindex="0"]')].filter((p) => wordsOf(p) === NO_RIGHT);
const alerts = () => [...header().querySelectorAll('[role="alert"]')].map(wordsOf);
const inputOf = (procedure: string, s: StandIn) =>
  s.calls.filter((c) => c.procedure === procedure).map((c) => c.input);

const press = async (b: HTMLElement | undefined, ms = 1) => {
  if (!b) throw new Error('there is no such button');
  await act(async () => b.click());
  await tick(ms);
  await flush();
};
const key = async (el: Element | null | undefined, name: string) => {
  await act(async () => {
    (el as HTMLElement).focus();
    el?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  });
  await flush();
};
/** Chooses a state with the keyboard, as `Select` takes it. */
async function chooseState(name: string, control = stateControl(), ms = 1) {
  await key(control, 'ArrowDown');
  const option = [...document.querySelectorAll('[role="option"]')].find((o) => wordsOf(o) === name);
  if (!option) throw new Error(`"${name}" is not offered`);
  await key(option, 'Enter');
  await tick(ms);
  await flush();
}
/** Types into the person picker and takes the found person with the keyboard. */
async function findPerson(name: string) {
  const input = header().querySelector('input[role="combobox"]') as HTMLInputElement;
  await act(async () => {
    input.focus();
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    set?.call(input, name.slice(0, 2));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await tick(1);
  await flush();
  await key(input, 'Enter');
  await tick(1);
  await flush();
}

describe('the lead', () => {
  it('is named as a heading of the second level, with its e-mail and phone', async () => {
    const { s, leadId } = withLead('email');
    setValues(s.lead(leadId), {
      [lead('email')]: 'ada@example.test',
      [lead('phone')]: '+31 6 1234 5678',
    });
    await show(s, leadId);
    expect(wordsOf(heading())).toBe('Ada Lovelace');
    expect(wordsOf(header().querySelector('[data-slot="avatar"]'))).toBe('AL');
    expect(header().querySelector('[data-slot="avatar"]')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    expect(wordsOf(header())).toContain('Email ada@example.test');
    expect(wordsOf(header())).toContain('Phone +31 6 1234 5678');
    // The header stands above the messages.
    const log = host().querySelector('[role="log"]') as Element;
    expect(header().compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows no line for an e-mail and a phone it does not have', async () => {
    const { s, leadId } = withLead('email');
    await show(s, leadId);
    expect(wordsOf(header())).not.toMatch(/Email|Phone/);
  });

  it('leaves out a phone the member may not see, and a name', async () => {
    const { s, leadId } = withLead('email');
    setValues(s.lead(leadId), {
      [lead('email')]: 'ada@example.test',
      [lead('phone')]: '+31 6 1234 5678',
    });
    await show(s, leadId, { access: { lead: { hide: ['phone', 'name'] } } });
    expect(heading()).toBe(null);
    expect(header().querySelector('[data-slot="avatar"]')).toBe(null);
    expect(wordsOf(header())).toContain('ada@example.test');
    expect(wordsOf(header())).not.toContain('1234');
  });

  it('is read once, not with every look for messages', async () => {
    const { s, leadId } = withLead('email');
    await show(s, leadId);
    await tick(30_100);
    await tick(30_100);
    await tick(30_100);
    expect(s.count('inbox.leads.timeline')).toBeGreaterThan(1);
    expect(s.count(GET)).toBe(1);
  });

  it('shows a skeleton without a second announcement while it is read', async () => {
    const { s, leadId } = withLead('email');
    const answer = s.holdNext(GET);
    await show(s, leadId);
    expect(header().getAttribute('aria-hidden')).toBe('true');
    expect(header().querySelectorAll('[data-slot="skeleton"]')).toHaveLength(4);
    expect(header().querySelector('[role="status"]')).toBe(null);
    await act(async () => answer());
    await flush();
    expect(wordsOf(heading())).toBe('Ada Lovelace');
  });

  it('offers to read again after a failed read, and keeps the messages', async () => {
    const { s, leadId } = withLead('email');
    s.refuseNext(GET, 'FORBIDDEN');
    await show(s, leadId);
    expect(header()).toBe(null);
    expect(wordsOf(host())).toContain('This could not be loaded. Try again.');
    expect(host().querySelectorAll('li[data-message-id]')).toHaveLength(1);
    await press(button('Try again', host()));
    expect(wordsOf(heading())).toBe('Ada Lovelace');
  });
});

describe('"Lead assigned to"', () => {
  it('is the lead’s, and is written with the version of the lead', async () => {
    const { s, leadId } = withLead('email');
    await show(s, leadId);
    expect(people()).toEqual(['Lead assigned to Nobody']);
    const choose = personButton('Lead assigned to');
    expect(choose.getAttribute('aria-expanded')).toBe('false');
    // Its name says whose it is, and who.
    const named = (choose.getAttribute('aria-labelledby') ?? '')
      .split(' ')
      .map((id) => wordsOf(document.getElementById(id)));
    expect(named).toEqual(['Lead assigned to', 'Nobody']);
    const version = s.lead(leadId)?.row.version as number;

    await press(choose);
    expect(choose.getAttribute('aria-expanded')).toBe('true');
    await press(choice('Me'));
    expect(inputOf(UPDATE, s)).toStrictEqual([
      {
        typeId: LEAD_TYPE,
        id: leadId,
        expectedVersion: version,
        values: { [lead('assignee')]: ME },
        commandId: expect.any(String),
      },
    ]);
    expect(choose.textContent).toBe('Alex');
    expect(choose.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(choose);

    await press(choose);
    await findPerson('Bea');
    expect(inputOf(UPDATE, s)[1]).toMatchObject({
      expectedVersion: version + 1,
      values: { [lead('assignee')]: BEA },
    });
    expect(choose.textContent).toBe('Bea');

    await press(choose);
    await press(choice('Nobody'));
    expect(inputOf(UPDATE, s)[2]).toMatchObject({
      expectedVersion: version + 2,
      values: { [lead('assignee')]: null },
    });
    expect(choose.textContent).toBe('Nobody');
    expect(s.lead(leadId)?.row.values[lead('assignee')]).toBeUndefined();
    expect(s.count(ASSIGN)).toBe(0);
  });

  it('writes nothing when the same is chosen again', async () => {
    const { s, leadId } = withLead('email');
    await show(s, leadId);
    await press(personButton('Lead assigned to'));
    expect(choice('Nobody')?.getAttribute('aria-current')).toBe('true');
    await press(choice('Nobody'));
    expect(s.count(UPDATE)).toBe(0);
  });

  it('shows what a colleague set meanwhile, and overwrites nothing', async () => {
    const { s, leadId } = withLead('email');
    await show(s, leadId);
    s.colleagueChanges(leadId, { [lead('assignee')]: BEA });
    await press(personButton('Lead assigned to'));
    await press(choice('Me'));
    expect(alerts()).toEqual([CONFLICT]);
    expect(personButton('Lead assigned to').textContent).toBe('Bea');
    expect(s.lead(leadId)?.row.values[lead('assignee')]).toBe(BEA);
    expect(s.count(UPDATE)).toBe(1);
    // The next choice starts from the new version, and the sentence goes.
    await press(personButton('Lead assigned to'));
    await press(choice('Me'));
    expect(alerts()).toEqual([]);
    expect(s.lead(leadId)?.row.values[lead('assignee')]).toBe(ME);
  });

  it('puts the old value back after a refusal and stays read-only', async () => {
    const { s, leadId } = withLead('email');
    await show(s, leadId);
    s.refuseNext(UPDATE, 'FORBIDDEN');
    await press(personButton('Lead assigned to'));
    await press(choice('Me'));
    expect(people()).toEqual(['Lead assigned to Nobody']);
    expect(personButton('Lead assigned to')).toBeUndefined();
    expect(notes()).toHaveLength(1);
    // Read out, and the keyboard is not left at the top of the page.
    expect(notes()[0]?.closest('[role="alert"]')).not.toBe(null);
    expect(document.activeElement).toBe(notes()[0]);
    // The conversation has its own right.
    expect(stateControls()).toHaveLength(1);
  });

  it('is absent when the member may not see it', async () => {
    const { s, leadId } = withLead('email');
    await show(s, leadId, { access: { lead: { hide: ['assignee'] } } });
    expect(people()).toEqual([]);
    expect(notes()).toHaveLength(0);
  });

  it('is read-only for a field the member may not change', async () => {
    const { s, leadId } = withLead('email');
    await show(s, leadId, { access: { lead: { readonly: ['assignee'] } } });
    expect(people()).toEqual(['Lead assigned to Nobody']);
    expect(personButton('Lead assigned to')).toBeUndefined();
    expect(notes()).toHaveLength(1);
  });

  it('names nobody for a person who left, and can still be given to another', async () => {
    const { s, leadId } = withLead('email');
    setValues(s.lead(leadId), { [lead('assignee')]: GONE });
    await show(s, leadId);
    expect(people()).toEqual(['Lead assigned to A member']);
    await press(personButton('Lead assigned to'));
    await press(choice('Me'));
    expect(people()).toEqual(['Lead assigned to Alex']);
    expect(s.lead(leadId)?.row.values[lead('assignee')]).toBe(ME);
  });

  it('does not offer "Nobody" where the workspace wants somebody', async () => {
    const { s, leadId } = withLead('email');
    setValues(s.lead(leadId), { [lead('assignee')]: BEA });
    await show(s, leadId);
    const type = mounted?.recordTypes.find((t) => t.id === LEAD_TYPE);
    const field = type?.fields.find((f) => f.id === lead('assignee')) as { required?: boolean };
    field.required = true;
    await press(personButton('Lead assigned to'));
    expect(choice('Me')).not.toBeUndefined();
    expect(choice('Nobody')).toBeUndefined();
  });

  it('tells nothing of one lead at another, whose assignee an answer does not touch', async () => {
    const { s, leadId } = withLead('email');
    const other = s.addLead('Grace Hopper');
    s.addMessage(s.addConversation(other, 'email'), { at: NOW });
    await show(s, leadId, { byVariable: true });
    const answer = s.holdNext(UPDATE);
    s.colleagueChanges(leadId, { [lead('assignee')]: BEA });
    await press(personButton('Lead assigned to'));
    await press(choice('Me'));
    expect(people()).toEqual(['Lead assigned to Alex']);
    await mounted?.setVars({ lead: other });
    await flush();
    expect(wordsOf(heading())).toBe('Grace Hopper');
    expect(people()).toEqual(['Lead assigned to Nobody']);
    await act(async () => answer());
    await flush();
    expect(people()).toEqual(['Lead assigned to Nobody']);
    expect(alerts()).toEqual([]);
    // The one call was for the lead that was shown, and its value there is the server's.
    expect(inputOf(UPDATE, s)).toMatchObject([{ id: leadId }]);
    await mounted?.setVars({ lead: leadId });
    await flush();
    expect(people()).toEqual(['Lead assigned to Bea']);
  });

  it('is a name without a picker where people cannot be looked up', async () => {
    const { s, leadId, first } = withLead('email');
    setValues(s.lead(leadId), { [lead('assignee')]: BEA });
    setValues(s.conversation(first), { [conversation('assignee')]: BEA });
    await show(s, leadId, { noPeople: true });
    expect(people()).toEqual(['Lead assigned to A member', 'Conversation assigned to A member']);
    expect(header().querySelector('[data-slot="inbox-person"] button')).toBe(null);
    // Not a missing right: nothing says so.
    expect(notes()).toHaveLength(0);
  });
});

describe('the state of one conversation', () => {
  it('stands in the header line and is written with its version', async () => {
    const { s, leadId, first } = withLead('email');
    await show(s, leadId);
    expect(header().querySelector('ul')).toBe(null);
    expect(statesOf()).toEqual(['Open']);
    // Beside the name.
    expect(heading()?.parentElement?.contains(stateControl())).toBe(true);
    const version = s.conversation(first)?.row.version as number;

    await chooseState('Waiting');
    await chooseState('Closed');
    await chooseState('Open');
    expect(inputOf(STATE, s)).toEqual([
      { id: first, expectedVersion: version, status: 'pending' },
      { id: first, expectedVersion: version + 1, status: 'closed' },
      { id: first, expectedVersion: version + 2, status: 'open' },
    ]);
    expect(statesOf()).toEqual(['Open']);
  });

  it('looks as the state says', async () => {
    const { s, leadId } = withLead('email');
    await show(s, leadId);
    const badge = () => header().querySelector('[data-state-badge]') as HTMLElement;
    expect(badge().dataset.variant).toBe('secondary');
    await chooseState('Waiting');
    expect(badge().dataset.variant).toBe('outline');
    await chooseState('Closed');
    expect(badge().className).toContain('bg-muted');
  });

  it('has no assignee of its own until it has one', async () => {
    const { s, leadId } = withLead('email');
    await show(s, leadId);
    expect(people()).toEqual(['Lead assigned to Nobody']);
  });

  it('names its own assignee as the conversation’s and writes it with its version', async () => {
    const { s, leadId, first } = withLead('email');
    setValues(s.conversation(first), { [conversation('assignee')]: BEA });
    await show(s, leadId);
    expect(people()).toEqual(['Lead assigned to Nobody', 'Conversation assigned to Bea']);
    const version = s.conversation(first)?.row.version as number;

    await press(personButton('Conversation assigned to'));
    await press(choice('Me'));
    await press(personButton('Conversation assigned to'));
    await findPerson('Bea');
    await press(personButton('Conversation assigned to'));
    await press(choice('Nobody'));
    expect(inputOf(ASSIGN, s)).toEqual([
      { id: first, expectedVersion: version, userId: ME },
      { id: first, expectedVersion: version + 1, userId: BEA },
      { id: first, expectedVersion: version + 2, userId: null },
    ]);
    // It has none any more; the keyboard goes to the state beside it.
    expect(people()).toEqual(['Lead assigned to Nobody']);
    expect(document.activeElement).toBe(stateControl());
    expect(s.count(UPDATE)).toBe(0);
  });

  it('shows the new value of a conflict and overwrites nothing', async () => {
    const { s, leadId, first } = withLead('email');
    await show(s, leadId);
    s.colleagueChanges(first, { [conversation('status')]: 'closed' });
    await chooseState('Waiting');
    expect(alerts()).toEqual([CONFLICT]);
    expect(statesOf()).toEqual(['Closed']);
    expect(s.conversation(first)?.row.values[conversation('status')]).toBe('closed');
    expect(s.count(STATE)).toBe(1);
  });

  it('shows the choice while it is under way and takes no second one', async () => {
    const { s, leadId, first } = withLead('email');
    setValues(s.conversation(first), { [conversation('assignee')]: BEA });
    await show(s, leadId);
    const answer = s.holdNext(STATE);
    await chooseState('Closed');
    expect(statesOf()).toEqual(['Closed']);
    // A second write would name the old version and blame a colleague.
    expect(stateControl().getAttribute('aria-disabled')).toBe('true');
    const person = personButton('Conversation assigned to');
    expect(person.getAttribute('aria-disabled')).toBe('true');
    await press(person);
    expect(header().querySelector('[data-slot="inbox-person-choices"]')).toBe(null);
    await chooseState('Waiting');
    expect(s.count(STATE)).toBe(1);
    expect(s.count(ASSIGN)).toBe(0);
    await act(async () => answer());
    await flush();
    expect(stateControl().getAttribute('aria-disabled')).toBe('false');
    expect(statesOf()).toEqual(['Closed']);
    expect(alerts()).toEqual([]);
  });

  it('says that nobody knows when no answer came, and shows what is there', async () => {
    const { s, leadId } = withLead('email');
    await show(s, leadId);
    s.loseNext(STATE);
    await chooseState('Waiting', stateControl(), REPEATS_MS);
    expect(alerts().join()).toContain('not known whether this was done');
    expect(statesOf()).toEqual(['Waiting']);
    expect(s.count(STATE)).toBe(1);
  });

  it('puts the old value back after a refusal and is read-only from then on', async () => {
    const { s, leadId, first } = withLead('email');
    setValues(s.conversation(first), { [conversation('assignee')]: BEA });
    await show(s, leadId);
    s.refuseNext(STATE, 'FORBIDDEN');
    await chooseState('Closed');
    expect(statesOf()).toEqual(['Open']);
    expect(stateControls()).toHaveLength(0);
    expect(personButton('Conversation assigned to')).toBeUndefined();
    expect(people()).toContain('Conversation assigned to Bea');
    expect(notes()).toHaveLength(1);
    expect(document.activeElement).toBe(notes()[0]);
    // The lead's assignee has its own right.
    expect(personButton('Lead assigned to')).not.toBeUndefined();

    // Refused as well, it goes too: the same sentence takes the keyboard again.
    s.refuseNext(UPDATE, 'FORBIDDEN');
    await press(personButton('Lead assigned to'));
    await press(choice('Me'));
    expect(personButton('Lead assigned to')).toBeUndefined();
    expect(notes()).toHaveLength(1);
    expect(document.activeElement).toBe(notes()[0]);
  });
});

describe('several conversations', () => {
  it('lists three, each with its channel, the address or subject, and state', async () => {
    const { s, leadId, ids } = withLead('email', 'whatsapp', 'widget');
    const [mail, chat, site] = ids as [string, string, string];
    setValues(s.conversation(mail), { [conversation('customer_email')]: 'ada@example.test' });
    setValues(s.conversation(chat), {
      [conversation('customer_phone')]: '+31612345678',
      [conversation('status')]: 'pending',
      [conversation('assignee')]: BEA,
    });
    await show(s, leadId);
    expect(header().querySelectorAll('li')).toHaveLength(3);
    expect(wordsOf(row(mail))).toContain('Emailada@example.test');
    expect(wordsOf(row(chat))).toContain('WhatsApp+31612345678');
    expect(wordsOf(row(site))).toContain('Website chatConversation on widget');
    expect(statesOf(row(chat))).toEqual(['Waiting']);
    expect(people(row(chat))).toEqual(['Conversation assigned to Bea']);
    expect(people(row(mail))).toEqual([]);
    // Nothing of them stands beside the name.
    expect(heading()?.parentElement?.querySelector('button')).toBe(null);
    // Each control says which conversation it is about.
    const about = document.getElementById(
      stateControl(row(chat)).getAttribute('aria-describedby') ?? '',
    );
    expect(wordsOf(about)).toBe('WhatsApp+31612345678');
  });

  it('keeps the others changeable when one is refused, and shows a conflict on its own', async () => {
    const { s, leadId, ids } = withLead('email', 'whatsapp', 'widget');
    const [mail, chat, site] = ids as [string, string, string];
    await show(s, leadId);
    s.refuseNext(STATE, 'FORBIDDEN');
    await chooseState('Closed', stateControl(row(chat)));
    expect(statesOf(row(chat))).toEqual(['Open']);
    expect(stateControls(row(chat))).toHaveLength(0);
    expect(notes(row(chat))).toHaveLength(1);
    expect(notes()).toHaveLength(1);

    await chooseState('Closed', stateControl(row(mail)));
    expect(statesOf(row(mail))).toEqual(['Closed']);
    expect(s.conversation(mail)?.row.values[conversation('status')]).toBe('closed');

    s.colleagueChanges(site, { [conversation('status')]: 'pending' });
    await chooseState('Closed', stateControl(row(site)));
    expect(statesOf(row(site))).toEqual(['Waiting']);
    expect(wordsOf(row(site))).toContain(CONFLICT);
    expect(wordsOf(row(mail))).not.toContain(CONFLICT);
  });
});

describe('a right that is missing', () => {
  const none: Access = {
    lead: { update: { allow: false } },
    inbox_conversation: { update: { allow: false } },
  };

  it('is said from the start and never tried', async () => {
    const { s, leadId, first } = withLead('email');
    setValues(s.conversation(first), { [conversation('assignee')]: BEA });
    await show(s, leadId, { access: none });
    expect(header().querySelector('button')).toBe(null);
    expect(statesOf()).toEqual(['Open']);
    expect(people()).toEqual(['Lead assigned to Nobody', 'Conversation assigned to Bea']);
    // One sentence, which a keyboard reaches.
    expect(notes()).toHaveLength(1);
    expect(notes()[0]?.closest('[role="alert"]')).toBe(null);
    expect(s.count(STATE) + s.count(ASSIGN) + s.count(UPDATE)).toBe(0);
  });

  it('leaves a reader no working control in the header, nor anywhere in the block', async () => {
    const { s, leadId, ids } = withLead('email', 'whatsapp');
    const [mail, chat] = ids as [string, string];
    setValues(s.conversation(chat), { [conversation('assignee')]: BEA });
    const access = { ...none, inbox_message: { create: { allow: false } } };
    await show(s, leadId, { access });
    const controls = 'button, input, textarea, select, a[href], [role="combobox"], [role="button"]';
    expect(header().querySelector(controls)).toBe(null);
    expect(host().querySelector(controls)).toBe(null);
    // What there is to know is there, and the reason once.
    expect([mail, chat].map((id) => statesOf(row(id)))).toEqual([['Open'], ['Open']]);
    expect(people()).toEqual(['Lead assigned to Nobody', 'Conversation assigned to Bea']);
    for (const place of [row(mail), row(chat)]) expect(notes(place)).toHaveLength(0);
    expect(notes()).toHaveLength(1);
    // A press on what is shown does nothing.
    const shown = header().querySelectorAll<HTMLElement>('[data-state-badge], bdi, p');
    for (const el of shown) await act(async () => el.click());
    await flush();
    expect(s.count(STATE) + s.count(ASSIGN) + s.count(UPDATE)).toBe(0);
  });

  it('covers a field of a conversation that may not be changed, and hides a hidden one', async () => {
    const { s, leadId, first } = withLead('email');
    setValues(s.conversation(first), { [conversation('assignee')]: BEA });
    await show(s, leadId, {
      access: { inbox_conversation: { readonly: ['status'], hide: ['assignee'] } },
    });
    expect(stateControls()).toHaveLength(0);
    expect(statesOf()).toEqual(['Open']);
    expect(people()).toEqual(['Lead assigned to Nobody']);
    expect(notes()).toHaveLength(1);
    await mounted?.unmount();

    await show(s, leadId, { access: { inbox_conversation: { readonly: ['assignee'] } } });
    expect(stateControls()).toHaveLength(1);
    expect(personButton('Conversation assigned to')).toBeUndefined();
    expect(people()).toContain('Conversation assigned to Bea');
    expect(notes()).toHaveLength(1);
  });

  const mine = { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } };
  const owner = { allow: true, when: { v: 1, root: mine } } as never;
  const ownRows: Access = { lead: { update: owner }, inbox_conversation: { update: owner } };

  it('follows "the owner is me" for each row', async () => {
    const { s, leadId, ids } = withLead('email', 'whatsapp');
    const [mail, chat] = ids as [string, string];
    setOwner(s.conversation(chat), ME);
    await show(s, leadId, { access: ownRows });
    expect(stateControls(row(mail))).toHaveLength(0);
    expect(notes(row(mail))).toHaveLength(1);
    expect(notes(row(chat))).toHaveLength(0);
    // The lead is nobody's: its assignee is read-only too.
    expect(personButton('Lead assigned to')).toBeUndefined();
    await chooseState('Closed', stateControl(row(chat)));
    expect(s.conversation(chat)?.row.values[conversation('status')]).toBe('closed');
  });

  it('lets the owner of the lead assign it', async () => {
    const { s, leadId } = withLead('email');
    setOwner(s.lead(leadId), ME);
    await show(s, leadId, { access: ownRows });
    await press(personButton('Lead assigned to'));
    await press(choice('Me'));
    expect(s.lead(leadId)?.row.values[lead('assignee')]).toBe(ME);
  });

  it('gives the role Sales no control that would fail on a conversation without an owner', async () => {
    // The rules of the role as the template has them.
    const roles = JSON.parse(readFileSync('templates/crm/objects/roles.json', 'utf8')) as {
      objects: { key: string; body: { rules: Record<string, never> } }[];
    };
    const sales = roles.objects.find((o) => o.key === 'sales')?.body.rules as Record<string, never>;
    const access = {
      lead: sales[typeIdOf('lead')],
      inbox_conversation: sales[CONVERSATION_TYPE],
      inbox_message: sales[typeIdOf('inbox_message')],
    } as unknown as Access;
    const { s, leadId, first } = withLead('email');
    setValues(s.conversation(first), { [conversation('assignee')]: BEA });
    await show(s, leadId, { access });
    // Nothing to assign with, nothing to close with.
    expect(header().querySelector('button, input, [role="combobox"]')).toBe(null);
    expect(statesOf()).toEqual(['Open']);
    expect(notes()).toHaveLength(1);
    expect(wordsOf(notes()[0])).toBe(NO_RIGHT);
    expect(s.count(STATE) + s.count(ASSIGN) + s.count(UPDATE)).toBe(0);
    // Answering stays.
    expect(host().querySelector('textarea')).not.toBe(null);
  });
});

describe('the keyboard', () => {
  it('reaches every control of the header and works each', async () => {
    const { s, leadId, first } = withLead('email');
    setValues(s.conversation(first), { [conversation('assignee')]: BEA });
    await show(s, leadId);
    const controls = () => [
      ...header().querySelectorAll<HTMLElement>('button, input, [tabindex="0"]'),
    ];
    // In the order they are read; native buttons, none taken out of the tab order.
    const ai = ['Take over', 'Take over until I give it back'];
    expect(controls().map(wordsOf)).toEqual(['Open', ...ai, 'Nobody', 'Bea']);
    for (const control of controls()) {
      expect(control.tagName).toBe('BUTTON');
      expect(control.tabIndex).toBe(0);
    }

    const choose = personButton('Lead assigned to');
    await press(choose);
    const choices = ['Me', 'Nobody', ''];
    expect(controls().map(wordsOf)).toEqual(['Open', ...ai, 'Nobody', ...choices, 'Bea']);
    const search = () => header().querySelector('input') as HTMLInputElement;
    expect(wordsOf(search().labels?.[0])).toBe('Find a person');
    // While people are listed, Escape closes their list; then the choices, back at the button.
    await act(async () => {
      search().focus();
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      set?.call(search(), 'Be');
      search().dispatchEvent(new Event('input', { bubbles: true }));
    });
    await tick(1);
    await flush();
    expect(header().querySelectorAll('[role="option"]')).toHaveLength(1);
    await key(search(), 'Escape');
    expect(header().querySelector('[role="option"]')).toBe(null);
    expect(search()).not.toBe(null);
    await key(search(), 'Escape');
    expect(search()).toBe(null);
    expect(document.activeElement).toBe(choose);

    // Going on past the choices closes them.
    await press(choose);
    await act(async () => search().focus());
    await act(async () => personButton('Conversation assigned to').focus());
    expect(search()).toBe(null);

    await chooseState('Closed');
    expect(document.activeElement).toBe(stateControl());
    expect(s.count(STATE)).toBe(1);
  });
});

describe('for the eye and the finger (looked at in a browser; here by what makes it so)', () => {
  it('gives names, addresses and numbers a direction of their own', async () => {
    const { s, leadId, ids } = withLead('email', 'whatsapp');
    const [mail, chat] = ids as [string, string];
    setValues(s.lead(leadId), { [lead('phone')]: '+31 6 1', [lead('assignee')]: BEA });
    setValues(s.conversation(chat), {
      [conversation('customer_phone')]: '+31 6 1',
      [conversation('assignee')]: BEA,
    });
    const own = (within: Element = header()) => [...within.querySelectorAll('bdi')].map(wordsOf);
    await show(s, leadId);
    expect(own(heading() as Element)).toEqual(['Ada Lovelace']);
    expect(own(row(chat))).toEqual(['+31 6 1', 'Bea']);
    expect(own(row(mail))).toEqual(['Conversation on email']);
    expect(own(personButton('Lead assigned to'))).toEqual(['Bea']);
    expect(own()).toContain('+31 6 1');
    await mounted?.unmount();

    await show(s, leadId, { access: { lead: { update: { allow: false } } } });
    expect(own(header().querySelector('[data-slot="inbox-person"]') as Element)).toEqual(['Bea']);
  });

  it('is large enough for a finger on a phone, the choices too', async () => {
    const { s, leadId } = withLead('email');
    await show(s, leadId);
    await press(personButton('Lead assigned to'));
    const panel = header().querySelector('[data-slot="inbox-person-choices"]') as HTMLElement;
    expect(panel.className).toContain('max-md:[&_input]:h-11');
    expect(panel.className).toContain('max-md:[&_[role=option]]:py-3');
    await key(stateControl(), 'ArrowDown');
    const options = [...document.querySelectorAll('[role="option"]')];
    expect(options.map(wordsOf)).toEqual(['Open', 'Waiting', 'Closed']);
    for (const option of options) expect(option.className).toContain('max-md:min-h-11');
  });
});

it('stands the same in a language of the other direction', async () => {
  const { s, leadId } = withLead('email', 'whatsapp');
  await act(async () => void (await i18n.changeLanguage('ar-XB')));
  await show(s, leadId);
  expect(header().querySelectorAll('li')).toHaveLength(2);
  expect(statesOf().every((text) => text.startsWith('⟦'))).toBe(true);
  expect(people()[0]?.startsWith('⟦')).toBe(true);
});
