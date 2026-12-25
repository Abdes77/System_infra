// `/billing-policies` against a fake staff API: its states, the table, a new policy, a change with
// the `updatedAt` it was read with, each refusal at its field, and what happens when someone else
// saved in between. The fake answers as `billingPolicies.*` does; the input it is sent is checked
// against the contract's own schema.
import type { BillingPolicy, BillingPolicySaveInput } from '@erp/api-contract-admin';
import { billingPolicySaveInputSchema } from '@erp/api-contract-admin';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { policiesQuery } from '../src/routes/billing-policies/queries';
import {
  accessProblems,
  answeredTooLate,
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

const fake = vi.hoisted(() => ({
  permissions: [] as string[],
  /** Who is signed in now, also in another tab of the browser. */
  staffId: 's1',
  list: vi.fn(),
  save: vi.fn(),
}));

vi.mock('../src/api', async (original) => ({
  ...(await original<typeof import('../src/api')>()),
  api: { billingPolicies: { list: fake.list, save: fake.save } },
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({ staffId: fake.staffId, permissions: fake.permissions }),
  }),
}));

const { BillingPoliciesPage } = await import('../src/routes/billing-policies/page');

const policy = (over: Partial<BillingPolicy>): BillingPolicy => ({
  key: 'default',
  name: 'Default',
  graceDays: 14,
  shutDays: 60,
  trialReadonlyDays: 7,
  reminderDays: [1, 3, 7],
  trialReminderDays: [7, 3, 1],
  readonlyFeatures: null,
  updatedAt: '2026-12-01T10:00:00.000Z',
  updatedBy: null,
  plans: ['standard'],
  ...over,
});
const DEFAULT = policy({});
const PATIENT = policy({
  key: 'patient',
  name: 'Patient',
  graceDays: 30,
  shutDays: 90,
  reminderDays: [],
  readonlyFeatures: ['core'],
  updatedAt: '2026-12-02T10:00:00.000Z',
  plans: [],
});

let stored: BillingPolicy[];
let page: Awaited<ReturnType<typeof mount>>;
const label = (name: string) => tx(`policiesPage.${name}`);
const draw = async () => {
  page = await mount(<BillingPoliciesPage />);
};
const row = (key: string) => {
  const found = page.host.querySelector(`tr[data-policy="${key}"]`);
  if (!found) throw new Error(`no row ${key}`);
  return found;
};
const open = async (name: string) => {
  await click(button(page.host, tx('policiesPage.changeName', { name })));
};
const save = async () => {
  await click(button(dialog(), 'Save'));
};
const problem = () => dialog().querySelector('[data-slot="form-problem"]')?.textContent ?? null;
const lastSent = () => fake.save.mock.calls.at(-1)?.[0] as BillingPolicySaveInput;

beforeEach(() => {
  stored = [DEFAULT, PATIENT];
  fake.permissions = ['tenants.read', 'plans.write'];
  fake.staffId = 's1';
  fake.list.mockReset().mockImplementation(async () => structuredClone({ policies: stored }));
  fake.save.mockReset().mockImplementation(async (input: BillingPolicySaveInput) => {
    const { expectedUpdatedAt, ...values } = billingPolicySaveInputSchema.parse(input);
    expect(expectedUpdatedAt).toBeTruthy();
    return policy({ ...values, updatedAt: '2026-12-23T12:00:00.000Z', plans: [] });
  });
});
afterEach(async () => {
  await page.unmount();
});

describe('the states of the billing policies page', () => {
  it('loading: names what is loading', async () => {
    fake.list.mockReturnValue(new Promise(() => {}));
    await draw();
    const said = [...page.host.querySelectorAll('[role="status"]')].map((el) => el.textContent);
    expect(said).toContain(label('loading'));
    expect(page.host.querySelector('table')).toBeNull();
  });

  it('shows every policy, default first, with its days, reminders and plans', async () => {
    await draw();
    const keys = [...page.host.querySelectorAll('tr[data-policy]')].map((r) =>
      r.getAttribute('data-policy'),
    );
    expect(keys).toEqual(['default', 'patient']);
    const cells = [...row('default').children].map((c) => c.textContent);
    expect(cells.slice(1, 4)).toEqual(['14', '60', '7']);
    expect(cells[4]).toContain(tx('policiesPage.afterFailure', { days: '1, 3, 7' }));
    expect(cells[4]).toContain(tx('policiesPage.beforeEnd', { days: '7, 3, 1' }));
    expect(cells[5]).toBe('standard');
    expect(row('patient').textContent).toContain(
      tx('policiesPage.afterFailure', { days: label('noReminder') }),
    );
    expect(row('patient').textContent).toContain(label('noPlans'));
    expect(page.host.textContent).not.toContain(label('emptyTitle'));
    // The one main button; and nothing offers to delete a policy.
    const primary = page.host.querySelectorAll('button[data-variant="default"]');
    expect([...primary].map((b) => b.textContent)).toEqual([label('create')]);
    expect(buttonsIn(page.host, 'Delete')).toHaveLength(0);
  });

  it('the list for a screen reader: a named box, column and row headers, a name per button', async () => {
    await draw();
    const box = page.host.querySelector('[data-slot="table-box"]') as HTMLElement;
    expect(box.getAttribute('aria-label')).toBe(label('title'));
    expect(box.tabIndex).toBe(0);
    const heads = [...box.querySelectorAll('thead th')].map((th) => th.textContent);
    expect(heads).toEqual(
      ['name', 'graceDays', 'shutDays', 'trialReadonlyDays', 'reminders', 'plans', 'actions'].map(
        label,
      ),
    );
    const rowHead = row('patient').querySelector('th[scope="row"]');
    expect(rowHead?.textContent).toContain('Patient');
    const names = [...box.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(
      ['Default', 'Patient'].map((name) => tx('policiesPage.changeName', { name })),
    );
    expect(page.host.querySelectorAll('h1')).toHaveLength(1);
  });

  it('empty: only the default policy, says what another one is for and offers it', async () => {
    stored = [DEFAULT];
    await draw();
    expect(row('default')).not.toBeNull();
    expect(page.host.textContent).toContain(label('emptyTitle'));
    await click(button(page.host, label('emptyAction')));
    expect(dialog().textContent).toContain(label('create'));
  });

  it('error: says so, and "Try again" shows the policies', async () => {
    fake.list.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await draw();
    expect(page.host.querySelector('[role="alert"]')?.textContent).toContain(label('failed'));
    await click(button(page.host, tx('pageParts.retry')));
    expect(page.host.querySelector('[role="alert"]')).toBeNull();
    expect(row('patient')).not.toBeNull();
  });

  it('no permission: says so and asks for no policy', async () => {
    fake.permissions = ['usage.read'];
    await draw();
    expect(page.host.querySelector('[role="alert"]')?.textContent).toBe(tx('pageParts.notAllowed'));
    expect(fake.list).not.toHaveBeenCalled();
    expect(page.host.querySelectorAll('button')).toHaveLength(0);
  });

  it('read-only without plans.write: every field can be read, none changed', async () => {
    fake.permissions = ['tenants.read'];
    stored = [DEFAULT];
    await draw();
    expect(page.host.textContent).toContain(label('readOnly'));
    expect(buttonsIn(page.host, label('create'))).toHaveLength(0);
    expect(buttonsIn(page.host, label('emptyAction'))).toHaveLength(0);
    await click(button(page.host, tx('policiesPage.viewName', { name: 'Default' })));
    expect(dialog().textContent).toContain(label('readOnly'));
    expect(field(dialog(), label('graceDays')).value).toBe('14');
    const controls = dialog().querySelectorAll('input');
    expect(controls.length).toBeGreaterThan(7);
    for (const control of controls) expect(control.matches('fieldset:disabled *')).toBe(true);
    expect(buttonsIn(dialog(), 'Save')).toHaveLength(0);
    await press('Escape');
    expect(dialogs()).toBe(0);
    expect(fake.save).not.toHaveBeenCalled();
  });
});

describe('a new billing policy', () => {
  it('is created from the values of default; reminder days typed unsorted go out sorted', async () => {
    await draw();
    await click(button(page.host, label('create')));
    expect(field(dialog(), label('name')).value).toBe('');
    expect(field(dialog(), label('graceDays')).value).toBe('14');
    await type(field(dialog(), label('name')), 'Short');
    await type(field(dialog(), label('key')), 'short');
    await type(field(dialog(), label('graceDays')), '3');
    await type(field(dialog(), label('reminderDays')), '7, 1 3,1');
    await type(field(dialog(), label('trialReminderDays')), '1;5, 3');
    await save();
    expect(lastSent()).toEqual({
      key: 'short',
      name: 'Short',
      graceDays: 3,
      shutDays: 60,
      trialReadonlyDays: 7,
      reminderDays: [1, 3, 7],
      trialReminderDays: [5, 3, 1],
      readonlyFeatures: null,
      expectedUpdatedAt: 'new',
    });
    expect(dialogs()).toBe(0);
    const keys = [...page.host.querySelectorAll('tr[data-policy]')].map((r) =>
      r.getAttribute('data-policy'),
    );
    expect(keys).toEqual(['default', 'patient', 'short']);
    expect(row('short').textContent).toContain('1, 3, 7');
    expect(row('short').textContent).toContain('5, 3, 1');
    expect(page.host.querySelector('[data-slot="page-said"]')?.textContent).toBe(
      tx('policiesPage.saved', { name: 'Short' }),
    );
    expect(document.activeElement).toBe(button(page.host, label('create')));
    expect(fake.list).toHaveBeenCalledTimes(1);
  });

  it('works without a pointer, first half: open, type, on to the features', async () => {
    await draw();
    const opener = button(page.host, label('create'));
    await tabTo(opener);
    await press('Enter');
    expect(document.activeElement).toBe(field(dialog(), label('name')));
    await type(field(dialog(), label('name')), 'Keys');
    await press('Tab');
    expect(document.activeElement).toBe(field(dialog(), label('key')));
    await type(field(dialog(), label('key')), 'keys');
    await tabTo(field(dialog(), label('allFeatures')));
    expect(field(dialog(), label('name')).value).toBe('Keys');
    expect(field(dialog(), label('key')).value).toBe('keys');
  });

  it('works without a pointer, second half: choose a feature, save, back at the button', async () => {
    await draw();
    const opener = button(page.host, label('create'));
    opener.focus();
    await press('Enter');
    await type(field(dialog(), label('name')), 'Keys');
    await type(field(dialog(), label('key')), 'keys');
    // An arrow key moves to the other radio button and chooses it; the browser does that.
    await click(field(dialog(), label('someFeatures')));
    const core = dialog().querySelector<HTMLElement>('[aria-labelledby="policy-feature-core"]');
    if (!core) throw new Error('no feature core');
    await tabTo(core);
    await press(' ');
    await tabTo(button(dialog(), 'Save'));
    await press('Enter');
    expect(lastSent()).toMatchObject({ key: 'keys', name: 'Keys', readonlyFeatures: ['core'] });
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
  });

  it('policy_exists: says it at the key, and what was typed stays', async () => {
    fake.save.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'policy_exists' }));
    await draw();
    await click(button(page.host, label('create')));
    await type(field(dialog(), label('name')), 'Patient too');
    await type(field(dialog(), label('key')), 'patient');
    await save();
    const key = field(dialog(), label('key'));
    expect(refusalAt(key)).toBe(tx('policiesPage.issue.policy_exists'));
    expect(document.activeElement).toBe(key);
    expect(field(dialog(), label('name')).value).toBe('Patient too');
    expect(buttonsIn(dialog(), tx('pageParts.takeNewest'))).toHaveLength(0);
  });
});

describe('a change of a billing policy', () => {
  it('is sent with the updatedAt it was read with; the key cannot be changed', async () => {
    await draw();
    await open('Patient');
    expect(field(dialog(), label('key')).disabled).toBe(true);
    await type(field(dialog(), label('shutDays')), '120');
    await save();
    expect(lastSent()).toEqual({
      key: 'patient',
      name: 'Patient',
      graceDays: 30,
      shutDays: 120,
      trialReadonlyDays: 7,
      reminderDays: [],
      trialReminderDays: [7, 3, 1],
      readonlyFeatures: ['core'],
      expectedUpdatedAt: PATIENT.updatedAt,
    });
    expect(row('patient').textContent).toContain('120');
    // The next change starts from the answer, not from what the page loaded.
    await open('Patient');
    await type(field(dialog(), label('graceDays')), '31');
    await save();
    expect(lastSent()).toMatchObject({
      shutDays: 120,
      expectedUpdatedAt: '2026-12-23T12:00:00.000Z',
    });
  });

  it('chosen features: takes one off, and "all" sends null', async () => {
    await draw();
    await open('Patient');
    const box = (key: string) =>
      dialog().querySelector(`[aria-labelledby="policy-feature-${key}"]`) as HTMLElement;
    expect(box('core').getAttribute('aria-checked')).toBe('true');
    expect(box('admin.core')).toBeNull();
    await click(box('core'));
    await click(box('records.csv'));
    await click(box('builder'));
    await save();
    expect(lastSent().readonlyFeatures).toEqual(['builder', 'records.csv']);
    await open('Patient');
    await click(field(dialog(), label('allFeatures')));
    await save();
    expect(lastSent().readonlyFeatures).toBeNull();
  });

  it('a saved feature that no longer exists stays in the list, so it can be taken off', async () => {
    stored = [DEFAULT, { ...PATIENT, readonlyFeatures: ['core', 'old.feature'] }];
    await draw();
    await open('Patient');
    const old = dialog().querySelector('[aria-labelledby="policy-feature-old.feature"]');
    await click(old as HTMLElement);
    await save();
    expect(lastSent().readonlyFeatures).toEqual(['core']);
  });

  it('stale: the typed values stay, the newest are offered, nothing is overwritten unasked', async () => {
    await draw();
    await open('Patient');
    await type(field(dialog(), label('graceDays')), '20');
    const newest = { ...PATIENT, graceDays: 25, shutDays: 100, updatedAt: '2026-12-03T10:00:00Z' };
    stored = [DEFAULT, newest];
    fake.save.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'stale' }));
    await save();
    expect(problem()).toContain(tx('pageParts.issue.stale'));
    const grace = field(dialog(), label('graceDays'));
    expect(grace.value).toBe('20');
    const theirs = tx('pageParts.newest', { value: '25' });
    expect(dialog().querySelector(`#${grace.id}-help`)?.textContent).toContain(theirs);
    expect(field(dialog(), label('shutDays')).value).toBe('100');
    // The table behind the form shows the newest as well.
    expect(row('patient').textContent).toContain('100');

    // Saving again is a decision made with the newest in sight: it names their version.
    await save();
    expect(lastSent()).toMatchObject({
      graceDays: 20,
      shutDays: 100,
      expectedUpdatedAt: newest.updatedAt,
    });
    expect(dialogs()).toBe(0);
  });

  it('stale: "Take the newest values" replaces what was typed', async () => {
    await draw();
    await open('Patient');
    await type(field(dialog(), label('graceDays')), '20');
    stored = [DEFAULT, { ...PATIENT, graceDays: 25, updatedAt: '2026-12-03T10:00:00Z' }];
    fake.save.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'stale' }));
    await save();
    await click(button(dialog(), tx('pageParts.takeNewest')));
    expect(field(dialog(), label('graceDays')).value).toBe('25');
    expect(problem()).toBeNull();
    // Nothing typed is left, so closing asks nothing.
    await press('Escape');
    expect(dialogs()).toBe(0);
  });

  it('stale, and the newest cannot be read: nothing typed is lost and nothing is offered', async () => {
    await draw();
    await open('Patient');
    await type(field(dialog(), label('graceDays')), '20');
    fake.list.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    fake.save.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'stale' }));
    await save();
    expect(problem()).toBe(tx('pageParts.issue.stale'));
    expect(field(dialog(), label('graceDays')).value).toBe('20');
    await save();
    expect(lastSent().expectedUpdatedAt).toBe(PATIENT.updatedAt);
  });

  /** Someone else saves the policy with `over`, so the next save from the page is `stale`. */
  const savedByOther = (over: Partial<BillingPolicy>) => {
    stored = [DEFAULT, { ...PATIENT, ...over }];
    fake.save.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'stale' }));
  };
  const helpOf = (name: string) =>
    dialog().querySelector(`#${field(dialog(), label(name)).id}-help`)?.textContent;

  it('stale twice: every typed field stays, and what the others saved stays in sight', async () => {
    await draw();
    await open('Patient');
    await type(field(dialog(), label('graceDays')), '20');
    await type(field(dialog(), label('trialReadonlyDays')), '9');
    // The first of them saves another grace period, and by chance the same days after a trial.
    savedByOther({ graceDays: 25, trialReadonlyDays: 9, updatedAt: '2026-12-03T10:00:00.000Z' });
    await save();
    savedByOther({ graceDays: 25, trialReadonlyDays: 11, updatedAt: '2026-12-04T10:00:00.000Z' });
    await save();
    expect(field(dialog(), label('graceDays')).value).toBe('20');
    expect(helpOf('graceDays')).toContain(tx('pageParts.newest', { value: '25' }));
    expect(field(dialog(), label('trialReadonlyDays')).value).toBe('9');
    expect(helpOf('trialReadonlyDays')).toContain(tx('pageParts.newest', { value: '11' }));
    await save();
    expect(lastSent()).toMatchObject({
      graceDays: 20,
      trialReadonlyDays: 9,
      expectedUpdatedAt: '2026-12-04T10:00:00.000Z',
    });
  });

  it('stale, and what was typed is what the other one saved: the next save is sent', async () => {
    await draw();
    await open('Patient');
    await type(field(dialog(), label('graceDays')), '25');
    savedByOther({ graceDays: 25, updatedAt: '2026-12-03T10:00:00.000Z' });
    await save();
    await save();
    expect(fake.save).toHaveBeenCalledTimes(2);
    expect(lastSent()).toMatchObject({
      graceDays: 25,
      expectedUpdatedAt: '2026-12-03T10:00:00.000Z',
    });
  });

  it('stale twice, and the second newest cannot be read: does not say that they are shown', async () => {
    await draw();
    await open('Patient');
    await type(field(dialog(), label('graceDays')), '20');
    savedByOther({ graceDays: 25, updatedAt: '2026-12-03T10:00:00.000Z' });
    await save();
    expect(problem()).toContain(tx('pageParts.newestHere'));
    fake.save.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'stale' }));
    fake.list.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await save();
    expect(problem()).toBe(tx('pageParts.issue.stale'));
    expect(field(dialog(), label('graceDays')).value).toBe('20');
  });

  it('stale: names the features the other one chose, and "all" and back keeps the newest', async () => {
    await draw();
    await open('Patient');
    const box = (key: string) =>
      dialog().querySelector(`[aria-labelledby="policy-feature-${key}"]`) as HTMLElement;
    await click(box('builder'));
    savedByOther({
      readonlyFeatures: ['core', 'records.csv'],
      updatedAt: '2026-12-03T10:00:00.000Z',
    });
    await save();
    const group = dialog().querySelector('[data-field="policy-readonlyFeatures"]') as Element;
    const told = document.getElementById(group.getAttribute('aria-describedby') ?? '');
    expect(told?.textContent).toBe(tx('pageParts.newest', { value: 'core, records.csv' }));
    expect(box('builder').getAttribute('aria-checked')).toBe('true');
    expect(accessProblems(dialog())).toEqual([]);

    await click(button(dialog(), tx('pageParts.takeNewest')));
    await click(field(dialog(), label('allFeatures')));
    await click(field(dialog(), label('someFeatures')));
    // The features are those that were read, so something else is changed for a save to be sent.
    await type(field(dialog(), label('graceDays')), '31');
    await save();
    expect(lastSent()).toMatchObject({ graceDays: 31, readonlyFeatures: ['core', 'records.csv'] });
  });

  it('says that nothing was saved when the server cannot be reached', async () => {
    fake.save.mockRejectedValueOnce(new Error('no connection'));
    await draw();
    await open('Patient');
    await type(field(dialog(), label('name')), 'Patience');
    await save();
    expect(problem()).toBe(tx('pageParts.issue.unknown'));
    expect(field(dialog(), label('name')).value).toBe('Patience');
  });

  it('sends one save, also when Save is pressed again while it runs', async () => {
    let answer: (saved: BillingPolicy) => void = () => {};
    fake.save.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await draw();
    await open('Patient');
    await type(field(dialog(), label('name')), 'Patience');
    await save();
    await save();
    await press('Escape');
    expect(dialogs()).toBe(1);
    answer({ ...PATIENT, name: 'Patience' });
    await settle();
    expect(fake.save).toHaveBeenCalledTimes(1);
    expect(dialogs()).toBe(0);
  });
});

// The browser test scans the table and the drawer of a new policy; these are what it does not show.
describe('accessProblems finds nothing', () => {
  it('in the table, with and without other policies', async () => {
    await draw();
    expect(page.host.querySelectorAll('tr[data-policy]')).toHaveLength(2);
    expect(accessProblems(page.host)).toEqual([]);
    await page.unmount();
    stored = [DEFAULT];
    await draw();
    expect(page.host.textContent).toContain(label('emptyTitle'));
    expect(accessProblems(page.host)).toEqual([]);
  });

  it('in the drawer with a refusal at a field and at the features', async () => {
    const issues = [
      { path: 'name', code: 'required' },
      { path: 'readonlyFeatures.0', code: 'unknown_feature' },
    ];
    fake.save.mockRejectedValueOnce(refusal('VALIDATION', { issues }));
    await draw();
    await open('Patient');
    await type(field(dialog(), label('graceDays')), '31');
    await save();
    expect(refusalAt(field(dialog(), label('name')))).toBe(tx('pageParts.issue.required'));
    expect(accessProblems(dialog())).toEqual([]);
  });

  it('in the read-only drawer', async () => {
    fake.permissions = ['tenants.read'];
    await draw();
    await click(button(page.host, tx('policiesPage.viewName', { name: 'Patient' })));
    expect(dialog().textContent).toContain(label('readOnly'));
    expect(accessProblems(dialog())).toEqual([]);
  });

  it('in the drawer after stale', async () => {
    await draw();
    await open('Patient');
    await type(field(dialog(), label('graceDays')), '20');
    stored = [DEFAULT, { ...PATIENT, graceDays: 25, updatedAt: '2026-12-03T10:00:00Z' }];
    fake.save.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'stale' }));
    await save();
    expect(button(dialog(), tx('pageParts.takeNewest'))).toBeDefined();
    expect(accessProblems(dialog())).toEqual([]);
  });
});

describe('every refusal of a billing policy stands at its field', () => {
  // The issues of `policySaveIssues` (packages/server-admin/src/procedures/billing-policies.ts).
  it.each([
    ['key', 'invalid_key', 'pageParts.issue.invalid_key'],
    ['name', 'required', 'pageParts.issue.required'],
    ['name', 'too_long', 'policiesPage.issue.name.too_long'],
    ['graceDays', 'out_of_range', 'policiesPage.issue.graceDays.out_of_range'],
    ['shutDays', 'out_of_range', 'policiesPage.issue.shutDays.out_of_range'],
    ['trialReadonlyDays', 'out_of_range', 'policiesPage.issue.trialReadonlyDays.out_of_range'],
    ['reminderDays', 'too_many', 'policiesPage.issue.too_many'],
    ['reminderDays.1', 'out_of_range', 'policiesPage.issue.reminderDays.out_of_range'],
    ['trialReminderDays', 'too_many', 'policiesPage.issue.too_many'],
    ['trialReminderDays.0', 'out_of_range', 'policiesPage.issue.trialReminderDays.out_of_range'],
  ])('%s %s', async (path, code, words) => {
    fake.save.mockRejectedValueOnce(refusal('VALIDATION', { issues: [{ path, code }] }));
    await draw();
    await click(button(page.host, label('create')));
    await save();
    const control = field(dialog(), label(path.split('.')[0] as string));
    expect(refusalAt(control)).toBe(tx(words));
    expect(control.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(control);
    expect(dialog().querySelectorAll('[aria-invalid="true"]')).toHaveLength(1);
    expect(problem()).toBe(tx('pageParts.issue.check'));
  });

  it('a refusal of what the form does not draw is said at its top', async () => {
    fake.save.mockRejectedValueOnce(
      refusal('VALIDATION', { issues: [{ path: 'expectedUpdatedAt', code: 'invalid_date' }] }),
    );
    await draw();
    await open('Patient');
    await type(field(dialog(), label('graceDays')), '31');
    await save();
    expect(problem()).toBe(tx('pageParts.issue.unknown'));
    expect(dialog().querySelectorAll('[aria-invalid="true"]')).toHaveLength(0);
  });

  it('readonlyFeatures unknown_feature', async () => {
    fake.save.mockRejectedValueOnce(
      refusal('VALIDATION', { issues: [{ path: 'readonlyFeatures.0', code: 'unknown_feature' }] }),
    );
    await draw();
    await open('Patient');
    await type(field(dialog(), label('graceDays')), '31');
    await save();
    const group = dialog().querySelector('[data-field="policy-readonlyFeatures"]') as Element;
    expect(refusalAt(group)).toBe(tx('policiesPage.issue.unknown_feature'));
    expect(document.activeElement).toBe(field(dialog(), label('someFeatures')));
  });

  it.each([
    ['graceDays', '', 'pageParts.issue.not_whole'],
    ['shutDays', '1.5', 'pageParts.issue.not_whole'],
    ['trialReadonlyDays', 'ten', 'pageParts.issue.not_whole'],
    ['graceDays', '99999999999999999999', 'policiesPage.issue.graceDays.out_of_range'],
    ['reminderDays', '1, x', 'policiesPage.issue.reminderDays.not_whole'],
    ['trialReminderDays', '1.5', 'policiesPage.issue.trialReminderDays.not_whole'],
  ])(
    '%s "%s" is no whole number: said at the field, nothing is sent',
    async (name, typed, words) => {
      await draw();
      await open('Patient');
      await type(field(dialog(), label(name)), typed);
      await save();
      const control = field(dialog(), label(name));
      expect(refusalAt(control)).toBe(tx(words));
      expect(document.activeElement).toBe(control);
      expect(fake.save).not.toHaveBeenCalled();
    },
  );
});

describe('what is not sent', () => {
  it('a policy that was not changed: the drawer says so; a change is sent', async () => {
    await draw();
    await open('Patient');
    await save();
    expect(problem()).toBe(label('issue.nothing'));
    expect(fake.save).not.toHaveBeenCalled();
    await type(field(dialog(), label('graceDays')), '31');
    await save();
    expect(lastSent()).toMatchObject({ key: 'patient', graceDays: 31 });
  });

  it('an unchanged policy is sent after a save without an answer, which may be stored', async () => {
    await draw();
    await open('Patient');
    fake.save.mockRejectedValueOnce(new Error('connection reset'));
    await type(field(dialog(), label('graceDays')), '31');
    await save();
    await type(field(dialog(), label('graceDays')), '30');
    await save();
    expect(fake.save).toHaveBeenCalledTimes(2);
  });

  it('what one person typed, as somebody else who signed in since in another tab', async () => {
    await draw();
    await open('Patient');
    await type(field(dialog(), label('graceDays')), '31');
    fake.staffId = 's2';
    await save();
    expect(problem()).toBe(tx('pageParts.issue.other_staff'));
    expect(fake.save).not.toHaveBeenCalled();
    fake.staffId = 's1';
    await save();
    expect(fake.save).toHaveBeenCalledTimes(1);
  });
});

it('an answer that comes after another staff member signed in stays out of their list', async () => {
  await draw();
  await open('Patient');
  await type(field(dialog(), label('graceDays')), '31');
  const held = await answeredTooLate({
    client: page.client,
    call: fake.save,
    answer: policy({ key: 'patient', name: 'Answered to the first' }),
    send: save,
    key: policiesQuery().queryKey,
  });
  expect(held.join()).toContain('"Patient"');
  expect(held.join()).not.toContain('Answered to the first');
});
