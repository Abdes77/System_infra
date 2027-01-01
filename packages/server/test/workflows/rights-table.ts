// The table of rights of the workflows (autobuild/archive/TUI04/steps/TUI04S17.md): for every kind of member and
// every action, what the server answers and what is told in it. `rights-table.test.ts` runs each
// cell against the procedures, `apps/client/test/workflow-rights.test.tsx` against the screens,
// which it gives the answers written here. Data only: nothing of the server is imported.

export const MEMBERS = {
  admin: 'the administrator, who was not asked for the approval',
  editor: 'holds config.edit.workflows alone, and reads every deal',
  publisher: 'the same with config.publish',
  conditional: 'the same as the publisher, but reads won deals only and never their amount',
  asked: 'was asked for the approval, and reads no deal',
  plain: 'a member without any right',
  other: 'the administrator of another workspace, asking there for what is of this one',
  support: 'staff in a support session as the conditional reader',
  staffTenant: "staff in the console's editor of the workspace",
  staffTemplate: "staff in the console's editor of a template",
  previewReadOnly: 'the administrator in a read-only preview',
  previewRole: 'the administrator in a live preview as a role',
  readOnly: 'the administrator of a workspace that can only be read',
  coreOff: 'the administrator without the feature workflows.core',
  approvalsOff: 'the administrator without the feature workflows.approvals',
  incomingOff: 'the administrator without the feature workflows.incoming',
} as const;
export type MemberKey = keyof typeof MEMBERS;

export const ACTIONS = {
  open: 'open the editor (builder.draftGet)',
  checkMoved: 'workflows.check of a formula on the amount, which the draft moved to companies',
  checkRewritten:
    'workflows.check of a formula on a field calculated from the amount, whose formula the draft wrote anew',
  publishCovered: 'builder.publish of a workflow that does nothing beyond the publisher',
  publishBeyond: 'builder.publish of a workflow that runs as a role which sees every amount',
  publishPerson: 'builder.publish of a workflow that names who saved a deal',
  startListed: 'workflows.start where one of the own roles is listed',
  startNotListed: 'workflows.start where only another role is listed',
  startUnreadable: 'workflows.start on the deal that is not won',
  list: 'workflows.list',
  runs: 'workflows.runs',
  runGet: 'workflows.runGet of the run the saving of the deal that is not won started',
  cancelOne: 'workflows.cancel of one run',
  cancelAll: 'workflows.cancel of every run of a workflow',
  retry: 'workflows.retry of a failed run',
  hooksList: 'workflowHooks.list',
  hooksCreate: 'workflowHooks.create',
  hooksRotate: 'workflowHooks.rotate',
  hooksRemove: 'workflowHooks.remove',
  approvalsList: 'approvals.list',
  approvalsGet: 'approvals.get',
  approvalsDecide: 'approvals.decide',
  notices: 'notifications.list: the notice of a workflow about the deal that is not won',
  me: 'me.get: the entries and the number of the shell',
  propose: 'ai.converse: the assistant proposes a start anyone may make, and one of another role',
  confirm: 'ai.actionConfirm: the person confirms the start anyone may make',
} as const;
export type ActionKey = keyof typeof ACTIONS;

/**
 * What an answer can tell. The test of a cell looks for all of them: each one the cell names is in
 * the answer, and no other is.
 */
export const TOLD = {
  lead: 'the deal that is not won: its name or id',
  won: 'the won deal: its name or id',
  saver: 'who saved the deal that is not won: name or id',
  amount: 'the amount of a deal',
  mine: 'a button workflow that lists the own roles: its name',
  theirs: 'a button workflow that lists another role only: its name',
  anyone: 'a button workflow that lists no role: its name',
  saved: 'the workflow a saved deal starts: its name',
  field: 'the field Amount: its id',
  run: 'the run the saving of the deal that is not won started: its id',
  address: 'an address for incoming calls',
  secret: 'the secret of an address',
} as const;
export type Told = keyof typeof TOLD;

export interface Answered {
  /** `ok`, or the code of the refusal, with the codes of its issues behind it. */
  answer: string;
  tells?: readonly Told[];
  /** What the test's action makes of the answer, where that is the point of the cell. */
  is?: unknown;
}
/** Proven where it is built: the title of a test there, which the test of the cell looks for. */
export interface Elsewhere {
  file: string;
  title: string;
}
/** The staff contract has no procedure of this group, so staff cannot ask for it. */
export interface NoWay {
  noProcedureOf: string;
}
export type Cell = Answered | Elsewhere | NoWay;
type Row = Record<MemberKey, Cell>;

/** Answered, telling `tells` and nothing else of `TOLD`. */
const ok = (tells: readonly Told[] = [], is?: unknown): Answered => ({
  answer: 'ok',
  tells,
  ...(is === undefined ? {} : { is }),
});
const refused = (answer: string, tells: readonly Told[] = []): Answered => ({ answer, tells });
const FORBIDDEN = refused('FORBIDDEN');
const NOT_FOUND = refused('NOT_FOUND');
const READ_ONLY = refused('TENANT_READ_ONLY');
const noStaff = (group: string) => ({
  staffTenant: { noProcedureOf: group },
  staffTemplate: { noProcedureOf: group },
});
/** Who may not even ask: the request path refuses before anything is looked up. */
const withoutRight = { asked: FORBIDDEN, plain: FORBIDDEN };
const preview = { previewReadOnly: FORBIDDEN, previewRole: FORBIDDEN };

const STAFF_PUBLISH = {
  staffTenant: {
    file: 'packages/server-admin/test/overrides/publish-check.test.ts',
    title:
      'publishes and rolls back workflows beyond any member, with no cover check; the limit applies',
  },
  staffTemplate: {
    file: 'packages/server-admin/test/templates/templates.test.ts',
    title: 'edits the draft, then publishes it as version 1, then version 2 on top',
  },
};
/** Publishing is judged by what the person holds as published: no preview changes it. */
const publishing = (cells: Pick<Row, 'publisher' | 'conditional'>): Row => ({
  ...cells,
  ...withoutRight,
  ...STAFF_PUBLISH,
  admin: ok(),
  editor: FORBIDDEN,
  other: refused('CONFLICT no_draft'),
  // Staff's work is not judged against anybody's rights (configuration.md 7.14).
  support: ok(),
  previewReadOnly: ok(),
  previewRole: ok(),
  readOnly: READ_ONLY,
  coreOff: ok(),
  approvalsOff: ok(),
  incomingOff: ok(),
});

// The draft in the browser of who may edit it is the whole configuration, hidden fields included.
const DRAFT = ok(['anyone', 'field', 'mine', 'saved', 'theirs']);
const LIST = ok(['anyone', 'mine', 'saved', 'theirs']);
const RUNS = ok(['lead', 'run', 'saved', 'saver', 'won']);
const RUNS_WON = ok(['run', 'saved', 'won']);
const RUN = ok(['lead', 'run', 'saved', 'saver']);
const RUN_BARE = ok(['run', 'saved']);
const KNOWN = ok([], []);
const UNKNOWN = ok([], ['unknown_name']);
/** `workflows.check` over the draft: `other` is what the other workspace is answered. */
const checking = (other: Cell): Row => ({
  admin: KNOWN,
  editor: KNOWN,
  publisher: KNOWN,
  conditional: UNKNOWN,
  ...withoutRight,
  other,
  // Staff, also in a support session, are answered for the whole draft, as publishing is.
  support: KNOWN,
  staffTenant: {
    file: 'packages/server/test/workflows/check-procedure.test.ts',
    title: 'checks staff (no holder) against the whole draft schema, as publishing does',
  },
  // The template editor has no `workflows.check`: its check is the one in the browser.
  staffTemplate: {
    file: 'packages/builder/test/workflow-editor/check.test.tsx',
    title: 'the check in the browser, without api.workflows',
  },
  // A preview changes nothing: what the person holds as published counts.
  previewReadOnly: KNOWN,
  previewRole: KNOWN,
  readOnly: KNOWN,
  coreOff: NOT_FOUND,
  approvalsOff: KNOWN,
  incomingOff: KNOWN,
});
const NEW_ADDRESS = ok(['address', 'secret']);
/** Sees the addresses, and may make one and renew a secret, or not (`mayIssue`). */
const ISSUES = ok(['address'], { some: true, mayIssue: true });
const LOOKS = ok(['address'], { some: true, mayIssue: false });
const NONE_ASKED = ok([], 0);
const PROPOSED = ok(['anyone'], 1);
/**
 * What `notifications.list` says of the two deals: `title | actor`, sorted. A deal that this person
 * may not read is told as `UNTOLD`.
 */
const UNTOLD = 'A workflow has news for you';
const notices = (lead: boolean, won: boolean, more: readonly string[]): Answered => {
  const of = (told: boolean, by: string, name: string) => (told ? `${by}: ${name}` : UNTOLD);
  return ok(
    ['saver', ...(lead ? (['lead'] as const) : []), ...(won ? (['won'] as const) : [])],
    [
      `${of(lead, 'By a role', 'Quiet Falcon')} | nobody`,
      `${of(won, 'By a role', 'Loud Heron')} | nobody`,
      `${of(lead, 'By a person', 'Quiet Falcon')} | Grace Saver`,
      ...more,
    ].sort(),
  );
};
const BY_ADMIN = 'By a person: Loud Heron | Ada Admin';
const BOTH_NOTICES = notices(true, true, [BY_ADMIN]);
/** Nobody is told what he did himself: the administrator saved the won deal. */
const ADMIN_NOTICES = notices(true, true, []);
const WON_NOTICES = notices(false, true, [BY_ADMIN]);
const BARE_NOTICES = notices(false, false, [`${UNTOLD} | Ada Admin`]);
const ASKED_NOTICES = notices(false, false, [
  `${UNTOLD} | Ada Admin`,
  'Your approval is asked for | nobody',
  'Your approval is asked for | nobody',
]);
const shell = (approvals: string, workflows: string, number: number | 'none' = 'none') =>
  ok([], `approvals ${approvals}, workflows ${workflows}, number ${number}`);

export const TABLE: Record<ActionKey, Row> = {
  open: {
    admin: DRAFT,
    editor: DRAFT,
    publisher: DRAFT,
    conditional: DRAFT,
    ...withoutRight,
    other: ok(['field']),
    support: DRAFT,
    staffTenant: {
      file: 'apps/admin/test/workflow-section.test.tsx',
      title: 'lists the workflows with what starts them, their steps and their state',
    },
    staffTemplate: {
      file: 'apps/admin/test/workflow-section.test.tsx',
      title: 'lists the workflows with what starts them, their steps and their state',
    },
    previewReadOnly: DRAFT,
    previewRole: DRAFT,
    readOnly: DRAFT,
    // The draft is the builder's, not the module's: only the section goes with the feature.
    coreOff: DRAFT,
    approvalsOff: DRAFT,
    incomingOff: DRAFT,
  },
  // Moved to a type he may read, the amount stays a field that does not exist for the reader it is
  // hidden from. The other workspace has it where it was: its companies have none.
  checkMoved: checking(UNKNOWN),
  checkRewritten: checking(UNKNOWN),
  publishCovered: publishing({ publisher: ok(), conditional: ok() }),
  publishBeyond: publishing({
    publisher: ok(),
    // The id of the field that is missing, never its name (docs/DECISIONS.md, TUI04S17).
    conditional: refused('VALIDATION run_as_exceeds', ['field']),
  }),
  publishPerson: publishing({
    publisher: ok(),
    conditional: refused('VALIDATION run_as_exceeds'),
  }),
  startListed: {
    admin: ok(),
    editor: ok(),
    publisher: ok(),
    conditional: ok(),
    asked: ok(),
    plain: NOT_FOUND,
    other: NOT_FOUND,
    support: ok(),
    ...noStaff('workflows'),
    ...preview,
    readOnly: READ_ONLY,
    coreOff: NOT_FOUND,
    approvalsOff: ok(),
    incomingOff: ok(),
  },
  // A workflow of another role is answered like one that is not there, before a preview is refused.
  startNotListed: {
    admin: NOT_FOUND,
    editor: NOT_FOUND,
    publisher: NOT_FOUND,
    conditional: NOT_FOUND,
    asked: NOT_FOUND,
    plain: NOT_FOUND,
    other: NOT_FOUND,
    support: NOT_FOUND,
    ...noStaff('workflows'),
    previewReadOnly: NOT_FOUND,
    previewRole: NOT_FOUND,
    readOnly: READ_ONLY,
    coreOff: NOT_FOUND,
    approvalsOff: NOT_FOUND,
    incomingOff: NOT_FOUND,
  },
  startUnreadable: {
    // These three read the deal.
    admin: ok(),
    editor: ok(),
    publisher: ok(),
    conditional: FORBIDDEN,
    asked: FORBIDDEN,
    plain: FORBIDDEN,
    other: NOT_FOUND,
    support: FORBIDDEN,
    ...noStaff('workflows'),
    ...preview,
    readOnly: READ_ONLY,
    coreOff: NOT_FOUND,
    approvalsOff: ok(),
    incomingOff: ok(),
  },
  list: {
    admin: LIST,
    editor: LIST,
    publisher: LIST,
    conditional: LIST,
    ...withoutRight,
    other: ok(),
    support: LIST,
    ...noStaff('workflows'),
    previewReadOnly: LIST,
    previewRole: LIST,
    readOnly: LIST,
    coreOff: NOT_FOUND,
    approvalsOff: LIST,
    incomingOff: LIST,
  },
  runs: {
    admin: RUNS,
    editor: RUNS,
    publisher: RUNS,
    conditional: RUNS_WON,
    ...withoutRight,
    other: ok(),
    support: RUNS_WON,
    ...noStaff('workflows'),
    previewReadOnly: RUNS,
    previewRole: RUNS_WON,
    readOnly: RUNS,
    coreOff: NOT_FOUND,
    approvalsOff: RUNS,
    incomingOff: RUNS,
  },
  runGet: {
    admin: RUN,
    editor: RUN,
    publisher: RUN,
    conditional: RUN_BARE,
    ...withoutRight,
    other: NOT_FOUND,
    support: RUN_BARE,
    ...noStaff('workflows'),
    previewReadOnly: RUN,
    previewRole: RUN_BARE,
    readOnly: RUN,
    coreOff: NOT_FOUND,
    approvalsOff: RUN,
    incomingOff: RUN,
  },
  cancelOne: {
    admin: ok([], 1),
    editor: ok([], 1),
    publisher: ok([], 1),
    conditional: ok([], 1),
    ...withoutRight,
    other: NOT_FOUND,
    support: ok([], 1),
    ...noStaff('workflows'),
    ...preview,
    readOnly: READ_ONLY,
    coreOff: NOT_FOUND,
    approvalsOff: ok([], 1),
    incomingOff: ok([], 1),
  },
  cancelAll: {
    admin: ok([], 1),
    editor: ok([], 1),
    publisher: ok([], 1),
    conditional: ok([], 1),
    ...withoutRight,
    other: ok([], 0),
    support: ok([], 1),
    ...noStaff('workflows'),
    ...preview,
    readOnly: READ_ONLY,
    coreOff: NOT_FOUND,
    approvalsOff: ok([], 1),
    incomingOff: ok([], 1),
  },
  retry: {
    admin: ok(),
    editor: ok(),
    publisher: ok(),
    conditional: ok(),
    ...withoutRight,
    other: NOT_FOUND,
    support: ok(),
    ...noStaff('workflows'),
    ...preview,
    readOnly: READ_ONLY,
    coreOff: NOT_FOUND,
    approvalsOff: ok(),
    incomingOff: ok(),
  },
  hooksList: {
    admin: ISSUES,
    editor: ISSUES,
    publisher: ISSUES,
    conditional: LOOKS,
    ...withoutRight,
    other: ok([], { some: false, mayIssue: false }),
    support: ISSUES,
    ...noStaff('workflowHooks'),
    previewReadOnly: LOOKS,
    previewRole: LOOKS,
    readOnly: ISSUES,
    // The addresses have a feature of their own; the page that shows them has both.
    coreOff: ISSUES,
    approvalsOff: ISSUES,
    incomingOff: NOT_FOUND,
  },
  hooksCreate: {
    admin: NEW_ADDRESS,
    editor: NEW_ADDRESS,
    publisher: NEW_ADDRESS,
    // The workflow runs as a role that sees what he may not.
    conditional: FORBIDDEN,
    ...withoutRight,
    other: NOT_FOUND,
    support: NEW_ADDRESS,
    ...noStaff('workflowHooks'),
    ...preview,
    readOnly: READ_ONLY,
    coreOff: NEW_ADDRESS,
    approvalsOff: NEW_ADDRESS,
    incomingOff: NOT_FOUND,
  },
  hooksRotate: {
    admin: ok(['secret']),
    editor: ok(['secret']),
    publisher: ok(['secret']),
    conditional: FORBIDDEN,
    ...withoutRight,
    other: NOT_FOUND,
    support: ok(['secret']),
    ...noStaff('workflowHooks'),
    ...preview,
    readOnly: READ_ONLY,
    coreOff: ok(['secret']),
    approvalsOff: ok(['secret']),
    incomingOff: NOT_FOUND,
  },
  hooksRemove: {
    admin: ok(),
    editor: ok(),
    publisher: ok(),
    conditional: ok(),
    ...withoutRight,
    other: NOT_FOUND,
    support: ok(),
    ...noStaff('workflowHooks'),
    ...preview,
    readOnly: READ_ONLY,
    coreOff: ok(),
    approvalsOff: ok(),
    incomingOff: NOT_FOUND,
  },
  approvalsList: {
    admin: NONE_ASKED,
    editor: NONE_ASKED,
    publisher: NONE_ASKED,
    conditional: NONE_ASKED,
    // He reads no deal: neither its name nor who saved it.
    asked: ok(['saved'], 2),
    plain: NONE_ASKED,
    other: NONE_ASKED,
    support: NONE_ASKED,
    ...noStaff('approvals'),
    previewReadOnly: NONE_ASKED,
    previewRole: NONE_ASKED,
    readOnly: NONE_ASKED,
    coreOff: NONE_ASKED,
    approvalsOff: NOT_FOUND,
    incomingOff: NONE_ASKED,
  },
  approvalsGet: {
    admin: NOT_FOUND,
    editor: NOT_FOUND,
    publisher: NOT_FOUND,
    conditional: NOT_FOUND,
    asked: ok(['saved'], { title: 'Approve of Someone', record: null }),
    plain: NOT_FOUND,
    other: NOT_FOUND,
    support: NOT_FOUND,
    ...noStaff('approvals'),
    previewReadOnly: NOT_FOUND,
    previewRole: NOT_FOUND,
    readOnly: NOT_FOUND,
    coreOff: NOT_FOUND,
    approvalsOff: NOT_FOUND,
    incomingOff: NOT_FOUND,
  },
  approvalsDecide: {
    admin: NOT_FOUND,
    editor: NOT_FOUND,
    publisher: NOT_FOUND,
    conditional: NOT_FOUND,
    asked: ok([], 'approved'),
    plain: NOT_FOUND,
    other: NOT_FOUND,
    support: NOT_FOUND,
    ...noStaff('approvals'),
    ...preview,
    readOnly: READ_ONLY,
    coreOff: NOT_FOUND,
    approvalsOff: NOT_FOUND,
    incomingOff: NOT_FOUND,
  },
  // A notice of a run as the person names him to everybody it goes to, whoever may read the record:
  // that is why only somebody who reads every record of the type may publish such a workflow
  // (`publishPerson`). A run as a role names nobody.
  notices: {
    admin: ADMIN_NOTICES,
    editor: BOTH_NOTICES,
    publisher: BOTH_NOTICES,
    conditional: WON_NOTICES,
    asked: ASKED_NOTICES,
    plain: BARE_NOTICES,
    other: ok([], []),
    support: WON_NOTICES,
    ...noStaff('notifications'),
    previewReadOnly: ADMIN_NOTICES,
    previewRole: notices(false, true, []),
    readOnly: ADMIN_NOTICES,
    coreOff: ADMIN_NOTICES,
    approvalsOff: ADMIN_NOTICES,
    incomingOff: ADMIN_NOTICES,
  },
  me: {
    admin: shell('open', 'open'),
    editor: shell('open', 'open'),
    publisher: shell('open', 'open'),
    conditional: shell('open', 'open'),
    asked: shell('open', 'none', 2),
    plain: shell('open', 'none'),
    other: shell('open', 'open'),
    support: shell('open', 'open'),
    ...noStaff('me'),
    previewReadOnly: shell('open', 'open'),
    previewRole: shell('open', 'open'),
    readOnly: shell('open', 'open'),
    coreOff: shell('open', 'locked'),
    approvalsOff: shell('none', 'open'),
    incomingOff: shell('open', 'open'),
  },
  // Never the workflow of another role, which the model asked for as well.
  propose: {
    admin: PROPOSED,
    editor: PROPOSED,
    publisher: PROPOSED,
    conditional: PROPOSED,
    asked: PROPOSED,
    plain: PROPOSED,
    other: ok([], 0),
    support: refused('VALIDATION support_session'),
    ...noStaff('ai'),
    previewReadOnly: refused('VALIDATION preview'),
    previewRole: refused('VALIDATION preview'),
    readOnly: READ_ONLY,
    coreOff: ok([], 0),
    approvalsOff: PROPOSED,
    incomingOff: PROPOSED,
  },
  confirm: {
    admin: ok(),
    editor: ok(),
    publisher: ok(),
    conditional: ok(),
    asked: ok(),
    plain: ok(),
    other: NOT_FOUND,
    support: refused('VALIDATION support_session'),
    ...noStaff('ai'),
    previewReadOnly: refused('VALIDATION preview'),
    previewRole: refused('VALIDATION preview'),
    readOnly: READ_ONLY,
    coreOff: FORBIDDEN,
    approvalsOff: ok(),
    incomingOff: ok(),
  },
};
