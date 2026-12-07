// The roles editor on a memory source: every change is one `draftApply` of the whole role, and
// what is chosen shows in the role the draft holds.
import { afterEach, describe, expect, it } from 'vitest';
import { OWN_RECORDS } from '../../src/roles-editor/model.ts';
import { click, type Mounted, setValue } from '../forms/helpers.tsx';
import {
  COMPANY,
  live,
  NAME_FIELD,
  openSection,
  roleButton,
  SALES,
  select,
  settle,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

async function open() {
  const opened = await openSection('Roles');
  view = opened.view;
  return opened;
}

const roleOf = (source: Parameters<typeof live>[0], id: string) =>
  live(source).find((o) => o.id === id && o.kind === 'role');

describe('roles editor', () => {
  it('lists the roles and asks for a choice', async () => {
    const { host } = await open();
    expect(
      [...host.querySelectorAll('[data-slot="role-list"] [data-role-key]')].map((b) =>
        b.getAttribute('data-role-key'),
      ),
    ).toEqual(['admin', 'sales']);
    expect(host.querySelector('[data-slot="role-work"]')).toBeNull();
  });

  it('creates a role with no rules and opens it', async () => {
    const { host, source } = await open();
    await click([...host.querySelectorAll('button')].find((b) => b.textContent === 'New role'));
    const form = host.querySelector('[data-slot="role-form"]') as HTMLElement;
    const create = [...form.querySelectorAll('button')].find(
      (b) => b.textContent === 'Create role',
    );
    expect(create?.hasAttribute('disabled')).toBe(true);
    await setValue(form.querySelector('input'), 'Auditor');
    await click(create);
    await settle();
    expect(source.calls).toHaveLength(1);
    const made = live(source).find((o) => o.kind === 'role' && o.key === 'x_auditor');
    expect(made).toMatchObject({ body: { name: { en: 'Auditor' }, grants: {}, rules: {} } });
    expect(host.querySelector('[data-slot="role-work"]')?.getAttribute('data-role-key')).toBe(
      'x_auditor',
    );
  });

  it('sets read, create and delete of a type and a field choice, one call each', async () => {
    const { host, source } = await open();
    await click(roleButton(host, 'sales'));
    expect(select(host, 'Read: Companies').value).toBe('none');
    await setValue(select(host, 'Read: Companies'), 'all');
    await settle();
    await setValue(select(host, 'Create: Companies'), 'own');
    await settle();
    expect(source.calls).toHaveLength(2);
    await click(host.querySelector('[data-slot="role-type"] button[aria-expanded]'));
    await setValue(select(host, 'Name in Companies'), 'hidden');
    await settle();
    expect(roleOf(source, SALES)).toMatchObject({
      body: {
        rules: {
          [COMPANY]: {
            read: { allow: true },
            create: { allow: true, when: OWN_RECORDS },
            fields: { [NAME_FIELD]: 'hidden' },
          },
        },
      },
    });
    await setValue(select(host, 'Name in Companies'), 'visible');
    await setValue(select(host, 'Create: Companies'), 'none');
    await settle();
    expect(roleOf(source, SALES)).toMatchObject({
      body: { rules: { [COMPANY]: { read: { allow: true } } } },
    });
  });

  it('edits a condition with the expression editor and keeps the grants', async () => {
    const { host, source } = await open();
    await click(roleButton(host, 'sales'));
    await setValue(select(host, 'Update: Companies'), 'condition');
    await settle();
    expect(host.querySelector('[data-slot="expr-editor"]')).not.toBeNull();
    const grants = host.querySelectorAll('[data-slot="role-grants"] input[type="checkbox"]');
    await click(grants[1]);
    await settle();
    expect(roleOf(source, SALES)).toMatchObject({
      body: { grants: { manageMembers: true }, rules: { [COMPANY]: { update: { allow: true } } } },
    });
  });

  it('shows the draft as it is when a change is refused', async () => {
    const { host, source } = await open();
    await click(roleButton(host, 'sales'));
    source.refuse = true;
    await setValue(select(host, 'Read: Companies'), 'all');
    await settle();
    expect(select(host, 'Read: Companies').value).toBe('none');
    expect(host.querySelector('[data-slot="builder-error"]')).not.toBeNull();
  });
});
