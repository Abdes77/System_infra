// What a member's merge asks of their rights besides the update of both leads (F-TINB4-14;
// docs/ARCHITECTURE.md, "Lead matching and qualification in the inbox"). The merge itself (`merge.ts`)
// writes with the inbox's system store: the status of the merged lead and its reference to the kept one,
// the lead of every conversation that moves, and the empty fields of the kept lead. A member who may not
// write one of these themselves must not have it written by asking for a merge.
//
//   - The status and the reference are what a merge is: hidden from the caller or locked, they are refused.
//   - So are they without the right to read and update conversations or to write their `lead`, and while
//     the text of messages is hidden from them or they may not read every message: whether or not a lead
//     has a conversation, so that the answer tells nothing of conversations they may not see. A read rule
//     on messages with a condition or a link rule is refused as it stands, without a look at which
//     messages it leaves out: the AI answers from all of them (the last point but one).
//   - So are they while one of the merged lead's conversations is not theirs to read and update. One
//     nobody owns counts as owned by the owner of its lead: the ingest gives a conversation no owner, and
//     a role that updates what it owns, as `sales` of the CRM template, works in all of these.
//   - And so are they while one of the kept lead's conversations is not theirs to read. A member's merge
//     says that the two are one person, so the AI then answers in the conversations of one from what was
//     written in the other's: a member could have it tell them what they may not read. Nothing of these
//     is written, so no right to update them is asked.
//   - A value for a field of the kept lead they may not write is no reason to refuse: it is not carried
//     (`fillableFields`). Nothing is lost by that: the merged lead keeps its record and points to the kept
//     one, so who may write the field can take the value over from there. Carrying it would write what the
//     member may not, and a refusal would tell that a field hidden from them has a value.
//
// Every refusal is the same `ForbiddenError`, whatever the reason. With a condition on the conversations
// they may read, it does tell that a lead of theirs has one they do not see: no rule that protects these
// could keep that from them. A conversation that comes while the
// merge runs moves with the others: that is the system's doing, as when an ingest finds the lead merged.
// An automatic merge has no member and asks none of this.
import { ForbiddenError } from '@erp/db';
import {
  type AccessPolicy,
  type Expr,
  type ExprNode,
  mayAllLinked,
  type Operand,
  type RecordRow,
} from '@erp/records';
import type { InboxBindings } from '../binding.ts';
import { hidesText, type InboxCaller } from '../leads.ts';
import { isLocked } from '../outbound.ts';
import type { LeadBinding } from './binding.ts';

/** The fields of a lead the inbox keeps of its messages: they follow the conversations that move. */
export const OF_MESSAGES = [
  'last_message_at',
  'last_message_preview',
  'last_channel',
  'channels',
] as const;

/**
 * The bound fields of a lead the holder of `policy` may write; null when none of its fields is locked for
 * them. The merge fills these and no others besides `OF_MESSAGES`, so a field that is bound only after
 * the decision is not filled either: nobody asked whether they may write it.
 */
export function fillableFields(
  policy: AccessPolicy,
  b: InboxBindings,
  binding: LeadBinding,
): string[] | null {
  const { typeId, fields } = b.lead;
  const { hidden, readonly } = policy.types[typeId] ?? policy.all ?? { hidden: [], readonly: [] };
  if (hidden.length + readonly.length === 0) return null;
  const bound = new Set([...Object.values(fields), ...Object.values(binding.fields)]);
  return [...bound].filter((id) => id && !isLocked(policy, typeId, id));
}

/**
 * Refuses (`ForbiddenError`) a caller who may not have `merge` become part of `keep`, as the head of
 * this file says. Both leads are ones they may update. However many conversations the two have, it asks
 * the store at most four questions.
 */
export async function assertMayMerge(
  caller: InboxCaller,
  b: InboxBindings,
  binding: LeadBinding,
  keep: RecordRow,
  merge: RecordRow,
): Promise<void> {
  const { policy } = caller;
  const { typeId, fields } = b.inbox_conversation;
  const written = [binding.statusFieldId, binding.fields.mergedInto];
  const rules = policy.types[typeId] ?? policy.all;
  const messages = (policy.types[b.inbox_message.typeId] ?? policy.all)?.read;
  if (
    written.some((fieldId) => isLocked(policy, b.lead.typeId, fieldId)) ||
    rules?.read.allow !== true ||
    rules.update.allow !== true ||
    isLocked(policy, typeId, fields.lead) ||
    messages?.allow !== true ||
    messages.when !== undefined ||
    messages.via !== undefined ||
    (await hidesText(caller.store, b))
  ) {
    throw new ForbiddenError();
  }
  const may = (leadId: string, action: 'read' | 'update', asked: AccessPolicy = policy) => {
    const { db, schema, actor } = caller;
    const link = { fieldId: fields.lead, to: leadId };
    return mayAllLinked({ db, schema, policy: asked, actor }, typeId, link, action);
  };
  if (!(await may(keep.id, 'read'))) throw new ForbiddenError();
  if (await may(merge.id, 'update')) return;
  const { when } = rules.update;
  if (when === undefined || merge.ownerId === null) throw new ForbiddenError();
  const update = { ...rules.update, when: orAsOwned(when, merge.ownerId) };
  const asked = { ...policy, types: { ...policy.types, [typeId]: { ...rules, update } } };
  if (!(await may(merge.id, 'update', asked))) throw new ForbiddenError();
}

/** `when`, or `when` on a record nobody owns as if `ownerId` owned it. */
function orAsOwned(when: Expr, ownerId: string): Expr {
  const asked = <T extends Operand>(operand: T): Operand =>
    'field' in operand && operand.field === 'ownerId' ? { value: ownerId } : operand;
  const owned = (node: ExprNode): ExprNode => {
    switch (node.op) {
      case 'and':
      case 'or':
        return { ...node, args: node.args.map(owned) };
      case 'not':
        return { ...node, arg: owned(node.arg) };
      case 'empty':
        return { ...node, arg: asked(node.arg) };
      case 'in':
      case 'hasAny':
      case 'hasAll':
        return { ...node, left: asked(node.left), right: node.right.map(asked) };
      default:
        return { ...node, left: asked(node.left), right: asked(node.right) };
    }
  };
  const nobodys: ExprNode = { op: 'empty', arg: { field: 'ownerId' } };
  return {
    ...when,
    root: { op: 'or', args: [when.root, { op: 'and', args: [nobodys, owned(when.root)] }] },
  };
}
