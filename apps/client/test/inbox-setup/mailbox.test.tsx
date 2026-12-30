// The mailbox of the Channels page (TUI18S04, QU18.3 and QU18.16): the form that adds and edits
// one, what it sends, its refusals, its passwords, and the proof of ownership with its answers.
// The API is faked at the client's link; everything above it is real.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../src/api';
import type { PageMe } from '../../src/page-chunk';
import { ChannelsPage, loadData } from '../../src/views/settings/inbox-setup/channels-page';
import { SETUP_PAGES } from '../../src/views/settings/inbox-setup/routes';
import {
  button,
  callsOf,
  describedBy,
  en,
  fake,
  held,
  invalid,
  meOf,
  mount,
  press,
  refusal,
  settle,
  type,
  unmount,
} from './harness';

vi.mock('@orpc/client/fetch', () => import('./harness'));

const words = en.channels;
const mailbox = words.mailbox;
const FEATURES = ['core', 'inbox.core', 'inbox.email'];
const PASSWORD = 'fixture-value-typed-by-hand';
const OTHER = 'fixture-second-value-typed';

const settings = () => ({
  imap: { host: 'imap.example.test', port: 993, username: 'Shop@example.test' },
  smtp: { host: 'smtp.example.test', port: 587, username: 'shop@example.test' },
  fromName: 'The Shop',
  folder: 'Support/Incoming',
  loopToken: 'fixture-loop-token-0001',
});

const channel = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  kind: 'email',
  name: 'Shop mail',
  status: 'active',
  externalId: 'shop@example.test',
  connectionId: null,
  settings: settings(),
  secretNames: ['imapPassword', 'smtpPassword'],
  lastOkAt: null,
  lastErrorCode: null as string | null,
  aiMode: 'off',
  version: 3,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...over,
});

let channels: ReturnType<typeof channel>[];
let runtime: Awaited<ReturnType<typeof mount>>['runtime'];

async function open(me: Record<string, unknown> = {}) {
  const who = meOf({ features: FEATURES, ...me }) as unknown as PageMe;
  queryClient.setQueryData(['me'], who);
  await loadData(who, queryClient, SETUP_PAGES[0]);
  const page = await mount(<ChannelsPage entry={SETUP_PAGES[0]} pages={SETUP_PAGES} />);
  runtime = page.runtime;
  return page.host;
}

const drawer = () => document.querySelector<HTMLElement>('[role="dialog"]');
const inDrawer = <T extends Element = HTMLInputElement>(selector: string): T => {
  const found = drawer()?.querySelector<T>(selector);
  if (!found) throw new Error(`no ${selector} in the drawer`);
  return found;
};
const field = (name: string) => inDrawer(`[data-field="${name}"]`);
const passwordOf = (name: string) =>
  drawer()?.querySelector<HTMLInputElement>(`[data-secret="${name}"] input[type="password"]`) ??
  null;
const fill = async (values: Record<string, string>) => {
  for (const [name, value] of Object.entries(values)) await type(field(name), value);
};
const choose = async (port: string) => {
  const select = inDrawer<HTMLSelectElement>('select[data-field="smtpPort"]');
  await act(async () => {
    select.value = port;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
};
async function pressAndSettle(target: HTMLButtonElement, times = 1) {
  await press(target, times);
  await settle();
}
const submit = async (label: string = mailbox.save, times = 1) =>
  pressAndSettle(button(label), times);
const openEdit = async () => pressAndSettle(button(`${words.list.actions.edit}: Shop mail`));
const openAdd = async () => {
  await pressAndSettle(button(words.list.add));
  await pressAndSettle(inDrawer<HTMLButtonElement>('[data-kind="email"]'));
};
const sent = (name: 'create' | 'update') =>
  callsOf(`inbox.channels.${name}`).map((c) => c.input as Record<string, unknown>);
const cachedMutations = () =>
  JSON.stringify(
    [queryClient, runtime].flatMap((c) =>
      c
        .getMutationCache()
        .getAll()
        .map((m) => m.state.variables),
    ),
  );
const NEW = {
  name: 'Shop mail',
  address: 'shop@example.test',
  fromName: 'The Shop',
  imapHost: 'imap.example.test',
  imapUser: 'shop@example.test',
  smtpHost: 'smtp.example.test',
  smtpUser: 'sender@example.test',
};
async function fillNew() {
  await fill(NEW);
  await type(passwordOf('imapPassword') as HTMLInputElement, PASSWORD);
  await type(passwordOf('smtpPassword') as HTMLInputElement, OTHER);
}

beforeEach(() => {
  queryClient.clear();
  channels = [channel()];
  fake.answers['me.get'] = () => meOf();
  fake.answers['inbox.settings.get'] = () => ({ bound: true, bindings: {}, issues: [] });
  fake.answers['inbox.channels.list'] = () => ({ items: channels });
  fake.answers['inbox.channels.create'] = () => {
    const made = channel({ status: 'unverified' });
    channels = [made];
    return made;
  };
  fake.answers['inbox.channels.update'] = () => channels[0];
});
afterEach(async () => {
  await unmount();
  queryClient.clear();
});

describe('what the form sends', () => {
  it('adds a mailbox with exactly this shape and closes, back at its opener', async () => {
    channels = [];
    await open();
    await openAdd();
    expect(field('smtpPort').tagName).toBe('SELECT');
    await fillNew();
    await choose('587');
    await submit(mailbox.add);
    expect(sent('create')).toStrictEqual([
      {
        kind: 'email',
        name: 'Shop mail',
        externalId: 'shop@example.test',
        settings: {
          imap: { host: 'imap.example.test', port: 993, username: 'shop@example.test' },
          smtp: { host: 'smtp.example.test', port: 587, username: 'sender@example.test' },
          fromName: 'The Shop',
        },
        secrets: { imapPassword: PASSWORD, smtpPassword: OTHER },
      },
    ]);
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(button(words.list.add));
    expect(document.body.textContent).toContain(mailbox.unproven);
  });

  it('shows the IMAP port as fixed, takes 465 by default and sends no sender name as null', async () => {
    channels = [];
    await open();
    await openAdd();
    const port = [...(drawer() as HTMLElement).querySelectorAll('input')].find(
      (i) => i.value === '993',
    );
    expect(port?.readOnly).toBe(true);
    await submit(mailbox.add);
    expect(sent('create')[0]).toMatchObject({
      settings: { smtp: { port: 465 }, fromName: null },
      secrets: {},
    });
  });

  it('keeps every other setting byte for byte when the name alone changes', async () => {
    await open();
    await openEdit();
    expect(drawer()?.querySelector('[data-field="address"]')).toBeNull();
    expect(inDrawer('[data-slot="fixed-address"]').textContent).toContain(mailbox.addressFixed);
    await fill({ name: 'New name' });
    await submit();
    expect(sent('update')).toHaveLength(1);
    const [input] = sent('update');
    expect(input).toStrictEqual({
      id: 'c1',
      expectedVersion: 3,
      name: 'New name',
      settings: settings(),
    });
    expect(JSON.stringify(input?.settings)).toBe(JSON.stringify(settings()));
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(button(`${words.list.actions.edit}: Shop mail`));
  });

  it('sends what was typed without the spaces around it', async () => {
    channels = [];
    await open();
    await openAdd();
    await fill(Object.fromEntries(Object.entries(NEW).map(([key, value]) => [key, ` ${value} `])));
    await submit(mailbox.add);
    expect(sent('create')[0]).toMatchObject({
      name: NEW.name,
      externalId: NEW.address,
      settings: {
        imap: { host: NEW.imapHost, username: NEW.imapUser },
        smtp: { host: NEW.smtpHost, username: NEW.smtpUser },
        fromName: NEW.fromName,
      },
    });
  });

  it('sends back what the two servers hold besides what the form shows', async () => {
    const { imap, smtp } = settings();
    channels = [
      channel({ settings: { imap: { ...imap, later: 1 }, smtp: { ...smtp, later: { x: 2 } } } }),
    ];
    await open();
    await openEdit();
    await fill({ fromName: 'The Shop' });
    await submit();
    expect(sent('update')[0]?.settings).toStrictEqual({
      imap: { ...imap, later: 1 },
      smtp: { ...smtp, later: { x: 2 } },
      fromName: 'The Shop',
    });
  });

  it.each([
    ['imapHost', 'imapPassword', 'smtpPassword'],
    ['smtpHost', 'smtpPassword', 'imapPassword'],
  ])('asks for the password of a changed %s only, until it is put back', async (key, ask, not) => {
    await open();
    await openEdit();
    expect(passwordOf('imapPassword')).toBeNull();
    expect(passwordOf('smtpPassword')).toBeNull();
    const before = field(key).value;
    await fill({ [key]: 'mail.other.test' });
    expect(passwordOf(ask)).not.toBeNull();
    expect(passwordOf(not)).toBeNull();
    await type(passwordOf(ask) as HTMLInputElement, PASSWORD);
    // Put back, in capitals as the server would read it: the field and what was typed are gone.
    await fill({ [key]: ` ${before.toUpperCase()} `, name: 'New name' });
    expect(passwordOf(ask)).toBeNull();
    await submit();
    expect(sent('update')[0]).not.toHaveProperty('secrets');
    await openEdit();
    await fill({ [key]: 'mail.other.test' });
    expect(passwordOf(ask)?.value).toBe('');
    await type(passwordOf(ask) as HTMLInputElement, PASSWORD);
    await submit();
    expect(sent('update')[1]).toMatchObject({
      secrets: { [ask]: PASSWORD },
      settings: { folder: 'Support/Incoming', loopToken: 'fixture-loop-token-0001' },
    });
    expect((sent('update')[1] as { secrets: object }).secrets).toStrictEqual({ [ask]: PASSWORD });
  });

  it('asks for no password when a port or a user changes', async () => {
    await open();
    await openEdit();
    await fill({ imapUser: 'other@example.test', smtpUser: 'other@example.test' });
    await choose('465');
    expect(passwordOf('imapPassword')).toBeNull();
    expect(passwordOf('smtpPassword')).toBeNull();
    await submit();
    expect(sent('update')[0]).not.toHaveProperty('secrets');
    expect(sent('update')[0]).toMatchObject({ settings: { smtp: { port: 465 } } });
  });

  it('sends a replaced password alone and never a status', async () => {
    channels = [channel({ status: 'unverified' })];
    await open();
    await openEdit();
    await pressAndSettle(
      button(words.secret.replaceNamed.replace('{{secret}}', mailbox.smtpPassword)),
    );
    await type(passwordOf('smtpPassword') as HTMLInputElement, PASSWORD);
    await submit();
    expect(sent('update')[0]).toMatchObject({ secrets: { smtpPassword: PASSWORD } });
    expect(sent('update')[0]).not.toHaveProperty('status');
  });
});

describe('the warning before a mailbox goes back to unverified', () => {
  const warning = () => drawer()?.querySelector('[data-slot="new-proof"]')?.textContent;

  it.each(['imapHost', 'imapUser'])('appears for %s and goes when it is put back', async (key) => {
    await open();
    await openEdit();
    const before = field(key).value;
    expect(warning()).toBeUndefined();
    await fill({ [key]: 'other.example.test' });
    expect(warning()).toBe(mailbox.newProof);
    expect(sent('update')).toEqual([]);
    await fill({ [key]: before.toLowerCase() });
    expect(warning()).toBeUndefined();
  });

  it('appears for nothing else', async () => {
    await open();
    await openEdit();
    await fill({
      name: 'x',
      fromName: 'y',
      smtpHost: 'other.example.test',
      smtpUser: 'z@example.test',
    });
    await choose('465');
    await type(passwordOf('smtpPassword') as HTMLInputElement, PASSWORD);
    expect(warning()).toBeUndefined();
  });

  it('appears for a mailbox that was proven while its form was open', async () => {
    channels = [channel({ status: 'unverified' })];
    fake.answers['inbox.channels.verify'] = () => {
      // The proof changes the status and not the version.
      channels = [channel()];
      return { state: 'verified' };
    };
    await open();
    await openEdit();
    await pressAndSettle(inDrawer<HTMLButtonElement>('button[data-verify]'));
    expect(inDrawer('[data-slot="verify-state"]').textContent).toBe(mailbox.proven);
    await fill({ imapUser: 'other@example.test' });
    expect(warning()).toBe(mailbox.newProof);
  });

  it('does not appear for a mailbox that is not verified anyway', async () => {
    channels = [channel({ status: 'unverified' })];
    await open();
    await openEdit();
    await fill({ imapHost: 'other.example.test' });
    expect(warning()).toBeUndefined();
  });
});

describe('refusals', () => {
  const CASES: [string, string | undefined, string, string | undefined][] = [
    ['name', 'name', 'invalid_name', words.errors.invalid_name],
    ['address', 'externalId', 'invalid_external_id', words.errors.invalid_external_id],
    ['address', 'externalId', 'inbox_route_taken', words.errors.inbox_route_taken],
    ['address', 'externalId', 'rate_limited', words.errorsAt.externalId.rate_limited],
    [
      'imapHost',
      'settings.imap.host',
      'invalid_setting',
      words.errorsAt.settings_imap_host.invalid_setting,
    ],
    ['imapHost', 'settings.imap.host', 'host', words.errors.host],
    [
      'imapUser',
      'settings.imap.username',
      'invalid_setting',
      words.errorsAt.settings_imap_username.invalid_setting,
    ],
    [
      'smtpHost',
      'settings.smtp.host',
      'invalid_setting',
      words.errorsAt.settings_smtp_host.invalid_setting,
    ],
    ['smtpHost', 'settings.smtp.host', 'host', words.errors.host],
    ['smtpPort', 'settings.smtp.port', 'invalid_setting', words.errors.invalid_setting],
    [
      'smtpUser',
      'settings.smtp.username',
      'invalid_setting',
      words.errorsAt.settings_smtp_username.invalid_setting,
    ],
    [
      'fromName',
      'settings.fromName',
      'invalid_setting',
      words.errorsAt.settings_fromName.invalid_setting,
    ],
    [
      'imapPassword',
      'secrets.imapPassword',
      'secret_required',
      words.errorsAt.secrets_imapPassword.secret_required,
    ],
    [
      'smtpPassword',
      'secrets.smtpPassword',
      'secret_invalid',
      words.errorsAt.secrets_smtpPassword.secret_invalid,
    ],
  ];

  const kept = async () => {
    for (const [name, value] of Object.entries(NEW)) expect(field(name).value).toBe(value);
    expect(passwordOf('imapPassword')?.value).toBe(PASSWORD);
    expect(passwordOf('smtpPassword')?.value).toBe(OTHER);
  };

  it.each(CASES)('stands at %s: %s %s', async (name, path, code, text) => {
    channels = [];
    fake.answers['inbox.channels.create'] = () => {
      throw invalid({ path: path as string, code });
    };
    await open();
    await openAdd();
    await fillNew();
    await submit(mailbox.add);
    const at = name.endsWith('Password') ? (passwordOf(name) as HTMLInputElement) : field(name);
    expect(at.getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(at)).toContain(text);
    expect(document.activeElement).toBe(at);
    expect(drawer()?.querySelector('[data-slot="failed-call"]')).toBeNull();
    expect(drawer()?.textContent).not.toContain('server text');
    await kept();
  });

  it.each([
    ['secrets', 'secrets_unavailable', words.errors.secrets_unavailable],
    ['secrets.other', 'unknown_secret', words.errors.unknown_secret],
    ['kind', 'inbox_channel_limit', words.errors.inbox_channel_limit],
    ['inbox', 'inbox_not_bound', words.errors.inbox_not_bound],
    ['kind', 'feature_off', words.errors.feature_off],
    ['settings', 'rate_limited', words.errorsAt.settings.rate_limited],
  ])('says %s %s below the form', async (path, code, text) => {
    channels = [];
    fake.answers['inbox.channels.create'] = () => {
      throw invalid({ path, code });
    };
    await open();
    await openAdd();
    await fillNew();
    await submit(mailbox.add);
    expect(inDrawer('[data-slot="failed-call"]').textContent).toBe(text);
    await kept();
  });

  it('asks for a password the server wants although the server name is the same', async () => {
    fake.answers['inbox.channels.update'] = () => {
      throw invalid({ path: 'secrets.imapPassword', code: 'secrets_unavailable' });
    };
    await open();
    await openEdit();
    // An untouched form sends nothing, so nothing could be refused: a name is typed.
    await fill({ name: 'New name' });
    await submit();
    expect(describedBy(passwordOf('imapPassword') as HTMLInputElement)).toContain(
      words.errors.secrets_unavailable,
    );
  });

  it('says that a password is required although the form saw no other server', async () => {
    fake.answers['inbox.channels.update'] = () => {
      throw invalid({ path: 'secrets.imapPassword', code: 'secret_required' });
    };
    await open();
    await openEdit();
    await fill({ name: 'New name' });
    await submit();
    const asked = passwordOf('imapPassword') as HTMLInputElement;
    expect(asked).not.toBeNull();
    expect(describedBy(asked)).toContain(words.errorsAt.secrets_imapPassword.secret_required);
    expect(document.activeElement).toBe(asked);
  });

  it('no longer asks for the password of a refused save once the server is put back', async () => {
    fake.answers['inbox.channels.update'] = () => {
      throw invalid({ path: 'secrets.imapPassword', code: 'secret_required' });
    };
    await open();
    await openEdit();
    await fill({ imapHost: 'mail.other.test' });
    await submit();
    expect(passwordOf('imapPassword')?.getAttribute('aria-invalid')).toBe('true');
    await fill({ imapHost: 'imap.example.test' });
    expect(passwordOf('imapPassword')).toBeNull();
  });

  it('keeps the form and what was typed when the inbox turns out not to be connected', async () => {
    channels = [];
    fake.answers['inbox.channels.create'] = () => {
      // The list and the settings are read again after a refusal: they now say so too.
      fake.answers['inbox.settings.get'] = () => ({ bound: false, bindings: null, issues: [] });
      throw invalid({ path: 'inbox', code: 'inbox_not_bound' });
    };
    await open();
    await openAdd();
    await fillNew();
    await submit(mailbox.add);
    expect(inDrawer('[data-slot="failed-call"]').textContent).toBe(words.errors.inbox_not_bound);
    await kept();
    await pressAndSettle(button(en.common.cancel));
    expect(drawer()).toBeNull();
    expect(document.querySelector('[data-slot="connect-first"]')).not.toBeNull();
    expect(document.activeElement).toBe(document.querySelector('[data-slot="setup-title"]'));
  });

  it('keeps what was typed when the channel is gone', async () => {
    fake.answers['inbox.channels.update'] = () => {
      channels = [];
      throw refusal('NOT_FOUND');
    };
    await open();
    await openEdit();
    await fill({ name: 'Typed' });
    await submit();
    expect(inDrawer('[data-slot="failed-call"]').textContent).toBe(words.errors.NOT_FOUND);
    expect(field('name').value).toBe('Typed');
  });

  it('reads again after a conflict and saves over the version and settings then read', async () => {
    fake.answers['inbox.channels.update'] = (input) => {
      if ((input as { expectedVersion: number }).expectedVersion === 3) {
        channels = [channel({ version: 4, settings: { ...settings(), folder: 'Moved' } })];
        throw refusal('CONFLICT');
      }
      return channels[0];
    };
    await open();
    await openEdit();
    await fill({ name: 'Typed' });
    await submit();
    expect(inDrawer('[data-slot="conflict-note"]').textContent).toBe(words.conflict.read);
    expect(field('name').value).toBe('Typed');
    await submit();
    expect(sent('update')[1]).toMatchObject({
      expectedVersion: 4,
      name: 'Typed',
      settings: { folder: 'Moved' },
    });
    expect(drawer()).toBeNull();
  });

  it('sends a double press once', async () => {
    const answer = held<unknown>();
    fake.answers['inbox.channels.update'] = () => answer.promise;
    await open();
    await openEdit();
    await fill({ name: 'New name' });
    await submit(mailbox.save, 2);
    expect(sent('update')).toHaveLength(1);
    await act(async () => answer.release(channels[0]));
    await settle();
  });
});

describe('nothing changed', () => {
  it.each([
    ['as it was opened', async () => {}],
    ['a name with spaces around it', async () => fill({ name: ' Shop mail ' })],
    [
      'a server typed and put back, with its password dropped',
      async () => {
        await fill({ imapHost: 'mail.other.test' });
        await type(passwordOf('imapPassword') as HTMLInputElement, PASSWORD);
        await fill({ imapHost: 'imap.example.test' });
      },
    ],
  ])('sends nothing and closes as after a save: %s', async (_, change) => {
    await open();
    await openEdit();
    await change();
    await submit();
    expect(sent('update')).toEqual([]);
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(button(`${words.list.actions.edit}: Shop mail`));
  });

  it('sends nothing for a mailbox stored without its optional settings', async () => {
    const { imap, smtp } = settings();
    channels = [channel({ settings: { imap, smtp } })];
    await open();
    await openEdit();
    await submit();
    expect(sent('update')).toEqual([]);
    expect(drawer()).toBeNull();
  });

  it.each([
    ['name', 'New name'],
    ['fromName', ''],
    ['imapHost', 'mail.other.test'],
    ['imapUser', 'other@example.test'],
    ['smtpHost', 'mail.other.test'],
    ['smtpUser', 'other@example.test'],
  ])('is not said of a changed %s', async (key, value) => {
    await open();
    await openEdit();
    await fill({ [key]: value });
    await submit();
    expect(sent('update')).toHaveLength(1);
  });

  it('is not said of another port', async () => {
    await open();
    await openEdit();
    await choose('465');
    await submit();
    expect(sent('update')).toHaveLength(1);
  });

  it.each(['imapPassword', 'smtpPassword'] as const)('is not said of a typed %s', async (name) => {
    await open();
    await openEdit();
    await pressAndSettle(
      button(words.secret.replaceNamed.replace('{{secret}}', mailbox[name] as string)),
    );
    await type(passwordOf(name) as HTMLInputElement, PASSWORD);
    await submit();
    expect(sent('update')).toMatchObject([{ secrets: { [name]: PASSWORD } }]);
  });

  it('is not said of a password made of spaces: the server answers it', async () => {
    await open();
    await openEdit();
    await pressAndSettle(
      button(words.secret.replaceNamed.replace('{{secret}}', mailbox.imapPassword)),
    );
    await type(passwordOf('imapPassword') as HTMLInputElement, '  ');
    await submit();
    expect(sent('update')).toMatchObject([{ secrets: { imapPassword: '  ' } }]);
  });

  it('is judged by what is stored now, once a conflict had it read again', async () => {
    fake.answers['inbox.channels.update'] = () => {
      channels = [channel({ version: 4, name: 'Theirs' })];
      throw refusal('CONFLICT');
    };
    await open();
    await openEdit();
    await fill({ name: 'Mine' });
    await submit();
    // The name the form opened with is a change by now: the stored one is another.
    await fill({ name: 'Shop mail' });
    await submit();
    expect(sent('update')[1]).toMatchObject({ expectedVersion: 4, name: 'Shop mail' });
  });
});

describe('the way into the edit form', () => {
  it('is off while another action of the channel is on its way', async () => {
    const answer = held<unknown>();
    fake.answers['inbox.channels.update'] = () => answer.promise;
    await open();
    await pressAndSettle(button(`${words.list.actions.pause}: Shop mail`));
    const edit = button(`${words.list.actions.edit}: Shop mail`);
    expect(edit.getAttribute('aria-disabled')).toBe('true');
    await pressAndSettle(edit);
    expect(drawer()).toBeNull();
    channels = [channel({ status: 'paused', version: 4 })];
    await act(async () => answer.release(channels[0]));
    await settle();
    await openEdit();
    await fill({ name: 'New name' });
    await submit();
    expect(sent('update')[1]).toMatchObject({ expectedVersion: 4, name: 'New name' });
  });
});

describe('the passwords after closing', () => {
  const nowhere = () => {
    const values = [...document.querySelectorAll('input')].map((i) => i.value).join(' ');
    for (const secret of [PASSWORD, OTHER]) {
      expect(document.body.innerHTML + values).not.toContain(secret);
      expect(cachedMutations()).not.toContain(secret);
    }
  };

  it.each(['saved', 'cancelled after a refusal'])('are gone once %s', async (how) => {
    channels = [];
    if (how !== 'saved') {
      fake.answers['inbox.channels.create'] = () => {
        throw invalid({ path: 'name', code: 'invalid_name' });
      };
    }
    await open();
    await openAdd();
    await fillNew();
    await submit(mailbox.add);
    if (how !== 'saved') {
      // While the form stands, the input is there: the check below can see it.
      expect(cachedMutations()).toContain(PASSWORD);
      await pressAndSettle(button(en.common.cancel));
    }
    expect(drawer()).toBeNull();
    await settle();
    nowhere();
  });
});

describe('the proof of ownership', () => {
  const stateIn = (root: ParentNode | null) =>
    root?.querySelector<HTMLElement>('[data-slot="verify-state"]') ?? null;
  const row = () => stateIn(document.querySelector('[data-channel="c1"]')) as HTMLElement;
  const verifyButton = (root: HTMLElement = row()) =>
    root.querySelector<HTMLButtonElement>('button[data-verify]');
  const answerIn = (root: HTMLElement = row()) =>
    root.querySelector('[data-slot="proof-answer"]')?.textContent;

  beforeEach(() => {
    channels = [channel({ status: 'unverified' })];
  });

  it('says in the row and in the drawer whether the address is proven', async () => {
    await open();
    expect(row().textContent).toContain(mailbox.unproven);
    expect(verifyButton()?.textContent).toBe(mailbox.check);
    await openEdit();
    expect(stateIn(drawer())?.textContent).toContain(mailbox.unproven);
    expect(verifyButton(stateIn(drawer()) as HTMLElement)).not.toBeNull();
  });

  it('says that a verified mailbox is proven, with no button', async () => {
    channels = [channel()];
    await open();
    expect(row().textContent).toBe(mailbox.proven);
    await openEdit();
    expect(stateIn(drawer())?.textContent).toBe(mailbox.proven);
  });

  it.each(['suppressed', 'send_failed'])('offers to send again after %s', async (code) => {
    channels = [channel({ status: 'unverified', lastErrorCode: code })];
    await open();
    expect(verifyButton()?.textContent).toBe(mailbox.send);
  });

  it.each([
    ['sent', mailbox.answer.sent, mailbox.check],
    ['pending', mailbox.answer.pending, mailbox.check],
    ['taken', mailbox.answer.taken, mailbox.check],
    ['suppressed', mailbox.answer.suppressed, mailbox.send],
  ])('has words for %s and reads the list again', async (state, text, label) => {
    fake.answers['inbox.channels.verify'] = () => ({ state });
    await open();
    const lists = callsOf('inbox.channels.list').length;
    await pressAndSettle(verifyButton() as HTMLButtonElement);
    expect(callsOf('inbox.channels.verify')).toEqual([
      { name: 'inbox.channels.verify', input: { id: 'c1' } },
    ]);
    expect(answerIn()).toBe(text);
    expect(verifyButton()?.textContent).toBe(label);
    expect(callsOf('inbox.channels.list').length).toBeGreaterThan(lists);
  });

  it('says verified, takes the button away and keeps the focus at the state', async () => {
    fake.answers['inbox.channels.verify'] = () => {
      channels = [channel()];
      return { state: 'verified' };
    };
    await open();
    await pressAndSettle(verifyButton() as HTMLButtonElement);
    expect(row().textContent).toBe(mailbox.proven);
    expect(verifyButton()).toBeNull();
    expect(document.activeElement).toBe(row());
  });

  it('has words for verified while the list still says otherwise', async () => {
    fake.answers['inbox.channels.verify'] = () => ({ state: 'verified' });
    await open();
    await pressAndSettle(verifyButton() as HTMLButtonElement);
    expect(answerIn()).toBe(mailbox.answer.verified);
    expect(verifyButton()).toBeNull();
  });

  it.each([
    ['rate_limited', words.errorsAt.id.rate_limited],
    ['send_failed', words.errors.send_failed],
  ])('has words for the refusal %s and reads the list again', async (code, text) => {
    fake.answers['inbox.channels.verify'] = () => {
      throw invalid({ path: 'id', code });
    };
    await open();
    const lists = callsOf('inbox.channels.list').length;
    await pressAndSettle(verifyButton() as HTMLButtonElement);
    expect(answerIn()).toBe(text);
    expect(verifyButton()?.textContent).toBe(mailbox.send);
    expect(callsOf('inbox.channels.list').length).toBeGreaterThan(lists);
  });

  it('cannot be pressed twice at once', async () => {
    const answer = held<unknown>();
    fake.answers['inbox.channels.verify'] = () => answer.promise;
    await open();
    const check = verifyButton() as HTMLButtonElement;
    await pressAndSettle(check, 2);
    expect(check.getAttribute('aria-disabled')).toBe('true');
    expect(check.textContent).toBe(mailbox.checking);
    expect(document.activeElement).toBe(check);
    await pressAndSettle(check);
    expect(callsOf('inbox.channels.verify')).toHaveLength(1);
    await act(async () => answer.release({ state: 'pending' }));
    await settle();
    expect(check.getAttribute('aria-disabled')).toBeNull();
  });

  it('is one check in the row and the drawer: at work in both, and the same last answer', async () => {
    fake.answers['inbox.channels.verify'] = () => ({ state: 'suppressed' });
    await open();
    await pressAndSettle(verifyButton() as HTMLButtonElement);
    expect(answerIn()).toBe(mailbox.answer.suppressed);
    const answer = held<unknown>();
    fake.answers['inbox.channels.verify'] = () => answer.promise;
    await pressAndSettle(verifyButton() as HTMLButtonElement);
    await openEdit();
    const inside = stateIn(drawer()) as HTMLElement;
    expect(verifyButton(inside)?.getAttribute('aria-disabled')).toBe('true');
    await pressAndSettle(verifyButton(inside) as HTMLButtonElement);
    expect(callsOf('inbox.channels.verify')).toHaveLength(2);
    await act(async () => answer.release({ state: 'sent' }));
    await settle();
    expect(answerIn(inside)).toBe(mailbox.answer.sent);
    fake.answers['inbox.channels.verify'] = () => ({ state: 'pending' });
    await pressAndSettle(verifyButton(inside) as HTMLButtonElement);
    expect(answerIn(inside)).toBe(mailbox.answer.pending);
    await pressAndSettle(button(en.common.cancel));
    expect(answerIn()).toBe(mailbox.answer.pending);
    expect(verifyButton()?.textContent).toBe(mailbox.check);
  });

  it('forgets the last answer once the mailbox was proven and needs a new proof', async () => {
    fake.answers['inbox.channels.verify'] = () => {
      channels = [channel()];
      return { state: 'verified' };
    };
    await open();
    await pressAndSettle(verifyButton() as HTMLButtonElement);
    expect(row().textContent).toBe(mailbox.proven);
    fake.answers['inbox.channels.update'] = () => {
      channels = [channel({ status: 'unverified', version: 4 })];
      return channels[0];
    };
    await openEdit();
    await fill({ imapUser: 'other@example.test' });
    await submit();
    expect(row().textContent).toContain(mailbox.unproven);
    expect(answerIn()).toBeUndefined();
    expect(verifyButton()?.textContent).toBe(mailbox.check);
  });

  it('turns the check and the save off in a read-only workspace, and says why', async () => {
    await open({ stage: 'restricted' });
    const check = verifyButton() as HTMLButtonElement;
    expect(describedBy(check)).toBe(words.readOnly);
    await pressAndSettle(check);
    await openEdit();
    const inside = verifyButton(stateIn(drawer()) as HTMLElement) as HTMLButtonElement;
    expect(describedBy(inside)).toBe(words.readOnly);
    await pressAndSettle(inside);
    // A native select cannot be made read-only: another choice does not take.
    await choose('465');
    expect(field('smtpPort').value).toBe('587');
    await submit();
    expect(callsOf('inbox.channels.verify')).toEqual([]);
    expect(sent('update')).toEqual([]);
  });
});
