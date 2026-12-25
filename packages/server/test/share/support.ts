// Helpers of the share suites (docs/design/part-46.md, track TAS5): a tenant with members, a
// share to create, and what the tables, the audit log, the outbox and the command log hold.
import type { BlockNode } from '@erp/config';
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  commitChange,
  getTenantDb,
  type Json,
  OUTBOX_SOURCE,
  type TenantDb,
  type TenantReadTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { ScreenTree } from '../../src/share/page.ts';
import type { CommitShare, NewShare } from '../../src/share/store.ts';
import { seedTenant } from '../../src/testing.ts';
import { inTenant } from '../print/support.ts';
import { unique } from '../request-path/support.ts';

/** A tenant with `count` members; their user ids. */
export async function shareTenant(count = 1) {
  const emails = Array.from({ length: count }, (_, i) => `${unique(`share-${i}`)}@example.test`);
  const tenant = await seedTenant({ subdomain: unique('share'), plan: 'standard', users: emails });
  return {
    tenantId: tenant.tenantId,
    db: getTenantDb(tenant.tenantId),
    members: emails.map((email) => tenant.users[email] as string),
  };
}

/**
 * The database and the commit of a run on `db` that keep every statement sent through them in
 * `sent`, with its parameters.
 */
export function watched(db: TenantDb) {
  const sent: { text: string; params: readonly unknown[] }[] = [];
  const watch = <Tx extends TenantReadTx>(tx: Tx): Tx => ({
    ...tx,
    query: (text: string, params: readonly unknown[] = []) => {
      sent.push({ text, params });
      return tx.query(text, params);
    },
  });
  const seen: TenantDb = { tenantId: db.tenantId, read: (fn) => db.read((tx) => fn(watch(tx))) };
  const commit: CommitShare = (change) =>
    commitChange(db, {
      ...change,
      validate: (tx) => change.validate(watch(tx)),
      apply: (tx) => change.apply(watch(tx)),
    });
  return { sent, db: seen, commit };
}

/** The actor of a request of one person; a new person when none is given. */
export const personActor = (userId: string = newId()): Actor & { userId: string } => ({
  userId,
  staffId: null,
  requestId: `share-test-${newId()}`,
});

/** A screen as it is stored: the store looks at nothing in it. */
export const screenOf = (text = 'Hello'): Json => ({
  format: 1,
  title: '',
  root: { id: newId(), type: 'screen.text', settings: { text } },
});

/** A link nobody is mailed, with a command id of its own. */
export const newShare = (over: Partial<NewShare> = {}): NewShare => ({
  kind: 'link',
  title: 'Quarter',
  note: null,
  screen: screenOf(),
  typeIds: [],
  permissionsVersion: null,
  lang: 'en',
  timeZone: 'UTC',
  addresses: [],
  commandId: newId(),
  ...over,
});
/** A copy mailed to one address. */
export const newCopy = (over: Partial<NewShare> = {}): NewShare =>
  newShare({ kind: 'copy', permissionsVersion: 7, addresses: ['one@mail.test'], ...over });

/** A row of `tenant.shared_screens` as the table holds it. */
export interface StoredRow {
  id: string;
  owner_id: string;
  kind: string;
  title: string | null;
  note: string | null;
  screen: Json;
  permissions_version: number | null;
  lang: string;
  time_zone: string;
  state: string;
  code: string | null;
  recipients: { n: number; address: string; state: string; at?: string }[];
  command_id: string;
  created_at: Date;
  sent_at: Date | null;
  expires_at: Date;
  revoked_at: Date | null;
}
export const sharesOf = (tenantId: string, ownerId: string) =>
  inTenant<StoredRow>(
    tenantId,
    `select * from tenant.shared_screens where tenant_id = $1::uuid and owner_id = $2::uuid
      order by created_at, id`,
    [tenantId, ownerId],
  );
export const opensOf = (tenantId: string, shareId: string) =>
  inTenant<{ user_id: string; day: string }>(
    tenantId,
    `select user_id::text as user_id, opened_on::text as day from tenant.shared_screen_opens
      where tenant_id = $1::uuid and share_id = $2::uuid order by opened_on, user_id`,
    [tenantId, shareId],
  );

export interface AuditEntry {
  action: string;
  object_kind: string;
  object_id: string;
  actor: string | null;
  detail: Json;
}
/** The audit rows of one share, oldest first. */
export const auditOf = (tenantId: string, shareId: string) =>
  inTenant<AuditEntry>(
    tenantId,
    `select action, object_kind, object_id, actor_user_id::text as actor, detail
       from ${AUDIT_LOG_SOURCE} a
      where tenant_id = $1::uuid and object_id = $2 order by at, id`,
    [tenantId, shareId],
  );
/** The audit rows of one person's changes, oldest first. */
export const auditBy = (tenantId: string, userId: string) =>
  inTenant<AuditEntry>(
    tenantId,
    `select action, object_kind, object_id, actor_user_id::text as actor, detail
       from ${AUDIT_LOG_SOURCE} a
      where tenant_id = $1::uuid and actor_user_id = $2::uuid order by at, id`,
    [tenantId, userId],
  );
/** The events that name one share, by topic. */
export const eventsOf = (tenantId: string, shareId: string) =>
  inTenant<{ topic: string; payload: Json }>(
    tenantId,
    `select topic, payload from ${OUTBOX_SOURCE} o
      where tenant_id = $1::uuid and payload->>'shareId' = $2 order by topic`,
    [tenantId, shareId],
  );
/** The rows of the command log for one command. */
export const commandsOf = (tenantId: string, commandId: string) =>
  inTenant<{ action: string; object_kind: string; object_id: string; result: Json }>(
    tenantId,
    `select action, object_kind, object_id, result from tenant.command_log
      where tenant_id = $1::uuid and command_id = $2::uuid`,
    [tenantId, commandId],
  );
/** What the daily sweep does 14 days later. */
export const forgetCommand = (tenantId: string, commandId: string) =>
  inTenant(
    tenantId,
    'delete from tenant.command_log where tenant_id = $1::uuid and command_id = $2::uuid',
    [tenantId, commandId],
  );
/** Sets the states of a share's recipients in their order, as the sending job would. */
export const setRecipientStates = (tenantId: string, shareId: string, states: string[]) =>
  inTenant(
    tenantId,
    `update tenant.shared_screens s set recipients = (
        select jsonb_agg(r.value || jsonb_build_object('state', $3::jsonb->>(r.ord::int - 1))
                         order by r.ord)
          from jsonb_array_elements(s.recipients) with ordinality as r(value, ord))
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tenantId, shareId, JSON.stringify(states)],
  );

/** Ends a person's membership, as removing them from the workspace leaves it. */
export const endMembership = (tenantId: string, userId: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
      tenantId,
      userId,
    ]),
  );

// ---------- screens of blocks (the paper form and the copy) ----------

/** A screen block (version 1); `more` holds `children`, `slots` or `visibleWhen`. */
export const screenBlock = (
  type: string,
  settings: unknown,
  more: Partial<BlockNode> = {},
): BlockNode => ({
  id: newId(),
  type,
  v: 1,
  settings: settings as BlockNode['settings'],
  ...more,
});

/** A screen whose root is a text block with `blocks` under it, as a page of blocks is built. */
export const screenTree = (blocks: BlockNode[], title = 'Screen title'): ScreenTree => ({
  title,
  root: screenBlock('text', { text: { en: 'Top' } }, { children: blocks }),
});
