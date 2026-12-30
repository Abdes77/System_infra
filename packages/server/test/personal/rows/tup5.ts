// The rows of track TUP5. It has no procedure in the group `personal`, so `rows` is empty; `direct`
// asks `personalCaller` itself, for each part and kind, through the probe of ../support.ts: a
// procedure whose first line is the caller and which then reads or marks the row of
// `tenant.personal_users` of whom it answered. Its input names a user, as no real one does, so that
// a caller that listened to a request would be caught.
import { newId } from '@erp/db/id';
import type { PersonalCallKind, PersonalCallPart } from '../../../src/personal/caller.ts';
import { KINDS, mark, marksOf, PARTS, type ProbeAnswer, type ProbeInput } from '../support.ts';
import type { PersonalRow, PersonalRows } from './types.ts';

export const rows: PersonalRows = {};

const directRow = (kind: PersonalCallKind, part: PersonalCallPart): PersonalRow => ({
  part,
  kind,
  async seed({ a, owner }) {
    await mark(a.db, owner.userId, { layout: true, pages: false });
    return { userId: owner.userId, tenantId: owner.tenantId };
  },
  input: ({ userId }) => ({ kind, part, userId }) as ProbeInput,
  wrongId: () => ({ kind, part, userId: newId() }) satisfies ProbeInput,
  control({ status, data }, { userId, tenantId }) {
    const answer = data as ProbeAnswer;
    return (
      status === 200 &&
      answer.userId === userId &&
      answer.tenantId === tenantId &&
      answer.marks?.layout === true
    );
  },
  state: ({ a, owner }) => marksOf(a.db, owner.userId),
});

/** `personalCaller read layout` and so on: two kinds of four parts. */
export const direct: PersonalRows = Object.fromEntries(
  PARTS.flatMap((part) =>
    KINDS.map((kind) => [`personalCaller ${kind} ${part}`, directRow(kind, part)]),
  ),
);
