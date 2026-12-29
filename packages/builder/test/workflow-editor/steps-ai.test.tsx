// The form of "ask the AI": what is typed is exactly what the format takes, what is loaded is shown
// and left as it is, and options somebody wrote are dropped only after a question.
import type { Step, WorkflowBody } from '@erp/workflow';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { workflowNameSchema, workflowNamesAt } from '../../src/workflow-editor/inputs/names.ts';
import Ai from '../../src/workflow-editor/steps/Ai.tsx';
import { click, setValue } from '../forms/helpers.tsx';
import { ON_DEAL } from './fixtures.ts';
import {
  ALL_FEATURES,
  button,
  memorySource,
  openMenu,
  openWorkflows,
  press,
  settle,
} from './helpers.tsx';
import {
  bodyOf,
  control,
  invalid,
  OBJECTS,
  S1,
  S2,
  type Shown,
  show,
  slot,
  valid,
  write,
} from './messages-harness.tsx';

let form: Pick<Shown, 'view'> | undefined;
afterEach(async () => {
  form?.view.unmount();
  form = undefined;
  await settle();
  document.body.innerHTML = '';
});

const ai = (output: object, more: object = {}): Step =>
  ({
    id: S1,
    type: 'ai',
    instruction: { en: 'Sum up' },
    output,
    saveAs: 'answer',
    ...more,
  }) as Step;
const TEXT = ai({ kind: 'text' });

const open = async (step: Step) => {
  const shown = await show(Ai as never, bodyOf(step));
  form = shown;
  return shown;
};
const radio = (host: ParentNode, label: string) => control<HTMLInputElement>(host, label);
const LENGTH = 'Longest answer, in characters';
const output = (step: Step) => (step as Step & { output: unknown }).output;

describe('Ask the AI', () => {
  it('writes the instruction, the longest length and the name', async () => {
    const f = await open(TEXT);
    expect(control(f.host, LENGTH).value).toBe('2000');
    expect(slot(f.host, 'ai-head')?.textContent).toBe(
      'AIThe text goes to the AI provider of the workspace. An answer that does not fit stops the run.',
    );
    await write(f.host, 'What the AI is asked', 'Sum up {{ title }}');
    await setValue(control(f.host, LENGTH), '300');
    await setValue(control(f.host, 'What later steps can use'), 'summary');
    const expected = ai(
      { kind: 'text', maxChars: 300 },
      { instruction: { en: 'Sum up {{ title }}' }, saveAs: 'summary' },
    );
    expect(f.now()).toEqual(expected);
    valid(bodyOf(TEXT), expected);
    expect(slot(f.host, 'ai-later')?.textContent).toBe('Later steps use it as summary.answer');
    await setValue(control(f.host, LENGTH), '');
    expect(output(f.now())).toEqual({ kind: 'text' });
  });

  it.each(['0', '4001', '1.5', 'long'])('refuses the longest length %s', async (written) => {
    const f = await open(TEXT);
    await setValue(control(f.host, LENGTH), written);
    expect(control(f.host, LENGTH).getAttribute('aria-invalid')).toBe('true');
    expect(f.host.textContent).toContain('Enter a whole number from 1 to 4,000.');
    expect(invalid(bodyOf(TEXT), f.now())).toBe(true);
  });

  it.each([1, 4000])('takes a longest length of %i', async (maxChars) => {
    const f = await open(TEXT);
    await setValue(control(f.host, LENGTH), String(maxChars));
    expect(output(f.now())).toEqual({ kind: 'text', maxChars });
    valid(bodyOf(TEXT), f.now());
  });

  it('needs a name', async () => {
    const f = await open(TEXT);
    await setValue(control(f.host, 'What later steps can use'), '');
    expect(invalid(bodyOf(TEXT), f.now())).toBe(true);
    expect(f.host.textContent).toContain('Give a name: the answer has to be saved under one.');
  });

  it('writes options, refuses empty, long and equal ones, and takes 20', async () => {
    const f = await open(TEXT);
    await click(radio(f.host, 'One of some options'));
    expect(invalid(bodyOf(TEXT), f.now())).toBe(true);
    expect(slot(f.host, 'ai-options')?.textContent).toContain('Write the option.');
    await setValue(control(f.host, 'Option 1'), 'yes');
    await click(slot(f.host, 'option-add'));
    await setValue(control(f.host, 'Option 2'), 'yes');
    expect(slot(f.host, 'ai-options')?.textContent).toContain('Two options are the same.');
    expect(invalid(bodyOf(TEXT), f.now())).toBe(true);
    await setValue(control(f.host, 'Option 2'), 'x'.repeat(81));
    expect(slot(f.host, 'ai-options')?.textContent).toContain('At most 80 characters.');
    expect(invalid(bodyOf(TEXT), f.now())).toBe(true);
    await setValue(control(f.host, 'Option 2'), 'no');
    const expected = ai({ kind: 'choice', options: ['yes', 'no'] });
    expect(f.now()).toEqual(expected);
    valid(bodyOf(TEXT), expected);
    for (let n = 2; n < 20; n += 1) await click(slot(f.host, 'option-add'));
    expect(slot(f.host, 'option-add')?.getAttribute('aria-disabled')).toBe('true');
    const count = f.changes.length;
    await click(slot(f.host, 'option-add'));
    expect(f.changes).toHaveLength(count);
  });

  it('drops written options only after a question', async () => {
    const stored = ai({ kind: 'choice', options: ['a', 'b'] });
    const f = await open(stored);
    await click(radio(f.host, 'A number'));
    expect(f.changes).toEqual([]);
    await click(button('Keep it as it is'));
    expect(f.changes).toEqual([]);
    expect(radio(f.host, 'One of some options').checked).toBe(true);
    await click(radio(f.host, 'A number'));
    await click(document.body.querySelector('[data-slot="ai-change-confirm"]'));
    expect(f.now()).toEqual(ai({ kind: 'number' }));
    valid(bodyOf(stored), f.now());
    // Without written options there is nothing to ask.
    await click(radio(f.host, 'One of some options'));
    await click(radio(f.host, 'A text'));
    expect(f.now()).toEqual(TEXT);
  });

  it.each([
    ['text', TEXT],
    ['text with a length', ai({ kind: 'text', maxChars: 10 })],
    ['choice', ai({ kind: 'choice', options: ['a'] })],
    ['number', ai({ kind: 'number' })],
  ])('shows a loaded %s step and saves it untouched unchanged', async (_name, step) => {
    const source = memorySource({ workflows: [{ id: ON_DEAL, key: 'w', body: bodyOf(step) }] });
    const opened = await openWorkflows({
      source,
      features: ALL_FEATURES,
      check: async () => ({ issues: [], features: [] }),
    });
    form = opened;
    await press((await openMenu(opened.host, 'w'))('Open'), 'Enter');
    await press(document.body.querySelector<HTMLElement>('[data-slot="step-open"]'), 'Enter');
    await act(() =>
      vi.waitFor(
        () =>
          expect(
            document.body.querySelector('[data-slot="editor-drawer"] [data-slot="ai-head"]'),
          ).toBeTruthy(),
        { timeout: 10_000 },
      ),
    );
    await press(document.body.querySelector<HTMLElement>('[data-slot="drawer-save"]'), 'Enter');
    await settle();
    expect((source.live()[0]!.body as WorkflowBody).steps).toEqual([step]);
  });

  it('offers the answer to the step after', () => {
    const after: Step = { id: S2, type: 'wait', hours: 1 };
    const body = bodyOf(after, [{ ...ai({ kind: 'number' }), next: S2 } as Step]);
    const names = workflowNamesAt(body, S2, workflowNameSchema(OBJECTS), 'en');
    const answer = names.find((n) => n.name === 'answer');
    expect(answer?.children?.().map((c) => c.name)).toEqual(['answer']);
  });
});
