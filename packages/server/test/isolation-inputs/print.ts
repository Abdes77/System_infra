// Isolation inputs of `print.*` (docs/design/part-10.md 4.2 and section 5, T10A). Every swapped
// id is one tenant B's owner could use in B, so a refusal is the tenant boundary's:
// - `print.templates` takes a record type: B's own type in place of the shared type answers no
//   template (the world's template of each tenant is over the shared type).
// - `print.preview` and `print.render` take the world's template (`printPageId`, a page of the
//   tenant alone whose root is `print.document`) and a record of the shared type: B's page and B's
//   record in place of A's are one case each. The valid `render` queues one more output of A's
//   owner (the world has one; the limit is 10).
// - `print.emailPreview` takes the world's e-mail template (`printEmailPageId`, root
//   `email.document`) and a record of the shared type: B's page and B's record in place of A's
//   are one case each.
// - `print.outputGet` and `print.outputDownload` take the owner's output (`printOutputId`). The
//   world's output is `queued` (no job runs in this suite), so the valid download is the refusal
//   `print_not_ready` (422) of the owner's own row: B's output in its place is `NOT_FOUND`.
// - `print.outputList` takes no id: the caller's own rows.
// - `print.outputAttach` takes the owner's output, the shared type, the record, its attachment
//   field and the record's version. The world's output is `queued`, so the valid call is the
//   refusal `print_not_ready` (422) of the owner's own row, after the record was read: B's output
//   and B's record are `NOT_FOUND`, B's own type finds no record, and B's own field (on B's type)
//   is refused before anything is written.
import type { ProcedureInputs } from './types.ts';

const doc = (t: { printPageId: string; recordId: string }) => ({
  pageId: t.printPageId,
  recordId: t.recordId,
  lang: 'en',
  timeZone: 'Europe/Paris',
});

export const procedures: ProcedureInputs = {
  'print.templates': {
    input: (t) => ({ typeId: t.sharedTypeId }),
    swap: { sharedTypeId: 'typeId' },
  },
  'print.preview': {
    input: doc,
    swap: { printPageId: 'printPageId', recordId: 'recordId' },
  },
  'print.render': {
    input: doc,
    swap: { printPageId: 'printPageId', recordId: 'recordId' },
  },
  'print.emailPreview': {
    input: (t) => ({ pageId: t.printEmailPageId, recordId: t.recordId }),
    swap: { printEmailPageId: 'printEmailPageId', recordId: 'recordId' },
  },
  'print.outputGet': {
    input: (t) => ({ outputId: t.printOutputId }),
    swap: { printOutputId: 'printOutputId' },
  },
  'print.outputList': {
    input: () => ({ limit: 20 }),
    swap: {},
  },
  'print.outputDownload': {
    input: (t) => ({ outputId: t.printOutputId }),
    swap: { printOutputId: 'printOutputId' },
    valid: [422],
  },
  'print.outputAttach': {
    input: (t) => ({
      outputId: t.printOutputId,
      typeId: t.sharedTypeId,
      recordId: t.recordId,
      fieldId: t.attachmentFieldId,
      expectedVersion: t.recordVersion,
    }),
    swap: {
      printOutputId: 'printOutputId',
      recordId: 'recordId',
      sharedTypeId: 'typeId',
      attachmentFieldId: 'fieldId',
    },
    valid: [422],
  },
};
