// Fields by tag in the role editor (TUI02S08a): the rules of the role and of one record type, what
// each field is in the end and why, the fields a looser rule opens, the most rules, and the keys.
import { type RoleBody, TAG_RULES_MAX } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TagRules } from '../../src/roles-editor/TagRules.tsx';
import { EMAIL, MINIMUM, PHONE, QUANTITY, TYPE_ID } from '../condition/cases.ts';
import { byText } from '../condition/kit.tsx';
import { click, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import {
  dealBox,
  expand,
  inDraft,
  openRuleRole,
  openSection,
  roleButton,
  ruleRoleIn,
  ruleSource,
  select,
  settle,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const KEYS = ['core', 'builder', 'access.tags'];
const READ = { read: { allow: true } };
const WHOLE = 'Tag Personal data in every record type';

async function open(
  change: Parameters<typeof inDraft>[1],
  features = KEYS,
  typeRule: unknown = READ,
) {
  const source = await ruleSource(typeRule);
  await inDraft(source, change);
  const opened = await openSection('Roles', source, features);
  view = opened.view;
  await openRuleRole(opened.host);
  return { host: opened.host, source };
}
const fieldOf = (host: ParentNode, name: string) =>
  [...dealBox(host).querySelectorAll('[data-field-key]')].find((li) =>
    li.querySelector(`select[aria-label="${name} in Deals"]`),
  ) as HTMLElement;
/** What the list says of a field in the end. */
const stateOf = (host: ParentNode, name: string) =>
  fieldOf(host, name).querySelector('[data-slot="role-field-state"]')?.textContent;
const wholeRules = (host: ParentNode) =>
  host.querySelector('[data-slot="role-work"] > section [data-slot="role-tags"]') as HTMLElement;
const rowTags = (box: ParentNode) =>
  [...box.querySelectorAll<HTMLElement>('[data-tag]')].map((x) => x.dataset.tag);

describe('fields by tag', () => {
  it('has a row for the built-in tags, those on a field and those a rule names', async () => {
    const { host } = await open({
      tags: { [EMAIL]: ['mailing', 'personal'] },
      role: { tagRules: { nobody_has_it: 'hidden' } },
    });
    const all = ['personal', 'financial', 'secret', 'mailing', 'nobody_has_it'];
    expect(rowTags(wholeRules(host))).toEqual(all);
    expect(select(host, 'Tag nobody_has_it in every record type').value).toBe('hidden');
    await expand(host, 'Fields');
    expect(rowTags(dealBox(host).querySelector('[data-slot="role-tags"]') as HTMLElement)).toEqual(
      all,
    );
    expect(host.querySelector('[data-slot="role-tags-unused"]')).toBeNull();
  });

  it('says so when no field has a tag, and still takes a rule for later', async () => {
    const { host, source } = await open({});
    expect(host.querySelector('[data-slot="role-tags-unused"]')?.textContent).toContain(
      'No field has a tag yet',
    );
    await setValue(select(host, 'Tag Secret in every record type'), 'hidden');
    await settle();
    expect(ruleRoleIn(source).tagRules).toEqual({ secret: 'hidden' });
  });

  it('writes a rule for the role and one for the type, and says what each field is', async () => {
    const { host, source } = await open({ tags: { [PHONE]: ['personal'], [EMAIL]: ['personal'] } });
    await expand(host, 'Fields');
    expect(stateOf(host, 'Phone')).toBe('Visible');
    await setValue(select(host, WHOLE), 'readonly');
    await settle();
    expect(stateOf(host, 'Phone')).toBe('Read-only by the tag Personal data');
    expect(byText(dealBox(host), 'Fields (2 limited)')).toBeDefined();
    await setValue(select(host, 'Tag Personal data in Deals'), 'hidden');
    await settle();
    expect(stateOf(host, 'Phone')).toBe('Hidden by the tag Personal data');
    await setValue(select(host, 'Phone in Deals'), 'hidden');
    await settle();
    expect(stateOf(host, 'Phone')).toBe(
      'Hidden by the choice for this field and by the tag Personal data',
    );
    expect(select(host, 'Phone in Deals').getAttribute('aria-describedby')).toBe(
      fieldOf(host, 'Phone').querySelector('[data-slot="role-field-state"]')?.id,
    );
    expect(ruleRoleIn(source)).toStrictEqual({
      name: { en: 'Rules' },
      grants: {},
      rules: {
        [TYPE_ID]: { ...READ, tags: { personal: 'hidden' }, fields: { [PHONE]: 'hidden' } },
      },
      tagRules: { personal: 'readonly' },
    });
    expect(source.calls).toHaveLength(3);
  });

  it('says what a calculated field comes from when its own input is hidden', async () => {
    const { host } = await open({ computed: [MINIMUM, 'x_field_2 * 2'] });
    await expand(host, 'Fields');
    const quantity = fieldOf(host, 'Quantity');
    expect(quantity.dataset.fieldKey).toBe('x_field_2');
    expect(stateOf(host, 'Minimum')).toBe('Read-only, because it is calculated');
    await setValue(select(host, 'Quantity in Deals'), 'hidden');
    await settle();
    expect(stateOf(host, 'Quantity')).toBe('Hidden by the choice for this field');
    expect(stateOf(host, 'Minimum')).toBe('Hidden, because it is calculated from Quantity');
    expect(QUANTITY).not.toBe(MINIMUM);
  });
});

describe('a looser rule', () => {
  const start = {
    tags: { [PHONE]: ['personal'], [EMAIL]: ['personal'] },
    role: { tagRules: { personal: 'hidden', x_other: 'readonly' } } as Partial<RoleBody>,
  };
  const question = (host: ParentNode) => host.querySelector('[data-slot="role-tag-opens"]');

  it('names the fields the role will see again before anything is written', async () => {
    const { host, source } = await open(start);
    await setValue(select(host, WHOLE), '');
    await settle();
    expect(question(host)?.querySelector('[role="alert"]')?.textContent).toBe(
      'The role will see these fields again: Mail address (Deals), Phone (Deals).',
    );
    expect(source.calls).toEqual([]);
    expect(select(host, WHOLE).value).toBe('hidden');
    await click(byText(question(host) as HTMLElement, 'Keep the rule'));
    expect(question(host)).toBeNull();
    expect(document.activeElement).toBe(select(host, WHOLE));
    expect(source.calls).toEqual([]);

    await setValue(select(host, WHOLE), '');
    await click(byText(question(host) as HTMLElement, 'Change the rule'));
    await settle();
    expect(document.activeElement).toBe(select(host, WHOLE));
    expect(ruleRoleIn(source).tagRules).toStrictEqual({ x_other: 'readonly' });
    // The rule was the last to name this tag nowhere else: its row stays, to be set back.
    await setValue(select(host, 'Tag x_other in every record type'), '');
    await settle();
    expect(ruleRoleIn(source)).not.toHaveProperty('tagRules');
    expect(select(host, 'Tag x_other in every record type').value).toBe('');
  });

  it('asks for read-only instead of hidden too, and for a field to be written again', async () => {
    const { host } = await open(start, KEYS, { ...READ, update: { allow: true } });
    await setValue(select(host, WHOLE), 'readonly');
    expect(question(host)?.textContent).toContain('will see these fields again');
    await click(byText(question(host) as HTMLElement, 'Change the rule'));
    await settle();
    await setValue(select(host, WHOLE), '');
    expect(question(host)?.textContent).toContain(
      'The role will be able to change these fields again: Mail address (Deals), Phone (Deals).',
    );
  });

  it('asks nothing when no field opens, and forgets a question another change made old', async () => {
    const { host, source } = await open({ ...start, tags: { [PHONE]: ['personal'] } });
    await expand(host, 'Fields');
    await setValue(select(host, 'Phone in Deals'), 'hidden');
    await settle();
    await setValue(select(host, WHOLE), '');
    await settle();
    expect(question(host)).toBeNull();
    expect(ruleRoleIn(source).tagRules).toStrictEqual({ x_other: 'readonly' });
    await setValue(select(host, WHOLE), 'hidden');
    await setValue(select(host, 'Phone in Deals'), 'visible');
    await settle();
    await setValue(select(host, WHOLE), '');
    expect(question(host)).not.toBeNull();
    await click(host.querySelector('[data-slot="role-grants"] input'));
    await settle();
    expect(question(host)).toBeNull();
    expect(ruleRoleIn(source).tagRules).toMatchObject({ personal: 'hidden' });
  });
});

describe('the most tag rules, and what nobody knows here', () => {
  const twenty = Object.fromEntries(
    Array.from({ length: TAG_RULES_MAX }, (_, i) => [`made_${i}`, i % 2 ? 'hidden' : 'readonly']),
  ) as RoleBody['tagRules'] & object;

  it('leaves unknown tags, 20 rules and unknown named actions as they are', async () => {
    const rule = {
      ...READ,
      tags: twenty,
      actions: { approve: { allow: false }, not_known: { allow: true } },
    };
    const { host, source } = await open({ role: { tagRules: twenty } }, KEYS, rule);
    await expand(host, 'Fields');
    await expand(host, 'Export');
    await click(host.querySelector('[data-slot="role-grants"] input'));
    await settle();
    expect(ruleRoleIn(source)).toStrictEqual({
      name: { en: 'Rules' },
      grants: { customize: true },
      rules: { [TYPE_ID]: rule },
      tagRules: twenty,
    });
  });

  it('refuses the 21st in words, for the role and for the type, and changes one of the 20', async () => {
    const { host, source } = await open({ role: { tagRules: twenty } }, KEYS, {
      ...READ,
      tags: twenty,
    });
    await expand(host, 'Fields');
    for (const label of [WHOLE, 'Tag Personal data in Deals']) {
      await setValue(select(host, label), 'hidden');
      await settle();
      const described = select(host, label).getAttribute('aria-describedby') as string;
      const alert = document.getElementById(described);
      expect(alert?.getAttribute('role')).toBe('alert');
      expect(alert?.textContent).toBe(
        'There are already 20 tag rules here, the most allowed. Remove one first.',
      );
      expect(select(host, label).value).toBe('');
    }
    expect(source.calls).toEqual([]);
    await setValue(select(host, 'Tag made_0 in every record type'), 'hidden');
    await settle();
    expect(ruleRoleIn(source).tagRules).toStrictEqual({ ...twenty, made_0: 'hidden' });
    // One less, one more.
    await setValue(select(host, 'Tag made_1 in every record type'), '');
    await setValue(select(host, WHOLE), 'readonly');
    await settle();
    expect(Object.keys(ruleRoleIn(source).tagRules ?? {})).toHaveLength(TAG_RULES_MAX);
  });
});

it('a tag with the name of a built-in member is a tag like any other', async () => {
  const { host, source } = await open({
    tags: { [PHONE]: ['constructor'] },
    role: {
      tagRules: Object.fromEntries(
        Array.from({ length: TAG_RULES_MAX }, (_, i) => [`made_${i}`, 'hidden' as const]),
      ),
    },
  });
  const label = 'Tag constructor in every record type';
  await setValue(select(host, label), 'hidden');
  await settle();
  expect(source.calls).toEqual([]);
  expect(host.textContent).toContain('There are already 20 tag rules here');
});

describe('without access.tags', () => {
  const OFF = ['core', 'builder'];

  it('the rules are words, and the fields still say what holds', async () => {
    const { host } = await open(
      { tags: { [PHONE]: ['personal'] }, role: { tagRules: { personal: 'hidden' } } },
      OFF,
      { ...READ, tags: { x_mine: 'readonly' } },
    );
    expect(wholeRules(host).textContent).toContain('Personal data: Hidden');
    expect(wholeRules(host).textContent).toContain('These rules hold');
    await expand(host, 'Fields');
    const ofType = dealBox(host).querySelector('[data-slot="role-tags"]');
    expect(ofType?.textContent).toContain('x_mine: Read-only');
    expect(host.querySelectorAll('[data-slot="role-tags"] select')).toHaveLength(0);
    expect(stateOf(host, 'Phone')).toBe('Hidden by the tag Personal data');
  });

  it('a role without a rule only reads that the plan has none', async () => {
    const { host } = await open({}, OFF);
    expect(wholeRules(host).textContent).toContain('Your plan does not include tag rules.');
    await expand(host, 'Fields');
    expect(dealBox(host).querySelector('[data-slot="role-tags"]')).toBeNull();
  });

  it.each([
    ['access.tags', 'Your plan no longer includes tag rules'],
    ['access.rules', 'Your plan no longer includes rules by unit, colleague or link'],
    ['some.other', 'Your plan no longer includes a part of this change'],
  ])('a key that went off meanwhile is said in words: %s', async (key, words) => {
    const { host, source } = await open({});
    const apply = source.apply.bind(source);
    source.apply = async () => {
      throw Object.assign(new Error('Validation failed'), {
        code: 'VALIDATION',
        data: { issues: [{ path: 'ops.0', code: 'feature_off', message: key }] },
      });
    };
    await setValue(select(host, WHOLE), 'hidden');
    await settle();
    const refused = host.querySelector('[data-slot="role-refused"]');
    expect(refused?.getAttribute('role')).toBe('alert');
    expect(refused?.textContent).toContain(words);
    expect(host.textContent).not.toContain(key);
    expect(host.querySelector('[data-slot="builder-error"]')).toBeNull();
    expect(select(host, WHOLE).value).toBe('');
    // The next change that is taken ends it.
    source.apply = apply;
    await setValue(select(host, 'Read: Deals'), 'own');
    await settle();
    expect(host.querySelector('[data-slot="role-refused"]')).toBeNull();
  });
});

it('a role that is left and opened again shows no question of before', async () => {
  const { host } = await open({
    tags: { [PHONE]: ['personal'] },
    role: { tagRules: { personal: 'hidden' } },
  });
  await setValue(select(host, WHOLE), '');
  await act(async () => roleButton(host, 'sales').click());
  await openRuleRole(host);
  expect(host.querySelector('[data-slot="role-tag-opens"]')).toBeNull();
});

it('asks before a looser rule also where the fields of the draft cannot be read', async () => {
  const onBody = vi.fn();
  const body: RoleBody = {
    name: { en: 'Role' },
    grants: {},
    rules: {},
    tagRules: { secret: 'hidden' },
  };
  view = mount();
  const { host } = view;
  await view.render(
    <TagRules
      roleId="r"
      body={body}
      tags={[]}
      schema={undefined}
      names={{ field: (id) => id, type: (id) => id }}
      editable
      onBody={onBody}
    />,
  );
  const secret = 'Tag Secret in every record type';
  for (const looser of ['readonly', '']) {
    await setValue(select(host, secret), looser);
    expect(host.querySelector('[data-slot="role-tag-opens"] [role="alert"]')?.textContent).toBe(
      'The role may see or change more fields with this. We cannot tell which ones, because the fields of this draft cannot be read.',
    );
    expect(onBody).not.toHaveBeenCalled();
  }
  await click(byText(host, 'Change the rule'));
  expect(onBody).toHaveBeenLastCalledWith({ name: { en: 'Role' }, grants: {}, rules: {} });
  // A stricter one takes nothing back: nothing is asked.
  await setValue(select(host, WHOLE), 'hidden');
  expect(host.querySelector('[data-slot="role-tag-opens"]')).toBeNull();
  expect(onBody).toHaveBeenCalledTimes(2);
});
