// The cases of the reach of advertising (design part 41, Q41.2001 to 2006 and 2011), worked out by
// hand from the requirements before the code: which event workflows are right, which events start
// which runs, who may read the report. Later tests run them; when one disagrees with the code, the
// code is wrong. Data and its reader only: of the product, only types are imported.
//
// The files are read with `JSON.parse`, not imported: a bundler turns an imported file into an
// object literal, where the own member `__proto__` of a case would set the prototype instead.
import { readFileSync } from 'node:fs';
import type { BillingStageName, Json } from '@erp/db';
import type { WorkflowIssue } from '@erp/workflow';
import { z } from 'zod';
import type { SkipReason } from '../../../src/workflows/runs.ts';

/** Each topic with its inputs: the name in the workflow and the member of the event's payload. */
export const EVENT_INPUTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'advertising.started': { only: 'only' },
  'advertising.stopped': { level: 'level', cause: 'cause' },
  'advertising.change.applied': { account_id: 'accountId', change_id: 'changeId', kind: 'kind' },
  'advertising.limit.near': { account_id: 'accountId' },
  'advertising.funds.received': { charge_id: 'chargeId', purpose: 'purpose' },
  'advertising.funds.failed': { charge_id: 'chargeId', code: 'code' },
  'advertising.lead.received': {
    receipt_id: 'receiptId',
    account_id: 'accountId',
    platform: 'platform',
    type_id: 'typeId',
    record_id: 'recordId',
  },
};

/** The role `runAs` names in `event-workflows.json`; the runner makes it. */
export const CASE_ROLE_ID = '00000000-0000-4000-8000-000000000002';

const head = {
  /** Unique in its file. */
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  /** What the case shows, in words. */
  about: z.string().refine((t) => t.trim() !== '', { message: 'about is empty' }),
};
const text = z.string().min(1);
const json = z.custom<Json>((v) => v !== undefined);
const stage = z.enum([
  'ok',
  'past_due',
  'restricted',
  'shut',
] satisfies readonly BillingStageName[]);

const eventWorkflowCase = z.strictObject({
  ...head,
  /** The trigger as it is saved; wrong on purpose where `issues` is not empty. */
  trigger: z.custom<Record<string, Json>>(
    (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
  ),
  runAs: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('trigger') }),
    z.strictObject({ kind: z.literal('role'), roleId: z.literal(CASE_ROLE_ID) }),
  ]),
  /** Exactly what `treeIssues` answers, sorted, for a body that is right but for the trigger. */
  issues: z.array(
    z.strictObject({
      path: text,
      code: z.enum(['invalid_shape', 'too_large']),
    }) satisfies z.ZodType<WorkflowIssue>,
  ),
  /**
   * What `stackIssues` says of the workflow when the role exists and the body has a first step.
   * There exactly when `issues` is empty: a body of a wrong shape does not get that far.
   */
  stackCodes: z.array(z.literal('run_as_required')).optional(),
});
export type EventWorkflowCase = z.infer<typeof eventWorkflowCase>;

const waitsFor = {
  topic: text,
  where: z.record(text, z.array(text).min(1)).optional(),
  enabled: z.boolean(),
};
const startCase = z.strictObject({
  ...head,
  event: z.strictObject({ topic: text, payload: json }),
  /** The published workflows of the tenant; `key` names one inside the case. */
  workflows: z.array(
    z.strictObject({
      key: text,
      ...waitsFor,
      /** What is published after the event was matched and before the run starts. */
      changedTo: z.strictObject(waitsFor).optional(),
    }),
  ),
  tenant: z.strictObject({
    /** The feature keys that are on, of those this start depends on. */
    features: z.array(text),
    stage,
    /** How many runs the month still allows. */
    runsLeft: z.number().int().min(0),
  }),
  /** How often the same event is delivered. */
  deliveries: z.number().int().min(1),
  /** Texts of the payload that must be found nowhere but in the event itself. */
  marks: z.array(text).min(1).optional(),
  /** After all deliveries together; the order inside the two lists means nothing. */
  expect: z.strictObject({
    started: z.array(z.strictObject({ key: text, input: z.record(text, z.string()) })),
    skipped: z.array(
      z.strictObject({
        key: text,
        reason: z.enum(['read_only', 'disabled', 'limit'] satisfies readonly SkipReason[]),
      }),
    ),
    /** No row at all: no run, no audit row, no event, no counter. */
    writesNothing: z.literal(true).optional(),
  }),
});
export type StartCase = z.infer<typeof startCase>;

const reportReaderCase = z.strictObject({
  ...head,
  /** `other_credential`: a valid credential of this tenant, of a kind the code does not know. */
  caller: z.enum(['person', 'person_of_other_tenant', 'api_key', 'other_credential', 'nobody']),
  /** Whether the caller's role holds `config.edit.workflows` now (of a stranger: at home). */
  grant: z.boolean(),
  /** What happened to that role a second before the call; absent: nothing. */
  role: z.enum(['lost_grant', 'gained_grant', 'gone']).optional(),
  /** Whether the request's access was built when the right is decided. */
  access: z.enum(['built', 'missing']),
  /** The feature keys of advertising that are on. */
  features: z.array(text),
  stage,
  /** Whether the report is switched off for all tenants. */
  off: z.boolean(),
  /** Whether the tenant has an account and figures. */
  figures: z.boolean(),
  /** `feature_off` is the error the request path gives for a feature that is off. */
  expect: z.enum(['report', 'empty', 'forbidden', 'feature_off', 'unauthenticated', 'locked']),
});
export type ReportReaderCase = z.infer<typeof reportReaderCase>;

/** The list `raw` as cases; throws on a wrong or unknown member, an empty `about`, an id twice. */
function check<T extends { id: string }>(name: string, one: z.ZodType<T>, raw: unknown): T[] {
  const parsed = z.array(one).min(1).safeParse(raw);
  if (!parsed.success) throw new Error(`${name}: ${z.prettifyError(parsed.error)}`);
  const seen = new Set<string>();
  for (const { id } of parsed.data) {
    if (seen.has(id)) throw new Error(`${name}: the id ${id} occurs twice`);
    seen.add(id);
  }
  return parsed.data;
}

export const checkEventWorkflows = (raw: unknown): EventWorkflowCase[] =>
  check('event-workflows', eventWorkflowCase, raw);
export const checkStarts = (raw: unknown): StartCase[] => check('starts', startCase, raw);
export const checkReportReaders = (raw: unknown): ReportReaderCase[] =>
  check('report-readers', reportReaderCase, raw);

const read = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./cases/${name}.json`, import.meta.url), 'utf8'));

export const EVENT_WORKFLOW_CASES = checkEventWorkflows(read('event-workflows'));
export const START_CASES = checkStarts(read('starts'));
export const REPORT_READER_CASES = checkReportReaders(read('report-readers'));
