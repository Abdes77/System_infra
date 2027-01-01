// The forms of the steps "condition", "create a record", "change a record" and "wait": what is
// typed is exactly what the format takes, what is loaded is shown and left as it is, and the
// problems and limits stand at their fields.

import type { ConfigDoc, LiveObject } from '@erp/config';
import {
  type Step,
  type WorkflowBody,
  type WorkflowIssue,
  workflowBodySchema,
} from '@erp/workflow';
import { act, type ComponentType, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type BuilderContextValue, BuilderProvider } from '../../src/context.tsx';
import { FormLookupsProvider } from '../../src/forms/index.ts';
import { lookupsOf } from '../../src/page-editor/lookups.ts';
import { OfferedNames } from '../../src/workflow-editor/inputs/offered.tsx';
import { workflowIssuePlaces } from '../../src/workflow-editor/issues.ts';
import Condition from '../../src/workflow-editor/steps/Condition.tsx';
import CreateRecord from '../../src/workflow-editor/steps/CreateRecord.tsx';
import type { StepFormProps } from '../../src/workflow-editor/steps/types.ts';
import UpdateRecord from '../../src/workflow-editor/steps/UpdateRecord.tsx';
import Wait from '../../src/workflow-editor/steps/Wait.tsx';
import {
  type WorkflowCheck,
  WorkflowCheckProvider,
} from '../../src/workflow-editor/use-workflow-check.ts';
import { WorkflowEditorProvider } from '../../src/workflow-editor/WorkflowEditor.tsx';
import { click, type Mounted, mount, setValue } from '../forms/helpers.tsx';
// The formula editor is loaded late; loaded here, a test does not wait for its transform.
import '@erp/ui/formula-editor';
import { options as suggestions, typeFormula } from './formula.ts';
import {
  ALL_FEATURES,
  DEAL,
  dialog,
  flow,
  focused,
  id,
  layerOf,
  memorySource,
  ON_DEAL,
  openMenu,
  openWorkflows,
  press,
  STAGE,
  settle,
  TITLE,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await settle();
  document.body.innerHTML = '';
});

const CONTACT = id(70);
const NAME = id(71);
const NUMBER = id(72);
const TOTAL = id(73);
const OWNER = id(74);
const GONE = id(79);
const S1 = id(81);
const S2 = id(82);
const S3 = id(83);
const S4 = id(84);

const field = (fieldId: string, typeId: string, name: string, more: object = {}) =>
  ({
    id: fieldId,
    kind: 'field',
    key: name.toLowerCase(),
    rev: 1,
    body: { typeId, type: 'text', name: { en: name }, order: 30, ...more },
  }) as unknown as LiveObject;

const contactType = {
  id: CONTACT,
  kind: 'record_type',
  key: 'contact',
  rev: 1,
  body: {
    name: { en: 'Contact' },
    pluralName: { en: 'Contacts' },
    storage: 'json',
    labelFieldId: NAME,
  },
} as unknown as LiveObject;

const OBJECTS: LiveObject[] = [
  ...((layerOf([]).doc as ConfigDoc).objects as LiveObject[]),
  contactType,
  field(NAME, CONTACT, 'Name', { required: true }),
  field(NUMBER, DEAL, 'Number', { autoNumber: {}, required: true }),
  field(TOTAL, DEAL, 'Total', { type: 'number', computed: { formula: '1' } }),
  field(OWNER, DEAL, 'Owner', { required: true, defaultValue: { formula: '"a"' } }),
];

const bodyOf = (step: Step, more: Step[] = [], trigger?: WorkflowBody['trigger']): WorkflowBody =>
  flow('w', trigger ?? { kind: 'record', typeId: DEAL, on: ['updated'] }, {
    start: step.id,
    steps: [step, ...more],
  });

interface Shown {
  host: HTMLElement;
  /** The step as the form last gave it. */
  now(): Step;
  changes: Step[];
}

/** One form on a copy of the first step of `body`, as the drawer draws it. */
async function show(
  Form: ComponentType<StepFormProps<never>>,
  body: WorkflowBody,
  options: {
    issues?: WorkflowIssue[];
    state?: WorkflowCheck['state'];
    objects?: LiveObject[];
    /** The step of the body the form is of. */
    stepId?: string;
  } = {},
): Promise<Shown> {
  const { issues = [], state = 'done', objects = OBJECTS } = options;
  view = mount();
  const changes: Step[] = [];
  const first = body.steps.find((s) => s.id === (options.stepId ?? body.start)) as Step;
  const check: WorkflowCheck = {
    state,
    places: workflowIssuePlaces(issues),
    at: (path) => issues.filter((i) => i.path === path),
    features: [],
    retry: () => {},
  };
  const builder = { store: { objects }, api: {}, features: [] } as unknown as BuilderContextValue;
  const Untyped = Form as unknown as ComponentType<StepFormProps>;
  function Held() {
    const [step, setStep] = useState(first);
    const next = { ...body, steps: body.steps.map((s) => (s.id === step.id ? step : s)) };
    return (
      <Untyped
        step={step}
        body={next}
        onChange={(s) => {
          changes.push(s);
          setStep(s);
        }}
      />
    );
  }
  await view.render(
    <BuilderProvider value={builder}>
      <WorkflowEditorProvider value={{ id: 'w', body, locked: false, save: async () => true }}>
        <WorkflowCheckProvider value={check}>
          <FormLookupsProvider lookups={lookupsOf(objects)}>
            <OfferedNames body={body} stepId={first.id}>
              <Held />
            </OfferedNames>
          </FormLookupsProvider>
        </WorkflowCheckProvider>
      </WorkflowEditorProvider>
    </BuilderProvider>,
  );
  await areas(view.host);
  return { host: view.host, now: () => changes[changes.length - 1] ?? first, changes };
}

/** Waits until every formula editor has its text area. */
async function areas(root: ParentNode): Promise<void> {
  await act(() =>
    vi.waitFor(() => {
      for (const input of root.querySelectorAll('[data-slot="formula-input"]')) {
        expect(input.querySelector('textarea')).toBeTruthy();
      }
    }),
  );
}

/** The control of the label with exactly these words. */
function control<T extends HTMLElement = HTMLInputElement>(root: ParentNode, label: string): T {
  const found = [...root.querySelectorAll('label')].find((l) => l.textContent?.trim() === label);
  if (!found) throw new Error(`no label "${label}"`);
  const el = found.htmlFor
    ? root.querySelector(`[id="${found.htmlFor}"]`)
    : found.querySelector('input');
  if (!el) throw new Error(`no control for "${label}"`);
  return el as T;
}
const hasControl = (root: ParentNode, label: string) =>
  [...root.querySelectorAll('label')].some((l) => l.textContent?.trim() === label);
const picker = (root: ParentNode, label: string) =>
  root.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`) as HTMLSelectElement;
const area = (root: ParentNode, label: string) => control<HTMLTextAreaElement>(root, label);
const options = (select: HTMLSelectElement) => [...select.options].map((o) => o.textContent);
const slot = (root: ParentNode, name: string) =>
  root.querySelector<HTMLElement>(`[data-slot="${name}"]`);
const add = async (host: ParentNode) => click(slot(host, 'value-add'));

/** The step is one the format takes, where it stands. */
function valid(body: WorkflowBody, step: Step) {
  const next = { ...body, steps: body.steps.map((s) => (s.id === step.id ? step : s)) };
  const parsed = workflowBodySchema.safeParse(next);
  expect(parsed.success ? [] : parsed.error.issues).toEqual([]);
}

const condition: Step = { id: S1, type: 'condition', when: { formula: '' } };
const create: Step = { id: S1, type: 'createRecord', typeId: DEAL, values: {} };
const update: Step = { id: S1, type: 'updateRecord', target: { kind: 'trigger' }, values: {} };
const wait: Step = { id: S1, type: 'wait', hours: 1 };
/** A step a form does not know a member of. */
const extra = <S extends Step>(step: S): S => ({ ...step, later: 'kept' }) as S;

describe('Condition', () => {
  it('writes the typed formula and keeps what it does not know', async () => {
    const stored = extra(condition);
    const form = await show(Condition, bodyOf(stored));
    await typeFormula(area(form.host, 'Only when'), 'title = "A"');
    expect(form.now()).toEqual({ ...stored, when: { formula: 'title = "A"' } });
    valid(bodyOf(condition), { ...condition, when: { formula: 'title = "A"' } });
  });

  it('shows a loaded formula and changes nothing by itself', async () => {
    const stored: Step = { ...condition, when: { formula: 'stage = "won"' } } as Step;
    const form = await show(Condition, bodyOf(stored));
    expect(area(form.host, 'Only when').value).toBe('stage = "won"');
    expect(form.changes).toEqual([]);
  });

  it('says a problem of the check at the field, and the limit of 4,000 characters', async () => {
    const stored: Step = { ...condition, when: { formula: 'x'.repeat(4000) } } as Step;
    const form = await show(Condition, bodyOf(stored), {
      issues: [{ path: `steps.${S1}.when`, code: 'missing_ref' }],
    });
    const input = slot(form.host, 'formula-input');
    expect(input?.textContent).toContain(
      'Something it names no longer exists, or you may not see it.',
    );
    expect(slot(form.host, 'formula-full')?.textContent).toBe(
      'A formula may have at most 4,000 characters.',
    );
    expect(area(form.host, 'Only when').maxLength).toBe(4000);
  });
});

describe('Create a record', () => {
  it('writes exactly the values and the name, and offers no field the store fills itself', async () => {
    const form = await show(CreateRecord, bodyOf(create));
    expect(slot(form.host, 'values-missing')?.textContent).toBe('A new record also needs: Title.');
    await add(form.host);
    expect(options(picker(form.host, 'Field 1'))).toEqual(['Title', 'Stage', 'Owner']);
    await typeFormula(area(form.host, 'Value for Title'), '"Call"');
    expect(slot(form.host, 'values-missing')).toBeNull();
    await add(form.host);
    expect(options(picker(form.host, 'Field 2'))).toEqual(['Stage', 'Owner']);
    await setValue(picker(form.host, 'Field 2'), OWNER);
    await typeFormula(area(form.host, 'Value for Owner'), 'trigger_user');
    await setValue(control(form.host, 'What later steps can use (optional)'), 'new_deal');
    const expected: Step = {
      ...create,
      values: { [TITLE]: { formula: '"Call"' }, [OWNER]: { formula: 'trigger_user' } },
      saveAs: 'new_deal',
    } as Step;
    expect(form.now()).toEqual(expected);
    valid(bodyOf(create), expected);
    await setValue(control(form.host, 'What later steps can use (optional)'), '');
    expect('saveAs' in form.now()).toBe(false);
  });

  it('shows a loaded step unchanged and keeps members it does not know', async () => {
    const stored = extra({
      ...create,
      values: { [TITLE]: { formula: '"x"', later: 'kept' } },
      saveAs: 'made',
    } as unknown as Step);
    const form = await show(CreateRecord, bodyOf(stored));
    expect(control<HTMLSelectElement>(form.host, 'Record type').value).toBe(DEAL);
    expect(picker(form.host, 'Field 1').value).toBe(TITLE);
    expect(area(form.host, 'Value for Title').value).toBe('"x"');
    expect(control(form.host, 'What later steps can use (optional)').value).toBe('made');
    expect(form.changes).toEqual([]);
    await typeFormula(area(form.host, 'Value for Title'), '"y"');
    expect(form.now()).toEqual({
      ...stored,
      values: { [TITLE]: { formula: '"y"', later: 'kept' } },
    });
  });

  it('shows a field that is gone as unknown, keeps its value and removes it when asked', async () => {
    const stored: Step = {
      ...create,
      values: { [GONE]: { formula: '1' }, [TOTAL]: { formula: '2' } },
    } as Step;
    const form = await show(CreateRecord, bodyOf(stored), {
      issues: [{ path: `steps.${S1}.values.${GONE}`, code: 'missing_ref' }],
    });
    expect(options(picker(form.host, 'Field 1'))[0]).toContain('(not found)');
    expect(area(form.host, 'Value for an unknown field').value).toBe('1');
    expect(form.host.querySelector('[data-slot="value-row"]')?.textContent).toContain(
      'Something it names no longer exists, or you may not see it.',
    );
    expect(slot(form.host, 'value-unused')?.textContent).toBe(
      'Total gets its value by itself, so what is written here is not used.',
    );
    expect(form.changes).toEqual([]);
    await press(slot(form.host, 'value-remove'), 'Enter');
    expect(form.now()).toEqual({ ...stored, values: { [TOTAL]: { formula: '2' } } });
    // The focus stays among the rows.
    expect(focused().closest('[data-slot="value-row"]')).toBeTruthy();
    await press(slot(form.host, 'value-remove'), 'Enter');
    expect(focused().dataset.slot).toBe('value-add');
  });

  it('asks before the values of another type are dropped', async () => {
    const stored: Step = { ...create, values: { [TITLE]: { formula: '"x"' } } } as Step;
    const form = await show(CreateRecord, bodyOf(stored));
    control(form.host, 'Record type').focus();
    await setValue(control(form.host, 'Record type'), CONTACT);
    expect(dialog()?.textContent).toContain('The value of 1 field');
    await click([...(dialog()?.querySelectorAll('button') ?? [])][0]);
    await settle();
    expect(form.changes).toEqual([]);
    // The question gives the focus back to the choice that asked.
    expect(focused()).toBe(control(form.host, 'Record type'));
    await setValue(control(form.host, 'Record type'), CONTACT);
    await click(slot(document.body, 'type-change-confirm'));
    expect(form.now()).toEqual({ ...stored, typeId: CONTACT, values: {} });
    valid(bodyOf(stored), form.now());
  });

  it('says the limit of 200 values and adds no more', async () => {
    const many = Array.from({ length: 201 }, (_, i) => field(id(1000 + i), DEAL, `F${i}`));
    const values = Object.fromEntries(
      many.slice(0, 200).map((f) => [f.id, { formula: '1' }] as const),
    );
    const form = await show(CreateRecord, bodyOf({ ...create, values } as Step), {
      objects: [...OBJECTS, ...many],
      issues: [{ path: `steps.${S1}.values`, code: 'too_large' }],
    });
    expect(slot(form.host, 'values-full')?.textContent).toBe('A step can set at most 200 fields.');
    expect(slot(form.host, 'values-editor')?.textContent).toContain(
      'Something is longer or larger than allowed.',
    );
    expect(slot(form.host, 'value-add')?.getAttribute('aria-disabled')).toBe('true');
    await add(form.host);
    expect(form.changes).toEqual([]);
  }, 30_000);

  it.each([
    ['Old', 'A name may hold small letters'],
    ['old', 'A name may hold small letters'],
    ['trigger_user', 'A name may hold small letters'],
    ['a'.repeat(41), 'A name may hold small letters'],
  ])('refuses the name %s at its field', async (written, words) => {
    const form = await show(CreateRecord, bodyOf(create));
    const input = control(form.host, 'What later steps can use (optional)');
    await setValue(input, written);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(slot(form.host, 'save-as')?.textContent).toContain(words);
  });

  it('says a problem of the check at the name and at the record type', async () => {
    const form = await show(CreateRecord, bodyOf(create), {
      issues: [
        { path: `steps.${S1}.saveAs`, code: 'name_taken' },
        { path: `steps.${S1}.typeId`, code: 'missing_ref' },
      ],
    });
    expect(slot(form.host, 'save-as')?.textContent).toContain('This name is already in use.');
    expect(form.host.textContent).toContain(
      'Something it names no longer exists, or you may not see it.',
    );
  });

  it('says which later steps use a name that is renamed', async () => {
    const stored: Step = { ...create, saveAs: 'made', next: S2 } as Step;
    const form = await show(
      CreateRecord,
      bodyOf(stored, [
        {
          id: S2,
          type: 'updateRecord',
          target: { kind: 'var', name: 'made' },
          values: {},
          next: S4,
        },
        // Only a written text, no use of the name.
        {
          id: S4,
          type: 'updateRecord',
          target: { kind: 'trigger' },
          values: { [TITLE]: { formula: '"made"' } },
          next: S3,
        },
        { id: S3, type: 'condition', when: { formula: 'made.title = "made"' } },
      ]),
    );
    expect(slot(form.host, 'save-as-used')).toBeNull();
    await setValue(control(form.host, 'What later steps can use (optional)'), 'other');
    expect(slot(form.host, 'save-as-used')?.textContent).toBe(
      'Later steps use “made”: Change a record and Condition. Change them too.',
    );
  });
});

describe('Create a record after another one', () => {
  /** S1 saves `made`; the form is of S2. */
  const made: Step = { ...create, saveAs: 'made', next: S2 } as Step;

  it('offers the names of earlier steps also while something in the step is refused', async () => {
    const form = await show(CreateRecord, bodyOf(made, [{ ...create, id: S2 } as Step]), {
      stepId: S2,
    });
    await add(form.host);
    const names = async () => {
      await typeFormula(area(form.host, 'Value for Title'), 'mad');
      return suggestions().map((o) => o.textContent);
    };
    const before = await names();
    expect(before.join()).toContain('made');
    // Not a name of the format: the whole body fails its schema until it is corrected.
    await setValue(control(form.host, 'What later steps can use (optional)'), 'Old');
    await typeFormula(area(form.host, 'Value for Title'), '');
    expect(await names()).toEqual(before);
  });

  it('says at the field that a name is taken, whichever step the format blames', async () => {
    const later: Step = { ...create, id: S2, saveAs: 'taken' } as Step;
    const form = await show(CreateRecord, bodyOf(made, [later]));
    const input = control(form.host, 'What later steps can use (optional)');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    await setValue(input, 'taken');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(slot(form.host, 'save-as')?.textContent).toContain('This name is already in use.');
    await setValue(input, 'free');
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });
});

describe('Change a record', () => {
  it('writes the values of the record that started it, and offers the targets there are', async () => {
    const form = await show(UpdateRecord, bodyOf(update));
    const which = control<HTMLSelectElement>(form.host, 'Which record');
    expect(options(which)).toEqual(['The record that started it', 'Another record']);
    await add(form.host);
    await typeFormula(area(form.host, 'Value for Title'), '"z"');
    const expected: Step = { ...update, values: { [TITLE]: { formula: '"z"' } } } as Step;
    expect(form.now()).toEqual(expected);
    valid(bodyOf(update), expected);
    expect(slot(form.host, 'values-missing')).toBeNull();
  });

  it('offers no record that started it when the trigger has none', async () => {
    const step: Step = {
      ...update,
      target: { kind: 'formula', typeId: DEAL, id: { formula: '' } },
    } as Step;
    const body = bodyOf(step, [], {
      kind: 'schedule',
      every: 'hour',
      minute: 0,
      timeZone: 'UTC',
    });
    const form = await show(UpdateRecord, body);
    expect(options(control<HTMLSelectElement>(form.host, 'Which record'))).toEqual([
      'Another record',
    ]);
  });

  it('takes a record an earlier step made', async () => {
    const made: Step = { ...create, saveAs: 'made', next: S2 } as Step;
    const later: Step = { ...update, id: S2 } as Step;
    const body = bodyOf(made, [later]);
    const form = await show(UpdateRecord, body, { stepId: S2 });
    await setValue(control(form.host, 'Which record'), 'var');
    expect(options(control<HTMLSelectElement>(form.host, 'Which of them'))).toEqual([
      'made (Create a record)',
    ]);
    const expected: Step = { ...later, target: { kind: 'var', name: 'made' } } as Step;
    expect(form.now()).toEqual(expected);
    valid(body, expected);
  });

  it('knows the record an earlier step made also while something in the step is refused', async () => {
    const made: Step = { ...create, saveAs: 'made', next: S2 } as Step;
    const later = {
      ...update,
      id: S2,
      target: { kind: 'var', name: 'made' },
      values: { [TITLE]: { formula: '"x"' } },
    } as Step;
    const form = await show(UpdateRecord, bodyOf(made, [later]), { stepId: S2 });
    await typeFormula(area(form.host, 'Value for Title'), 'x'.repeat(4001));
    expect(options(control<HTMLSelectElement>(form.host, 'Which record'))).toContain(
      'A record made by an earlier step',
    );
    expect(options(control<HTMLSelectElement>(form.host, 'Which of them'))).toEqual([
      'made (Create a record)',
    ]);
    expect(picker(form.host, 'Field 1').value).toBe(TITLE);
  });

  it('takes first the earlier record whose type the values were written for', async () => {
    const other = { ...create, typeId: CONTACT, saveAs: 'person', next: S2 } as Step;
    const made = { ...create, id: S2, saveAs: 'made', next: S3 } as Step;
    const later = { ...update, id: S3, values: { [TITLE]: { formula: '"x"' } } } as Step;
    const form = await show(UpdateRecord, bodyOf(other, [made, later]), { stepId: S3 });
    await setValue(control(form.host, 'Which record'), 'var');
    expect(dialog()).toBeNull();
    expect(form.now()).toEqual({ ...later, target: { kind: 'var', name: 'made' } });
  });

  it('takes another record by type and formula, and asks before values are dropped', async () => {
    const stored: Step = { ...update, values: { [TITLE]: { formula: '"x"' } } } as Step;
    const form = await show(UpdateRecord, bodyOf(stored));
    await setValue(control(form.host, 'Which record'), 'formula');
    await areas(form.host);
    // The same type: nothing to ask.
    expect(dialog()).toBeNull();
    expect(control<HTMLSelectElement>(form.host, 'Record type').value).toBe(DEAL);
    await typeFormula(area(form.host, 'Which record of this type'), 'title');
    expect(form.now()).toEqual({
      ...stored,
      target: { kind: 'formula', typeId: DEAL, id: { formula: 'title' } },
    });
    valid(bodyOf(stored), form.now());
    await setValue(control(form.host, 'Record type'), CONTACT);
    expect(dialog()?.textContent).toContain('The value of 1 field');
    await click(slot(document.body, 'type-change-confirm'));
    expect(form.now()).toEqual({
      ...stored,
      target: { kind: 'formula', typeId: CONTACT, id: { formula: 'title' } },
      values: {},
    });
    // Going away and back keeps the formula.
    await setValue(control(form.host, 'Which record'), 'trigger');
    await setValue(control(form.host, 'Which record'), 'formula');
    await areas(form.host);
    expect(area(form.host, 'Which record of this type').value).toBe('title');
  });

  it('shows a loaded step unchanged and says the problems at the target', async () => {
    const stored = extra({
      ...update,
      target: { kind: 'formula', typeId: CONTACT, id: { formula: 'x' } },
      values: { [NAME]: { formula: '"n"' } },
    } as Step);
    const form = await show(UpdateRecord, bodyOf(stored), {
      issues: [{ path: `steps.${S1}.target.id`, code: 'missing_ref' }],
    });
    expect(control<HTMLSelectElement>(form.host, 'Which record').value).toBe('formula');
    expect(area(form.host, 'Which record of this type').value).toBe('x');
    expect(area(form.host, 'Value for Name').value).toBe('"n"');
    expect(slot(form.host, 'formula-input')?.textContent).toContain(
      'Something it names no longer exists, or you may not see it.',
    );
    expect(form.changes).toEqual([]);
    await typeFormula(area(form.host, 'Value for Name'), '"m"');
    expect(form.now()).toEqual({ ...stored, values: { [NAME]: { formula: '"m"' } } });
  });
});

describe('Wait', () => {
  it.each([
    ['1', 'hours', 1],
    ['8760', 'hours', 8760],
    ['2', 'days', 48],
    ['365', 'days', 8760],
  ])('writes %s %s as %i hours', async (amount, unit, hours) => {
    const form = await show(Wait, bodyOf(wait));
    await setValue(control(form.host, 'Unit'), unit);
    await setValue(control(form.host, 'Number'), amount);
    expect(form.now()).toEqual({ ...wait, hours });
    valid(bodyOf(wait), form.now());
  });

  it.each(['0', '8761', '1.5', 'abc', ''])('says the limit for "%s" and keeps it', async (text) => {
    const form = await show(Wait, bodyOf(wait));
    await setValue(control(form.host, 'Number'), text);
    expect(control(form.host, 'Number').value).toBe(text);
    expect(form.host.textContent).toContain(
      'Enter a whole number that makes 1 to 8,760 hours (365 days).',
    );
    expect(workflowBodySchema.safeParse(bodyOf(form.now())).success).toBe(false);
  });

  it('writes no hours for a number of days that is none in hours', async () => {
    const form = await show(Wait, bodyOf({ ...wait, hours: 48 } as Step));
    // Finite as days, infinite as hours: no JSON, and the check of the drawer would throw.
    await setValue(control(form.host, 'Number'), '9'.repeat(308));
    expect(form.now()).toEqual({ id: S1, type: 'wait' });
    expect(form.host.textContent).toContain('Enter a whole number');
  });

  it('writes a date formula instead of hours, never both', async () => {
    const form = await show(Wait, bodyOf(wait));
    await click(control(form.host, 'Until a date'));
    await areas(form.host);
    await typeFormula(area(form.host, 'Date'), 'today');
    expect(form.now()).toEqual({ id: S1, type: 'wait', until: { formula: 'today' } });
    valid(bodyOf(wait), form.now());
    await click(control(form.host, 'For a time'));
    expect(form.now()).toEqual(wait);
    await click(control(form.host, 'Until a date'));
    await areas(form.host);
    expect(area(form.host, 'Date').value).toBe('today');
  });

  it.each([
    [{ id: S1, type: 'wait', hours: 48 } as Step, '2', 'days'],
    [{ id: S1, type: 'wait', hours: 25 } as Step, '25', 'hours'],
  ])('shows loaded hours unchanged: %j', async (stored, amount, unit) => {
    const form = await show(Wait, bodyOf(extra(stored)));
    expect(control(form.host, 'Number').value).toBe(amount);
    expect(control<HTMLSelectElement>(form.host, 'Unit').value).toBe(unit);
    expect(form.changes).toEqual([]);
    await setValue(control(form.host, 'Number'), '3');
    expect(form.now()).toEqual({ ...extra(stored), hours: unit === 'days' ? 72 : 3 });
  });

  it('shows a loaded date formula and says the problem at it', async () => {
    const stored: Step = { id: S1, type: 'wait', until: { formula: 'today' } };
    const form = await show(Wait, bodyOf(stored), {
      issues: [{ path: `steps.${S1}.until`, code: 'missing_ref' }],
    });
    expect(hasControl(form.host, 'Number')).toBe(false);
    expect(area(form.host, 'Date').value).toBe('today');
    expect(slot(form.host, 'formula-input')?.textContent).toContain(
      'Something it names no longer exists, or you may not see it.',
    );
    expect(form.changes).toEqual([]);
  });
});

/** The drawer of the first step of a workflow, in the whole section. */
async function openDrawer(step: Step, check?: () => Promise<unknown>) {
  const body = bodyOf(step);
  const source = memorySource({ workflows: [{ id: ON_DEAL, key: 'w', body }] });
  const opened = await openWorkflows({
    source,
    features: ALL_FEATURES,
    check: check ?? (async () => ({ issues: [], features: [] })),
  });
  view = opened.view;
  await press((await openMenu(opened.host, 'w'))('Open'), 'Enter');
  await press(document.body.querySelector<HTMLElement>('[data-slot="step-open"]'), 'Enter');
  await act(() =>
    vi.waitFor(() =>
      expect(
        document.body.querySelector('[data-slot="editor-drawer"] :is(input[inputmode], textarea)'),
      ).toBeTruthy(),
    ),
  );
  const drawer = document.body.querySelector<HTMLElement>('[data-slot="editor-drawer"]')!;
  await areas(drawer);
  return { drawer, source, saved: () => (source.live()[0]!.body as WorkflowBody).steps };
}

const save = (drawer: ParentNode) => slot(drawer, 'drawer-save') as HTMLElement;

describe('in the drawer', () => {
  it.each([
    ['condition', { ...condition, when: { formula: 'stage = "a"' } } as Step],
    ['createRecord', { ...create, values: { [STAGE]: { formula: '"a"' } } } as Step],
    ['updateRecord', { ...update, values: { [STAGE]: { formula: '"a"' } } } as Step],
    ['wait', { id: S1, type: 'wait', hours: 48 } as Step],
  ])('saving an untouched %s step changes nothing', async (_type, step) => {
    const open = await openDrawer(step);
    await press(save(open.drawer), 'Enter');
    await settle();
    expect(open.saved()).toEqual([step]);
  });

  it('saves what was typed with the keyboard, and not what the format refuses', async () => {
    const open = await openDrawer(wait);
    await setValue(control(open.drawer, 'Number'), '9000');
    expect(save(open.drawer).getAttribute('aria-disabled')).toBe('true');
    await setValue(control(open.drawer, 'Number'), '5');
    await press(save(open.drawer), 'Enter');
    await settle();
    expect(open.saved()).toEqual([{ ...wait, hours: 5 }]);
  });

  it.each([
    ['is still running', () => new Promise<never>(() => {})],
    ['failed', () => Promise.reject(new Error('no'))],
  ])('keeps what was typed while the check %s', async (_name, check) => {
    const open = await openDrawer(condition, check);
    await typeFormula(area(open.drawer, 'Only when'), 'title = "typed"');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 450));
    });
    expect(area(open.drawer, 'Only when').value).toBe('title = "typed"');
  });

  it('keeps what was typed when the save is refused', async () => {
    const open = await openDrawer(condition);
    await typeFormula(area(open.drawer, 'Only when'), 'title = "typed"');
    open.source.refuse = Object.assign(new Error('server words'), {
      code: 'FORBIDDEN',
      data: {},
    });
    await press(save(open.drawer), 'Enter');
    await settle();
    expect(area(open.drawer, 'Only when').value).toBe('title = "typed"');
    expect(open.saved()).toEqual([condition]);
  });

  it('opens no form in a workspace that only reads', async () => {
    const source = memorySource({
      workflows: [{ id: ON_DEAL, key: 'w', body: bodyOf(condition) }],
    });
    const opened = await openWorkflows({ source, stage: 'restricted' });
    view = opened.view;
    await press((await openMenu(opened.host, 'w'))('Open'), 'Enter');
    await press(document.body.querySelector<HTMLElement>('[data-slot="step-open"]'), 'Enter');
    await settle();
    expect(document.body.querySelector('[data-slot="editor-drawer"]')).toBeNull();
  });
});

describe('the layout of the values', () => {
  it('stands field and formula under each other', async () => {
    const form = await show(CreateRecord, bodyOf(create));
    await add(form.host);
    const row = slot(form.host, 'value-row')!;
    expect(row.className.split(' ')).toContain('flex-col');
  });
});
