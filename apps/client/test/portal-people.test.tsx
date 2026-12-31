// Inviting and changing the people of the customer portal (`/settings/portal`, TUI23S13) against a
// fake API: the drawer with each refusal of the server, the menu of a row with each action, its
// question, answer and refusal, and what a save sends. The records are those of a fake block
// runtime, as the shell's runtime gives them to the reference search. The catalog is the real
// English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type BlockRuntime, BlockRuntimeContext } from '@erp/blocks';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Input = Record<string, unknown> | undefined;
const fake = vi.hoisted(() => ({
  me: null as unknown,
  config: null as unknown,
  people: [] as Record<string, unknown>[],
  /** What the next call of a procedure fails with, by name; taken once. */
  refusals: {} as Record<string, unknown>,
  calls: [] as { name: string; input: unknown }[],
  /** A call that waits for it before it answers, by name. */
  held: {} as Record<string, Promise<void>>,
  ended: 2,
  /** The id of a person the list does not find any more. */
  hidden: '',
}));

function fakeApi(): unknown {
  const answer = async (name: string, input: Input): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fake.calls.push({ name, input });
    if (name === 'me.get') return structuredClone(fake.me);
    if (fake.held[name]) await fake.held[name];
    const refusal = fake.refusals[name];
    if (refusal) {
      delete fake.refusals[name];
      throw refusal;
    }
    if (name === 'config.resolved') return structuredClone(fake.config);
    if (name === 'portalSettings.get') {
      return {
        settings: { enabled: true, title: null, sessionHours: 12, rememberDays: null },
        version: 1,
        portalUrl: '',
      };
    }
    if (name === 'portalUsers.list') {
      const search = String(input?.search ?? '');
      const users = fake.people.filter(
        (p) => String(p.email).includes(search) && p.id !== fake.hidden,
      );
      return { users: structuredClone(users), nextCursor: null };
    }
    const found = fake.people.find((p) => p.id === input?.id);
    switch (name) {
      case 'portalUsers.invite': {
        const row = personOf('new', { ...input, status: 'invited', record: null });
        fake.people.push(row);
        return row;
      }
      case 'portalUsers.update': {
        const { id, version, record, ...changed } = input as Record<string, unknown>;
        Object.assign(found as object, changed, { version: Number(version) + 1 });
        return structuredClone(found);
      }
      case 'portalUsers.sessionsEnd':
        return { ended: fake.ended };
      case 'portalUsers.resendInvitation':
        return { sent: true };
      case 'portalUsers.resetSignIn':
        return { reset: true };
      case 'portalUsers.disable':
        Object.assign(found as object, { status: 'disabled' });
        return structuredClone(found);
      case 'portalUsers.enable':
        Object.assign(found as object, { status: 'active' });
        return structuredClone(found);
      case 'portalUsers.remove':
        fake.people = fake.people.filter((p) => p !== found);
        return { removed: true };
      default:
        throw new Error(`not expected: ${name}`);
    }
  };
  const at = (path: string[]): unknown =>
    new Proxy(() => {}, {
      apply: (_t, _this, args) => answer(path.join('.'), args[0]),
      get: (_t, key) =>
        typeof key === 'string' && key !== 'then' ? at([...path, key]) : undefined,
    });
  return at([]);
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useRouter: () => ({ history: { push: () => {} } }),
}));

const NAMES: Record<string, string> = { r1: 'Blue Boats', r2: 'Red Rafts', p1: 'Pat' };
const RECORDS: Record<string, string[]> = { company: ['r1', 'r2'], contact: ['p1'] };
const runtime = {
  useRecords: ({ typeId }: { typeId: string }) => ({
    status: 'success',
    rows: (RECORDS[typeId] ?? []).map((id) => ({ id, typeId })),
    error: null,
    hasMore: false,
    loadMore() {},
    refetch() {},
  }),
  useLabels: (_type: string, ids: readonly string[]) => ({
    status: 'success',
    labels: Object.fromEntries(ids.filter((i) => NAMES[i]).map((i) => [i, NAMES[i] as string])),
  }),
} as unknown as BlockRuntime;

function personOf(key: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: `id-${key}`,
    email: `${key}@customer.test`,
    name: `Name ${key}`,
    status: 'active',
    record: { typeId: 'company', id: 'r1', label: 'Blue Boats' },
    roleIds: ['r-client'],
    invitedAt: '2026-12-01T10:00:00.000Z',
    activatedAt: null,
    lastSignInAt: null,
    version: 3,
    ...over,
  };
}

const typeOf = (id: string, name: string, named = true, read = true) => ({
  id,
  key: id,
  name: { en: name },
  pluralName: { en: `${name}s` },
  ...(named ? { labelFieldId: `${id}-name` } : {}),
  fields: [],
  access: { read: { allow: read } },
});
const PORTAL_ROLES = [
  { id: 'r-client', key: 'client', name: { en: 'Client' }, audience: 'portal' },
  { id: 'r-board', key: 'board', name: { en: 'Board member' }, audience: 'portal' },
];
const configOf = (over: Record<string, unknown> = {}) => ({
  version: 1,
  config: {
    recordTypes: [
      typeOf('company', 'Company'),
      typeOf('contact', 'Contact'),
      typeOf('note', 'Note', false),
      typeOf('secret', 'Secret', true, false),
    ],
    navigation: [],
    pages: [],
    heldRoleIds: [],
    grants: {},
    roles: [...PORTAL_ROLES, { id: 'r-member', key: 'sales', name: { en: 'Sales' } }],
    ...over,
  },
});

const meOf = (over: Record<string, unknown> = {}) =>
  withShell({
    user: { id: 'u1', email: 'a@b.c', name: 'A' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: { manageMembers: true } as Record<string, boolean>,
    features: ['core', 'portal'],
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    ...over,
  });

const refused = (code: string, data?: unknown) =>
  Object.assign(new Error('server words'), { code, data });
const validation = (path: string, code: string) =>
  refused('VALIDATION', { issues: [{ path, code, message: 'server words' }] });

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const { form: words, actions } = en.portalSettings.people;

let host: HTMLElement;
let root: Root;

async function settle(n = 8) {
  for (let i = 0; i < n; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}
/** Holds the next answers of a procedure; the function lets them go. */
function hold(name: string): () => Promise<void> {
  let release = () => {};
  fake.held[name] = new Promise<void>((r) => {
    release = r;
  });
  return async () => {
    delete fake.held[name];
    await act(async () => release());
    await settle();
  };
}

async function mount() {
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const { PortalPage } = await import('../src/views/settings/portal');
  const { queryClient, meQuery, configQuery } = await import('../src/api');
  queryClient.clear();
  queryClient.setQueryData(meQuery().queryKey, fake.me as never);
  queryClient.setQueryData(configQuery().queryKey, fake.config as never);
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  await i18n.loadNamespaces(['portalSettings', 'records', 'billing']);
  await act(async () =>
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(
            BlockRuntimeContext.Provider,
            { value: runtime },
            createElement(PortalPage),
          ),
        ),
      ),
    ),
  );
  await settle();
}

beforeEach(() => {
  fake.me = meOf();
  fake.config = configOf();
  fake.people = [personOf('anna'), personOf('bert', { status: 'invited' })];
  fake.refusals = {};
  fake.calls = [];
  fake.held = {};
  fake.ended = 2;
  fake.hidden = '';
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const made = (name: string) => fake.calls.filter((c) => c.name === name).map((c) => c.input);
const sheet = () => document.querySelector<HTMLElement>('[data-slot="sheet-content"]');
const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
const menu = () => document.querySelector<HTMLElement>('[data-slot="dropdown-menu-content"]');
const said = () => host.querySelector<HTMLElement>('[data-slot="portal-said"]') as HTMLElement;
const trigger = (key: string) =>
  host.querySelector<HTMLButtonElement>(
    `button[aria-label="Actions for ${key}@customer.test"]`,
  ) as HTMLButtonElement;

function button(name: string, within: ParentNode | null = document): HTMLButtonElement {
  const found = [...(within?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}
async function click(element: HTMLElement) {
  element.focus();
  await act(async () => element.click());
  await settle();
}
async function key(element: Element, name: string) {
  await act(async () => {
    element.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
    );
  });
  await settle();
}
/** Opens the menu of a row by the keyboard. */
async function openMenu(person: string) {
  trigger(person).focus();
  await key(trigger(person), 'Enter');
}
const item = (action: string) => menu()?.querySelector<HTMLElement>(`[data-action="${action}"]`);
const offered = () =>
  [...(menu()?.querySelectorAll('[data-action]') ?? [])].map((e) => e.getAttribute('data-action'));
async function choose(person: string, action: string) {
  await openMenu(person);
  await click(item(action) as HTMLElement);
}

function labelled<T extends HTMLElement = HTMLInputElement>(label: string): T | null {
  const found = [...(sheet()?.querySelectorAll('label') ?? [])].find(
    (l) => l.textContent === label,
  );
  return (found && (document.getElementById(found.htmlFor) as T | null)) ?? null;
}
const control = <T extends HTMLElement = HTMLInputElement>(label: string): T => {
  const found = labelled<T>(label);
  if (!found) throw new Error(`no control "${label}"`);
  return found;
};
async function type(label: string, value: string) {
  const input = control<HTMLInputElement | HTMLSelectElement>(label);
  const select = input instanceof HTMLSelectElement;
  const proto = select ? HTMLSelectElement : HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set;
  await act(async () => {
    set?.call(input, value);
    input.dispatchEvent(new Event(select ? 'change' : 'input', { bubbles: true }));
  });
  await settle();
}
const options = () => [...control<HTMLSelectElement>(words.type).options].map((o) => o.textContent);
/** Chooses a record in the search box. */
async function pick(name: string) {
  await act(async () => control(words.chosenRecord).focus());
  const option = [...(sheet()?.querySelectorAll<HTMLElement>('[role=option]') ?? [])].find(
    (o) => o.textContent === name,
  );
  await click(option as HTMLElement);
}
const invite = () => click(button(en.portalSettings.people.invite, host));
const send = () => click(button(words.send, sheet()));
const save = () => click(button(en.common.save, sheet()));
/** The text that describes a control: what stands under it. */
const under = (element: Element | null) =>
  (element?.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join('');
const describedBy = (label: string) => control(label).getAttribute('aria-describedby') ?? '';
const ticked = (label: string) => control(label).getAttribute('aria-checked');

async function fillInvitation() {
  await invite();
  await type(words.email, 'new@customer.test');
  await type(words.name, 'Nina');
}

describe('inviting', () => {
  it('sends the address, the name, the record and the roles, and says so', async () => {
    await mount();
    await fillInvitation();
    await type(words.type, 'company');
    await pick('Red Rafts');
    await click(control('Client'));
    await send();
    expect(made('portalUsers.invite')).toEqual([
      {
        email: 'new@customer.test',
        name: 'Nina',
        record: { typeId: 'company', id: 'r2' },
        roleIds: ['r-client'],
      },
    ]);
    expect(sheet()).toBeNull();
    expect(said().textContent).toBe('Invitation sent to new@customer.test.');
    // The list was read anew.
    expect(host.querySelector('[data-person="new@customer.test"]')).not.toBeNull();
  });

  it('sends neither record nor roles when none was chosen', async () => {
    await mount();
    await fillInvitation();
    await send();
    expect(made('portalUsers.invite')).toEqual([{ email: 'new@customer.test', name: 'Nina' }]);
  });

  it('offers only the types with a name field that the member reads', async () => {
    await mount();
    await invite();
    expect(options()).toEqual([words.noLink, 'Company', 'Contact']);
    expect(labelled(words.chosenRecord)).toBeNull();
  });

  it('says that no record can be chosen when no type has a name field', async () => {
    fake.config = configOf({ recordTypes: [typeOf('note', 'Note', false)] });
    await mount();
    await invite();
    expect(sheet()?.textContent).toContain(words.noNamedType);
    expect(labelled(words.type)).toBeNull();
  });

  it('asks for the record of a chosen type before anything is sent', async () => {
    await mount();
    await fillInvitation();
    await type(words.type, 'contact');
    await send();
    expect(made('portalUsers.invite')).toEqual([]);
    expect(under(control(words.chosenRecord))).toBe(words.errors.record_missing);
    expect(document.activeElement).toBe(control(words.chosenRecord));
    // Above the box: the list, which is open now, lies below it.
    const sentence = document.querySelector(`#${CSS.escape(describedBy(words.chosenRecord))}`);
    expect(
      (sentence as Element).compareDocumentPosition(control(words.chosenRecord)) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await pick('Pat');
    expect(sheet()?.textContent).not.toContain(words.errors.record_missing);
  });

  it('closes the record list alone at Escape', async () => {
    await mount();
    await invite();
    await type(words.type, 'company');
    await act(async () => control(words.chosenRecord).focus());
    await key(control(words.chosenRecord), 'Escape');
    expect(sheet()?.querySelector('[role=option]')).toBeNull();
    expect(sheet()).not.toBeNull();
  });

  it('asks before typed text is lost', async () => {
    await mount();
    await invite();
    await type(words.name, 'Nina');
    await click(button(en.common.cancel, sheet()));
    expect(dialog()?.textContent).toContain(en.common.leave.title);
    await click(button(en.common.leave.keep, dialog()));
    expect(control(words.name).value).toBe('Nina');
    await click(button(en.common.cancel, sheet()));
    await click(button(en.common.leave.leave, dialog()));
    expect(sheet()).toBeNull();
    expect(made('portalUsers.invite')).toEqual([]);
  });

  it.each([
    ['email', 'invalid_email', words.email],
    ['email', 'taken', words.email],
    ['name', 'required', words.name],
    ['name', 'too_long', words.name],
  ])('says %s %s at its field and keeps what was typed', async (path, code, label) => {
    await mount();
    await fillInvitation();
    fake.refusals['portalUsers.invite'] = validation(path, code);
    await send();
    const key = path === 'name' ? `name_${code}` : code;
    expect(under(control(label))).toBe(words.errors[key]);
    expect(control(label).getAttribute('aria-invalid')).toBe('true');
    expect(control(words.name).value).toBe('Nina');
    expect(sheet()?.textContent).not.toContain('server words');
    await type(label, 'x');
    expect(sheet()?.textContent).not.toContain(words.errors[key]);
  });

  it('says an unknown record at the record', async () => {
    await mount();
    await fillInvitation();
    await type(words.type, 'company');
    await pick('Red Rafts');
    fake.refusals['portalUsers.invite'] = validation('record', 'unknown_record');
    await send();
    expect(under(control(words.chosenRecord))).toBe(words.errors.unknown_record);
  });

  it.each(['not_portal_role', 'out_of_range'])('says roleIds %s at the roles', async (code) => {
    await mount();
    await fillInvitation();
    await click(control('Client'));
    fake.refusals['portalUsers.invite'] = validation('roleIds', code);
    await send();
    expect(under(control('Client').closest('fieldset'))).toBe(words.errors[code]);
    expect(ticked('Client')).toBe('true');
  });

  it('says at the role that the member does not cover it', async () => {
    await mount();
    await fillInvitation();
    await click(control('Board member'));
    fake.refusals['portalUsers.invite'] = validation('roleIds.r-board', 'exceeds_own_rights');
    await send();
    expect(under(control('Board member'))).toBe(words.errors.exceeds_own_rights);
    expect(under(control('Client'))).toBe('');
  });

  it.each([
    [
      refused('QUOTA_EXCEEDED', { key: 'portal.users', used: 25, limit: 25 }),
      'The portal is full: 25 of 25 customers. Remove one first.',
    ],
    [refused('TENANT_READ_ONLY'), en.billing.readOnly.refused],
    [refused('FORBIDDEN'), words.errors.forbidden],
    [refused('NOT_FOUND'), words.errors.gone],
    [refused('RATE_LIMITED'), words.errors.busy],
    // It may be of the read after the save (TUI23S19), so it may not say "Not saved".
    [refused('TENANT_BUSY'), words.errors.general],
    [refused('TENANT_MOVING'), words.errors.general],
    [new Error('offline'), words.errors.general],
  ])('says the refusal without a field (%#)', async (error, sentence) => {
    await mount();
    await fillInvitation();
    fake.refusals['portalUsers.invite'] = error;
    await send();
    expect(sheet()?.textContent).toContain(sentence);
    expect(control(words.name).value).toBe('Nina');
  });

  it('shows in the list what was saved although the answer says it is not certain', async () => {
    await mount();
    await fillInvitation();
    fake.refusals['portalUsers.invite'] = refused('TENANT_BUSY');
    fake.people = [...fake.people, personOf('nina')];
    await send();
    expect(sheet()?.textContent).toContain(words.errors.general);
    expect(host.querySelector('[data-person="nina@customer.test"]')).not.toBeNull();
    // A refusal that is certain reads nothing.
    const reads = made('portalUsers.list').length;
    fake.refusals['portalUsers.invite'] = refused('FORBIDDEN');
    await send();
    expect(made('portalUsers.list')).toHaveLength(reads);
  });

  it.each([
    [['core', 'portal', 'builder'], { manageMembers: true, 'config.publish': true }, true],
    [['core', 'portal', 'builder'], { manageMembers: true }, false],
    [['core', 'portal'], { manageMembers: true, 'config.publish': true }, false],
  ])('without a portal role says where one is made (%#)', async (features, grants, link) => {
    fake.me = meOf({ features, grants });
    fake.config = configOf({ roles: [{ id: 'r-member', key: 'sales', name: { en: 'Sales' } }] });
    await mount();
    await invite();
    expect(sheet()?.textContent).toContain(words.noPortalRole);
    expect(sheet()?.querySelector('[role=checkbox]')).toBeNull();
    const anchor = sheet()?.querySelector('a[href="/builder"]');
    expect(anchor?.textContent ?? null).toBe(link ? words.openBuilder : null);
  });
});

describe('changing', () => {
  it('shows the person and sends only what was changed', async () => {
    await mount();
    await choose('anna', 'change');
    expect(sheet()?.textContent).toContain('Change Name anna');
    expect(control(words.name).value).toBe('Name anna');
    expect(control<HTMLSelectElement>(words.type).value).toBe('company');
    expect(ticked('Client')).toBe('true');
    await type(words.name, 'Anna B');
    await save();
    expect(made('portalUsers.update')).toEqual([{ id: 'id-anna', version: 3, name: 'Anna B' }]);
    expect(said().textContent).toBe('Anna B was saved.');
    expect(sheet()).toBeNull();
  });

  it('gives the focus to the line when the save takes the row out of a filtered list', async () => {
    await mount();
    await choose('anna', 'change');
    await type(words.name, 'Hanna');
    // As under a search the new name no longer matches: the row goes with the answer.
    fake.hidden = 'id-anna';
    await save();
    expect(sheet()).toBeNull();
    expect(host.querySelector('[data-person="anna@customer.test"]')).toBeNull();
    expect(document.activeElement).toBe(said());
    expect(said().textContent).toBe('Hanna was saved.');
  });

  it('sends nothing when nothing was changed, and closes without a question', async () => {
    await mount();
    await choose('anna', 'change');
    await type(words.email, ' ANNA@customer.test ');
    await save();
    expect(sheet()).toBeNull();
    expect(dialog()).toBeNull();
    expect(made('portalUsers.update')).toEqual([]);
  });

  // The server ends the sessions at a new address only (`portal-users.test.ts`).
  it.each([
    ['email', 'When you save, Name anna is signed out.'],
    [
      'record',
      'When you save, what Name anna sees follows this choice at once. Name anna stays signed in.',
    ],
  ])('says before a new %s is saved what it does to the sessions', async (what, sentence) => {
    await mount();
    await choose('anna', 'change');
    const note = () => sheet()?.querySelector('[data-slot=consequence]')?.textContent ?? null;
    await type(words.name, 'Anna B');
    expect(note()).toBeNull();
    if (what === 'email') await type(words.email, 'anna@new.test');
    else await pick('Red Rafts');
    expect(note()).toBe(sentence);
    await save();
    expect(made('portalUsers.update')[0]).toMatchObject(
      what === 'email' ? { email: 'anna@new.test' } : { record: { typeId: 'company', id: 'r2' } },
    );
  });

  it('takes the link away with null', async () => {
    await mount();
    await choose('anna', 'change');
    await type(words.type, '');
    await save();
    expect(made('portalUsers.update')).toEqual([{ id: 'id-anna', version: 3, record: null }]);
  });

  it('keeps a link to a record of a type without a name field, and says of which type', async () => {
    fake.people = [personOf('anna', { record: { typeId: 'note', id: 'n1', label: '' } })];
    await mount();
    await choose('anna', 'change');
    expect(sheet()?.querySelector('[data-slot=kept-record]')?.textContent).toContain(
      'a record of the type Note.',
    );
    expect(options()).toEqual([words.noLink, 'Note (as now)', 'Company', 'Contact']);
    expect(labelled(words.chosenRecord)).toBeNull();
    await type(words.type, 'company');
    await type(words.type, 'note');
    await type(words.name, 'Anna B');
    await save();
    expect(made('portalUsers.update')).toEqual([{ id: 'id-anna', version: 3, name: 'Anna B' }]);
  });

  it('keeps a link to a type the member does not read', async () => {
    fake.people = [personOf('anna', { record: { typeId: 'secret', id: 's1', label: null } })];
    await mount();
    await choose('anna', 'change');
    expect(sheet()?.textContent).toContain(words.keptHidden);
    expect(control<HTMLSelectElement>(words.type).value).toBe('secret');
  });

  it('shows a role that is gone, which can be taken away', async () => {
    fake.people = [personOf('anna', { roleIds: ['r-client', 'r-old'] })];
    await mount();
    await choose('anna', 'change');
    const gone = en.portalSettings.people.roleGone;
    expect(ticked(gone)).toBe('true');
    await click(control(gone));
    await save();
    expect(made('portalUsers.update')).toEqual([
      { id: 'id-anna', version: 3, roleIds: ['r-client'] },
    ]);
  });

  it('sends changed roles without the one that is gone, and no roles when none changed', async () => {
    fake.people = [personOf('anna', { roleIds: ['r-client', 'r-old'] })];
    await mount();
    await choose('anna', 'change');
    await type(words.name, 'Anna B');
    await save();
    await choose('anna', 'change');
    await click(control('Board member'));
    await save();
    expect(made('portalUsers.update')).toEqual([
      { id: 'id-anna', version: 3, name: 'Anna B' },
      { id: 'id-anna', version: 4, roleIds: ['r-client', 'r-board'] },
    ]);
  });

  it('at a conflict reads the person again, keeps what was typed and marks what differs', async () => {
    await mount();
    await choose('anna', 'change');
    await type(words.name, 'Typed');
    // Somebody else changes the name, the address and the roles.
    fake.people = [
      personOf('anna', {
        name: 'Other',
        email: 'other@customer.test',
        roleIds: ['r-board'],
        version: 7,
      }),
    ];
    fake.refusals['portalUsers.update'] = refused('CONFLICT', { reason: 'version' });
    await save();
    expect(sheet()?.textContent).toContain(words.changed);
    expect(control(words.name).value).toBe('Typed');
    // What was not typed is the stored value now.
    expect(control(words.email).value).toBe('other@customer.test');
    expect(ticked('Board member')).toBe('true');
    expect(under(control(words.name))).toBe('Stored now: Other');
    expect(under(control(words.email))).toBe('');
    await save();
    expect(made('portalUsers.update')[1]).toEqual({ id: 'id-anna', version: 7, name: 'Typed' });
  });

  it('gives back no role that another admin took while the drawer was open', async () => {
    await mount();
    await choose('anna', 'change');
    expect(ticked('Client')).toBe('true');
    await type(words.name, 'Anna B');
    fake.people = [personOf('anna', { version: 9, roleIds: [] })];
    fake.refusals['portalUsers.update'] = refused('CONFLICT', { reason: 'version' });
    await save();
    expect(ticked('Client')).toBe('false');
    expect(control(words.name).value).toBe('Anna B');
    await save();
    expect(made('portalUsers.update').at(-1)).toEqual({
      id: 'id-anna',
      version: 9,
      name: 'Anna B',
    });
  });

  it('gives back no role that another admin took, when this one ticked another role', async () => {
    await mount();
    await choose('anna', 'change');
    await click(control('Board member'));
    // Meanwhile the other admin takes "Client" away.
    fake.people = [personOf('anna', { version: 9, roleIds: [] })];
    fake.refusals['portalUsers.update'] = refused('CONFLICT', { reason: 'version' });
    await save();
    expect(sheet()?.textContent).toContain(words.changed);
    expect(sheet()?.querySelector('[data-stored=roleIds]')?.textContent).toBe(
      `Stored now: ${en.portalSettings.people.noRole}`,
    );
    expect([ticked('Client'), ticked('Board member')]).toEqual(['false', 'true']);
    await save();
    expect(made('portalUsers.update').at(-1)).toEqual({
      id: 'id-anna',
      version: 9,
      roleIds: ['r-board'],
    });
  });

  it('keeps a role that another admin gave, when this one took another role', async () => {
    await mount();
    await choose('anna', 'change');
    await click(control('Client'));
    fake.people = [personOf('anna', { version: 9, roleIds: ['r-client', 'r-board'] })];
    fake.refusals['portalUsers.update'] = refused('CONFLICT', { reason: 'version' });
    await save();
    expect(sheet()?.querySelector('[data-stored=roleIds]')?.textContent).toBe(
      'Stored now: Client, Board member',
    );
    expect([ticked('Client'), ticked('Board member')]).toEqual(['false', 'true']);
    await save();
    expect(made('portalUsers.update').at(-1)).toEqual({
      id: 'id-anna',
      version: 9,
      roleIds: ['r-board'],
    });
  });

  it('does not say that all was saved when another admin gave the same role and took one', async () => {
    await mount();
    await choose('anna', 'change');
    await click(control('Board member'));
    fake.people = [personOf('anna', { version: 9, roleIds: ['r-board'] })];
    fake.refusals['portalUsers.update'] = refused('CONFLICT', { reason: 'version' });
    await save();
    expect(sheet()?.textContent).toContain(words.changed);
    expect([ticked('Client'), ticked('Board member')]).toEqual(['false', 'true']);
    // Nothing differs any more, so nothing is sent.
    expect(sheet()?.querySelector('[data-stored=roleIds]')).toBeNull();
    await save();
    expect(made('portalUsers.update')).toHaveLength(1);
  });

  it('keeps a role that another admin made and gave after this page read the roles', async () => {
    await mount();
    await choose('anna', 'change');
    await click(control('Board member'));
    const auditor = { id: 'r-new', key: 'new', name: { en: 'Auditor' }, audience: 'portal' };
    fake.config = configOf({ roles: [...PORTAL_ROLES, auditor] });
    fake.people = [personOf('anna', { version: 9, roleIds: ['r-client', 'r-new'] })];
    fake.refusals['portalUsers.update'] = refused('CONFLICT', { reason: 'version' });
    await save();
    expect(sheet()?.querySelector('[data-stored=roleIds]')?.textContent).toBe(
      'Stored now: Client, Auditor',
    );
    expect(['Client', 'Board member', 'Auditor'].map(ticked)).toEqual(['true', 'true', 'true']);
    await save();
    expect(made('portalUsers.update').at(-1)).toEqual({
      id: 'id-anna',
      version: 9,
      roleIds: ['r-client', 'r-new', 'r-board'],
    });
  });

  it('takes no role away that was made after this page read the roles, without a conflict too', async () => {
    fake.people = [personOf('anna', { roleIds: ['r-client', 'r-new'] })];
    await mount();
    await choose('anna', 'change');
    const auditor = { id: 'r-new', key: 'new', name: { en: 'Auditor' }, audience: 'portal' };
    fake.config = configOf({ roles: [...PORTAL_ROLES, auditor] });
    await click(control('Board member'));
    await save();
    expect(made('portalUsers.update')).toEqual([
      { id: 'id-anna', version: 3, roleIds: ['r-client', 'r-new', 'r-board'] },
    ]);
  });

  it('shows a role that was ticked here and is gone at a conflict, for it is what differs', async () => {
    await mount();
    await choose('anna', 'change');
    await click(control('Board member'));
    // The other admin takes "Board member" out of the roles and makes a new one for this customer.
    const auditor = { id: 'r-new', key: 'new', name: { en: 'Auditor' }, audience: 'portal' };
    fake.config = configOf({ roles: [PORTAL_ROLES[0], auditor] });
    fake.people = [personOf('anna', { version: 9, roleIds: ['r-client', 'r-new'] })];
    fake.refusals['portalUsers.update'] = refused('CONFLICT', { reason: 'version' });
    await save();
    expect(sheet()?.querySelector('[data-stored=roleIds]')?.textContent).toBe(
      'Stored now: Client, Auditor',
    );
    const gone = en.portalSettings.people.roleGone;
    expect(['Client', 'Auditor', gone].map(ticked)).toEqual(['true', 'true', 'true']);
    await click(control(gone));
    expect(sheet()?.querySelector('[data-stored=roleIds]')).toBeNull();
  });

  it('says that the person could not be read when the roles could not be, and takes none', async () => {
    await mount();
    await choose('anna', 'change');
    await click(control('Board member'));
    fake.people = [personOf('anna', { version: 9, roleIds: ['r-client', 'r-new'] })];
    fake.refusals['portalUsers.update'] = refused('CONFLICT', { reason: 'version' });
    fake.refusals['config.resolved'] = refused('FORBIDDEN');
    await save();
    expect(sheet()?.textContent).toContain(words.errors.unread);
    expect(ticked('Board member')).toBe('true');
    expect(made('portalUsers.update')).toHaveLength(1);
  });

  it('does not count a role it does not know yet as nothing when it judges what was saved', async () => {
    await mount();
    await choose('anna', 'change');
    await click(control('Board member'));
    const auditor = { id: 'r-new', key: 'new', name: { en: 'Auditor' }, audience: 'portal' };
    fake.config = configOf({ roles: [...PORTAL_ROLES, auditor] });
    fake.people = [personOf('anna', { version: 9, roleIds: ['r-client', 'r-board', 'r-new'] })];
    fake.refusals['portalUsers.update'] = refused('CONFLICT', { reason: 'version' });
    await save();
    expect(sheet()?.textContent).toContain(words.changed);
    expect(ticked('Auditor')).toBe('true');
  });

  it('counts a conflict with what it stored itself as saved', async () => {
    fake.people = [personOf('anna', { roleIds: ['r-client', 'r-old'] })];
    await mount();
    await choose('anna', 'change');
    await type(words.name, 'Typed');
    await click(control('Board member'));
    // An earlier save was stored and its answer lost.
    fake.people = [
      personOf('anna', { name: 'Typed', roleIds: ['r-board', 'r-client'], version: 4 }),
    ];
    fake.refusals['portalUsers.update'] = refused('CONFLICT', { reason: 'version' });
    await save();
    expect(sheet()).toBeNull();
    expect(said().textContent).toBe('Typed was saved.');
    expect(made('portalUsers.update')).toHaveLength(1);
  });

  it('says that a person removed meanwhile is gone', async () => {
    await mount();
    await choose('anna', 'change');
    await type(words.name, 'Typed');
    fake.people = [];
    fake.refusals['portalUsers.update'] = refused('CONFLICT', { reason: 'version' });
    await save();
    expect(sheet()?.textContent).toContain(words.errors.gone);
    expect(sheet()?.querySelector('button[type=submit]')).toBeNull();
    expect(control(words.name).value).toBe('Typed');
  });

  // Another member removed them: the server knows nobody of that id, or a newer version was there first.
  it.each(['NOT_FOUND', 'CONFLICT'])(
    'keeps the focus on the page when the person of the open drawer is gone (%s)',
    async (code) => {
      await mount();
      await choose('anna', 'change');
      await type(words.name, 'Typed');
      fake.people = fake.people.filter((p) => p.id !== 'id-anna');
      fake.refusals['portalUsers.update'] = refused(code, { reason: 'version' });
      await save();
      expect(sheet()?.textContent).toContain(words.errors.gone);
      expect(host.querySelector('[data-person="anna@customer.test"]')).toBeNull();
      await click(button(en.common.cancel, sheet()));
      await click(button(en.common.leave.leave, dialog()));
      expect(sheet()).toBeNull();
      expect(said().textContent).toBe(words.errors.gone);
      expect(document.activeElement).toBe(said());
    },
  );

  it('gives the focus to the title of the list when the row went while the drawer was open', async () => {
    await mount();
    await choose('anna', 'change');
    fake.people = fake.people.filter((p) => p.id !== 'id-anna');
    const { queryClient } = await import('../src/api');
    await act(async () => queryClient.invalidateQueries({ queryKey: ['portal-people'] }));
    await settle();
    expect(host.querySelector('[data-person="anna@customer.test"]')).toBeNull();
    await click(button(en.common.cancel, sheet()));
    expect(sheet()).toBeNull();
    expect(said().textContent).toBe('');
    expect(document.activeElement?.textContent).toBe(en.portalSettings.people.title);
  });

  it('keeps the drawer as it is when the whole list is refused, not the person', async () => {
    await mount();
    await choose('anna', 'change');
    await type(words.name, 'Typed');
    fake.refusals['portalUsers.update'] = refused('NOT_FOUND');
    fake.refusals['portalUsers.list'] = refused('NOT_FOUND');
    await save();
    expect(sheet()?.textContent).toContain(words.errors.gone);
    expect(sheet()?.querySelector('button[type=submit]')).not.toBeNull();
  });

  it('says that the person could not be read after a conflict', async () => {
    await mount();
    await choose('anna', 'change');
    await type(words.name, 'Typed');
    fake.refusals['portalUsers.update'] = refused('CONFLICT', { reason: 'version' });
    fake.refusals['portalUsers.list'] = new Error('offline');
    await save();
    expect(sheet()?.textContent).toContain(words.errors.unread);
  });

  it('says a refusal of a change at its field', async () => {
    await mount();
    await choose('anna', 'change');
    await type(words.email, 'bert@customer.test');
    fake.refusals['portalUsers.update'] = validation('email', 'taken');
    await save();
    expect(under(control(words.email))).toBe(words.errors.taken);
  });
});

describe('the menu of a row', () => {
  it('offers the invitation again only to who is invited, and enable only to who is disabled', async () => {
    fake.people.push(personOf('dora', { status: 'disabled' }));
    await mount();
    await openMenu('anna');
    expect(offered()).toEqual(['change', 'reset', 'sessions', 'disable', 'remove']);
    expect(item('reset')?.textContent).toContain(actions.resetHelp);
    await key(menu() as HTMLElement, 'Escape');
    expect(menu()).toBeNull();
    await openMenu('bert');
    expect(offered()).toEqual(['change', 'resend', 'reset', 'sessions', 'disable', 'remove']);
    await key(menu() as HTMLElement, 'Escape');
    await openMenu('dora');
    expect(offered()).toEqual(['change', 'reset', 'sessions', 'enable', 'remove']);
  });

  it.each([
    ['resend', 'resendInvitation', 'The invitation was sent again to bert@customer.test.'],
    ['reset', 'resetSignIn', 'bert@customer.test can ask for a sign-in code again.'],
    ['sessions', 'sessionsEnd', '2 sessions ended for bert@customer.test.'],
  ])(
    '%s: calls, says it, reads the list anew and focuses the line',
    async (action, procedure, sentence) => {
      await mount();
      fake.calls = [];
      await choose('bert', action);
      expect(made(`portalUsers.${procedure}`)).toEqual([{ id: 'id-bert' }]);
      expect(said().textContent).toBe(sentence);
      expect(document.activeElement).toBe(said());
      expect(made('portalUsers.list')).toHaveLength(1);
    },
  );

  it('says that no session ended', async () => {
    fake.ended = 0;
    await mount();
    await choose('anna', 'sessions');
    expect(said().textContent).toBe('0 sessions ended for anna@customer.test.');
  });

  it.each([
    ['resend', 'resendInvitation', validation('id', 'rate_limited'), actions.errors.resend_limited],
    ['resend', 'resendInvitation', validation('id', 'not_invited'), actions.errors.not_invited],
    ['reset', 'resetSignIn', validation('id', 'rate_limited'), actions.errors.reset_limited],
    ['sessions', 'sessionsEnd', refused('TENANT_READ_ONLY'), en.billing.readOnly.refused],
    ['reset', 'resetSignIn', refused('NOT_FOUND'), actions.errors.not_found],
    ['sessions', 'sessionsEnd', new Error('offline'), actions.errors.general],
    ['sessions', 'sessionsEnd', refused('TENANT_BUSY'), actions.errors.busy],
    ['resend', 'resendInvitation', refused('TENANT_BUSY'), actions.errors.general],
    ['resend', 'resendInvitation', refused('RATE_LIMITED'), actions.errors.busy],
  ])('%s refused (%#)', async (action, procedure, error, sentence) => {
    await mount();
    fake.refusals[`portalUsers.${procedure}`] = error;
    fake.calls = [];
    await choose('bert', action);
    expect(said().textContent).toBe(sentence);
    expect(said().querySelector('[role=alert]')).not.toBeNull();
    expect(document.activeElement).toBe(said());
    expect(made('portalUsers.list')).toHaveLength(1);
  });

  it('never has one sentence for both limits', () => {
    expect(actions.errors.resend_limited).toContain('five times a day');
    expect(actions.errors.reset_limited).toContain('three times an hour');
  });

  it.each([
    ['disable', 'Name anna is disabled and signed out.'],
    ['remove', 'Name anna was removed.'],
  ])(
    '%s asks first with the name, can be called off, and says what was done',
    async (action, sentence) => {
      await mount();
      await choose('anna', action);
      expect(dialog()?.textContent).toContain(
        actions.ask[action].title.replace('{{name}}', 'Name anna'),
      );
      await click(button(en.common.cancel, dialog()));
      expect(made(`portalUsers.${action}`)).toEqual([]);
      expect(document.activeElement).toBe(trigger('anna'));
      await choose('anna', action);
      await click(button(actions[action], dialog()));
      expect(made(`portalUsers.${action}`)).toEqual([{ id: 'id-anna' }]);
      expect(said().textContent).toBe(sentence);
      expect(document.activeElement).toBe(said());
      expect(dialog()).toBeNull();
      if (action === 'remove') expect(trigger('anna')).toBeNull();
      else expect(host.textContent).toContain(en.portalSettings.people.status.disabled);
    },
  );

  it.each(['disable', 'remove'])('%s refused', async (action) => {
    await mount();
    fake.refusals[`portalUsers.${action}`] = refused('FORBIDDEN');
    await choose('anna', action);
    await click(button(actions[action], dialog()));
    expect(said().textContent).toBe(actions.errors.forbidden);
    expect(trigger('anna')).not.toBeNull();
  });

  it('enables without a question, and says a refusal', async () => {
    fake.people = [personOf('dora', { status: 'disabled' })];
    await mount();
    fake.refusals['portalUsers.enable'] = refused('TENANT_BUSY');
    await choose('dora', 'enable');
    // The refusal may be of the read after the save (TUI23S19).
    expect(said().textContent).toBe(actions.errors.general);
    await choose('dora', 'enable');
    expect(dialog()).toBeNull();
    expect(said().textContent).toBe('Name dora can sign in again.');
  });

  it('keeps only the row that is worked on busy', async () => {
    await mount();
    const release = hold('portalUsers.resetSignIn');
    await choose('anna', 'reset');
    expect(trigger('anna').getAttribute('aria-disabled')).toBe('true');
    expect(trigger('anna').textContent).toBe(actions.working);
    await openMenu('anna');
    expect(menu()).toBeNull();
    expect(trigger('bert').hasAttribute('aria-disabled')).toBe(false);
    await choose('bert', 'sessions');
    expect(said().textContent).toBe('2 sessions ended for bert@customer.test.');
    await release();
    expect(said().textContent).toBe('anna@customer.test can ask for a sign-in code again.');
    expect(trigger('anna').hasAttribute('aria-disabled')).toBe(false);
  });

  it('does not take the focus from who went on to something else', async () => {
    await mount();
    const release = hold('portalUsers.resetSignIn');
    await choose('anna', 'reset');
    const search = host.querySelector<HTMLInputElement>('input[type=search]') as HTMLInputElement;
    await act(async () => search.focus());
    await release();
    expect(said().textContent).toBe('anna@customer.test can ask for a sign-in code again.');
    expect(document.activeElement).toBe(search);
  });
});
