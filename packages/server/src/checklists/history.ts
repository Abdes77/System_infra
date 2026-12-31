// The answers of a checklist that are not the present ones (docs/design/part-50.md 6.2 and D32;
// autobuild/SPEC.md Q50.105): replaced by a later one, not chosen of two, or a third beside two that
// disagree. The only code that writes `tenant.checklist_answer_history`, but for what removes a whole
// checklist. A row is never changed. They are shown under their point ("Earlier answers") to who may
// read the checklist, which the caller has asked before it reads here.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import type { AnswerState, AnswerValue } from '@erp/preparation';

/** An answer with who gave it and when: a person, a link, or neither (an API key). */
export type GivenAnswer = {
  state: AnswerState | null;
  value: AnswerValue | null;
  note: string | null;
  by: string | null;
  linkId: string | null;
  /** UTC to the millisecond, so that two of them compare as text. */
  at: string;
};
/** `replaced` by a later one, `not_chosen` of two, a `third` beside two that disagree. */
export type WhyPast = 'replaced' | 'not_chosen' | 'third';
export type PastAnswer = GivenAnswer & {
  itemKey: string;
  /** The number it had; one that was never stored has the number of the save it came with. */
  version: number;
  why: WhyPast;
};

/** One that is shown; `by` is the id of the person, null for one through a link. */
export type EarlierAnswer = Omit<GivenAnswer, 'linkId'> & { why: WhyPast };

/** The most earlier answers of one point that are shown, the newest. */
export const HISTORY_SHOWN = 100;

/** Keeps answers that are no longer, or never were, the present ones. The checklist is held. */
export async function keepInHistory(
  tx: TenantWriteTx,
  checklistId: string,
  answers: readonly PastAnswer[],
): Promise<void> {
  if (answers.length === 0) return;
  const rows = answers.map((answer) => ({ id: newId(), ...answer }));
  await tx.query(
    `insert into tenant.checklist_answer_history
       (tenant_id, id, checklist_id, item_key, answer_version, state, value, note, answered_by,
        link_id, answered_at, why)
     select $1::uuid, n.id, $2::uuid, n."itemKey", n.version, n.state, n.value, n.note, n."by",
            n."linkId", n."at", n.why
       from jsonb_to_recordset($3::jsonb)
              as n(id uuid, "itemKey" text, version int, state text, value jsonb, note text,
                   "by" uuid, "linkId" uuid, "at" timestamptz, why text)`,
    [tx.tenantId, checklistId, JSON.stringify(rows)],
  );
}

/** The earlier answers of one point, the newest first, at most `HISTORY_SHOWN`. */
export const historyRows = (
  tx: Pick<TenantReadTx, 'tenantId' | 'query'>,
  checklistId: string,
  itemKey: string,
): Promise<EarlierAnswer[]> =>
  tx.query<EarlierAnswer>(
    `select state, value, note, answered_by::text as "by", why,
            to_char(answered_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "at"
       from tenant.checklist_answer_history
      where tenant_id = $1::uuid and checklist_id = $2::uuid and item_key = $3
      order by checklist_answer_history.at desc, id desc
      limit ${HISTORY_SHOWN}`,
    [tx.tenantId, checklistId, itemKey],
  );
