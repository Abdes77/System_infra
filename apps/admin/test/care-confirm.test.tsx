// The question before a change at customers (`ConfirmCare`), the three additions to
// `ConfirmDialog` and the export of `TOUCH` that it and the care pages need, and the faked staff
// API of `care-support.tsx`.
import { act, type ComponentProps, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmCare } from '../src/views/care/confirm';
import { ConfirmDialog, TOUCH } from '../src/views/page-parts';
import {
  after,
  button,
  click,
  dialog,
  dialogs,
  endCase,
  field,
  gate,
  loadStaff,
  mount,
  refusal,
  refusalAt,
  renderStaff,
  staffApi,
  tx,
  type,
} from './care-support';

vi.mock('@orpc/client', async () => (await import('./care-support')).orpcMock);

let page: { unmount: () => Promise<void> } | null = null;

// Loading the console takes seconds on a cold start; they are not the first case's.
await loadStaff('/staff/roles');

afterEach(async () => {
  await endCase();
  page = null;
});

const names = (count: number) => Array.from({ length: count }, (_, i) => `Customer ${i + 1} Ltd`);

type Props = ComponentProps<typeof ConfirmCare>;

const confirmed = vi.fn();
let set: (next: Partial<Props>) => void = () => {};

/** `ConfirmCare` as a page holds it; `set` changes what the page hands in. */
function Asking(first: Partial<Props>) {
  const [props, setProps] = useState<Partial<Props>>({});
  set = (next) => setProps((now) => ({ ...now, ...next }));
  return (
    <ConfirmCare
      open
      title="Pause the upgrade?"
      subject="Field service, version 3"
      confirm="Pause"
      busy={false}
      onConfirm={confirmed}
      onClose={() => set({ open: false })}
      {...first}
      {...props}
    />
  );
}

async function ask(props: Partial<Props> = {}) {
  confirmed.mockReset();
  page = await mount(<Asking {...props} />);
}

async function change(next: Partial<Props>) {
  await act(async () => set(next));
}

/** Two clicks before React draws anything again. */
async function twice(el: HTMLElement) {
  await act(async () => {
    el.click();
    el.click();
  });
}

const why = { label: 'Why?', min: 5, max: 200 };
const yes = () => button(dialog(), 'Pause');
const listed = () => [...dialog().querySelectorAll('li')].map((li) => li.textContent);

describe('ConfirmCare', () => {
  it('keeps the subject and the names of the customers on screen', async () => {
    await ask({ names: ['Globex Holdings', 'Initech', 'Initech'], reason: why });
    const described = document.getElementById(dialog().getAttribute('aria-describedby') ?? '');
    expect(described?.textContent).toBe('Field service, version 3');
    expect(listed()).toEqual(['Globex Holdings', 'Initech', 'Initech']);
    const list = dialog().querySelector('ul');
    expect(list?.getAttribute('aria-label')).toBe(tx('care.names'));
    expect(list?.closest('p, .sr-only, [hidden], [aria-hidden="true"]')).toBeNull();
  });

  it.each([
    [0, 0, 0],
    [10, 10, 0],
    [250, 10, 240],
  ])('of %i customers names %i and counts %i', async (all, shown, others) => {
    await ask({ names: names(all) });
    expect(listed()).toEqual(names(shown));
    const counted = dialog().querySelector('[data-slot="care-names"] p')?.textContent;
    expect(counted).toBe(others ? tx('care.more', { count: others }) : undefined);
    expect(dialog().querySelector('[data-slot="care-names"]') !== null).toBe(all > 0);
  });

  it('adds what the page counted beyond the names it hands in', async () => {
    await ask({ names: names(12), more: 30 });
    expect(dialog().textContent).toContain(tx('care.more', { count: 32 }));
  });

  it('refuses a reason that the page does not take, at its field', async () => {
    await ask({
      reason: { ...why, refuse: (is) => (is === 'errors' ? 'Not this word' : undefined) },
    });
    const reason = field(dialog(), 'Why?');
    await type(reason, ' errors ');
    expect(refusalAt(reason)).toBe('Not this word');
    expect(yes().disabled).toBe(true);
    await type(reason, 'errors in the mail');
    expect(refusalAt(reason)).toBeUndefined();
    await click(yes());
    expect(confirmed.mock.calls).toEqual([['errors in the mail']]);
  });

  it('takes a reason within its own bounds, without the spaces around it', async () => {
    await ask({ reason: why });
    const reason = field(dialog(), 'Why?');
    expect(document.activeElement).toBe(reason);
    expect(reason.getAttribute('aria-required')).toBe('true');
    expect(dialog().textContent).toContain(tx('care.reasonHelp', { min: 5, max: 200 }));
    expect(yes().disabled).toBe(true);
    expect(refusalAt(reason)).toBeUndefined();
    await type(reason, '  four   ');
    expect(yes().disabled).toBe(true);
    expect(refusalAt(reason)).toBe(tx('care.tooShort', { count: 5 }));
    await type(reason, 'x'.repeat(201));
    expect(yes().disabled).toBe(true);
    expect(refusalAt(reason)).toBe(tx('pageParts.issue.too_long'));
    await type(reason, ` ${'x'.repeat(200)} `);
    expect(refusalAt(reason)).toBeUndefined();
    await click(yes());
    expect(confirmed.mock.calls).toEqual([['x'.repeat(200)]]);
  });

  it('says beside the field what to write, tied to it, together with the bounds', async () => {
    await ask({ reason: { ...why, hint: 'No names, please.' } });
    const ids = field(dialog(), 'Why?').getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(ids)?.textContent).toBe(
      `No names, please. ${tx('care.reasonHelp', { min: 5, max: 200 })}`,
    );
  });

  it('shows the refusal of the server at the field, for the text that was sent alone', async () => {
    await ask({ reason: why });
    const reason = field(dialog(), 'Why?');
    await type(reason, 'Too many failures');
    await click(yes());
    await change({ busy: true });
    await change({ busy: false, reason: { ...why, problem: 'The server says no' } });
    expect(refusalAt(reason)).toBe('The server says no');
    expect(reason.getAttribute('aria-invalid')).toBe('true');
    expect(reason.value).toBe('Too many failures');
    await type(reason, 'Too many failures here');
    expect(refusalAt(reason)).toBeUndefined();
    await type(reason, 'four');
    expect(refusalAt(reason)).toBe(tx('care.tooShort', { count: 5 }));
    await type(reason, 'Too many failures');
    expect(refusalAt(reason)).toBe('The server says no');
    await click(yes());
    expect(confirmed).toHaveBeenCalledTimes(2);
    // Another question starts without it.
    await change({ open: false });
    await change({ open: true });
    expect(refusalAt(field(dialog(), 'Why?'))).toBeUndefined();
  });

  it('asks without a reason: no field, and the answer carries none', async () => {
    await ask();
    expect(dialog().querySelector('textarea')).toBeNull();
    await click(yes());
    expect(confirmed.mock.calls).toEqual([['']]);
  });

  it('is empty at a second opening', async () => {
    await ask({ reason: why });
    await type(field(dialog(), 'Why?'), 'Too many failures');
    await click(button(dialog(), 'Cancel'));
    expect(dialogs()).toBe(0);
    await change({ open: true });
    expect(field(dialog(), 'Why?').value).toBe('');
    expect(yes().disabled).toBe(true);
  });

  it('calls once for two clicks in one turn, and once more at the next question', async () => {
    await ask();
    await twice(yes());
    expect(confirmed).toHaveBeenCalledTimes(1);
    await click(yes());
    expect(confirmed).toHaveBeenCalledTimes(1);
    await change({ open: false });
    await change({ open: true });
    await twice(yes());
    expect(confirmed).toHaveBeenCalledTimes(2);
  });

  it('takes no answer while an answered question fades out', async () => {
    // happy-dom animates nothing; a browser keeps the closing dialog on screen for its fade.
    const drawn = window.getComputedStyle.bind(window);
    const fading = vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (el, pseudo) =>
        new Proxy(drawn(el, pseudo), {
          get: (of, key) =>
            key === 'animationName'
              ? el.getAttribute('data-state') === 'closed'
                ? 'exit'
                : 'enter'
              : Reflect.get(of, key, of),
        }),
    );
    try {
      await ask();
      await click(yes());
      await change({ busy: true });
      await change({ busy: false, open: false });
      expect(dialogs()).toBe(1);
      expect(dialog().dataset.state).toBe('closed');
      await click(yes());
      expect(confirmed).toHaveBeenCalledTimes(1);
    } finally {
      fading.mockRestore();
    }
  });

  it('holds still while busy, and can be asked again when that ends', async () => {
    await ask();
    await click(yes());
    await change({ busy: true });
    expect(yes().getAttribute('aria-busy')).toBe('true');
    await click(yes());
    await click(button(dialog(), 'Cancel'));
    expect(confirmed).toHaveBeenCalledTimes(1);
    expect(dialogs()).toBe(1);
    await change({ busy: false });
    await twice(yes());
    expect(confirmed).toHaveBeenCalledTimes(2);
  });

  it('says a problem, and can be asked again after it', async () => {
    await ask({ reason: why });
    await type(field(dialog(), 'Why?'), 'Too many failures');
    await click(yes());
    await change({ problem: 'Nothing was paused.' });
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe('Nothing was paused.');
    expect(field(dialog(), 'Why?').value).toBe('Too many failures');
    await twice(yes());
    expect(confirmed).toHaveBeenCalledTimes(2);
  });

  it('hands on its own words, what the page asks for, and that it destroys', async () => {
    await ask({
      cancel: 'Keep it',
      destructive: true,
      confirmDisabled: true,
      children: <p>Type the subdomain.</p>,
    });
    expect(dialog().textContent).toContain('Type the subdomain.');
    expect(button(dialog(), 'Keep it')).toBeDefined();
    expect(yes().dataset.variant).toBe('destructive');
    expect(yes().disabled).toBe(true);
    await change({ confirmDisabled: false });
    expect(yes().disabled).toBe(false);
  });
});

describe('the additions to the page parts', () => {
  const draw = (props: Partial<ComponentProps<typeof ConfirmDialog>>) =>
    mount(
      <ConfirmDialog
        open
        title="End it?"
        text="This cannot be undone."
        confirm="End it"
        onConfirm={() => {}}
        onClose={() => {}}
        {...props}
      />,
    );

  it('draws children between the text and the reason', async () => {
    page = await draw({ reason: 'Reason', children: <p data-slot="more">Two boxes</p> });
    const more = dialog().querySelector('[data-slot="more"]') as Element;
    const text = dialog().querySelector('[data-slot="dialog-description"]') as Element;
    const follows = (a: Element, b: Element) =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(text, more)).toBe(true);
    expect(follows(more, field(dialog(), 'Reason'))).toBe(true);
  });

  it('holds the answer back with confirmDisabled, also with a reason typed', async () => {
    page = await draw({ reason: 'Reason', confirmDisabled: true });
    await type(field(dialog(), 'Reason'), 'because');
    expect(button(dialog(), 'End it').disabled).toBe(true);
  });

  it('draws the answer as destructive, else as the main one', async () => {
    page = await draw({ destructive: true });
    expect(button(dialog(), 'End it').dataset.variant).toBe('destructive');
    await page.unmount();
    page = await draw({});
    expect(button(dialog(), 'End it').dataset.variant).toBe('default');
  });

  it('scrolls in itself when it is taller than the window', async () => {
    page = await draw({});
    expect(dialog().classList).toContain('max-h-[calc(100dvh-2rem)]');
    expect(dialog().classList).toContain('overflow-y-auto');
  });

  it('gives the pages that are no StaffPage the same 44 px', async () => {
    page = await draw({});
    const classes = TOUCH.split(' ');
    expect(classes.every((name) => name.endsWith('min-h-11'))).toBe(true);
    for (const name of classes) expect(dialog().classList).toContain(name);
  });
});

describe('care-support', () => {
  const roles = {
    roles: [
      {
        key: 'helpdesk',
        name: 'Help desk crew',
        description: '',
        permissions: [],
        version: 1,
        userCount: 0,
      },
    ],
    permissions: [],
  };

  it('draws a page of the console by its address and counts its calls', async () => {
    const staff = staffApi({ 'staffRoles.list': roles }, ['staff.manage']);
    const drawn = await renderStaff('/staff/roles');
    page = drawn;
    expect(drawn.router.state.location.pathname).toBe('/staff/roles');
    expect(drawn.host.textContent).toContain('Help desk crew');
    expect(staff.count('staffRoles.list')).toBe(1);
    expect(staff.inputs('staffRoles.list')).toEqual([undefined]);
    expect(staff.count('staff.me')).toBeGreaterThan(0);
  });

  it('keeps the inputs, and starts the next page with an empty cache', async () => {
    const staff = staffApi({
      'templates.get': (input: { templateId: string }) => ({
        id: input.templateId,
        key: 'field-service',
        name: 'Field service',
        latestVersion: 1,
        draftOpen: false,
      }),
      'templates.versions': { versions: [] },
    });
    const first = await renderStaff('/templates/tpl1');
    await first.unmount();
    page = await renderStaff('/templates/tpl1');
    expect(staff.inputs('templates.get')).toEqual([{ templateId: 'tpl1' }, { templateId: 'tpl1' }]);
  });

  it('lets a call fail', async () => {
    staffApi({ 'staffRoles.list': refusal('INTERNAL_SERVER_ERROR') }, ['staff.manage']);
    const drawn = await renderStaff('/staff/roles');
    page = drawn;
    expect(drawn.host.textContent).toContain(tx('rolesPage.failed'));
  });

  it('ends the session as the API link does when a call answers UNAUTHENTICATED', async () => {
    const staff = staffApi({}, ['staff.manage']);
    staff.answers['staffRoles.list'] = () => {
      // The session is gone: `staff.me` refuses from now on too.
      staff.answers['staff.me'] = refusal('UNAUTHENTICATED');
      return refusal('UNAUTHENTICATED');
    };
    const drawn = await renderStaff('/staff/roles');
    page = drawn;
    expect(drawn.router.state.location.pathname).toBe('/login');
  });

  it('holds an answer behind a gate until it is opened', async () => {
    const held = gate();
    const staff = staffApi({ 'staffRoles.list': after(held, roles) }, ['staff.manage']);
    const drawn = await renderStaff('/staff/roles');
    page = drawn;
    expect(staff.count('staffRoles.list')).toBe(1);
    expect(drawn.host.textContent).not.toContain('Help desk crew');
    await held.open();
    expect(drawn.host.textContent).toContain('Help desk crew');
  });
});
