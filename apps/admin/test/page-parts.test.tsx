// The parts of the staff pages (`src/views/page-parts.tsx`): the page head with one main button and
// its states, the drawer (focus in and out, the whole form by keyboard, typed work is not thrown
// away unasked), the question with a reason, the table's box, and the words for a refusal.
import { Input, Table, TableBody, TableCell, TableRow } from '@erp/ui';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  field,
  mount,
  press,
  refusal,
  refusalAt,
  settle,
  tabTo,
  tx,
  type,
} from './staff-page';

const fake = vi.hoisted(() => ({ me: vi.fn() }));

vi.mock('../src/api', async (original) => ({
  ...(await original<typeof import('../src/api')>()),
  meQuery: () => ({ queryKey: ['me'], queryFn: fake.me }),
}));

const {
  changedFields,
  ConfirmDialog,
  Field,
  FormDrawer,
  issueText,
  mergeNewest,
  PageState,
  REASON_MAX,
  StaffPage,
  TableBox,
} = await import('../src/views/page-parts');

let page: Awaited<ReturnType<typeof mount>> | null = null;

beforeEach(() => {
  fake.me.mockReset().mockResolvedValue({ staffId: 's1', permissions: ['tenants.read'] });
});
afterEach(async () => {
  await page?.unmount();
  page = null;
});

const sent = vi.fn();

/** A page with a drawer of two fields; the server refuses a name of "taken". */
function Sample({ readOnly }: { readOnly?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | undefined>();
  const submit = async () => {
    sent({ name, note });
    setError(undefined);
    setBusy(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    setBusy(false);
    if (name === 'taken') setError('This name is taken.');
    else setOpen(false);
  };
  return (
    <StaffPage
      title="Things"
      intro="What things are for."
      permission="tenants.read"
      action={{ label: 'New thing', onSelect: () => setOpen(true) }}
    >
      <button type="button">Another button</button>
      <FormDrawer
        open={open}
        title="A new thing"
        dirty={name !== '' || note !== ''}
        busy={busy}
        problem={error ? 'Nothing was saved.' : undefined}
        readOnly={readOnly}
        onSubmit={submit}
        onClose={() => {
          setOpen(false);
          setName('');
          setNote('');
        }}
      >
        <Field id="thing-name" label="Name" required error={error}>
          {(control) => (
            <Input {...control} value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Field id="thing-note" label="Note" help="Anything.">
          {(control) => (
            <Input {...control} value={note} onChange={(e) => setNote(e.target.value)} />
          )}
        </Field>
      </FormDrawer>
    </StaffPage>
  );
}

describe('StaffPage', () => {
  it('draws the title, what the page is for, and the main button as the only primary one', async () => {
    page = await mount(<Sample />);
    expect(page.host.querySelector('h1')?.textContent).toBe('Things');
    expect(page.host.textContent).toContain('What things are for.');
    const primary = page.host.querySelectorAll('button[data-variant="default"]');
    expect([...primary].map((b) => b.textContent)).toEqual(['New thing']);
  });

  it('says that the role may not see the page, and draws neither children nor button', async () => {
    fake.me.mockResolvedValue({ staffId: 's1', permissions: ['usage.read'] });
    page = await mount(<Sample />);
    expect(page.host.querySelector('h1')?.textContent).toBe('Things');
    expect(page.host.querySelector('[role="alert"]')?.textContent).toBe(tx('pageParts.notAllowed'));
    expect(page.host.querySelectorAll('button')).toHaveLength(0);
  });

  it('says it when the permissions cannot be loaded, and asks again', async () => {
    fake.me.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    page = await mount(<Sample />);
    expect(page.host.textContent).toContain(tx('pageParts.meFailed'));
    expect(buttonsIn(page.host, 'New thing')).toHaveLength(0);
    await click(button(page.host, tx('pageParts.retry')));
    expect(buttonsIn(page.host, 'New thing')).toHaveLength(1);
  });

  it('reads the result of a change out, also while a closing drawer hides the page', async () => {
    page = await mount(
      <StaffPage title="Things" intro="" permission="tenants.read" said="It is saved.">
        {null}
      </StaffPage>,
    );
    const said = page.host.querySelector('[data-slot="page-said"]');
    expect(said?.getAttribute('role')).toBe('status');
    expect(said?.getAttribute('aria-live')).toBe('polite');
    expect(said?.textContent).toBe('It is saved.');
  });
});

describe('PageState', () => {
  type Rows = { rows: string[] };
  const draw = (query: Partial<Parameters<typeof PageState<Rows>>[0]['query']>) =>
    mount(
      <PageState<Rows>
        query={{ data: undefined, error: null, isError: false, refetch: () => {}, ...query }}
        loading="Loading the things"
        failed="The things could not be loaded."
        empty={(data) =>
          data.rows.length === 0
            ? {
                title: 'No thing yet',
                text: 'A thing does this.',
                action: { label: 'Make one', onSelect: sent },
              }
            : null
        }
      >
        {(data) => <p>{data.rows.join()}</p>}
      </PageState>,
    );

  it('names what is loading', async () => {
    page = await draw({});
    expect(page.host.querySelector('[role="status"]')?.textContent).toBe('Loading the things');
  });

  it('says that it failed and asks again; the focus does not fall off the page', async () => {
    const refetch = vi.fn();
    page = await draw({ isError: true, error: refusal('INTERNAL_SERVER_ERROR'), refetch });
    expect(page.host.querySelector('[role="alert"]')?.textContent).toContain(
      'The things could not be loaded.',
    );
    await click(button(page.host, tx('pageParts.retry')));
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(page.host.contains(document.activeElement)).toBe(true);
  });

  it('says "not allowed" when the server refuses the reading', async () => {
    page = await draw({ isError: true, error: refusal('FORBIDDEN') });
    expect(page.host.querySelector('[role="alert"]')?.textContent).toBe(tx('pageParts.notAllowed'));
    expect(page.host.querySelectorAll('button')).toHaveLength(0);
  });

  it('draws the empty state with its button, which is no primary one', async () => {
    sent.mockReset();
    page = await draw({ data: { rows: [] } });
    expect(page.host.textContent).toContain('No thing yet');
    expect(page.host.textContent).toContain('A thing does this.');
    const make = button(page.host, 'Make one');
    expect(make.dataset.variant).toBe('outline');
    await click(make);
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('keeps the data on screen when a later refresh fails', async () => {
    page = await draw({ data: { rows: ['one', 'two'] }, isError: true, error: refusal('X') });
    expect(page.host.textContent).toBe('one,two');
  });
});

describe('FormDrawer', () => {
  beforeEach(() => sent.mockReset());

  it('takes the focus to its first field and gives it back to the button that opened it', async () => {
    page = await mount(<Sample />);
    const opener = button(page.host, 'New thing');
    await click(opener);
    expect(dialog().textContent).toContain('A new thing');
    expect(document.activeElement).toBe(field(dialog(), 'Name'));
    await press('Escape');
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
  });

  it('works from the keyboard alone: open, fill in, save, back at the button', async () => {
    page = await mount(<Sample />);
    const opener = button(page.host, 'New thing');
    await tabTo(opener);
    await press('Enter');
    await type(field(dialog(), 'Name'), 'Bolt');
    await press('Tab');
    expect(document.activeElement).toBe(field(dialog(), 'Note'));
    await type(field(dialog(), 'Note'), 'small');
    await tabTo(button(dialog(), 'Save'));
    // The end of the drawer leads back to its start, never to the page behind it.
    await press('Tab');
    expect(document.activeElement).toBe(button(dialog(), tx('pageParts.closeForm')));
    await press('Tab');
    expect(document.activeElement).toBe(field(dialog(), 'Name'));
    await press('Enter');
    expect(sent.mock.calls).toEqual([[{ name: 'Bolt', note: 'small' }]]);
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
  });

  it('asks before Escape throws typed work away, and keeps it when the answer is no', async () => {
    page = await mount(<Sample />);
    const opener = button(page.host, 'New thing');
    await click(opener);
    const name = field(dialog(), 'Name');
    await type(name, 'Bolt');
    await press('Escape');
    expect(dialogs()).toBe(2);
    expect(dialog().textContent).toContain(tx('pageParts.discardTitle'));
    await click(button(dialog(), tx('pageParts.keepEditing')));
    expect(dialogs()).toBe(1);
    expect(name.value).toBe('Bolt');
    expect(document.activeElement).toBe(name);

    // Escape on the question itself answers "no" too.
    await press('Escape');
    expect(dialogs()).toBe(2);
    await press('Escape');
    expect(dialogs()).toBe(1);

    await click(button(dialog(), 'Cancel'));
    await click(button(dialog(), tx('pageParts.discard')));
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
    expect(sent).not.toHaveBeenCalled();
  });

  it('shows a refusal at its field, ties it to the field and takes the focus there', async () => {
    page = await mount(<Sample />);
    await click(button(page.host, 'New thing'));
    await type(field(dialog(), 'Name'), 'taken');
    await click(button(dialog(), 'Save'));
    const name = field(dialog(), 'Name');
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(refusalAt(name)).toBe('This name is taken.');
    expect(document.activeElement).toBe(name);
    expect(dialog().querySelector('[data-slot="form-problem"]')?.textContent).toBe(
      'Nothing was saved.',
    );
  });

  it('shows why nothing can be changed: fields disabled, no Save', async () => {
    page = await mount(<Sample readOnly="You may only read this." />);
    await click(button(page.host, 'New thing'));
    expect(dialog().textContent).toContain('You may only read this.');
    expect(field(dialog(), 'Name').matches('fieldset:disabled *')).toBe(true);
    expect(buttonsIn(dialog(), 'Save')).toHaveLength(0);
    await click(button(dialog(), 'Close'));
    expect(dialogs()).toBe(0);
  });

  it('raises its controls to 44 px below md, as the page and the question do', async () => {
    page = await mount(<Sample />);
    await click(button(page.host, 'New thing'));
    const raised = 'max-md:[&_select]:min-h-11';
    expect(page.host.querySelector('[data-slot="staff-page"]')?.classList).toContain(raised);
    expect(dialog().classList).toContain(raised);
    await type(field(dialog(), 'Name'), 'Bolt');
    await press('Escape');
    expect(dialog().classList).toContain(raised);
  });
});

describe('ConfirmDialog', () => {
  const confirmed = vi.fn();
  const closed = vi.fn();
  beforeEach(() => {
    confirmed.mockReset();
    closed.mockReset();
  });
  const draw = (reason?: string) =>
    mount(
      <ConfirmDialog
        open
        title="End it?"
        text="This cannot be undone."
        confirm="End it"
        {...(reason ? { reason } : {})}
        onConfirm={confirmed}
        onClose={closed}
      />,
    );

  it('asks without a reason: the answer is yes or no', async () => {
    page = await draw();
    expect(dialog().querySelectorAll('textarea')).toHaveLength(0);
    await click(button(dialog(), 'End it'));
    expect(confirmed.mock.calls).toEqual([['']]);
    await click(button(dialog(), 'Cancel'));
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('takes a reason of 1 to 500 characters, without the spaces around it', async () => {
    page = await draw('Reason');
    const reason = field(dialog(), 'Reason');
    const yes = button(dialog(), 'End it');
    expect(document.activeElement).toBe(reason);
    expect(yes.disabled).toBe(true);
    await type(reason, '   ');
    expect(yes.disabled).toBe(true);
    await type(reason, 'x'.repeat(REASON_MAX + 1));
    expect(yes.disabled).toBe(true);
    expect(refusalAt(reason)).toBe(tx('pageParts.issue.too_long'));
    await type(reason, ` ${'x'.repeat(REASON_MAX)} `);
    expect(refusalAt(reason)).toBeUndefined();
    await click(yes);
    await type(reason, 'y');
    await click(yes);
    expect(confirmed.mock.calls).toEqual([['x'.repeat(500)], ['y']]);
  });

  it('gives the focus to the title of the page when the button that opened it is gone', async () => {
    function Ending() {
      const [open, setOpen] = useState(false);
      const [ended, setEnded] = useState(false);
      return (
        <StaffPage title="Things" intro="" permission="tenants.read">
          {ended ? null : (
            <button type="button" onClick={() => setOpen(true)}>
              End
            </button>
          )}
          <ConfirmDialog
            open={open}
            title="End it?"
            text=""
            confirm="End it"
            onConfirm={() => {
              setEnded(true);
              setOpen(false);
            }}
            onClose={() => setOpen(false)}
          />
        </StaffPage>
      );
    }
    page = await mount(<Ending />);
    await click(button(page.host, 'End'));
    await click(button(dialog(), 'End it'));
    await settle();
    expect(document.activeElement).toBe(page.host.querySelector('h1'));
  });
});

it('TableBox scrolls in itself, has a name and is reachable by keyboard', async () => {
  page = await mount(
    <TableBox label="Things">
      <Table>
        <TableBody>
          <TableRow>
            <TableCell>One</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </TableBox>,
  );
  const box = page.host.querySelector('[data-slot="table-box"]') as HTMLElement;
  expect(box.getAttribute('aria-label')).toBe('Things');
  expect(box.tabIndex).toBe(0);
  expect(box.className).toContain('overflow-x-auto');
});

describe('issueText and the newest values', () => {
  const words = (keys: string[] | null | undefined) => (keys ? keys[0] : keys);

  it('gives each field its first issue; an item of a list belongs to the list', () => {
    const { fields, problem } = issueText(
      'policiesPage',
      refusal('VALIDATION', {
        issues: [
          { path: 'name', code: 'required' },
          { path: 'reminderDays.2', code: 'out_of_range' },
          { path: 'reminderDays.4', code: 'too_many' },
        ],
      }),
    );
    expect(Object.keys(fields)).toEqual(['name', 'reminderDays']);
    expect(words(fields.reminderDays)).toBe('policiesPage.issue.reminderDays.out_of_range');
    expect(fields.name).toContain('pageParts.issue.required');
    expect(words(problem)).toBe('pageParts.issue.check');
  });

  it('gives the reason of a conflict, and says that nothing was saved for the rest', () => {
    expect(words(issueText('x', refusal('CONFLICT', { reason: 'stale' })).problem)).toBe(
      'x.issue.stale',
    );
    expect(words(issueText('x', refusal('FORBIDDEN')).problem)).toBe('x.issue.forbidden');
    const lost = issueText('x', new Error('no connection'));
    expect(lost.fields).toEqual({});
    expect(lost.problem?.at(-1)).toBe('pageParts.issue.unknown');
  });

  it('keeps what was typed and takes the newest of every other field', () => {
    const opened = { a: '1', b: '2', list: ['x'] };
    const typed = { ...opened, a: '9' };
    const newest = { a: '5', b: '6', list: ['x', 'y'] };
    expect(changedFields(typed, opened)).toEqual(['a']);
    expect(mergeNewest(typed, opened, newest)).toEqual({ a: '9', b: '6', list: ['x', 'y'] });
  });
});
