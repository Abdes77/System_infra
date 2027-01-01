// The forms of the steps "e-mail", "notify" and "ask for approval": what is typed is exactly what
// the format takes, what is loaded is shown and left as it is, and the problems stand at their
// fields.
import type { Step, WorkflowBody } from '@erp/workflow';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Approval from '../../src/workflow-editor/steps/Approval.tsx';
import Email from '../../src/workflow-editor/steps/Email.tsx';
import Notify from '../../src/workflow-editor/steps/Notify.tsx';
import { click, setValue } from '../forms/helpers.tsx';
import { id, ON_DEAL, SALES } from './fixtures.ts';
import { typeFormula } from './formula.ts';
import {
  ALL_FEATURES,
  focused,
  memorySource,
  openMenu,
  openWorkflows,
  press,
  settle,
} from './helpers.tsx';
import {
  areas,
  bodyOf,
  control,
  group,
  invalid,
  S1,
  S2,
  type Shown,
  show,
  slot,
  valid,
  write,
} from './messages-harness.tsx';

let form: Pick<Shown, 'view'> | undefined;
afterEach(async () => {
  form?.view.unmount();
  form = undefined;
  await settle();
  document.body.innerHTML = '';
});

const ANNA = id(501);
const email: Step = { id: S1, type: 'email', to: [], subject: { en: 'S' }, body: { en: 'B' } };
const notify: Step = { id: S1, type: 'notify', to: {}, title: { en: 'T' } };
const approval: Step = {
  id: S1,
  type: 'approval',
  approvers: { roles: [SALES] },
  mode: 'any',
  title: { en: 'Ok?' },
};
const extra = <S extends Step>(step: S): S => ({ ...step, later: 'kept' }) as S;

const open = async (
  Form: typeof Email | typeof Notify | typeof Approval,
  step: Step,
  options: Parameters<typeof show>[2] = {},
  body: WorkflowBody = bodyOf(step),
) => {
  const shown = await show(Form as never, body, options);
  form = shown;
  return shown;
};
const addresses = (host: ParentNode) => [
  ...host.querySelectorAll<HTMLTextAreaElement>('[data-slot="address-row"] textarea'),
];
const addAddress = async (host: ParentNode) => {
  await click(slot(host, 'address-add'));
  await areas(host);
};

describe('Send an email', () => {
  it('writes exactly the addresses, the subject and the text', async () => {
    const f = await open(Email, email);
    await addAddress(f.host);
    await typeFormula(addresses(f.host)[0] as HTMLTextAreaElement, '"a@b.se"');
    await addAddress(f.host);
    await typeFormula(addresses(f.host)[1] as HTMLTextAreaElement, 'title');
    await write(f.host, 'Subject', 'New {{ title }}');
    await write(f.host, 'Text', 'Hello');
    const expected: Step = {
      ...email,
      to: [{ formula: '"a@b.se"' }, { formula: 'title' }],
      subject: { en: 'New {{ title }}' },
      body: { en: 'Hello' },
    } as Step;
    expect(f.now()).toEqual(expected);
    valid(bodyOf(email), expected);
    expect(slot(f.host, 'email-note')?.textContent).toBe(
      "It goes to addresses outside the workspace too, once per run, and counts against the day's limit of emails.",
    );
  });

  it('says whether it sends to unconfirmed addresses, and that a step from before does', async () => {
    const sends = (host: ParentNode) => {
      const at = host.querySelector<HTMLElement>('[role="switch"]') as HTMLElement;
      const said = host.querySelector(`[id="${at.getAttribute('aria-describedby')}"]`);
      return { at, on: at.getAttribute('aria-checked') === 'true', said: said?.textContent };
    };
    const older = await open(Email, email);
    expect(sends(older.host).on).toBe(true);
    expect(older.host.querySelector(`label[for="${sends(older.host).at.id}"]`)?.textContent).toBe(
      'Also send to unconfirmed addresses',
    );
    expect(sends(older.host).said).toMatch(/^This step was made before this setting/);
    expect(older.changes).toEqual([]);
    await click(sends(older.host).at);
    expect(older.now()).toEqual({ ...email, sendToUnconfirmed: false });
    expect(sends(older.host)).toMatchObject({ on: false });
    expect(sends(older.host).said).toMatch(/such an address gets nothing and the run says so/);
    await click(sends(older.host).at);
    expect(older.now()).toEqual({ ...email, sendToUnconfirmed: true });
    older.view.unmount();
    document.body.innerHTML = '';

    const fresh = await open(Email, { ...email, sendToUnconfirmed: false } as Step);
    expect(sends(fresh.host).on).toBe(false);
    expect(slot(fresh.host, 'email-to')?.contains(sends(fresh.host).at)).toBe(true);
  });

  it('shows a loaded step unchanged, keeps unknown members and removes an address', async () => {
    const stored = extra({
      ...email,
      to: [{ formula: '"a"', later: 1 }, { formula: '"b"' }],
    } as unknown as Step);
    const f = await open(Email, stored);
    expect(addresses(f.host).map((a) => a.value)).toEqual(['"a"', '"b"']);
    expect(f.changes).toEqual([]);
    expect(addresses(f.host).every((a) => a.dir === 'ltr')).toBe(true);
    await typeFormula(addresses(f.host)[0] as HTMLTextAreaElement, '"c"');
    expect(f.now()).toEqual({ ...stored, to: [{ formula: '"c"', later: 1 }, { formula: '"b"' }] });
    const second = addresses(f.host)[1];
    const remove = f.host.querySelector<HTMLElement>('[aria-label="Remove address 1"]');
    await press(remove, 'Enter');
    expect(f.now()).toEqual({ ...stored, to: [{ formula: '"b"' }] });
    expect(addresses(f.host).map((a) => a.value)).toEqual(['"b"']);
    // The row that stays is the same one, with its cursor and what it says.
    expect(addresses(f.host)[0]).toBe(second);
    await press(f.host.querySelector<HTMLElement>('[aria-label="Remove address 1"]'), 'Enter');
    expect(focused().dataset.slot).toBe('address-add');
    expect(slot(f.host, 'email-no-address')?.textContent).toBe('Add at least one address.');
  });

  it('takes 20 addresses and no more, and says problems at an address and the subject', async () => {
    const to = Array.from({ length: 20 }, () => ({ formula: '"a"' }));
    const f = await open(Email, { ...email, to } as Step, {
      issues: [
        { path: `steps.${S1}.to.1`, code: 'missing_ref' },
        { path: `steps.${S1}.subject.en`, code: 'too_large' },
        { path: `steps.${S1}.body.en`, code: 'missing_ref' },
        { path: `steps.${S1}.to`, code: 'invalid_shape' },
      ],
    });
    expect(group(f.host, 'Text').textContent).toContain(
      'Something it names no longer exists, or you may not see it.',
    );
    expect(slot(f.host, 'email-to')?.textContent).toContain(
      'Something is missing or has a form that is not allowed.',
    );
    const rows = f.host.querySelectorAll('[data-slot="address-row"]');
    expect(rows[1]?.textContent).toContain(
      'Something it names no longer exists, or you may not see it.',
    );
    expect(rows[0]?.textContent).not.toContain(
      'Something it names no longer exists, or you may not see it.',
    );
    expect(group(f.host, 'Subject').textContent).toContain(
      'Something is longer or larger than allowed.',
    );
    expect(slot(f.host, 'address-add')?.getAttribute('aria-disabled')).toBe('true');
    await click(slot(f.host, 'address-add'));
    expect(f.changes).toEqual([]);
    expect(slot(f.host, 'email-full')?.textContent).toBe('An email goes to at most 20 addresses.');
  });
});

describe('Notify', () => {
  it('writes the title, an optional text and what it links to', async () => {
    const f = await open(Notify, notify);
    await write(f.host, 'Title', 'Look at {record}');
    await write(f.host, 'Text (optional)', 'By {actor}');
    const link = control<HTMLSelectElement>(f.host, 'Link to');
    expect([...link.options].map((o) => o.textContent)).toEqual([
      'Nothing',
      'The record that started it',
    ]);
    await setValue(link, 'trigger');
    const expected = {
      ...notify,
      title: { en: 'Look at {record}' },
      body: { en: 'By {actor}' },
      record: 'trigger',
    } as Step;
    expect(f.now()).toEqual(expected);
    valid(bodyOf(notify), expected);
    await write(f.host, 'Text (optional)', '');
    await setValue(link, '');
    expect(f.now()).toEqual({ ...notify, title: { en: 'Look at {record}' } });
  });

  it('links to a record an earlier step made, and keeps a name that is gone', async () => {
    const made: Step = {
      id: S1,
      type: 'createRecord',
      typeId: (bodyOf(notify).trigger as { typeId: string }).typeId,
      values: {},
      saveAs: 'made',
      next: S2,
    };
    const step = { ...notify, id: S2 } as Step;
    const body = bodyOf(step, [made], {
      kind: 'schedule',
      every: 'hour',
      minute: 0,
      timeZone: 'UTC',
    });
    const f = await open(Notify, step, {}, body);
    const link = control<HTMLSelectElement>(f.host, 'Link to');
    expect([...link.options].map((o) => o.textContent)).toEqual([
      'Nothing',
      'made (Create a record)',
    ]);
    await setValue(link, 'var:made');
    expect(f.now()).toEqual({ ...step, record: { var: 'made' } });
    valid(body, f.now());
    form?.view.unmount();
    const gone = await open(Notify, { ...notify, record: { var: 'lost' } } as Step, {
      issues: [{ path: `steps.${S1}.record`, code: 'unknown_name' }],
    });
    expect(control<HTMLSelectElement>(gone.host, 'Link to').value).toBe('var:lost');
    expect(gone.host.textContent).toContain('The record it names is not known at this place.');
    expect(gone.changes).toEqual([]);
  });

  it('shows a loaded step unchanged and says problems at the title', async () => {
    const stored = extra({
      ...notify,
      to: { users: [ANNA] },
      title: { en: 'T', de: 'U' },
      body: { en: 'x' },
      record: 'trigger',
    } as Step);
    const f = await open(Notify, stored, {
      issues: [
        { path: `steps.${S1}.title.de`, code: 'author_text_formula' },
        { path: `steps.${S1}.body.en`, code: 'too_large' },
      ],
    });
    expect(f.changes).toEqual([]);
    expect(group(f.host, 'Text (optional)').textContent).toContain(
      'Something is longer or larger than allowed.',
    );
    expect(group(f.host, 'Title').textContent).toContain(
      'This text may use only {record}, {actor} and {count}.',
    );
  });
});

describe('Ask for approval', () => {
  const due = (host: ParentNode) => control(host, 'Due after, in hours (optional)');
  const escalation = (host: ParentNode) =>
    [...host.querySelectorAll('fieldset > legend')].some(
      (l) => l.textContent === 'If nobody has decided by then, also ask',
    );

  it('writes who is asked, the mode, the title, the due time and whom it goes on to', async () => {
    const f = await open(Approval, approval);
    expect(slot(f.host, 'approval-note')?.textContent).toBe('Nobody else can decide it.');
    expect(escalation(f.host)).toBe(false);
    await click(control(f.host, 'All of them must approve'));
    await write(f.host, 'Title', 'Approve {record}');
    await setValue(due(f.host), '48');
    expect(escalation(f.host)).toBe(true);
    const others = group(f.host, 'If nobody has decided by then, also ask');
    const roles = others.querySelector<HTMLInputElement>(
      '[data-slot="role-picker"] [role="combobox"]',
    );
    await act(async () => roles?.focus());
    await press(roles, 'Enter');
    const expected = {
      ...approval,
      mode: 'all',
      title: { en: 'Approve {record}' },
      dueHours: 48,
      escalateTo: { roles: [SALES] },
    } as Step;
    expect(f.now()).toEqual(expected);
    valid(bodyOf(approval), expected);
  });

  it('has escalateTo only with dueHours, and keeps the choice while the hours are retyped', async () => {
    const stored = { ...approval, dueHours: 24, escalateTo: { users: [ANNA] } } as Step;
    const f = await open(Approval, stored);
    await setValue(due(f.host), '');
    expect(f.now()).toEqual(approval);
    expect(escalation(f.host)).toBe(false);
    await setValue(due(f.host), '12');
    expect(f.now()).toEqual({ ...stored, dueHours: 12 });
    const chip = group(f.host, 'If nobody has decided by then, also ask').querySelector(
      `[data-user-id="${ANNA}"] button`,
    );
    await click(chip);
    expect(f.now()).toEqual({ ...approval, dueHours: 12 });
  });

  it.each(['0', '2161', '1.5', 'soon'])(
    'refuses the due time %s at its field, so it cannot be saved',
    async (written) => {
      const f = await open(Approval, approval);
      await setValue(due(f.host), written);
      expect(due(f.host).getAttribute('aria-invalid')).toBe('true');
      expect(f.host.textContent).toContain('Enter a whole number of hours from 1 to 2,160.');
      expect(invalid(bodyOf(approval), f.now())).toBe(true);
    },
  );

  it.each([1, 2160])('takes %i hours', async (hours) => {
    const f = await open(Approval, approval);
    await setValue(due(f.host), String(hours));
    expect(f.now()).toEqual({ ...approval, dueHours: hours });
    valid(bodyOf(approval), f.now());
    expect(due(f.host).getAttribute('aria-invalid')).toBeNull();
  });

  it('says problems at the title, the due time and those it goes on to', async () => {
    const f = await open(
      Approval,
      { ...approval, dueHours: 5, escalateTo: { users: [ANNA] } } as Step,
      {
        issues: [
          { path: `steps.${S1}.title.en`, code: 'author_text_formula' },
          { path: `steps.${S1}.dueHours`, code: 'invalid_shape' },
          { path: `steps.${S1}.escalateTo.users.0`, code: 'missing_ref' },
        ],
      },
    );
    expect(group(f.host, 'Title').textContent).toContain(
      'This text may use only {record}, {actor} and {count}.',
    );
    const problem = document.getElementById(due(f.host).getAttribute('aria-describedby') ?? '');
    expect(problem?.textContent).toBe('Something is missing or has a form that is not allowed.');
    expect(group(f.host, 'If nobody has decided by then, also ask').textContent).toContain(
      'Something it names no longer exists, or you may not see it.',
    );
    expect(group(f.host, 'Ask').textContent).not.toContain(
      'Something it names no longer exists, or you may not see it.',
    );
  });

  it('shows a loaded step unchanged and says problems at the approvers', async () => {
    const stored = extra({ ...approval, mode: 'all', dueHours: 5 } as Step);
    const f = await open(Approval, stored, {
      issues: [{ path: `steps.${S1}.approvers`, code: 'too_large' }],
    });
    expect(f.changes).toEqual([]);
    expect(group(f.host, 'Ask').textContent).toContain(
      'Something is longer or larger than allowed.',
    );
    expect(due(f.host).value).toBe('5');
  });
});

describe('in the drawer', () => {
  const save = (drawer: ParentNode) => slot(drawer, 'drawer-save') as HTMLElement;

  async function openDrawer(step: Step) {
    const source = memorySource({ workflows: [{ id: ON_DEAL, key: 'w', body: bodyOf(step) }] });
    const opened = await openWorkflows({
      source,
      features: ALL_FEATURES,
      check: async () => ({ issues: [], features: [] }),
    });
    form = opened;
    await press((await openMenu(opened.host, 'w'))('Open'), 'Enter');
    await press(document.body.querySelector<HTMLElement>('[data-slot="step-open"]'), 'Enter');
    await act(() =>
      vi.waitFor(() =>
        expect(
          document.body.querySelector(
            '[data-slot="editor-drawer"] :is([data-slot="email-to"], [data-slot="recipients"])',
          ),
        ).toBeTruthy(),
      ),
    );
    const drawer = document.body.querySelector<HTMLElement>('[data-slot="editor-drawer"]')!;
    await areas(drawer);
    return { drawer, saved: () => (source.live()[0]!.body as WorkflowBody).steps };
  }

  // The builder of these tests has no people client, as for staff.
  it.each([
    ['email', { ...email, to: [{ formula: '"a"' }] } as Step],
    [
      'notify',
      {
        ...notify,
        to: { users: [ANNA], roles: [SALES], userFields: [{ formula: 'seller' }] },
        body: { en: 'x' },
        record: 'trigger',
      } as Step,
    ],
    ['approval', { ...approval, approvers: { users: [ANNA] }, dueHours: 3 } as Step],
    ['approval without a due time', approval],
  ])('saving an untouched %s step changes nothing', async (_name, step) => {
    const { drawer, saved } = await openDrawer(step);
    await press(save(drawer), 'Enter');
    await settle();
    expect(saved()).toEqual([step]);
  });

  it('saves what was typed, without a people client', async () => {
    const stored = { ...approval, approvers: { users: [ANNA] } } as Step;
    const { drawer, saved } = await openDrawer(stored);
    await setValue(control(drawer, 'Due after, in hours (optional)'), '9000');
    expect(save(drawer).getAttribute('aria-disabled')).toBe('true');
    await setValue(control(drawer, 'Due after, in hours (optional)'), '9');
    await press(save(drawer), 'Enter');
    await settle();
    expect(saved()).toEqual([{ ...stored, dueHours: 9 }]);
  });
});
