// A role for the customers of the portal, in the roles editor (TUI23S15, QU23.34 and QU23.38): made
// with and without the feature, what stands in place of the permissions, what each action reaches,
// and the words of a refusal at the draft.
import type { DraftOp, RoleBody } from '@erp/config';
import { newId } from '@erp/db/id';
import { afterEach, describe, expect, it } from 'vitest';
import { OWN_RECORDS } from '../../src/roles-editor/model.ts';
import { PORTAL_RECORD } from '../../src/roles-editor/portal-model.ts';
import { byLabel, click, type Mounted, setValue } from '../forms/helpers.tsx';
import {
  COMPANY,
  live,
  mayPublish,
  memorySource,
  NAME_FIELD,
  openSection,
  roleButton,
  select,
  settle,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const PORTAL = ['core', 'builder', 'portal'];
const [CONTACT, CUSTOMER, EMPLOYER, FRIENDS, PARENT] = [
  newId(),
  newId(),
  newId(),
  newId(),
  newId(),
];
type Rules = RoleBody['rules'];

const field = (id: string, key: string, name: string, order: number, body: object): DraftOp =>
  ({
    op: 'add',
    object: { id, kind: 'field', key, body: { name: { en: name }, order, ...body } },
  }) as unknown as DraftOp;

/** Companies, contacts of a company, and a role for customers with these rules. */
async function customers(rules: Rules = {}, more: Partial<RoleBody> = {}) {
  const source = memorySource();
  await source.apply(await source.load(), [
    {
      op: 'add',
      object: {
        id: CONTACT,
        kind: 'record_type',
        key: 'x_contact',
        body: { name: { en: 'Contact' }, pluralName: { en: 'Contacts' }, storage: 'json' },
      },
    } as DraftOp,
    field(EMPLOYER, 'x_employer', 'Employer', 10, {
      typeId: CONTACT,
      type: 'reference',
      targetTypeId: COMPANY,
    }),
    field(FRIENDS, 'x_friends', 'Friends', 20, {
      typeId: CONTACT,
      type: 'multiReference',
      targetTypeId: COMPANY,
    }),
    field(PARENT, 'x_parent', 'Parent', 30, {
      typeId: COMPANY,
      type: 'reference',
      targetTypeId: COMPANY,
    }),
    {
      op: 'add',
      object: {
        id: CUSTOMER,
        kind: 'role',
        key: 'x_customer',
        body: { name: { en: 'Customer' }, audience: 'portal', grants: {}, rules, ...more },
      },
    },
  ]);
  source.calls.length = 0;
  return source;
}

async function open(source = memorySource(), features = PORTAL, key?: string) {
  const opened = await openSection('Roles', source, features);
  view = opened.view;
  if (key) await click(roleButton(opened.host, key));
  return opened.host;
}
const bodyOf = (source: ReturnType<typeof memorySource>, id = CUSTOMER) =>
  live(source).find((o) => o.id === id)?.body as RoleBody;
const button = (host: ParentNode, name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name) as HTMLElement;
const choose = async (host: ParentNode, label: string, value: string) => {
  await setValue(select(host, label), value);
  await settle();
};
const optionsOf = (el: HTMLSelectElement) => [...el.options].map((o) => [o.value, o.text]);
/** The sentences tied to a choice. */
const notes = (host: HTMLElement, label: string) => {
  const id = select(host, label).getAttribute('aria-describedby');
  return host.querySelector(`[id="${id}"]`)?.textContent ?? 'no notes';
};
/** The fields a choice may be linked through, by the name of each box. */
const boxes = (host: HTMLElement, label: string) =>
  [
    ...(select(host, label)
      .closest('[data-slot="role-action"]')
      ?.querySelectorAll('[data-slot="role-links"] label') ?? []),
  ].map((l) => [l.textContent, l.querySelector('input')?.checked]);
const box = (host: HTMLElement, label: string, name: string) =>
  [
    ...(select(host, label)
      .closest('[data-slot="role-action"]')
      ?.querySelectorAll('[data-slot="role-links"] label') ?? []),
  ]
    .find((l) => l.textContent === name)
    ?.querySelector('input');

describe('a new role', () => {
  const openForm = async (features: string[]) => {
    const source = memorySource();
    const host = await open(source, features);
    await click(button(host, 'New role'));
    const form = host.querySelector('[data-slot="role-form"]') as HTMLElement;
    await setValue(form.querySelector('input'), 'Buyer');
    return { source, host, form };
  };
  const made = (source: ReturnType<typeof memorySource>) =>
    live(source).find((o) => o.key === 'x_buyer')?.body;

  it('asks for whom it is with the feature portal, and members are chosen', async () => {
    const { source, form } = await openForm(PORTAL);
    const group = form.querySelector('fieldset[data-slot="role-audience"]') as HTMLElement;
    expect(group.querySelector('legend')?.textContent).toBe('Who holds this role?');
    const radios = [...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((r) => [r.closest('label')?.textContent, r.checked])).toEqual([
      ['Members of the company', true],
      ['Customers in the portal', false],
    ]);
    // One group, so the arrow keys go from one to the other.
    expect(new Set(radios.map((r) => r.name)).size).toBe(1);
    await click(button(form, 'Create role'));
    await settle();
    expect(made(source)).toEqual({ name: { en: 'Buyer' }, grants: {}, rules: {} });
  });

  it('is one for customers when that is chosen, and the next one is for members again', async () => {
    const { source, host, form } = await openForm(PORTAL);
    await click(form.querySelector('input[value="portal"]'));
    await click(button(form, 'Create role'));
    await settle();
    expect(made(source)).toEqual({
      name: { en: 'Buyer' },
      audience: 'portal',
      grants: {},
      rules: {},
    });
    expect(roleButton(host, 'x_buyer').textContent).toBe('Buyer Portal');
    expect(host.querySelector('[data-slot="role-held-by"]')?.textContent).toBe(
      'Customers in the portal hold this role. For members, make a new role.',
    );
    await click(button(host, 'New role'));
    expect(host.querySelector<HTMLInputElement>('input[value="members"]')?.checked).toBe(true);
  });

  it('asks nothing without the feature', async () => {
    const { source, form } = await openForm(['core', 'builder']);
    expect(form.querySelector('[data-slot="role-audience"]')).toBeNull();
    await click(button(form, 'Create role'));
    await settle();
    expect(made(source)).toEqual({ name: { en: 'Buyer' }, grants: {}, rules: {} });
  });
});

describe('a role that is there', () => {
  it('says who holds it and offers no change', async () => {
    const host = await open(await customers(), PORTAL, 'x_customer');
    const work = host.querySelector('[data-slot="role-work"]') as HTMLElement;
    expect(work.textContent).toContain('Customers in the portal hold this role.');
    expect(work.querySelector('[type="radio"]')).toBeNull();
    await click(roleButton(host, 'sales'));
    expect(host.querySelector('[data-slot="role-held-by"]')?.textContent).toBe(
      'Members of the company hold this role. For customers, make a new role.',
    );
    expect(host.querySelector('[data-slot="role-grants"]')).not.toBeNull();
    expect(optionsOf(select(host, 'Read: Companies')).map(([value]) => value)).toEqual([
      'none',
      'all',
      'own',
      'condition',
    ]);
  });

  it('without the feature a role for customers is marked and nothing else is new', async () => {
    const source = await customers({
      [COMPANY]: { read: { allow: true, when: PORTAL_RECORD } },
    });
    const host = await open(source, ['core', 'builder'], 'x_customer');
    expect(roleButton(host, 'x_customer').textContent).toContain('Portal');
    expect(host.querySelector('[data-slot="role-held-by"]')).not.toBeNull();
    expect(host.querySelector('[data-slot="role-grants"]')).toBeNull();
    // What the server would refuse is not offered; what is stored is shown.
    expect(select(host, 'Read: Companies').value).toBe('record');
    expect(optionsOf(select(host, 'Update: Contacts')).map(([value]) => value)).toEqual([
      'none',
      'own',
      'all',
      'condition',
    ]);
    await click(roleButton(host, 'sales'));
    expect(host.querySelector('[data-slot="role-held-by"]')).toBeNull();
  });

  it('has no permissions; stored ones are one line and go at once', async () => {
    const source = await customers({}, { grants: { customize: true, manageMembers: true } });
    const host = await open(source, PORTAL, 'x_customer');
    expect(host.querySelector('[data-slot="role-grants"]')).toBeNull();
    const place = host.querySelector('[data-slot="role-no-grants"]') as HTMLElement;
    expect(place.textContent).toContain('Customers get no permission in the workspace.');
    expect(place.querySelectorAll('[data-slot="role-stored-grants"]')).toHaveLength(1);
    expect(place.textContent).toContain('Customize, Manage members');
    await click(button(place, 'Take it away'));
    await settle();
    expect(source.calls).toHaveLength(1);
    expect(bodyOf(source)).toEqual({
      name: { en: 'Customer' },
      audience: 'portal',
      grants: {},
      rules: {},
    });
    expect(place.querySelector('button')).toBeNull();
    // The focus does not fall out of the page with the button.
    expect(place.contains(document.activeElement)).toBe(true);
  });

  it('says of its copy that it is for customers too', async () => {
    const host = await open(await customers(), PORTAL, 'x_customer');
    const said = () => document.querySelector('[data-slot="role-copy-notes"]')?.textContent;
    await click(host.querySelector('[data-slot="role-copy-open"]'));
    expect(said()).toContain('The new role is for customers in the portal too.');
    await click(button(document.querySelector('[data-slot="role-copy"]') as HTMLElement, 'Cancel'));
    await click(roleButton(host, 'sales'));
    await click(host.querySelector('[data-slot="role-copy-open"]'));
    expect(said()).not.toContain('customers');
  });
});

describe('what an action reaches', () => {
  it('is one list in this order, with a name for each control', async () => {
    const host = await open(await customers(), PORTAL, 'x_customer');
    for (const action of ['Read', 'Create', 'Update', 'Delete']) {
      expect(optionsOf(select(host, `${action}: Contacts`))).toEqual([
        ['none', 'Not allowed'],
        ['record', 'Their own record'],
        ['linked', 'Linked through …'],
        ['own', 'Records they made themselves'],
        ['all', 'Every record'],
        ['condition', 'Records that match a condition'],
      ]);
    }
  });

  it('writes and shows their own record, what they made and every record, with what it means', async () => {
    const source = await customers();
    const host = await open(source, PORTAL, 'x_customer');
    const cases = [
      ['record', { allow: true, when: PORTAL_RECORD }, ''],
      ['own', { allow: true, when: OWN_RECORDS }, ''],
      ['all', { allow: true }, 'Every customer sees every Company.'],
    ] as const;
    for (const [value, rule, said] of cases) {
      await choose(host, 'Read: Companies', value);
      expect(bodyOf(source).rules).toEqual({ [COMPANY]: { read: rule } });
      expect(select(host, 'Read: Companies').value).toBe(value);
      expect(notes(host, 'Read: Companies')).toBe(said);
    }
    await choose(host, 'Delete: Companies', 'all');
    expect(notes(host, 'Delete: Companies')).toBe('Every customer can delete every Company.');
    await choose(host, 'Create: Companies', 'record');
    expect(notes(host, 'Create: Companies')).toContain('nobody can create one this way');
    await choose(host, 'Read: Companies', 'none');
    expect(bodyOf(source).rules[COMPANY]).not.toHaveProperty('read');
  });

  it('is linked through one field or several, and says what a link still needs', async () => {
    const source = await customers();
    const host = await open(source, PORTAL, 'x_customer');
    const read = 'Read: Contacts';
    await choose(host, read, 'linked');
    // Two fields: which one is the person's choice, and until then nothing is allowed.
    expect(source.calls).toHaveLength(0);
    expect(boxes(host, read)).toEqual([
      ['Employer', false],
      ['Friends', false],
    ]);
    expect(notes(host, read)).toBe('Not allowed until you choose a field.');
    const group = host.querySelector('fieldset[data-slot="role-links"]');
    expect(group?.querySelector('legend')?.textContent).toBe('Read: Contacts, linked through');

    await click(box(host, read, 'Friends'));
    await settle();
    await click(box(host, read, 'Employer'));
    await settle();
    expect(bodyOf(source).rules[CONTACT]).toEqual({
      read: { allow: true, via: [{ field: FRIENDS }, { field: EMPLOYER }] },
    });
    expect(notes(host, read)).toContain(
      'The link “Employer” opens nothing with this role alone: let the role read Companies',
    );
    await choose(host, 'Read: Companies', 'record');
    expect(notes(host, read)).toBe('');

    await click(box(host, read, 'Friends'));
    await click(box(host, read, 'Employer'));
    await settle();
    // The last one taken away allows nothing, never every record.
    expect(bodyOf(source).rules).not.toHaveProperty(CONTACT);
    expect(select(host, read).value).toBe('linked');
  });

  it('takes the only field there is, and says of a new record what the customer chooses', async () => {
    const source = await customers();
    const host = await open(source, PORTAL, 'x_customer');
    await choose(host, 'Create: Companies', 'linked');
    const via = [{ field: PARENT }];
    expect(bodyOf(source).rules).toEqual({ [COMPANY]: { create: { allow: true, via } } });
    expect(notes(host, 'Create: Companies')).toContain(
      'The customer then chooses the record it hangs on.',
    );
    await click(host.querySelector('[data-type-key="company"] button[aria-expanded]'));
    await setValue(select(host, 'Parent in Companies'), 'readonly');
    await settle();
    expect(notes(host, 'Create: Companies')).not.toContain('then chooses');
    expect(notes(host, 'Create: Companies')).toContain('the field “Parent” is read-only or hidden');
  });

  it('shows a link through a field that is gone, so that it can be taken away', async () => {
    const via = [{ field: newId() }, { field: EMPLOYER }];
    const source = await customers({ [CONTACT]: { read: { allow: true, via } } });
    const host = await open(source, PORTAL, 'x_customer');
    await click(box(host, 'Read: Contacts', 'A field that no longer exists'));
    await settle();
    expect(bodyOf(source).rules[CONTACT]?.read?.via).toEqual([{ field: EMPLOYER }]);
  });

  it('a condition allows nothing before its first line, and again without one', async () => {
    const source = await customers({ [COMPANY]: { read: { allow: true } } });
    const host = await open(source, PORTAL, 'x_customer');
    const read = 'Read: Companies';
    await choose(host, read, 'condition');
    expect(bodyOf(source).rules).toEqual({});
    expect(notes(host, read)).toBe('Not allowed until the condition has a finished line.');
    const editor = () => host.querySelector('[data-slot="condition-editor"]') as HTMLElement;
    await click(editor().querySelector('.ruleGroup-addRule'));
    await settle();
    await setValue(editor().querySelector('select.rule-fields'), NAME_FIELD);
    await setValue(editor().querySelector('select.rule-operators'), 'empty');
    await settle();
    const when = { v: 1, root: { op: 'empty', arg: { field: NAME_FIELD } } };
    expect(bodyOf(source).rules[COMPANY]?.read).toEqual({ allow: true, when });
    expect(notes(host, read)).toBe('');
    await click(editor().querySelector('.rule-remove'));
    await settle();
    expect(bodyOf(source).rules).toEqual({});
    expect(select(host, read).value).toBe('condition');
  });

  it('a condition taken off a rule with links leaves them, also when "linked" is chosen then', async () => {
    const when = { v: 1, root: { op: 'empty', arg: { field: EMPLOYER } } } as never;
    const via = [{ field: EMPLOYER }, { field: FRIENDS }];
    const source = await customers({ [CONTACT]: { read: { allow: true, when, via } } });
    const host = await open(source, PORTAL, 'x_customer');
    const read = 'Read: Contacts';
    expect(select(host, read).value).toBe('condition');
    const action = select(host, read).closest('[data-slot="role-action"]') as HTMLElement;
    await click(action.querySelector('.rule-remove'));
    await settle();
    expect(bodyOf(source).rules[CONTACT]?.read).toEqual({ allow: true, via });
    expect(select(host, read).value).toBe('condition');
    await choose(host, read, 'linked');
    expect(bodyOf(source).rules[CONTACT]?.read).toEqual({ allow: true, via });
    expect(boxes(host, read)).toEqual([
      ['Employer', true],
      ['Friends', true],
    ]);
  });

  it('says where somebody without a record of their own reaches every record', async () => {
    const all = 'A portal user without a record of their own';
    const not = { v: 1, root: { op: 'not', arg: PORTAL_RECORD.root } } as never;
    const source = await customers({
      [COMPANY]: {
        read: { allow: true, when: not },
        // With links it only narrows them.
        update: { allow: true, when: not, via: [{ field: PARENT }] },
        delete: { allow: true, when: PORTAL_RECORD },
      },
    });
    const host = await open(source, PORTAL, 'x_customer');
    expect(select(host, 'Read: Companies').value).toBe('condition');
    expect(notes(host, 'Read: Companies')).toContain(all);
    expect(notes(host, 'Update: Companies')).not.toContain(all);
    expect(notes(host, 'Delete: Companies')).not.toContain(all);
  });

  it('keeps what it cannot show through every other change', async () => {
    const when = { v: 1, root: { op: 'empty', arg: { field: NAME_FIELD } } } as never;
    const kept = {
      create: { allow: true, via: [{ field: PARENT, action: 'update' }] },
      update: { allow: true, when, via: [{ field: PARENT }] },
      tags: { secret: 'hidden' },
      actions: { export: { allow: false }, approve: { allow: true, via: [{ field: PARENT }] } },
    } as Rules[string];
    const source = await customers({ [COMPANY]: kept }, { tagRules: { money: 'readonly' } });
    const host = await open(source, PORTAL, 'x_customer');
    for (const action of ['Create', 'Update']) {
      expect(select(host, `${action}: Companies`).value).toBe('condition');
      expect(notes(host, `${action}: Companies`)).toContain('They stay as they are.');
    }
    await choose(host, 'Read: Companies', 'record');
    await choose(host, 'Delete: Companies', 'linked');
    await choose(host, 'Delete: Companies', 'none');
    await choose(host, 'Read: Contacts', 'all');
    await click(host.querySelector('[data-type-key="company"] button[aria-expanded]'));
    await setValue(select(host, 'Name in Companies'), 'hidden');
    await setValue(
      byLabel(host, 'Role name') ?? host.querySelector('[data-slot="role-work"] input'),
      'Client',
    );
    await settle();
    expect(bodyOf(source)).toEqual({
      name: { en: 'Client' },
      audience: 'portal',
      grants: {},
      tagRules: { money: 'readonly' },
      rules: {
        [COMPANY]: {
          ...kept,
          read: { allow: true, when: PORTAL_RECORD },
          fields: { [NAME_FIELD]: 'hidden' },
        },
        [CONTACT]: { read: { allow: true } },
      },
    });
  });

  it('works by keyboard: every control is a native one with a name, and none is out of the way', async () => {
    const via = [{ field: EMPLOYER }];
    const source = await customers(
      { [CONTACT]: { read: { allow: true, via } } },
      { grants: { customize: true } },
    );
    const host = await open(source, PORTAL, 'x_customer');
    const work = host.querySelector('[data-slot="role-work"]') as HTMLElement;
    const controls = [
      ...work.querySelectorAll<HTMLElement>(
        '[data-slot="role-action"] :is(select, input), [data-slot="role-no-grants"] button',
      ),
    ];
    expect(controls.length).toBeGreaterThan(8);
    for (const el of controls) {
      const name = el.getAttribute('aria-label') ?? (el.closest('label') ?? el).textContent;
      expect(name?.trim(), el.outerHTML).not.toBe('');
      expect(el.tabIndex, el.outerHTML).toBe(0);
    }
  });
});

describe('a refusal at the draft', () => {
  it('that stops publishing is said in words in the list of problems, with the name of the role', async () => {
    const source = await customers({}, { grants: { customize: true } });
    const load = source.load;
    source.load = async () => ({
      ...(await load()),
      issues: [{ path: `objects.${CUSTOMER}`, code: 'portal_role_grant' }],
    });
    const host = await open(source, PORTAL, 'x_customer');
    const lines = [...host.querySelectorAll('[data-slot="draft-issues"] li')];
    expect(lines.map((l) => l.textContent)).toEqual([
      'Customer: A role for customers cannot hold permissions of members.',
    ]);
  });

  const refuse = (source: ReturnType<typeof memorySource>, code: string) => {
    source.apply = async () => {
      const issues = [{ path: `objects.${CUSTOMER}`, code }];
      throw Object.assign(new Error('Invalid input'), { data: { issues } });
    };
  };
  it.each([
    ['portal_role_grant', 'A role for customers cannot hold permissions of members.'],
    ['audience_changed', 'cannot be changed once it was published. Make a new role.'],
  ])(
    '%s is said in words at the role, once, and the role is shown as the draft has it',
    async (code, words) => {
      const source = await customers();
      const host = await open(source, PORTAL, 'x_customer');
      refuse(source, code);
      await choose(host, 'Read: Companies', 'record');
      expect(host.querySelector('[data-slot="role-refusal"]')?.textContent).toContain(words);
      expect(host.textContent?.split(words)).toHaveLength(2);
      expect(host.querySelector('[data-slot="builder-error"]')).toBeNull();
      expect(host.querySelector('[data-slot="roles-refused"]')?.textContent).toContain('Customer');
      const [mark] =
        roleButton(host, 'x_customer').getAttribute('aria-describedby')?.split(' ') ?? [];
      expect(host.querySelector(`[id="${mark}"]`)?.textContent).toBe('Refused');
      expect(select(host, 'Read: Companies').value).toBe('none');
    },
  );
});

describe('what is not finished', () => {
  const read = 'Read: Companies';
  const empty = { v: 1, root: { op: 'empty', arg: { field: NAME_FIELD } } } as never;
  const editor = (host: ParentNode) =>
    host.querySelector('[data-slot="condition-editor"]') as HTMLElement;

  it('holds publishing back until a link or a line is there, or the choice is left', async () => {
    const source = await customers({ [COMPANY]: { delete: { allow: true } } });
    const host = await open(source, PORTAL, 'x_customer');
    expect(mayPublish(host)).toBe(true);
    await choose(host, 'Read: Contacts', 'linked');
    expect(mayPublish(host)).toBe(false);
    await click(box(host, 'Read: Contacts', 'Employer'));
    await settle();
    expect(mayPublish(host)).toBe(true);
    await choose(host, read, 'condition');
    expect(mayPublish(host)).toBe(false);
    await choose(host, read, 'none');
    expect(mayPublish(host)).toBe(true);
    // Leaving the role leaves what was begun in it.
    await choose(host, read, 'condition');
    await click(roleButton(host, 'sales'));
    expect(mayPublish(host)).toBe(true);
  });

  it('an unfinished condition is not saved and holds publishing', async () => {
    const source = await customers({ [COMPANY]: { read: { allow: true, when: empty } } });
    const host = await open(source, PORTAL, 'x_customer');
    await click(editor(host).querySelector('.ruleGroup-addRule'));
    await settle();
    expect(mayPublish(host)).toBe(false);
    expect(notes(host, read)).toBe('Not stored yet: finish the condition.');
    // The first one taken away: what is left is no condition yet, and the stored one stays.
    await click(editor(host).querySelector('.rule-remove'));
    await settle();
    expect(source.calls).toHaveLength(0);
    expect(bodyOf(source).rules[COMPANY]?.read).toEqual({ allow: true, when: empty });
    expect(mayPublish(host)).toBe(false);
    // Another choice ends it.
    await choose(host, read, 'own');
    expect(mayPublish(host)).toBe(true);
    expect(bodyOf(source).rules[COMPANY]?.read).toEqual({ allow: true, when: OWN_RECORDS });
  });

  it('a condition emptied on a rule with links is a choice, and holds nothing back', async () => {
    const via = [{ field: PARENT }];
    const source = await customers({ [COMPANY]: { read: { allow: true, when: empty, via } } });
    const host = await open(source, PORTAL, 'x_customer');
    await click(editor(host).querySelector('.rule-remove'));
    await settle();
    expect(bodyOf(source).rules[COMPANY]?.read).toEqual({ allow: true, via });
    expect(mayPublish(host)).toBe(true);
  });

  // Review of the merge of main 76bcacd23a: the list still says "Records that match a condition",
  // no line stands there and nothing is held back, while the links alone are the rule. The page
  // says so, with the fields.
  it('says that the links alone decide where a rule with links has no condition', async () => {
    const alone = 'There is no condition now, so the links alone decide: Parent.';
    const via = [{ field: PARENT }];
    const source = await customers({
      [COMPANY]: {
        read: { allow: true, when: empty, via },
        // Never had one: a link that asks for more than reading has no choice of its own.
        update: { allow: true, via: [{ field: PARENT, action: 'update' }, { field: newId() }] },
        delete: { allow: true, when: empty },
      },
    } as Rules);
    const host = await open(source, PORTAL, 'x_customer');
    expect(notes(host, read)).not.toContain('the links alone');
    expect(notes(host, 'Update: Companies')).toContain(
      'There is no condition now, so the links alone decide: Parent, A field that no longer exists.',
    );
    await click(editor(host).querySelector('.rule-remove'));
    await settle();
    expect(select(host, read).value).toBe('condition');
    expect(notes(host, read)).toContain(alone);
    // A line begun changes nothing of what is stored: it is still said.
    await click(editor(host).querySelector('.ruleGroup-addRule'));
    await settle();
    expect(notes(host, read)).toContain(alone);
    expect(notes(host, read)).toContain('Not stored yet: finish the condition.');
    // Without links an emptied condition allows nothing, and says that.
    const remove = select(host, 'Delete: Companies')
      .closest('[data-slot="role-action"]')
      ?.querySelector('.rule-remove');
    await click(remove as HTMLElement);
    await settle();
    expect(notes(host, 'Delete: Companies')).toBe(
      'Not allowed until the condition has a finished line.',
    );
  });

  it('is gone after a refusal: what is stored shows again', async () => {
    const source = await customers({ [COMPANY]: { read: { allow: true, when: empty } } });
    const host = await open(source, PORTAL, 'x_customer');
    source.apply = async () => {
      throw Object.assign(new Error('Invalid input'), { data: { issues: [] } });
    };
    await click(editor(host).querySelector('.rule-remove'));
    await settle();
    expect(select(host, read).value).toBe('condition');
    expect(editor(host).querySelectorAll('.rule')).toHaveLength(1);
    expect(notes(host, read)).toBe('');
    expect(mayPublish(host)).toBe(true);
  });
});

describe('a stored rule', () => {
  it('that allows nothing stays as it is', async () => {
    const refused = { allow: false, via: [{ field: PARENT }] };
    const source = await customers({
      [COMPANY]: { read: refused, update: { allow: false } },
    } as Rules);
    const host = await open(source, PORTAL, 'x_customer');
    const read = 'Read: Companies';
    expect(select(host, read).value).toBe('none');
    await choose(host, 'Delete: Companies', 'own');
    expect(bodyOf(source).rules[COMPANY]).toEqual({
      read: refused,
      update: { allow: false },
      delete: { allow: true, when: OWN_RECORDS },
    });
    await choose(host, read, 'condition');
    expect(notes(host, read)).not.toContain('links');
    const editor = () => host.querySelector('[data-slot="condition-editor"]') as HTMLElement;
    await click(editor().querySelector('.ruleGroup-addRule'));
    await click(editor().querySelector('.rule-remove'));
    await settle();
    // Emptied again: what is stored stays.
    expect(bodyOf(source).rules[COMPANY]?.read).toEqual(refused);
  });

  it('with links or role variables is only shown without a feature for them', async () => {
    const not = { v: 1, root: { op: 'not', arg: PORTAL_RECORD.root } } as never;
    const source = await customers({
      [COMPANY]: {
        read: { allow: true, when: PORTAL_RECORD },
        update: { allow: true, when: not },
        delete: { allow: true, when: OWN_RECORDS },
      },
      [CONTACT]: { read: { allow: true, via: [{ field: EMPLOYER }] } },
    });
    const host = await open(source, ['core', 'builder'], 'x_customer');
    for (const label of ['Read: Companies', 'Update: Companies', 'Read: Contacts']) {
      expect(select(host, label).disabled).toBe(true);
      expect(notes(host, label)).toContain('Your plan does not include this kind of rule');
    }
    expect(box(host, 'Read: Contacts', 'Employer')?.disabled).toBe(true);
    const words = select(host, 'Update: Companies').closest('[data-slot="role-action"]');
    expect(words?.querySelector('[data-slot="condition-words"]')?.textContent).toContain(
      "the portal user's own record",
    );
    expect(words?.querySelector('[data-slot="condition-editor"] button')).toBeNull();
    // What needs no feature stays a choice.
    expect(select(host, 'Delete: Companies').disabled).toBe(false);
  });
});

describe('what holds for every role', () => {
  const TAGS = [...PORTAL, 'access.tags'];
  const typeBox = (host: ParentNode) =>
    host.querySelector('[data-slot="role-type"][data-type-key="x_contact"]') as HTMLElement;
  const tagged = (id: string, key: string, name: string, order: number, tags: string[]) =>
    field(id, key, name, order, { typeId: CONTACT, type: 'text', unique: true, tags });

  it('tag rules, named actions and what a field is in the end stand for customers too', async () => {
    const source = await customers(
      { [CONTACT]: { read: { allow: true }, create: { allow: true } } },
      { tagRules: { secret: 'hidden' } },
    );
    await source.apply(source.state(), [tagged(newId(), 'x_code', 'Code', 40, ['secret'])]);
    const host = await open(source, TAGS, 'x_customer');
    expect(host.querySelectorAll('[data-slot="role-work"] [data-slot="role-tags"]')).toHaveLength(
      1,
    );
    const parts = [...typeBox(host).querySelectorAll('button[aria-expanded="false"]')];
    for (const part of parts) await click(part);
    await settle();
    expect(typeBox(host).querySelector('[data-slot="role-tags"]')).not.toBeNull();
    expect(typeBox(host).querySelector('[data-action="actions.export"]')).not.toBeNull();
    const code = typeBox(host).querySelector('[data-field-key="x_code"]') as HTMLElement;
    expect(code.querySelector('select')?.value).toBe('visible');
    expect(code.querySelector('[data-slot="role-field-state"]')?.textContent).toBe(
      'Hidden by the tag Secret',
    );
  });

  it('the stricter of a field and its tags says what customers can try or choose', async () => {
    const LINK = newId();
    const rules = {
      [CONTACT]: {
        read: { allow: true },
        create: { allow: true, via: [{ field: LINK }] },
        fields: { [FRIENDS]: 'readonly' },
      },
    } as Rules;
    const make = async (tagRules: RoleBody['tagRules']) => {
      const source = await customers(rules, { tagRules });
      await source.apply(source.state(), [
        tagged(newId(), 'x_code', 'Code', 40, ['secret']),
        field(LINK, 'x_boss', 'Boss', 50, {
          typeId: CONTACT,
          type: 'reference',
          targetTypeId: COMPANY,
          tags: ['secret'],
        }),
      ]);
      return open(source, TAGS, 'x_customer');
    };
    const tried = (host: ParentNode) =>
      typeBox(host).querySelector('[data-slot="portal-note"]')?.textContent;
    const open_ = await make({});
    expect(tried(open_)).toBe('A customer can find out by trying whether a value exists: Code');
    expect(notes(open_, 'Create: Contacts')).toContain('The customer then chooses the record');
    for (const access of ['readonly', 'hidden'] as const) {
      view?.unmount();
      const host = await make({ secret: access });
      expect(tried(host)).toBe('');
      expect(notes(host, 'Create: Contacts')).not.toContain('The customer then chooses');
      expect(notes(host, 'Create: Contacts')).toContain('the field “Boss” is read-only or hidden');
    }
  });
});
