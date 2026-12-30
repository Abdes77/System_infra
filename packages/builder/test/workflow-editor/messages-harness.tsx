// One step form on a copy of a step, as the drawer draws it, with a tenant's `people.list`: what
// the tests of the message steps and of the recipients share.
import type { ConfigDoc, LiveObject } from '@erp/config';
import {
  type Step,
  type WorkflowBody,
  type WorkflowIssue,
  workflowBodySchema,
} from '@erp/workflow';
import { act, type ComponentType, useState } from 'react';
import { expect, vi } from 'vitest';
import { type BuilderContextValue, BuilderProvider } from '../../src/context.tsx';
import { FormLookupsProvider } from '../../src/forms/index.ts';
import { lookupsOf } from '../../src/page-editor/lookups.ts';
import { OfferedNames } from '../../src/workflow-editor/inputs/offered.tsx';
import { workflowIssuePlaces } from '../../src/workflow-editor/issues.ts';
import type { StepFormProps } from '../../src/workflow-editor/steps/types.ts';
import {
  type WorkflowCheck,
  WorkflowCheckProvider,
} from '../../src/workflow-editor/use-workflow-check.ts';
import { WorkflowEditorProvider } from '../../src/workflow-editor/WorkflowEditor.tsx';
import { type Mounted, mount, setValue } from '../forms/helpers.tsx';
import '@erp/ui/formula-editor';
import { DEAL, flow, id, layerOf } from './fixtures.ts';
import { settle } from './helpers.tsx';

export const S1 = id(81);
export const S2 = id(82);
export const OWNER = id(74);

const userField = (fieldId: string, typeId: string, name: string) =>
  ({
    id: fieldId,
    kind: 'field',
    key: name.toLowerCase(),
    rev: 1,
    body: { typeId, type: 'user', name: { en: name }, order: 30 },
  }) as unknown as LiveObject;

export const OBJECTS: LiveObject[] = [
  ...((layerOf([]).doc as ConfigDoc).objects as LiveObject[]),
  userField(OWNER, DEAL, 'Seller'),
];

export const bodyOf = (
  step: Step,
  before: Step[] = [],
  trigger: WorkflowBody['trigger'] = { kind: 'record', typeId: DEAL, on: ['updated'] },
): WorkflowBody =>
  flow('w', trigger, { start: before[0]?.id ?? step.id, steps: [...before, step] });

export const names = (count: number) =>
  new Map(Array.from({ length: count }, (_, i) => [id(500 + i), `Person ${i}`]));

/** `people.list` over `members`, in the order of ids asked. */
export function peopleApi(members: Map<string, string> = new Map()) {
  return {
    list: vi.fn(async ({ query, ids }: { query?: string; ids?: string[]; limit?: number }) => ({
      people: ids
        ? ids.flatMap((i) => (members.has(i) ? [{ id: i, name: members.get(i) as string }] : []))
        : [...members]
            .filter(([, n]) => n.toLowerCase().includes((query ?? '').toLowerCase()))
            .slice(0, 20)
            .map(([i, name]) => ({ id: i, name })),
    })),
  };
}

export interface Shown {
  view: Mounted;
  host: HTMLElement;
  now(): Step;
  changes: Step[];
}

export async function show(
  Form: ComponentType<StepFormProps<never>>,
  body: WorkflowBody,
  options: {
    issues?: WorkflowIssue[];
    people?: ReturnType<typeof peopleApi> | null;
    stepId?: string;
    /** `connections` of the tenant's client; absent as for staff. */
    connections?: unknown;
    features?: string[];
  } = {},
): Promise<Shown> {
  const { issues = [], people = peopleApi(), stepId = body.steps.at(-1)?.id } = options;
  const { connections, features = [] } = options;
  const view = mount();
  const changes: Step[] = [];
  const first = body.steps.find((s) => s.id === stepId) as Step;
  const check: WorkflowCheck = {
    state: 'done',
    places: workflowIssuePlaces(issues),
    at: (path, o = {}) =>
      issues.filter((i) => i.path === path || (o.below && i.path.startsWith(`${path}.`))),
    features: [],
    retry: () => {},
  };
  const builder = {
    store: { objects: OBJECTS },
    api: { ...(people ? { people } : {}), ...(connections ? { connections } : {}) },
    features,
  } as unknown as BuilderContextValue;
  const Untyped = Form as unknown as ComponentType<StepFormProps>;
  function Held() {
    const [step, setStep] = useState(first);
    return (
      <Untyped
        step={step}
        body={{ ...body, steps: body.steps.map((s) => (s.id === step.id ? step : s)) }}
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
          <FormLookupsProvider lookups={lookupsOf(OBJECTS)}>
            <OfferedNames body={body} stepId={first.id}>
              <Held />
            </OfferedNames>
          </FormLookupsProvider>
        </WorkflowCheckProvider>
      </WorkflowEditorProvider>
    </BuilderProvider>,
  );
  await areas(view.host);
  await settle();
  return { view, host: view.host, now: () => changes.at(-1) ?? first, changes };
}

/** Waits until every formula editor has its text area. */
export async function areas(root: ParentNode): Promise<void> {
  await act(() =>
    vi.waitFor(() => {
      for (const input of root.querySelectorAll('[data-slot="formula-input"]')) {
        expect(input.querySelector('textarea')).toBeTruthy();
      }
    }),
  );
}

export const slot = (root: ParentNode, name: string) =>
  root.querySelector<HTMLElement>(`[data-slot="${name}"]`);

/** The control of the label with exactly these words. */
export function control<T extends HTMLElement = HTMLInputElement>(
  root: ParentNode,
  label: string,
): T {
  const found = [...root.querySelectorAll('label')].find((l) => l.textContent?.trim() === label);
  if (!found) throw new Error(`no label "${label}"`);
  const el = found.htmlFor
    ? root.querySelector(`[id="${found.htmlFor}"]`)
    : found.querySelector('input');
  if (!el) throw new Error(`no control for "${label}"`);
  return el as T;
}

/** The group of a text per language (or of recipients) with this legend. */
export function group(root: ParentNode, legend: string): HTMLElement {
  const found = [...root.querySelectorAll('fieldset')].find(
    (f) => f.querySelector(':scope > legend')?.textContent === legend,
  );
  if (!found) throw new Error(`no group "${legend}"`);
  return found;
}

/** Writes the text of a language in the group with this legend. */
export async function write(root: ParentNode, legend: string, text: string, lang = 'en') {
  await setValue(group(root, legend).querySelector(`[aria-label="Text in ${lang}"]`), text);
}

/** The step is one the format takes, where it stands. */
export function valid(body: WorkflowBody, step: Step) {
  const next = { ...body, steps: body.steps.map((s) => (s.id === step.id ? step : s)) };
  const parsed = workflowBodySchema.safeParse(next);
  expect(parsed.success ? [] : parsed.error.issues).toEqual([]);
}

export const invalid = (body: WorkflowBody, step: Step) =>
  workflowBodySchema.safeParse({
    ...body,
    steps: body.steps.map((s) => (s.id === step.id ? step : s)),
  }).success === false;
