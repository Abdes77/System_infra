// The stored proposals of the assistant (docs/design/part-13.md §4.5; track T13B): the reads and
// writes of `tenant.ai_proposals`, and the parts of an answer as the person is shown them.
//
// A message holds only the id of a proposal. Its part is made here from the row each time it is
// read, so it has the state of now and only values of fields the person may write now. A confirmed
// create or update is a copy of the record it wrote, and that record is not in the answer's
// grounds: its values and record id are shown only while the person's own store returns the record.
import type { TenantDb, TenantWriteTx } from '@erp/db';
import { ForbiddenError } from '@erp/db';
import { NotFoundError, type ValuesPatch } from '@erp/records';
import type { TenantContext } from '../middleware/context.ts';
import type { ProposalDraft } from './actions.ts';
import type { AnswerPart, StoredPart } from './parts.ts';

/** How long a proposal can be confirmed. */
export const PROPOSAL_MINUTES = 60;

type ProposalPart = Extract<AnswerPart, { kind: 'proposal' }>;

/** A proposal as stored; `state` is the stored one, `pastExpiry` by the database's clock. */
export interface ProposalRow {
  id: string;
  kind: ProposalPart['action'];
  typeId: string | null;
  recordId: string | null;
  values: ValuesPatch | null;
  state: ProposalPart['state'];
  result: { code?: string } | null;
  /** Confirm was pressed, or the proposal is decided. */
  decided: boolean;
  expiresAt: string;
  pastExpiry: boolean;
}

const json = <T>(value: unknown): T => (typeof value === 'string' ? JSON.parse(value) : value) as T;

/** Writes the proposals of one answer, in the transaction that writes the answer. */
export async function insertProposals(
  tx: TenantWriteTx,
  of: { conversationId: string; messageSeq: number; userId: string },
  drafts: readonly ProposalDraft[],
): Promise<void> {
  for (const { id, commandId, action } of drafts) {
    await tx.query(
      `insert into tenant.ai_proposals
         (tenant_id, id, conversation_id, message_seq, user_id, kind, type_id, record_id,
          expected_version, "values", command_id, state, expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, $6, $7::uuid, $8::uuid,
               $9, $10::jsonb, $11::uuid, 'proposed', now() + make_interval(mins => $12::int))`,
      [
        tx.tenantId,
        id,
        of.conversationId,
        of.messageSeq,
        of.userId,
        action.kind,
        action.typeId,
        action.recordId,
        action.kind === 'update' ? action.expectedVersion : null,
        JSON.stringify(action.values),
        commandId,
        PROPOSAL_MINUTES,
      ],
    );
  }
}

/** The proposals of `userId` among `ids`, by id; another user's or an unknown id is not in it. */
export async function readProposals(
  db: TenantDb,
  userId: string,
  ids: readonly string[],
): Promise<Map<string, ProposalRow>> {
  if (ids.length === 0) return new Map();
  const rows = await db.read((tx) =>
    tx.query<{
      id: string;
      kind: ProposalRow['kind'];
      type_id: string | null;
      record_id: string | null;
      values: unknown;
      state: ProposalRow['state'];
      result: unknown;
      decided: boolean;
      expires_at: string;
      past_expiry: boolean;
    }>(
      `select id, kind, type_id, record_id, "values", state, result,
              decided_at is not null as decided,
              to_char(expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as expires_at,
              expires_at <= now() as past_expiry
         from tenant.ai_proposals
        where tenant_id = $1::uuid and user_id = $2::uuid
          and id in (select jsonb_array_elements_text($3::jsonb)::uuid)`,
      [tx.tenantId, userId, JSON.stringify([...new Set(ids)])],
    ),
  );
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        kind: r.kind,
        typeId: r.type_id,
        recordId: r.record_id,
        values: json<ValuesPatch | null>(r.values),
        state: r.state,
        result: json<ProposalRow['result']>(r.result),
        decided: r.decided,
        expiresAt: r.expires_at,
        pastExpiry: r.past_expiry,
      },
    ]),
  );
}

/** The records the confirmed proposals wrote that the person's own store returns now. */
async function readableRecords(
  ctx: TenantContext,
  rows: Iterable<ProposalRow>,
): Promise<ReadonlySet<string>> {
  const byType = new Map<string, Set<string>>();
  for (const { state, typeId, recordId } of rows) {
    if (state !== 'confirmed' || typeId === null || recordId === null) continue;
    byType.set(typeId, (byType.get(typeId) ?? new Set()).add(recordId));
  }
  const readable = new Set<string>();
  for (const [typeId, ids] of byType) {
    try {
      for (const row of await ctx.store.getMany(typeId, [...ids])) readable.add(row.id);
    } catch (error) {
      if (!(error instanceof ForbiddenError || error instanceof NotFoundError)) throw error;
    }
  }
  return readable;
}

/** The part of one proposal as the person may see it now. */
function partOf(ctx: TenantContext, row: ProposalRow, readable: ReadonlySet<string>): ProposalPart {
  const state = row.state === 'proposed' && row.pastExpiry ? 'expired' : row.state;
  const part: ProposalPart = {
    kind: 'proposal',
    proposalId: row.id,
    action: row.kind,
    state,
    expiresAt: row.expiresAt,
    ...(state === 'proposed' && row.decided ? { begun: true } : {}),
    ...(state === 'failed' && row.result?.code !== undefined ? { code: row.result.code } : {}),
  };
  const type = ctx.config.recordTypes.find((t) => t.id === row.typeId);
  if (!type) return part;
  part.typeId = type.id;
  // The record of a confirmed one is out of the person's reach, or gone.
  if (state === 'confirmed' && !(row.recordId !== null && readable.has(row.recordId))) return part;
  // The record of a create does not exist before it is confirmed.
  if (row.recordId !== null && (row.kind !== 'create' || state === 'confirmed')) {
    part.recordId = row.recordId;
  }
  if (row.values) {
    const writable = new Set(type.fields.filter((f) => !f.readonly).map((f) => f.id));
    part.values = Object.fromEntries(
      Object.entries(row.values).filter(([fieldId]) => writable.has(fieldId)),
    );
  }
  return part;
}

/**
 * The stored parts of messages as the person is shown them, one list per message: the part of a
 * proposal is made from its row as it is now, and left out when this user has no such row. Give it
 * only parts of messages the person may see (`visibleMessages`, `answerShown`).
 */
export async function showParts(
  ctx: TenantContext,
  parts: readonly (readonly StoredPart[])[],
): Promise<AnswerPart[][]> {
  const ids = parts.flat().flatMap((p) => (p.kind === 'proposal' ? [p.proposalId] : []));
  const rows = await readProposals(ctx.db, ctx.user.id, ids);
  const readable = await readableRecords(ctx, rows.values());
  return parts.map((message) =>
    message.flatMap((p): AnswerPart[] => {
      if (p.kind !== 'proposal') return [p];
      const row = rows.get(p.proposalId);
      return row ? [partOf(ctx, row, readable)] : [];
    }),
  );
}
