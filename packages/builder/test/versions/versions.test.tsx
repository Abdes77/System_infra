// The version history: the list with date, author, source and note, and a rollback that asks first.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { act } from 'react';
import { afterEach, describe, expect, it, type Mock, vi } from 'vitest';
import { Builder, type BuilderApi, defaultSections, useBuilder } from '../../src/index.tsx';
import { PUBLISHED_WAIT_MS } from '../../src/roles-editor/refusals.ts';
import { VersionsSection } from '../../src/versions/VersionsSection.tsx';
import { click, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import {
  ADMIN,
  memorySource,
  NAME_FIELD,
  openSection,
  SALES,
  settle,
  withVersions,
} from '../roles-editor/helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const list = [
  {
    version: 3,
    source: 'publish' as const,
    note: 'Added a role',
    createdAt: '2026-03-02T10:15:00.000Z',
    createdBy: '0190f300-0000-7000-8000-0000000000aa',
    author: 'Ada Admin',
  },
  {
    version: 2,
    source: 'upgrade' as const,
    note: null,
    createdAt: '2026-02-01T08:00:00.000Z',
    createdBy: null,
    author: null,
  },
  {
    version: 1,
    source: 'provision' as const,
    note: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    createdBy: null,
    author: null,
  },
];

function theyPublish(source: ReturnType<typeof memorySource>, versions: Mock) {
  const [newest] = list;
  if (!newest) throw new Error('no version');
  versions.mockResolvedValue([{ ...newest, version: 4, note: 'Theirs' }, ...list]);
  vi.mocked(source.load).mockResolvedValue({ ...source.state(), baseVersion: 4 });
}

describe('version history', () => {
  it('lists the versions newest first with their facts', async () => {
    const opened = await openSection('Versions', withVersions(memorySource(), list));
    view = opened.view;
    const rows = [...opened.host.querySelectorAll('[data-slot="version-row"]')];
    expect(rows.map((r) => r.getAttribute('data-version'))).toEqual(['3', '2', '1']);
    expect(rows[0]?.textContent).toContain('Ada Admin');
    expect(rows[0]?.textContent).toContain('Publish');
    expect(rows[0]?.textContent).toContain('Added a role');
    expect(rows[0]?.textContent).toContain('Published');
    expect(rows[0]?.textContent).toContain('Mar 2, 2026');
    expect(rows[1]?.textContent).toContain('Upgrade');
    // The published version has no rollback button.
    expect(rows[0]?.querySelector('button')).toBeNull();
    expect(rows[1]?.querySelector('button')).not.toBeNull();
  });

  it('never shows an author by the id when no name came', async () => {
    const [first, ...rest] = list;
    const unnamed = [{ ...(first as (typeof list)[number]), author: null }, ...rest];
    const opened = await openSection('Versions', withVersions(memorySource(), unnamed));
    view = opened.view;
    const rows = [...opened.host.querySelectorAll('[data-slot="version-row"]')];
    expect(rows[0]?.textContent).toContain('Name not available');
    expect(rows[0]?.textContent).not.toContain('0190f300');
    expect(rows[1]?.textContent).not.toContain('Name not available');
  });

  it('rolls back only after the confirmation, with the note', async () => {
    const source = withVersions(memorySource(), list);
    const opened = await openSection('Versions', source);
    view = opened.view;
    const { host } = opened;
    await click(host.querySelector('[aria-label="Roll back to version 2"]'));
    expect(source.rollback).not.toHaveBeenCalled();
    const confirm = host.querySelector('[data-slot="rollback-confirm"]') as HTMLElement;
    expect(confirm.textContent).toContain('Roll back to version 2?');
    await setValue(confirm.querySelector('textarea'), 'Undo the role');
    await click(
      [...confirm.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Confirm')),
    );
    await settle();
    expect(source.rollback).toHaveBeenCalledWith(2, 3, 'Undo the role');
    expect(host.querySelector('[data-slot="versions-done"]')).not.toBeNull();
    expect(host.querySelector('[data-slot="rollback-confirm"]')).toBeNull();
  });

  it('cancels without a call and shows a refused rollback', async () => {
    const source = withVersions(memorySource(), list);
    const opened = await openSection('Versions', source);
    view = opened.view;
    const { host } = opened;
    await click(host.querySelector('[aria-label="Roll back to version 1"]'));
    await click([...host.querySelectorAll('button')].find((b) => b.textContent === 'Cancel'));
    expect(host.querySelector('[data-slot="rollback-confirm"]')).toBeNull();
    expect(source.rollback).not.toHaveBeenCalled();

    source.rollback.mockRejectedValueOnce(new Error('unknown_version'));
    await click(host.querySelector('[aria-label="Roll back to version 1"]'));
    await click(
      [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Confirm')),
    );
    await settle();
    expect(host.querySelector('[data-slot="versions-error"]')?.textContent).toContain(
      'unknown_version',
    );
  });

  it('what was typed is gone when the form is closed, also for the next version', async () => {
    const source = withVersions(memorySource(), list);
    const opened = await openSection('Versions', source);
    view = opened.view;
    const { host } = opened;
    const press = (label: string) =>
      click([...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith(label)));
    const open = (version: number) =>
      click(host.querySelector(`[aria-label="Roll back to version ${version}"]`));
    const typed = () => host.querySelector('textarea')?.value;

    await open(2);
    await setValue(host.querySelector('textarea'), 'Undo the role');
    // Cancelled, closed by its own button, and passed over for another version.
    await press('Cancel');
    await open(2);
    expect(typed()).toBe('');
    await setValue(host.querySelector('textarea'), 'Undo the role');
    await open(2);
    await open(2);
    expect(typed()).toBe('');
    await setValue(host.querySelector('textarea'), 'Undo the role');
    await open(1);
    expect(typed()).toBe('');

    // A refused rollback keeps the form open, and what was typed in it.
    await setValue(host.querySelector('textarea'), 'Back to the start');
    source.rollback.mockRejectedValueOnce(new Error('conflict'));
    await press('Confirm');
    await settle();
    expect(typed()).toBe('Back to the start');
    await open(2);
    await press('Confirm');
    await settle();
    expect(source.rollback).toHaveBeenLastCalledWith(2, 3, undefined);
  });

  it('a version published meanwhile stays: nothing is rolled back, and the list shows it', async () => {
    const source = withVersions(memorySource(), list);
    const opened = await openSection('Versions', source);
    view = opened.view;
    const { host } = opened;
    const press = (label: string) =>
      click([...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith(label)));
    source.rollback.mockRejectedValueOnce(
      Object.assign(new Error('Conflict'), { code: 'CONFLICT', data: { reason: 'stale_base' } }),
    );
    theyPublish(source, source.versions);
    await click(host.querySelector('[aria-label="Roll back to version 2"]'));
    await press('Confirm');
    await settle();
    expect(source.rollback).toHaveBeenLastCalledWith(2, 3, undefined);
    expect(host.querySelector('[data-slot="versions-changed"]')?.textContent).toBe(
      'Another version was published meanwhile, so nothing was rolled back. Look at the list before you try again.',
    );
    expect(host.querySelector('[data-slot="versions-done"]')).toBeNull();
    expect(host.querySelector('[data-slot="rollback-confirm"]')).toBeNull();
    expect(host.querySelector('[data-slot="version-row"]')?.textContent).toContain('Theirs');
    await click(host.querySelector('[aria-label="Roll back to version 2"]'));
    await press('Confirm');
    await settle();
    expect(source.rollback).toHaveBeenLastCalledWith(2, 4, undefined);
    expect(host.querySelector('[data-slot="versions-done"]')).not.toBeNull();
  });

  it('names the version of the moment the question was opened, though the list moved on', async () => {
    const source = withVersions(memorySource(), list);
    let reload = async () => {};
    const Watched = () => {
      const { store } = useBuilder();
      reload = () => store.reload();
      return <VersionsSection />;
    };
    const sections = defaultSections.map((s) =>
      s.key === 'versions' ? { ...s, Component: Watched } : s,
    );
    const opened = await openSection('Versions', source, undefined, sections);
    view = opened.view;
    const { host } = opened;
    await click(host.querySelector('[aria-label="Roll back to version 2"]'));
    theyPublish(source, source.versions);
    await act(async () => reload());
    await settle();
    expect(host.querySelector('[data-slot="version-row"]')?.textContent).toContain('Theirs');
    await click(
      [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Confirm')),
    );
    await settle();
    expect(source.rollback).toHaveBeenLastCalledWith(2, 3, undefined);
  });

  it('names the feature of a refusal in words, so whoever may switch it knows which', async () => {
    const source = withVersions(memorySource(), list);
    const opened = await openSection('Versions', source);
    view = opened.view;
    const { host } = opened;
    const id = '0190f300-0000-7000-8000-0000000000bb';
    const issues = [{ path: `objects.${id}`, code: 'feature_off', message: 'access.rules' }];
    source.rollback.mockRejectedValueOnce(
      Object.assign(new Error('Validation failed'), { code: 'VALIDATION', data: { issues } }),
    );
    await click(host.querySelector('[aria-label="Roll back to version 1"]'));
    await click(
      [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Confirm')),
    );
    await settle();
    expect(host.querySelector('[data-slot="versions-error"]')?.textContent).toBe(
      'This version has a role or a field that your plan does not let you change like this. It needs the feature “Rules by unit, colleague or link”.',
    );
  });

  it('says so when the document has no versions', async () => {
    const opened = await openSection('Versions');
    view = opened.view;
    expect(opened.host.querySelector('[data-slot="versions-none"]')).not.toBeNull();
  });
});

describe('a rollback the server refuses for roles', () => {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const EXCEEDS =
    'You cannot publish this role: it gives, or gave before, more than you hold yourself.';

  /** The history, on a workspace whose published version calls Sales "Sales team". */
  async function open(resolved: () => Promise<unknown>) {
    const source = withVersions(memorySource(), list);
    view = mount();
    const api = {
      me: { get: async () => ({ features: ['core', 'builder'] }) },
      builder: {},
      config: { resolved },
    } as unknown as BuilderApi;
    await view.render(<Builder api={api} registry={registry} source={source} />);
    await settle();
    const { host } = view;
    const press = async (label: string) => {
      const button = [...host.querySelectorAll('button')].find((b) =>
        (b.getAttribute('aria-label') ?? b.textContent ?? '').startsWith(label),
      );
      button?.focus();
      await click(button);
      await settle();
      return button;
    };
    await press('Versions');
    await press('Roll back to version 1');
    const said = (slot: string) => host.querySelector(`[data-slot="${slot}"]`)?.textContent ?? null;
    const refuse = (...issues: { path: string; code: string; message?: string }[]) =>
      source.rollback.mockRejectedValueOnce(
        Object.assign(new Error('Invalid input'), { code: 'VALIDATION', data: { issues } }),
      );
    return { source, press, said, refuse, host };
  }
  const published = async () => ({
    config: { roles: [{ id: SALES, key: 'sales', name: { en: 'Sales team' } }] },
  });

  it('names each role, from the version in force or the draft, and says why', async () => {
    const { press, said, refuse, host } = await open(published);
    refuse(
      { path: `objects.${SALES}`, code: 'exceeds_own_rights' },
      { path: `objects.${ADMIN}`, code: 'last_admin' },
      { path: `objects.${ADMIN}`, code: 'feature_off', message: 'access.tags' },
    );
    const confirm = await press('Confirm');
    expect(said('versions-refused')).toBe(
      `2 roles were refusedSales team: ${EXCEEDS}Admin: Nobody would be left who can manage members. This version has other tag rules for this role than your plan lets you change.`,
    );
    expect(said('versions-error')).toBeNull();
    // The form stays, and so does the focus; the draft was not refused.
    expect(document.activeElement).toBe(confirm);
    expect(said('rollback-confirm')).not.toBeNull();
    expect(said('roles-refused')).toBeNull();
    expect(host.textContent).not.toMatch(/objects\.|exceeds_own_rights|0190f300/);
  });

  it('keeps the words of another object beside them, and empties both with the next success', async () => {
    const { press, said, refuse } = await open(published);
    refuse(
      { path: `objects.${SALES}`, code: 'made_up_yesterday' },
      { path: `objects.${NAME_FIELD}`, code: 'type_changed' },
    );
    await press('Confirm');
    expect(said('versions-refused')).toBe(
      '1 role was refusedSales team: This role was refused. Look at what it allows and try again.',
    );
    expect(said('versions-error')).toBe(
      `Something else was refused as well. (objects.${NAME_FIELD}: type_changed)`,
    );
    await press('Confirm');
    expect(said('versions-done')).toContain('Rolled back');
    expect(said('versions-refused')).toBeNull();
    expect(said('versions-error')).toBeNull();
  });

  it.each(['Roll back to version 2', 'Cancel'])(
    'takes the words of a refusal away with its version: %s',
    async (label) => {
      const { press, said, refuse } = await open(published);
      refuse(
        { path: `objects.${SALES}`, code: 'exceeds_own_rights' },
        { path: `objects.${NAME_FIELD}`, code: 'type_changed' },
      );
      await press('Confirm');
      expect(said('versions-refused')).not.toBeNull();
      expect(said('versions-error')).not.toBeNull();
      await press(label);
      expect(said('versions-refused')).toBeNull();
      expect(said('versions-error')).toBeNull();
    },
  );

  it('takes the name of the draft when the version in force cannot be asked', async () => {
    const { press, said, refuse } = await open(async () => Promise.reject(new Error('offline')));
    refuse({ path: `objects.${SALES}`, code: 'exceeds_own_rights' });
    await press('Confirm');
    expect(said('versions-refused')).toBe(`1 role was refusedSales: ${EXCEEDS}`);
  });

  it('takes the name of the draft when the version in force does not answer in time', async () => {
    const { said, refuse, host } = await open(() => new Promise(() => undefined));
    refuse({ path: `objects.${SALES}`, code: 'exceeds_own_rights' });
    vi.useFakeTimers();
    try {
      await click(
        [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Confirm')),
      );
      expect(said('versions-refused')).toBeNull();
      await act(async () => void (await vi.advanceTimersByTimeAsync(PUBLISHED_WAIT_MS)));
      expect(said('versions-refused')).toBe(`1 role was refusedSales: ${EXCEEDS}`);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says a role only the old version has without its id', async () => {
    const { press, said, refuse } = await open(published);
    refuse({ path: 'objects.0190f300-0000-7000-8000-0000000000bb', code: 'exceeds_own_rights' });
    await press('Confirm');
    expect(said('versions-error')).toBe(
      'This goes beyond your own permissions, or it uses or opens a field that is hidden from you. Someone with those permissions can publish it.',
    );
  });
});
