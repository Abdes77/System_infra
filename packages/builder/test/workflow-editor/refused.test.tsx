// A change the server refuses: said in our words by its code, the list shows the draft as it is,
// and the store remembers what was refused until the next success.
import { act, createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DraftSource } from '../../src/source.ts';
import { type DraftStore, objectName, publishIssueText, useDraftStore } from '../../src/store.ts';
import { catalog, click, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import {
  button,
  dialog,
  memorySource,
  ON_DEAL,
  openMenu,
  openWorkflows,
  press,
  rowOf,
  settle,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await settle();
  document.body.innerHTML = '';
});

const SERVER_ENGLISH = 'Changed by someone else';
const refusal = (code: string, data?: unknown) =>
  Object.assign(new Error(SERVER_ENGLISH), { code, ...(data ? { data } : {}) });
const off = refusal('VALIDATION', { issues: [{ path: 'ops.0', code: 'feature_off' }] });
const texts = (catalog.workflowEditor as { refused: Record<string, string> }).refused;

const CASES: [string, unknown, string][] = [
  ['feature_off', off, 'featureOff'],
  ['draft_rev', refusal('CONFLICT', { reason: 'draft_rev' }), 'draftRev'],
  ['FORBIDDEN', refusal('FORBIDDEN'), 'forbidden'],
  ['a read-only workspace', refusal('TENANT_READ_ONLY'), 'readOnly'],
  ['a workspace that is shut', refusal('TENANT_LOCKED'), 'readOnly'],
  ['a lost connection', new TypeError('Failed to fetch'), 'connection'],
  ['a timeout', new DOMException('The operation timed out', 'TimeoutError'), 'connection'],
  [
    'a refused form',
    refusal('VALIDATION', { issues: [{ path: `objects.${ON_DEAL}`, code: 'invalid' }] }),
    'format',
  ],
  ['an unknown code', refusal('SOMETHING_NEW'), 'general'],
];

describe('a refused change', () => {
  it.each(CASES)('%s has its own text and shows the draft as it is', async (_n, error, key) => {
    const source = memorySource();
    const opened = await openWorkflows({ source });
    view = opened.view;
    const host = opened.host;
    source.refuse = error;
    await press((await openMenu(host, 'a_deal'))('Turn off'), 'Enter');
    const note = host.querySelector('[data-slot="workflow-refused"]');
    expect(note?.textContent).toBe(texts[key]);
    expect(note?.getAttribute('role')).toBe('alert');
    expect(host.querySelector('[data-slot="builder-error"]')).toBeNull();
    for (const part of [SERVER_ENGLISH, 'objects.', 'ops.', 'feature_off', 'CONFLICT']) {
      expect(host.textContent).not.toContain(part);
    }
    expect(rowOf(host, 'a_deal').querySelector('[data-slot="workflow-state"]')?.textContent).toBe(
      'On',
    );
    // The next success takes the note away.
    source.refuse = null;
    await press((await openMenu(host, 'a_deal'))('Turn off'), 'Enter');
    expect(host.querySelector('[data-slot="workflow-refused"]')).toBeNull();
  });

  // What the publish check raises for a workflow is said by its card, with no second note.
  it('a refusal of the publish check is said by the card of its workflow alone', async () => {
    const source = memorySource();
    const opened = await openWorkflows({ source });
    view = opened.view;
    const host = opened.host;
    source.refuse = refusal('VALIDATION', {
      issues: [{ path: `objects.${ON_DEAL}`, code: 'run_as_exceeds' }],
    });
    await press((await openMenu(host, 'a_deal'))('Turn off'), 'Enter');
    const card = host.querySelector('[data-slot="refused-workflow"]');
    expect(card?.textContent).toContain('Tell sales');
    expect(host.querySelector('[data-slot="workflow-refused"]')).toBeNull();
    expect(host.querySelector('[data-slot="builder-error"]')).toBeNull();
    for (const part of [SERVER_ENGLISH, 'objects.', 'run_as_exceeds', ON_DEAL]) {
      expect(host.textContent).not.toContain(part);
    }
    source.refuse = null;
    await press((await openMenu(host, 'a_deal'))('Turn off'), 'Enter');
    expect(host.querySelector('[data-slot="publish-refusal"]')).toBeNull();
  });

  it('keeps the new workflow dialog and what was typed, and says it there', async () => {
    const source = memorySource();
    const opened = await openWorkflows({ source });
    view = opened.view;
    source.refuse = off;
    await click(button('New workflow'));
    await click(document.body.querySelector('input[value="button"]'));
    const name = () =>
      document.body.querySelector<HTMLInputElement>('[data-slot="localized-row"] input');
    await setValue(name(), 'Kept');
    await click(button('Create workflow'));
    await settle();
    expect(dialog()?.querySelector('[data-slot="workflow-refused"]')?.textContent).toBe(
      texts.featureOff,
    );
    expect(name()?.value).toBe('Kept');
    expect(document.body.querySelectorAll('[data-slot="workflow-refused"]')).toHaveLength(1);
  });

  it('does not call a publish refused when only the load after it failed', async () => {
    const source = memorySource();
    const opened = await openWorkflows({ source });
    view = opened.view;
    const host = opened.host;
    await press((await openMenu(host, 'a_deal'))('Turn off'), 'Enter');
    source.load = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await click(button('Publish', host));
    await settle();
    expect(source.publish).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-slot="workflow-refused"]')?.textContent).toBe(texts.notLoaded);
  });

  it("leaves the builder's own line to the other sections", async () => {
    const source = memorySource();
    const opened = await openWorkflows({ source });
    view = opened.view;
    const host = opened.host;
    source.refuse = refusal('FORBIDDEN');
    await press((await openMenu(host, 'a_deal'))('Turn off'), 'Enter');
    await click(button('Data', host));
    await settle();
    expect(host.querySelector('[data-slot="builder-error"]')?.textContent).toContain(
      SERVER_ENGLISH,
    );
  });
});

describe('DraftStore.refused', () => {
  async function store(source: DraftSource, issueText?: Parameters<typeof useDraftStore>[1]) {
    let held: DraftStore | undefined;
    const Probe = () => {
      held = useDraftStore(source, issueText);
      return null;
    };
    view = mount();
    await view.render(createElement(Probe));
    await settle();
    return () => held as DraftStore;
  }
  const change = [{ op: 'remove' as const, id: ON_DEAL }];

  it('is empty at first, filled by a refused change, kept by a reload, emptied by a success', async () => {
    const source = memorySource();
    const at = await store(source);
    expect(at().refused).toEqual([]);
    expect(at().refusedCode).toBeNull();
    source.refuse = off;
    await act(async () => {
      expect(await at().applyOps(change)).toBe(false);
    });
    const issues = [{ path: 'ops.0', code: 'feature_off' }];
    expect(at().refused).toEqual(issues);
    expect(at().refusedCode).toBe('VALIDATION');
    await act(() => at().reload());
    expect(at().error).toBeNull();
    expect(at().refused).toEqual(issues);
    expect(at().refusedCode).toBe('VALIDATION');
    source.refuse = null;
    await act(async () => {
      expect(await at().applyOps(change)).toBe(true);
    });
    expect(at().refused).toEqual([]);
    expect(at().refusedCode).toBeNull();
  });

  // The join of the two sides of the store (TUI04 merge 3): the caller who takes a refusal itself
  // (`onRefused`) says it itself, so neither `error` nor `refused` moves; without one both are set.
  it('leaves error, refused and refusedCode as they were when the caller takes the refusal, and sets all three when nobody does', async () => {
    const source = memorySource();
    const at = await store(source);
    const forbidden = refusal('FORBIDDEN');
    const taken: unknown[] = [];
    source.refuse = forbidden;
    await act(async () => {
      expect(await at().applyOps(change, (error) => taken.push(error))).toBe(false);
    });
    expect(taken).toEqual([forbidden]);
    expect(at().error).toBeNull();
    expect(at().refused).toEqual([]);
    expect(at().refusedCode).toBeNull();

    // Nobody takes it: the store says it, in both forms.
    source.refuse = off;
    await act(async () => {
      expect(await at().applyOps(change)).toBe(false);
    });
    const issues = [{ path: 'ops.0', code: 'feature_off' }];
    const said = at().error;
    expect(said).toContain(SERVER_ENGLISH);
    expect(said).toContain('ops.0: feature_off');
    expect(at().refused).toEqual(issues);
    expect(at().refusedCode).toBe('VALIDATION');

    // A later refusal a caller takes changes nothing of what the store said before.
    source.refuse = refusal('CONFLICT', { reason: 'draft_rev' });
    await act(async () => {
      expect(await at().applyOps(change, (error) => taken.push(error))).toBe(false);
    });
    expect(taken).toEqual([forbidden, source.refuse]);
    expect(at().error).toBe(said);
    expect(at().refused).toEqual(issues);
    expect(at().refusedCode).toBe('VALIDATION');

    // The next success empties both, whoever would have taken a refusal.
    source.refuse = null;
    await act(async () => {
      expect(await at().applyOps(change, (error) => taken.push(error))).toBe(true);
    });
    expect(taken).toHaveLength(2);
    expect(at().error).toBeNull();
    expect(at().refused).toEqual([]);
    expect(at().refusedCode).toBeNull();
  });

  // A refused publish says both: `error` in the words of the catalog for the issues that have a
  // text, with the name the draft has for the object, and `refused` the issues as they came.
  it('a refused publish says what its issues mean in error and keeps them in refused', async () => {
    const texts = (catalog.builder as { publishIssue: Record<string, string> }).publishIssue;
    const source = memorySource();
    const at = await store(source, (issue, objects) =>
      publishIssueText(
        (key, values) =>
          (texts[key.replace('publishIssue.', '')] ?? key).replace(
            '{{field}}',
            values?.field ?? '',
          ),
        issue,
        (id) => objectName(objects, id, 'en'),
      ),
    );
    const issues = [
      { path: `objects.${ON_DEAL}`, code: 'exceeds_own_rights', message: 'field_shown' },
    ];
    source.publish = vi.fn(async () => {
      throw refusal('VALIDATION', { issues });
    });
    await act(async () => {
      expect(await at().publish()).toBe(false);
    });
    const shown = (texts.field_shown as string).replace('{{field}}', 'Tell sales');
    expect(at().error).toBe(`${shown} (objects.${ON_DEAL}: exceeds_own_rights)`);
    expect(at().error).not.toContain(SERVER_ENGLISH);
    expect(at().refused).toEqual(issues);
    expect(at().refusedCode).toBe('VALIDATION');
  });

  it('is filled by a refused publish and page save, and emptied by a discard', async () => {
    const source = memorySource();
    const at = await store(source);
    source.refuse = refusal('CONFLICT', { reason: 'stale_base' });
    await act(async () => {
      expect(await at().publish()).toBe(false);
    });
    expect(at().refusedCode).toBe('stale_base');
    await act(async () => {
      expect(await at().discard()).toBe(true);
    });
    expect(at().refusedCode).toBeNull();
    source.refuse = null;
    source.publish = vi.fn(async () => {
      throw off;
    });
    await act(async () => {
      await at().publish();
    });
    expect(at().refused).toHaveLength(1);
    source.publish = vi.fn(async () => undefined);
    await act(async () => {
      expect(await at().publish()).toBe(true);
    });
    expect(at().refused).toEqual([]);
  });
});
