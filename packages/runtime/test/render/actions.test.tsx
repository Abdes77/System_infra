import { Toaster, toast } from '@erp/ui';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type ActionEnv,
  createRuntimeQueryClient,
  resolveOperand,
  runAction,
} from '../../src/index.ts';
import { deferred, row } from '../data/helpers.tsx';
import {
  button,
  click,
  config,
  fakeApi,
  h1,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  scopeOf,
} from './helpers.tsx';

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  vi.restoreAllMocks();
});

const press = (label: string, action: unknown, payload?: Record<string, unknown>) =>
  node(
    'button',
    { label, ...(payload ? { payload } : {}) },
    {
      on: { press: action as never },
    },
  );

function actionPage() {
  const root = node(
    'stack',
    { testId: 'root' },
    {
      children: [
        node('scope', {}, { id: 's' }),
        press(
          'openPage',
          {
            do: 'openPage',
            pageId: 'detail',
            params: { rid: { field: 'id' }, from: { var: 'page.tab' }, who: { var: 'user.id' } },
          },
          { id: 'a' },
        ),
        press(
          'openDrawer',
          {
            do: 'openDrawer',
            pageId: 'detail',
            params: { rid: { field: 'id' }, mode: { var: 'vars.mode' } },
          },
          { id: 'b' },
        ),
        press(
          'createRecord',
          {
            do: 'createRecord',
            typeId: 'task',
            values: {
              title: { field: 'title' },
              owner: { var: 'user.id' },
              done: { value: false },
              note: { var: 'vars.missing' },
            },
          },
          { title: 'New task' },
        ),
        press(
          'updateRecord',
          {
            do: 'updateRecord',
            typeId: 'task',
            id: { field: 'id' },
            values: { title: { var: 'vars.mode' }, note: { var: 'page.nothing' } },
          },
          { id: 'a', version: 4 },
        ),
        press('updateFetched', {
          do: 'updateRecord',
          typeId: 'task',
          id: { value: 'b' },
          values: { done: { value: true } },
        }),
        press(
          'setVariable',
          { do: 'setVariable', name: 'mode', value: { field: 'mode' } },
          { mode: 'edit' },
        ),
        press('noWorkflow', { do: 'runWorkflow' }),
        press('unknown', { do: 'runScript', code: 'alert(1)' }),
        press(
          'workflow',
          { do: 'runWorkflow', workflowId: 'w1', recordId: { field: 'id' } },
          { id: 'a' },
        ),
        press(
          'modal',
          {
            do: 'openModal',
            pageId: 'detail',
            params: { rid: { field: 'id' }, mode: { var: 'vars.mode' } },
          },
          { id: 'm' },
        ),
        press('undeclared', { do: 'setVariable', name: 'nope', value: { value: 1 } }),
      ],
    },
  );
  return page('home', 'Home', root, {
    params: [{ name: 'tab', type: 'text' }],
    vars: [{ name: 'mode', type: 'text', initial: 'view' }],
  });
}

const detail = page('detail', 'Detail', node('scope', {}, { id: 'd' }), {
  params: [
    { name: 'rid', type: 'text' },
    { name: 'from', type: 'text' },
    { name: 'who', type: 'text' },
    { name: 'mode', type: 'text' },
  ],
});

type Start = ReturnType<
  typeof vi.fn<
    (input: {
      workflowId: string;
      recordId?: string;
      commandId: string;
    }) => Promise<{ runId: string }>
  >
>;
function mockStart(api: unknown): Start {
  const start: Start = vi.fn(async () => ({ runId: 'r1' }));
  (api as { workflows?: unknown }).workflows = { start };
  return start;
}

async function mount(queryClient?: ReturnType<typeof createRuntimeQueryClient>) {
  const fake = fakeApi([row('a', { title: 'A' }, 4), row('b', { title: 'B' }, 9)]);
  app = await mountApp(
    config([actionPage(), detail], [nav('i', 'Home', 'home')]),
    '/p/home?tab=t1',
    {
      api: fake.api,
      ...(queryClient ? { queryClient } : {}),
    },
  );
  return fake;
}

describe('the seven actions', () => {
  it('openPage goes to the page with its parameters from the payload, page and user', async () => {
    await mount();
    await click(button('openPage'));
    expect(app?.navigate).toHaveBeenLastCalledWith('/p/detail?rid=a&from=t1&who=u1');
    expect(h1()).toBe('Detail');
    expect(scopeOf('d').page).toEqual({ rid: 'a', from: 't1', who: 'u1', mode: null });
  });

  it('openDrawer keeps the page and adds the drawer with its parameters', async () => {
    await mount();
    await click(button('openDrawer'));
    expect(app?.navigate).toHaveBeenLastCalledWith(
      '/p/home?tab=t1&drawer=detail&drawer.rid=b&drawer.mode=view',
    );
    expect(h1()).toBe('Home');
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(scopeOf('d').page).toMatchObject({ rid: 'b', mode: 'view' });
  });

  it('createRecord creates a record with the resolved values; nulls are left out', async () => {
    const fake = await mount();
    await click(button('createRecord'));
    expect(fake.create).toHaveBeenCalledTimes(1);
    expect(fake.create.mock.calls[0]?.[0]).toMatchObject({
      typeId: 'task',
      values: { title: 'New task', owner: 'u1', done: false },
    });
    expect(fake.create.mock.calls[0]?.[0].values).not.toHaveProperty('note');
  });

  it('updateRecord updates with the version the payload carries, else the current one', async () => {
    const fake = await mount();
    await click(button('updateRecord'));
    expect(fake.update).toHaveBeenLastCalledWith({
      typeId: 'task',
      id: 'a',
      expectedVersion: 4,
      values: { title: 'view', note: null },
      commandId: expect.any(String),
    });
    expect(fake.get).not.toHaveBeenCalled();

    await click(button('updateFetched'));
    expect(fake.get).toHaveBeenCalledWith({ typeId: 'task', id: 'b' });
    expect(fake.update).toHaveBeenLastCalledWith({
      typeId: 'task',
      id: 'b',
      expectedVersion: 9,
      values: { done: true },
      commandId: expect.any(String),
    });
  });

  it('setVariable sets a variable of the page; an undeclared one is ignored', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mount();
    await click(button('setVariable'));
    expect(scopeOf('s').vars).toEqual({ mode: 'edit' });
    await click(button('undeclared'));
    expect(scopeOf('s').vars).toEqual({ mode: 'edit' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('nope'));
  });

  it('ignores any other action with a console warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fake = await mount();
    await click(button('unknown'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('action ignored'), {
      do: 'runScript',
      code: 'alert(1)',
    });
    expect(app?.navigate).not.toHaveBeenCalled();
    expect(fake.create).not.toHaveBeenCalled();
    expect(fake.update).not.toHaveBeenCalled();
  });

  it('runWorkflow calls workflows.start with the workflow, the record and a fresh command id', async () => {
    const ok = vi.spyOn(toast, 'success').mockImplementation(() => 1);
    const fake = await mount();
    const start = mockStart(fake.api);
    await click(button('workflow'));
    await click(button('workflow'));
    expect(start).toHaveBeenCalledTimes(2);
    expect(start.mock.calls[0]?.[0]).toMatchObject({ workflowId: 'w1', recordId: 'a' });
    expect(start.mock.calls[0]?.[0].commandId).not.toBe(start.mock.calls[1]?.[0].commandId);
    expect(ok).toHaveBeenCalledWith('Workflow started');
    expect(fake.create).not.toHaveBeenCalled();
    expect(app?.navigate).not.toHaveBeenCalled();
  });

  it.each([
    ['FORBIDDEN', undefined, 'You are not allowed to run this workflow.'],
    ['NOT_FOUND', undefined, 'The workflow or the record was not found.'],
    [
      'VALIDATION',
      { issues: [{ path: 'workflowId', code: 'limit_runs' }] },
      'The workspace has used all the workflow runs its plan allows this month.',
    ],
    ['INTERNAL', undefined, 'The workflow could not be started.'],
  ])('runWorkflow shows the error toast for %s', async (code, data, text) => {
    const bad = vi.spyOn(toast, 'error').mockImplementation(() => 1);
    const fake = await mount();
    mockStart(fake.api).mockRejectedValue(Object.assign(new Error('x'), { code, data }));
    await click(button('workflow'));
    expect(bad).toHaveBeenCalledWith(text);
  });

  it('runWorkflow ignores a second press while the first call is open', async () => {
    vi.spyOn(toast, 'success').mockImplementation(() => 1);
    const fake = await mount();
    let done: (v: { runId: string }) => void = () => {};
    const start = mockStart(fake.api);
    start.mockImplementation(() => new Promise((r) => (done = r)));
    await click(button('workflow'));
    await click(button('workflow'));
    expect(start).toHaveBeenCalledTimes(1);
    await act(async () => done({ runId: 'r' }));
  });

  it.each(['answer', 'refusal'])(
    'runWorkflow tells the next person nothing of a late %s',
    async (end) => {
      const said = [
        vi.spyOn(toast, 'success').mockImplementation(() => 1),
        vi.spyOn(toast, 'error').mockImplementation(() => 1),
      ];
      const client = createRuntimeQueryClient();
      const fake = await mount(client);
      const call = deferred<{ runId: string }>();
      mockStart(fake.api).mockImplementationOnce(() => call.promise);
      await click(button('workflow'));
      const me = client.getQueryData<{ user: object }>(['me']);
      await act(async () => {
        client.setQueryData(['me'], { ...me, user: { ...me?.user, id: 'u2' } });
        if (end === 'answer') call.resolve({ runId: 'r' });
        else call.reject(Object.assign(new Error('x'), { code: 'FORBIDDEN' }));
      });
      for (const toasted of said) expect(toasted).not.toHaveBeenCalled();
    },
  );

  it('runWorkflow without a workflowId is ignored with a warning and no call', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fake = await mount();
    const start = mockStart(fake.api);
    await click(button('noWorkflow'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no workflowId'), {
      do: 'runWorkflow',
    });
    expect(start).not.toHaveBeenCalled();
  });

  it('runWorkflow shows "Workflow started" from the real catalog', async () => {
    const fake = await mount();
    const host = document.createElement('div');
    document.body.append(host);
    const toaster = createRoot(host);
    await act(async () => toaster.render(<Toaster />));
    mockStart(fake.api);
    await click(button('workflow'));
    await vi.waitFor(() => expect(document.body.textContent).toContain('Workflow started'));
    await act(async () => toaster.unmount());
    host.remove();
  });

  it('openModal keeps the page and adds the modal with its parameters', async () => {
    await mount();
    await click(button('modal'));
    expect(app?.navigate).toHaveBeenLastCalledWith(
      '/p/home?tab=t1&modal=detail&modal.rid=m&modal.mode=view',
    );
    expect(h1()).toBe('Home');
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(scopeOf('d').page).toMatchObject({ rid: 'm', mode: 'view' });
  });

  it('resolves operands against payload, parameters, variables and the user', async () => {
    const scope = {
      user: { id: 'u9' },
      now: '2026-03-04T05:06:07.000Z',
      page: { p: 'P' },
      vars: { v: 2 },
    };
    const payload = { id: 'r1' };
    expect(resolveOperand({ field: 'id' }, payload, scope)).toBe('r1');
    expect(resolveOperand({ field: 'absent' }, payload, scope)).toBeNull();
    expect(resolveOperand({ value: 5 }, payload, scope)).toBe(5);
    expect(resolveOperand({ var: 'user.id' }, payload, scope)).toBe('u9');
    expect(resolveOperand({ var: 'now' }, payload, scope)).toBe(scope.now);
    expect(resolveOperand({ var: 'today' }, payload, scope)).toBe('2026-03-04');
    expect(resolveOperand({ var: 'page.p' }, payload, scope)).toBe('P');
    expect(resolveOperand({ var: 'vars.v' }, payload, scope)).toBe(2);
    expect(resolveOperand({ var: 'vars.none' }, payload, scope)).toBeNull();

    const env: ActionEnv = {
      scope: () => scope,
      openPage: vi.fn(),
      openDrawer: vi.fn(),
      openModal: vi.fn(),
      setVariable: vi.fn(),
      changes: { createRecord: vi.fn(), updateRecord: vi.fn(), removeRecord: vi.fn() },
      currentVersion: vi.fn(),
      runWorkflow: vi.fn(),
    };
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const bad of [null, 'openPage', { do: 'removeRecord', typeId: 't', id: { value: 'x' } }]) {
      await runAction(bad, payload, env);
    }
    await runAction({ do: 'openModal', pageId: 'p2', params: { a: { value: 1 } } }, payload, env);
    expect(env.openModal).toHaveBeenCalledWith('p2', { a: 1 });
    await runAction({ do: 'openModal', pageId: '' }, payload, env);
    expect(env.openModal).toHaveBeenCalledTimes(1);
    expect(env.openPage).not.toHaveBeenCalled();
    expect(env.changes.removeRecord).not.toHaveBeenCalled();
  });
});
