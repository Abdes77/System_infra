// The types of the workflow format (docs/design/part-08.md 4.2a). Browser-safe: no Node API and
// no workspace package. `Step` is written by hand; each `src/steps/<type>.ts` types its zod
// schema against its member, so a schema and its member cannot drift.
import type { z } from 'zod';

export type LocalizedText = Record<string, string>; // `en` always present
export interface Formula {
  formula: string; // at most 4,000 characters
}
export type Template = LocalizedText; // text with {{ formula }} placeholders
export type AuthorText = LocalizedText; // {record}, {actor}, {count} only

export type Trigger =
  | {
      kind: 'record';
      typeId: string;
      on: ('created' | 'updated' | 'deleted')[];
      fields?: string[];
      when?: Formula;
    }
  | {
      kind: 'schedule';
      every: 'hour' | 'day' | 'week' | 'month';
      minute: number;
      hour?: number;
      weekday?: 1 | 2 | 3 | 4 | 5 | 6 | 7;
      monthDay?: number;
      timeZone: string;
    }
  | { kind: 'button'; typeId?: string; roles?: string[] }
  | { kind: 'webhook'; inputs: { name: string; type: 'text' | 'number' | 'boolean' | 'date' }[] }
  // `topic`: one of `WORKFLOW_EVENTS`; `where`: input name to the values one of which it must have.
  | { kind: 'event'; topic: string; where?: Record<string, string[]> };

export interface Recipients {
  users?: string[];
  roles?: string[];
  userFields?: Formula[];
}
interface StepBase {
  id: string;
  name?: LocalizedText;
  next?: string;
}
export type Step =
  | (StepBase & { type: 'condition'; when: Formula; then?: string; else?: string })
  | (StepBase & {
      type: 'createRecord';
      typeId: string;
      values: Record<string, Formula>;
      saveAs?: string;
    })
  | (StepBase & {
      type: 'updateRecord';
      target:
        | { kind: 'trigger' }
        | { kind: 'var'; name: string }
        | { kind: 'formula'; typeId: string; id: Formula };
      values: Record<string, Formula>;
    })
  | (StepBase & { type: 'email'; to: Formula[]; subject: Template; body: Template })
  | (StepBase & {
      type: 'notify';
      to: Recipients;
      title: AuthorText;
      body?: AuthorText;
      record?: 'trigger' | { var: string };
    })
  | (StepBase & {
      type: 'approval';
      approvers: Recipients;
      mode: 'any' | 'all';
      title: AuthorText;
      dueHours?: number;
      escalateTo?: Recipients;
      approved?: string;
      rejected?: string;
    })
  | (StepBase & { type: 'wait'; hours?: number; until?: Formula })
  | (StepBase & {
      type: 'callConnector';
      connectionId: string;
      operation: string;
      input: Record<string, Formula | Template>;
      outputs?: { name: string; pointer: string; type: 'text' | 'number' | 'boolean' | 'date' }[];
      saveAs?: string;
    })
  | (StepBase & {
      type: 'ai';
      instruction: Template; // text with {{ formula }} placeholders
      output:
        | { kind: 'text'; maxChars?: number } // integer 1..4000; absent = 2000 at run time
        | { kind: 'choice'; options: string[] } // 1..20 options, each 1..80 chars, all distinct
        | { kind: 'number' };
      saveAs: string; // required: the declared outputs variable holds `answer`
    });

export interface WorkflowBody {
  name: LocalizedText;
  description?: LocalizedText;
  enabled: boolean;
  trigger: Trigger;
  runAs: { kind: 'trigger' } | { kind: 'role'; roleId: string };
  start?: string; // the first step; absent: no step (allowed while drafting, refused at publish)
  steps: Step[]; // at most 100
}

export type WorkflowIssue = {
  path: string;
  code: string;
  from?: number;
  to?: number;
  message?: string;
};

// A type a formula must have where the format fixes it; 'field' means "the type of the field it fills".
export type ExpectType =
  | 'boolean'
  | 'text'
  | 'user'
  | 'date_or_datetime'
  | { field: string; typeId: string }
  | { record: string };

// What a formula at a place may name besides the trigger record's fields.
export type ScopeEntry =
  | { name: 'old'; kind: 'record'; typeId: string }
  | { name: 'trigger_user'; kind: 'user' }
  | { name: 'input'; kind: 'inputs'; inputs: { name: string; type: string }[] }
  | { name: string; kind: 'record'; typeId: string; from: string } // createRecord saveAs; `from` = step id
  | { name: string; kind: 'outputs'; outputs: { name: string; type: string }[]; from: string }; // callConnector and ai saveAs

export type FormulaChecker = (f: {
  path: string;
  formula: string;
  purpose: 'condition' | 'value';
  expect?: ExpectType;
  scope: ScopeEntry[];
}) => WorkflowIssue[];

/** What a step names; `path` is the member it is named in (e.g. `steps.<step id>.typeId`). */
export type WorkflowRef = {
  kind: 'record_type' | 'field' | 'role' | 'user' | 'connection';
  id: string;
  typeId?: string;
  path: string;
};

/** What a step type may consult besides the step: the trigger and the scope at the step. */
export type StepCtx = { trigger: Trigger; scope: ScopeEntry[] };

/** A step type: its shape and what it names (the extension point of 4.2a). */
export interface StepTypeDef<S extends { type: string; id: string } = Step> {
  type: string;
  schema: z.ZodType<S>;
  /** `next` plus the branch members. */
  branches(step: S): string[];
  refs(step: S, ctx?: StepCtx): WorkflowRef[];
  formulas(
    step: S,
    ctx?: StepCtx,
  ): { path: string; formula: string; purpose: 'condition' | 'value'; expect?: ExpectType }[];
  templates(step: S): { path: string; text: LocalizedText; kind: 'template' | 'author' }[];
  declares?(step: S): ScopeEntry | null;
  feature: string;
}
