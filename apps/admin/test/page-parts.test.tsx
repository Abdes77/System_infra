// The parts of the staff pages (`src/views/page-parts.tsx`): the page head with one main button and
// its states, the drawer (focus in and out, the whole form by keyboard, typed work is not thrown
// away unasked), the question with a reason, the table's box, and the words for a refusal.
import { Input, Table, TableBody, TableCell, TableRow } from '@erp/ui';
import { useMutation } from '@tanstack/react-query';
import { act, useEffect, useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accessProblems,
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
  ProblemText,
  REASON_MAX,
  StaffPage,
  TableBox,
  TOUCH,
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

/** Lets more time go by than a page takes to begin a slow call. */
const longWait = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1_100));
  });

/** Clicks twice before React or the page can answer the first click. */
const twice = async (el: HTMLElement) => {
  await act(async () => {
    el.click();
    el.click();
  });
  await settle();
};

/** As a browser does and happy-dom does not: what closes stays drawn while it fades out. */
async function whileFading(run: () => Promise<void>): Promise<void> {
  const drawn = window.getComputedStyle.bind(window);
  const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (el, pseudo) =>
      new Proxy(drawn(el, pseudo), {
        get: (of, key) => {
          if (key !== 'animationName') return Reflect.get(of, key, of);
          return el.getAttribute('data-state') === 'closed' ? 'exit' : 'enter';
        },
      }),
  );
  try {
    await run();
  } finally {
    spy.mockRestore();
  }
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
  const draw = (
    query: Partial<Parameters<typeof PageState<Rows>>[0]['query']>,
    ownNotice?: boolean,
  ) =>
    mount(
      <PageState<Rows>
        {...(ownNotice === undefined ? {} : { ownNotice })}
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

  it('keeps the data on screen when a later refresh fails, says so and asks again', async () => {
    const refetch = vi.fn();
    const data = { rows: ['one', 'two'] };
    page = await draw({ data, isError: true, error: refusal('X'), refetch });
    expect(page.host.textContent).toContain('one,two');
    const said = page.host.querySelector('[role="alert"]');
    expect(said?.textContent).toContain(tx('pageParts.refreshFailed'));
    await click(button(page.host, tx('pageParts.retry')));
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(page.host.contains(document.activeElement)).toBe(true);
  });

  it('takes the old data away when the server now refuses the reading', async () => {
    page = await draw({ data: { rows: ['one'] }, isError: true, error: refusal('FORBIDDEN') });
    expect(page.host.textContent).toBe(tx('pageParts.notAllowed'));
  });

  it('leaves the words to children that say it themselves, not to an empty state', async () => {
    const failed = { isError: true, error: refusal('X') };
    page = await draw({ ...failed, data: { rows: ['one'] } }, true);
    expect(page.host.textContent).toBe('one');
    await page.unmount();
    page = await draw({ ...failed, data: { rows: [] } }, true);
    expect(page.host.textContent).toContain('No thing yet');
    expect(page.host.textContent).toContain(tx('pageParts.refreshFailed'));
    await page.unmount();
    page = await draw(
      { data: { rows: ['one'] }, isError: true, error: refusal('FORBIDDEN') },
      true,
    );
    expect(page.host.textContent).toBe(tx('pageParts.notAllowed'));
  });

  it('says nothing beside data that is fresh', async () => {
    page = await draw({ data: { rows: ['one', 'two'] } });
    expect(page.host.textContent).toBe('one,two');
  });
});

describe('FormDrawer', () => {
  beforeEach(() => {
    sent.mockReset();
  });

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

  it('gives the focus to the title when the click that opened it did not focus its button', async () => {
    page = await mount(<Sample />);
    // As Safari does: the click alone, no focus.
    const opener = button(page.host, 'New thing');
    await act(async () => opener.click());
    await settle();
    expect(document.activeElement).toBe(field(dialog(), 'Name'));
    await press('Escape');
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(page.host.querySelector('h1'));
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

  it('sends once, however often Save is clicked in one turn', async () => {
    page = await mount(<Sample />);
    await click(button(page.host, 'New thing'));
    await type(field(dialog(), 'Name'), 'Bolt');
    await twice(button(dialog(), 'Save'));
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('sends nothing and asks nothing more while a saved drawer fades out', async () => {
    await whileFading(async () => {
      page = await mount(<Sample />);
      await click(button(page.host, 'New thing'));
      await type(field(dialog(), 'Name'), 'Bolt');
      await click(button(dialog(), 'Save'));
      expect(dialogs()).toBe(1);
      expect(dialog().dataset.state).toBe('closed');
      await click(button(dialog(), 'Save'));
      expect(sent).toHaveBeenCalledTimes(1);
      await click(button(dialog(), 'Cancel'));
      expect(dialogs()).toBe(1);
    });
  });

  it('can be sent again after a refusal, once for two clicks', async () => {
    page = await mount(<Sample />);
    await click(button(page.host, 'New thing'));
    await type(field(dialog(), 'Name'), 'taken');
    await click(button(dialog(), 'Save'));
    await twice(button(dialog(), 'Save'));
    expect(sent).toHaveBeenCalledTimes(2);
    await type(field(dialog(), 'Name'), 'free');
    await click(button(dialog(), 'Save'));
    expect(sent).toHaveBeenCalledTimes(3);
    expect(dialogs()).toBe(0);
  });

  /** A drawer whose page refuses the form itself: nothing is sent, so `busy` never comes. */
  function Unsent() {
    const [name, setName] = useState('');
    return (
      <FormDrawer open title="T" dirty={false} busy={false} onSubmit={sent} onClose={() => {}}>
        <Field id="unsent-name" label="Name">
          {(control) => (
            <Input {...control} value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
      </FormDrawer>
    );
  }

  it('waits for a call that begins late, however late, until something else is typed', async () => {
    page = await mount(<Unsent />);
    await twice(button(dialog(), 'Save'));
    // Nothing says that the page is busy; a clock must not take that for "nothing was sent".
    await longWait();
    await click(button(dialog(), 'Save'));
    expect(sent).toHaveBeenCalledTimes(1);
    await type(field(dialog(), 'Name'), 'x');
    await twice(button(dialog(), 'Save'));
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it('is busy while the promise of its page runs, and free after it', async () => {
    let end = () => {};
    sent.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          end = resolve;
        }),
    );
    page = await mount(<Unsent />);
    const fields = () => dialog().querySelector('fieldset') as HTMLFieldSetElement;
    await click(button(dialog(), 'Save'));
    expect(fields().disabled).toBe(true);
    await longWait();
    await click(button(dialog(), 'Save'));
    await press('Escape');
    expect(sent).toHaveBeenCalledTimes(1);
    expect(button(dialog(), 'Save').getAttribute('aria-busy')).toBe('true');
    await act(async () => end());
    await settle();
    expect(fields().disabled).toBe(false);
    await click(button(dialog(), 'Save'));
    expect(sent).toHaveBeenCalledTimes(2);
  });

  /** A drawer that a test drives: `drive` sets its props. */
  let drive: (props: { busy?: boolean; problem?: string; error?: string }) => Promise<void>;
  function Driven() {
    const [props, setProps] = useState<{ busy?: boolean; problem?: string; error?: string }>({});
    drive = async (next) => {
      await act(async () => setProps(next));
      await settle();
    };
    return (
      <FormDrawer
        open
        title="T"
        dirty={false}
        busy={props.busy ?? false}
        problem={props.problem}
        onSubmit={sent}
        onClose={() => {}}
      >
        <Field id="driven-name" label="Name" error={props.error}>
          {(control) => <Input {...control} />}
        </Field>
        <Field id="driven-note" label="Note">
          {(control) => <Input {...control} />}
        </Field>
      </FormDrawer>
    );
  }

  it('brings the refused field into view with the message below it', async () => {
    page = await mount(<Driven />);
    const into = vi.fn<(this: Element, options: unknown) => void>();
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = into as never;
    try {
      await tabTo(field(dialog(), 'Note'));
      await press('Enter');
      await drive({ busy: true });
      await drive({ problem: 'Nothing was saved.', error: 'Too long.' });
      expect(document.activeElement).toBe(field(dialog(), 'Name'));
      const shown = into.mock.contexts.at(-1);
      expect(shown?.textContent).toContain('Too long.');
      expect(shown?.contains(field(dialog(), 'Name'))).toBe(true);
    } finally {
      Element.prototype.scrollIntoView = before;
    }
  });

  it('disables its fields while it saves, and gives the focus back to the field after it', async () => {
    page = await mount(<Driven />);
    const note = field(dialog(), 'Note');
    await tabTo(note);
    await press('Enter');
    await drive({ busy: true });
    expect(sent).toHaveBeenCalledTimes(1);
    for (const name of ['Name', 'Note']) {
      expect(field(dialog(), name).matches(':disabled, fieldset:disabled *'), name).toBe(true);
    }
    expect(document.activeElement).toBe(button(dialog(), 'Save'));
    await drive({ problem: 'Nothing was saved.' });
    expect(note.matches('fieldset:disabled *')).toBe(false);
    expect(document.activeElement).toBe(note);
  });

  it('a field that turns invalid after the save, while somebody types elsewhere, takes no focus', async () => {
    page = await mount(<Driven />);
    await click(button(dialog(), 'Save'));
    await drive({ busy: true });
    await drive({ problem: 'Nothing was saved.' });
    const note = field(dialog(), 'Note');
    await act(async () => note.focus());
    await drive({ problem: 'Nothing was saved.', error: 'Too short.' });
    expect(document.activeElement).toBe(note);
    // A field refused by the next save takes it.
    await click(button(dialog(), 'Save'));
    await drive({ busy: true });
    await drive({ error: 'Taken.' });
    expect(document.activeElement).toBe(field(dialog(), 'Name'));
  });

  it('says what the whole form was refused for at its top', async () => {
    page = await mount(<Driven />);
    await drive({ problem: 'Nothing was saved.' });
    const problem = dialog().querySelector('[data-slot="form-problem"]') as Element;
    const first = field(dialog(), 'Name');
    expect(problem.compareDocumentPosition(first)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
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
    // A switch, checkbox or radio button keeps its shape: its `label` is the 44 px.
    expect(TOUCH).toContain(':not([role=switch]):not([role=checkbox]):not([role=radio])]');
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

  it('is centred right to left too, and scrolls in itself when it is higher than the window', async () => {
    page = await draw();
    // The shared part shifts by half its width towards the left, whatever the direction.
    expect(dialog().classList).toContain('translate-x-[-50%]');
    expect(dialog().classList).toContain('rtl:translate-x-[50%]');
    expect(dialog().classList).toContain('overflow-y-auto');
  });

  /** A question that a test drives; it starts open. */
  let drive: (props: { open?: boolean; busy?: boolean; problem?: string }) => Promise<void>;
  function Driven({ reason }: { reason?: string }) {
    const [props, setProps] = useState<{ open?: boolean; busy?: boolean; problem?: string }>({});
    drive = async (next) => {
      await act(async () => setProps(next));
      await settle();
    };
    return (
      <ConfirmDialog
        open={props.open ?? true}
        title="End it?"
        text=""
        confirm="End it"
        busy={props.busy ?? false}
        problem={props.problem}
        {...(reason ? { reason } : {})}
        onConfirm={confirmed}
        onClose={closed}
      />
    );
  }

  it('takes one answer for two clicks in one turn, and another one after a refusal', async () => {
    page = await mount(<Driven />);
    await twice(button(dialog(), 'End it'));
    expect(confirmed).toHaveBeenCalledTimes(1);
    await drive({ busy: true });
    await click(button(dialog(), 'End it'));
    expect(confirmed).toHaveBeenCalledTimes(1);
    await drive({ problem: 'It was not ended.' });
    await twice(button(dialog(), 'End it'));
    expect(confirmed).toHaveBeenCalledTimes(2);
  });

  it('takes another answer at once when the page itself refused the first', async () => {
    page = await mount(<Driven />);
    await click(button(dialog(), 'End it'));
    await drive({ problem: 'Choose a customer first.' });
    await click(button(dialog(), 'End it'));
    expect(confirmed).toHaveBeenCalledTimes(2);
  });

  it('takes another answer after a second refusal that says the same', async () => {
    const problem = 'It was not ended.';
    page = await mount(<Driven />);
    await drive({ problem });
    for (const times of [1, 2, 3]) {
      await click(button(dialog(), 'End it'));
      expect(confirmed).toHaveBeenCalledTimes(times);
      await drive({ problem, busy: true });
      await drive({ problem });
    }
  });

  it('takes another answer when the page refuses it with the same words and is never busy', async () => {
    page = await mount(<Driven />);
    await drive({ problem: 'Choose a customer first.' });
    await twice(button(dialog(), 'End it'));
    expect(confirmed).toHaveBeenCalledTimes(1);
    await click(button(dialog(), 'End it'));
    expect(confirmed).toHaveBeenCalledTimes(2);
  });

  it('waits for a call that begins late, until it is opened again', async () => {
    page = await mount(<Driven />);
    await click(button(dialog(), 'End it'));
    await longWait();
    await click(button(dialog(), 'End it'));
    expect(confirmed).toHaveBeenCalledTimes(1);
    await drive({ open: false });
    await drive({ open: true });
    await click(button(dialog(), 'End it'));
    expect(confirmed).toHaveBeenCalledTimes(2);
  });

  it('a page that reads something before its call: one call, no gap between the two', async () => {
    const call = vi.fn(() => new Promise<void>(() => {}));
    const reads: (() => void)[] = [];
    const seen: boolean[] = [];
    function Reads() {
      const change = useMutation({ mutationFn: call });
      return (
        <ConfirmDialog
          open
          title="End it?"
          text=""
          confirm="End it"
          busy={change.isPending}
          onConfirm={async () => {
            await new Promise<void>((resolve) => {
              reads.push(resolve);
            });
            change.mutate();
          }}
          onClose={closed}
        />
      );
    }
    page = await mount(<Reads />);
    const yes = button(dialog(), 'End it');
    const watch = new MutationObserver(() => seen.push(yes.getAttribute('aria-busy') === 'true'));
    watch.observe(yes, { attributes: true, attributeFilter: ['aria-busy'] });
    await twice(yes);
    await longWait();
    await click(yes);
    expect(reads).toHaveLength(1);
    await act(async () => reads[0]?.());
    await twice(yes);
    await longWait();
    watch.disconnect();
    expect(call).toHaveBeenCalledTimes(1);
    expect(reads).toHaveLength(1);
    // Busy from the click on, and never free in between.
    expect(seen).toEqual([true]);
  });

  it('takes another answer when something in it is chosen', async () => {
    page = await mount(
      <ConfirmDialog
        open
        title="End it?"
        text=""
        confirm="End it"
        onConfirm={confirmed}
        onClose={closed}
      >
        <button type="button" role="switch" aria-checked={false} aria-label="Now" />
      </ConfirmDialog>,
    );
    await twice(button(dialog(), 'End it'));
    expect(confirmed).toHaveBeenCalledTimes(1);
    await click(dialog().querySelector('[role="switch"]') as HTMLElement);
    await click(button(dialog(), 'End it'));
    expect(confirmed).toHaveBeenCalledTimes(2);
  });

  it('takes no answer while it fades out', async () => {
    await whileFading(async () => {
      page = await mount(<Driven />);
      await click(button(dialog(), 'End it'));
      await drive({ busy: true });
      await drive({ open: false });
      expect(dialogs()).toBe(1);
      expect(dialog().dataset.state).toBe('closed');
      await click(button(dialog(), 'End it'));
      expect(confirmed).toHaveBeenCalledTimes(1);
    });
  });

  it('holds the reason still while the change runs', async () => {
    page = await mount(<Driven reason="Reason" />);
    await type(field(dialog(), 'Reason'), 'Too late');
    await click(button(dialog(), 'End it'));
    await drive({ busy: true });
    expect(field(dialog(), 'Reason').disabled).toBe(true);
    await drive({ problem: 'It was not ended.' });
    expect(field(dialog(), 'Reason').disabled).toBe(false);
    expect(field(dialog(), 'Reason').value).toBe('Too late');
  });

  it('draws what a page asks for in it, disabled while busy, and can hold the answer back', async () => {
    const question = (over: { busy?: boolean; confirmDisabled?: boolean }) =>
      mount(
        <ConfirmDialog
          open
          title="End it?"
          text=""
          confirm="End it"
          destructive
          {...over}
          onConfirm={confirmed}
          onClose={closed}
        >
          <input aria-label="Until" />
        </ConfirmDialog>,
      );
    const until = () => dialog().querySelector('[aria-label="Until"]') as Element;
    page = await question({ confirmDisabled: true });
    expect(button(dialog(), 'End it').disabled).toBe(true);
    expect(button(dialog(), 'End it').dataset.variant).toBe('destructive');
    expect(until().matches('fieldset:disabled *')).toBe(false);
    await page.unmount();
    page = await question({ busy: true });
    expect(until().matches('fieldset:disabled *')).toBe(true);
  });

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

describe('the focus after a dialog', () => {
  it('stays on the field that was refused in the moment the question closed', async () => {
    function Refused() {
      const [open, setOpen] = useState(false);
      const [refused, setRefused] = useState(false);
      const input = useRef<HTMLInputElement>(null);
      useEffect(() => {
        if (refused) input.current?.focus();
      }, [refused]);
      return (
        <>
          <Input ref={input} aria-label="Days" aria-invalid={refused || undefined} />
          <button type="button" onClick={() => setOpen(true)}>
            Ask
          </button>
          <ConfirmDialog
            open={open}
            title="Publish?"
            text=""
            confirm="Yes"
            onConfirm={() => {
              setOpen(false);
              setRefused(true);
            }}
            onClose={() => setOpen(false)}
          />
        </>
      );
    }
    page = await mount(<Refused />);
    await click(button(page.host, 'Ask'));
    await click(button(dialog(), 'Yes'));
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(page.host.querySelector('input'));
  });

  /** A page with a row whose button opens a question; a test drives what becomes of the button. */
  let drive: (row: 'there' | 'disabled' | 'gone') => Promise<void>;
  function Row({ staffPage, onYes }: { staffPage: boolean; onYes?: 'disabled' | 'gone' }) {
    const [open, setOpen] = useState(false);
    const [row, setRow] = useState<'there' | 'disabled' | 'gone'>('there');
    drive = async (next) => {
      await act(async () => setRow(next));
      await settle();
    };
    const content = (
      <>
        {row === 'gone' ? null : (
          <button type="button" disabled={row === 'disabled'} onClick={() => setOpen(true)}>
            End
          </button>
        )}
        <button type="button">Other</button>
        <ConfirmDialog
          open={open}
          title="End it?"
          text=""
          confirm="End it"
          onConfirm={() => {
            if (onYes) setRow(onYes);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      </>
    );
    if (staffPage) {
      return (
        <StaffPage title="Things" intro="" permission="tenants.read">
          {content}
        </StaffPage>
      );
    }
    return (
      <main>
        <h1>A plain page</h1>
        {content}
      </main>
    );
  }
  const answer = async (staffPage: boolean, onYes?: 'disabled' | 'gone') => {
    page = await mount(<Row staffPage={staffPage} {...(onYes ? { onYes } : {})} />);
    await click(button(page.host, 'End'));
    await click(button(dialog(), 'End it'));
    expect(dialogs()).toBe(0);
    return page.host.querySelector('h1');
  };

  it.each([
    ['gone', true],
    ['disabled', true],
    ['gone', false],
    ['disabled', false],
  ] as const)(
    'goes to the title when the button is %s at closing (StaffPage: %s)',
    async (row, staff) => {
      const title = await answer(staff, row);
      expect(title).not.toBeNull();
      expect(document.activeElement).toBe(title);
    },
  );

  it.each([
    ['gone', true],
    ['disabled', true],
    ['gone', false],
    ['disabled', false],
  ] as const)(
    'goes to the title when the button is %s a moment later (StaffPage: %s)',
    async (row, staff) => {
      const title = await answer(staff);
      expect((document.activeElement as HTMLElement).textContent).toBe('End');
      await drive(row);
      expect(document.activeElement).toBe(title);
    },
  );

  it('leaves whoever has gone on alone when the button goes away', async () => {
    await answer(true);
    const other = button((page as NonNullable<typeof page>).host, 'Other');
    await act(async () => other.focus());
    await drive('gone');
    expect(document.activeElement).toBe(other);
  });

  it('stays at the field that got it while the question closed, as one that was refused', async () => {
    function Refused() {
      const [state, setState] = useState<'before' | 'asked' | 'refused'>('before');
      const input = useRef<HTMLInputElement>(null);
      useEffect(() => {
        if (state === 'refused') input.current?.focus();
      }, [state]);
      return (
        <StaffPage title="Things" intro="" permission="tenants.read">
          <input ref={input} aria-label="Code" />
          <button type="button" onClick={() => setState('asked')}>
            Publish
          </button>
          <ConfirmDialog
            open={state === 'asked'}
            title="Publish it?"
            text=""
            confirm="Yes"
            onConfirm={() => setState('refused')}
            onClose={() => setState('before')}
          />
        </StaffPage>
      );
    }
    page = await mount(<Refused />);
    await click(button(page.host, 'Publish'));
    await click(button(dialog(), 'Yes'));
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(page.host.querySelector('[aria-label="Code"]'));
  });

  it('stays in the drawer when the button in it that opened the question is gone', async () => {
    function InDrawer() {
      const [open, setOpen] = useState(false);
      const [gone, setGone] = useState(false);
      return (
        <StaffPage title="Things" intro="" permission="tenants.read">
          <FormDrawer open title="T" dirty={false} busy={false} onSubmit={sent} onClose={() => {}}>
            {gone ? null : (
              <button type="button" onClick={() => setOpen(true)}>
                Take off
              </button>
            )}
          </FormDrawer>
          <ConfirmDialog
            open={open}
            title="Take it off?"
            text=""
            confirm="Yes"
            onConfirm={() => {
              setGone(true);
              setOpen(false);
            }}
            onClose={() => setOpen(false)}
          />
        </StaffPage>
      );
    }
    page = await mount(<InDrawer />);
    await click(button(dialog(), 'Take off'));
    await click(button(dialog(), 'Yes'));
    expect(dialogs()).toBe(1);
    expect(dialog().contains(document.activeElement)).toBe(true);
  });
});

describe('accessProblems', () => {
  const none = () => {};

  it('finds nothing in the drawer, also with a refusal, nor in the "throw away" question', async () => {
    page = await mount(<Sample />);
    expect(accessProblems(page.host)).toEqual([]);
    await click(button(page.host, 'New thing'));
    expect(accessProblems(dialog())).toEqual([]);
    await type(field(dialog(), 'Name'), 'taken');
    await click(button(dialog(), 'Save'));
    expect(refusalAt(field(dialog(), 'Name'))).toBeDefined();
    expect(accessProblems(dialog())).toEqual([]);
    await press('Escape');
    expect(dialog().textContent).toContain(tx('pageParts.discardTitle'));
    expect(accessProblems(dialog())).toEqual([]);
  });

  it.each([
    ['without a reason', undefined],
    ['with a reason', 'Reason'],
  ])('finds nothing in the question %s', async (_name, reason) => {
    page = await mount(
      <ConfirmDialog
        open
        title="End it?"
        text="This cannot be undone."
        confirm="End it"
        problem="It was not ended."
        {...(reason ? { reason } : {})}
        onConfirm={none}
        onClose={none}
      />,
    );
    expect(accessProblems(dialog())).toEqual([]);
    if (!reason) return;
    await type(field(dialog(), reason), 'x'.repeat(REASON_MAX + 1));
    expect(refusalAt(field(dialog(), reason))).toBeDefined();
    expect(accessProblems(dialog())).toEqual([]);
  });

  const head = '<thead><tr><th>Name</th></tr></thead>';
  it.each([
    [
      'a button without a name',
      '<button><svg aria-hidden="true"></svg></button>',
      'a control without',
    ],
    ['a field with a placeholder only', '<input placeholder="Name">', 'a control without a name'],
    ['a dialog without a name', '<div role="dialog">Text</div>', 'a dialog without a name'],
    ['an id that stands twice', '<p id="a"></p><p id="a"></p>', 'an id that stands twice'],
    ['a label that is not there', '<p aria-labelledby="gone"></p>', 'aria-labelledby points at'],
    ['a help that is not there', '<p aria-describedby="gone"></p>', 'aria-describedby points at'],
    [
      'a refused field that does not say why',
      '<input aria-label="A" aria-invalid="true" aria-describedby="h"><p id="h">Help</p>',
      'a refused control without its refusal',
    ],
    ['a table without column headers', '<table><tr><td>1</td></tr></table>', 'a table without'],
    ['a picture without alt', '<img src="a.png">', 'a picture without alt'],
    ['a positive tabindex', '<p tabindex="2"></p>', 'a positive tabindex'],
  ])('finds %s', async (_name, html, problem) => {
    page = await mount(null);
    page.host.innerHTML = html;
    const found = accessProblems(page.host);
    expect(found.length).toBeGreaterThan(0);
    for (const text of found) expect(text).toContain(problem);
  });

  it('takes every right way to give a name', async () => {
    page = await mount(null);
    page.host.innerHTML = `
      <button>Save</button><button aria-label="Close"></button><a href="/x"><img alt="Home"></a>
      <label for="n">Name</label><input id="n"><label><input type="radio"> All</label>
      <h2 id="t">Title</h2><div role="dialog" aria-labelledby="t"></div>
      <img alt=""><input type="hidden"><p tabindex="0"></p>
      <span aria-hidden="true"><input type="checkbox"></span><table>${head}</table>`;
    expect(accessProblems(page.host)).toEqual([]);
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

it('a wide TableBox stacks its rows on a phone; any other keeps its columns', async () => {
  const table = (
    <Table>
      <TableBody>
        <TableRow>
          <TableCell data-label="State">One</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
  page = await mount(
    <>
      <TableBox label="Wide" wide>
        {table}
      </TableBox>
      <TableBox label="Plain">{table}</TableBox>
    </>,
  );
  const [wide, plain] = [...page.host.querySelectorAll('[data-slot="table-box"]')];
  expect(wide?.className).toContain('max-md:[&_tbody_tr]:flex-col');
  expect(wide?.className).toContain('before:content-[attr(data-label)]');
  expect(plain?.className).not.toContain('max-md:');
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

  it('says for the whole form what belongs to no field that is drawn', async () => {
    const answer = refusal('VALIDATION', {
      issues: [
        { path: '', code: 'stale' },
        { path: 'version', code: 'out_of_range' },
        { path: 'version', code: 'out_of_range' },
        { path: 'name', code: 'required' },
      ],
    });
    const issue = issueText('policiesPage', answer, ['name', 'key']);
    expect(Object.keys(issue.fields)).toEqual(['name']);
    page = await mount(<ProblemText issue={issue} />);
    expect([...page.host.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      tx('pageParts.issue.stale'),
      tx('pageParts.issue.out_of_range'),
      tx('pageParts.issue.check'),
    ]);
    // Without the list of fields only an empty path is known to have no place.
    const blind = issueText('policiesPage', answer);
    expect(Object.keys(blind.fields)).toEqual(['version', 'name']);
    expect(blind.problem).toContain('pageParts.issue.stale');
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
    expect(mergeNewest(typed, typed, newest, ['a'])).toEqual({ a: '9', b: '6', list: ['x', 'y'] });
  });
});
