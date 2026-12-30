// The draft's problems of workflows (TUI04S09c): by name and in words, with the way to the page;
// the builder's general list keeps everything else, each problem said once.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allGrants, Builder, type BuilderApi } from '../../src/index.tsx';
import { type Mounted, mount } from '../forms/helpers.tsx';
import {
  ALL_FEATURES,
  button,
  EVERY_MONDAY,
  focused,
  memorySource,
  ON_DEAL,
  openWorkflows,
  press,
  SALES,
  settle,
  setWidth,
} from './helpers.tsx';
import { appears } from './wait.ts';

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await settle();
  document.body.innerHTML = '';
  setWidth(1024);
});

const q = (host: ParentNode, slot: string) =>
  host.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
const issues = [
  { path: `objects.${ON_DEAL}`, code: 'missing_ref' },
  { path: `objects.${ON_DEAL}.body.start`, code: 'start_missing' },
  { path: `objects.${EVERY_MONDAY}`, code: 'something_new' },
  { path: `objects.${SALES}`, code: 'invalid_shape' },
];

describe('the draft problems of workflows', () => {
  it('are said by name in their own list, and the rest in the general one, each once', async () => {
    const opened = await openWorkflows({ source: memorySource({ issues }) });
    view = opened.view;
    const host = opened.host;
    const own = q(host, 'workflow-draft-problems') as HTMLElement;
    const sections = [...own.querySelectorAll('[data-slot="draft-workflow"]')];
    expect(sections.map((s) => s.querySelector('h3')?.textContent)).toEqual([
      'Tell sales',
      'Weekly summary',
    ]);
    expect([...(sections[0] as Element).querySelectorAll('li')].map((l) => l.textContent)).toEqual([
      'Something it names no longer exists, or you may not see it.',
      'No step is marked as the first one.',
    ]);
    expect(sections[1]?.textContent).toContain('Something in this workflow is not right.');
    expect(own.textContent).not.toContain('objects.');
    const general = q(host, 'draft-issues') as HTMLElement;
    expect(general.querySelectorAll('li')).toHaveLength(1);
    expect(general.textContent).toContain(`objects.${SALES}: invalid_shape`);
    expect(general.textContent).not.toContain(ON_DEAL);
  });

  // The draft's own code for every problem of a formula, and the one a person meets first.
  it('say that a formula does not work', async () => {
    const formula = [{ path: `objects.${ON_DEAL}`, code: 'invalid_formula' }];
    const opened = await openWorkflows({ source: memorySource({ issues: formula }) });
    view = opened.view;
    const own = q(opened.host, 'workflow-draft-problems') as HTMLElement;
    expect([...own.querySelectorAll('li')].map((l) => l.textContent)).toEqual([
      'A formula in it does not work.',
    ]);
  });

  it('leave no general list when nothing else is wrong', async () => {
    const opened = await openWorkflows({ source: memorySource({ issues: issues.slice(0, 2) }) });
    view = opened.view;
    expect(q(opened.host, 'draft-issues')).toBeNull();
    expect(q(opened.host, 'workflow-draft-problems')).not.toBeNull();
  });

  it('say a sentence once when two problems of a workflow read the same', async () => {
    const same = [
      { path: `objects.${ON_DEAL}.body.trigger.typeId`, code: 'missing_ref' },
      { path: `objects.${ON_DEAL}.body.runAs.roleId`, code: 'missing_ref' },
      { path: `objects.${EVERY_MONDAY}.body.runAs.roleId`, code: 'missing_ref' },
    ];
    const opened = await openWorkflows({ source: memorySource({ issues: same }) });
    view = opened.view;
    const sections = [...opened.host.querySelectorAll('[data-slot="draft-workflow"]')];
    // Once for each workflow that has it.
    expect(sections.map((s) => [...s.querySelectorAll('li')].map((l) => l.textContent))).toEqual([
      ['Something it names no longer exists, or you may not see it.'],
      ['Something it names no longer exists, or you may not see it.'],
    ]);
  });

  it('stay in the general list for a workflow the draft no longer has', async () => {
    const opened = await openWorkflows({
      source: memorySource({ issues: issues.slice(0, 3), without: [EVERY_MONDAY] }),
    });
    view = opened.view;
    const host = opened.host;
    expect(host.querySelectorAll('[data-slot="draft-workflow"]')).toHaveLength(1);
    const general = q(host, 'draft-issues') as HTMLElement;
    expect(general.querySelectorAll('li')).toHaveLength(1);
    expect(general.textContent).toContain('something_new');
  });

  it('are read, without a way to the page, by who may not edit workflows', async () => {
    const grants = { ...allGrants(), 'config.edit.workflows': false };
    const registry = createRegistry();
    registerStandardBlocks(registry);
    const api = {
      me: { get: vi.fn(async () => ({ features: ALL_FEATURES, stage: 'ok' })) },
      builder: {},
    } as unknown as BuilderApi;
    view = mount();
    await view.render(
      <Builder api={api} registry={registry} source={memorySource({ issues, grants })} />,
    );
    const { host } = view;
    const list = await appears(() => q(host, 'workflow-draft-problems'), 'no draft problems');
    expect(list.textContent).toContain('No step is marked as the first one.');
    expect(list.querySelector('button')).toBeNull();
  });

  it('lead to their workflow by keyboard, from another section, also at 390 px', async () => {
    setWidth(390);
    const opened = await openWorkflows({ source: memorySource({ issues }) });
    view = opened.view;
    const host = opened.host;
    await press(button('Data', host), 'Enter');
    await press(button('Open the workflow Weekly summary', host), 'Enter');
    await act(async () => {
      await vi.waitFor(() => expect(q(host, 'workflow-page')).toBeTruthy(), { timeout: 10_000 });
    });
    await settle();
    const title = q(host, 'workflow-page')?.querySelector('h2');
    expect(title?.textContent).toBe('Weekly summary');
    expect(focused()).toBe(title);
    const list = q(host, 'workflow-draft-problems') as HTMLElement;
    expect(list.querySelector('[data-slot="alert-description"]')?.className).toContain(
      'break-words',
    );
  });
});
