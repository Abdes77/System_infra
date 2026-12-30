// The three inputs of the editor's forms, drawn by themselves inside a check and a workflow.

import type { ConfigDoc } from '@erp/config';
import { dirOf } from '@erp/i18n';
import type { WorkflowBody, WorkflowIssue } from '@erp/workflow';
import { act, type ReactNode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type BuilderContextValue, BuilderProvider } from '../../src/context.tsx';
import { FormLookupsProvider } from '../../src/forms/index.ts';
import { AuthorTextInput } from '../../src/workflow-editor/inputs/AuthorTextInput.tsx';
import {
  FormulaBodyProvider,
  FormulaInput,
} from '../../src/workflow-editor/inputs/FormulaInput.tsx';
import { OfferedNames } from '../../src/workflow-editor/inputs/offered.tsx';
import { TemplateInput } from '../../src/workflow-editor/inputs/TemplateInput.tsx';
import { workflowIssuePlaces } from '../../src/workflow-editor/issues.ts';
import {
  type WorkflowCheck,
  WorkflowCheckProvider,
} from '../../src/workflow-editor/use-workflow-check.ts';
import { WorkflowEditorProvider } from '../../src/workflow-editor/WorkflowEditor.tsx';
import { button, click, type Mounted, mount, setValue } from '../forms/helpers.tsx';
// The formula editor is loaded late; loaded here, a test does not wait for its transform.
import '@erp/ui/formula-editor';
import { DEAL, flow, layerOf, STEP, STEP_2 } from './fixtures.ts';
import { options, typeFormula } from './formula.ts';
import { press, settle } from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const objects = (layerOf([]).doc as ConfigDoc).objects;
const body: WorkflowBody = flow(
  'w',
  { kind: 'record', typeId: DEAL, on: ['updated'] },
  { start: STEP, steps: [{ id: STEP, type: 'wait', hours: 1 }] },
);

const checkOf = (
  issues: WorkflowIssue[],
  state: WorkflowCheck['state'] = 'done',
): WorkflowCheck => ({
  state,
  places: workflowIssuePlaces(issues),
  at: (path) => issues.filter((i) => i.path === path),
  features: [],
  retry: () => {},
});

async function show(check: WorkflowCheck, node: ReactNode) {
  view ??= mount();
  const builder = { store: { objects }, api: {}, features: [] } as unknown as BuilderContextValue;
  await view.render(
    <BuilderProvider value={builder}>
      <WorkflowEditorProvider value={{ id: 'w', body, locked: false, save: async () => true }}>
        <WorkflowCheckProvider value={check}>
          <FormLookupsProvider lookups={{ recordTypes: [], pages: [], languages: ['en', 'ar-XB'] }}>
            <OfferedNames body={body} stepId={STEP}>
              {node}
            </OfferedNames>
          </FormLookupsProvider>
        </WorkflowCheckProvider>
      </WorkflowEditorProvider>
    </BuilderProvider>,
  );
  if (view.host.querySelector('[data-slot="formula-input"]')) {
    await act(() =>
      vi.waitFor(() =>
        expect(view?.host.querySelector('[data-slot="formula-input"] textarea')).toBeTruthy(),
      ),
    );
  }
  return view.host;
}

/** The words of everything that describes a control. */
const describedBy = (el: Element) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((i) => document.getElementById(i)?.textContent ?? '')
    .join(' ');

const textOf = (host: ParentNode, lang: string) =>
  host.querySelector<HTMLInputElement>(
    `[data-lang="${lang}"] input, [data-lang="${lang}"] textarea`,
  ) as HTMLInputElement;

function Held({
  start,
  draw,
  seen,
}: {
  start: Record<string, string>;
  draw(value: Record<string, string>, onChange: (v: Record<string, string>) => void): ReactNode;
  seen?: (v: Record<string, string>) => void;
}) {
  const [value, setState] = useState(start);
  return draw(value, (v) => {
    seen?.(v);
    setState(v);
  });
}

const UNKNOWN = '"nope" is not a field, relation or variable you can use here.';

/** Every line under the input that says a problem, the editor's and ours, without the place. */
const messages = (host: ParentNode) =>
  [
    ...host.querySelectorAll(
      '[data-slot="formula-input"] [aria-live] .text-destructive > p:first-child',
    ),
    ...host.querySelectorAll('[data-slot="formula-input"] > [data-slot="field-errors"] li'),
  ].map((p) => p.textContent);

describe('FormulaInput', () => {
  const path = `steps.${STEP}.until`;
  const input = (
    <FormulaInput label="Until" hint="A date" value="nope + 1" path={path} onChange={() => {}} />
  );

  it('ties a problem to its input, with its words, until the check takes it back', async () => {
    const host = await show(checkOf([{ path, code: 'unknown_name', from: 0, to: 4 }]), input);
    const area = host.querySelector('textarea') as HTMLTextAreaElement;
    expect(area.getAttribute('aria-invalid')).toBe('true');
    expect(messages(host)).toEqual([UNKNOWN]);
    expect(describedBy(area)).toContain(UNKNOWN);
    expect(describedBy(area)).toContain('A date');
    expect(area.getAttribute('dir')).toBe('ltr');
    expect(area.maxLength).toBe(4000);
    await show(checkOf([]), input);
    expect(area.getAttribute('aria-invalid')).toBe('false');
    expect(describedBy(area)).toBe('A date ');
  });

  it('keeps what was typed while a check runs and when it failed', async () => {
    function Typed() {
      const [value, setState] = useState('');
      return <FormulaInput label="Until" value={value} path={path} onChange={setState} />;
    }
    const host = await show(checkOf([]), <Typed />);
    await setValue(host.querySelector('textarea'), 'title & "x"');
    for (const state of ['checking', 'failed'] as const) {
      await show(checkOf([], state), <Typed />);
      expect(host.querySelector('textarea')?.value).toBe('title & "x"');
    }
  });
});

describe('the problems of a formula', () => {
  const path = `steps.${STEP}.until`;
  const general = 'Something in this workflow is not right.';
  const draw = (
    <FormulaInput label="Until" required value="nope + 1" path={path} onChange={() => {}} />
  );
  const times = (text: string) => (document.body.textContent ?? '').split(text).length - 1;
  const area = (host: ParentNode) => host.querySelector('textarea') as HTMLTextAreaElement;

  it('says one the editor has words for once', async () => {
    const host = await show(checkOf([{ path, code: 'unknown_name', from: 0, to: 4 }]), draw);
    expect(times(UNKNOWN)).toBe(1);
    expect(messages(host)).toEqual([UNKNOWN]);
    expect(area(host).required).toBe(true);
  });

  it.each<[string, WorkflowIssue, string]>([
    ['a code it does not know', { path, code: 'brand_new', from: 0, to: 4 }, general],
    [
      'one without a place',
      { path, code: 'missing_ref' },
      'Something it names no longer exists, or you may not see it.',
    ],
  ])('says %s in our words, tied to the input', async (_name, issue, words) => {
    const host = await show(checkOf([issue]), draw);
    expect(times(words)).toBe(1);
    expect(times('The formula is not accepted here.')).toBe(0);
    expect(messages(host)).toEqual([words]);
    expect(describedBy(area(host))).toContain(words);
    expect(area(host).getAttribute('aria-invalid')).toBe('true');
    expect(area(host).required).toBe(true);
    await show(checkOf([]), draw);
    expect(describedBy(area(host))).not.toContain(words);
    expect(area(host).getAttribute('aria-invalid')).toBe('false');
  });

  it('says every problem, each once', async () => {
    const host = await show(
      checkOf([
        { path, code: 'unknown_name', from: 0, to: 4 },
        { path, code: 'type_mismatch', from: 7, to: 8 },
        { path, code: 'missing_ref' },
      ]),
      draw,
    );
    expect(messages(host)).toEqual([
      UNKNOWN,
      'This part has a type the formula cannot use here, for example text where a number is needed.',
      'Something it names no longer exists, or you may not see it.',
    ]);
    expect(describedBy(area(host))).toContain(
      'Something it names no longer exists, or you may not see it.',
    );
    expect(describedBy(area(host))).toContain(UNKNOWN);
  });

  it('stays marked wrong and tied while the editor draws its own marks anew', async () => {
    const ours = { path, code: 'missing_ref' };
    const words = 'Something it names no longer exists, or you may not see it.';
    const host = await show(checkOf([{ path, code: 'unknown_name', from: 0, to: 4 }, ours]), draw);
    // The editor's own problem goes: it writes `aria-invalid="false"`, and ours is still there.
    await show(checkOf([ours]), draw);
    await settle();
    expect(messages(host)).toEqual([words]);
    expect(area(host).getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(area(host))).toContain(words);
    expect(area(host).required).toBe(true);
  });
});

describe('the names of a place', () => {
  const made: WorkflowBody = flow(
    'w',
    { kind: 'record', typeId: DEAL, on: ['created'] },
    {
      start: STEP,
      steps: [
        { id: STEP, type: 'createRecord', typeId: DEAL, values: {}, saveAs: 'made', next: STEP_2 },
        { id: STEP_2, type: 'wait', hours: 1 },
      ],
    },
  );

  it.each<[string, boolean]>([
    [STEP_2, true],
    [STEP, false],
    ['trigger', false],
  ])('at %s offers the record a step before made: %s', async (stepId, offered) => {
    function Typed() {
      const [value, setState] = useState('');
      return (
        <FormulaBodyProvider value={made}>
          <FormulaInput label="Until" value={value} path="p" stepId={stepId} onChange={setState} />
        </FormulaBodyProvider>
      );
    }
    await show(checkOf([]), <Typed />);
    await typeFormula(document.querySelector('textarea'), 'mad');
    // A variable is shown by its name alone, then its kind.
    const found = options().filter((o) => o.textContent === 'madeVariable');
    expect(found.length).toBe(offered ? 1 : 0);
  });
});

describe('a problem while a newer text is checked', () => {
  const name = '"nope" is not a field, relation or variable you can use here.';

  it('keeps the words it was about in a formula, whatever is typed since', async () => {
    const path = `steps.${STEP}.until`;
    const check = checkOf([{ path, code: 'unknown_name', from: 0, to: 4 }], 'checking');
    const draw = (value: string) => (
      <FormulaInput label="Until" value={value} path={path} onChange={() => {}} />
    );
    const host = await show(check, draw('nope'));
    for (const typed of ['nope', 'titl', '']) {
      await show(check, draw(typed));
      expect(messages(host)).toEqual([name]);
      expect(describedBy(host.querySelector('textarea') as Element)).toContain(name);
    }
  });

  it('marks its place only while the words it is about stand there', async () => {
    const check = checkOf([{ path: 'p', code: 'unknown_name', from: 0, to: 4 }]);
    const draw = (value: string) => (
      <FormulaInput label="Until" value={value} path="p" onChange={() => {}} />
    );
    const host = await show(check, draw('nope'));
    const marked = () => host.querySelector('mark')?.textContent;
    expect(marked()).toBe('nope');
    await show(check, draw('nope + 1'));
    expect(marked()).toBe('nope');
    await show(check, draw('1 + nope'));
    expect(marked()).toBeUndefined();
    expect(messages(host)).toEqual([name]);
  });

  it('keeps them in a text, and marks no other placeholder', async () => {
    const path = `steps.${STEP}.subject`;
    const check = checkOf([{ path: `${path}.en`, code: 'unknown_name', from: 3, to: 7 }]);
    const draw = (en: string) => (
      <TemplateInput label="S" value={{ en }} onChange={() => {}} path={path} stepId={STEP} />
    );
    const host = await show(check, draw('{{ nope }}'));
    expect(host.querySelectorAll('li[data-wrong]')).toHaveLength(1);
    await show(check, draw('{{ title }} {{ nope }}'));
    expect(describedBy(textOf(host, 'en'))).toBe(name);
    expect(host.querySelectorAll('li[data-wrong]')).toHaveLength(0);
  });
});

describe('TemplateInput', () => {
  const path = `steps.${STEP}.subject`;
  const draw = (value: Record<string, string>, onChange: (v: Record<string, string>) => void) => (
    <TemplateInput label="Subject" value={value} onChange={onChange} path={path} stepId={STEP} />
  );

  it('says the problem at the language it is in and marks the placeholder', async () => {
    const issue = { path: `${path}.ar-XB`, code: 'unknown_name', from: 3, to: 7 };
    const host = await show(
      checkOf([issue]),
      draw({ en: 'Hi {{ title }}', 'ar-XB': '{{ nope }}' }, () => {}),
    );
    const en = textOf(host, 'en');
    const ar = textOf(host, 'ar-XB');
    expect(en.getAttribute('aria-invalid')).toBeNull();
    expect(en.getAttribute('aria-describedby')).toBeNull();
    expect(ar.getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(ar)).toContain('nope');
    expect(ar.getAttribute('dir')).toBe(dirOf('ar-XB'));
    for (const code of host.querySelectorAll('code')) expect(code.getAttribute('dir')).toBe('ltr');
    expect(host.querySelector('[data-lang="en"] li')?.textContent).toBe('title');
    expect(host.querySelector('[data-lang="ar-XB"] li[data-wrong]')?.textContent).toContain('nope');
    expect(host.querySelector('[data-lang="en"] li[data-wrong]')).toBeNull();
  });

  it('keeps every language while a check runs and when it failed, then drops the problem', async () => {
    const issue = { path: `${path}.en`, code: 'unknown_name', from: 3, to: 7 };
    const held = <Held start={{ en: '', 'ar-XB': 'b' }} draw={draw} />;
    const host = await show(checkOf([issue]), held);
    await setValue(textOf(host, 'en'), '{{ nope }}');
    expect(textOf(host, 'en').getAttribute('aria-invalid')).toBe('true');
    for (const state of ['checking', 'failed', 'done'] as const) {
      await show(checkOf([], state), held);
      expect(textOf(host, 'en').value).toBe('{{ nope }}');
      expect(textOf(host, 'ar-XB').value).toBe('b');
    }
    expect(textOf(host, 'en').getAttribute('aria-invalid')).toBeNull();
    expect(textOf(host, 'en').getAttribute('aria-describedby')).toBeNull();
  });

  it('ties a problem of the whole text to every language', async () => {
    const host = await show(
      checkOf([{ path, code: 'invalid_shape' }]),
      draw({ en: 'a', 'ar-XB': 'b' }, () => {}),
    );
    for (const lang of ['en', 'ar-XB']) {
      expect(textOf(host, lang).getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(textOf(host, lang))).not.toBe('');
    }
  });

  it('inserts a value at the cursor and keeps the rest, with the keyboard', async () => {
    let value: Record<string, string> = {};
    const host = await show(
      checkOf([]),
      <Held start={{ en: 'Hello , bye' }} draw={draw} seen={(v) => (value = v)} />,
    );
    const field = textOf(host, 'en');
    await act(async () => {
      field.focus();
      field.setSelectionRange(6, 6);
    });
    await press(host.querySelector<HTMLElement>('[data-slot="insert-value"]'), 'Enter');
    const item = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (i) => i.querySelector('code')?.textContent === 'title',
    );
    await press(item, 'Enter');
    await settle();
    expect(value).toEqual({ en: 'Hello {{ title }}, bye' });
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(17);
  });

  it('says that there are more than 20 placeholders, and that one is not closed', async () => {
    const many = '{{ title }}'.repeat(21);
    const host = await show(
      checkOf([{ path: `${path}.en`, code: 'invalid_template', from: 223, to: 228 }]),
      draw({ en: many }, () => {}),
    );
    expect(describedBy(textOf(host, 'en'))).toBe(
      'A text may hold at most 20 values in double braces.',
    );
    expect(textOf(host, 'en').value).toBe(many);
    await show(
      checkOf([]),
      draw({ en: 'Hi {{ title' }, () => {}),
    );
    expect(describedBy(textOf(host, 'en'))).toContain('not closed or is empty');
  });

  it('adds and removes a language, and draws a text area when asked', async () => {
    let value: Record<string, string> = {};
    const host = await show(
      checkOf([]),
      <Held
        start={{ en: 'a' }}
        seen={(v) => (value = v)}
        draw={(v, onChange) => (
          <TemplateInput
            multiline
            label="Body"
            value={v}
            onChange={onChange}
            path={path}
            stepId={STEP}
          />
        )}
      />,
    );
    expect(host.querySelector('textarea')).toBeTruthy();
    await setValue(host.querySelector('select'), 'ar-XB');
    expect(value).toEqual({ en: 'a', 'ar-XB': '' });
    await click(button(host, 'Remove the text in ar-XB') ?? button(host, 'Remove ar-XB'));
    expect(value).toEqual({ en: 'a' });
  });
});

describe('AuthorTextInput', () => {
  const path = `steps.${STEP}.title`;
  const draw = (value: Record<string, string>, onChange: (v: Record<string, string>) => void) => (
    <AuthorTextInput label="Title" value={value} onChange={onChange} path={path} />
  );

  it('inserts the three words at the end, or where the cursor was', async () => {
    let value: Record<string, string> = {};
    const host = await show(
      checkOf([]),
      <Held start={{ en: 'ab' }} draw={draw} seen={(v) => (value = v)} />,
    );
    const words = () => [...host.querySelectorAll<HTMLElement>('[data-slot="insert-word"]')];
    expect(words().map((b) => b.textContent)).toEqual(['{record}', '{actor}', '{count}']);
    await click(words()[0]);
    expect(value).toEqual({ en: 'ab{record}' });
    const field = textOf(host, 'en');
    await act(async () => field.setSelectionRange(1, 1));
    await click(words()[1]);
    expect(value).toEqual({ en: 'a{actor}b{record}' });
    expect(field.selectionStart).toBe(8);
  });

  it('refuses a formula with its words and keeps the text', async () => {
    const host = await show(
      checkOf([]),
      draw({ en: 'Hi {{ x }}' }, () => {}),
    );
    const field = textOf(host, 'en');
    expect(field.value).toBe('Hi {{ x }}');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(field)).toBe('This text may use only {record}, {actor} and {count}.');
  });

  it('says which words it takes for a word in braces that is none of them', async () => {
    const issue = { path: `${path}.en`, code: 'invalid_template', from: 3, to: 9 };
    const host = await show(
      checkOf([issue]),
      draw({ en: 'Hi {name}' }, () => {}),
    );
    expect(describedBy(textOf(host, 'en'))).toBe(
      'This text may use only {record}, {actor} and {count}.',
    );
  });
});
