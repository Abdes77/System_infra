// The check while a workflow is edited, with the server's `workflows.check` (fake timers) and, for
// staff, in the browser; and the words of every problem.
import type { WorkflowBody, WorkflowIssue } from '@erp/workflow';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type BuilderContextValue, BuilderProvider } from '../../src/context.tsx';
import { coveredText, issueText } from '../../src/workflow-editor/issue-text.ts';
import {
  useWorkflowCheck,
  type WorkflowCheck,
} from '../../src/workflow-editor/use-workflow-check.ts';
import { catalog, i18n } from '../forms/helpers.tsx';
import { ALL_FEATURES, CHECKED_BODIES, flow, memorySource, ON_DEAL, STEP } from './helpers.tsx';

let root: Root | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.useRealTimers();
});

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

type Server = (input: { id: string; body: unknown }) => Promise<{
  issues: WorkflowIssue[];
  features: string[];
}>;

/** The hook in a builder with this `workflows.check`, or none (staff). */
async function probe(server: Server | undefined, features: string[] = ALL_FEATURES) {
  const state = await memorySource().load();
  const value = {
    api: server ? { workflows: { check: server } } : {},
    store: { state },
    features,
  } as unknown as BuilderContextValue;
  let held: WorkflowCheck | undefined;
  const Probe = ({ body }: { body: unknown }) => {
    held = useWorkflowCheck(ON_DEAL, body);
    return null;
  };
  const mounted = createRoot(document.createElement('div'));
  root = mounted;
  const show = (body: unknown) =>
    act(async () => {
      mounted.render(createElement(BuilderProvider, { value }, createElement(Probe, { body })));
    });
  return { show, check: () => held as WorkflowCheck };
}

const body = (name: string): WorkflowBody => flow(name, { kind: 'button' });
const issue = (path: string, code = 'missing_ref') => ({ path, code });
const answer = (path: string) => ({ issues: [issue(path)], features: [] });

describe('useWorkflowCheck with the server', () => {
  it('asks once, 400 ms after the last change', async () => {
    const server = vi.fn<Server>(async () => answer('runAs'));
    const p = await probe(server);
    await p.show(body('a'));
    await pass(399);
    await p.show(body('ab'));
    await pass(399);
    expect(server).not.toHaveBeenCalled();
    expect(p.check().state).toBe('checking');
    await pass(1);
    expect(server).toHaveBeenCalledTimes(1);
    expect(server).toHaveBeenCalledWith({ id: ON_DEAL, body: body('ab') });
    expect(p.check().state).toBe('done');
    expect(p.check().places.workflow).toEqual([issue('runAs')]);
  });

  it('drops a late answer', async () => {
    const waiting: ((v: ReturnType<typeof answer>) => void)[] = [];
    const server = vi.fn<Server>(() => new Promise((r) => waiting.push(r)));
    const p = await probe(server);
    await p.show(body('a'));
    await pass(400);
    await p.show(body('b'));
    await pass(400);
    await act(async () => waiting[1]?.(answer('runAs')));
    await act(async () => waiting[0]?.(answer('name.en')));
    expect(p.check().state).toBe('done');
    expect(p.check().at('', { below: true })).toEqual([issue('runAs')]);
  });

  it('asks about the same body once', async () => {
    const server = vi.fn<Server>(async () => answer('runAs'));
    const p = await probe(server);
    await p.show(body('a'));
    await pass(400);
    await p.show(body('a'));
    await pass(1000);
    await p.show(body('b'));
    await pass(400);
    await p.show(body('a'));
    await pass(1000);
    expect(server).toHaveBeenCalledTimes(2);
    expect(p.check().state).toBe('done');
  });

  it('marks nothing when it failed, and asks again on "Check again"', async () => {
    const server = vi.fn<Server>(async () => answer('runAs'));
    const p = await probe(server);
    await p.show(body('a'));
    await pass(400);
    server.mockRejectedValueOnce(new Error('no'));
    await p.show(body('b'));
    await pass(400);
    expect(p.check().state).toBe('failed');
    expect(p.check().at('', { below: true })).toEqual([]);
    expect(p.check().features).toEqual([]);
    await act(async () => p.check().retry());
    expect(p.check().state).toBe('checking');
    await pass(400);
    expect(server).toHaveBeenCalledTimes(3);
    expect(p.check().state).toBe('done');
  });

  it('answers the places, what is at and below a path, and drops a key no longer needed', async () => {
    const issues = [issue('trigger.when'), issue(`steps.${STEP}.subject.en`), issue('name.en')];
    const server = vi.fn<Server>(async () => ({
      issues,
      features: ['workflows.ai', 'workflows.schedule'],
    }));
    const p = await probe(server);
    await p.show(
      flow('s', {
        kind: 'schedule',
        every: 'hour',
        minute: 0,
        timeZone: 'Europe/Stockholm',
      }),
    );
    await pass(400);
    const check = p.check();
    expect(check.places.trigger).toEqual([issues[0]]);
    expect(check.places.steps.get(STEP)).toEqual([issues[1]]);
    expect(check.at(`steps.${STEP}`)).toEqual([]);
    expect(check.at(`steps.${STEP}`, { below: true })).toEqual([issues[1]]);
    // The body has no AI step: that answer is not about it.
    expect(check.features).toEqual(['workflows.schedule']);
  });
});

/** Waits, with real timers, until the check in the browser has answered. */
const done = (check: () => WorkflowCheck) =>
  vi.waitFor(
    async () => {
      await act(() => new Promise((r) => setTimeout(r, 20)));
      expect(check().state).toBe('done');
    },
    { timeout: 10_000 },
  );

// That the server answers the same for these bodies: packages/server/test/workflows/
// browser-check.test.ts.
describe('the check in the browser, without api.workflows', () => {
  it.each(CHECKED_BODIES)('%s: the problems of the check', async (_name, checked, expected) => {
    vi.useRealTimers();
    const p = await probe(undefined);
    await p.show(checked);
    await done(p.check);
    const found = p.check().at('', { below: true });
    expect(found.map((i) => [i.path, i.code])).toEqual(expected);
  });

  it('names the keys that are off', async () => {
    vi.useRealTimers();
    const p = await probe(undefined, ['core', 'workflows.core']);
    await p.show(flow('w', { kind: 'webhook', inputs: [] }));
    await done(p.check);
    expect(p.check().features).toEqual(['workflows.incoming']);
  });
});

/** The codes of docs/design/part-08.md for the tree (the formula's are its own list). */
const CODES = [
  'invalid_shape',
  'duplicate_step',
  'unknown_step',
  'step_reached_twice',
  'unreachable_step',
  'start_missing',
  'too_many_steps',
  'invalid_name',
  'name_taken',
  'deleted_alone',
  'invalid_schedule',
  'invalid_template',
  'author_text_formula',
  'too_large',
  'unknown_name',
  'run_as_required',
  'trigger_needs_type',
  'missing_ref',
];

describe('the words of a problem', () => {
  const texts = catalog as unknown as {
    workflowEditor: { issue: Record<string, string> };
    formula: { issue: Record<string, string> };
  };
  const t = i18n.getFixedT('en', 'workflowEditor') as Parameters<typeof issueText>[0];
  it.each(CODES)('%s has its own words', (code) => {
    expect(texts.workflowEditor.issue[code]).toBeTruthy();
    expect(issueText(t, { path: 'name', code })).toBe(texts.workflowEditor.issue[code]);
  });

  const formulaCodes = Object.keys((catalog as { formula: { issue: object } }).formula.issue);

  it.each(formulaCodes)('formula code %s has words', (code) => {
    const words = issueText(t, { path: 'trigger.when', code, from: 0, to: 3 }, 'abc');
    expect(words).not.toBe(texts.workflowEditor.issue.general);
    expect(words).toBe(texts.formula.issue[code]?.replace('{{name}}', 'abc'));
  });

  it('has a general sentence for a code it does not know', () => {
    expect(issueText(t, { path: 'name', code: 'something_new' })).toBe(
      texts.workflowEditor.issue.general,
    );
  });

  it('names the covered text of a formula', () => {
    const b = flow(
      'c',
      { kind: 'button' },
      {
        start: STEP,
        steps: [
          { id: STEP, type: 'notify', recipients: {}, text: { en: 'Hi {{ nope }}' } } as never,
        ],
      },
    );
    const at = { path: `steps.${STEP}.text.en`, code: 'unknown_name', from: 6, to: 10 };
    expect(coveredText(b, at)).toBe('nope');
    expect(coveredText(b, { path: 'trigger.when', code: 'syntax', from: 0, to: 1 })).toBe('');
  });
});
