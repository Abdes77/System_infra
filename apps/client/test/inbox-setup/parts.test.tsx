// The parts every setup page of the inbox is made of (TUI18S02): the words of a refusal, a form in
// a drawer that keeps what was typed after a conflict, a secret that is gone with its form, the
// focus, and the links between the pages.
import { useQuery } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, StrictMode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../src/api';
import type { PageMe } from '../../src/page-chunk';
import { SECRET_MUTATION } from '../../src/views/settings/connections';
import { useConflict } from '../../src/views/settings/inbox-setup/parts/conflict';
import { refusalAt, useErrorText } from '../../src/views/settings/inbox-setup/parts/error-text';
import { FailedCall } from '../../src/views/settings/inbox-setup/parts/failed-call';
import { FormDrawer } from '../../src/views/settings/inbox-setup/parts/form-drawer';
import { PageLinks } from '../../src/views/settings/inbox-setup/parts/page-links';
import { SecretField } from '../../src/views/settings/inbox-setup/parts/secret-field';
import { useSend } from '../../src/views/settings/inbox-setup/parts/use-send';
import { SETUP_PAGES, type SetupPage } from '../../src/views/settings/inbox-setup/routes';
import {
  button,
  describedBy,
  en,
  hasButton,
  held,
  i18n,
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
const SECRET = 'fixture-value-typed-by-hand';

type Row = { version: number; name: string };
type Save = { expectedVersion: number; name: string; secrets?: Record<string, string> };

/** The server of the example form: its row, and what a save and a reading answer. */
let row: Row;
let saves: Save[];
let save: (input: Save) => Promise<unknown>;
let read: () => Promise<Row>;

const SHOWN = new Set(['name', 'secrets.token']);

/** A form as the later steps build one: a name, a stored secret, a version. */
function Form({ onClose, readOnly }: { onClose: () => void; readOnly?: boolean }) {
  const current = useQuery({ queryKey: ['row'], queryFn: () => read() }, queryClient);
  const [name, setName] = useState('');
  const [token, setToken] = useState('');
  const sending = useSend({
    ...SECRET_MUTATION,
    mutationFn: (input: Save) => {
      saves.push(input);
      return save(input);
    },
  });
  const conflict = useConflict(sending.error, () => current.refetch({ throwOnError: true }));
  return (
    <FormDrawer
      title="Example"
      description="A form"
      submitLabel="Save it"
      working={sending.working}
      readOnly={readOnly}
      error={sending.error}
      shown={SHOWN}
      conflict={conflict}
      onClose={onClose}
      onSubmit={() =>
        sending.send(
          {
            expectedVersion: current.data?.version ?? 0,
            name,
            ...(token === '' ? {} : { secrets: { token } }),
          },
          onClose,
        )
      }
    >
      <input data-testid="name" value={name} onChange={(e) => setName(e.target.value)} />
      <SecretField
        name="token"
        label="Token"
        secretNames={['token']}
        value={token}
        onChange={setToken}
        refusal={refusalAt(sending.error, 'secrets.token')}
      />
    </FormDrawer>
  );
}

function Page({ readOnly }: { readOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open ? <Form readOnly={readOnly} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

const input = (selector: string) => {
  const found = document.querySelector<HTMLInputElement>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
};
const nameInput = () => input('[data-testid="name"]');
const secretInput = () => input('input[type="password"]');
const drawer = () => document.querySelector('[role="dialog"]');
const note = () => document.querySelector('[data-slot="conflict-note"]');

async function openForm(readOnly = false) {
  const page = await mount(<Page readOnly={readOnly} />);
  await press(button('Open'));
  await settle();
  return page;
}

beforeEach(() => {
  queryClient.clear();
  row = { version: 1, name: 'Shop' };
  saves = [];
  save = async () => ({});
  read = async () => ({ ...row });
});
afterEach(async () => {
  await unmount();
  queryClient.clear();
});

describe('the words of a refusal', () => {
  /** What `errorText(code, path)` answers. */
  async function textOf(code: string | undefined, path?: string): Promise<string> {
    let text = '';
    function Probe() {
      text = useErrorText()(code, path);
      return null;
    }
    await mount(<Probe />);
    await unmount();
    return text;
  }

  it('has a text of ours for a known code, whatever the path', async () => {
    expect(await textOf('FORBIDDEN')).toBe(words.errors.FORBIDDEN);
    expect(await textOf('FORBIDDEN', 'settings.imapPort')).toBe(words.errors.FORBIDDEN);
    expect(await textOf('RECORD_TYPE_MOVING')).toBe(words.errors.RECORD_TYPE_MOVING);
  });

  it('gives the general text with the code for an unknown one', async () => {
    expect(await textOf('brand_new_code')).toBe('That did not work (brand_new_code). Try again.');
    // Not a key of the catalog, whatever it looks like.
    expect(await textOf('a.b:c d')).toBe('That did not work (a.b:c d). Try again.');
    expect(await textOf(undefined)).toBe(words.noAnswer);
  });

  it('prefers the text of the path the code came with', async () => {
    i18n.addResource('en', 'channels', 'errorsAt.settings_imapPort.brand_new_code', 'Use 993.');
    expect(await textOf('brand_new_code', 'settings.imapPort')).toBe('Use 993.');
    expect(await textOf('brand_new_code', 'settings.smtpPort')).toContain('(brand_new_code)');
  });

  it('names each refusal no input shows, once, and never the server’s own text', async () => {
    const error = invalid(
      { path: 'name', code: 'one' },
      { path: 'kind', code: 'two' },
      { path: 'other', code: 'two' },
    );
    const { host } = await mount(<FailedCall error={error} shown={new Set(['name'])} />);
    expect(host.textContent).toBe('That did not work (two). Try again.');
    await unmount();
    const none = await mount(
      <FailedCall error={invalid({ path: 'name', code: 'one' })} shown={new Set(['name'])} />,
    );
    expect(none.host.textContent).toBe('');
  });
});

describe('a conflict', () => {
  it('keeps what was typed, reads again, says so, and saves with the version just read', async () => {
    await openForm();
    await type(nameInput(), 'My shop');
    await press(button('Replace: Token'));
    await type(secretInput(), SECRET);

    row = { version: 2, name: 'Their shop' };
    const reading = held<Row>();
    read = () => reading.promise;
    save = async ({ expectedVersion }) => {
      if (expectedVersion !== row.version) throw refusal('CONFLICT', { reason: 'version' });
      return {};
    };
    await press(button('Save it'));
    await settle();
    // While the current version is read a save would only conflict again: it waits, and says why.
    expect(note()?.textContent).toBe(words.conflict.reading);
    expect(button('Save it').getAttribute('aria-disabled')).toBe('true');
    expect(describedBy(button('Save it'))).toBe(words.conflict.reading);
    await press(button('Save it'));
    expect(saves).toHaveLength(1);

    await act(async () => reading.release(row));
    await settle();
    expect(note()?.textContent).toBe(words.conflict.read);
    expect(nameInput().value).toBe('My shop');
    expect(secretInput().value).toBe(SECRET);

    await press(button('Save it'));
    await settle();
    expect(saves.map((s) => s.expectedVersion)).toEqual([1, 2]);
    expect(saves[1]).toEqual({
      expectedVersion: 2,
      name: 'My shop',
      secrets: { token: SECRET },
    });
    expect(drawer()).toBeNull();
  });

  it('offers to read again when the current version cannot be read', async () => {
    await openForm();
    await type(nameInput(), 'My shop');
    row = { version: 2, name: 'Their shop' };
    read = async () => {
      throw refusal();
    };
    save = async () => {
      throw refusal('CONFLICT');
    };
    await press(button('Save it'));
    await settle();
    expect(note()?.textContent).toContain(words.conflict.failed);
    expect(button('Save it').getAttribute('aria-disabled')).toBe('true');
    read = async () => ({ ...row });
    await press(button('Try again'), 2);
    await settle();
    expect(note()?.textContent).toBe(words.conflict.read);
    expect(nameInput().value).toBe('My shop');
    expect(button('Save it').getAttribute('aria-disabled')).toBeNull();
    expect(drawer()?.contains(document.activeElement)).toBe(true);
  });

  it('reads once per conflict, also under React’s double effects', async () => {
    const reads = vi.fn(async () => {});
    const clash = refusal('CONFLICT');
    function Probe() {
      return <p>{useConflict(clash, reads).state}</p>;
    }
    const { host } = await mount(
      <StrictMode>
        <Probe />
      </StrictMode>,
    );
    expect(host.textContent).toBe('read');
    expect(reads).toHaveBeenCalledTimes(1);
  });
});

describe('a secret', () => {
  /** Every place of the page and of the caches that could still hold the secret. */
  const traces = (runtime: { getMutationCache: typeof queryClient.getMutationCache }) =>
    JSON.stringify([
      document.documentElement.outerHTML,
      [...document.querySelectorAll('input')].map((i) => i.value),
      [runtime, queryClient].map((c) =>
        c
          .getMutationCache()
          .getAll()
          .map((m) => m.state),
      ),
    ]);

  it('is gone from the page and the mutation cache once its form is closed', async () => {
    const { runtime } = await openForm();
    save = async () => {
      throw invalid({ path: 'name', code: 'invalid_name' });
    };
    await press(button('Replace: Token'));
    await type(secretInput(), SECRET);
    await press(button('Save it'));
    await settle();
    // Refused: the form still holds it, so this test looks in the right places.
    expect(secretInput().value).toBe(SECRET);
    expect(traces(runtime)).toContain(SECRET);

    await press(button('Cancel'));
    await settle();
    expect(drawer()).toBeNull();
    expect(traces(runtime)).not.toContain(SECRET);
    // And a form opened again starts without it.
    await press(button('Open'));
    await settle();
    await press(button('Replace: Token'));
    expect(secretInput().value).toBe('');
  });

  it('is gone too when the form is closed while it is being sent', async () => {
    const { runtime } = await openForm();
    const sending = held<unknown>();
    save = () => sending.promise;
    await press(button('Replace: Token'));
    await type(secretInput(), SECRET);
    await press(button('Save it'));
    await press(button('Cancel'));
    await act(async () => sending.release({}));
    await settle();
    expect(traces(runtime)).not.toContain(SECRET);
  });

  it('says "Stored", is typed only after "Replace", and is left out when it is kept', async () => {
    await openForm();
    expect(document.querySelector('[data-slot="secret-state"]')?.textContent).toBe('Stored');
    expect(document.querySelector('input[type="password"]')).toBeNull();
    await press(button('Replace: Token'));
    expect(document.activeElement).toBe(secretInput());
    await type(secretInput(), SECRET);
    await press(button('Keep the stored one: Token'));
    expect(document.activeElement).toBe(button('Replace: Token'));
    await press(button('Save it'));
    await settle();
    expect(saves).toEqual([{ expectedVersion: 1, name: '' }]);
  });

  it('opens by itself when the server asks for it again, and takes the focus', async () => {
    await openForm();
    save = async () => {
      throw invalid({ path: 'secrets.token', code: 'secret_required' });
    };
    await press(button('Save it'));
    await settle();
    expect(secretInput().getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(secretInput())).toContain('(secret_required)');
    expect(document.activeElement).toBe(secretInput());
    // It stands at its input, so not a second time above the buttons.
    expect(document.querySelector('[data-slot="failed-call"]')).toBeNull();
  });
});

describe('the drawer', () => {
  it('gives the focus back to what opened it', async () => {
    await openForm();
    expect(drawer()?.contains(document.activeElement)).toBe(true);
    await press(button('Cancel'));
    await settle();
    expect(document.activeElement).toBe(button('Open'));
  });

  it('sends once for a double press', async () => {
    const sending = held<unknown>();
    save = () => sending.promise;
    await openForm();
    await press(button('Save it'), 2);
    await settle();
    expect(button('Saving…').getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button('Saving…'));
    expect(saves).toHaveLength(1);
    await act(async () => sending.release({}));
    await settle();
  });

  it('leaves a form opened meanwhile alone when an earlier save, whose form was closed, succeeds', async () => {
    const sending = held<unknown>();
    save = () => sending.promise;
    await openForm();
    await press(button('Save it'));
    await press(button('Cancel'));
    await settle();
    await press(button('Open'));
    await settle();
    await type(nameInput(), 'Another shop');
    await act(async () => sending.release({}));
    await settle();
    expect(drawer()).not.toBeNull();
    expect(nameInput().value).toBe('Another shop');
  });

  it('can be read but not saved in a read-only workspace', async () => {
    await openForm(true);
    expect(describedBy(button('Save it'))).toBe(words.readOnly);
    await press(button('Save it'));
    // Enter in an input submits a form without a press on its button.
    await act(async () => {
      document.querySelector('form')?.requestSubmit();
    });
    await settle();
    expect(saves).toEqual([]);
  });
});

describe('the links between the pages', () => {
  const channels = SETUP_PAGES[0];
  const others: SetupPage[] = [
    channels,
    { path: '/settings/one', labelKey: 'channels:loading', feature: 'one', right: 'customize' },
    { path: '/settings/two', labelKey: 'channels:saving', feature: 'two', right: 'customize' },
  ];

  async function links(me: Record<string, unknown>, pages: readonly SetupPage[]) {
    const router = createRouter({
      routeTree: createRootRoute({
        component: () => (
          <PageLinks me={meOf(me) as unknown as PageMe} entry={channels} pages={pages} />
        ),
      }),
      history: createMemoryHistory(),
    });
    // The app's own router is the registered type; this one stands in for it.
    const { host } = await mount(<RouterProvider router={router as never} />);
    const found = [...host.querySelectorAll('nav a')].map((a) => a.getAttribute('href'));
    await unmount();
    return found;
  }

  it('leads to the other pages this member may open, and to no other', async () => {
    expect(await links({ features: ['one', 'two'] }, others)).toEqual([
      '/settings/one',
      '/settings/two',
    ]);
    expect(await links({ features: ['two'] }, others)).toEqual(['/settings/two']);
    expect(await links({ features: ['one', 'two'], grants: {} }, others)).toEqual([]);
    expect(await links({}, [channels])).toEqual([]);
  });
});

it('no button is ever `disabled`, which would drop the focus', async () => {
  await openForm(true);
  expect(hasButton('Save it')).toBe(true);
  expect(document.querySelectorAll('button[disabled]')).toHaveLength(0);
});
