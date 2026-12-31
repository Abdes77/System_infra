// What a member's merge asks of their rights besides the update of both leads (F-TINB4-14;
// docs/ARCHITECTURE.md, "Lead matching and qualification in the inbox"). The merge itself (`merge.ts`)
// writes with the inbox's system store: the status of the merged lead and its reference to the kept one,
// the lead of every conversation that moves, and the empty fields of the kept lead. A member who may not
// write one of these themselves must not have it written by asking for a merge.
//
//   - The status and the reference are what a merge is: hidden from the caller or locked, they are refused.
//   - So are they without the right to update conversations, or to write their `lead`, whether or not the
//     merged lead has one: the answer tells nothing of conversations they may not see.
//   - And so are they while one of the merged lead's conversations is not theirs to read and update. One
//     nobody owns counts as owned by the owner of its lead: the ingest gives a conversation no owner, and
//     a role that updates what it owns, as `sales` of the CRM template, works in all of these.
//   - A value for a field of the kept lead they may not write is no reason to refuse: it is not carried
//     (`withheldFields`). Nothing is lost by that: the merged lead keeps its record and points to the kept
//     one, so who may write the field can take the value over from there. Carrying it would write what the
//     member may not, and a refusal would tell that a field hidden from them has a value.
//
// Every refusal is the same `ForbiddenError`, whatever the reason. A conversation that comes while the
// merge runs moves with the others: that is the system's doing, as when an ingest finds the lead merged.
// An automatic merge has no member and asks none of this.
import { ForbiddenError } from '@erp/db';
import {
  type AccessPolicy,
  type Expr,
  ExprError,
  LIST_LIMIT_MAX,
  type RecordRow,
  type RecordTypeDef,
} from '@erp/records';
import { evaluate } from '@erp/records/expr';
import type { InboxBindings } from '../binding.ts';
import { type InboxCaller, mayUpdate } from '../leads.ts';
import { isLocked } from '../outbound.ts';
import { inboxRecords } from '../records.ts';
import type { LeadBinding } from './binding.ts';

/** The fields of a lead the inbox keeps of its messages: they follow the conversations that move. */
const OF_MESSAGES = [
  'last_message_at',
  'last_message_preview',
  'last_channel',
  'channels',
] as const;

/** The bound fields of a lead the holder of `policy` may not write, and a merge fills all the same. */
export function withheldFields(
  policy: AccessPolicy,
  b: InboxBindings,
  binding: LeadBinding,
): string[] {
  const { typeId, fields } = b.lead;
  const own = new Set<string>(OF_MESSAGES.map((key) => fields[key]));
  const filled = new Set([...Object.values(fields), ...Object.values(binding.fields)]);
  return [...filled].filter((id) => id && !own.has(id) && isLocked(policy, typeId, id));
}

/**
 * Refuses (`ForbiddenError`) a caller who may not write what the merge of `merge` into another lead
 * writes, as the head of this file says. Both leads are ones they may update.
 */
export async function assertMayMerge(
  caller: InboxCaller,
  b: InboxBindings,
  binding: LeadBinding,
  merge: RecordRow,
): Promise<void> {
  const { policy } = caller;
  const { typeId, fields } = b.inbox_conversation;
  const written = [binding.statusFieldId, binding.fields.mergedInto];
  const rule = (policy.types[typeId] ?? policy.all)?.update;
  if (
    written.some((fieldId) => isLocked(policy, b.lead.typeId, fieldId)) ||
    rule?.allow !== true ||
    isLocked(policy, typeId, fields.lead)
  ) {
    throw new ForbiddenError();
  }
  const { store } = await inboxRecords(caller.db.tenantId, { requestId: caller.actor.requestId });
  const type = caller.schema.types.find((t) => t.id === typeId);
  const always = rule.when === undefined && rule.via === undefined;
  let cursor: string | undefined;
  do {
    const page = await store.list({
      typeId,
      filter: {
        v: 1,
        root: { op: 'eq', left: { field: fields.lead }, right: { value: merge.id } },
      },
      limit: LIST_LIMIT_MAX,
      ...(cursor === undefined ? {} : { cursor }),
    });
    const ids = page.rows.map((row) => row.id);
    if (ids.length > 0 && (await caller.store.getMany(typeId, ids)).length < ids.length) {
      throw new ForbiddenError();
    }
    for (const row of always ? [] : page.rows) {
      const asLead =
        row.ownerId === null &&
        rule.when !== undefined &&
        type !== undefined &&
        holds(caller, rule.when, type, { ...row, ownerId: merge.ownerId });
      if (!asLead && !(await mayUpdate(caller, typeId, row.id))) throw new ForbiddenError();
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
}

/** Whether the caller's condition holds on `row`; one that does not compile never does. */
function holds(caller: InboxCaller, when: Expr, type: RecordTypeDef, row: RecordRow): boolean {
  const scope = { user: { id: caller.actor.userId }, now: new Date().toISOString() };
  try {
    return evaluate(when, { type, row }, scope);
  } catch (error) {
    if (error instanceof ExprError) return false;
    throw error;
  }
}
