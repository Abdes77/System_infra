// The version history: the list with date, author, source and note, and a rollback that asks first.
import { afterEach, describe, expect, it } from 'vitest';
import { click, type Mounted, setValue } from '../forms/helpers.tsx';
import { memorySource, openSection, settle, withVersions } from '../roles-editor/helpers.tsx';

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
    expect(source.rollback).toHaveBeenCalledWith(2, 'Undo the role');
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
    expect(source.rollback).toHaveBeenLastCalledWith(2, undefined);
  });

  it('names the feature key of a refusal, so whoever may switch it knows which', async () => {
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
      `Validation failed (objects.${id}: feature_off access.rules)`,
    );
  });

  it('says so when the document has no versions', async () => {
    const opened = await openSection('Versions');
    view = opened.view;
    expect(opened.host.querySelector('[data-slot="versions-none"]')).not.toBeNull();
  });
});
