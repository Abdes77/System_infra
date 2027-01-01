// What the builder says when the server refuses roles (TUI02S08b): in the list of roles, at the
// head of the role and at the head of the builder, by name and in a sentence, never by a path, a
// code or an id. An issue about anything else keeps its words.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { DraftOp, Grants } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allGrants, noGrants } from '../../src/access.ts';
import { Builder, type BuilderApi } from '../../src/index.tsx';
import { otherRefusals, PUBLISHED_WAIT_MS, refusedRoles } from '../../src/roles-editor/refusals.ts';
import type { DraftIssue } from '../../src/source.ts';
import { click, i18n, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import {
  ADMIN,
  memorySource,
  NAME_FIELD,
  roleButton,
  SALES,
  settle,
  withVersions,
} from './helpers.tsx';

const EXCEEDS =
  'You cannot publish this role: it gives, or gave before, more than you hold yourself.';
const LAST = 'Nobody would be left who can manage members.';
const RULES =
  'This version has other rules by unit, colleague or link for this role than your plan lets you change.';
const TAGS = 'This version has other tag rules for this role than your plan lets you change.';
const UNKNOWN = 'This role was refused. Look at what it allows and try again.';
const GONE = '0190f300-0000-7000-8000-0000000000bb';

const at = (id: string, code: string, message?: string): DraftIssue => ({
  path: `objects.${id}`,
  code,
  ...(message === undefined ? {} : { message }),
});
const refusal = (...issues: DraftIssue[]) =>
  Object.assign(new Error('Invalid input'), { code: 'VALIDATION', data: { issues } });
const t = (key: string, values?: Record<string, string>) =>
  i18n.t(`builder:${key}`, { ...values }) as string;
const names: Record<string, string> = { [ADMIN]: 'Admin', [SALES]: 'Sales' };
const nameOf = (id: string) => names[id];

describe('the sentences of a refusal', () => {
  it.each([
    [at(ADMIN, 'exceeds_own_rights'), EXCEEDS],
    [at(ADMIN, 'last_admin'), LAST],
    [at(ADMIN, 'feature_off', 'access.rules'), RULES],
    [at(ADMIN, 'feature_off', 'access.tags'), TAGS],
    // Who may hold a role: the words of the list of problems, not a second version of them.
    [at(ADMIN, 'portal_role_grant'), 'A role for customers cannot hold permissions of members.'],
    [
      at(ADMIN, 'audience_changed'),
      'Who holds a role cannot be changed once it was published. Make a new role.',
    ],
    [at(ADMIN, 'made_up_yesterday'), UNKNOWN],
    [{ path: `objects.${ADMIN}.rules`, code: 'too_big' }, UNKNOWN],
  ])('%o', (issue, sentence) => {
    expect(refusedRoles([issue], t, nameOf)).toEqual({
      roles: [{ roleId: ADMIN, name: 'Admin', sentence }],
      rest: [],
    });
  });

  it('names a role once, with every reason once', () => {
    const issues = [
      at(ADMIN, 'exceeds_own_rights'),
      at(SALES, 'exceeds_own_rights'),
      at(ADMIN, 'last_admin'),
      at(ADMIN, 'exceeds_own_rights'),
    ];
    expect(refusedRoles(issues, t, nameOf).roles).toEqual([
      { roleId: ADMIN, name: 'Admin', sentence: `${EXCEEDS} ${LAST}` },
      { roleId: SALES, name: 'Sales', sentence: EXCEEDS },
    ]);
  });

  it('says that somebody still has a role that comes back, by its name and not as the rest', () => {
    const held = at(ADMIN, 'exceeds_own_rights', 'role_still_held');
    const said = t('publishIssue.role_still_held', { role: 'Admin' });
    expect(said).toContain('The role “Admin” was removed earlier, but people or connections still');
    expect(refusedRoles([held], t, nameOf)).toEqual({
      roles: [{ roleId: ADMIN, name: 'Admin', sentence: said }],
      rest: [],
    });
    // Two reasons at one role are both said.
    expect(refusedRoles([at(ADMIN, 'exceeds_own_rights'), held], t, nameOf).roles).toEqual([
      { roleId: ADMIN, name: 'Admin', sentence: `${EXCEEDS} ${said}` },
    ]);
  });

  it('names the field that a role opens beside another one, unless it is hidden', () => {
    const field = (id: string) => (id === NAME_FIELD ? 'Name' : undefined);
    const issue = at(ADMIN, 'exceeds_own_rights', 'field_opened');
    const said = (i: DraftIssue) => refusedRoles([i], t, nameOf, field).roles[0]?.sentence;
    expect(said({ ...issue, fieldId: NAME_FIELD })).toContain('the field “Name” where you may not');
    expect(said(issue)).toContain('a field that is hidden from you');
  });

  it('says of a link that deletes along which field it is', () => {
    const field = (id: string) => (id === NAME_FIELD ? 'Name' : undefined);
    const issue = at(NAME_FIELD, 'exceeds_own_rights', 'field_cascades');
    expect(otherRefusals('No.', [issue], t, field)).toContain(
      t('publishIssue.field_cascades', { field: 'Name' }),
    );
  });

  it('knows a role by its id, never by the code', () => {
    const rest = [
      at(NAME_FIELD, 'exceeds_own_rights', 'field_shown'),
      at(GONE, 'exceeds_own_rights'),
      { path: 'baseVersion', code: 'exceeds_own_rights' },
    ];
    expect(refusedRoles(rest, t, nameOf)).toEqual({ roles: [], rest });
  });

  it('leaves the id out for an object nobody can name, and keeps the words of all others', () => {
    const field = (id: string) => (id === NAME_FIELD ? 'Name' : undefined);
    expect(otherRefusals('No.', [], t, field)).toBeNull();
    expect(otherRefusals('No.', [at(GONE, 'exceeds_own_rights')], t, field)).toBe(
      t('publishIssue.exceeds_own_rights'),
    );
    expect(
      otherRefusals('No.', [at(NAME_FIELD, 'exceeds_own_rights', 'field_shown')], t, field),
    ).toBe(
      `${t('publishIssue.field_shown', { field: 'Name' })} (objects.${NAME_FIELD}: exceeds_own_rights)`,
    );
    // Both keys govern roles and fields: without a name nothing tells which of the two it is.
    expect(otherRefusals('No.', [at(GONE, 'feature_off', 'access.rules')], t, field)).toBe(
      'This version has a role or a field that your plan does not let you change like this. It needs the feature “Rules by unit, colleague or link”.',
    );
    expect(otherRefusals('No.', [at(GONE, 'feature_off', 'access.tags')], t, field)).toBe(
      'This version has a role or a field that your plan does not let you change like this. It needs the feature “Tags and tag rules”.',
    );
    // With a name the sentence says it, and beside it stands what else there is.
    expect(otherRefusals('No.', [at(NAME_FIELD, 'feature_off', 'access.tags')], t, field)).toBe(
      '“Name” would change in a way that your plan does not include. It needs the feature “Tags and tag rules”.',
    );
    expect(
      otherRefusals(
        'No.',
        [at(NAME_FIELD, 'feature_off', 'access.rules'), at(NAME_FIELD, 'type_changed')],
        t,
        field,
      ),
    ).toBe(
      `No. (objects.${NAME_FIELD}: type_changed) “Name” would change in a way that your plan does not include. It needs the feature “Rules by unit, colleague or link”.`,
    );
    // A key without a sentence stays what it was.
    expect(otherRefusals('No.', [at(GONE, 'feature_off', 'made.up')], t, field)).toBe(
      `No. (objects.${GONE}: feature_off made.up)`,
    );
  });
});

// ---------- in the builder ----------

const registry = createRegistry();
registerStandardBlocks(registry);
let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const q = (slot: string) => view?.host.querySelector(`[data-slot="${slot}"]`) ?? null;
const said = (slot: string) => q(slot)?.textContent ?? null;
const button = (name: string) =>
  [...(view?.host.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
const press = async (name: string) => {
  const found = button(name);
  found?.focus();
  await click(found);
  await settle();
};
const role = (key: string) => roleButton(view?.host as HTMLElement, key);
const describedBy = (el: Element | null) =>
  (el?.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent);

const rename = (id: string, en: string): DraftOp => ({
  op: 'update',
  id,
  body: { name: { en }, grants: {}, rules: {} },
});

/** A builder with a draft to publish; `resolved` answers for the published version. */
async function open({
  ops = [rename(SALES, 'Sales')],
  grants = allGrants(),
  resolved,
}: {
  ops?: DraftOp[];
  grants?: Grants;
  resolved?: () => Promise<unknown>;
} = {}) {
  const source = memorySource(grants);
  await source.apply(source.state(), ops);
  const publish = vi.mocked(source.publish);
  view = mount();
  const api = {
    me: { get: async () => ({ features: ['core', 'builder'] }) },
    builder: {},
    ...(resolved ? { config: { resolved } } : {}),
  } as unknown as BuilderApi;
  await view.render(<Builder api={api} registry={registry} source={source} />);
  await settle();
  return { source, publish };
}
const noPathOrId = () => {
  const text = view?.host.textContent ?? '';
  expect(text).not.toMatch(/objects\.|exceeds_own_rights|last_admin|feature_off|0190f300/);
};

describe('a refused publish', () => {
  it('says one role in the list, at the role and at the head, and opens it from there', async () => {
    const { publish } = await open();
    publish.mockRejectedValueOnce(refusal(at(SALES, 'exceeds_own_rights')));
    await press('Publish');
    expect(said('roles-refused')).toBe('1 role was refusedOpen Sales');
    expect(q('roles-refused')?.getAttribute('role')).toBe('alert');
    expect(q('builder-error')).toBeNull();
    expect(document.activeElement).toBe(button('Publish'));
    noPathOrId();

    await press('Open Sales');
    expect(role('sales').getAttribute('aria-current')).toBe('true');
    expect(said('role-refusal')).toBe(EXCEEDS);
    expect(q('role-refusal')?.getAttribute('role')).toBe('alert');
    expect(describedBy(role('sales'))).toEqual(['Refused', EXCEEDS]);
    // The name of the button stays the name of the role.
    expect(role('sales').textContent).toBe('Sales');
    expect(describedBy(role('admin'))).toEqual([]);
    expect(view?.host.querySelectorAll('[data-slot="role-mark"]')).toHaveLength(1);

    await click(role('admin'));
    expect(q('role-refusal')).toBeNull();
    expect(describedBy(role('sales'))).toEqual(['Refused']);
  });

  it('says several roles, and beside them what else was refused', async () => {
    const { publish } = await open();
    publish.mockRejectedValueOnce(
      refusal(
        at(ADMIN, 'last_admin'),
        at(SALES, 'made_up_yesterday'),
        at(NAME_FIELD, 'exceeds_own_rights', 'field_hidden'),
        at(NAME_FIELD, 'type_changed'),
      ),
    );
    await press('Publish');
    expect(said('roles-refused')).toBe('2 roles were refusedOpen AdminOpen Sales');
    // The rest keeps its words, without the roles.
    expect(said('builder-error')).toBe(
      `${t('publishIssue.field_hidden', { field: 'Name' })} (objects.${NAME_FIELD}: exceeds_own_rights, objects.${NAME_FIELD}: type_changed)`,
    );
    await press('Open Admin');
    expect(said('role-refusal')).toBe(LAST);
    await press('Open Sales');
    expect(said('role-refusal')).toBe(UNKNOWN);
  });

  it('is as before where no role was refused', async () => {
    const { publish } = await open();
    publish.mockRejectedValueOnce(
      refusal(at(NAME_FIELD, 'exceeds_own_rights', 'field_shown'), at(GONE, 'type_changed')),
    );
    await press('Publish');
    expect(q('roles-refused')).toBeNull();
    expect(said('builder-error')).toBe(
      `${t('publishIssue.field_shown', { field: 'Name' })} (objects.${NAME_FIELD}: exceeds_own_rights, objects.${GONE}: type_changed)`,
    );
  });

  it('names a removed role from the published version, without a button', async () => {
    const { publish } = await open({
      ops: [{ op: 'remove', id: SALES }],
      resolved: async () => ({
        config: { roles: [{ id: SALES, key: 'sales', name: { en: 'Sales team' } }] },
      }),
    });
    publish.mockRejectedValueOnce(refusal(at(SALES, 'exceeds_own_rights')));
    await press('Publish');
    expect(said('roles-refused')).toBe(`1 role was refusedSales team (removed): ${EXCEEDS}`);
    expect(q('roles-refused')?.querySelector('button')).toBeNull();
    noPathOrId();
  });

  it('says nothing by its id while the published version is asked for', async () => {
    let answer = (_value: unknown) => {};
    const { publish } = await open({
      ops: [{ op: 'remove', id: SALES }],
      resolved: () => new Promise((resolve) => (answer = resolve)),
    });
    publish.mockRejectedValueOnce(refusal(at(SALES, 'last_admin')));
    await press('Publish');
    expect(said('builder-error')).toBe('This was refused. The reason follows in a moment.');
    expect(q('roles-refused')).toBeNull();
    noPathOrId();
    await act(async () =>
      answer({ config: { roles: [{ id: SALES, key: 'sales', name: { en: 'Sales' } }] } }),
    );
    expect(said('roles-refused')).toContain(`Sales (removed): ${LAST}`);
    expect(q('builder-error')).toBeNull();
  });

  it('says it as before when the published version cannot be asked', async () => {
    const { publish } = await open({
      ops: [{ op: 'remove', id: SALES }],
      resolved: async () => Promise.reject(new Error('offline')),
    });
    publish.mockRejectedValueOnce(refusal(at(SALES, 'last_admin')));
    await press('Publish');
    expect(said('builder-error')).toBe(`Invalid input (objects.${SALES}: last_admin)`);
  });

  it('waits for the published version no longer than a while', async () => {
    const { publish } = await open({
      ops: [{ op: 'remove', id: SALES }],
      resolved: () => new Promise(() => undefined),
    });
    publish.mockRejectedValueOnce(refusal(at(SALES, 'last_admin')));
    vi.useFakeTimers();
    try {
      await click(button('Publish'));
      await act(async () => void (await vi.advanceTimersByTimeAsync(PUBLISHED_WAIT_MS - 1)));
      expect(said('builder-error')).toBe('This was refused. The reason follows in a moment.');
      await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
      expect(said('builder-error')).toBe(`Invalid input (objects.${SALES}: last_admin)`);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says the sentence at the head to whoever has no role editor', async () => {
    const { publish } = await open({
      grants: { ...noGrants(), 'config.publish': true, 'config.edit.pages': true },
    });
    publish.mockRejectedValueOnce(refusal(at(SALES, 'exceeds_own_rights')));
    await press('Publish');
    expect(said('roles-refused')).toBe(`1 role was refusedSales: ${EXCEEDS}`);
    expect(q('roles-refused')?.querySelector('button')).toBeNull();
  });
});

describe('how long a refusal stands', () => {
  /** Refused, with the role open. */
  async function refused() {
    const opened = await open();
    opened.publish.mockRejectedValueOnce(refusal(at(SALES, 'exceeds_own_rights')));
    await press('Publish');
    expect(opened.source.load).toHaveBeenCalledTimes(2);
    await press('Open Sales');
    expect(said('role-refusal')).toBe(EXCEEDS);
    return opened;
  }

  it('stays after the reload and goes with the next change that is stored', async () => {
    await refused();
    const name = q('role-work')?.querySelector('input') as HTMLInputElement;
    await setValue(name, 'Sales two');
    await settle();
    expect(q('role-refusal')).toBeNull();
    expect(q('role-mark')).toBeNull();
    expect(q('roles-refused')).toBeNull();
  });

  it('goes when the next publish succeeds', async () => {
    const { publish } = await refused();
    await press('Publish');
    expect(publish).toHaveBeenCalledTimes(2);
    expect(q('roles-refused')).toBeNull();
    expect(q('role-refusal')).toBeNull();
  });

  it('goes when the draft is discarded', async () => {
    await refused();
    await press('Discard draft');
    expect(q('roles-refused')).toBeNull();
  });

  it('goes when another version is the published one by now, as after a rollback', async () => {
    const { source } = await refused();
    const entry = (version: number) => ({
      version,
      source: 'publish' as const,
      note: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      createdBy: null,
      author: null,
    });
    withVersions(source, [entry(2), entry(1)]);
    // What the store loads after the rollback stands on the version it made.
    vi.mocked(source.load).mockImplementation(async () => ({
      ...structuredClone(source.state()),
      baseVersion: 3,
    }));
    await press('Versions');
    expect(said('roles-refused')).toBe('1 role was refusedOpen Sales');
    await click(view?.host.querySelector('[aria-label="Roll back to version 1"]'));
    await press('Confirm rollback to version 1');
    expect(q('versions-done')).not.toBeNull();
    expect(q('roles-refused')).toBeNull();
  });

  it('is replaced by the next refusal', async () => {
    const { publish } = await refused();
    publish.mockRejectedValueOnce(refusal(at(ADMIN, 'last_admin')));
    await press('Publish');
    expect(said('roles-refused')).toBe('1 role was refusedOpen Admin');
    expect(q('role-refusal')).toBeNull();
    publish.mockRejectedValueOnce(new Error('No connection'));
    await press('Publish');
    expect(q('roles-refused')).toBeNull();
    expect(said('builder-error')).toBe('No connection');
  });

  it('stays beside another problem', async () => {
    const { source } = await refused();
    // What the caller says itself does not touch it: the role editor words a missing key.
    source.apply = async () =>
      Promise.reject(
        Object.assign(new Error('Invalid input'), {
          code: 'VALIDATION',
          data: { issues: [{ path: 'ops.0', code: 'feature_off', message: 'access.tags' }] },
        }),
      );
    const name = q('role-work')?.querySelector('input') as HTMLInputElement;
    await setValue(name, 'Sales two');
    await settle();
    expect(said('role-refused')).toBe(t('roles.refused.access_tags'));
    expect(said('roles-refused')).toBe('1 role was refusedOpen Sales');
  });
});
