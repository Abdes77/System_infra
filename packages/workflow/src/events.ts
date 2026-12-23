// The events a workflow may wait for (part 41, Q41.2001, Q41.2002): the closed list behind the
// trigger kind `event`. Data only. A module offers an event by adding one entry here: the shape,
// the scope, the feature keys and the editor's list read it, and nothing else changes. An entry is
// never taken off the list, and never loses an input: a published workflow must stay readable.

/** One value of an event a workflow may read, always of type `text`. */
export interface WorkflowEventInput {
  /** The name in the workflow (`input.<name>`, a key of `where`): lower case with `_`. */
  name: string;
  /** The member of the event's payload, written as the sender writes it. */
  member: string;
}

export interface WorkflowEventDef {
  topic: string;
  /** The feature key that must be on besides `workflows.core`. */
  feature: string;
  inputs: readonly WorkflowEventInput[];
}

const ADVERTISING = 'advertising.workflows';

export const WORKFLOW_EVENTS: readonly WorkflowEventDef[] = [
  {
    topic: 'advertising.started',
    feature: ADVERTISING,
    inputs: [{ name: 'only', member: 'only' }],
  },
  {
    topic: 'advertising.stopped',
    feature: ADVERTISING,
    inputs: [
      { name: 'level', member: 'level' },
      { name: 'cause', member: 'cause' },
    ],
  },
  {
    topic: 'advertising.change.applied',
    feature: ADVERTISING,
    inputs: [
      { name: 'account_id', member: 'accountId' },
      { name: 'change_id', member: 'changeId' },
      { name: 'kind', member: 'kind' },
    ],
  },
  {
    topic: 'advertising.limit.near',
    feature: ADVERTISING,
    inputs: [{ name: 'account_id', member: 'accountId' }],
  },
  {
    topic: 'advertising.funds.received',
    feature: ADVERTISING,
    inputs: [
      { name: 'charge_id', member: 'chargeId' },
      { name: 'purpose', member: 'purpose' },
    ],
  },
  {
    topic: 'advertising.funds.failed',
    feature: ADVERTISING,
    inputs: [
      { name: 'charge_id', member: 'chargeId' },
      { name: 'code', member: 'code' },
    ],
  },
  {
    topic: 'advertising.lead.received',
    feature: ADVERTISING,
    inputs: [
      { name: 'receipt_id', member: 'receiptId' },
      { name: 'account_id', member: 'accountId' },
      { name: 'platform', member: 'platform' },
      { name: 'type_id', member: 'typeId' },
      { name: 'record_id', member: 'recordId' },
    ],
  },
];

/** The entry of a topic, compared exactly; undefined for anything else. Package-internal. */
export const eventOf = (topic: unknown): WorkflowEventDef | undefined =>
  WORKFLOW_EVENTS.find((e) => e.topic === topic);
