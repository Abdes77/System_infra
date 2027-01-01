// What the builder says where a role for customers of the portal is named or concerned (TUI23S16,
// QU23.35 to QU23.37): the mark in all six role pickers, the sentences under them, a block the
// portal does not draw, a field customers see, and a unique value a customer can try.
import { readFileSync } from 'node:fs';
import { blockAudiences, createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { DraftOp, RoleBody } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Builder, type BuilderApi, type BuilderProps, RolePicker } from '../src/index.tsx';
import { portalRolesIn, rolePickerRoles } from '../src/portal-notes.tsx';
import { connectionsClient, draftSource, id as sourceId } from './datasource-editor/helpers.tsx';
import {
  chooseRole,
  click,
  i18n,
  type Mounted,
  mount,
  pickerOf,
  setValue,
} from './forms/helpers.tsx';
import {
  COMPANY,
  id,
  live,
  memorySource,
  NAME_FIELD,
  SALES,
  settle,
} from './schema-editor/helpers.tsx';

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await i18n.changeLanguage('en');
});

const registry = createRegistry();
registerStandardBlocks(registry);
const MEMBERS_BLOCK = registry.list().find((d) => !blockAudiences(d).includes('portal'));
if (!MEMBERS_BLOCK) throw new Error('every block is for the portal');

const CUSTOMER = id(60);
const SUPPLIER = id(61);
const VIEW = id(70);
const PAGE = id(80);
const t = (key: string, values?: Record<string, unknown>) =>
  String(i18n.t(`builder:${key}`, values ?? {}));
const NONE = 'Customers see this only when a portal role is named';
const NAMED = 'Members without one of these roles no longer see it';
const BLOCK = 'Customers do not see this block';
const FIELD = 'Customers see this field unless the role hides it';
const UNIQUE = 'A customer can find out by trying whether a value exists';
const ALL = [
  'core',
  'builder',
  'portal',
  'builder.role_apps',
  'builder.role_preview',
  'views.core',
];
const WITHOUT = ALL.filter((f) => f !== 'portal');

const add = (objectId: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id: objectId, kind, key, body } }) as unknown as DraftOp;
const role = (roleId: string, key: string, name: string, rules: RoleBody['rules'] = {}) =>
  add(roleId, 'role', key, { name: { en: name }, audience: 'portal', grants: {}, rules });

const openView = add(VIEW, 'view', 'x_open', {
  name: { en: 'Open' },
  typeId: COMPANY,
  columns: [NAME_FIELD],
});
const page = (roles?: string[], blockRoles?: string[]) =>
  add(PAGE, 'page', 'x_portal', {
    title: { en: 'For them' },
    params: [],
    vars: [],
    ...(roles ? { roles } : {}),
    root: {
      id: id(81),
      type: MEMBERS_BLOCK.type,
      v: MEMBERS_BLOCK.version,
      settings: {},
      ...(blockRoles ? { roles: blockRoles } : {}),
      children: [{ id: id(82), type: MEMBERS_BLOCK.type, v: MEMBERS_BLOCK.version, settings: {} }],
    },
  });

async function open(ops: DraftOp[], section: string, features: string[] = ALL) {
  const source = memorySource();
  if (ops.length > 0) await source.apply(await source.load(), ops);
  const api = { me: { get: vi.fn(async () => ({ features })) }, builder: {} };
  const preview = {
    config: { resolved: vi.fn(async () => new Promise(() => undefined)) },
  } as unknown as NonNullable<BuilderProps['previewApi']>;
  view = mount();
  await view.render(
    <Builder
      api={api as unknown as BuilderApi}
      registry={registry}
      source={source}
      previewApiFor={() => preview}
    />,
  );
  await settle();
  await press(view.host.querySelector('nav[aria-label="Sections"]') as HTMLElement, section);
  return { host: view.host, source };
}

async function press(root: ParentNode, name: string) {
  const found = [...root.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );
  await click(found);
  await settle();
}
const at = async (host: ParentNode, selector: string) => {
  await click(host.querySelector(selector));
  await settle();
};

/** The sentences drawn, without the empty status regions. */
const said = (root: ParentNode) =>
  [...root.querySelectorAll('[data-slot="portal-note"]')]
    .map((p) => p.textContent)
    .filter((x) => x !== '');
/** The sentence tied to a picker by `aria-describedby`; '' when none is. */
const tied = (picker: HTMLElement) =>
  (picker.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((x) => picker.ownerDocument.getElementById(x))
    .filter((e) => e?.getAttribute('data-slot') === 'portal-note')
    .map((e) => e?.textContent)
    .join('');

/** The accessible name of an option: its `aria-label`, else its words that are not hidden. */
const optionName = async (picker: HTMLElement, key: string) => {
  await act(async () => picker.querySelector<HTMLInputElement>('[role="combobox"]')?.focus());
  const option = picker.querySelector(`[role="option"][data-role-key="${key}"]`) as HTMLElement;
  return option.getAttribute('aria-label') ?? spoken(option);
};
const spoken = (el: Element) => {
  const copy = el.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent;
};

/** The picker marks the portal role and no other one. */
async function marks(picker: HTMLElement) {
  expect(await optionName(picker, 'x_customer')).toBe('Customer, portal');
  expect(
    picker.querySelector('[data-role-key="x_customer"] [data-slot="role-picker-portal"]')
      ?.textContent,
  ).toBe('Portal');
  expect(await optionName(picker, 'sales')).toBe('Salessales');
}

/** Both sentences of a place that names roles, as a member role and a portal role are chosen. */
async function sentences(picker: () => HTMLElement) {
  expect(tied(picker())).toBe(NONE);
  await chooseRole(picker(), 'sales', 'sales');
  expect(tied(picker())).toBe(NONE);
  await chooseRole(picker(), 'customer', 'x_customer');
  expect(tied(picker())).toBe(NAMED);
  expect(picker().parentElement?.querySelector('[data-slot="portal-note"]')?.role).toBe('status');
  await chooseRole(picker(), 'customer', 'x_customer');
  expect(tied(picker())).toBe(NONE);
}

const customer = role(CUSTOMER, 'x_customer', 'Customer');

describe('the list of the picker', () => {
  it('hands on the audience of the draft’s roles', async () => {
    const source = memorySource();
    await source.apply(await source.load(), [customer]);
    const list = rolePickerRoles(live(source));
    expect(list.map((r) => [r.key, r.audience])).toEqual([
      ['admin', undefined],
      ['sales', undefined],
      ['x_customer', 'portal'],
    ]);
    expect(portalRolesIn(live(source)).map((r) => r.id)).toEqual([CUSTOMER]);
  });
});

describe('page and block', () => {
  const openPage = async (roles?: string[], features = ALL) => {
    const o = await open([customer, page(roles)], 'Pages', features);
    await at(o.host, '[data-page-key="x_portal"]');
    return o;
  };

  it('marks the role and says what naming one means for the page', async () => {
    const { host } = await openPage();
    const picker = () => pickerOf(host, t('pages.page.roles'));
    await marks(picker());
    await sentences(picker);
  });

  it('marks the role in the block picker, and says which blocks customers do not see', async () => {
    const { host } = await openPage();
    const block = () => pickerOf(host, t('pages.blockRoles.title'));
    await marks(block());
    expect(said(host)).toEqual([NONE]);
    const pagePicker = () => pickerOf(host, t('pages.page.roles'));
    await chooseRole(pagePicker(), 'customer', 'x_customer');
    await settle(400);
    expect(tied(block())).toBe(BLOCK);
    expect(said(host)).toContain('Customers do not see 2 blocks of this page');
    await chooseRole(pagePicker(), 'customer', 'x_customer');
    await settle(400);
    expect(said(host)).toEqual([NONE]);
  });

  it('says nothing about a block that is for the portal', async () => {
    const { host } = await open([customer], 'Pages');
    await at(host, '[data-page-key="home"]');
    await chooseRole(pickerOf(host, t('pages.page.roles')), 'customer', 'x_customer');
    await settle(400);
    expect(said(host)).toEqual([NAMED]);
  });

  it('keeps only the mark without the feature', async () => {
    const { host } = await openPage([CUSTOMER], WITHOUT);
    await marks(pickerOf(host, t('pages.page.roles')));
    expect(host.querySelector('[data-slot="portal-note"]')).toBeNull();
  });

  it('marks the role where the block roles can only be read', async () => {
    const only = ALL.filter((f) => f !== 'builder.role_apps');
    const { host } = await open([customer, page(undefined, [SALES, CUSTOMER])], 'Pages', only);
    await at(host, '[data-page-key="x_portal"]');
    const list = host.querySelector('[data-slot="block-roles"][data-read-only="true"]');
    const items = [...(list?.querySelectorAll('li') ?? [])];
    expect(items.map(spoken)).toEqual(['Sales', 'Customer, portal']);
    expect(
      items.map((li) => li.querySelector('[data-slot="role-picker-portal"]') !== null),
    ).toEqual([false, true]);
  });

  it('draws no paragraph when the draft has no portal role', async () => {
    const { host } = await open([], 'Pages');
    await at(host, '[data-page-key="home"]');
    expect(host.querySelector('[data-slot="portal-note"]')).toBeNull();
  });
});

describe('menu item and view', () => {
  it('marks the role and says what naming one means for a menu item', async () => {
    const { host } = await open([customer], 'Navigation');
    await press(host, t('nav.rename', { name: 'Home' }));
    const picker = () => pickerOf(host, t('nav.roles'));
    await marks(picker());
    await sentences(picker);
  });

  it('marks the role and says what naming one means for a view', async () => {
    const { host } = await open([customer, openView], 'Views');
    // The section is a chunk of its own.
    for (let n = 0; n < 100 && !host.querySelector('[data-view-key="x_open"]'); n++) {
      await settle(50);
    }
    expect(host.textContent).toContain('Open');
    await at(host, '[data-view-key="x_open"]');
    const picker = () => pickerOf(host, String(i18n.t('views:roles')));
    await marks(picker());
    await sentences(picker);
  });
});

describe('data source and preview', () => {
  it('marks the role in the data source picker', async () => {
    const source = draftSource({
      own: [
        {
          id: sourceId(60),
          kind: 'role',
          key: 'x_customer',
          rev: 1,
          body: { name: { en: 'Customer' }, audience: 'portal', grants: {}, rules: {} },
        },
      ],
    });
    const api = {
      me: {
        get: vi.fn(async () => ({
          features: ['core', 'builder', 'portal', 'datasources.core', 'connectors.core'],
        })),
      },
      builder: {},
      connections: connectionsClient(),
    };
    view = mount();
    await view.render(
      <Builder api={api as unknown as BuilderApi} registry={registry} source={source} />,
    );
    await settle();
    await press(view.host, 'Data sources');
    await press(view.host, 'Edit Rates');
    await marks(pickerOf(view.host, 'Who may see it'));
  });

  it('marks the role in "View as" of the preview', async () => {
    const { host } = await open([customer], 'Pages');
    await press(host, t('preview'));
    await marks(pickerOf(host, t('previewViewAs')));
  });
});

describe('the accessible name in the test language ar-XB', () => {
  it('names a marked option and chip with the mark', async () => {
    const all = JSON.parse(readFileSync('packages/i18n/locales/ar-XB.json', 'utf8'));
    for (const [ns, texts] of Object.entries(all)) i18n.addResourceBundle('ar-XB', ns, texts);
    await i18n.changeLanguage('ar-XB');
    view = mount();
    await view.render(
      <RolePicker
        label="Roles"
        roles={[{ id: 'a', key: 'x_a', name: { en: 'Customer' }, audience: 'portal' }]}
        value={['a']}
        max={5}
        onChange={() => undefined}
      />,
    );
    const name = t('portal.markedName', { name: 'Customer' });
    expect(name).toContain('⟦');
    expect(name).toContain('Customer');
    const picker = view.host.querySelector('[data-slot="role-picker"]') as HTMLElement;
    expect(await optionName(picker, 'x_a')).toBe(name);
    const chip = view.host.querySelector('[data-role-id="a"]') as HTMLElement;
    const remove = chip.querySelector('button') as HTMLElement;
    expect(remove.getAttribute('aria-label')).toBe(t('rolePicker.remove', { name }));
    remove.remove();
    expect(spoken(chip)).toBe(name);
  });
});

const reads = (more: object = {}): RoleBody['rules'] => ({
  [COMPANY]: { read: { allow: true }, ...more },
});

describe('the field editor', () => {
  const two = [
    role(CUSTOMER, 'x_customer', 'Customer', reads()),
    role(SUPPLIER, 'x_supplier', 'Supplier', reads({ fields: { [NAME_FIELD]: 'hidden' } })),
  ];
  const editName = async (ops: DraftOp[], features = ALL) => {
    const o = await open(ops, 'Data', features);
    await at(o.host, '[data-type-key="company"]');
    await press(o.host, String(i18n.t('builder:data.field.edit', { name: 'Name' })));
    return o.host;
  };

  it('names the portal roles that read the type and do not hide the field', async () => {
    const host = await editName(two);
    expect(said(host)).toEqual([`${FIELD}: Customer`]);
  });

  /** What each of two roles with these tag rules says of the field `Name`, with the field's tags. */
  const tagged = async (tags: string[], rules: Partial<RoleBody>[]) => {
    const host = await editName(
      [
        {
          op: 'update',
          id: NAME_FIELD,
          body: {
            typeId: COMPANY,
            type: 'text',
            name: { en: 'Name' },
            order: 10,
            ...(tags.length > 0 ? { tags } : {}),
          },
        } as DraftOp,
        ...rules.map((more, i) =>
          add(id(63 + i), 'role', `x_c${i}`, {
            name: { en: `C${i}` },
            audience: 'portal',
            grants: {},
            rules: reads(),
            ...more,
          }),
        ),
      ],
      [...ALL, 'access.tags'],
    );
    return { host, said: said(host) };
  };
  const box = (host: ParentNode, name: string) =>
    [...host.querySelectorAll('[data-slot="field-tags"] label')]
      .find((l) => l.textContent === name)
      ?.querySelector('input') as HTMLInputElement;

  it('leaves out a role whose tag rule hides the field, whatever the field itself says', async () => {
    const own = (access: 'readonly' | 'hidden') => reads({ fields: { [NAME_FIELD]: access } });
    const { said: line } = await tagged(
      ['personal'],
      [
        // Hidden by a tag of the role, and by one of the record type.
        { tagRules: { personal: 'hidden' } },
        { rules: reads({ tags: { personal: 'hidden' } }) },
        // The stricter of the two counts, on either side.
        { tagRules: { personal: 'hidden' }, rules: own('readonly') },
        { tagRules: { personal: 'readonly' }, rules: own('hidden') },
        // Read-only is seen; a rule for another tag is none for this field.
        { tagRules: { personal: 'readonly' }, rules: own('readonly') },
        { tagRules: { financial: 'hidden' } },
      ],
    );
    expect(line).toEqual([`${FIELD}: C4, C5`]);
  });

  it('goes by the tags in the form, before they are saved, also of a new field', async () => {
    const { host } = await tagged([], [{ tagRules: { personal: 'hidden' } }, {}]);
    expect(said(host)).toEqual([`${FIELD}: C0, C1`]);
    await click(box(host, 'Personal data'));
    await settle();
    expect(said(host)).toEqual([`${FIELD}: C1`]);
    await click(box(host, 'Personal data'));
    await settle();
    expect(said(host)).toEqual([`${FIELD}: C0, C1`]);
    await press(host, t('data.cancel'));
    await press(host, t('data.field.add'));
    expect(said(host)).toEqual([`${FIELD}: C0, C1`]);
    await click(box(host, 'Personal data'));
    await settle();
    expect(said(host)).toEqual([`${FIELD}: C1`]);
  });

  it('names every reader for a field that is not saved yet', async () => {
    const { host } = await open(two, 'Data');
    await at(host, '[data-type-key="company"]');
    await press(host, t('data.field.add'));
    expect(said(host)).toEqual([`${FIELD}: Customer, Supplier`]);
  });

  it('draws no paragraph when the draft has no portal role', async () => {
    const host = await editName([]);
    expect(host.querySelector('[data-slot="field-edit-row"]')).not.toBeNull();
    expect(host.querySelector('[data-slot="portal-note"]')).toBeNull();
  });

  it('says nothing when every reader hides the field, and nothing without the feature', async () => {
    expect(said(await editName([two[1] as DraftOp]))).toEqual([]);
    view?.unmount();
    expect(said(await editName(two, WITHOUT))).toEqual([]);
  });
});

describe('the role editor', () => {
  const CODE = id(62);
  const code = add(CODE, 'field', 'x_code', {
    typeId: COMPANY,
    type: 'text',
    name: { en: 'Code' },
    order: 20,
    unique: true,
  });
  const openRole = async (rules: RoleBody['rules'], features = ALL) => {
    const o = await open(
      [code, role(CUSTOMER, 'x_customer', 'Customer', rules)],
      'Roles',
      features,
    );
    await at(o.host, '[data-slot="role-list"] [data-role-key="x_customer"]');
    return o.host;
  };

  it.each(['create', 'update'])('warns of a unique field where the role may %s', async (action) => {
    const host = await openRole(reads({ [action]: { allow: true } }));
    expect(said(host)).toEqual([`${UNIQUE}: Code`]);
    await press(host, t('roles.fields', { limited: 0 }));
    const access = () =>
      host.querySelector('[data-slot="role-fields"] [data-field-key="x_code"] select');
    await setValue(access(), 'readonly');
    await settle();
    expect(said(host)).toEqual([]);
    await setValue(access(), 'visible');
    await settle();
    expect(said(host)).toEqual([`${UNIQUE}: Code`]);
  });

  it('does not warn where the role only reads, nor without the feature', async () => {
    expect(said(await openRole(reads()))).toEqual([]);
    view?.unmount();
    expect(said(await openRole(reads({ create: { allow: true } }), WITHOUT))).toEqual([]);
  });

  it('does not warn a role of members', async () => {
    const { host } = await open(
      [
        code,
        {
          op: 'update',
          id: SALES,
          body: {
            name: { en: 'Sales' },
            grants: {},
            rules: reads({ create: { allow: true } }),
          },
        } as DraftOp,
      ],
      'Roles',
    );
    await at(host, '[data-slot="role-list"] [data-role-key="sales"]');
    expect(host.querySelector('[data-slot="portal-note"]')).toBeNull();
  });
});
