// The record type and field editor on a memory source: a field added to a template type is an
// object of its own, a new type is `json` and reaches the roles that customize, short keys are
// shown read-only after, and the pages created for a type are sound.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { type PageBody, stackIssues } from '@erp/config';
import { afterEach, describe, expect, it } from 'vitest';
import { click, type Mounted, setValue } from '../forms/helpers.tsx';
import {
  ADMIN,
  buttonText,
  byName,
  COMPANY,
  layer,
  live,
  openSection,
  settle,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

async function open() {
  const opened = await openSection('data');
  view = opened.view;
  return opened;
}
const chooseType = async (host: HTMLElement, key: string) => {
  await click(host.querySelector(`[data-slot="type-list"] [data-type-key="${key}"]`));
  await settle();
};
const form = (host: HTMLElement) => host.querySelector('[data-slot="field-form"]') as HTMLElement;
const selectIn = (root: ParentNode, label: string) =>
  [...root.querySelectorAll('label')]
    .filter((l) => l.textContent === label)
    .map((l) => root.querySelector(`[id="${l.htmlFor}"]`))[0] as HTMLElement;

describe('record types', () => {
  it('lists the types and the fields of the chosen one', async () => {
    const { host } = await open();
    await chooseType(host, 'company');
    expect(host.querySelector('[data-slot="type-key"]')?.textContent).toBe('company');
    expect(
      [...host.querySelectorAll('[data-slot="field-row"]')].map((r) =>
        r.getAttribute('data-field-key'),
      ),
    ).toEqual(['name']);
  });

  it('creates a json record type with a label and a short key, with rules for the admin role', async () => {
    const { host, source } = await open();
    await click(buttonText(host, 'New record type'));
    const create = host.querySelector('[data-slot="type-form"]') as HTMLElement;
    const [name, plural] = [...create.querySelectorAll('input[aria-label="Text in en"]')];
    await setValue(name, 'Project');
    await setValue(plural, 'Projects');
    expect((selectIn(create, 'Short key') as HTMLInputElement).value).toBe('project');
    await click(buttonText(create, 'Create record type'));
    await settle();
    const type = live(source).find((o) => o.kind === 'record_type' && o.key === 'x_project');
    expect(type).toMatchObject({
      body: { storage: 'json', name: { en: 'Project' }, pluralName: { en: 'Projects' } },
    });
    const admin = live(source).find((o) => o.id === ADMIN);
    expect(admin?.kind === 'role' && Object.keys(admin.body.rules)).toContain(type?.id);
    expect(host.querySelector('[data-slot="type-form"]')).toBeNull();
    expect(host.querySelector('[data-slot="type-work"]')?.getAttribute('data-type-key')).toBe(
      'x_project',
    );
    expect(source.calls).toHaveLength(1);
  });

  it('does not accept a short key that is taken or malformed', async () => {
    const { host } = await open();
    await click(buttonText(host, 'New record type'));
    const create = host.querySelector('[data-slot="type-form"]') as HTMLElement;
    const [name, plural] = [...create.querySelectorAll('input[aria-label="Text in en"]')];
    await setValue(name, 'Thing');
    await setValue(plural, 'Things');
    const key = selectIn(create, 'Short key');
    const submit = buttonText(create, 'Create record type') as HTMLButtonElement;
    await setValue(key, 'Bad Key');
    expect(submit.disabled).toBe(true);
    expect(create.textContent).toContain('needs a letter first');
    await setValue(key, 'thing');
    expect(submit.disabled).toBe(false);
  });
});

describe('fields', () => {
  it('adds a number field to a template type as its own object', async () => {
    const { host, source } = await open();
    await chooseType(host, 'company');
    await click(buttonText(host, 'Add a field'));
    const f = form(host);
    await setValue(f.querySelector('input[aria-label="Text in en"]'), 'Employees');
    expect((selectIn(f, 'Short key') as HTMLInputElement).value).toBe('employees');
    await setValue(selectIn(f, 'Type'), 'number');
    await click(buttonText(f, 'Add field'));
    await settle();
    const added = source.state().doc.objects.find((o) => o.key === 'x_employees');
    expect(added).toMatchObject({
      kind: 'field',
      body: { typeId: COMPANY, type: 'number', order: 20 },
    });
    expect(added).not.toHaveProperty('base');
    expect(source.state().doc.objects).toHaveLength(1);
    expect(host.querySelector('[data-slot="field-form"]')).toBeNull();
    expect(host.querySelector('[data-field-key="x_employees"]')).not.toBeNull();
    expect(stackIssues({ layers: [layer], doc: source.state().doc })).toEqual([]);
  });

  it('writes a short key from left to right in every language, and keeps the columns apart (QU05.38)', async () => {
    const { host } = await open();
    await chooseType(host, 'company');
    const cells = [...host.querySelectorAll('[data-slot="field-row"] > td')].slice(0, 3);
    expect(cells).toHaveLength(3);
    const heads = [...host.querySelectorAll('[data-slot="field-table"] th')].slice(0, 3);
    for (const cell of [...heads, ...cells]) expect(cell.classList.contains('pe-3')).toBe(true);
    // On a phone its two buttons stand under each other, not out of sight.
    const buttons = host.querySelector('[data-field-edit]')?.parentElement;
    expect(buttons?.classList.contains('flex-wrap')).toBe(true);
    await click(buttonText(host, 'Add a field'));
    // Otherwise the prefix reads "_x" in Arabic, and stands behind the key.
    const key = selectIn(form(host), 'Short key');
    expect(key.parentElement?.textContent).toBe('x_');
    expect(key.parentElement?.dir).toBe('ltr');
  });

  it('offers all fourteen types', async () => {
    const { host } = await open();
    await chooseType(host, 'company');
    await click(buttonText(host, 'Add a field'));
    const options = [...(selectIn(form(host), 'Type') as HTMLSelectElement).options].map(
      (o) => o.value,
    );
    expect(options).toHaveLength(14);
    expect(options).toContain('multiChoice');
    // T03S27 offers these two with their feature key.
    expect(options).not.toContain('multiReference');
    expect(options).not.toContain('attachment');
    // T12CS03: `orgUnit` is a field type, but the editor offers it only with the unit picker.
    expect(options).not.toContain('orgUnit');
    // T14FS01: `legalEntity` likewise, only with the company picker (deferred).
    expect(options).not.toContain('legalEntity');
  });

  it('asks for options on a choice and for a target on a reference', async () => {
    const { host, source } = await open();
    await chooseType(host, 'company');
    await click(buttonText(host, 'Add a field'));
    const f = form(host);
    await setValue(f.querySelector('input[aria-label="Text in en"]'), 'Stage');
    await setValue(selectIn(f, 'Type'), 'choice');
    const submit = buttonText(f, 'Add field') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await click(buttonText(f, 'Add an option'));
    await setValue(byName(f, 'Label of option 1'), 'First step');
    expect((byName(f, 'Id of option 1') as HTMLInputElement).value).toBe('first-step');
    expect(submit.disabled).toBe(false);
    // The id field marks what the rule refuses, and takes dots between characters.
    const idOf = () => byName(f, 'Id of option 1') as HTMLInputElement;
    await setValue(idOf(), 'first.');
    expect(idOf().getAttribute('aria-invalid')).toBe('true');
    expect(submit.disabled).toBe(true);
    await setValue(idOf(), 'first.step');
    expect(idOf().getAttribute('aria-invalid')).toBeNull();
    expect(submit.disabled).toBe(false);
    await setValue(idOf(), 'first-step');
    await click(buttonText(f, 'Add field'));
    await settle();
    expect(source.state().doc.objects[0]).toMatchObject({
      body: { type: 'choice', options: [{ id: 'first-step', label: { en: 'First step' } }] },
    });

    await click(buttonText(host, 'Add a field'));
    const g = form(host);
    await setValue(g.querySelector('input[aria-label="Text in en"]'), 'Parent');
    await setValue(selectIn(g, 'Type'), 'reference');
    expect((buttonText(g, 'Add field') as HTMLButtonElement).disabled).toBe(true);
    await setValue(selectIn(g, 'Points to'), COMPANY);
    expect((buttonText(g, 'Add field') as HTMLButtonElement).disabled).toBe(false);
  });

  it('changes the label and shows the short key and type read-only', async () => {
    const { host, source } = await open();
    await chooseType(host, 'company');
    await click(byName(host, 'Change field Name'));
    const f = form(host);
    expect(f.getAttribute('data-mode')).toBe('edit');
    expect(f.querySelector('[data-slot="field-key"]')?.textContent).toBe('name');
    expect(selectIn(f, 'Type')).toBeFalsy();
    await setValue(f.querySelector('input[aria-label="Text in en"]'), 'Company name');
    await click(buttonText(f, 'Save field'));
    await settle();
    expect(live(source).find((o) => o.key === 'name')).toMatchObject({
      body: { name: { en: 'Company name' }, type: 'text', required: true, order: 10 },
    });
    expect(source.state().doc.objects[0]).toMatchObject({ base: { layer: layer.templateId } });
    expect(host.querySelector('[data-field-key="name"]')?.textContent).toContain('Company name');
  });

  it('removes a field after the person confirms', async () => {
    const { host, source } = await open();
    await chooseType(host, 'company');
    const confirm = window.confirm;
    window.confirm = () => true;
    try {
      await click(byName(host, 'Remove field Name'));
      await settle();
    } finally {
      window.confirm = confirm;
    }
    expect(host.querySelector('[data-field-key="name"]')).toBeNull();
    expect(source.state().doc.objects.find((o) => 'removed' in o)).toBeTruthy();
  });
});

describe('pages for a type', () => {
  it('creates a list page and a form page that the draft accepts', async () => {
    const { host, source } = await open();
    await chooseType(host, 'company');
    await click(buttonText(host, 'Create list and form pages'));
    await settle();
    const pages = source.state().doc.objects.filter((o) => o.kind === 'page');
    expect(pages.map((p) => p.key).sort()).toEqual(['x_company_list', 'x_company_new']);
    const list = pages.find((p) => p.key === 'x_company_list');
    expect(list?.body).toMatchObject({
      title: { en: 'Companies' },
      root: {
        type: 'list',
        settings: { typeId: COMPANY, columns: [{ field: expect.any(String) }] },
      },
    });
    expect(stackIssues({ layers: [layer], doc: source.state().doc })).toEqual([]);

    // The settings are those the blocks themselves accept.
    const registry = createRegistry();
    registerStandardBlocks(registry);
    for (const page of pages) {
      const root = (page.body as PageBody).root;
      expect(registry.get(root.type)?.settings.safeParse(root.settings).success).toBe(true);
    }
  });
});
